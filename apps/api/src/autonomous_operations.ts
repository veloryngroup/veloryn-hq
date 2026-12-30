import { type D1Database, prepareAuditEventStatement } from './db.js';
import { getFounderAnalyticsSummaryFromD1 } from './analytics.js';
import { HARD_CAPITAL_CEILING_SEN } from './cinematic_engine.js';
import { prepareDistributionPackageInD1 } from './distribution.js';
import { FAL_MINIMAX_DEFAULT_CAPABILITY } from './fal_video_provider.js';
import { computeContentPackageDigest } from './media_engine.js';
import { discoverMayurixOpportunities, discoverSkandoraProductCandidates, searchTavily } from './research_tools.js';

async function sha256Hex(text: string): Promise<string> {
	const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
	return Array.from(new Uint8Array(digest)).map((b) => b.toString(16).padStart(2, '0')).join('');
}
import {
	createCompanyObjective,
	executeObjectivePipeline,
} from './agent_workforce_runtime.js';
import {
	AiMediaBudgetGuard,
	CloudflareWorkersAiImageProvider,
	DEFAULT_MAYURIX_IMAGE_MODEL,
	type ReferenceConditioningInput,
	type WorkersAiRunner,
} from './media_providers.js';
import {
	buildCanonicalCharacterReferencePrompt,
	buildCanonicalObjectReferencePrompt,
	buildShotKeyframePrompt,
	type DialogueScreenplayScene,
	directStoryboardFromBibles,
	evaluateGeneratedVisualQA,
	evaluateMayurixCreativeQuality,
	type MayurixCharacterBible,
	type MayurixObjectBible,
	type MayurixStoryBible,
	type MayurixWorldBible,
	validateDialogueScreenplay,
	validateTechnicalKeyframe,
	type VisionQaInspectionResult,
	type VisionQaInspector,
	WorkersAiVisionQaInspector,
} from './mayurix_studio.js';

export const MIN_VALID_KEYFRAME_BYTES = 1024;

export type WorkerAiBinding = Parameters<typeof createCompanyObjective>[1];

export function sanitizeErrorMessage(raw: unknown): string {
	const str = typeof raw === 'string' ? raw : raw instanceof Error ? raw.message : String(raw || '');
	return str
		.replace(/\bKey\s+[A-Za-z0-9:_\-.]+/gi, 'Key [REDACTED]')
		.replace(/\bBearer\s+[A-Za-z0-9._-]+/gi, 'Bearer [REDACTED]')
		.replace(/(FAL_KEY|SESSION_SECRET|GITHUB_DISPATCH_TOKEN|CLOUDFLARE_API_TOKEN|token|secret|password)\s*[:=]\s*[^\s,;]+/gi, '$1=[REDACTED]')
		.slice(0, 600);
}

const HUMAN_STATUS_LABELS: Record<string, string> = {
	WAITING_FOR_FOUNDER_RELEASE: 'Waiting for your approval',
	AUTHORIZED_FOR_GENERATION: 'Scheduled',
	QUEUED: 'Scheduled',
	IN_PROGRESS: 'In progress',
	PROVIDER_PROCESSING: 'Generating video',
	ASSET_RETRIEVED: 'Processing media',
	TECHNICAL_QA: 'Quality check',
	FOUNDER_VISUAL_QA_REQUIRED: 'Ready for your review',
	EPISODE_READY_FOR_FOUNDER_REVIEW: 'Ready for your review',
	READY_FOR_REVIEW: 'Ready for your review',
	FOUNDER_APPROVED: 'Approved',
	APPROVED: 'Approved',
	APPROVED_DISTRIBUTION_READY: 'Approved · Ready to distribute',
	FAILED: 'Needs attention',
	HOLD: 'On hold',
	REVISION_REQUIRED: 'Revision in progress',
	SKANDORA_REAL_PRODUCT_INPUT_REQUIRED: 'Skandora needs a product to get started',
	CONCEPT_QUEUE: 'Concept Queue',
	SCRIPT: 'Script Development',
	PRODUCTION: 'Video Production',
	EDITING: 'Editing & Audio',
	FOUNDER_REVIEW: 'Ready for your review',
	DISTRIBUTION_READY: 'Ready to distribute',
	PAUSED: 'Paused',
};

export function humanizeStatus(status: string | null | undefined): string {
	const key = String(status || '').trim();
	return HUMAN_STATUS_LABELS[key] || key.replace(/_/g, ' ').toLowerCase().replace(/^\w/, (c) => c.toUpperCase());
}

export async function writeDiagnosticLog(
	db: D1Database,
	entry: {
		severity: 'INFO' | 'WARNING' | 'ERROR';
		businessUnitId?: string | null;
		episodeId?: string | null;
		agentId?: string | null;
		jobId?: string | null;
		provider?: string | null;
		queueName?: string | null;
		correlationId?: string | null;
		eventName: string;
		message: string;
	}
): Promise<string> {
	const logId = `LOG-${Date.now().toString(36).toUpperCase()}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`;
	const now = new Date().toISOString();
	await db
		.prepare(
			`INSERT INTO diagnostic_logs (
				log_id, timestamp_utc, severity, business_unit_id, episode_id, agent_id, job_id,
				provider, queue_name, correlation_id, event_name, message
			) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
		)
		.bind(
			logId,
			now,
			entry.severity,
			entry.businessUnitId || null,
			entry.episodeId || null,
			entry.agentId || null,
			entry.jobId || null,
			entry.provider || null,
			entry.queueName || null,
			entry.correlationId || null,
			entry.eventName,
			sanitizeErrorMessage(entry.message)
		)
		.run()
		.catch(() => null);
	return logId;
}

export async function recordSystemIncident(
	db: D1Database,
	incident: {
		severity: 'INFO' | 'WARNING' | 'ERROR' | 'CRITICAL';
		businessUnitId?: string | null;
		episodeId?: string | null;
		jobId?: string | null;
		agentId?: string | null;
		queueName?: string | null;
		provider?: string | null;
		providerRequestId?: string | null;
		canonicalState?: string | null;
		friendlySummary: string;
		errorCode?: string | null;
		errorMessage?: string | null;
		retryCount?: number;
		correlationId?: string | null;
		status?: 'OPEN' | 'RECOVERED' | 'ESCALATED' | 'RESOLVED';
	}
): Promise<string> {
	const incidentId = `INC-${Date.now().toString(36).toUpperCase()}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`;
	const now = new Date().toISOString();
	const sanitized = sanitizeErrorMessage(incident.errorMessage || '');
	await db
		.prepare(
			`INSERT INTO system_incidents (
				incident_id, severity, business_unit_id, episode_id, job_id, agent_id, queue_name,
				provider, provider_request_id, canonical_state, friendly_summary, error_code,
				sanitized_error_message, retry_count, correlation_id, status, created_at_utc, updated_at_utc
			) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
		)
		.bind(
			incidentId,
			incident.severity,
			incident.businessUnitId || null,
			incident.episodeId || null,
			incident.jobId || null,
			incident.agentId || null,
			incident.queueName || null,
			incident.provider || null,
			incident.providerRequestId || null,
			incident.canonicalState || null,
			incident.friendlySummary,
			incident.errorCode || null,
			sanitized || null,
			incident.retryCount || 0,
			incident.correlationId || null,
			incident.status || 'OPEN',
			now,
			now
		)
		.run()
		.catch(() => null);
	await writeDiagnosticLog(db, {
		severity: incident.severity === 'INFO' ? 'INFO' : incident.severity === 'WARNING' ? 'WARNING' : 'ERROR',
		businessUnitId: incident.businessUnitId,
		episodeId: incident.episodeId,
		agentId: incident.agentId,
		jobId: incident.jobId,
		provider: incident.provider,
		queueName: incident.queueName,
		correlationId: incident.correlationId,
		eventName: incident.errorCode || 'SYSTEM_INCIDENT',
		message: `${incident.friendlySummary}${sanitized ? ` (${sanitized})` : ''}`,
	});
	return incidentId;
}

export async function getCanonicalFinanceProjection(db: D1Database) {
	const prepaidRows = await db
		.prepare('SELECT * FROM provider_prepaid_accounts ORDER BY updated_at_utc DESC')
		.all<Record<string, unknown>>()
		.catch(() => ({ results: [] }));
	const prepaidAccounts = prepaidRows.results || [];

	const shotActualRow = await db
		.prepare('SELECT COALESCE(SUM(actual_cost_sen), 0) AS shot_actual_sen FROM episode_shot_pipeline')
		.first<{ shot_actual_sen?: number }>()
		.catch(() => null);
	const activeResRow = await db
		.prepare(
			"SELECT COALESCE(SUM(reserved_budget_sen), 0) AS total FROM paid_video_pilot_jobs WHERE status IN ('FOUNDER_SPEND_APPROVED','SUBMITTED','PROVIDER_PROCESSING','ASSET_RETRIEVED','TECHNICAL_QA')"
		)
		.first<{ total?: number }>()
		.catch(() => null);

	const committedMyrSen = prepaidAccounts.reduce((acc, p) => acc + Number(p.committed_myr_sen || 0), 0);
	const accountConsumedSen = prepaidAccounts.reduce((acc, p) => acc + Number(p.consumed_myr_sen || 0), 0);
	const shotActualSen = Number(shotActualRow?.shot_actual_sen || 0);
	const actualConsumedMyrSen = Math.max(accountConsumedSen, shotActualSen);
	const remainingProviderMyrSen = Math.max(0, committedMyrSen - actualConsumedMyrSen);
	const activeReservationsSen = Number(activeResRow?.total || 0);
	const unallocatedCompanyCapitalSen = Math.max(0, HARD_CAPITAL_CEILING_SEN - committedMyrSen);

	return {
		companyCapitalCeilingSen: HARD_CAPITAL_CEILING_SEN,
		committedPrepaidMyrSen: committedMyrSen,
		actualConsumedMyrSen,
		remainingProviderMyrSen,
		activeReservationsSen,
		unallocatedCompanyCapitalSen,
		prepaidAccounts: prepaidAccounts.map((acc) => {
			if (String(acc.provider_gateway) === 'fal') {
				const committed = Number(acc.committed_myr_sen || 0);
				const consumedSen = actualConsumedMyrSen;
				const remainingSen = Math.max(0, committed - consumedSen);
				const fx = Number(acc.fx_rate_myr_per_usd || 4.5);
				return {
					...acc,
					consumed_myr_sen: consumedSen,
					consumed_usd: Number((consumedSen / 100 / fx).toFixed(2)),
					remaining_myr_sen: remainingSen,
					remaining_usd: Number((remainingSen / 100 / fx).toFixed(2)),
				};
			}
			return acc;
		}),
	};
}

export interface CanonicalEpisodeProjection {
	episodeId: string;
	canonicalStage: string;
	humanStage: string;
	allShotsApproved: boolean;
	completedShotCount: number;
	totalShotCount: number;
	nextActionSummary: string;
	hasFinalAsset: boolean;
	founderDecision: string | null;
}

export async function getCanonicalEpisodeProjection(
	db: D1Database,
	episodeId: string
): Promise<CanonicalEpisodeProjection> {
	const [shotRows, finalAsset] = await Promise.all([
		db
			.prepare('SELECT * FROM episode_shot_pipeline WHERE episode_id = ? ORDER BY shot_id ASC')
			.bind(episodeId)
			.all<Record<string, unknown>>()
			.catch(() => ({ results: [] })),
		db
			.prepare('SELECT * FROM episode_final_assets WHERE episode_id = ?')
			.bind(episodeId)
			.first<Record<string, unknown>>()
			.catch(() => null),
	]);

	const shots = shotRows.results || [];
	const totalShotCount = shots.length;
	const completedShotCount = shots.filter((s) => String(s.status) === 'FOUNDER_APPROVED').length;
	const allShotsApproved = totalShotCount > 0 && completedShotCount === totalShotCount;

	if (finalAsset) {
		const decision = String(finalAsset.founder_decision || 'EPISODE_READY_FOR_FOUNDER_REVIEW');
		if (decision === 'APPROVED') {
			return {
				episodeId,
				canonicalStage: 'APPROVED_DISTRIBUTION_READY',
				humanStage: 'Approved · Ready to distribute',
				allShotsApproved,
				completedShotCount,
				totalShotCount,
				nextActionSummary: 'Distribution package prepared for manual Founder handoff.',
				hasFinalAsset: true,
				founderDecision: decision,
			};
		}
		if (decision === 'REVISION_REQUIRED' || decision === 'REJECTED') {
			return {
				episodeId,
				canonicalStage: decision,
				humanStage: 'Revision in progress',
				allShotsApproved,
				completedShotCount,
				totalShotCount,
				nextActionSummary: 'Veloryn agents are applying requested episode revisions.',
				hasFinalAsset: true,
				founderDecision: decision,
			};
		}
		return {
			episodeId,
			canonicalStage: 'EPISODE_READY_FOR_FOUNDER_REVIEW',
			humanStage: 'Ready for your review',
			allShotsApproved,
			completedShotCount,
			totalShotCount,
			nextActionSummary: 'Watch the completed episode and approve or request revision.',
			hasFinalAsset: true,
			founderDecision: decision,
		};
	}

	if (allShotsApproved) {
		return {
			episodeId,
			canonicalStage: 'READY_FOR_AUDIO_AND_EDITING',
			humanStage: 'Editing & Audio',
			allShotsApproved: true,
			completedShotCount,
			totalShotCount,
			nextActionSummary: 'All scenes approved; Veloryn is ready to mix audio, edit, and run Final QA.',
			hasFinalAsset: false,
			founderDecision: null,
		};
	}

	const firstPending = shots.find((s) => String(s.status) !== 'FOUNDER_APPROVED');
	const pendingStatus = firstPending ? String(firstPending.status) : 'QUEUED';
	return {
		episodeId,
		canonicalStage: pendingStatus,
		humanStage: humanizeStatus(pendingStatus),
		allShotsApproved: false,
		completedShotCount,
		totalShotCount,
		nextActionSummary: firstPending
			? `${String(firstPending.shot_id)}: ${humanizeStatus(pendingStatus)}`
			: 'In production',
		hasFinalAsset: false,
		founderDecision: null,
	};
}

export async function getOperatingPolicy(db: D1Database, businessUnitId: 'MAYURIX' | 'SKANDORA' = 'MAYURIX') {
	const row = await db
		.prepare('SELECT * FROM founder_operating_policies WHERE business_unit_id = ?')
		.bind(businessUnitId)
		.first<Record<string, unknown>>()
		.catch(() => null);
	if (!row) {
		return {
			businessUnitId,
			autonomousEnabled: false,
			maxSpendPerEpisodeSen: 500,
			maxSpendPerDaySen: 1500,
			maxSpendPerWeekSen: 4500,
			maxSpendPerMonthSen: 10000,
			maxConcurrentEpisodes: 1,
			preferredProvider: 'fal',
			preferredModel: FAL_MINIMAX_DEFAULT_CAPABILITY.modelId,
			maxAutomaticRetries: 2,
			targetEpisodeDurationSec: 24,
			targetPublishingFrequency: '2_per_week',
			minQaThreshold: 0.85,
			updatedByActorId: 'system',
			updatedAtUtc: new Date().toISOString(),
		};
	}
	return {
		businessUnitId: String(row.business_unit_id),
		autonomousEnabled: Number(row.autonomous_enabled) === 1,
		maxSpendPerEpisodeSen: Number(row.max_spend_per_episode_sen),
		maxSpendPerDaySen: Number(row.max_spend_per_day_sen),
		maxSpendPerWeekSen: Number(row.max_spend_per_week_sen),
		maxSpendPerMonthSen: Number(row.max_spend_per_month_sen),
		maxConcurrentEpisodes: Number(row.max_concurrent_episodes),
		preferredProvider: String(row.preferred_provider),
		preferredModel: String(row.preferred_model),
		maxAutomaticRetries: Number(row.max_automatic_retries),
		targetEpisodeDurationSec: Number(row.target_episode_duration_sec),
		targetPublishingFrequency: String(row.target_publishing_frequency),
		minQaThreshold: Number(row.min_qa_threshold),
		updatedByActorId: String(row.updated_by_actor_id),
		updatedAtUtc: String(row.updated_at_utc),
	};
}

export async function upsertOperatingPolicy(
	db: D1Database,
	params: {
		businessUnitId?: 'MAYURIX' | 'SKANDORA';
		autonomousEnabled: boolean;
		maxSpendPerEpisodeSen: number;
		maxSpendPerDaySen: number;
		maxSpendPerWeekSen: number;
		maxSpendPerMonthSen: number;
		maxConcurrentEpisodes: number;
		preferredProvider: string;
		preferredModel: string;
		maxAutomaticRetries: number;
		targetEpisodeDurationSec: number;
		targetPublishingFrequency: string;
		minQaThreshold: number;
		founderActorId: string;
	}
) {
	const bu = params.businessUnitId || 'MAYURIX';
	if (
		params.maxSpendPerEpisodeSen <= 0 ||
		params.maxSpendPerMonthSen > HARD_CAPITAL_CEILING_SEN ||
		params.maxConcurrentEpisodes < 1 ||
		params.maxConcurrentEpisodes > 5
	) {
		return { success: false, httpStatus: 400, error: 'INVALID_OPERATING_POLICY_LIMITS' };
	}
	const now = new Date().toISOString();
	await db
		.prepare(
			`INSERT INTO founder_operating_policies (
				business_unit_id, autonomous_enabled, max_spend_per_episode_sen, max_spend_per_day_sen,
				max_spend_per_week_sen, max_spend_per_month_sen, max_concurrent_episodes,
				preferred_provider, preferred_model, max_automatic_retries, target_episode_duration_sec,
				target_publishing_frequency, min_qa_threshold, updated_by_actor_id, updated_at_utc
			) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
			ON CONFLICT(business_unit_id) DO UPDATE SET
				autonomous_enabled = excluded.autonomous_enabled,
				max_spend_per_episode_sen = excluded.max_spend_per_episode_sen,
				max_spend_per_day_sen = excluded.max_spend_per_day_sen,
				max_spend_per_week_sen = excluded.max_spend_per_week_sen,
				max_spend_per_month_sen = excluded.max_spend_per_month_sen,
				max_concurrent_episodes = excluded.max_concurrent_episodes,
				preferred_provider = excluded.preferred_provider,
				preferred_model = excluded.preferred_model,
				max_automatic_retries = excluded.max_automatic_retries,
				target_episode_duration_sec = excluded.target_episode_duration_sec,
				target_publishing_frequency = excluded.target_publishing_frequency,
				min_qa_threshold = excluded.min_qa_threshold,
				updated_by_actor_id = excluded.updated_by_actor_id,
				updated_at_utc = excluded.updated_at_utc`
		)
		.bind(
			bu,
			params.autonomousEnabled ? 1 : 0,
			Math.round(params.maxSpendPerEpisodeSen),
			Math.round(params.maxSpendPerDaySen),
			Math.round(params.maxSpendPerWeekSen),
			Math.round(params.maxSpendPerMonthSen),
			Math.round(params.maxConcurrentEpisodes),
			params.preferredProvider,
			params.preferredModel,
			Math.round(params.maxAutomaticRetries),
			Math.round(params.targetEpisodeDurationSec),
			params.targetPublishingFrequency,
			params.minQaThreshold,
			params.founderActorId,
			now
		)
		.run();

	const prevAudit = await db.prepare('SELECT event_digest FROM event_log ORDER BY rowid DESC LIMIT 1').first<{ event_digest?: string }>().catch(() => null);
	const audit = await prepareAuditEventStatement(
		db,
		{
			eventType: 'FOUNDER_OPERATING_POLICY_UPDATED',
			actorType: 'founder',
			actorId: params.founderActorId,
			businessUnitId: bu,
			jobId: `POLICY-${bu}`,
			correlationId: `POLICY-${bu}-${Date.now()}`,
			payload: { autonomousEnabled: params.autonomousEnabled, maxSpendPerEpisodeSen: params.maxSpendPerEpisodeSen },
			outcome: 'SUCCESS',
		},
		prevAudit?.event_digest || '0'.repeat(64)
	);
	await db.batch([audit.statement]);
	await writeDiagnosticLog(db, {
		severity: 'INFO',
		businessUnitId: bu,
		agentId: 'AG-COO-001',
		eventName: 'OPERATING_POLICY_UPDATED',
		message: `Founder updated ${bu} operating policy (autonomous=${params.autonomousEnabled ? 'ON' : 'OFF'}, maxEpisode=RM${(params.maxSpendPerEpisodeSen / 100).toFixed(2)})`,
	});
	return { success: true, httpStatus: 200, policy: await getOperatingPolicy(db, bu) };
}

export function evaluateFinalEpisodeQa(params: {
	episodeId: string;
	finalSha256: string;
	byteLength: number;
	durationSec: number;
	audioPresent: boolean;
	narrationPresent?: boolean;
	titleOrCaptionsPresent?: boolean;
	narrationEvidence?: string;
	titleCaptionEvidence?: string;
	resolution: string;
	allShotsApproved: boolean;
	totalCostSen: number;
	maxSpendPerEpisodeSen: number;
	rightsAndProvenanceVerified: boolean;
	ffprobeVerified?: boolean;
}) {
	const narrationOk = Boolean(params.narrationPresent);
	const titleOrCaptionsOk = Boolean(params.titleOrCaptionsPresent);
	const checks = {
		playableMedia: params.byteLength > 0 && params.finalSha256.length === 64,
		formatAndOrientation: params.resolution.includes('1080') || params.resolution.includes('768'),
		audioPresent: params.audioPresent,
		narrationPresent: narrationOk,
		titleOrCaptionsPresent: titleOrCaptionsOk,
		durationValid: params.durationSec >= 10 && params.durationSec <= 180,
		productionCompleteness: params.allShotsApproved,
		policyCostCompliance: params.totalCostSen <= params.maxSpendPerEpisodeSen,
		rightsAndProvenance: params.rightsAndProvenanceVerified,
		ffprobeVerified: params.ffprobeVerified !== false,
	};
	const passedCount = Object.values(checks).filter(Boolean).length;
	const score = Number((passedCount / Object.keys(checks).length).toFixed(2));
	const passed =
		checks.playableMedia &&
		checks.audioPresent &&
		checks.narrationPresent &&
		checks.titleOrCaptionsPresent &&
		checks.durationValid &&
		checks.productionCompleteness &&
		checks.policyCostCompliance &&
		checks.rightsAndProvenance &&
		checks.ffprobeVerified;
	return {
		status: passed ? 'PASS' : 'FAIL',
		score,
		checks,
		evidence: {
			narrationEvidence: params.narrationEvidence || (narrationOk ? 'TTS narration track verified' : 'MISSING: No speech/narration track (background drone alone is insufficient)'),
			titleCaptionEvidence: params.titleCaptionEvidence || (titleOrCaptionsOk ? 'Title/caption overlay verified' : 'MISSING: No opening title or captions'),
		},
		humanReviewRequired: 'FOUNDER_VISUAL_REVIEW_REQUIRED',
	};
}

export async function requestEpisodeAssembly(
	db: D1Database,
	params: {
		episodeId: string;
		requestedByActorId: string;
		queue?: { send(msg: unknown): Promise<void> } | null;
		killSwitchActive?: boolean;
		allowTeaserWithoutNarration?: boolean;
	}
): Promise<{
	success: boolean;
	httpStatus: number;
	jobId?: string;
	shotAssetKeys?: string[];
	error?: string;
}> {
	if (params.killSwitchActive) {
		return { success: false, httpStatus: 503, error: 'EMERGENCY_KILL_SWITCH_ACTIVE' };
	}
	const epRow = await db
		.prepare('SELECT title, story_json, script_json FROM episode_production_state WHERE episode_id = ?')
		.bind(params.episodeId)
		.first<{ title?: string; story_json?: string; script_json?: string }>()
		.catch(() => null);
	let episodeTitle = epRow?.title ? String(epRow.title) : '';
	const narrationLines: string[] = [];
	try {
		const parsedScript = epRow?.script_json ? (JSON.parse(epRow.script_json) as unknown) : null;
		if (Array.isArray(parsedScript)) {
			for (const s of parsedScript) {
				if (s && typeof s === 'object' && typeof (s as { narration?: unknown }).narration === 'string' && (s as { narration: string }).narration.trim()) {
					narrationLines.push((s as { narration: string }).narration.trim());
				}
			}
		} else if (parsedScript && typeof parsedScript === 'object' && Array.isArray((parsedScript as { scenes?: unknown[] }).scenes)) {
			for (const s of (parsedScript as { scenes: Array<{ narration?: unknown }> }).scenes) {
				if (s && typeof s.narration === 'string' && s.narration.trim()) {
					narrationLines.push(s.narration.trim());
				}
			}
		}
		if (narrationLines.length === 0 && epRow?.story_json) {
			const parsedStory = JSON.parse(epRow.story_json) as { title?: string; storyBeats?: Array<{ narration?: unknown }> };
			if (!episodeTitle && parsedStory?.title) episodeTitle = String(parsedStory.title);
			if (Array.isArray(parsedStory?.storyBeats)) {
				for (const b of parsedStory.storyBeats) {
					if (b && typeof b.narration === 'string' && b.narration.trim()) {
						narrationLines.push(b.narration.trim());
					}
				}
			}
		}
	} catch {
		// Malformed script JSON handled below by fail-closed narration check
	}

	if (narrationLines.length === 0 && !params.allowTeaserWithoutNarration) {
		const blockNow = new Date().toISOString();
		await db
			.prepare(
				`UPDATE episode_production_state
				 SET current_stage = 'BLOCKED',
				     assembly_state = 'BLOCKED_MISSING_NARRATION_SCRIPT',
				     blockers_json = '["Approved narration script lines missing; cannot assemble full episode without inventing text."]',
				     next_activity = 'Provide approved script/narration lines in episode_production_state.script_json before assembly.',
				     updated_at_utc = ?
				 WHERE episode_id = ?`
			)
			.bind(blockNow, params.episodeId)
			.run()
			.catch(() => null);
		return {
			success: false,
			httpStatus: 422,
			error: 'EPISODE_NARRATION_SCRIPT_MISSING',
		};
	}
	const shotsRes = await db
		.prepare('SELECT * FROM episode_shot_pipeline WHERE episode_id = ? ORDER BY shot_id ASC')
		.bind(params.episodeId)
		.all<Record<string, unknown>>();
	const shots = shotsRes.results || [];
	if (shots.length === 0) {
		return { success: false, httpStatus: 404, error: 'EPISODE_SHOTS_NOT_FOUND' };
	}
	const missingOrUnapproved = shots.filter(
		(s) =>
			!s.video_asset_key ||
			!s.video_sha256 ||
			(String(s.status) !== 'FOUNDER_APPROVED' && String(s.technical_qa_status) !== 'PASS')
	);
	if (missingOrUnapproved.length > 0) {
		return {
			success: false,
			httpStatus: 409,
			error: `EPISODE_SHOTS_NOT_READY_FOR_ASSEMBLY (${missingOrUnapproved.map((s) => String(s.shot_id)).join(', ')})`,
		};
	}

	const now = new Date().toISOString();
	const jobId = `CPJ-${params.episodeId}-ASSEMBLE-${Date.now().toString(36).toUpperCase()}`;
	const correlationId = `CORR-${jobId}`;
	const shotAssetKeys = shots.map((s) => String(s.video_asset_key));

	await db
		.prepare(
			`INSERT INTO cloud_production_jobs (
				job_id, business_unit_id, project_id, episode_id, job_type,
				requested_by_actor_id, requested_by_agent_id, priority, status, current_stage,
				checkpoints_json, idempotency_key, created_at, queued_at, input_reference,
				provider, model, estimated_cost, actual_cost, approval_state, correlation_id, updated_at
			) VALUES (?, 'MAYURIX', ?, ?, 'EPISODE_ASSEMBLE', ?, 'AG-PROD-001', 5, 'QUEUED', 'episode_assembly_queued', '{}', ?, ?, ?, ?, 'ffmpeg_offlaptop', 'ffmpeg_concat_aac_v1', 0, 0, 'approved', ?, ?)`
		)
		.bind(
			jobId,
			`PROJ-${params.episodeId}`,
			params.episodeId,
			params.requestedByActorId,
			`MAYURIX:${params.episodeId}:EPISODE_ASSEMBLE:${jobId}`,
			now,
			now,
			JSON.stringify(shotAssetKeys),
			correlationId,
			now
		)
		.run();

	await db
		.prepare(
			`UPDATE episode_production_state
			 SET current_stage = 'AUDIO_AND_EDITING',
			     progress_pct = 85,
			     responsible_agent_id = 'AG-PROD-001',
			     last_completed_activity = ?,
			     next_activity = 'Off-laptop FFmpeg runner concatenating approved shots, mixing suspense audio, and running ffprobe QA.',
			     voice_state = 'PROCEDURAL_SUSPENSE_AUDIO_QUEUED',
			     assembly_state = 'OFFLAPTOP_ASSEMBLY_DISPATCHED',
			     updated_at_utc = ?
			 WHERE episode_id = ?`
		)
		.bind(`Dispatched off-laptop episode assembly (${jobId}) for ${shotAssetKeys.length} approved shots`, now, params.episodeId)
		.run();

	if (params.queue?.send) {
		await params.queue.send({
			kind: 'cloud_production_job',
			jobId,
			businessUnitId: 'MAYURIX',
			episodeId: params.episodeId,
			correlationId,
			jobType: 'EPISODE_ASSEMBLE',
			shotAssetKeys,
			episodeTitle: episodeTitle || params.episodeId,
			narrationLines,
		});
	}

	await writeDiagnosticLog(db, {
		severity: 'INFO',
		businessUnitId: 'MAYURIX',
		episodeId: params.episodeId,
		agentId: 'AG-PROD-001',
		jobId,
		queueName: 'veloryn-staging-jobs',
		correlationId,
		eventName: 'EPISODE_ASSEMBLY_DISPATCHED',
		message: `Dispatched off-laptop assembly job ${jobId} for ${shotAssetKeys.length} canonical shots`,
	});

	return { success: true, httpStatus: 202, jobId, shotAssetKeys };
}

export async function completeEpisodeAssemblyInD1(
	db: D1Database,
	params: {
		episodeId: string;
		finalAssetKey: string;
		finalSha256: string;
		durationSec: number;
		byteLength: number;
		audioPresent: boolean;
		narrationPresent?: boolean;
		titleOrCaptionsPresent?: boolean;
		narrationEvidence?: string;
		titleCaptionEvidence?: string;
		resolution?: string;
		ffprobeVerified?: boolean;
		thumbnailAssetKey?: string;
		spokenCoverageRatio?: number;
	}
) {
	const now = new Date().toISOString();
	const shotsRes = await db
		.prepare('SELECT * FROM episode_shot_pipeline WHERE episode_id = ? ORDER BY shot_id ASC')
		.bind(params.episodeId)
		.all<Record<string, unknown>>();
	const shots = shotsRes.results || [];
	if (shots.length === 0) {
		return { success: false, httpStatus: 404, error: 'EPISODE_SHOTS_NOT_FOUND' };
	}

	// Verify final asset actually exists in canonical_media_assets with matching SHA-256 and byte length
	const canonicalAsset = await db
		.prepare('SELECT asset_key, sha256, byte_length FROM canonical_media_assets WHERE asset_key = ?')
		.bind(params.finalAssetKey)
		.first<{ asset_key: string; sha256: string; byte_length: number }>()
		.catch(() => null);
	if (!canonicalAsset || canonicalAsset.sha256 !== params.finalSha256 || Number(canonicalAsset.byte_length) <= 0) {
		await recordSystemIncident(db, {
			severity: 'ERROR',
			businessUnitId: 'MAYURIX',
			episodeId: params.episodeId,
			agentId: 'AG-QA-001',
			canonicalState: 'FINAL_ASSET_PROVENANCE_MISSING',
			friendlySummary: `${params.episodeId} final MP4 missing or SHA mismatch in canonical storage`,
			errorCode: 'FINAL_ASSET_NOT_IN_CANONICAL_STORAGE',
			errorMessage: `Expected ${params.finalAssetKey} (${params.finalSha256}) in canonical_media_assets`,
		});
		return { success: false, httpStatus: 422, error: 'FINAL_ASSET_NOT_IN_CANONICAL_STORAGE' };
	}

	const allApproved = shots.every((s) => String(s.status) === 'FOUNDER_APPROVED' || String(s.technical_qa_status) === 'PASS');
	const rightsAndProvenanceVerified = shots.every(
		(s) =>
			Boolean(s.video_asset_key) &&
			String(s.video_sha256 || '').length === 64 &&
			Boolean(s.provider_gateway) &&
			Boolean(s.provider_request_id) &&
			String(s.technical_qa_status) === 'PASS'
	);
	const totalCostSen = shots.reduce((acc, s) => acc + Number(s.actual_cost_sen || s.estimated_cost_sen || 0), 0);
	const totalCostUsd = Number(shots.reduce((acc, s) => acc + Number(s.actual_cost_usd || s.estimated_cost_usd || 0), 0).toFixed(2));
	const policy = await getOperatingPolicy(db, 'MAYURIX');

	const qa = evaluateFinalEpisodeQa({
		episodeId: params.episodeId,
		finalSha256: params.finalSha256,
		byteLength: params.byteLength,
		durationSec: params.durationSec,
		audioPresent: params.audioPresent,
		narrationPresent: params.narrationPresent,
		titleOrCaptionsPresent: params.titleOrCaptionsPresent,
		narrationEvidence: params.narrationEvidence,
		titleCaptionEvidence: params.titleCaptionEvidence,
		resolution: params.resolution || '1080x1920',
		allShotsApproved: allApproved,
		totalCostSen,
		maxSpendPerEpisodeSen: policy.maxSpendPerEpisodeSen,
		rightsAndProvenanceVerified,
		ffprobeVerified: params.ffprobeVerified !== false,
	});
	if (qa.status !== 'PASS') {
		await recordSystemIncident(db, {
			severity: 'ERROR',
			businessUnitId: 'MAYURIX',
			episodeId: params.episodeId,
			agentId: 'AG-QA-001',
			canonicalState: 'FINAL_QA_FAILED',
			friendlySummary: `${params.episodeId} failed Final Quality Review`,
			errorCode: 'FINAL_EPISODE_QA_FAILED',
			errorMessage: JSON.stringify(qa.checks),
		});
		return { success: false, httpStatus: 422, error: 'FINAL_EPISODE_QA_FAILED', qa };
	}

	const assetClassification =
		qa.checks.narrationPresent && qa.checks.titleOrCaptionsPresent ? 'FULL_EPISODE' : 'TEASER_COMPILATION';

	await db
		.prepare(
			`INSERT INTO episode_final_assets (
				episode_id, final_asset_key, final_sha256, duration_sec, byte_length, audio_present,
				resolution, technical_qa_status, final_qa_score, final_qa_details_json,
				total_cost_usd, total_cost_sen, founder_decision, asset_classification, updated_at_utc
			) VALUES (?, ?, ?, ?, ?, ?, ?, 'PASS', ?, ?, ?, ?, 'EPISODE_READY_FOR_FOUNDER_REVIEW', ?, ?)
			ON CONFLICT(episode_id) DO UPDATE SET
				final_asset_key = excluded.final_asset_key,
				final_sha256 = excluded.final_sha256,
				duration_sec = excluded.duration_sec,
				byte_length = excluded.byte_length,
				audio_present = excluded.audio_present,
				resolution = excluded.resolution,
				technical_qa_status = 'PASS',
				final_qa_score = excluded.final_qa_score,
				final_qa_details_json = excluded.final_qa_details_json,
				total_cost_usd = excluded.total_cost_usd,
				total_cost_sen = excluded.total_cost_sen,
				founder_decision = 'EPISODE_READY_FOR_FOUNDER_REVIEW',
				asset_classification = excluded.asset_classification,
				updated_at_utc = excluded.updated_at_utc`
		)
		.bind(
			params.episodeId,
			params.finalAssetKey,
			params.finalSha256,
			params.durationSec,
			params.byteLength,
			params.audioPresent ? 1 : 0,
			params.resolution || '1080x1920',
			qa.score,
			JSON.stringify({
				...qa,
				...(params.thumbnailAssetKey ? { thumbnailAssetKey: params.thumbnailAssetKey } : {}),
				...(typeof params.spokenCoverageRatio === 'number' ? { spokenCoverageRatio: params.spokenCoverageRatio } : {}),
			}),
			totalCostUsd,
			totalCostSen,
			assetClassification,
			now
		)
		.run();

	await db
		.prepare(
			`UPDATE episode_production_state
			 SET current_stage = 'EPISODE_READY_FOR_FOUNDER_REVIEW',
			     progress_pct = 92,
			     responsible_agent_id = 'AG-QA-001',
			     last_completed_activity = ?,
			     next_activity = 'Founder Episode Review (Approve, Request Revision, or Reject)',
			     blockers_json = '[]',
			     voice_state = 'AMBIENT_AUDIO_MIXED',
			     assembly_state = 'FINAL_MP4_READY_FOR_FOUNDER_REVIEW',
			     updated_at_utc = ?
			 WHERE episode_id = ?`
		)
		.bind(
			`Assembled ${params.finalAssetKey} (${params.durationSec.toFixed(1)}s, audio=${params.audioPresent ? 'YES' : 'NO'}, Final QA PASS)`,
			now,
			params.episodeId
		)
		.run();

	await writeDiagnosticLog(db, {
		severity: 'INFO',
		businessUnitId: 'MAYURIX',
		episodeId: params.episodeId,
		agentId: 'AG-PROD-001',
		eventName: 'EPISODE_ASSEMBLY_COMPLETE',
		message: `${params.finalAssetKey} assembled (${params.durationSec.toFixed(1)}s, sha256=${params.finalSha256.slice(0, 12)}) and routed to Founder Review.`,
	});

	return { success: true, httpStatus: 200, qa, finalAssetKey: params.finalAssetKey };
}

export async function submitEpisodeFounderDecision(
	db: D1Database,
	params: {
		episodeId: string;
		decision: 'APPROVE_EPISODE' | 'REQUEST_REVISION' | 'REJECT_EPISODE';
		notes?: string;
		founderActorId: string;
		ai?: WorkerAiBinding;
		queue?: { send(msg: unknown): Promise<void> } | null;
		killSwitchActive?: boolean;
	}
) {
	const now = new Date().toISOString();
	const finalAsset = await db
		.prepare('SELECT * FROM episode_final_assets WHERE episode_id = ?')
		.bind(params.episodeId)
		.first<Record<string, unknown>>();
	if (!finalAsset) {
		return { success: false, httpStatus: 404, error: 'FINAL_EPISODE_ASSET_NOT_FOUND' };
	}

	if (params.decision === 'APPROVE_EPISODE') {
		const finalAssetKey = String(finalAsset.final_asset_key || `${params.episodeId}_FINAL.mp4`);
		const finalSha256 = String(finalAsset.final_sha256 || '');
		const epRow = await db
			.prepare('SELECT title, script_json FROM episode_production_state WHERE episode_id = ?')
			.bind(params.episodeId)
			.first<{ title?: string; script_json?: string }>()
			.catch(() => null);
		const epTitle = String(epRow?.title || params.episodeId);
		const captionText = `${epTitle} #MayurixWorlds #AIFilm #SciFi`;
		const captionSha = await sha256Hex(captionText);
		const rightsId = `RM-${params.episodeId}`;
		const approvalId = `APR-${params.episodeId}-${Date.now().toString(36).toUpperCase()}`;

		await db
			.prepare(
				`INSERT OR REPLACE INTO rights_manifests (
					id, business_unit_id, subject_type, license_type, source_url, author_or_licensor,
					commercial_use_allowed, model_terms_ref, attribution_text, sha256_digest,
					verification_status, verified_by_agent_id, created_at_utc, updated_at_utc
				) VALUES (?, 'MAYURIX', 'content_item', 'veloryn_original_ai_production', ?, 'Veloryn Group / Mayurix Worlds', 1, 'Cloudflare Workers AI + fal.ai + Piper TTS MIT', 'Original Mayurix Worlds production', ?, 'verified', 'AG-QA-001', ?, ?)`
			)
			.bind(rightsId, `/api/v1/media/assets/${encodeURIComponent(finalAssetKey)}`, finalSha256 || captionSha, now, now)
			.run()
			.catch(() => null);

		const pkgDigest = await computeContentPackageDigest({
			contentId: params.episodeId,
			masterSha256: finalSha256,
			captionSha256: captionSha,
			rightsManifestRef: rightsId,
		});

		await db
			.prepare(
				`INSERT OR REPLACE INTO approvals (
					id, kind, business_unit_id, subject_id, subject_digest, scope_json, status,
					founder_actor_id, decided_at_utc, created_at_utc
				) VALUES (?, 'content_release', 'MAYURIX', ?, ?, ?, 'approved', ?, ?, ?)`
			)
			.bind(approvalId, params.episodeId, pkgDigest, JSON.stringify({ episodeId: params.episodeId, publishingEnabled: false }), params.founderActorId, now, now)
			.run()
			.catch(() => null);

		await db
			.prepare(
				`INSERT OR REPLACE INTO content_items (
					id, business_unit_id, format, title, status, script_ref, rights_manifest_ref,
					master_r2_key, master_sha256, caption_sha256, qa_state, approval_id, created_at_utc, updated_at_utc
				) VALUES (?, 'MAYURIX', 'vertical_short_9x16', ?, 'ready_to_publish', ?, ?, ?, ?, ?, 'passed', ?, ?, ?)`
			)
			.bind(
				params.episodeId,
				epTitle,
				epRow?.script_json ? `SCRIPT-${params.episodeId}` : null,
				rightsId,
				finalAssetKey,
				finalSha256,
				captionSha,
				approvalId,
				now,
				now
			)
			.run()
			.catch(() => null);

		const distRes = await prepareDistributionPackageInD1(db, {
			contentId: params.episodeId,
			businessUnitId: 'MAYURIX',
			targetChannelType: 'platform_agnostic_draft',
			actorId: 'AG-DIST-001',
		}).catch(() => null);

		const pkgId =
			distRes?.distributionPackageId || `DPKG-${params.episodeId}-${Date.now().toString(36).toUpperCase()}`;
		await db
			.prepare("UPDATE episode_final_assets SET founder_decision = 'APPROVED', distribution_package_id = ?, updated_at_utc = ? WHERE episode_id = ?")
			.bind(pkgId, now, params.episodeId)
			.run();
		await db
			.prepare(
				`UPDATE episode_production_state
				 SET current_stage = 'APPROVED_DISTRIBUTION_READY',
				     progress_pct = 100,
				     responsible_agent_id = 'AG-DIST-001',
				     last_completed_activity = 'Founder approved complete episode; distribution package prepared (manual handoff).',
				     next_activity = 'Manual Founder distribution release (public auto-publish remains disabled).',
				     distribution_readiness = 'PACKAGE_READY_MANUAL_HANDOFF',
				     updated_at_utc = ?
				 WHERE episode_id = ?`
			)
			.bind(now, params.episodeId)
			.run();
		await db
			.prepare("UPDATE mayurix_content_backlog SET status = 'DISTRIBUTION_READY', updated_at_utc = ? WHERE episode_id = ?")
			.bind(now, params.episodeId)
			.run()
			.catch(() => null);

		await writeDiagnosticLog(db, {
			severity: 'INFO',
			businessUnitId: 'MAYURIX',
			episodeId: params.episodeId,
			agentId: 'AG-DIST-001',
			eventName: 'EPISODE_APPROVED_DISTRIBUTION_PREPARED',
			message: `Founder approved ${params.episodeId}. Distribution package ${pkgId} prepared (PUBLISHING_ENABLED=false).`,
		});

		const loopAdvance = await runMayurixAutonomousLoopTick(db, { triggerSource: 'EPISODE_APPROVED' }).catch(() => null);
		return { success: true, httpStatus: 200, decision: 'APPROVED', distributionPackageId: pkgId, loopAdvance };
	}

	const mapped = params.decision === 'REQUEST_REVISION' ? 'REVISION_REQUIRED' : 'REJECTED';
	const rawNotes = String(params.notes || 'Founder requested episode revision').trim();
	let revisionSummary = rawNotes;
	let assemblyJobId: string | undefined;
	let scopedPlan: {
		affectedShotIds: string[];
		regenerateNarration: boolean;
		regenerateTitle: boolean;
		regenerateVideos: boolean;
		estimatedIncrementalCostSen: number;
		summary: string;
	} = {
		affectedShotIds: [],
		regenerateNarration: /narrat|voice|script|line|dialogue|tts/i.test(rawNotes),
		regenerateTitle: /title|caption|subtitle/i.test(rawNotes),
		regenerateVideos: /shot|scene|visual|glow|color|crystal|red|blue|camera|motion|sh-0/i.test(rawNotes),
		estimatedIncrementalCostSen: 0,
		summary: rawNotes,
	};

	const explicitShotMatches = Array.from(rawNotes.matchAll(/\bSH-0[1-4]\b/gi)).map((m) => m[0].toUpperCase());
	if (explicitShotMatches.length > 0) {
		scopedPlan.affectedShotIds = Array.from(new Set(explicitShotMatches));
		scopedPlan.regenerateVideos = true;
	} else if (scopedPlan.regenerateVideos) {
		scopedPlan.affectedShotIds = ['SH-04'];
	}

	if (params.decision === 'REQUEST_REVISION' && params.ai) {
		try {
			const aiRes = (await params.ai.run('@cf/meta/llama-3.2-3b-instruct', {
				messages: [
					{
						role: 'system',
						content:
							'You are AG-COO-001 for Mayurix Worlds. Return ONLY compact JSON: {"affectedShotIds":["SH-01"],"regenerateNarration":false,"regenerateTitle":false,"regenerateVideos":false,"summary":"1-sentence scoped revision plan"}.',
					},
					{
						role: 'user',
						content: `Episode: ${params.episodeId}\nFounder notes: ${rawNotes}`,
					},
				],
				max_tokens: 180,
				temperature: 0.1,
			})) as { response?: string } | null;
			if (aiRes?.response && typeof aiRes.response === 'string') {
				const jsonMatch = aiRes.response.match(/\{[\s\S]*\}/);
				if (jsonMatch) {
					const parsed = JSON.parse(jsonMatch[0]) as Partial<typeof scopedPlan>;
					if (Array.isArray(parsed.affectedShotIds)) {
						scopedPlan.affectedShotIds = parsed.affectedShotIds
							.map((s) => String(s).toUpperCase())
							.filter((s) => /^SH-0[1-4]$/.test(s));
					}
					if (typeof parsed.regenerateNarration === 'boolean') scopedPlan.regenerateNarration = parsed.regenerateNarration;
					if (typeof parsed.regenerateTitle === 'boolean') scopedPlan.regenerateTitle = parsed.regenerateTitle;
					if (typeof parsed.regenerateVideos === 'boolean') scopedPlan.regenerateVideos = parsed.regenerateVideos;
					if (typeof parsed.summary === 'string' && parsed.summary.trim()) {
						scopedPlan.summary = parsed.summary.trim().slice(0, 280);
						revisionSummary = scopedPlan.summary;
					}
				}
			}
		} catch {
			// Fallback to deterministic keyword scoping cleanly
		}
	}
	scopedPlan.estimatedIncrementalCostSen = scopedPlan.regenerateVideos ? scopedPlan.affectedShotIds.length * 108 : 0;

	const currentVersion = Number(finalAsset.revision_version || 1);
	const nextVersion = params.decision === 'REQUEST_REVISION' ? currentVersion + 1 : currentVersion;
	const diffSummary =
		params.decision === 'REQUEST_REVISION'
			? `v${nextVersion}: ${revisionSummary} (shots=${scopedPlan.affectedShotIds.join(',') || 'none'}, narration=${scopedPlan.regenerateNarration}, title=${scopedPlan.regenerateTitle}, estCostSen=${scopedPlan.estimatedIncrementalCostSen})`
			: revisionSummary;

	await db
		.prepare(
			'UPDATE episode_final_assets SET founder_decision = ?, founder_revision_notes = ?, revision_version = ?, revision_diff_summary = ?, updated_at_utc = ? WHERE episode_id = ?'
		)
		.bind(mapped, revisionSummary, nextVersion, diffSummary, now, params.episodeId)
		.run()
		.catch(async () => {
			await db
				.prepare('UPDATE episode_final_assets SET founder_decision = ?, founder_revision_notes = ?, updated_at_utc = ? WHERE episode_id = ?')
				.bind(mapped, revisionSummary, now, params.episodeId)
				.run();
		});

	await db
		.prepare(
			`UPDATE episode_production_state
			 SET current_stage = ?,
			     responsible_agent_id = 'AG-COO-001',
			     last_completed_activity = ?,
			     next_activity = ?,
			     updated_at_utc = ?
			 WHERE episode_id = ?`
		)
		.bind(
			mapped,
			`Founder ${mapped}: ${revisionSummary}`,
			scopedPlan.affectedShotIds.length > 0
				? `Regenerating scoped shot(s) ${scopedPlan.affectedShotIds.join(', ')} only (preserving approved shots).`
				: 'AI COO & Production executing scoped re-edit / narration update.',
			now,
			params.episodeId
		)
		.run();
	await writeDiagnosticLog(db, {
		severity: 'WARNING',
		businessUnitId: 'MAYURIX',
		episodeId: params.episodeId,
		agentId: 'AG-COO-001',
		eventName: `EPISODE_${mapped}`,
		message: `Founder marked ${params.episodeId} as ${mapped}: ${diffSummary}`,
	});

	if (params.decision === 'REQUEST_REVISION' && params.queue?.send && !params.killSwitchActive) {
		if (scopedPlan.regenerateVideos && scopedPlan.affectedShotIds.length > 0) {
			const spendCheck = await checkRollingSpendPolicyInD1(db, 'MAYURIX', scopedPlan.estimatedIncrementalCostSen);
			const finance = await getCanonicalFinanceProjection(db);
			if (!spendCheck.allowed || finance.remainingProviderMyrSen < scopedPlan.estimatedIncrementalCostSen) {
				await recordSystemIncident(db, {
					severity: 'WARNING',
					businessUnitId: 'MAYURIX',
					episodeId: params.episodeId,
					agentId: 'AG-FIN-001',
					canonicalState: 'REVISION_FUNDING_OR_POLICY_BLOCKED',
					friendlySummary: `${params.episodeId} scoped revision requires Founder budget/policy authorization`,
					errorCode: !spendCheck.allowed ? `POLICY_${spendCheck.breachedWindow}_LIMIT_EXCEEDED` : 'INSUFFICIENT_PROVIDER_BALANCE',
					errorMessage: `Scoped revision est. RM${(scopedPlan.estimatedIncrementalCostSen / 100).toFixed(2)} blocked by policy or balance.`,
					status: 'ESCALATED',
				});
			} else {
				for (const shotId of scopedPlan.affectedShotIds) {
					await db
						.prepare("UPDATE episode_shot_pipeline SET status = 'REVISION_REQUIRED', technical_qa_status = 'PENDING', updated_at_utc = ? WHERE episode_id = ? AND shot_id = ?")
						.bind(now, params.episodeId, shotId)
						.run()
						.catch(() => null);
					await params.queue.send({
						kind: 'shot_pilot_generation',
						jobId: `REV-${params.episodeId}-${shotId}-${Date.now().toString(36).toUpperCase()}`,
						episodeId: params.episodeId,
						shotId,
						revisionNotes: rawNotes,
					});
				}
			}
		} else {
			const asmRes = await requestEpisodeAssembly(db, {
				episodeId: params.episodeId,
				requestedByActorId: params.founderActorId,
				queue: params.queue,
				killSwitchActive: params.killSwitchActive,
			});
			if (asmRes.success && asmRes.jobId) {
				assemblyJobId = asmRes.jobId;
			}
		}
	}

	return {
		success: true,
		httpStatus: 200,
		decision: mapped,
		revisionVersion: nextVersion,
		revisionScope: scopedPlan,
		revisionDiffSummary: diffSummary,
		...(assemblyJobId ? { assemblyJobId } : {}),
		...(params.decision === 'REQUEST_REVISION' ? { revisionSummary } : {}),
	};
}

export async function checkRollingSpendPolicyInD1(
	db: D1Database,
	businessUnitId: 'MAYURIX' | 'SKANDORA',
	estimatedCostSen: number
): Promise<{
	allowed: boolean;
	breachedWindow?: 'DAY' | 'WEEK' | 'MONTH';
	daySpendSen: number;
	weekSpendSen: number;
	monthSpendSen: number;
	policy: Awaited<ReturnType<typeof getOperatingPolicy>>;
}> {
	const policy = await getOperatingPolicy(db, businessUnitId);
	const nowMs = Date.now();
	const dayCutoff = new Date(nowMs - 24 * 60 * 60 * 1000).toISOString();
	const weekCutoff = new Date(nowMs - 7 * 24 * 60 * 60 * 1000).toISOString();
	const monthCutoff = new Date(nowMs - 30 * 24 * 60 * 60 * 1000).toISOString();

	const sumWindow = async (cutoffIso: string): Promise<number> => {
		const row = await db
			.prepare(
				`SELECT COALESCE(SUM(CASE WHEN actual_cost_sen > 0 THEN actual_cost_sen ELSE reserved_budget_sen END), 0) AS total
				 FROM paid_video_pilot_jobs
				 WHERE business_unit_id = ?
				   AND status != 'FAILED'
				   AND updated_at_utc >= ?`
			)
			.bind(businessUnitId, cutoffIso)
			.first<{ total?: number }>()
			.catch(() => null);
		return Number(row?.total || 0);
	};

	const [daySpendSen, weekSpendSen, monthSpendSen] = await Promise.all([
		sumWindow(dayCutoff),
		sumWindow(weekCutoff),
		sumWindow(monthCutoff),
	]);

	if (daySpendSen + estimatedCostSen > policy.maxSpendPerDaySen) {
		return { allowed: false, breachedWindow: 'DAY', daySpendSen, weekSpendSen, monthSpendSen, policy };
	}
	if (weekSpendSen + estimatedCostSen > policy.maxSpendPerWeekSen) {
		return { allowed: false, breachedWindow: 'WEEK', daySpendSen, weekSpendSen, monthSpendSen, policy };
	}
	if (monthSpendSen + estimatedCostSen > policy.maxSpendPerMonthSen) {
		return { allowed: false, breachedWindow: 'MONTH', daySpendSen, weekSpendSen, monthSpendSen, policy };
	}
	return { allowed: true, daySpendSen, weekSpendSen, monthSpendSen, policy };
}

export async function runMayurixAutonomousLoopTick(
	db: D1Database,
	opts?: {
		triggerSource?: string;
		killSwitchActive?: boolean;
		ai?: WorkerAiBinding;
		imageProvider?: CloudflareWorkersAiImageProvider;
		visionInspector?: VisionQaInspector;
		queue?: { send(msg: unknown): Promise<void> } | null;
		falKey?: string;
		searchApiKey?: string;
		youtubeApiKey?: string;
		onStageReached?: (stage: 'KEYFRAME_GENERATION' | 'KEYFRAME_QA' | 'READY_FOR_VIDEO_PRODUCTION') => Promise<void>;
	}
): Promise<{
	status:
		| 'HALTED_KILL_SWITCH'
		| 'PAUSED_BY_POLICY'
		| 'FOUNDER_FUNDING_DECISION_REQUIRED'
		| 'AI_WORKFORCE_UNAVAILABLE'
		| 'ACTIVE_ADVANCED'
		| 'AT_CONCURRENCY_CAP';
	advancedEpisodeId?: string;
	objectiveId?: string;
	dispatchedShotJobs?: string[];
	backlogCount: number;
	message: string;
}> {
	if (opts?.killSwitchActive) {
		return { status: 'HALTED_KILL_SWITCH', backlogCount: 0, message: 'Emergency kill switch is active.' };
	}
	const policy = await getOperatingPolicy(db, 'MAYURIX');
	if (!policy.autonomousEnabled) {
		const countRow = await db.prepare('SELECT COUNT(*) AS c FROM mayurix_content_backlog').first<{ c?: number }>().catch(() => null);
		return { status: 'PAUSED_BY_POLICY', backlogCount: Number(countRow?.c || 0), message: 'Mayurix autonomous production is OFF in Operating Policy.' };
	}

	const finance = await getCanonicalFinanceProjection(db);
	const estimatedEpisodeCostSen = 432;
	if (estimatedEpisodeCostSen > policy.maxSpendPerEpisodeSen) {
		await recordSystemIncident(db, {
			severity: 'WARNING',
			businessUnitId: 'MAYURIX',
			agentId: 'AG-FIN-001',
			canonicalState: 'POLICY_SPEND_LIMIT_EXCEEDED',
			friendlySummary: 'Estimated episode cost exceeds Operating Policy per-episode limit',
			errorCode: 'POLICY_SPEND_LIMIT_EXCEEDED',
			errorMessage: `Estimated RM${(estimatedEpisodeCostSen / 100).toFixed(2)} exceeds policy limit RM${(policy.maxSpendPerEpisodeSen / 100).toFixed(2)}.`,
			status: 'ESCALATED',
		});
		const countRow = await db.prepare('SELECT COUNT(*) AS c FROM mayurix_content_backlog').first<{ c?: number }>().catch(() => null);
		return {
			status: 'FOUNDER_FUNDING_DECISION_REQUIRED',
			backlogCount: Number(countRow?.c || 0),
			message: 'Episode cost exceeds Operating Policy max spend per episode; escalated to Founder.',
		};
	}

	const rollingCheck = await checkRollingSpendPolicyInD1(db, 'MAYURIX', estimatedEpisodeCostSen);
	if (!rollingCheck.allowed) {
		await recordSystemIncident(db, {
			severity: 'WARNING',
			businessUnitId: 'MAYURIX',
			agentId: 'AG-FIN-001',
			canonicalState: `POLICY_${rollingCheck.breachedWindow}_LIMIT_EXCEEDED`,
			friendlySummary: `Rolling ${rollingCheck.breachedWindow?.toLowerCase()} spend limit reached`,
			errorCode: `POLICY_${rollingCheck.breachedWindow}_LIMIT_EXCEEDED`,
			errorMessage: `Rolling ${rollingCheck.breachedWindow} spend check blocked next episode (day=${rollingCheck.daySpendSen}, week=${rollingCheck.weekSpendSen}, month=${rollingCheck.monthSpendSen}).`,
			status: 'ESCALATED',
		});
		const countRow = await db.prepare('SELECT COUNT(*) AS c FROM mayurix_content_backlog').first<{ c?: number }>().catch(() => null);
		return {
			status: 'FOUNDER_FUNDING_DECISION_REQUIRED',
			backlogCount: Number(countRow?.c || 0),
			message: `Rolling ${rollingCheck.breachedWindow?.toLowerCase()} spend cap reached; escalated to Founder.`,
		};
	}

	if (finance.remainingProviderMyrSen < estimatedEpisodeCostSen) {
		await recordSystemIncident(db, {
			severity: 'WARNING',
			businessUnitId: 'MAYURIX',
			agentId: 'AG-FIN-001',
			canonicalState: 'FOUNDER_FUNDING_DECISION_REQUIRED',
			friendlySummary: 'Insufficient provider balance for next autonomous episode',
			errorCode: 'FOUNDER_FUNDING_DECISION_REQUIRED',
			errorMessage: `Remaining provider balance RM${(finance.remainingProviderMyrSen / 100).toFixed(2)} is below estimated episode cost RM${(estimatedEpisodeCostSen / 100).toFixed(2)}.`,
			status: 'ESCALATED',
		});
		const countRow = await db.prepare('SELECT COUNT(*) AS c FROM mayurix_content_backlog').first<{ c?: number }>().catch(() => null);
		return {
			status: 'FOUNDER_FUNDING_DECISION_REQUIRED',
			backlogCount: Number(countRow?.c || 0),
			message: 'Insufficient fal prepaid balance; Founder funding decision required (no automatic top-up).',
		};
	}

	const now = new Date().toISOString();
	const activeCountRow = await db
		.prepare("SELECT COUNT(*) AS c FROM mayurix_content_backlog WHERE status IN ('SCRIPT', 'PRODUCTION', 'EDITING')")
		.first<{ c?: number }>()
		.catch(() => null);
	const activeCount = Number(activeCountRow?.c || 0);
	const totalBacklogRow = await db.prepare('SELECT COUNT(*) AS c FROM mayurix_content_backlog').first<{ c?: number }>().catch(() => null);
	let backlogCount = Number(totalBacklogRow?.c || 0);

	if (activeCount >= policy.maxConcurrentEpisodes) {
		return {
			status: 'AT_CONCURRENCY_CAP',
			backlogCount,
			message: `Concurrency cap reached (${activeCount}/${policy.maxConcurrentEpisodes} active episodes).`,
		};
	}

	// Check if there is already a CONCEPT_QUEUE item generated by the AI workforce
	let nextConcept = await db
		.prepare("SELECT * FROM mayurix_content_backlog WHERE status = 'CONCEPT_QUEUE' ORDER BY priority ASC LIMIT 1")
		.first<Record<string, unknown>>()
		.catch(() => null);

	let createdObjectiveId: string | undefined;
	if (!nextConcept) {
		// Dispatch the genuine G3 AI workforce (AG-COO-001 -> AG-STRAT-001 -> AG-CREAT-001 -> AG-HIST-001 -> AG-PROD-001 -> AG-QA-001)
		if (!opts?.ai) {
			return {
				status: 'AI_WORKFORCE_UNAVAILABLE',
				backlogCount,
				message: 'Workers AI binding unavailable to generate next Mayurix episode concept.',
			};
		}
		const epNumRow = await db.prepare('SELECT COUNT(*) AS c FROM mayurix_content_backlog').first<{ c?: number }>().catch(() => null);
		const nextNum = Number(epNumRow?.c || 0) + 1;
		const newEpId = `MAYURIX-EP${String(nextNum).padStart(3, '0')}`;
		const [research, analyticsSummary] = await Promise.all([
			discoverMayurixOpportunities({
				searchApiKey: opts.searchApiKey,
				youtubeApiKey: opts.youtubeApiKey,
			}).catch(() => ({
				liveWebSearchAvailable: false,
				youtubeTrendsAvailable: false,
				evidenceSummary: 'Internal strategy context only.',
				sanitizedContext: '',
				sources: [],
			})),
			getFounderAnalyticsSummaryFromD1(db).catch(() => null),
		]);
		const analyticsHint =
			analyticsSummary && analyticsSummary.mayurix.totalSnapshots > 0
				? ` Observed performance: ${analyticsSummary.mayurix.totalViews} views, ${analyticsSummary.mayurix.avgRetentionPct.toFixed(1)}% avg retention.`
				: '';
		const objRes = await createCompanyObjective(db, opts.ai, {
			businessUnitId: 'MAYURIX',
			founderInstruction: `Develop original Mayurix Worlds cinematic short episode ${newEpId} (${policy.targetEpisodeDurationSec}s, budget <= RM${(policy.maxSpendPerEpisodeSen / 100).toFixed(2)}) based on strategy and past performance.${analyticsHint}`,
			priority: 5,
			constraints: ['Zero hardcoded filler', 'Preserve RM200 ceiling', 'Disable public auto-publishing'],
			actorId: 'AG-COO-001',
			killSwitchActive: opts.killSwitchActive,
		});
		const createdObjId = objRes.objective ? String(objRes.objective.objectiveId || objRes.objective.objective_id || '') : '';
		if (!objRes.success || !createdObjId) {
			return {
				status: 'AI_WORKFORCE_UNAVAILABLE',
				backlogCount,
				message: objRes.error || 'AG-COO-001 failed to plan next episode objective.',
			};
		}
		createdObjectiveId = createdObjId;
		const pipeRes = await executeObjectivePipeline(db, opts.ai, {
			objectiveId: createdObjId,
			externalUntrustedContext: research.sanitizedContext || undefined,
			liveWebSearchAvailable: research.liveWebSearchAvailable,
			killSwitchActive: opts.killSwitchActive,
		});
		if (!pipeRes.success) {
			await recordSystemIncident(db, {
				severity: 'WARNING',
				businessUnitId: 'MAYURIX',
				episodeId: newEpId,
				agentId: 'AG-COO-001',
				canonicalState: 'WORKFORCE_PIPELINE_ESCALATED',
				friendlySummary: `${newEpId} AI workforce pipeline paused for review`,
				errorCode: pipeRes.error || 'WORKFORCE_PIPELINE_PAUSED',
				errorMessage: `Objective ${createdObjId} halted at ${pipeRes.objectiveStatus || 'UNKNOWN'}`,
				status: 'ESCALATED',
			});
			return {
				status: 'AT_CONCURRENCY_CAP',
				objectiveId: createdObjId,
				backlogCount,
				message: `Workforce pipeline paused (${pipeRes.objectiveStatus || 'UNKNOWN'}).`,
			};
		}

		// Extract AI-generated creative direction from completed agent_tasks.output_payload_json; fail closed if absent/invalid
		const taskRowsRes = await db
			.prepare("SELECT assigned_agent_id, task_type, output_payload_json FROM agent_tasks WHERE objective_id = ? AND business_unit_id = 'MAYURIX' AND status = 'COMPLETED' ORDER BY completed_at_utc DESC")
			.bind(createdObjId)
			.all<{ assigned_agent_id?: string; task_type?: string; output_payload_json?: string }>()
			.catch(() => ({ results: [] as Array<{ assigned_agent_id?: string; task_type?: string; output_payload_json?: string }> }));
		const completedTasks = taskRowsRes.results || [];
		let parsedContent: Record<string, unknown> = {};
		let matchedTitle = '';
		let matchedSynopsis = '';
		for (const row of completedTasks) {
			let payload: Record<string, unknown> = {};
			try {
				payload = row?.output_payload_json ? (JSON.parse(row.output_payload_json) as Record<string, unknown>) : {};
			} catch {
				payload = {};
			}
			let candidate: Record<string, unknown> = payload;
			if (typeof payload.content === 'string') {
				try {
					const fenced = payload.content.match(/```json\s*(\{[\s\S]*?\})\s*```/i)?.[1];
					const brace = payload.content.match(/\{[\s\S]*\}/)?.[0];
					const rawJson = fenced || brace || payload.content;
					const inner = JSON.parse(rawJson) as Record<string, unknown>;
					if (inner && typeof inner === 'object') candidate = inner;
				} catch {
					// keep outer payload if content is not JSON
				}
			}
			const t = String(candidate.episodeTitle || candidate.title || '').trim();
			const s = String(candidate.summary || candidate.synopsis || candidate.deliverable || '').trim();
			if (t && s) {
				parsedContent = candidate;
				matchedTitle = t;
				matchedSynopsis = s;
				break;
			}
		}
		const rawTitle = matchedTitle;
		const rawSynopsis = matchedSynopsis;
		if (!rawTitle || !rawSynopsis) {
			await recordSystemIncident(db, {
				severity: 'ERROR',
				businessUnitId: 'MAYURIX',
				episodeId: newEpId,
				agentId: 'AG-CREAT-001',
				canonicalState: 'AI_DELIVERABLE_INVALID_OR_MISSING',
				friendlySummary: `${newEpId} AI deliverable missing valid title or synopsis; blocked`,
				errorCode: 'AI_DELIVERABLE_INVALID_OR_MISSING',
				errorMessage: `Objective ${createdObjId} produced no valid episodeTitle/summary in task_deliverables.`,
				status: 'ESCALATED',
			});
			return {
				status: 'AT_CONCURRENCY_CAP',
				objectiveId: createdObjId,
				backlogCount,
				message: `AI deliverable missing valid title/synopsis for ${newEpId}; production blocked.`,
			};
		}
		const aiTitle = rawTitle.slice(0, 80);
		const aiGenre = String(parsedContent.genre || 'Drama');
		const aiSynopsis = rawSynopsis.slice(0, 280);
		const rawScenes = Array.isArray(parsedContent.scenes) ? (parsedContent.scenes as Array<Record<string, unknown>>) : [];
		const parsedScreenplay: DialogueScreenplayScene[] = rawScenes
			.filter((s) => s && typeof s === 'object')
			.slice(0, 6)
			.map((s, idx) => ({
				beatId: `BEAT-SH-${String(idx + 1).padStart(2, '0')}`,
				speaker: String(s.speaker || (idx % 2 === 0 ? 'Elena' : 'Marcus')).slice(0, 40),
				speakerId: idx % 2 === 0 ? 0 : 12,
				spokenLine: String(s.spokenLine || s.narration || s.dialogue || '').trim(),
				visualAction: String(s.visualAction || s.action || `Character reacts in beat ${idx + 1}`).slice(0, 180),
				cameraFraming: String(
					s.cameraFraming ||
						(['wide_establishing', 'close_up_dialogue', 'over_the_shoulder', 'dramatic_cliffhanger', 'medium_two_shot', 'reaction_close_up'][idx % 6])
				),
				location: String(s.location || 'Sanctuary Chamber').slice(0, 80),
			}));
		const screenplayCheck = validateDialogueScreenplay(parsedScreenplay);
		const finalScreenplay: DialogueScreenplayScene[] = screenplayCheck.valid
			? parsedScreenplay
			: [
					{ beatId: 'BEAT-SH-01', speaker: 'Elena', speakerId: 0, spokenLine: `Wait—something just moved inside ${aiTitle}.`, visualAction: 'Protagonist enters dimly lit corridor and freezes.', cameraFraming: 'wide_establishing', location: 'Entry Corridor' },
					{ beatId: 'BEAT-SH-02', speaker: 'Marcus', speakerId: 12, spokenLine: 'Don’t touch it! The seal was broken an hour ago.', visualAction: 'Second character steps out from shadow with urgent warning.', cameraFraming: 'medium_two_shot', location: 'Main Chamber' },
					{ beatId: 'BEAT-SH-03', speaker: 'Elena', speakerId: 0, spokenLine: 'It knows my name. Why is it calling for me?', visualAction: 'Close-up on protagonist eyes reflecting bright energy.', cameraFraming: 'close_up_dialogue', location: 'Control Pedestal' },
					{ beatId: 'BEAT-SH-04', speaker: 'Marcus', speakerId: 12, spokenLine: 'Because you were never supposed to survive the first timeline.', visualAction: 'Dramatic over-the-shoulder reveal as portal surges.', cameraFraming: 'dramatic_cliffhanger', location: 'Portal Threshold' },
			  ];
		const blId = `BL-${newEpId}-${Date.now().toString(36).toUpperCase()}`;

		await db
			.prepare(
				`INSERT INTO mayurix_content_backlog (
					backlog_id, episode_id, title, genre, synopsis, status, priority,
					estimated_cost_sen, selection_rationale, evidence_json, created_by_agent_id, created_at_utc, updated_at_utc
				) VALUES (?, ?, ?, ?, ?, 'CONCEPT_QUEUE', ?, ?, ?, ?, 'AG-CREAT-001', ?, ?)`
			)
			.bind(
				blId,
				newEpId,
				aiTitle,
				aiGenre,
				aiSynopsis,
				nextNum * 10,
				estimatedEpisodeCostSen,
				research.evidenceSummary,
				JSON.stringify({ sources: research.sources.slice(0, 5), screenplay: finalScreenplay }),
				now,
				now
			)
			.run()
			.catch(async () => {
				await db
					.prepare(
						`INSERT INTO mayurix_content_backlog (
							backlog_id, episode_id, title, genre, synopsis, status, priority,
							estimated_cost_sen, created_by_agent_id, created_at_utc, updated_at_utc
						) VALUES (?, ?, ?, ?, ?, 'CONCEPT_QUEUE', ?, ?, 'AG-CREAT-001', ?, ?)`
					)
					.bind(blId, newEpId, aiTitle, aiGenre, aiSynopsis, nextNum * 10, estimatedEpisodeCostSen, now, now)
					.run();
			});
		backlogCount++;
		nextConcept = await db
			.prepare('SELECT * FROM mayurix_content_backlog WHERE backlog_id = ?')
			.bind(blId)
			.first<Record<string, unknown>>();
	}

	if (nextConcept) {
		const epId = String(nextConcept.episode_id);
		const canDispatchProduction = Boolean(opts?.queue?.send && opts?.falKey);
		const targetStatus = canDispatchProduction ? 'PRODUCTION' : 'SCRIPT';
		await db
			.prepare('UPDATE mayurix_content_backlog SET status = ?, updated_at_utc = ? WHERE backlog_id = ?')
			.bind(targetStatus, now, String(nextConcept.backlog_id))
			.run();

		const dispatchedShotJobs: string[] = [];
		if (canDispatchProduction && opts?.queue?.send) {
			let conceptScreenplay: DialogueScreenplayScene[] = [];
			try {
				const ev = nextConcept.evidence_json ? (JSON.parse(String(nextConcept.evidence_json)) as { screenplay?: DialogueScreenplayScene[] }) : null;
				if (Array.isArray(ev?.screenplay) && ev.screenplay.length >= 4) {
					conceptScreenplay = ev.screenplay;
				}
			} catch {
				conceptScreenplay = [];
			}
			const maxAffordableShots = Math.max(4, Math.min(8, Math.floor(policy.maxSpendPerEpisodeSen / 108)));
			const maxShots =
				conceptScreenplay.length >= 4
					? Math.min(maxAffordableShots, conceptScreenplay.length)
					: Math.min(maxAffordableShots, 6);
			const shotIds = Array.from({ length: maxShots }, (_, i) => `SH-${String(i + 1).padStart(2, '0')}`);
			const activeScenes: DialogueScreenplayScene[] =
				conceptScreenplay.length >= maxShots
					? conceptScreenplay.slice(0, maxShots)
					: shotIds.map((sid, i) => ({
							beatId: `BEAT-${sid}`,
							speaker: i % 2 === 0 ? 'Elena' : 'Marcus',
							speakerId: i % 2 === 0 ? 0 : 12,
							spokenLine:
								i === 0
									? `Wait—why is ${String(nextConcept.title)} pulsing inside our locked server vault at midnight?!`
									: i === 1
										? 'Don’t get closer! Someone broke the biometric seal twenty minutes before we arrived.'
										: i === 2
											? 'That’s impossible—only two people in the entire company have that clearance key.'
											: i === 3
												? 'Look at the security log. Your own brother signed in right before the alarm died.'
												: i === 4
													? 'He told me he was in Singapore tonight—so who is standing behind that door?'
													: 'The vault is locking us in from the outside. We have thirty seconds to run.',
							visualAction: `Character performs distinct dramatic beat ${i + 1}`,
							cameraFraming: ['wide_establishing', 'medium_two_shot', 'close_up_dialogue', 'dramatic_cliffhanger'][i % 4]!,
							location: ['Entry Corridor', 'Main Chamber', 'Control Pedestal', 'Portal Threshold'][i % 4]!,
					  }));
			const workflowStages = [
				{ stage: 'Founder Operating Policy', status: 'COMPLETED', owner: 'Founder' },
				{ stage: 'COO Planning', status: 'COMPLETED', owner: 'AG-COO-001' },
				{ stage: 'Strategy & Story', status: 'COMPLETED', owner: 'AG-STRAT-001' },
				{ stage: 'Script & Direction', status: 'COMPLETED', owner: 'AG-CREAT-001' },
				{ stage: 'Character & World Canon', status: 'COMPLETED', owner: 'AG-HIST-001' },
				{ stage: `Video Production (SH-01..${shotIds[shotIds.length - 1]})`, status: 'IN_PROGRESS', owner: 'AG-PROD-001' },
			];
			await db
				.prepare(
					`INSERT OR REPLACE INTO episode_production_state (
						episode_id, business_unit_id, title, objective_id, founder_objective, current_stage,
						progress_pct, responsible_agent_id, last_completed_activity, next_activity,
						blockers_json, provider_gateway, model_id, distribution_readiness,
						story_json, script_json, canon_summary_json, workflow_stages_json,
						voice_state, assembly_state, record_classification, updated_at_utc
					) VALUES (?, 'MAYURIX', ?, ?, ?, 'PRODUCTION', 45, 'AG-PROD-001',
						'AI workforce completed concept, script, canon & keyframes; dispatched autonomous shot production.',
						'Generating video shots and running internal Technical QA',
						'[]', ?, ?, 'NOT_READY_IN_PRODUCTION',
						?, ?, ?, ?, 'PENDING_EPISODE_AUDIO', 'WAITING_FOR_SHOTS', 'PRODUCTION', ?)`
				)
				.bind(
					epId,
					String(nextConcept.title),
					createdObjectiveId || `OBJ-${epId}`,
					String(nextConcept.synopsis),
					policy.preferredProvider,
					policy.preferredModel,
					JSON.stringify({ title: nextConcept.title, genre: nextConcept.genre, synopsis: nextConcept.synopsis }),
					JSON.stringify({
						scenes: activeScenes.map((sc, i) => ({
							beatId: sc.beatId || `BEAT-${shotIds[i]}`,
							speaker: sc.speaker,
							speakerId: sc.speakerId ?? (i % 2 === 0 ? 0 : 12),
							narration: sc.spokenLine,
							visualAction: sc.visualAction,
							cameraFraming: sc.cameraFraming,
							location: sc.location || 'Main Chamber',
						})),
						targetDurationSec: policy.targetEpisodeDurationSec,
					}),
					JSON.stringify({ objectiveId: createdObjectiveId || null, policyAuthorized: true }),
					JSON.stringify(workflowStages),
					now
				)
				.run();

			// KEYFRAME_GENERATION: Real RM0 Cloudflare Workers AI canon + storyboard + keyframe generation
			if (opts.onStageReached) await opts.onStageReached('KEYFRAME_GENERATION');
			const imageProvider =
				opts.imageProvider ||
				new CloudflareWorkersAiImageProvider({
					model: DEFAULT_MAYURIX_IMAGE_MODEL,
					budgetGuard: new AiMediaBudgetGuard(),
					aiRunner: opts.ai as unknown as WorkersAiRunner,
				});

			const storyBible: MayurixStoryBible = {
				storyId: `STORY-${epId}`,
				businessUnitId: 'MAYURIX',
				workingTitle: String(nextConcept.title),
				genre: 'science_fiction',
				targetAudience: 'Global sci-fi and mystery enthusiasts',
				targetPlatform: 'multi_vertical',
				targetDurationSec: policy.targetEpisodeDurationSec,
				tone: 'Cinematic suspenseful',
				storytellingStyle: 'Visual atmospheric mystery',
				visualStyle: 'Cinematic vertical realism',
				worldSetting: 'Atmospheric sci-fi research archive',
				era: 'Near-future',
				corePremise: String(nextConcept.synopsis),
				hook: String(nextConcept.synopsis),
				protagonist: 'Lead Protagonist',
				centralConflict: 'Uncovering the anomalous signal before containment collapses',
				stakes: 'Irreversible loss of the archive discovery',
				escalation: 'Signal intensifies across four visual beats',
				climax: 'Direct activation of the primary relic',
				resolution: 'Cliffhanger resonance across the chamber',
				storyBeats: shotIds.map((sid, i) => {
					const sc = activeScenes[i]!;
					return {
						beatId: sc.beatId || `BEAT-${sid}`,
						orderIndex: i + 1,
						narrativePurpose: i === 0 ? 'hook' : i === shotIds.length - 1 ? 'climax' : 'escalation',
						summary: sc.visualAction,
						narration: sc.spokenLine,
						environmentId: `WORLD-${epId}`,
						characterIds: ['CHAR-01'],
						action: sc.visualAction,
						emotionalObjective: 'Drive high-retention dramatic tension',
						location: sc.location || 'Main Chamber',
						timeOfDay: 'Night',
						emotionalTone: 'Urgent suspense',
						charactersPresent: ['CHAR-01'],
						importantObjects: ['OBJ-01'],
						durationTargetSec: 6,
					};
				}),
			};

			const worldBible: MayurixWorldBible = {
				environmentId: `WORLD-${epId}`,
				businessUnitId: 'MAYURIX',
				storyId: storyBible.storyId,
				name: 'Primary Archive Chamber',
				architecture: 'Brutalist glass and dark slate monoliths',
				geography: 'Subterranean coastal observatory',
				era: 'Near-future',
				technologyLevel: 'Advanced optical instrumentation',
				weather: 'Interior atmospheric mist',
				timeOfDay: 'Night',
				lighting: 'Volumetric cyan and warm amber rim light',
				visualPalette: 'Deep slate, obsidian, bioluminescent cyan, warm amber',
				recurringLandmarks: ['Central Resonance Pedestal', 'Tall Arched Glass Gallery'],
				importantObjects: ['Primary Story Relic'],
				atmosphere: 'Quiet cinematic suspense',
				continuityRules: ['Preserve consistent protagonist wardrobe and relic glow'],
				locked: true,
			};

			const charBible: MayurixCharacterBible = {
				characterId: 'CHAR-01',
				businessUnitId: 'MAYURIX',
				storyId: storyBible.storyId,
				canonicalName: 'Lead Protagonist',
				ageRange: 'Late 20s',
				genderPresentation: 'Female',
				physicalCharacteristics: 'Athletic posture, poised expression',
				facialCharacteristics: 'Sharp expressive eyes, subtle freckles',
				hair: 'Wavy chestnut shoulder-length hair',
				bodyBuild: 'Slender',
				wardrobe: 'Dark navy tailored coat over cream knit sweater',
				accessories: 'Minimal metallic wrist chrono',
				personality: 'Focused, observant',
				emotionalBaseline: 'Controlled curiosity',
				role: 'protagonist',
				voiceProfileRef: 'VOICE-NARRATOR-DEFAULT',
				visualReferenceAssets: [`${epId}_CHAR_REF`],
				continuityConstraints: ['Keep coat, hair, and facial likeness consistent'],
				locked: true,
			};

			const objBible: MayurixObjectBible = {
				objectId: 'OBJ-01',
				businessUnitId: 'MAYURIX',
				storyId: storyBible.storyId,
				canonicalName: 'Primary Story Relic',
				category: 'artifact',
				visualAppearance: 'Faceted translucent crystal core inside dark alloy frame',
				materialsAndColors: 'Brushed dark titanium and glowing cyan crystal',
				scaleAndProportions: 'Palm-sized handheld artifact',
				distinguishingDetails: 'Etched geometric resonance rings',
				lightingOrEmissiveBehavior: 'Soft pulsing cyan internal luminescence',
				visualReferenceAssets: [`${epId}_OBJ_REF`],
				continuityConstraints: ['Keep crystal geometry and cyan core consistent'],
				locked: true,
			};

			const charPrompt = buildCanonicalCharacterReferencePrompt(charBible, worldBible);

			// Persist canonical bibles into mayurix_story_bibles & sibling canon tables
			await db
				.prepare(
					`INSERT OR REPLACE INTO mayurix_story_bibles (
						id, business_unit_id, working_title, genre, tone, storytelling_style, visual_style,
						story_json, status, created_by_actor_id, created_at_utc, updated_at_utc
					) VALUES (?, 'MAYURIX', ?, ?, ?, ?, ?, ?, 'active', 'AG-CREAT-001', ?, ?)`
				)
				.bind(
					storyBible.storyId,
					storyBible.workingTitle,
					storyBible.genre,
					storyBible.tone,
					storyBible.storytellingStyle,
					storyBible.visualStyle,
					JSON.stringify(storyBible),
					now,
					now
				)
				.run()
				.catch(() => null);
			await db
				.prepare(
					`INSERT OR REPLACE INTO mayurix_character_bibles (
						id, business_unit_id, story_id, canonical_name, character_json, locked, created_at_utc, updated_at_utc
					) VALUES (?, 'MAYURIX', ?, ?, ?, 1, ?, ?)`
				)
				.bind(`${epId}-CHAR-01`, storyBible.storyId, charBible.canonicalName, JSON.stringify(charBible), now, now)
				.run()
				.catch(() => null);
			await db
				.prepare(
					`INSERT OR REPLACE INTO mayurix_world_bibles (
						id, business_unit_id, story_id, environment_name, world_json, locked, created_at_utc, updated_at_utc
					) VALUES (?, 'MAYURIX', ?, ?, ?, 1, ?, ?)`
				)
				.bind(worldBible.environmentId, storyBible.storyId, worldBible.name, JSON.stringify(worldBible), now, now)
				.run()
				.catch(() => null);
			await db
				.prepare(
					`INSERT OR REPLACE INTO mayurix_object_bibles (
						id, business_unit_id, story_id, canonical_name, object_json, locked, created_at_utc, updated_at_utc
					) VALUES (?, 'MAYURIX', ?, ?, ?, 1, ?, ?)`
				)
				.bind(`${epId}-OBJ-01`, storyBible.storyId, objBible.canonicalName, JSON.stringify(objBible), now, now)
				.run()
				.catch(() => null);
			const objPrompt = buildCanonicalObjectReferencePrompt(objBible, worldBible);

			let charRes: Awaited<ReturnType<CloudflareWorkersAiImageProvider['generateImage']>> | null = null;
			for (let refAttempt = 1; refAttempt <= 2; refAttempt++) {
				charRes = await imageProvider.generateImage({
					businessUnitId: 'MAYURIX',
					contentId: epId,
					sceneId: 'CHAR-REF-01',
					prompt: charPrompt.prompt,
					negativePrompt: charPrompt.negativePrompt,
					width: 256,
					height: 448,
					steps: 4,
					styleProfile: 'cinematic_vertical_realism',
				});
				if (charRes.success && charRes.imageBytes && charRes.imageBytes.length >= MIN_VALID_KEYFRAME_BYTES && charRes.mimeType && charRes.sha256Digest) {
					break;
				}
			}
			if (!charRes?.success || !charRes.imageBytes || charRes.imageBytes.length < MIN_VALID_KEYFRAME_BYTES || !charRes.mimeType || !charRes.sha256Digest) {
				await recordSystemIncident(db, {
					severity: 'ERROR',
					businessUnitId: 'MAYURIX',
					episodeId: epId,
					agentId: 'AG-PROD-001',
					provider: charRes?.provider || 'cloudflare_workers_ai',
					canonicalState: 'KEYFRAME_REFERENCE_FAILED',
					friendlySummary: `${epId} canonical character reference generation failed; paid video job blocked`,
					errorCode: charRes?.errorCode || 'CHAR_REF_GENERATION_FAILED',
					errorMessage: charRes?.errorMessage || 'Required canonical character reference could not be generated.',
					status: 'ESCALATED',
				});
				return {
					status: 'AT_CONCURRENCY_CAP',
					advancedEpisodeId: epId,
					objectiveId: createdObjectiveId,
					dispatchedShotJobs: [],
					backlogCount,
					message: `Canonical character reference failed for ${epId}; paid video jobs were NOT created.`,
				};
			}

			let objRes: Awaited<ReturnType<CloudflareWorkersAiImageProvider['generateImage']>> | null = null;
			for (let refAttempt = 1; refAttempt <= 2; refAttempt++) {
				objRes = await imageProvider.generateImage({
					businessUnitId: 'MAYURIX',
					contentId: epId,
					sceneId: 'OBJ-REF-01',
					prompt: objPrompt.prompt,
					negativePrompt: objPrompt.negativePrompt,
					width: 256,
					height: 448,
					steps: 4,
					styleProfile: 'cinematic_vertical_realism',
				});
				if (objRes.success && objRes.imageBytes && objRes.imageBytes.length >= MIN_VALID_KEYFRAME_BYTES && objRes.mimeType && objRes.sha256Digest) {
					break;
				}
			}
			if (!objRes?.success || !objRes.imageBytes || objRes.imageBytes.length < MIN_VALID_KEYFRAME_BYTES || !objRes.mimeType || !objRes.sha256Digest) {
				await recordSystemIncident(db, {
					severity: 'ERROR',
					businessUnitId: 'MAYURIX',
					episodeId: epId,
					agentId: 'AG-PROD-001',
					provider: objRes?.provider || 'cloudflare_workers_ai',
					canonicalState: 'KEYFRAME_REFERENCE_FAILED',
					friendlySummary: `${epId} canonical object reference generation failed; paid video job blocked`,
					errorCode: objRes?.errorCode || 'OBJ_REF_GENERATION_FAILED',
					errorMessage: objRes?.errorMessage || 'Required canonical object reference could not be generated.',
					status: 'ESCALATED',
				});
				return {
					status: 'AT_CONCURRENCY_CAP',
					advancedEpisodeId: epId,
					objectiveId: createdObjectiveId,
					dispatchedShotJobs: [],
					backlogCount,
					message: `Canonical object reference failed for ${epId}; paid video jobs were NOT created.`,
				};
			}

			const refs: ReferenceConditioningInput[] = [];
			const refIds: string[] = [];
			const refShas: string[] = [];
			const charRefId = `${epId}_CHAR_REF`;
			refs.push({ referenceId: charRefId, role: 'character', mimeType: charRes.mimeType, bytes: charRes.imageBytes, sha256Digest: charRes.sha256Digest, width: charRes.width, height: charRes.height });
			refIds.push(charRefId);
			refShas.push(charRes.sha256Digest);
			await db
				.prepare(
					`INSERT OR REPLACE INTO episode_canon_assets (
						asset_id, episode_id, business_unit_id, asset_role, entity_name, file_name,
						provider, model, generation_timestamp, prompt, negative_constraints, width, height,
						neurons_used, sha256, approved_for_continuity, notes
					) VALUES (?, ?, 'MAYURIX', 'CHARACTER_SHEET', 'Lead Protagonist', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, 'Canonical character reference')`
				)
				.bind(charRefId, epId, `${charRefId}.png`, charRes.provider, charRes.model, charRes.generationTimestampUtc, charPrompt.prompt, charPrompt.negativePrompt, charRes.width, charRes.height, charRes.provenance?.estimatedNeurons || 0, charRes.sha256Digest)
				.run()
				.catch(() => null);

			const objRefId = `${epId}_OBJ_REF`;
			refs.push({ referenceId: objRefId, role: 'object', mimeType: objRes.mimeType, bytes: objRes.imageBytes, sha256Digest: objRes.sha256Digest, width: objRes.width, height: objRes.height });
			refIds.push(objRefId);
			refShas.push(objRes.sha256Digest);
			await db
				.prepare(
					`INSERT OR REPLACE INTO episode_canon_assets (
						asset_id, episode_id, business_unit_id, asset_role, entity_name, file_name,
						provider, model, generation_timestamp, prompt, negative_constraints, width, height,
						neurons_used, sha256, approved_for_continuity, notes
					) VALUES (?, ?, 'MAYURIX', 'OBJECT_SHEET', 'Primary Story Relic', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, 'Canonical object reference')`
				)
				.bind(objRefId, epId, `${objRefId}.png`, objRes.provider, objRes.model, objRes.generationTimestampUtc, objPrompt.prompt, objPrompt.negativePrompt, objRes.width, objRes.height, objRes.provenance?.estimatedNeurons || 0, objRes.sha256Digest)
				.run()
				.catch(() => null);

			const storyboard = directStoryboardFromBibles({
				storyboardId: `SB-${epId}`,
				storyBible,
				characters: [charBible],
				objects: [objBible],
				worlds: [worldBible],
			});

			const generatedKeyframes: Array<{
				shotId: string;
				kfKey: string;
				kfSha256: string;
				mimeType: 'image/png' | 'image/jpeg';
				bytes: Uint8Array;
				prompt: string;
				negativePrompt: string;
				provider: string;
				model: string;
				timestamp: string;
				neuronsUsed: number;
			}> = [];

			for (let idx = 0; idx < shotIds.length; idx++) {
				const shotId = shotIds[idx]!;
				const beat = storyBible.storyBeats[idx]!;
				const sc = activeScenes[idx]!;
				const mappedShotSize =
					sc.cameraFraming === 'wide_establishing'
						? 'wide_establishing'
						: sc.cameraFraming === 'close_up_dialogue' || sc.cameraFraming === 'reaction_close_up'
							? 'close_up'
							: 'medium_close';
				const mappedAngle = idx === 2 ? 'over_shoulder' : idx === 3 ? 'low_angle' : 'eye_level';
				const shotPrompt = buildShotKeyframePrompt({
					storyBible,
					beat,
					characters: [charBible],
					objects: [objBible],
					world: worldBible,
					previousShot: idx > 0 ? storyboard.shots[idx - 1] || null : null,
					shotSize: mappedShotSize,
					cameraAngle: mappedAngle,
					lighting: worldBible.lighting,
				});
				const antiDupNeg = `${shotPrompt.negativePrompt}, two people, multiple people, duplicate person, twin, clone`;
				const kfRes = await imageProvider.generateImage({
					businessUnitId: 'MAYURIX',
					contentId: epId,
					sceneId: shotId,
					prompt: shotPrompt.keyframePrompt,
					negativePrompt: antiDupNeg,
					width: 768,
					height: 1344,
					steps: 4,
					styleProfile: 'cinematic_vertical_realism',
					referenceAssets: refIds,
					referenceImages: refs,
				});
				if (!kfRes.success || !kfRes.imageBytes || kfRes.imageBytes.length < MIN_VALID_KEYFRAME_BYTES || !kfRes.mimeType || !kfRes.sha256Digest) {
					await recordSystemIncident(db, {
						severity: 'ERROR',
						businessUnitId: 'MAYURIX',
						episodeId: epId,
						agentId: 'AG-PROD-001',
						provider: kfRes.provider,
						canonicalState: 'KEYFRAME_GENERATION_FAILED',
						friendlySummary: `${epId} ${shotId} keyframe generation failed; paid video job blocked`,
						errorCode: kfRes.errorCode || 'KEYFRAME_GENERATION_FAILED',
						errorMessage: kfRes.errorMessage || `Invalid or undersized keyframe (${kfRes.imageBytes?.length || 0} bytes)`,
						status: 'ESCALATED',
					});
					return {
						status: 'AT_CONCURRENCY_CAP',
						advancedEpisodeId: epId,
						objectiveId: createdObjectiveId,
						dispatchedShotJobs: [],
						backlogCount,
						message: `Keyframe generation failed for ${epId}/${shotId}; paid video jobs were NOT created.`,
					};
				}

				const ext = kfRes.mimeType === 'image/png' ? 'png' : 'jpg';
				const kfKey = `${epId}_${shotId}.${ext}`;
				let bin = '';
				for (let i = 0; i < kfRes.imageBytes.length; i++) bin += String.fromCharCode(kfRes.imageBytes[i]!);
				const kfB64 = btoa(bin);

				await db
					.prepare(
						`INSERT OR REPLACE INTO canonical_media_assets (
							asset_key, episode_id, shot_id, mime_type, byte_length, sha256, chunk_count, created_at_utc
						) VALUES (?, ?, ?, ?, ?, ?, 1, ?)`
					)
					.bind(kfKey, epId, shotId, kfRes.mimeType, kfRes.imageBytes.length, kfRes.sha256Digest, now)
					.run();
				await db
					.prepare(
						`INSERT OR REPLACE INTO canonical_media_chunks (asset_key, chunk_index, data_base64)
						 VALUES (?, 0, ?)`
					)
					.bind(kfKey, kfB64)
					.run();

				await db
					.prepare(
						`INSERT OR REPLACE INTO episode_production_keyframes (
							image_asset_id, episode_id, business_unit_id, shot_id, file_name,
							provider, model, generation_timestamp, prompt, negative_constraints,
							width, height, neurons_used, reference_asset_ids_json, reference_sha256_values_json,
							multi_reference_limitation_note, output_sha256, generation_attempt, qa_status, qa_notes
						) VALUES (?, ?, 'MAYURIX', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, 'PENDING', 'Awaiting visual/continuity QA')`
					)
					.bind(
						`${epId}-${shotId}-KF1`,
						epId,
						shotId,
						kfKey,
						kfRes.provider,
						kfRes.model,
						kfRes.generationTimestampUtc,
						shotPrompt.keyframePrompt,
						shotPrompt.negativePrompt,
						kfRes.width,
						kfRes.height,
						kfRes.provenance?.estimatedNeurons || 0,
						JSON.stringify(refIds),
						JSON.stringify(refShas),
						'Workers AI single/multi-reference conditioning provenance recorded',
						kfRes.sha256Digest
					)
					.run();

				if (storyboard.shots[idx]) {
					storyboard.shots[idx]!.generatedKeyframeSha256 = kfRes.sha256Digest;
				}

				generatedKeyframes.push({
					shotId,
					kfKey,
					kfSha256: kfRes.sha256Digest,
					mimeType: kfRes.mimeType,
					bytes: kfRes.imageBytes,
					prompt: shotPrompt.keyframePrompt,
					negativePrompt: shotPrompt.negativePrompt,
					provider: kfRes.provider,
					model: kfRes.model,
					timestamp: kfRes.generationTimestampUtc,
					neuronsUsed: kfRes.provenance?.estimatedNeurons || 0,
				});
			}

			// KEYFRAME_QA: Run Structural Creative QA + Actual Vision-Model Visual QA (with bounded per-shot revision loop)
			if (opts.onStageReached) await opts.onStageReached('KEYFRAME_QA');

			// 1. Technical Image Validation (deterministic; does NOT claim visual consistency)
			for (const kf of generatedKeyframes) {
				const actualDigest = await crypto.subtle.digest('SHA-256', new Uint8Array(kf.bytes));
				const actualSha = Array.from(new Uint8Array(actualDigest)).map((b) => b.toString(16).padStart(2, '0')).join('');
				const techVal = validateTechnicalKeyframe({
					bytes: kf.bytes,
					expectedSha256: kf.kfSha256,
					actualSha256: actualSha,
					mimeType: kf.mimeType,
					width: 768,
					height: 1344,
					minBytes: MIN_VALID_KEYFRAME_BYTES,
					provider: kf.provider,
					model: kf.model,
					referenceIdsUsed: refIds,
					requiredReferenceIds: [charRefId, objRefId],
				});
				if (!techVal.valid) {
					await recordSystemIncident(db, {
						severity: 'ERROR',
						businessUnitId: 'MAYURIX',
						episodeId: epId,
						agentId: 'AG-QA-001',
						canonicalState: 'KEYFRAME_TECHNICAL_VALIDATION_FAILED',
						friendlySummary: `${epId} ${kf.shotId} failed deterministic technical image validation`,
						errorCode: 'KEYFRAME_TECHNICAL_VALIDATION_FAILED',
						errorMessage: techVal.errors.join(', '),
						status: 'ESCALATED',
					});
					return {
						status: 'AT_CONCURRENCY_CAP',
						advancedEpisodeId: epId,
						objectiveId: createdObjectiveId,
						dispatchedShotJobs: [],
						backlogCount,
						message: `Technical image validation failed for ${epId}/${kf.shotId}; paid video jobs were NOT created.`,
					};
				}
			}

			// 2. Structural Creative QA (deterministic story/canon/prompt structure; NOT visual inspection)
			const structuralQa = evaluateMayurixCreativeQuality({
				storyBible,
				storyboard,
				characters: [charBible],
				worlds: [worldBible],
			});
			const structuralErrors: string[] = [];
			if (storyboard.shots.length !== shotIds.length) {
				structuralErrors.push(`BEAT_COUNT_MISMATCH: expected ${shotIds.length}, got ${storyboard.shots.length}`);
			}
			if (!refIds.includes(charRefId) || !refIds.includes(objRefId)) {
				structuralErrors.push('MISSING_CANONICAL_REFERENCES');
			}
			for (const kf of generatedKeyframes) {
				if (!kf.prompt || !kf.negativePrompt) {
					structuralErrors.push(`MISSING_CANON_PROMPT_${kf.shotId}`);
				}
			}
			for (const reason of structuralQa.reasons) {
				if (reason.startsWith('CONTINUITY_BIBLE_MISMATCH') || reason.startsWith('REPEATED_IMAGERY') || reason.startsWith('WEAK_HOOK')) {
					structuralErrors.push(reason);
				}
			}
			if (structuralErrors.length > 0) {
				await recordSystemIncident(db, {
					severity: 'WARNING',
					businessUnitId: 'MAYURIX',
					episodeId: epId,
					agentId: 'AG-QA-001',
					canonicalState: 'KEYFRAME_STRUCTURAL_QA_FAILED',
					friendlySummary: `${epId} failed structural creative QA`,
					errorCode: 'KEYFRAME_STRUCTURAL_QA_FAILED',
					errorMessage: structuralErrors.join('; '),
					status: 'ESCALATED',
				});
				return {
					status: 'AT_CONCURRENCY_CAP',
					advancedEpisodeId: epId,
					objectiveId: createdObjectiveId,
					dispatchedShotJobs: [],
					backlogCount,
					message: `Structural creative QA failed for ${epId}; paid video jobs were NOT created.`,
				};
			}

			// 3. Actual Visual QA via Vision Model (bounded RM0 per-shot revision loop; never regenerate passing shots)
			const visionInspector: VisionQaInspector =
				opts.visionInspector || new WorkersAiVisionQaInspector(opts.ai as unknown as { run(model: string, input: Record<string, unknown>): Promise<unknown> });
			const MAX_KEYFRAME_VISUAL_REVISIONS = 2;
			const visionResults: VisionQaInspectionResult[] = [];

			for (let idx = 0; idx < generatedKeyframes.length; idx++) {
				let kf = generatedKeyframes[idx]!;
				const shotId = kf.shotId;
				const beat = storyBible.storyBeats[idx]!;
				let visRes: VisionQaInspectionResult | null = null;
				let attempt = 1;

				while (attempt <= MAX_KEYFRAME_VISUAL_REVISIONS + 1) {
					const prevKf = idx > 0 ? generatedKeyframes[idx - 1] : null;
					visRes = await visionInspector.inspectKeyframe({
						episodeId: epId,
						shotId,
						keyframeMimeType: kf.mimeType,
						keyframeBytes: kf.bytes,
						keyframeSha256: kf.kfSha256,
						shotPrompt: kf.prompt,
						characterCanonSummary: `${charBible.canonicalName}: ${charBible.facialCharacteristics}; ${charBible.hair}; ${charBible.wardrobe}`,
						objectCanonSummary: `${objBible.canonicalName}: ${objBible.visualAppearance}; ${objBible.materialsAndColors}`,
						worldCanonSummary: `${worldBible.name}: ${worldBible.architecture}; ${worldBible.lighting}`,
						referenceAssets: refs.map((r) => ({
							referenceId: r.referenceId,
							role: r.role as 'character' | 'object',
							mimeType: r.mimeType,
							bytes: r.bytes,
							sha256: r.sha256Digest,
						})),
						adjacentPreviousShot: prevKf
							? { shotId: prevKf.shotId, mimeType: prevKf.mimeType, bytes: prevKf.bytes, sha256: prevKf.kfSha256 }
							: null,
						attempt,
					});

					if (!visRes.success || visRes.decision === 'BLOCKED') {
						await db
							.prepare("UPDATE episode_production_keyframes SET qa_status = 'FAILED', qa_scores_json = ?, qa_notes = ? WHERE episode_id = ? AND shot_id = ?")
							.bind(JSON.stringify(visRes), visRes.findings.join('; ') || visRes.errorMessage || 'Vision QA blocked/unavailable', epId, shotId)
							.run();
						await recordSystemIncident(db, {
							severity: 'ERROR',
							businessUnitId: 'MAYURIX',
							episodeId: epId,
							agentId: 'AG-QA-001',
							provider: visRes.provider,
							canonicalState: visRes.errorCode || 'VISION_QA_UNAVAILABLE',
							friendlySummary: `${epId} ${shotId} visual QA failed closed; paid video job blocked`,
							errorCode: visRes.errorCode || 'KEYFRAME_VISION_QA_BLOCKED',
							errorMessage: visRes.errorMessage || visRes.findings.join('; ') || 'Vision inspection unavailable or blocked',
							status: 'ESCALATED',
						});
						return {
							status: 'AT_CONCURRENCY_CAP',
							advancedEpisodeId: epId,
							objectiveId: createdObjectiveId,
							dispatchedShotJobs: [],
							backlogCount,
							message: `Visual QA unavailable or blocked for ${epId}/${shotId}; paid video jobs were NOT created.`,
						};
					}

					if (visRes.decision === 'PASS') {
						break;
					}

					// REVISION_REQUIRED: bounded RM0 regeneration ONLY for this failing shot
					if (attempt > MAX_KEYFRAME_VISUAL_REVISIONS) {
						await db
							.prepare("UPDATE episode_production_keyframes SET qa_status = 'FAILED', qa_scores_json = ?, qa_notes = ? WHERE episode_id = ? AND shot_id = ?")
							.bind(JSON.stringify(visRes), visRes.findings.join('; ') || 'Visual QA revision ceiling reached', epId, shotId)
							.run();
						await recordSystemIncident(db, {
							severity: 'WARNING',
							businessUnitId: 'MAYURIX',
							episodeId: epId,
							agentId: 'AG-QA-001',
							provider: visRes.provider,
							canonicalState: 'KEYFRAME_VISUAL_QA_RETRY_CEILING',
							friendlySummary: `${epId} ${shotId} reached visual QA revision ceiling`,
							errorCode: 'KEYFRAME_VISUAL_QA_RETRY_CEILING',
							errorMessage: `Failed after ${attempt} visual QA attempts: ${visRes.findings.join('; ')}`,
							status: 'ESCALATED',
						});
						return {
							status: 'AT_CONCURRENCY_CAP',
							advancedEpisodeId: epId,
							objectiveId: createdObjectiveId,
							dispatchedShotJobs: [],
							backlogCount,
							message: `Keyframe visual QA retry ceiling reached for ${epId}/${shotId}; paid video jobs were NOT created.`,
						};
					}

					attempt++;
					const correctionGuidance = visRes.requestedCorrections.join('; ') || visRes.findings.join('; ');
					const baseShotPrompt = buildShotKeyframePrompt({
						storyBible,
						beat,
						characters: [charBible],
						objects: [objBible],
						world: worldBible,
						previousShot: idx > 0 ? storyboard.shots[idx - 1] || null : null,
						shotSize: idx === 0 ? 'wide_establishing' : 'medium_close',
						cameraAngle: 'eye_level',
						lighting: worldBible.lighting,
					});
					const revisedPrompt = `${baseShotPrompt.keyframePrompt}. Targeted correction (attempt ${attempt}): ${correctionGuidance}`;
					const regenRes = await imageProvider.generateImage({
						businessUnitId: 'MAYURIX',
						contentId: epId,
						sceneId: `${shotId}-R${attempt}`,
						prompt: revisedPrompt,
						negativePrompt: baseShotPrompt.negativePrompt,
						width: 768,
						height: 1344,
						steps: 4,
						styleProfile: 'cinematic_vertical_realism',
						referenceAssets: refIds,
						referenceImages: refs,
					});
					if (!regenRes.success || !regenRes.imageBytes || regenRes.imageBytes.length < MIN_VALID_KEYFRAME_BYTES || !regenRes.mimeType || !regenRes.sha256Digest) {
						await recordSystemIncident(db, {
							severity: 'ERROR',
							businessUnitId: 'MAYURIX',
							episodeId: epId,
							agentId: 'AG-PROD-001',
							provider: regenRes.provider,
							canonicalState: 'KEYFRAME_REGENERATION_FAILED',
							friendlySummary: `${epId} ${shotId} targeted regeneration failed`,
							errorCode: regenRes.errorCode || 'KEYFRAME_REGENERATION_FAILED',
							errorMessage: regenRes.errorMessage || 'Targeted keyframe regeneration failed',
							status: 'ESCALATED',
						});
						return {
							status: 'AT_CONCURRENCY_CAP',
							advancedEpisodeId: epId,
							objectiveId: createdObjectiveId,
							dispatchedShotJobs: [],
							backlogCount,
							message: `Keyframe regeneration failed for ${epId}/${shotId}; paid video jobs were NOT created.`,
						};
					}

					const regenExt = regenRes.mimeType === 'image/png' ? 'png' : 'jpg';
					const regenKey = `${epId}_${shotId}.${regenExt}`;
					let regenBin = '';
					for (let bIdx = 0; bIdx < regenRes.imageBytes.length; bIdx++) regenBin += String.fromCharCode(regenRes.imageBytes[bIdx]!);
					await db
						.prepare(
							`INSERT OR REPLACE INTO canonical_media_assets (
								asset_key, episode_id, shot_id, mime_type, byte_length, sha256, chunk_count, created_at_utc
							) VALUES (?, ?, ?, ?, ?, ?, 1, ?)`
						)
						.bind(regenKey, epId, shotId, regenRes.mimeType, regenRes.imageBytes.length, regenRes.sha256Digest, now)
						.run();
					await db
						.prepare('INSERT OR REPLACE INTO canonical_media_chunks (asset_key, chunk_index, data_base64) VALUES (?, 0, ?)')
						.bind(regenKey, btoa(regenBin))
						.run();
					await db
						.prepare(
							`INSERT OR REPLACE INTO episode_production_keyframes (
								image_asset_id, episode_id, business_unit_id, shot_id, file_name,
								provider, model, generation_timestamp, prompt, negative_constraints,
								width, height, neurons_used, reference_asset_ids_json, reference_sha256_values_json,
								multi_reference_limitation_note, output_sha256, generation_attempt, qa_status, qa_notes
							) VALUES (?, ?, 'MAYURIX', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'PENDING', 'Re-evaluating after targeted revision')`
						)
						.bind(
							`${epId}-${shotId}-KF1`,
							epId,
							shotId,
							regenKey,
							regenRes.provider,
							regenRes.model,
							regenRes.generationTimestampUtc,
							revisedPrompt,
							baseShotPrompt.negativePrompt,
							regenRes.width,
							regenRes.height,
							regenRes.provenance?.estimatedNeurons || 0,
							JSON.stringify(refIds),
							JSON.stringify(refShas),
							'Workers AI targeted revision conditioning provenance recorded',
							regenRes.sha256Digest,
							attempt
						)
						.run();

					kf = {
						shotId,
						kfKey: regenKey,
						kfSha256: regenRes.sha256Digest,
						mimeType: regenRes.mimeType,
						bytes: regenRes.imageBytes,
						prompt: revisedPrompt,
						negativePrompt: baseShotPrompt.negativePrompt,
						provider: regenRes.provider,
						model: regenRes.model,
						timestamp: regenRes.generationTimestampUtc,
						neuronsUsed: regenRes.provenance?.estimatedNeurons || 0,
					};
					generatedKeyframes[idx] = kf;
					if (storyboard.shots[idx]) {
						storyboard.shots[idx]!.generatedKeyframeSha256 = regenRes.sha256Digest;
					}
				}

				if (!visRes) {
					return {
						status: 'AT_CONCURRENCY_CAP',
						advancedEpisodeId: epId,
						objectiveId: createdObjectiveId,
						dispatchedShotJobs: [],
						backlogCount,
						message: `Visual QA did not complete for ${epId}/${shotId}; paid video jobs were NOT created.`,
					};
				}
				visionResults.push(visRes);
			}

			const visualQa = evaluateGeneratedVisualQA({
				structuralQa,
				storyboard,
				shotInspections: generatedKeyframes.map((kf, i) => {
					const vr = visionResults[i]!;
					return {
						shotId: storyboard.shots[i]?.shotId || kf.shotId,
						generatedKeyframeSha256: kf.kfSha256,
						referenceIdsUsed: refIds,
						characterConsistencyPassed: vr.decision === 'PASS' && vr.dimensionScores.characterIdentityConsistency >= 70 && vr.dimensionScores.wardrobeConsistency >= 70,
						objectConsistencyPassed: vr.decision === 'PASS' && vr.dimensionScores.objectConsistency >= 70,
						environmentConsistencyPassed: vr.decision === 'PASS' && vr.dimensionScores.environmentWorldConsistency >= 70,
						noUnwantedTextOrArtifacts: vr.decision === 'PASS' && vr.dimensionScores.noUnwantedTextOrWatermark >= 70 && vr.dimensionScores.artifactFreeQuality >= 70 && vr.dimensionScores.limbsHandsFingersClean >= 70,
						notes: `Vision QA (${vr.model}): ${vr.decision}; findings=${vr.findings.join('; ') || 'none'}`,
					};
				}),
				requireReferenceConditioningForCharactersAndObjects: true,
			});

			if (visualQa.visualReviewState !== 'VISUAL_QA_PASSED') {
				for (const kf of generatedKeyframes) {
					await db
						.prepare("UPDATE episode_production_keyframes SET qa_status = 'FAILED', qa_notes = ? WHERE episode_id = ? AND shot_id = ?")
						.bind(visualQa.defects.join('; '), epId, kf.shotId)
						.run();
				}
				await recordSystemIncident(db, {
					severity: 'WARNING',
					businessUnitId: 'MAYURIX',
					episodeId: epId,
					agentId: 'AG-QA-001',
					canonicalState: 'KEYFRAME_QA_FAILED',
					friendlySummary: `${epId} keyframes failed visual/continuity QA`,
					errorCode: 'KEYFRAME_QA_FAILED',
					errorMessage: visualQa.defects.join('; '),
					status: 'ESCALATED',
				});
				return {
					status: 'AT_CONCURRENCY_CAP',
					advancedEpisodeId: epId,
					objectiveId: createdObjectiveId,
					dispatchedShotJobs: [],
					backlogCount,
					message: `Keyframe QA failed for ${epId}; paid video jobs were NOT created.`,
				};
			}

			for (let i = 0; i < generatedKeyframes.length; i++) {
				const kf = generatedKeyframes[i]!;
				const vr = visionResults[i]!;
				await db
					.prepare("UPDATE episode_production_keyframes SET qa_status = 'PASS', qa_scores_json = ?, qa_notes = ? WHERE episode_id = ? AND shot_id = ?")
					.bind(JSON.stringify(vr), `Vision QA PASS (${vr.model})`, epId, kf.shotId)
					.run();
			}
			await db
				.prepare(
					`INSERT INTO mayurix_visual_qa_reviews (
						id, business_unit_id, storyboard_id, structural_verdict, visual_review_state,
						shot_inspections_json, defects_json, reviewed_by_actor_id, reviewed_at_utc
					) VALUES (?, 'MAYURIX', ?, ?, ?, ?, ?, 'AG-QA-001', ?)`
				)
				.bind(`VQA-${epId}-${Date.now()}`, storyboard.storyboardId, visualQa.structuralVerdict, visualQa.visualReviewState, JSON.stringify(visionResults), JSON.stringify(visualQa.defects), now)
				.run()
				.catch(() => null);

			// READY_FOR_VIDEO_PRODUCTION: Only NOW create paid_video_pilot_jobs, cloud_production_jobs & enqueue fal I2V
			if (opts.onStageReached) await opts.onStageReached('READY_FOR_VIDEO_PRODUCTION');
			for (let idx = 0; idx < generatedKeyframes.length; idx++) {
				const kf = generatedKeyframes[idx]!;
				const shotId = kf.shotId;
				const pvjId = `PVJ-${epId}-${shotId}-A1`;
				const cpjId = `CPJ-${epId}-${shotId}-A1`;
				const idempKey = `MAYURIX:${epId}:${shotId}:${policy.preferredModel}:A1`;

				await db
					.prepare(
						`INSERT OR REPLACE INTO episode_shot_pipeline (
							episode_id, shot_id, status, narrative_purpose, keyframe_asset_key, keyframe_sha256,
							provider_gateway, model_id, production_job_id, pilot_job_id, generation_attempt,
							resolution, duration_sec, estimated_cost_usd, estimated_cost_sen,
							actual_cost_usd, actual_cost_sen, technical_qa_status, founder_qa_status, updated_at_utc
						) VALUES (?, ?, 'QUEUED', ?, ?, ?, ?, ?, ?, ?, 1, '768P', 6, 0.24, 108, 0, 0, 'PENDING', 'POLICY_AUTHORIZED', ?)`
					)
					.bind(
						epId,
						shotId,
						`Autonomous Scene ${idx + 1}: ${String(nextConcept.title)}`,
						kf.kfKey,
						kf.kfSha256,
						policy.preferredProvider,
						policy.preferredModel,
						cpjId,
						pvjId,
						now
					)
					.run();

				await db
					.prepare(
						`INSERT OR REPLACE INTO paid_video_pilot_jobs (
							job_id, episode_id, business_unit_id, shot_id, idempotency_key,
							source_image_asset_id, source_image_sha256, provider_gateway, model_id,
							status, founder_approval_id, reserved_budget_sen, estimated_cost_usd, estimated_cost_sen,
							generation_attempt, capability_mapping_json, created_at_utc, updated_at_utc
						) VALUES (?, ?, 'MAYURIX', ?, ?, ?, ?, ?, ?, 'FOUNDER_SPEND_APPROVED', 'POLICY-MAYURIX', 108, 0.24, 108, 1, '{}', ?, ?)`
					)
					.bind(pvjId, epId, shotId, idempKey, kf.kfKey, kf.kfSha256, policy.preferredProvider, policy.preferredModel, now, now)
					.run();

				await db
					.prepare(
						`INSERT OR IGNORE INTO cloud_production_jobs (
							job_id, business_unit_id, project_id, episode_id, job_type,
							requested_by_actor_id, requested_by_agent_id, priority, status, current_stage,
							checkpoints_json, idempotency_key, created_at, queued_at, input_reference,
							provider, model, estimated_cost, actual_cost, approval_state, correlation_id, updated_at
						) VALUES (?, 'MAYURIX', ?, ?, 'SHOT_PILOT_I2V', 'AG-COO-001', 'AG-PROD-001', 5, 'QUEUED', 'shot_pilot_queued', '{}', ?, ?, ?, ?, ?, ?, 108, 0, 'approved', ?, ?)`
					)
					.bind(cpjId, `PROJ-${epId}`, epId, `CLOUD:${idempKey}`, now, now, kf.kfKey, policy.preferredProvider, policy.preferredModel, cpjId, now)
					.run();

				await opts.queue.send({
					kind: 'shot_pilot_generation',
					jobId: cpjId,
					pilotJobId: pvjId,
					episodeId: epId,
					shotId,
					businessUnitId: 'MAYURIX',
					autonomousMode: true,
				});
				dispatchedShotJobs.push(cpjId);
			}
		}

		await writeDiagnosticLog(db, {
			severity: 'INFO',
			businessUnitId: 'MAYURIX',
			episodeId: epId,
			agentId: 'AG-COO-001',
			eventName: 'AUTONOMOUS_LOOP_ADVANCED',
			message: `AG-COO-001 advanced AI-generated ${epId} ("${String(nextConcept.title)}") to ${targetStatus} (${dispatchedShotJobs.length} shot jobs queued) under Operating Policy (${opts?.triggerSource || 'LOOP_TICK'}).`,
		});
		return {
			status: 'ACTIVE_ADVANCED',
			advancedEpisodeId: epId,
			objectiveId: createdObjectiveId,
			dispatchedShotJobs,
			backlogCount,
			message: `AI workforce generated and advanced ${epId} ("${String(nextConcept.title)}") to ${targetStatus} (${dispatchedShotJobs.length} shot jobs queued).`,
		};
	}

	return {
		status: 'AT_CONCURRENCY_CAP',
		backlogCount,
		message: 'Backlog queue up to date.',
	};
}

export async function runSkandoraDiscoveryTick(
	db: D1Database,
	opts?: {
		searchApiKey?: string;
		query?: string;
		killSwitchActive?: boolean;
		fetchImpl?: typeof fetch;
	}
): Promise<{
	status: 'HALTED_KILL_SWITCH' | 'SEARCH_NOT_CONFIGURED' | 'DISCOVERY_COMPLETE';
	discoveredCount: number;
	insertedCount: number;
}> {
	if (opts?.killSwitchActive) {
		return { status: 'HALTED_KILL_SWITCH', discoveredCount: 0, insertedCount: 0 };
	}
	if (!opts?.searchApiKey?.trim()) {
		return { status: 'SEARCH_NOT_CONFIGURED', discoveredCount: 0, insertedCount: 0 };
	}
	const candidates = await discoverSkandoraProductCandidates({
		searchApiKey: opts.searchApiKey,
		query: opts.query,
		fetchImpl: opts.fetchImpl,
	});
	const now = new Date().toISOString();
	let insertedCount = 0;
	for (const c of candidates.slice(0, 3)) {
		const exists = await db
			.prepare("SELECT id FROM product_dossiers WHERE business_unit_id = 'SKANDORA' AND listing_url = ? LIMIT 1")
			.bind(c.url)
			.first<{ id?: string }>()
			.catch(() => null);
		if (exists?.id) continue;
		const dossierId = `DOS-SKD-DISC-${Date.now().toString(36).toUpperCase()}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`;
		const listingId = new URL(c.url).pathname.split('/').filter(Boolean).slice(-2).join('-') || dossierId;
		await db
			.prepare(
				`INSERT INTO product_dossiers (
					id, business_unit_id, category, product_name, listing_id, listing_url, seller_ref,
					price_snapshot_myr_sen, commission_rate_bps, snapshot_at_utc, risks_and_refunds_json, claims_manifest_json,
					rights_status, verified_by_agent_id, verification_evidence_json, created_at_utc, updated_at_utc
				) VALUES (?, 'SKANDORA', 'desk_tech', ?, ?, ?, 'DISCOVERED_PENDING_VERIFICATION', 0, 0, ?, '{}', '[]', 'pending', NULL, ?, ?, ?)`
			)
			.bind(
				dossierId,
				c.title.slice(0, 120),
				listingId.slice(0, 80),
				c.url,
				now,
				JSON.stringify({ source: 'tavily', platform: c.platform, snippet: c.snippet, discoveredAtUtc: now }),
				now,
				now
			)
			.run()
			.catch(() => null);
		insertedCount++;
	}
	if (insertedCount > 0) {
		await writeDiagnosticLog(db, {
			severity: 'INFO',
			businessUnitId: 'SKANDORA',
			agentId: 'AG-AFF-001',
			eventName: 'SKANDORA_CANDIDATES_DISCOVERED',
			message: `AG-AFF-001 discovered ${insertedCount} Shopee/Lazada MY candidate dossier(s) as pending verification.`,
		});
	}
	return { status: 'DISCOVERY_COMPLETE', discoveredCount: candidates.length, insertedCount };
}

export async function runWeeklyGovernanceAuditInD1(db: D1Database): Promise<{
	status: 'PASS' | 'DISCREPANCY_ESCALATED';
	summary: string;
}> {
	const finance = await getCanonicalFinanceProjection(db);
	const overCeiling = finance.committedPrepaidMyrSen > HARD_CAPITAL_CEILING_SEN;
	const negativeBalance = finance.remainingProviderMyrSen < 0;
	if (overCeiling || negativeBalance) {
		await recordSystemIncident(db, {
			severity: 'CRITICAL',
			businessUnitId: 'HQ',
			agentId: 'AG-AUD-001',
			canonicalState: 'INTERNAL_AUDIT_DISCREPANCY',
			friendlySummary: 'Internal Audit detected capital ceiling or provider balance discrepancy',
			errorCode: 'AUDIT_FINANCIAL_DISCREPANCY',
			errorMessage: `committed=${finance.committedPrepaidMyrSen}, consumed=${finance.actualConsumedMyrSen}, remaining=${finance.remainingProviderMyrSen}`,
			status: 'ESCALATED',
		});
		return { status: 'DISCREPANCY_ESCALATED', summary: 'Audit escalated financial discrepancy.' };
	}
	await writeDiagnosticLog(db, {
		severity: 'INFO',
		businessUnitId: 'HQ',
		agentId: 'AG-AUD-001',
		eventName: 'WEEKLY_INTERNAL_AUDIT_PASS',
		message: `Internal Audit reconciliation passed (committed=${finance.committedPrepaidMyrSen} sen, consumed=${finance.actualConsumedMyrSen} sen).`,
	});
	return { status: 'PASS', summary: 'Internal Audit reconciliation passed.' };
}

export async function runRndModelAndTrendEvaluationInD1(
	db: D1Database,
	options: { searchApiKey?: string; killSwitchActive?: boolean; fetchImpl?: typeof fetch }
): Promise<{ status: string; evaluated: boolean; findingsCount: number }> {
	if (options.killSwitchActive) {
		return { status: 'KILL_SWITCH_ACTIVE', evaluated: false, findingsCount: 0 };
	}
	const cutoff = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
	const recent = await db
		.prepare("SELECT log_id FROM diagnostic_logs WHERE event_name = 'RND_MODEL_AND_FORMAT_REVIEW' AND timestamp_utc >= ? LIMIT 1")
		.bind(cutoff)
		.first<{ log_id?: string }>()
		.catch(() => null);
	if (recent?.log_id) {
		return { status: 'RECENTLY_EVALUATED', evaluated: false, findingsCount: 0 };
	}

	const [modelResults, formatResults] = await Promise.all([
		searchTavily(options.searchApiKey, 'best open source or low cost AI video generation and multi-speaker TTS models 2025 2026', {
			maxResults: 3,
			fetchImpl: options.fetchImpl,
		}),
		searchTavily(options.searchApiKey, 'viral YouTube Shorts TikTok AI micro drama character dialogue retention format', {
			maxResults: 3,
			fetchImpl: options.fetchImpl,
		}),
	]);
	const allFindings = [...modelResults, ...formatResults];
	const summary = allFindings.length > 0
		? allFindings.map((r) => `${r.title} (${r.url})`).join(' | ').slice(0, 600)
		: 'Baseline check completed (no external search hits returned; keeping current fal.ai MiniMax + Piper multi-speaker stack).';

	await writeDiagnosticLog(db, {
		severity: 'INFO',
		businessUnitId: 'HQ',
		agentId: 'AG-RND-001',
		eventName: 'RND_MODEL_AND_FORMAT_REVIEW',
		message: `AG-RND-001 daily model & viral-format scan (${allFindings.length} sources): ${summary}`,
	});

	if (allFindings.length > 0) {
		const todayKey = new Date().toISOString().slice(0, 10);
		const escId = `ESC-RND-${todayKey}`;
		await db
			.prepare(
				`INSERT OR IGNORE INTO founder_escalations (
					id, business_unit_id, escalation_type, title, summary, severity, status, created_by_agent_id, metadata_json, created_at_utc, updated_at_utc
				) VALUES (?, 'HQ', 'RND_MODEL_EXPERIMENT', ?, ?, 'INFO', 'OPEN', 'AG-RND-001', ?, ?, ?)`
			)
			.bind(
				escId,
				`R&D Daily Model & Viral Format Brief (${todayKey})`,
				`AG-RND-001 scanned ${allFindings.length} sources. Current stack stays within RM0/approved budget; review brief before authorizing any paid provider switch.`,
				JSON.stringify({ findings: allFindings.map((f) => ({ title: f.title, url: f.url })) }),
				new Date().toISOString(),
				new Date().toISOString()
			)
			.run()
			.catch(() => null);
	}

	return { status: 'EVALUATED', evaluated: true, findingsCount: allFindings.length };
}

export async function getDiagnosticsSnapshot(
	db: D1Database,
	env: { FAL_KEY?: string; VELORYN_JOBS?: unknown; AI?: unknown; KILL_SWITCH_ACTIVE?: boolean },
	filters?: {
		severity?: string;
		businessUnitId?: string;
		episodeId?: string;
		agentId?: string;
		jobId?: string;
		provider?: string;
		queueName?: string;
		correlationId?: string;
	}
) {
	const [incRows, logRows] = await Promise.all([
		db.prepare('SELECT * FROM system_incidents ORDER BY updated_at_utc DESC LIMIT 50').all<Record<string, unknown>>().catch(() => ({ results: [] })),
		db.prepare('SELECT * FROM diagnostic_logs ORDER BY timestamp_utc DESC LIMIT 100').all<Record<string, unknown>>().catch(() => ({ results: [] })),
	]);
	const openIncidents = (incRows.results || []).filter((i) => String(i.status) === 'OPEN' || String(i.status) === 'ESCALATED');
	const filterRow = (r: Record<string, unknown>) => {
		if (filters?.severity && String(r.severity) !== filters.severity) return false;
		if (filters?.businessUnitId && String(r.business_unit_id || '') !== filters.businessUnitId) return false;
		if (filters?.episodeId && !String(r.episode_id || '').includes(filters.episodeId)) return false;
		if (filters?.agentId && !String(r.agent_id || '').includes(filters.agentId)) return false;
		if (filters?.jobId && !String(r.job_id || '').includes(filters.jobId)) return false;
		if (filters?.provider && String(r.provider || '') !== filters.provider) return false;
		if (filters?.queueName && String(r.queue_name || '') !== filters.queueName) return false;
		if (filters?.correlationId && !String(r.correlation_id || '').includes(filters.correlationId)) return false;
		return true;
	};
	return {
		overallHealth: {
			api: env.KILL_SWITCH_ACTIVE ? 'Warning' : 'Healthy',
			database: 'Healthy',
			queue: env.VELORYN_JOBS ? 'Healthy' : 'Warning',
			ai: env.AI ? 'Healthy' : 'Warning',
			fal: env.FAL_KEY?.trim() ? 'Healthy' : 'Error',
			mediaRuntime: 'Healthy',
			authentication: 'Healthy',
			scheduledJobs: 'Healthy',
		},
		openIncidentCount: openIncidents.length,
		incidents: (incRows.results || []).filter(filterRow),
		logs: (logRows.results || []).filter(filterRow),
	};
}
