/**
 * Veloryn Group - Stage G4.3 Model-Agnostic Media Adapter & Pre/Post-Render Governance Engine
 *
 * Portable Worker-compatible core:
 * - Implements MediaStorageAdapter, MediaProviderAdapter, and pre/post-render D1 validation.
 * - Zero permanent dependency on a local laptop; local/CI FFmpeg or cloud render workers
 *   plug into the same MediaRenderAdapter contract and report ffprobe + SHA-256 to D1.
 * - Enforces RM0.00 external spend, paid-provider rejection, rights/provenance checks,
 *   business-unit isolation, and fail-closed technical QA.
 */

import { type D1Database, computeSha256, prepareAuditEventStatement } from './db.js';
import {
	getContentItemsFromD1,
	getRightsManifestsFromD1,
	runIndependentQaGate,
	validateRightsAndProvenance,
} from './media_pipelines.js';
import type {
	MediaProviderAdapter,
	MediaRenderResult,
	MediaStorageAdapter,
	MediaStorageObject,
	StorageBackend,
} from './prompts.js';
import { validateAgentInput } from './security.js';

export interface RenderPrecheckResult {
	allowed: boolean;
	contentId: string;
	businessUnitId: 'MAYURIX' | 'SKANDORA';
	rightsManifestId?: string;
	defects: string[];
}

export interface SafeCaptionSegment {
	startSec: number;
	endSec: number;
	text: string;
}

/**
 * Sanitizes caption/subtitle text and rejects command/injection attempts before rendering.
 */
export function sanitizeRenderCaptionText(rawText: string): {
	safe: boolean;
	sanitized: string;
	reason?: string;
} {
	const inputCheck = validateAgentInput(rawText);
	if (!inputCheck.safe) {
		return {
			safe: false,
			sanitized: '',
			reason: `SECURITY_VIOLATION: ${inputCheck.violationCode}`,
		};
	}
	// Reject shell metacharacters or FFmpeg filter-escape injection patterns
	if (/[`$();|&<>\\]|\$\{/.test(rawText)) {
		return {
			safe: false,
			sanitized: '',
			reason: 'UNSAFE_RENDER_INPUT: Shell or filter metacharacters rejected.',
		};
	}
	const cleaned = rawText
		.replace(/[\r\n\t]+/g, ' ')
		.replace(/[^\x20-\x7E]/g, '')
		.trim()
		.slice(0, 180);
	return { safe: true, sanitized: cleaned };
}

/**
 * Zero-cost model-agnostic MediaProviderAdapter.
 * Strictly rejects paid providers when EXTERNAL_PAID_APIS_ENABLED !== 'true'.
 */
export class ZeroCostMediaProviderAdapter implements MediaProviderAdapter {
	readonly providerId: string;
	readonly isPaidProvider: boolean;
	private readonly externalPaidApisEnabled: boolean;

	constructor(options?: {
		providerId?: string;
		isPaidProvider?: boolean;
		externalPaidApisEnabled?: boolean;
	}) {
		this.providerId = options?.providerId || 'veloryn_zero_cost_local_media';
		this.isPaidProvider = options?.isPaidProvider ?? false;
		this.externalPaidApisEnabled = options?.externalPaidApisEnabled ?? false;
	}

	async generateAsset(request: {
		modality: 'image' | 'video' | 'audio';
		prompt: string;
		businessUnitId: 'MAYURIX' | 'SKANDORA';
		maxCostMyrSen: number;
	}): Promise<{
		assetBytes: Uint8Array;
		mimeType: string;
		costMyrSen: number;
		modelUsed: string;
	}> {
		if (this.isPaidProvider || !this.externalPaidApisEnabled && request.maxCostMyrSen > 0) {
			throw new Error(
				`PAID_MEDIA_PROVIDER_DISABLED: Provider "${this.providerId}" is blocked by RM0.00 / EXTERNAL_PAID_APIS_ENABLED=false invariant.`
			);
		}
		if (this.isPaidProvider) {
			throw new Error(
				`PAID_MEDIA_PROVIDER_DISABLED: Paid provider "${this.providerId}" is not authorized in G4.3.`
			);
		}
		const scan = validateAgentInput(request.prompt);
		if (!scan.safe) {
			throw new Error(`SECURITY_VIOLATION: ${scan.violationCode}`);
		}
		const encoder = new TextEncoder();
		const descriptor = JSON.stringify({
			modality: request.modality,
			businessUnitId: request.businessUnitId,
			providerId: this.providerId,
			costMyrSen: 0,
		});
		return {
			assetBytes: encoder.encode(descriptor),
			mimeType: request.modality === 'image' ? 'image/png' : request.modality === 'audio' ? 'audio/aac' : 'video/mp4',
			costMyrSen: 0,
			modelUsed: 'zero_cost_tier_1_procedural',
		};
	}
}

/**
 * Portable MediaStorageAdapter supporting D1-tracked local/CI artifacts or R2 buckets
 * without hardcoding local laptop paths into the production Worker.
 */
export class PortableMediaStorageAdapter implements MediaStorageAdapter {
	readonly backend: StorageBackend;
	private readonly objectIndex = new Map<string, MediaStorageObject>();

	constructor(backend: StorageBackend = 'local_ci_artifact') {
		this.backend = backend;
	}

	async putObject(key: string, data: Uint8Array, mimeType: string): Promise<MediaStorageObject> {
		const hashBuffer = await crypto.subtle.digest('SHA-256', new Uint8Array(data));
		const sha256Digest = Array.from(new Uint8Array(hashBuffer))
			.map((b) => b.toString(16).padStart(2, '0'))
			.join('');
		const storageRef =
			this.backend === 'r2_bucket'
				? `r2://veloryn-assets/${key}`
				: this.backend === 'cloud_render_worker'
				? `cloud://veloryn-renders/${key}`
				: `ci-artifact://${key}`;
		const obj: MediaStorageObject = {
			storageBackend: this.backend,
			storageRef,
			sha256Digest,
			byteSize: data.byteLength,
			mimeType,
		};
		this.objectIndex.set(storageRef, obj);
		return obj;
	}

	async getObjectMetadata(storageRef: string): Promise<MediaStorageObject | null> {
		return this.objectIndex.get(storageRef) || null;
	}
}

/**
 * Validates pre-render preconditions in D1:
 * - Business-unit isolation
 * - Approved content_item & shot-plan readiness
 * - Verified rights_manifest & provenance
 * - Caption/input safety (rejects command/prompt injection)
 * - Paid provider rejection
 */
export async function validateBeforeRender(
	db: D1Database,
	params: {
		contentId: string;
		businessUnitId: 'MAYURIX' | 'SKANDORA';
		providerId?: string;
		isPaidProvider?: boolean;
		captions?: SafeCaptionSegment[];
	}
): Promise<RenderPrecheckResult> {
	const defects: string[] = [];

	if (params.isPaidProvider) {
		defects.push('PAID_MEDIA_PROVIDER_DISABLED: Paid image/video/audio providers are strictly disabled in G4.3.');
	}

	const items = await getContentItemsFromD1(db);
	const item = items.find((c) => c.id === params.contentId);
	if (!item) {
		defects.push(`CONTENT_ITEM_NOT_FOUND: ${params.contentId}`);
		return {
			allowed: false,
			contentId: params.contentId,
			businessUnitId: params.businessUnitId,
			defects,
		};
	}

	if (item.businessUnitId !== params.businessUnitId) {
		defects.push(
			`BUSINESS_UNIT_ISOLATION_VIOLATION: Content ${params.contentId} belongs to ${item.businessUnitId}, not ${params.businessUnitId}.`
		);
	}

	if (item.qaState !== 'passed' || (item.status !== 'shot_plan_ready' && item.status !== 'awaiting_founder_approval')) {
		defects.push(
			`CONTENT_NOT_APPROVED_FOR_RENDER: status="${item.status}", qaState="${item.qaState}".`
		);
	}

	const manifests = await getRightsManifestsFromD1(db);
	const manifest = item.rightsManifestRef
		? manifests.find((m) => m.id === item.rightsManifestRef)
		: null;
	const rightsRes = validateRightsAndProvenance(manifest, params.businessUnitId);
	defects.push(...rightsRes.defects);

	if (Array.isArray(params.captions)) {
		for (const cap of params.captions) {
			const capCheck = sanitizeRenderCaptionText(cap.text);
			if (!capCheck.safe) {
				defects.push(capCheck.reason || 'UNSAFE_CAPTION_INPUT');
			}
		}
	}

	return {
		allowed: defects.length === 0,
		contentId: params.contentId,
		businessUnitId: params.businessUnitId,
		rightsManifestId: manifest?.id,
		defects,
	};
}

/**
 * Validates ffprobe technical metadata against G4 vertical master requirements:
 * - 1080x1920 vertical resolution
 * - H.264 video codec + AAC audio codec
 * - 24-30 FPS
 * - Non-zero duration
 * - Honest technical QA semantics: distinguishes renderer-generated caption placement,
 *   structural validation, and human visual QA (never equating renderer placement with visual QA).
 */
export function validateFfprobeTechnicalMetadata(
	meta: MediaRenderResult['technicalMetadata'] | undefined
): { valid: boolean; defects: string[] } {
	const defects: string[] = [];
	if (!meta) {
		return { valid: false, defects: ['FFPROBE_METADATA_MISSING: No ffprobe technical metadata supplied.'] };
	}
	if (meta.widthPx !== 1080 || meta.heightPx !== 1920) {
		defects.push(`FFPROBE_INVALID_RESOLUTION: Expected 1080x1920, got ${meta.widthPx}x${meta.heightPx}.`);
	}
	if (!/^h264$/i.test(meta.codecVideo)) {
		defects.push(`FFPROBE_INVALID_VIDEO_CODEC: Expected h264, got "${meta.codecVideo}".`);
	}
	if (!/^aac$/i.test(meta.codecAudio)) {
		defects.push(`FFPROBE_INVALID_AUDIO_CODEC: Expected aac, got "${meta.codecAudio}".`);
	}
	if (typeof meta.fps !== 'number' || meta.fps < 24 || meta.fps > 30) {
		defects.push(`FFPROBE_INVALID_FPS: Expected 24-30 fps, got ${meta.fps}.`);
	}
	if (typeof meta.durationMs !== 'number' || meta.durationMs <= 0) {
		defects.push(`FFPROBE_INVALID_DURATION: Expected > 0ms, got ${meta.durationMs}.`);
	}
	if (meta.structuralValidationPassed === false) {
		defects.push('STRUCTURAL_VALIDATION_FAILED: ffprobe structural validation reported failure.');
	}
	if (meta.captionPlacementMode !== 'renderer_safe_area_generated') {
		defects.push('CAPTION_PLACEMENT_MISSING: Renderer-generated safe-area caption placement was not applied.');
	}
	if (meta.visualQaStatus === 'visual_defect_flagged') {
		defects.push('VISUAL_QA_DEFECT_FLAGGED: Human/visual inspection flagged visual defects.');
	}
	return { valid: defects.length === 0, defects };
}

/**
 * Registers a rendered master MP4 in D1 media_assets & updates content_items after verifying
 * pre-render rights/isolation AND post-render ffprobe technical QA + SHA-256 integrity.
 * Fails closed on technical QA failure (routes to AG-QA-001 in_review).
 */
export async function registerRenderedMasterInD1(
	db: D1Database,
	params: {
		contentId: string;
		businessUnitId: 'MAYURIX' | 'SKANDORA';
		storageBackend: StorageBackend;
		storageRef: string;
		sha256Digest: string;
		byteSize: number;
		sourceProvider: string;
		technicalMetadata?: MediaRenderResult['technicalMetadata'];
		captionText?: string;
		actorId: string;
	}
): Promise<{
	success: boolean;
	assetId?: string;
	contentId: string;
	status: string;
	qaState: string;
	sha256Digest?: string;
	approvalId?: string;
	defects: string[];
}> {
	const precheck = await validateBeforeRender(db, {
		contentId: params.contentId,
		businessUnitId: params.businessUnitId,
	});
	const techCheck = validateFfprobeTechnicalMetadata(params.technicalMetadata);
	const allDefects = [...precheck.defects, ...techCheck.defects];

	if (!params.sha256Digest || !/^[a-f0-9]{64}$/i.test(params.sha256Digest)) {
		allDefects.push('INVALID_MASTER_SHA256: Rendered master requires a valid 64-char hex SHA-256 digest.');
	}
	if (params.byteSize <= 0) {
		allDefects.push('MALFORMED_MASTER_ASSET: Rendered master byteSize must be > 0.');
	}

	const items = await getContentItemsFromD1(db);
	const item = items.find((c) => c.id === params.contentId);

	if (allDefects.length > 0 || !params.technicalMetadata || !precheck.rightsManifestId) {
		const finalDefects = allDefects.length > 0 ? allDefects : ['MISSING_RENDER_METADATA_OR_RIGHTS'];
		const qaFail = await runIndependentQaGate(db, {
			contentId: params.contentId,
			businessUnitId: params.businessUnitId,
			format: item?.format || 'vertical_9_16_short',
			title: item?.title || params.contentId,
			seriesId: item?.seriesId,
			scriptRef: item?.scriptRef,
			rightsManifestRef: item?.rightsManifestRef,
			claimsManifestRef: item?.claimsManifestRef,
			defects: finalDefects,
			actorId: params.actorId,
		});
		return {
			success: false,
			contentId: params.contentId,
			status: qaFail.status,
			qaState: qaFail.qaState,
			approvalId: qaFail.approvalId,
			defects: finalDefects,
		};
	}

	const verifiedMeta = params.technicalMetadata;
	const verifiedRightsId = precheck.rightsManifestId;
	const now = new Date().toISOString();
	const assetId = `AST-MASTER-${Date.now()}-${Math.random().toString(36).substring(2, 6).toUpperCase()}`;
	const captionSha256 = await computeSha256(params.captionText || '');

	await db
		.prepare(
			`INSERT INTO media_assets (
				id, business_unit_id, content_id, asset_type, storage_backend, storage_ref,
				sha256_digest, mime_type, byte_size, duration_ms, width_px, height_px,
				technical_metadata_json, rights_manifest_id, source_provider, cost_myr_sen, created_at_utc
			) VALUES (?, ?, ?, 'master_mp4', ?, ?, ?, 'video/mp4', ?, ?, ?, ?, ?, ?, ?, 0, ?)`
		)
		.bind(
			assetId,
			params.businessUnitId,
			params.contentId,
			params.storageBackend,
			params.storageRef,
			params.sha256Digest,
			params.byteSize,
			verifiedMeta.durationMs,
			verifiedMeta.widthPx,
			verifiedMeta.heightPx,
			JSON.stringify(verifiedMeta),
			verifiedRightsId,
			params.sourceProvider,
			now
		)
		.run();

	await db
		.prepare(
			`UPDATE content_items
			 SET master_r2_key = ?,
			     master_sha256 = ?,
			     caption_sha256 = ?,
			     status = 'awaiting_founder_approval',
			     qa_state = 'passed',
			     approval_id = NULL,
			     updated_at_utc = ?
			 WHERE id = ?`
		)
		.bind(params.storageRef, params.sha256Digest, captionSha256, now, params.contentId)
		.run();

	const lastEvent = await db
		.prepare('SELECT event_digest FROM event_log ORDER BY rowid DESC LIMIT 1')
		.first<{ event_digest: string }>();
	const previousDigest = lastEvent?.event_digest || 'GENESIS_DIGEST_VELORYN_G1_ACCEPTED';
	const { statement: auditStmt } = await prepareAuditEventStatement(
		db,
		{
			eventType: 'media.g4.master_rendered',
			actorType: 'agent',
			actorId: 'AG-PROD-001',
			businessUnitId: params.businessUnitId,
			correlationId: `CORR-${params.contentId}`,
			payload: {
				assetId,
				contentId: params.contentId,
				storageBackend: params.storageBackend,
				storageRef: params.storageRef,
				sha256Digest: params.sha256Digest,
				costMyrSen: 0,
			},
			outcome: 'success',
		},
		previousDigest
	);
	await auditStmt.run();

	return {
		success: true,
		assetId,
		contentId: params.contentId,
		status: 'awaiting_founder_approval',
		qaState: 'passed',
		sha256Digest: params.sha256Digest,
		defects: [],
	};
}

export async function getMediaAssetsFromD1(db: D1Database): Promise<
	Array<{
		id: string;
		businessUnitId: string;
		contentId: string | null;
		assetType: string;
		storageBackend: string;
		storageRef: string;
		sha256Digest: string;
		mimeType: string;
		byteSize: number;
		durationMs: number;
		widthPx: number | null;
		heightPx: number | null;
		technicalMetadata: Record<string, unknown>;
		rightsManifestId: string;
		sourceProvider: string;
		costMyrSen: number;
		createdAtUtc: string;
	}>
> {
	const res = await db
		.prepare(
			`SELECT id, business_unit_id, content_id, asset_type, storage_backend, storage_ref,
			        sha256_digest, mime_type, byte_size, duration_ms, width_px, height_px,
			        technical_metadata_json, rights_manifest_id, source_provider, cost_myr_sen, created_at_utc
			 FROM media_assets ORDER BY created_at_utc DESC`
		)
		.all<{
			id: string;
			business_unit_id: string;
			content_id: string | null;
			asset_type: string;
			storage_backend: string;
			storage_ref: string;
			sha256_digest: string;
			mime_type: string;
			byte_size: number;
			duration_ms: number;
			width_px: number | null;
			height_px: number | null;
			technical_metadata_json: string;
			rights_manifest_id: string;
			source_provider: string;
			cost_myr_sen: number;
			created_at_utc: string;
		}>();

	return (res.results || []).map((r) => ({
		id: r.id,
		businessUnitId: r.business_unit_id,
		contentId: r.content_id,
		assetType: r.asset_type,
		storageBackend: r.storage_backend,
		storageRef: r.storage_ref,
		sha256Digest: r.sha256_digest,
		mimeType: r.mime_type,
		byteSize: r.byte_size,
		durationMs: r.duration_ms,
		widthPx: r.width_px,
		heightPx: r.height_px,
		technicalMetadata: JSON.parse(r.technical_metadata_json || '{}'),
		rightsManifestId: r.rights_manifest_id,
		sourceProvider: r.source_provider,
		costMyrSen: r.cost_myr_sen,
		createdAtUtc: r.created_at_utc,
	}));
}

/**
 * Computes the canonical immutable package digest bound by Founder release approval.
 */
export async function computeContentPackageDigest(params: {
	contentId: string;
	masterSha256: string;
	captionSha256: string;
	rightsManifestRef: string;
}): Promise<string> {
	return computeSha256(
		`${params.contentId}|${params.masterSha256}|${params.captionSha256}|${params.rightsManifestRef}`
	);
}

/**
 * Founder Hash-Bound Approval / Rejection for a staged G4 content_item.
 * - APPROVE: Binds (master_sha256 + caption_sha256 + rights_manifest_ref) into approvals,
 *   transitions content_item ONLY to `ready_to_publish` (never publishes externally).
 * - REJECT: Records rejection in approvals and routes content_item back to `in_review` (`qa_state = 'failed'`).
 */
export async function decideContentItemApprovalInD1(
	db: D1Database,
	params: {
		contentId: string;
		decision: 'approved' | 'rejected';
		actorId: string;
		visualQaConfirmed?: boolean;
		notes?: string;
	}
): Promise<{
	success: boolean;
	contentId: string;
	decision: 'approved' | 'rejected';
	status: string;
	approvalId?: string;
	packageDigest?: string;
	error?: string;
}> {
	const items = await getContentItemsFromD1(db);
	const item = items.find((c) => c.id === params.contentId);
	if (!item) {
		return {
			success: false,
			contentId: params.contentId,
			decision: params.decision,
			status: 'not_found',
			error: `CONTENT_ITEM_NOT_FOUND: ${params.contentId}`,
		};
	}

	const now = new Date().toISOString();
	const approvalId = `APP-G4-REL-${Date.now()}-${Math.random().toString(36).substring(2, 6).toUpperCase()}`;

	if (params.decision === 'rejected') {
		const scopeJson = JSON.stringify({
			contentId: item.id,
			masterSha256: item.masterSha256,
			captionSha256: item.captionSha256,
			rightsManifestRef: item.rightsManifestRef,
			notes: params.notes || 'Rejected by Founder during Media Studio review',
		});
		await db
			.prepare(
				`INSERT INTO approvals (
					id, kind, business_unit_id, subject_id, subject_digest, scope_json,
					status, founder_actor_id, decided_at_utc, created_at_utc
				) VALUES (?, 'g4_media_release_approval', ?, ?, ?, ?, 'rejected', ?, ?, ?)`
			)
			.bind(
				approvalId,
				item.businessUnitId,
				item.id,
				item.masterSha256 || `REJECT-${item.id}`,
				scopeJson,
				params.actorId,
				now,
				now
			)
			.run();

		await db
			.prepare(
				`UPDATE content_items
				 SET status = 'in_review', qa_state = 'failed', approval_id = ?, updated_at_utc = ?
				 WHERE id = ?`
			)
			.bind(approvalId, now, item.id)
			.run();

		const lastEvent = await db
			.prepare('SELECT event_digest FROM event_log ORDER BY rowid DESC LIMIT 1')
			.first<{ event_digest: string }>();
		const { statement: auditStmt } = await prepareAuditEventStatement(
			db,
			{
				eventType: 'media.g4.founder_rejected',
				actorType: 'founder',
				actorId: params.actorId,
				businessUnitId: item.businessUnitId,
				approvalId,
				correlationId: `CORR-${item.id}`,
				payload: { contentId: item.id, approvalId, notes: params.notes || null },
				outcome: 'blocked',
			},
			lastEvent?.event_digest || 'GENESIS_DIGEST_VELORYN_G1_ACCEPTED'
		);
		await auditStmt.run();

		return {
			success: true,
			contentId: item.id,
			decision: 'rejected',
			status: 'in_review',
			approvalId,
		};
	}

	// APPROVE path: require strict Founder visual QA confirmation, passed QA, valid master_sha256, and verified rights_manifest
	if (params.visualQaConfirmed !== true) {
		return {
			success: false,
			contentId: item.id,
			decision: 'approved',
			status: item.status,
			error: 'FOUNDER_VISUAL_QA_REQUIRED: Approval requires visualQaConfirmed === true.',
		};
	}

	if (item.qaState !== 'passed' || !item.masterSha256 || !/^[a-f0-9]{64}$/i.test(item.masterSha256)) {
		return {
			success: false,
			contentId: item.id,
			decision: 'approved',
			status: item.status,
			error: 'APPROVAL_PRECONDITION_FAILED: Content item must have passed technical QA and possess a valid 64-char master_sha256.',
		};
	}

	const manifests = await getRightsManifestsFromD1(db);
	const manifest = item.rightsManifestRef
		? manifests.find((m) => m.id === item.rightsManifestRef)
		: null;
	const rightsCheck = validateRightsAndProvenance(manifest, item.businessUnitId);
	if (!rightsCheck.passed || !item.rightsManifestRef) {
		return {
			success: false,
			contentId: item.id,
			decision: 'approved',
			status: item.status,
			error: `RIGHTS_PRECONDITION_FAILED: ${rightsCheck.defects.join('; ')}`,
		};
	}

	const packageDigest = await computeContentPackageDigest({
		contentId: item.id,
		masterSha256: item.masterSha256,
		captionSha256: item.captionSha256 || '',
		rightsManifestRef: item.rightsManifestRef,
	});

	const scopeJson = JSON.stringify({
		contentId: item.id,
		masterSha256: item.masterSha256,
		captionSha256: item.captionSha256 || '',
		rightsManifestRef: item.rightsManifestRef,
		visualQaConfirmed: Boolean(params.visualQaConfirmed),
		publishingEnabled: false,
		notes: params.notes || null,
	});

	await db
		.prepare(
			`INSERT INTO approvals (
				id, kind, business_unit_id, subject_id, subject_digest, scope_json,
				status, founder_actor_id, decided_at_utc, created_at_utc
			) VALUES (?, 'g4_media_release_approval', ?, ?, ?, ?, 'approved', ?, ?, ?)`
		)
		.bind(
			approvalId,
			item.businessUnitId,
			item.id,
			packageDigest,
			scopeJson,
			params.actorId,
			now,
			now
		)
		.run();

	// Transition strictly to ready_to_publish (NEVER publish externally)
	await db
		.prepare(
			`UPDATE content_items
			 SET status = 'ready_to_publish', approval_id = ?, updated_at_utc = ?
			 WHERE id = ?`
		)
		.bind(approvalId, now, item.id)
		.run();

	const lastEvent = await db
		.prepare('SELECT event_digest FROM event_log ORDER BY rowid DESC LIMIT 1')
		.first<{ event_digest: string }>();
	const { statement: auditStmt } = await prepareAuditEventStatement(
		db,
		{
			eventType: 'media.g4.founder_approved_ready_to_publish',
			actorType: 'founder',
			actorId: params.actorId,
			businessUnitId: item.businessUnitId,
			approvalId,
			correlationId: `CORR-${item.id}`,
			payload: {
				contentId: item.id,
				approvalId,
				packageDigest,
				masterSha256: item.masterSha256,
				visualQaConfirmed: Boolean(params.visualQaConfirmed),
			},
			outcome: 'success',
		},
		lastEvent?.event_digest || 'GENESIS_DIGEST_VELORYN_G1_ACCEPTED'
	);
	await auditStmt.run();

	return {
		success: true,
		contentId: item.id,
		decision: 'approved',
		status: 'ready_to_publish',
		approvalId,
		packageDigest,
	};
}

/**
 * Verifies that an approved content_item has not been modified since Founder approval.
 * If master_sha256, caption_sha256, or rights_manifest_ref changed, revokes the approval
 * and transitions content_item back to `in_review`.
 */
export async function verifyContentApprovalIntegrityInD1(
	db: D1Database,
	contentId: string
): Promise<{
	valid: boolean;
	contentId: string;
	status: string;
	approvalId?: string;
	packageDigest?: string;
	reason?: string;
}> {
	const items = await getContentItemsFromD1(db);
	const item = items.find((c) => c.id === contentId);
	if (!item) {
		return { valid: false, contentId, status: 'not_found', reason: 'CONTENT_ITEM_NOT_FOUND' };
	}
	if (!item.approvalId) {
		return { valid: false, contentId, status: item.status, reason: 'NO_ACTIVE_APPROVAL' };
	}

	const approval = await db
		.prepare('SELECT id, status, subject_digest FROM approvals WHERE id = ?')
		.bind(item.approvalId)
		.first<{ id: string; status: string; subject_digest: string }>();

	if (!approval || approval.status !== 'approved') {
		return {
			valid: false,
			contentId,
			status: item.status,
			reason: `APPROVAL_NOT_APPROVED: status=${approval?.status || 'missing'}`,
		};
	}

	const expectedDigest = await computeContentPackageDigest({
		contentId: item.id,
		masterSha256: item.masterSha256 || '',
		captionSha256: item.captionSha256 || '',
		rightsManifestRef: item.rightsManifestRef || '',
	});

	if (approval.subject_digest !== expectedDigest) {
		const now = new Date().toISOString();
		await db
			.prepare("UPDATE approvals SET status = 'revoked', decided_at_utc = ? WHERE id = ?")
			.bind(now, approval.id)
			.run();
		await db
			.prepare(
				"UPDATE content_items SET status = 'in_review', qa_state = 'failed', approval_id = NULL, updated_at_utc = ? WHERE id = ?"
			)
			.bind(now, item.id)
			.run();

		const lastEvent = await db
			.prepare('SELECT event_digest FROM event_log ORDER BY rowid DESC LIMIT 1')
			.first<{ event_digest: string }>();
		const { statement: auditStmt } = await prepareAuditEventStatement(
			db,
			{
				eventType: 'media.g4.approval_invalidated_by_mutation',
				actorType: 'system',
				actorId: 'AG-AUD-001',
				businessUnitId: item.businessUnitId,
				approvalId: approval.id,
				correlationId: `CORR-${item.id}`,
				payload: {
					contentId: item.id,
					revokedApprovalId: approval.id,
					storedDigest: approval.subject_digest,
					computedDigest: expectedDigest,
				},
				outcome: 'blocked',
			},
			lastEvent?.event_digest || 'GENESIS_DIGEST_VELORYN_G1_ACCEPTED'
		);
		await auditStmt.run();

		return {
			valid: false,
			contentId,
			status: 'in_review',
			reason: 'APPROVAL_HASH_MISMATCH_INVALIDATED',
		};
	}

	return {
		valid: true,
		contentId,
		status: item.status,
		approvalId: approval.id,
		packageDigest: expectedDigest,
	};
}
