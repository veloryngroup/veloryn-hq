/**
 * Veloryn Group — MVP-4 Provider-Neutral fal.ai Image-to-Video Gateway & SH-01 Controlled Pilot
 *
 * Security & Governance Invariants:
 * - FAL_KEY is NEVER logged, persisted in D1, committed, or returned in API responses.
 * - Missing FAL_KEY fails closed before any external call.
 * - Agents have spending_authority = NONE; Founder authorization + reservation mandatory.
 * - RM200 (20000 sen) company hard ceiling enforced; pilot reserves only SH-01 + max 1 retry.
 * - Infrastructure polling retries NEVER submit a new billed generation.
 * - SH-02..SH-04 remain locked until SH-01 receives Founder APPROVE_SH01.
 * - PUBLIC_PUBLISHING remains DISABLED.
 */

import { type D1Database, prepareAuditEventStatement } from './db.js';
import {
	HARD_CAPITAL_CEILING_SEN,
	type ImageToVideoProvider,
	type ImageToVideoRequest,
	type ImageToVideoResult,
} from './cinematic_engine.js';
import { type CinematicGenerationRequestV2 } from './visual_continuity.js';

export type FieldSupportStatus = 'SUPPORTED' | 'PROMPT_ENFORCED' | 'UNSUPPORTED';

export interface FalProviderCapabilityConfig {
	providerId: string;
	gateway: 'fal';
	modelId: string;
	displayName: string;
	modality: 'IMAGE_TO_VIDEO';
	supportedDurationsSec: number[];
	supportedResolutions: string[];
	supportedAspectRatios: string[];
	imageInputRequirements: {
		formats: string[];
		maxAspectRatioNote: string;
	};
	asyncMode: boolean;
	commercialUseStatus: string;
	pricingUsdByDuration: Record<number, number>;
	pricingUsdPerSecAt768p?: number;
	pricingSource: string;
	usdToMyrRate: number;
	docVersionTimestamp: string;
}

export const FAL_MINIMAX_DEFAULT_CAPABILITY: FalProviderCapabilityConfig = {
	providerId: 'FAL_MINIMAX_H3_MAX_TURBO',
	gateway: 'fal',
	modelId: 'minimax/h3-max-turbo/image-to-video',
	displayName: 'MiniMax H3 Max Turbo (768P)',
	modality: 'IMAGE_TO_VIDEO',
	supportedDurationsSec: [6, 10],
	supportedResolutions: ['768P'],
	supportedAspectRatios: ['9:16', '16:9', '1:1'],
	imageInputRequirements: {
		formats: ['image/jpeg', 'image/png', 'image/webp'],
		maxAspectRatioNote: 'Aspect ratio derived from source keyframe image_url',
	},
	asyncMode: true,
	commercialUseStatus: 'commercial_on_paid_api',
	pricingUsdByDuration: {
		6: 0.24,
		10: 0.4,
	},
	pricingUsdPerSecAt768p: 0.04,
	pricingSource: 'fal.ai minimax/h3-max-turbo/image-to-video ($0.04/generated sec at 768P)',
	usdToMyrRate: 4.5,
	docVersionTimestamp: '2026-12-13',
};

export interface FalCapabilityMappingRecord {
	sourceImage: FieldSupportStatus;
	durationSec: FieldSupportStatus;
	resolution: FieldSupportStatus;
	aspectRatio: FieldSupportStatus;
	subjectMotion: FieldSupportStatus;
	cameraMotion: FieldSupportStatus;
	environmentalMotion: FieldSupportStatus;
	negativeMotionConstraints: FieldSupportStatus;
	continuityInstructions: FieldSupportStatus;
}

export interface FalCostEstimate {
	gateway: 'fal';
	modelId: string;
	displayName: string;
	durationSec: number;
	resolution: string;
	estimatedUsd: number;
	estimatedMyrSen: number;
	pilotMaxGenerations: number;
	pilotMaxReservationSen: number;
	remainingCompanyCeilingSen: number;
}

export interface PaidVideoTechnicalQaResult {
	passed: boolean;
	playable: boolean;
	container: string;
	codec: string;
	durationSec: number;
	resolution: string;
	aspectRatio: string;
	fps: number;
	fileSizeBytes: number;
	sha256: string;
	issues: string[];
}

export interface PaidVideoVisualQaResult {
	status: 'FOUNDER_VISUAL_QA_REQUIRED' | 'PASS' | 'QUALITY_FAILURE';
	automatedVideoInspectionAvailable: boolean;
	defects: string[];
	notes: string;
}

export function buildFalCapabilityMapping(request: CinematicGenerationRequestV2): {
	mapping: FalCapabilityMappingRecord;
	compiledPrompt: string;
} {
	const compiledPrompt = [
		request.motionSpecification.compiledPrompt,
		`Camera: ${request.motionContinuity.camera}.`,
		`Subject: ${request.motionContinuity.character}.`,
		`Environment: ${request.motionContinuity.environment}; ${request.motionContinuity.echoCrystal}.`,
		`Continuity: ${request.continuityInstructions}.`,
		`Avoid: ${request.negativeMotionConstraints.slice(0, 6).join(', ')}.`,
	].join(' ');

	return {
		mapping: {
			sourceImage: 'SUPPORTED',
			durationSec: 'SUPPORTED',
			resolution: 'SUPPORTED',
			aspectRatio: 'UNSUPPORTED', // Inferred natively from source image dimensions
			subjectMotion: 'PROMPT_ENFORCED',
			cameraMotion: 'PROMPT_ENFORCED',
			environmentalMotion: 'PROMPT_ENFORCED',
			negativeMotionConstraints: 'PROMPT_ENFORCED',
			continuityInstructions: 'PROMPT_ENFORCED',
		},
		compiledPrompt,
	};
}

export function estimateFalGenerationCost(
	capability: FalProviderCapabilityConfig,
	durationSec: number,
	remainingCompanyCeilingSen: number = HARD_CAPITAL_CEILING_SEN
): FalCostEstimate {
	const usd = capability.pricingUsdByDuration[durationSec] ?? capability.pricingUsdByDuration[6] ?? 0.24;
	const myrSen = Math.ceil(usd * capability.usdToMyrRate * 100);
	const pilotMaxGenerations = 2; // 1 initial + max 1 explicitly approved regeneration
	return {
		gateway: capability.gateway,
		modelId: capability.modelId,
		displayName: capability.displayName,
		durationSec,
		resolution: capability.supportedResolutions[0] || '768P',
		estimatedUsd: Number(usd.toFixed(4)),
		estimatedMyrSen: myrSen,
		pilotMaxGenerations,
		pilotMaxReservationSen: myrSen * pilotMaxGenerations,
		remainingCompanyCeilingSen,
	};
}

export class FalImageToVideoProvider implements ImageToVideoProvider {
	readonly providerId = 'FAL' as const;
	readonly isPaidProvider = true;
	private readonly capability: FalProviderCapabilityConfig;
	private readonly modelId: string;
	private readonly falKey?: string;
	private readonly fetchImpl: typeof fetch;

	constructor(options: {
		modelId?: string;
		capability?: FalProviderCapabilityConfig;
		falKey?: string;
		fetchImpl?: typeof fetch;
	}) {
		this.capability = options.capability || FAL_MINIMAX_DEFAULT_CAPABILITY;
		this.modelId = options.modelId || this.capability.modelId;
		this.falKey = options.falKey?.trim() || undefined;
		this.fetchImpl = options.fetchImpl || ((input, init) => globalThis.fetch(input, init));
	}

	isCredentialConfigured(): boolean {
		return Boolean(this.falKey);
	}

	getModelId(): string {
		return this.modelId;
	}

	async submitQueueRequest(params: {
		imageUrlOrDataUri: string;
		prompt: string;
		durationSec: number;
		resolution?: string;
	}): Promise<{
		success: boolean;
		requestId?: string;
		statusUrl?: string;
		responseUrl?: string;
		errorCode?: string;
		errorMessage?: string;
	}> {
		if (!this.falKey) {
			return {
				success: false,
				errorCode: 'MISSING_FAL_KEY_CREDENTIAL',
				errorMessage: 'FAL_KEY is not configured; paid generation blocked fail-closed.',
			};
		}
		const endpoint = `https://queue.fal.run/${this.modelId}`;
		try {
			const res = await this.fetchImpl(endpoint, {
				method: 'POST',
				headers: {
					Authorization: `Key ${this.falKey}`,
					'Content-Type': 'application/json',
				},
				body: JSON.stringify({
					prompt: params.prompt,
					image_url: params.imageUrlOrDataUri,
					duration: String(params.durationSec),
					resolution: (params.resolution || '768p').toUpperCase(),
					prompt_optimizer: true,
				}),
			});
			if (!res.ok) {
				return {
					success: false,
					errorCode: `FAL_SUBMIT_HTTP_${res.status}`,
					errorMessage: `fal queue submission failed with HTTP ${res.status}`,
				};
			}
			const json = (await res.json()) as Record<string, unknown>;
			return {
				success: true,
				requestId: String(json.request_id || ''),
				statusUrl: String(json.status_url || ''),
				responseUrl: String(json.response_url || ''),
			};
		} catch (err) {
			return {
				success: false,
				errorCode: 'FAL_SUBMIT_EXCEPTION',
				errorMessage: err instanceof Error ? err.message : String(err),
			};
		}
	}

	/**
	 * Infrastructure-only status poll (read-only GET; never creates a new billed generation).
	 */
	async pollQueueStatus(statusUrl: string): Promise<{
		status: 'IN_QUEUE' | 'IN_PROGRESS' | 'COMPLETED' | 'FAILED';
		errorCode?: string;
	}> {
		if (!this.falKey) {
			return { status: 'FAILED', errorCode: 'MISSING_FAL_KEY_CREDENTIAL' };
		}
		if (!statusUrl || !statusUrl.trim()) {
			return { status: 'FAILED', errorCode: 'MISSING_PROVIDER_STATUS_URL' };
		}
		const res = await this.fetchImpl(statusUrl, {
			method: 'GET',
			headers: { Authorization: `Key ${this.falKey}` },
		});
		if (!res.ok) {
			return { status: 'IN_PROGRESS' }; // Infrastructure retry safe
		}
		const json = (await res.json()) as Record<string, unknown>;
		const st = String(json.status || 'IN_PROGRESS').toUpperCase();
		if (st === 'COMPLETED') return { status: 'COMPLETED' };
		if (st === 'FAILED') return { status: 'FAILED', errorCode: 'FAL_PROVIDER_EXECUTION_FAILED' };
		if (st === 'IN_QUEUE') return { status: 'IN_QUEUE' };
		return { status: 'IN_PROGRESS' };
	}

	async retrieveResult(responseUrl: string): Promise<{
		success: boolean;
		videoUrl?: string;
		errorCode?: string;
	}> {
		if (!this.falKey) {
			return { success: false, errorCode: 'MISSING_FAL_KEY_CREDENTIAL' };
		}
		const res = await this.fetchImpl(responseUrl, {
			method: 'GET',
			headers: { Authorization: `Key ${this.falKey}` },
		});
		if (!res.ok) {
			return { success: false, errorCode: `FAL_RESULT_HTTP_${res.status}` };
		}
		const json = (await res.json()) as { video?: { url?: string } };
		const videoUrl = json?.video?.url;
		if (!videoUrl) return { success: false, errorCode: 'FAL_MISSING_VIDEO_URL' };
		return { success: true, videoUrl };
	}

	async generateVideoShot(request: ImageToVideoRequest): Promise<ImageToVideoResult> {
		const now = new Date().toISOString();
		if (!request.paidMediaGenerationEnabled || !this.falKey) {
			return {
				success: false,
				provider: 'FAL',
				model: this.modelId,
				providerRequestId: `FAL-BLOCKED-${Date.now()}`,
				jobStatus: 'blocked',
				durationSec: request.durationSec,
				dimensions: { width: 768, height: 1365 },
				generationTimestampUtc: now,
				latencyMs: 0,
				quotaConsumption: 0,
				monetaryCostSen: 0,
				referenceAssetsUsed: [request.startingKeyframe.path],
				referenceConditioningStatus: 'APPLIED',
				promptProvenance: {
					compiledPrompt: request.motionPrompt,
					negativePrompt: request.negativePrompt,
					motionSpec: request.motionSpec,
				},
				modelParameters: { resolution: request.requestedResolution, duration: request.durationSec },
				failureReason: !this.falKey ? 'MISSING_FAL_KEY_CREDENTIAL' : 'PAID_MEDIA_GENERATION_DISABLED',
				retryEligibility: false,
				contentRightsMetadata: {
					commercialUsePermitted: true,
					watermarked: false,
					licenseClassification: this.capability.commercialUseStatus,
				},
				isMockFixture: false,
			};
		}

		const submit = await this.submitQueueRequest({
			imageUrlOrDataUri: request.startingKeyframe.path,
			prompt: request.motionPrompt,
			durationSec: request.durationSec,
			resolution: request.requestedResolution,
		});
		return {
			success: submit.success,
			provider: 'FAL',
			model: this.modelId,
			providerRequestId: submit.requestId || `FAL-ERR-${Date.now()}`,
			jobStatus: submit.success ? 'queued' : 'failed',
			durationSec: request.durationSec,
			dimensions: { width: 768, height: 1365 },
			generationTimestampUtc: now,
			latencyMs: 0,
			quotaConsumption: 0,
			monetaryCostSen: 0,
			referenceAssetsUsed: [request.startingKeyframe.path],
			referenceConditioningStatus: 'APPLIED',
			promptProvenance: {
				compiledPrompt: request.motionPrompt,
				negativePrompt: request.negativePrompt,
				motionSpec: request.motionSpec,
			},
			modelParameters: { resolution: request.requestedResolution, duration: request.durationSec },
			failureReason: submit.errorCode,
			retryEligibility: false,
			contentRightsMetadata: {
				commercialUsePermitted: true,
				watermarked: false,
				licenseClassification: this.capability.commercialUseStatus,
			},
			isMockFixture: false,
		};
	}
}

export async function upsertVideoProviderCapability(
	db: D1Database,
	cap: FalProviderCapabilityConfig = FAL_MINIMAX_DEFAULT_CAPABILITY
): Promise<void> {
	const now = new Date().toISOString();
	await db
		.prepare(
			`INSERT OR REPLACE INTO video_provider_capabilities (
				provider_id, gateway, model_id, display_name, modality, supported_durations_json,
				supported_resolutions_json, supported_aspect_ratios_json, image_input_requirements_json,
				async_mode, commercial_use_status, pricing_usd_per_video_json, usd_to_myr_rate,
				doc_version_timestamp, updated_at_utc
			) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
		)
		.bind(
			cap.providerId,
			cap.gateway,
			cap.modelId,
			cap.displayName,
			cap.modality,
			JSON.stringify(cap.supportedDurationsSec),
			JSON.stringify(cap.supportedResolutions),
			JSON.stringify(cap.supportedAspectRatios),
			JSON.stringify(cap.imageInputRequirements),
			cap.asyncMode ? 1 : 0,
			cap.commercialUseStatus,
			JSON.stringify(cap.pricingUsdByDuration),
			cap.usdToMyrRate,
			cap.docVersionTimestamp,
			now
		)
		.run();
}

export async function preparePaidVideoPilotJob(
	db: D1Database,
	params: {
		businessUnitId: 'MAYURIX' | 'SKANDORA';
		request: CinematicGenerationRequestV2;
		expectedSourceSha256: string;
		capability?: FalProviderCapabilityConfig;
		remainingCompanyCeilingSen?: number;
		publishingEnabled?: boolean;
		generationAttempt?: number;
	}
): Promise<{
	success: boolean;
	httpStatus: number;
	jobId?: string;
	deduplicated?: boolean;
	estimate?: FalCostEstimate;
	error?: string;
}> {
	if (params.publishingEnabled) {
		return { success: false, httpStatus: 403, error: 'PUBLIC_PUBLISHING_MUST_REMAIN_DISABLED' };
	}
	if (params.businessUnitId !== 'MAYURIX') {
		return { success: false, httpStatus: 403, error: 'BUSINESS_UNIT_ISOLATION_VIOLATION' };
	}

	// Lock SH-02..SH-04 until SH-01 has APPROVE_SH01
	if (params.request.shotId !== 'SH-01') {
		const sh01Approved = await db
			.prepare("SELECT job_id FROM paid_video_pilot_jobs WHERE episode_id = ? AND shot_id = 'SH-01' AND founder_decision = 'APPROVE_SH01'")
			.bind(params.request.episodeId)
			.first<Record<string, unknown>>();
		if (!sh01Approved) {
			return { success: false, httpStatus: 403, error: `SHOT_LOCKED_PENDING_SH01_APPROVAL: ${params.request.shotId}` };
		}
	}

	if (params.request.sourceImageSha256 !== params.expectedSourceSha256) {
		return { success: false, httpStatus: 400, error: 'SOURCE_SHA256_MISMATCH' };
	}

	const attempt = params.generationAttempt ?? 1;
	if (attempt > 2) {
		return { success: false, httpStatus: 403, error: 'PILOT_MAX_RETRY_LIMIT_EXCEEDED' };
	}

	const cap = params.capability || FAL_MINIMAX_DEFAULT_CAPABILITY;
	const idempotencyKey = `${params.businessUnitId}:${params.request.episodeId}:${params.request.shotId}:${cap.modelId}:A${attempt}`;
	const existing = await db
		.prepare('SELECT job_id, status FROM paid_video_pilot_jobs WHERE idempotency_key = ?')
		.bind(idempotencyKey)
		.first<Record<string, unknown>>();

	const estimate = estimateFalGenerationCost(cap, params.request.durationSec, params.remainingCompanyCeilingSen ?? HARD_CAPITAL_CEILING_SEN);
	if (existing) {
		return { success: true, httpStatus: 200, jobId: String(existing.job_id), deduplicated: true, estimate };
	}

	const { mapping } = buildFalCapabilityMapping(params.request);
	const jobId = `PVJ-${params.request.episodeId}-${params.request.shotId}-A${attempt}`;
	const now = new Date().toISOString();

	await db
		.prepare(
			`INSERT INTO paid_video_pilot_jobs (
				job_id, episode_id, business_unit_id, shot_id, idempotency_key,
				source_image_asset_id, source_image_sha256, provider_gateway, model_id,
				status, estimated_cost_usd, estimated_cost_sen, generation_attempt,
				capability_mapping_json, created_at_utc, updated_at_utc
			) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'PROVIDER_REQUEST_PREPARED', ?, ?, ?, ?, ?, ?)`
		)
		.bind(
			jobId,
			params.request.episodeId,
			params.businessUnitId,
			params.request.shotId,
			idempotencyKey,
			params.request.sourceImageAssetId,
			params.request.sourceImageSha256,
			cap.gateway,
			cap.modelId,
			estimate.estimatedUsd,
			estimate.estimatedMyrSen,
			attempt,
			JSON.stringify(mapping),
			now,
			now
		)
		.run();

	return { success: true, httpStatus: 201, jobId, deduplicated: false, estimate };
}

export async function authorizePaidVideoPilotSpend(
	db: D1Database,
	params: {
		jobId: string;
		founderActorId: string;
		role: string;
		sessionType: string;
		reservedBudgetSen: number;
		remainingCompanyCeilingSen?: number;
	}
): Promise<{ success: boolean; httpStatus: number; error?: string }> {
	if (!params.founderActorId || params.role !== 'founder' || params.sessionType !== 'veloryn_app_session') {
		return { success: false, httpStatus: 403, error: 'FOUNDER_AUTHORITY_REQUIRED' };
	}
	const ceiling = params.remainingCompanyCeilingSen ?? HARD_CAPITAL_CEILING_SEN;
	if (params.reservedBudgetSen <= 0 || params.reservedBudgetSen > ceiling) {
		return { success: false, httpStatus: 403, error: 'COMPANY_CAPITAL_CEILING_EXCEEDED' };
	}
	// Pilot safeguard: do not authorize full RM200 ceiling for a single shot pilot
	if (params.reservedBudgetSen >= ceiling) {
		return { success: false, httpStatus: 403, error: 'PILOT_RESERVATION_MUST_NOT_CONSUME_FULL_COMPANY_CEILING' };
	}

	const job = await db.prepare('SELECT * FROM paid_video_pilot_jobs WHERE job_id = ?').bind(params.jobId).first<Record<string, unknown>>();
	if (!job) return { success: false, httpStatus: 404, error: 'PILOT_JOB_NOT_FOUND' };
	if (params.reservedBudgetSen < Number(job.estimated_cost_sen)) {
		return { success: false, httpStatus: 400, error: 'INSUFFICIENT_EPISODE_RESERVATION' };
	}

	const now = new Date().toISOString();
	const approvalId = `FAPV-${params.jobId}`;
	const prevAudit = await db
		.prepare('SELECT event_digest FROM event_log ORDER BY rowid DESC LIMIT 1')
		.first<{ event_digest?: string }>()
		.catch(() => null);
	const auditPrepared = await prepareAuditEventStatement(
		db,
		{
			eventType: 'FOUNDER_PAID_VIDEO_APPROVED',
			actorType: 'founder',
			actorId: params.founderActorId,
			businessUnitId: String(job.business_unit_id),
			jobId: params.jobId,
			approvalId,
			correlationId: params.jobId,
			payload: { reservedBudgetSen: params.reservedBudgetSen, modelId: job.model_id },
			outcome: 'SUCCESS',
			reservedCostMyrSen: params.reservedBudgetSen,
		},
		prevAudit?.event_digest || '0'.repeat(64)
	);
	await db.batch([
		db
			.prepare(
				`UPDATE paid_video_pilot_jobs
				 SET status = 'FOUNDER_SPEND_APPROVED', founder_approval_id = ?, reserved_budget_sen = ?, updated_at_utc = ?
				 WHERE job_id = ? AND status = 'PROVIDER_REQUEST_PREPARED'`
			)
			.bind(approvalId, params.reservedBudgetSen, now, params.jobId),
		auditPrepared.statement,
	]);
	return { success: true, httpStatus: 200 };
}

export async function executePaidVideoPilotSubmission(
	db: D1Database,
	provider: FalImageToVideoProvider,
	params: {
		jobId: string;
		imageUrlOrDataUri: string;
		prompt: string;
		durationSec: number;
	}
): Promise<{ success: boolean; httpStatus: number; requestId?: string; error?: string; errorMessage?: string }> {
	if (!provider.isCredentialConfigured()) {
		return { success: false, httpStatus: 500, error: 'MISSING_FAL_KEY_CREDENTIAL' };
	}
	const job = await db.prepare('SELECT * FROM paid_video_pilot_jobs WHERE job_id = ?').bind(params.jobId).first<Record<string, unknown>>();
	if (!job) return { success: false, httpStatus: 404, error: 'PILOT_JOB_NOT_FOUND' };
	if (String(job.status) === 'SUBMITTED' || String(job.status) === 'PROVIDER_PROCESSING' || String(job.status) === 'PROVIDER_COMPLETED') {
		return { success: false, httpStatus: 409, error: `DUPLICATE_PAID_SUBMISSION_BLOCKED (current=${String(job.status)})` };
	}
	if (String(job.status) !== 'FOUNDER_SPEND_APPROVED') {
		return { success: false, httpStatus: 403, error: `FOUNDER_SPEND_APPROVAL_REQUIRED (current=${String(job.status)})` };
	}
	if (Number(job.reserved_budget_sen) < Number(job.estimated_cost_sen)) {
		return { success: false, httpStatus: 403, error: 'INSUFFICIENT_EPISODE_RESERVATION' };
	}

	const now = new Date().toISOString();
	// Atomic claim: prevents duplicate paid submissions for the same job
	const claim = await db
		.prepare("UPDATE paid_video_pilot_jobs SET status = 'SUBMITTED', updated_at_utc = ? WHERE job_id = ? AND status = 'FOUNDER_SPEND_APPROVED'")
		.bind(now, params.jobId)
		.run();
	if ((claim.meta?.changes || 0) === 0) {
		return { success: false, httpStatus: 409, error: 'DUPLICATE_PAID_SUBMISSION_BLOCKED' };
	}

	const res = await provider.submitQueueRequest({
		imageUrlOrDataUri: params.imageUrlOrDataUri,
		prompt: params.prompt,
		durationSec: params.durationSec,
	});
	if (!res.success) {
		await db
			.prepare("UPDATE paid_video_pilot_jobs SET status = 'FAILED', error_code = ?, error_message = ?, updated_at_utc = ? WHERE job_id = ?")
			.bind(res.errorCode || 'FAL_SUBMIT_FAILED', res.errorMessage || 'Submission failed', new Date().toISOString(), params.jobId)
			.run();
		return { success: false, httpStatus: 502, error: res.errorCode, errorMessage: res.errorMessage };
	}

	await db
		.prepare(
			"UPDATE paid_video_pilot_jobs SET status = 'PROVIDER_PROCESSING', provider_request_id = ?, provider_status_url = ?, provider_response_url = ?, updated_at_utc = ? WHERE job_id = ?"
		)
		.bind(res.requestId || '', res.statusUrl || '', res.responseUrl || '', new Date().toISOString(), params.jobId)
		.run();
	return { success: true, httpStatus: 202, requestId: res.requestId };
}

export async function pollPaidVideoPilotInfrastructure(
	db: D1Database,
	provider: FalImageToVideoProvider,
	jobId: string
): Promise<{ status: string; error?: string }> {
	const job = await db.prepare('SELECT * FROM paid_video_pilot_jobs WHERE job_id = ?').bind(jobId).first<Record<string, unknown>>();
	if (!job) return { status: 'NOT_FOUND', error: 'PILOT_JOB_NOT_FOUND' };
	const current = String(job.status);
	if (current !== 'PROVIDER_PROCESSING' && current !== 'SUBMITTED') {
		return { status: current };
	}
	const statusUrl = String(job.provider_status_url || '').trim();
	if (!statusUrl) {
		const now = new Date().toISOString();
		await db
			.prepare(
				"UPDATE paid_video_pilot_jobs SET status = 'FAILED', error_code = 'SUBMIT_INCOMPLETE_NO_PROVIDER_REQUEST_ID', error_message = 'Submission did not persist provider_status_url; manual confirmation required before retry.', updated_at_utc = ? WHERE job_id = ?"
			)
			.bind(now, jobId)
			.run();
		return { status: 'FAILED', error: 'SUBMIT_INCOMPLETE_NO_PROVIDER_REQUEST_ID' };
	}
	const poll = await provider.pollQueueStatus(statusUrl);
	const now = new Date().toISOString();
	if (poll.status === 'COMPLETED') {
		await db.prepare("UPDATE paid_video_pilot_jobs SET status = 'PROVIDER_COMPLETED', updated_at_utc = ? WHERE job_id = ?").bind(now, jobId).run();
		return { status: 'PROVIDER_COMPLETED' };
	}
	if (poll.status === 'FAILED') {
		await db
			.prepare("UPDATE paid_video_pilot_jobs SET status = 'FAILED', error_code = ?, updated_at_utc = ? WHERE job_id = ?")
			.bind(poll.errorCode || 'FAL_PROVIDER_FAILED', now, jobId)
			.run();
		return { status: 'FAILED', error: poll.errorCode };
	}
	return { status: 'PROVIDER_PROCESSING' };
}

export function evaluatePaidVideoTechnicalQa(params: {
	container: string;
	codec: string;
	durationSec: number;
	expectedDurationSec: number;
	resolution: string;
	aspectRatio: string;
	fps: number;
	fileSizeBytes: number;
	sha256: string;
}): PaidVideoTechnicalQaResult {
	const issues: string[] = [];
	if (params.fileSizeBytes <= 0) issues.push('ZERO_BYTE_VIDEO_FILE');
	if (!params.sha256 || params.sha256.length !== 64) issues.push('INVALID_VIDEO_SHA256');
	if (!params.container.toLowerCase().includes('mp4')) issues.push(`UNEXPECTED_CONTAINER: ${params.container}`);
	if (Math.abs(params.durationSec - params.expectedDurationSec) > 1.5) issues.push(`DURATION_DRIFT: ${params.durationSec}s`);
	if (!params.resolution.includes('768') && !params.resolution.includes('720') && !params.resolution.includes('1080')) {
		issues.push(`UNEXPECTED_RESOLUTION: ${params.resolution}`);
	}
	if (params.fps < 16) issues.push(`LOW_FPS: ${params.fps}`);

	return {
		passed: issues.length === 0,
		playable: issues.length === 0,
		container: params.container,
		codec: params.codec,
		durationSec: params.durationSec,
		resolution: params.resolution,
		aspectRatio: params.aspectRatio,
		fps: params.fps,
		fileSizeBytes: params.fileSizeBytes,
		sha256: params.sha256,
		issues,
	};
}

export async function decideFounderSh01Pilot(
	db: D1Database,
	params: {
		jobId: string;
		decision: 'APPROVE_SH01' | 'REGENERATE_SH01' | 'CHANGE_PROVIDER';
		founderActorId: string;
		role: string;
		sessionType: string;
	}
): Promise<{ success: boolean; httpStatus: number; error?: string }> {
	if (!params.founderActorId || params.role !== 'founder' || params.sessionType !== 'veloryn_app_session') {
		return { success: false, httpStatus: 403, error: 'FOUNDER_AUTHORITY_REQUIRED' };
	}
	const nextStatus = params.decision === 'APPROVE_SH01' ? 'APPROVED_BY_FOUNDER' : 'READY_FOR_FOUNDER_REVIEW';
	const now = new Date().toISOString();
	await db
		.prepare('UPDATE paid_video_pilot_jobs SET founder_decision = ?, status = ?, updated_at_utc = ? WHERE job_id = ?')
		.bind(params.decision, nextStatus, now, params.jobId)
		.run();
	return { success: true, httpStatus: 200 };
}
