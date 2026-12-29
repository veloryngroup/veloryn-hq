/**
 * Veloryn Group — MVP-2C Off-Laptop Production Runtime
 *
 * - Canonical Cloud Production Job State Machine + Atomic D1 Claiming
 * - Asynchronous Cloudflare Queue submission + idempotent consumer
 * - Bounded TRANSIENT vs PERMANENT retry policy + DEAD_LETTER handling
 * - Resumable stage checkpoints (never restarts from zero on failure)
 * - Provider-neutral MediaAssetStore abstraction (RM0 D1 metadata staging; R2 future adapter)
 * - GitHub Actions Media Runner dispatch + HMAC-SHA256 machine-to-machine callback
 * - Zero local filesystem / Windows path assumptions
 */

import { type D1Database, type D1PreparedStatement, prepareAuditEventStatement } from './db.js';
import { verifyRenderHmacRequest } from './render_jobs.js';

export type CloudJobStatus =
	| 'CREATED'
	| 'QUEUED'
	| 'CLAIMED'
	| 'RUNNING'
	| 'WAITING_PROVIDER'
	| 'PROCESSING_OUTPUT'
	| 'QA_PENDING'
	| 'QA_RUNNING'
	| 'READY_FOR_REVIEW'
	| 'COMPLETED'
	| 'RETRY_PENDING'
	| 'FAILED'
	| 'DEAD_LETTER'
	| 'CANCELLED';

export const CANONICAL_CHECKPOINT_ORDER = [
	'story_generated',
	'script_approved',
	'storyboard_generated',
	'references_generated',
	'keyframe_generated',
	'motion_spec_ready',
	'video_generation_pending',
	'voice_ready',
	'audio_ready',
	'edit_ready',
	'qa_ready',
	'founder_review_ready',
] as const;

export type CheckpointStage = (typeof CANONICAL_CHECKPOINT_ORDER)[number];

export const CLOUD_JOB_TRANSITIONS: Record<CloudJobStatus, CloudJobStatus[]> = {
	CREATED: ['QUEUED', 'CANCELLED'],
	QUEUED: ['CLAIMED', 'CANCELLED'],
	CLAIMED: ['RUNNING', 'RETRY_PENDING', 'FAILED', 'CANCELLED'],
	RUNNING: ['WAITING_PROVIDER', 'PROCESSING_OUTPUT', 'QA_PENDING', 'RETRY_PENDING', 'FAILED', 'DEAD_LETTER', 'CANCELLED'],
	WAITING_PROVIDER: ['PROCESSING_OUTPUT', 'RETRY_PENDING', 'FAILED', 'DEAD_LETTER', 'CANCELLED'],
	PROCESSING_OUTPUT: ['QA_PENDING', 'RETRY_PENDING', 'FAILED', 'DEAD_LETTER', 'CANCELLED'],
	QA_PENDING: ['QA_RUNNING', 'RETRY_PENDING', 'FAILED'],
	QA_RUNNING: ['READY_FOR_REVIEW', 'RETRY_PENDING', 'FAILED'],
	READY_FOR_REVIEW: ['COMPLETED', 'RUNNING', 'CANCELLED'],
	COMPLETED: [],
	RETRY_PENDING: ['CLAIMED', 'QUEUED', 'DEAD_LETTER', 'CANCELLED'],
	FAILED: ['RETRY_PENDING', 'DEAD_LETTER'],
	DEAD_LETTER: [],
	CANCELLED: [],
};

export function validateCloudJobTransition(from: CloudJobStatus, to: CloudJobStatus): boolean {
	return CLOUD_JOB_TRANSITIONS[from]?.includes(to) ?? false;
}

export interface QueueProducerBinding {
	send(message: unknown): Promise<void>;
}

export interface CloudProductionJobRecord {
	jobId: string;
	businessUnitId: 'MAYURIX' | 'SKANDORA';
	projectId: string;
	episodeId: string;
	jobType: string;
	requestedByActorId: string;
	requestedByAgentId?: string;
	priority: number;
	status: CloudJobStatus;
	currentStage: string;
	checkpoints: Record<string, { completedAtUtc: string; outputRef?: string }>;
	idempotencyKey: string;
	createdAt: string;
	queuedAt?: string;
	startedAt?: string;
	completedAt?: string;
	failedAt?: string;
	retryCount: number;
	maxRetries: number;
	inputReference?: string;
	outputReference?: string;
	provider?: string;
	model?: string;
	quotaUsed: number;
	estimatedCost: number;
	actualCost: number;
	approvalState: string;
	errorClass?: 'TRANSIENT' | 'PERMANENT';
	errorCode?: string;
	errorSummary?: string;
	correlationId: string;
	progressPct: number;
	nextAction: string;
	founderAttentionRequired: boolean;
}

async function buildCloudAuditStmt(
	db: D1Database,
	eventType: string,
	actorId: string,
	businessUnitId: 'MAYURIX' | 'SKANDORA',
	correlationId: string,
	payload: Record<string, unknown>
): Promise<D1PreparedStatement> {
	const prev = await db.prepare('SELECT event_digest FROM event_log ORDER BY rowid DESC LIMIT 1').first<{ event_digest: string }>();
	const res = await prepareAuditEventStatement(
		db,
		{
			eventType,
			actorType: actorId === 'founder' || actorId.includes('@') ? 'founder' : 'system',
			actorId,
			businessUnitId,
			correlationId,
			payload,
			outcome: 'success',
		},
		prev?.event_digest || '0'.repeat(64)
	);
	return res.statement;
}

function mapJobRow(row: Record<string, unknown>): CloudProductionJobRecord {
	const checkpoints = JSON.parse(String(row.checkpoints_json || '{}')) as Record<string, { completedAtUtc: string; outputRef?: string }>;
	const completedCount = CANONICAL_CHECKPOINT_ORDER.filter((s) => Boolean(checkpoints[s])).length;
	const status = row.status as CloudJobStatus;
	const progressPct =
		status === 'COMPLETED' ? 100 : Math.round((completedCount / CANONICAL_CHECKPOINT_ORDER.length) * 100);
	const founderAttentionRequired =
		status === 'READY_FOR_REVIEW' || status === 'DEAD_LETTER' || status === 'FAILED';
	const nextAction =
		status === 'DEAD_LETTER'
			? 'Founder review required: inspect dead-letter error and retry or cancel.'
			: status === 'READY_FOR_REVIEW'
				? 'Founder review required: approve or request revision.'
				: status === 'COMPLETED'
					? 'Completed.'
					: `Processing stage: ${String(row.current_stage)}`;

	return {
		jobId: String(row.job_id),
		businessUnitId: row.business_unit_id as 'MAYURIX' | 'SKANDORA',
		projectId: String(row.project_id),
		episodeId: String(row.episode_id),
		jobType: String(row.job_type),
		requestedByActorId: String(row.requested_by_actor_id),
		requestedByAgentId: row.requested_by_agent_id ? String(row.requested_by_agent_id) : undefined,
		priority: Number(row.priority || 5),
		status,
		currentStage: String(row.current_stage),
		checkpoints,
		idempotencyKey: String(row.idempotency_key),
		createdAt: String(row.created_at),
		queuedAt: row.queued_at ? String(row.queued_at) : undefined,
		startedAt: row.started_at ? String(row.started_at) : undefined,
		completedAt: row.completed_at ? String(row.completed_at) : undefined,
		failedAt: row.failed_at ? String(row.failed_at) : undefined,
		retryCount: Number(row.retry_count || 0),
		maxRetries: Number(row.max_retries || 3),
		inputReference: row.input_reference ? String(row.input_reference) : undefined,
		outputReference: row.output_reference ? String(row.output_reference) : undefined,
		provider: row.provider ? String(row.provider) : undefined,
		model: row.model ? String(row.model) : undefined,
		quotaUsed: Number(row.quota_used || 0),
		estimatedCost: Number(row.estimated_cost || 0),
		actualCost: Number(row.actual_cost || 0),
		approvalState: String(row.approval_state || 'pending'),
		errorClass: row.error_class ? (String(row.error_class) as 'TRANSIENT' | 'PERMANENT') : undefined,
		errorCode: row.error_code ? String(row.error_code) : undefined,
		errorSummary: row.error_summary ? String(row.error_summary) : undefined,
		correlationId: String(row.correlation_id),
		progressPct,
		nextAction,
		founderAttentionRequired,
	};
}

/**
 * Agent-ready & Founder-callable asynchronous production job creation.
 */
export async function createProductionJob(
	db: D1Database,
	queue: QueueProducerBinding | undefined,
	params: {
		businessUnitId: 'MAYURIX' | 'SKANDORA';
		projectId: string;
		episodeId: string;
		jobType: string;
		requestedByActorId: string;
		requestedByAgentId?: string;
		priority?: number;
		maxRetries?: number;
		inputReference?: string;
		provider?: string;
		model?: string;
		estimatedCost?: number;
		killSwitchActive?: boolean;
	}
): Promise<{ success: boolean; httpStatus: number; deduplicated?: boolean; job?: CloudProductionJobRecord; error?: string }> {
	if (params.killSwitchActive) {
		return { success: false, httpStatus: 503, error: 'EMERGENCY_KILL_SWITCH_ACTIVE' };
	}
	if (params.businessUnitId !== 'MAYURIX' && params.businessUnitId !== 'SKANDORA') {
		return { success: false, httpStatus: 400, error: 'INVALID_BUSINESS_UNIT' };
	}
	const idempotencyKey = `${params.businessUnitId}:${params.episodeId}:${params.jobType}`;
	const existing = await db
		.prepare('SELECT * FROM cloud_production_jobs WHERE idempotency_key = ?')
		.bind(idempotencyKey)
		.first<Record<string, unknown>>();
	if (existing) {
		return { success: true, httpStatus: 200, deduplicated: true, job: mapJobRow(existing) };
	}

	const jobId = `CPJ-${params.businessUnitId}-${Date.now()}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`;
	const correlationId = `CORR-${jobId}`;
	const now = new Date().toISOString();
	const initialStatus: CloudJobStatus = queue ? 'QUEUED' : 'CREATED';

	await db.batch([
		db
			.prepare(
				`INSERT INTO cloud_production_jobs (
					job_id, business_unit_id, project_id, episode_id, job_type, requested_by_actor_id, requested_by_agent_id,
					priority, status, current_stage, checkpoints_json, idempotency_key, created_at, queued_at, retry_count, max_retries,
					input_reference, provider, model, estimated_cost, correlation_id, updated_at
				) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'story_generated', '{}', ?, ?, ?, 0, ?, ?, ?, ?, ?, ?, ?)`
			)
			.bind(
				jobId,
				params.businessUnitId,
				params.projectId,
				params.episodeId,
				params.jobType,
				params.requestedByActorId,
				params.requestedByAgentId || null,
				params.priority ?? 5,
				initialStatus,
				idempotencyKey,
				now,
				queue ? now : null,
				params.maxRetries ?? 3,
				params.inputReference || null,
				params.provider || 'cloudflare_workers_ai',
				params.model || '@cf/black-forest-labs/flux-2-klein-4b',
				params.estimatedCost || 0,
				correlationId,
				now
			),
		await buildCloudAuditStmt(db, 'JOB_CREATED', params.requestedByActorId, params.businessUnitId, correlationId, {
			jobId,
			episodeId: params.episodeId,
			jobType: params.jobType,
			requestedByAgentId: params.requestedByAgentId || null,
		}),
	]);

	if (queue) {
		await queue.send({
			kind: 'cloud_production_job',
			jobId,
			businessUnitId: params.businessUnitId,
			episodeId: params.episodeId,
			correlationId,
		});
		await db.batch([
			await buildCloudAuditStmt(db, 'JOB_QUEUED', params.requestedByActorId, params.businessUnitId, correlationId, {
				jobId,
			}),
		]);
	}

	const created = await db.prepare('SELECT * FROM cloud_production_jobs WHERE job_id = ?').bind(jobId).first<Record<string, unknown>>();
	return { success: true, httpStatus: 202, deduplicated: false, job: mapJobRow(created as Record<string, unknown>) };
}

export async function getProductionJob(
	db: D1Database,
	jobId: string,
	businessUnitId?: 'MAYURIX' | 'SKANDORA'
): Promise<{ success: boolean; httpStatus: number; job?: CloudProductionJobRecord; error?: string }> {
	const row = await db.prepare('SELECT * FROM cloud_production_jobs WHERE job_id = ?').bind(jobId).first<Record<string, unknown>>();
	if (!row) return { success: false, httpStatus: 404, error: `CLOUD_JOB_NOT_FOUND: ${jobId}` };
	if (businessUnitId && row.business_unit_id !== businessUnitId) {
		return { success: false, httpStatus: 403, error: 'BUSINESS_UNIT_ISOLATION_VIOLATION' };
	}
	return { success: true, httpStatus: 200, job: mapJobRow(row) };
}

/**
 * Atomic compare-and-set worker claim (one worker wins, concurrent workers receive 409 conflict).
 */
export async function claimProductionJobAtomically(
	db: D1Database,
	jobId: string,
	workerId: string
): Promise<{ claimed: boolean; httpStatus: number; claimToken?: string; job?: CloudProductionJobRecord; error?: string }> {
	const now = new Date().toISOString();
	const claimToken = `CLM-${workerId}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
	const upd = await db
		.prepare(
			`UPDATE cloud_production_jobs
			 SET status = 'CLAIMED', worker_claim_token = ?, started_at = ?, updated_at = ?
			 WHERE job_id = ? AND status IN ('QUEUED', 'RETRY_PENDING')`
		)
		.bind(claimToken, now, now, jobId)
		.run();

	const changes = Number((upd.meta as { changes?: number } | undefined)?.changes || 0);
	if (changes !== 1) {
		return { claimed: false, httpStatus: 409, error: `JOB_ALREADY_CLAIMED_OR_NOT_CLAIMABLE: ${jobId}` };
	}

	const row = await db.prepare('SELECT * FROM cloud_production_jobs WHERE job_id = ?').bind(jobId).first<Record<string, unknown>>();
	const job = mapJobRow(row as Record<string, unknown>);
	await db.batch([
		await buildCloudAuditStmt(db, 'JOB_CLAIMED', workerId, job.businessUnitId, job.correlationId, {
			jobId,
			claimToken,
		}),
	]);
	return { claimed: true, httpStatus: 200, claimToken, job };
}

/**
 * Advance job state + persist stage checkpoint for resumability.
 */
export async function advanceProductionJob(
	db: D1Database,
	params: {
		jobId: string;
		toStatus: CloudJobStatus;
		completedCheckpoint?: CheckpointStage;
		checkpointOutputRef?: string;
		nextStage?: string;
		outputReference?: string;
		quotaUsedDelta?: number;
		actualCostDelta?: number;
		actorId: string;
	}
): Promise<{ success: boolean; httpStatus: number; job?: CloudProductionJobRecord; error?: string }> {
	const row = await db.prepare('SELECT * FROM cloud_production_jobs WHERE job_id = ?').bind(params.jobId).first<Record<string, unknown>>();
	if (!row) return { success: false, httpStatus: 404, error: `CLOUD_JOB_NOT_FOUND: ${params.jobId}` };

	const fromStatus = row.status as CloudJobStatus;
	if (fromStatus !== params.toStatus && !validateCloudJobTransition(fromStatus, params.toStatus)) {
		return { success: false, httpStatus: 422, error: `INVALID_CLOUD_JOB_TRANSITION: ${fromStatus} -> ${params.toStatus}` };
	}

	const now = new Date().toISOString();
	const checkpoints = JSON.parse(String(row.checkpoints_json || '{}')) as Record<string, { completedAtUtc: string; outputRef?: string }>;
	if (params.completedCheckpoint) {
		checkpoints[params.completedCheckpoint] = { completedAtUtc: now, outputRef: params.checkpointOutputRef };
	}

	const nextQuota = Number(row.quota_used || 0) + (params.quotaUsedDelta || 0);
	const nextCost = Number(row.actual_cost || 0) + (params.actualCostDelta || 0);
	const completedAt = params.toStatus === 'COMPLETED' ? now : row.completed_at;

	await db.batch([
		db
			.prepare(
				`UPDATE cloud_production_jobs
				 SET status = ?, current_stage = COALESCE(?, current_stage), checkpoints_json = ?,
				     output_reference = COALESCE(?, output_reference), quota_used = ?, actual_cost = ?,
				     completed_at = ?, updated_at = ?
				 WHERE job_id = ?`
			)
			.bind(
				params.toStatus,
				params.nextStage || null,
				JSON.stringify(checkpoints),
				params.outputReference || null,
				nextQuota,
				nextCost,
				completedAt || null,
				now,
				params.jobId
			),
		await buildCloudAuditStmt(
			db,
			params.completedCheckpoint ? 'STAGE_COMPLETED' : params.toStatus === 'READY_FOR_REVIEW' ? 'READY_FOR_REVIEW' : 'JOB_ADVANCED',
			params.actorId,
			row.business_unit_id as 'MAYURIX' | 'SKANDORA',
			String(row.correlation_id),
			{
				jobId: params.jobId,
				fromStatus,
				toStatus: params.toStatus,
				completedCheckpoint: params.completedCheckpoint || null,
			}
		),
	]);

	const updated = await db.prepare('SELECT * FROM cloud_production_jobs WHERE job_id = ?').bind(params.jobId).first<Record<string, unknown>>();
	return { success: true, httpStatus: 200, job: mapJobRow(updated as Record<string, unknown>) };
}

/**
 * Bounded Retry & Dead-Letter Handling (distinguishes TRANSIENT vs PERMANENT failures).
 */
export async function handleProductionJobFailure(
	db: D1Database,
	params: {
		jobId: string;
		errorClass: 'TRANSIENT' | 'PERMANENT';
		errorCode: string;
		errorSummary: string;
		actorId: string;
	}
): Promise<{ success: boolean; httpStatus: number; job?: CloudProductionJobRecord; error?: string }> {
	const row = await db.prepare('SELECT * FROM cloud_production_jobs WHERE job_id = ?').bind(params.jobId).first<Record<string, unknown>>();
	if (!row) return { success: false, httpStatus: 404, error: `CLOUD_JOB_NOT_FOUND: ${params.jobId}` };

	const now = new Date().toISOString();
	const retryCount = Number(row.retry_count || 0);
	const maxRetries = Number(row.max_retries || 3);

	let nextStatus: CloudJobStatus;
	let nextRetryAt: string | null = null;
	let nextRetryCount = retryCount;
	let auditType = 'JOB_FAILED';

	if (params.errorClass === 'PERMANENT') {
		nextStatus = 'FAILED';
	} else if (retryCount < maxRetries) {
		nextStatus = 'RETRY_PENDING';
		nextRetryCount = retryCount + 1;
		const backoffMs = Math.min(300_000, 5_000 * 2 ** (nextRetryCount - 1));
		nextRetryAt = new Date(Date.now() + backoffMs).toISOString();
		auditType = 'RETRY_SCHEDULED';
	} else {
		nextStatus = 'DEAD_LETTER';
		auditType = 'DEAD_LETTERED';
	}

	await db.batch([
		db
			.prepare(
				`UPDATE cloud_production_jobs
				 SET status = ?, retry_count = ?, failed_at = ?, next_retry_at = ?, error_class = ?, error_code = ?, error_summary = ?, updated_at = ?
				 WHERE job_id = ?`
			)
			.bind(nextStatus, nextRetryCount, now, nextRetryAt, params.errorClass, params.errorCode, params.errorSummary, now, params.jobId),
		await buildCloudAuditStmt(db, auditType, params.actorId, row.business_unit_id as 'MAYURIX' | 'SKANDORA', String(row.correlation_id), {
			jobId: params.jobId,
			errorClass: params.errorClass,
			errorCode: params.errorCode,
			retryCount: nextRetryCount,
			maxRetries,
			nextStatus,
		}),
	]);

	const updated = await db.prepare('SELECT * FROM cloud_production_jobs WHERE job_id = ?').bind(params.jobId).first<Record<string, unknown>>();
	return { success: true, httpStatus: 200, job: mapJobRow(updated as Record<string, unknown>) };
}

/**
 * Resumes from the first incomplete checkpoint without regenerating already-completed upstream assets.
 */
export async function retryProductionStage(
	db: D1Database,
	queue: QueueProducerBinding | undefined,
	params: { jobId: string; actorId: string; killSwitchActive?: boolean }
): Promise<{ success: boolean; httpStatus: number; resumeFromStage?: string; job?: CloudProductionJobRecord; error?: string }> {
	if (params.killSwitchActive) {
		return { success: false, httpStatus: 503, error: 'EMERGENCY_KILL_SWITCH_ACTIVE' };
	}
	const row = await db.prepare('SELECT * FROM cloud_production_jobs WHERE job_id = ?').bind(params.jobId).first<Record<string, unknown>>();
	if (!row) return { success: false, httpStatus: 404, error: `CLOUD_JOB_NOT_FOUND: ${params.jobId}` };

	const status = row.status as CloudJobStatus;
	if (status === 'CANCELLED' || status === 'COMPLETED') {
		return { success: false, httpStatus: 422, error: `JOB_NOT_RESUMABLE_FROM_${status}` };
	}

	const checkpoints = JSON.parse(String(row.checkpoints_json || '{}')) as Record<string, unknown>;
	const resumeStage = CANONICAL_CHECKPOINT_ORDER.find((s) => !checkpoints[s]) || 'founder_review_ready';
	const now = new Date().toISOString();

	await db.batch([
		db
			.prepare("UPDATE cloud_production_jobs SET status = 'QUEUED', current_stage = ?, error_code = NULL, error_summary = NULL, updated_at = ? WHERE job_id = ?")
			.bind(resumeStage, now, params.jobId),
		await buildCloudAuditStmt(db, 'RETRY_SCHEDULED', params.actorId, row.business_unit_id as 'MAYURIX' | 'SKANDORA', String(row.correlation_id), {
			jobId: params.jobId,
			resumeFromStage: resumeStage,
		}),
	]);

	if (queue) {
		await queue.send({
			kind: 'cloud_production_job',
			jobId: params.jobId,
			businessUnitId: row.business_unit_id,
			episodeId: row.episode_id,
			resumeFromStage: resumeStage,
			correlationId: row.correlation_id,
		});
	}

	const updated = await db.prepare('SELECT * FROM cloud_production_jobs WHERE job_id = ?').bind(params.jobId).first<Record<string, unknown>>();
	return { success: true, httpStatus: 200, resumeFromStage: resumeStage, job: mapJobRow(updated as Record<string, unknown>) };
}

export async function cancelProductionJob(
	db: D1Database,
	params: { jobId: string; reason: string; actorId: string }
): Promise<{ success: boolean; httpStatus: number; job?: CloudProductionJobRecord; error?: string }> {
	const row = await db.prepare('SELECT * FROM cloud_production_jobs WHERE job_id = ?').bind(params.jobId).first<Record<string, unknown>>();
	if (!row) return { success: false, httpStatus: 404, error: `CLOUD_JOB_NOT_FOUND: ${params.jobId}` };
	const status = row.status as CloudJobStatus;
	if (!validateCloudJobTransition(status, 'CANCELLED')) {
		return { success: false, httpStatus: 422, error: `CANNOT_CANCEL_FROM_${status}` };
	}
	const now = new Date().toISOString();
	await db.batch([
		db.prepare("UPDATE cloud_production_jobs SET status = 'CANCELLED', error_summary = ?, updated_at = ? WHERE job_id = ?").bind(params.reason, now, params.jobId),
		await buildCloudAuditStmt(db, 'FOUNDER_DECISION', params.actorId, row.business_unit_id as 'MAYURIX' | 'SKANDORA', String(row.correlation_id), {
			jobId: params.jobId,
			decision: 'CANCELLED',
			reason: params.reason,
		}),
	]);
	const updated = await db.prepare('SELECT * FROM cloud_production_jobs WHERE job_id = ?').bind(params.jobId).first<Record<string, unknown>>();
	return { success: true, httpStatus: 200, job: mapJobRow(updated as Record<string, unknown>) };
}

/**
 * Provider-neutral MediaAssetStore abstraction + RM0 D1 metadata staging adapter.
 */
export interface MediaAssetRecord {
	assetId: string;
	businessUnitId: 'MAYURIX' | 'SKANDORA';
	jobId: string;
	episodeId: string;
	assetKind: 'reference' | 'keyframe' | 'video_shot' | 'voice' | 'music' | 'ambience' | 'sfx' | 'caption' | 'final_episode';
	storageBackend: 'd1_metadata_staging' | 'github_artifact_staging' | 'r2_object_store' | 'external_approved_store';
	storageUri: string;
	sha256Digest: string;
	byteSize: number;
	mimeType: string;
	provenance: Record<string, unknown>;
	isEphemeral?: boolean;
	expiresAtUtc?: string;
}

export interface MediaAssetStore {
	put(asset: MediaAssetRecord): Promise<{ stored: boolean; assetId: string; storageUri: string }>;
	get(assetId: string, businessUnitId: 'MAYURIX' | 'SKANDORA'): Promise<MediaAssetRecord | null>;
	exists(assetId: string): Promise<boolean>;
	delete(assetId: string, businessUnitId: 'MAYURIX' | 'SKANDORA'): Promise<boolean>;
	getMetadata(assetId: string): Promise<MediaAssetRecord | null>;
	getSignedAccess(assetId: string): Promise<{ accessMode: 'metadata_only_staging' | 'signed_url'; uri: string } | null>;
}

export class D1MetadataStagingAssetStore implements MediaAssetStore {
	constructor(private readonly db: D1Database) {}

	async put(asset: MediaAssetRecord): Promise<{ stored: boolean; assetId: string; storageUri: string }> {
		const now = new Date().toISOString();
		await this.db
			.prepare(
				`INSERT INTO cloud_media_assets (
					asset_id, business_unit_id, job_id, episode_id, asset_kind, storage_backend, storage_uri,
					sha256_digest, byte_size, mime_type, provenance_json, is_ephemeral, expires_at_utc, created_at_utc
				) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
				ON CONFLICT(asset_id) DO UPDATE SET storage_uri=excluded.storage_uri, sha256_digest=excluded.sha256_digest`
			)
			.bind(
				asset.assetId,
				asset.businessUnitId,
				asset.jobId,
				asset.episodeId,
				asset.assetKind,
				asset.storageBackend,
				asset.storageUri,
				asset.sha256Digest,
				asset.byteSize,
				asset.mimeType,
				JSON.stringify(asset.provenance),
				asset.isEphemeral ? 1 : 0,
				asset.expiresAtUtc || null,
				now
			)
			.run();
		return { stored: true, assetId: asset.assetId, storageUri: asset.storageUri };
	}

	async get(assetId: string, businessUnitId: 'MAYURIX' | 'SKANDORA'): Promise<MediaAssetRecord | null> {
		const row = await this.db
			.prepare('SELECT * FROM cloud_media_assets WHERE asset_id = ? AND business_unit_id = ?')
			.bind(assetId, businessUnitId)
			.first<Record<string, unknown>>();
		return row ? this.mapAsset(row) : null;
	}

	async exists(assetId: string): Promise<boolean> {
		const row = await this.db.prepare('SELECT asset_id FROM cloud_media_assets WHERE asset_id = ?').bind(assetId).first();
		return Boolean(row);
	}

	async delete(assetId: string, businessUnitId: 'MAYURIX' | 'SKANDORA'): Promise<boolean> {
		const res = await this.db
			.prepare('DELETE FROM cloud_media_assets WHERE asset_id = ? AND business_unit_id = ?')
			.bind(assetId, businessUnitId)
			.run();
		return Number((res.meta as { changes?: number } | undefined)?.changes || 0) > 0;
	}

	async getMetadata(assetId: string): Promise<MediaAssetRecord | null> {
		const row = await this.db.prepare('SELECT * FROM cloud_media_assets WHERE asset_id = ?').bind(assetId).first<Record<string, unknown>>();
		return row ? this.mapAsset(row) : null;
	}

	async getSignedAccess(assetId: string): Promise<{ accessMode: 'metadata_only_staging' | 'signed_url'; uri: string } | null> {
		const meta = await this.getMetadata(assetId);
		if (!meta) return null;
		return { accessMode: 'metadata_only_staging', uri: meta.storageUri };
	}

	private mapAsset(row: Record<string, unknown>): MediaAssetRecord {
		return {
			assetId: String(row.asset_id),
			businessUnitId: row.business_unit_id as 'MAYURIX' | 'SKANDORA',
			jobId: String(row.job_id),
			episodeId: String(row.episode_id),
			assetKind: row.asset_kind as MediaAssetRecord['assetKind'],
			storageBackend: row.storage_backend as MediaAssetRecord['storageBackend'],
			storageUri: String(row.storage_uri),
			sha256Digest: String(row.sha256_digest),
			byteSize: Number(row.byte_size),
			mimeType: String(row.mime_type),
			provenance: JSON.parse(String(row.provenance_json || '{}')) as Record<string, unknown>,
			isEphemeral: Boolean(row.is_ephemeral),
			expiresAtUtc: row.expires_at_utc ? String(row.expires_at_utc) : undefined,
		};
	}
}

/**
 * HMAC-authenticated machine-to-machine callback from off-laptop GitHub Actions Media Runner.
 */
export async function processMediaRunnerCallback(
	db: D1Database,
	secret: string | undefined,
	headers: Headers,
	rawBody: string
): Promise<{ success: boolean; httpStatus: number; deduplicated?: boolean; job?: CloudProductionJobRecord; error?: string }> {
	let parsed: {
		jobId?: string;
		businessUnitId?: 'MAYURIX' | 'SKANDORA';
		correlationId?: string;
		status?: 'succeeded' | 'failed';
		outputUri?: string;
		outputSha256?: string;
		byteSize?: number;
		errorCode?: string;
		errorSummary?: string;
	} | null = null;
	try {
		parsed = JSON.parse(rawBody);
	} catch {
		return { success: false, httpStatus: 400, error: 'INVALID_JSON' };
	}
	if (!parsed?.jobId || !parsed?.businessUnitId || !parsed?.correlationId) {
		return { success: false, httpStatus: 400, error: 'MISSING_CALLBACK_FIELDS' };
	}

	const authCheck = await verifyRenderHmacRequest(db, {
		secret,
		method: 'POST',
		path: '/api/v1/cloud/runner/callback',
		jobId: parsed.jobId,
		timestampHeader: headers.get('X-Render-Timestamp') || headers.get('X-Veloryn-Timestamp'),
		nonceHeader: headers.get('X-Render-Nonce') || headers.get('X-Veloryn-Nonce'),
		signatureHeader: headers.get('X-Render-Signature') || headers.get('X-Veloryn-Signature'),
		bodyText: rawBody,
	});
	if (!authCheck.valid) {
		return { success: false, httpStatus: authCheck.httpStatus, error: authCheck.errorCode };
	}

	const existingJob = await db.prepare('SELECT * FROM cloud_production_jobs WHERE job_id = ?').bind(parsed.jobId).first<Record<string, unknown>>();
	if (!existingJob) return { success: false, httpStatus: 404, error: 'CLOUD_JOB_NOT_FOUND' };
	if (existingJob.business_unit_id !== parsed.businessUnitId) {
		return { success: false, httpStatus: 403, error: 'BUSINESS_UNIT_ISOLATION_VIOLATION' };
	}
	if (existingJob.correlation_id !== parsed.correlationId) {
		return { success: false, httpStatus: 409, error: 'CORRELATION_ID_MISMATCH' };
	}

	// Duplicate callback idempotency: if already READY_FOR_REVIEW or COMPLETED with same output, return 200 without duplicating assets
	if (existingJob.status === 'READY_FOR_REVIEW' || existingJob.status === 'COMPLETED') {
		return { success: true, httpStatus: 200, deduplicated: true, job: mapJobRow(existingJob) };
	}
	// Stale callback rejection: only active waiting/processing/QA states may receive runner callbacks
	const allowedCallbackStates: CloudJobStatus[] = ['WAITING_PROVIDER', 'PROCESSING_OUTPUT', 'QA_PENDING', 'QA_RUNNING'];
	if (!allowedCallbackStates.includes(existingJob.status as CloudJobStatus)) {
		return { success: false, httpStatus: 409, error: `STALE_CALLBACK_JOB_${String(existingJob.status)}` };
	}

	const now = new Date().toISOString();
	if (parsed.status === 'succeeded' && parsed.outputUri && parsed.outputSha256) {
		const store = new D1MetadataStagingAssetStore(db);
		await store.put({
			assetId: `AST-${parsed.jobId}-MASTER`,
			businessUnitId: parsed.businessUnitId,
			jobId: parsed.jobId,
			episodeId: String(existingJob.episode_id),
			assetKind: 'final_episode',
			storageBackend: 'github_artifact_staging',
			storageUri: parsed.outputUri,
			sha256Digest: parsed.outputSha256,
			byteSize: Number(parsed.byteSize || 0),
			mimeType: 'video/mp4',
			provenance: { runner: 'github_actions_media_runner', correlationId: parsed.correlationId },
		});
		await db
			.prepare(
				"UPDATE cloud_runner_dispatches SET status = 'completed', completed_at_utc = ?, artifact_ref = ?, output_sha256 = ? WHERE job_id = ?"
			)
			.bind(now, parsed.outputUri, parsed.outputSha256, parsed.jobId)
			.run();

		let curStatus = existingJob.status as CloudJobStatus;
		if (curStatus === 'WAITING_PROVIDER') {
			await advanceProductionJob(db, {
				jobId: parsed.jobId,
				toStatus: 'PROCESSING_OUTPUT',
				completedCheckpoint: 'edit_ready',
				checkpointOutputRef: parsed.outputUri,
				nextStage: 'qa_ready',
				actorId: 'github_media_runner',
			});
			curStatus = 'PROCESSING_OUTPUT';
		}
		if (curStatus === 'PROCESSING_OUTPUT') {
			await advanceProductionJob(db, {
				jobId: parsed.jobId,
				toStatus: 'QA_PENDING',
				nextStage: 'qa_running',
				actorId: 'github_media_runner',
			});
			curStatus = 'QA_PENDING';
		}
		if (curStatus === 'QA_PENDING') {
			await advanceProductionJob(db, {
				jobId: parsed.jobId,
				toStatus: 'QA_RUNNING',
				completedCheckpoint: 'qa_ready',
				nextStage: 'founder_review_ready',
				actorId: 'github_media_runner',
			});
			curStatus = 'QA_RUNNING';
		}
		const adv = await advanceProductionJob(db, {
			jobId: parsed.jobId,
			toStatus: 'READY_FOR_REVIEW',
			completedCheckpoint: 'founder_review_ready',
			checkpointOutputRef: parsed.outputUri,
			nextStage: 'founder_review_ready',
			outputReference: parsed.outputUri,
			actorId: 'github_media_runner',
		});
		return { success: adv.success, httpStatus: adv.httpStatus, job: adv.job, error: adv.error };
	}

	await db
		.prepare("UPDATE cloud_runner_dispatches SET status = 'failed', completed_at_utc = ? WHERE job_id = ?")
		.bind(now, parsed.jobId)
		.run();
	const failRes = await handleProductionJobFailure(db, {
		jobId: parsed.jobId,
		errorClass: 'TRANSIENT',
		errorCode: parsed.errorCode || 'MEDIA_RUNNER_FAILED',
		errorSummary: parsed.errorSummary || 'Off-laptop media runner reported failure.',
		actorId: 'github_media_runner',
	});
	return { success: false, httpStatus: 200, job: failRes.job };
}

export async function dispatchGitHubMediaRunner(params: {
	githubToken?: string;
	githubRepo: string;
	githubRef?: string;
	jobId: string;
	businessUnitId: 'MAYURIX' | 'SKANDORA';
	episodeId: string;
	correlationId: string;
	callbackUrl: string;
	jobType?: string;
	shotAssetKeysJson?: string;
	episodeTitle?: string;
	narrationLinesJson?: string;
	fetchImpl?: typeof fetch;
}): Promise<{ dispatched: boolean; httpStatus?: number; errorClass?: 'TRANSIENT' | 'PERMANENT'; errorCode?: string; errorSummary?: string }> {
	if (!params.githubToken?.trim()) {
		return {
			dispatched: false,
			errorClass: 'PERMANENT',
			errorCode: 'GITHUB_DISPATCH_TOKEN_MISSING',
			errorSummary: 'GITHUB_DISPATCH_TOKEN secret is not configured in Cloudflare Worker.',
		};
	}
	const fetcher = params.fetchImpl || fetch;
	const url = `https://api.github.com/repos/${params.githubRepo}/actions/workflows/media_worker.yml/dispatches`;
	try {
		const res = await fetcher(url, {
			method: 'POST',
			headers: {
				Accept: 'application/vnd.github+json',
				Authorization: `Bearer ${params.githubToken}`,
				'User-Agent': 'veloryn-hq-cloud-worker',
				'X-GitHub-Api-Version': '2022-11-28',
				'Content-Type': 'application/json',
			},
			body: JSON.stringify({
				ref: params.githubRef || 'main',
				inputs: {
					job_id: params.jobId,
					business_unit_id: params.businessUnitId,
					episode_id: params.episodeId,
					correlation_id: params.correlationId,
					callback_url: params.callbackUrl,
					...(params.jobType ? { job_type: params.jobType } : {}),
					...(params.shotAssetKeysJson ? { shot_asset_keys_json: params.shotAssetKeysJson } : {}),
					...(params.episodeTitle ? { episode_title: params.episodeTitle } : {}),
					...(params.narrationLinesJson ? { narration_lines_json: params.narrationLinesJson } : {}),
				},
			}),
		});
		if (res.status === 204 || res.ok) {
			return { dispatched: true, httpStatus: res.status };
		}
		const isPerm = res.status === 401 || res.status === 403 || res.status === 404 || res.status === 422;
		return {
			dispatched: false,
			httpStatus: res.status,
			errorClass: isPerm ? 'PERMANENT' : 'TRANSIENT',
			errorCode: isPerm ? `GITHUB_DISPATCH_HTTP_${res.status}` : `GITHUB_DISPATCH_TRANSIENT_${res.status}`,
			errorSummary: `GitHub workflow_dispatch failed with HTTP ${res.status}`,
		};
	} catch (err) {
		return {
			dispatched: false,
			errorClass: 'TRANSIENT',
			errorCode: 'GITHUB_DISPATCH_NETWORK_ERROR',
			errorSummary: err instanceof Error ? err.message : 'Network error during GitHub workflow_dispatch',
		};
	}
}

/**
 * Cloudflare Queue consumer handler for asynchronous cloud_production_job messages.
 * Dispatches the off-laptop GitHub Actions media runner and waits for authenticated callback.
 */
export async function processCloudProductionQueueMessage(
	db: D1Database,
	msg: {
		kind: string;
		jobId: string;
		businessUnitId: 'MAYURIX' | 'SKANDORA';
		episodeId?: string;
		correlationId?: string;
		episodeTitle?: string;
		narrationLines?: string[];
	},
	options?: {
		killSwitchActive?: boolean;
		workerId?: string;
		githubToken?: string;
		githubRepo?: string;
		callbackUrl?: string;
		fetchImpl?: typeof fetch;
		skipGitHubDispatch?: boolean;
	}
): Promise<{ processed: boolean; action: string; errorCode?: string; retryable?: boolean }> {
	if (options?.killSwitchActive) {
		return { processed: false, action: 'SKIPPED_KILL_SWITCH_ACTIVE', retryable: true };
	}
	const existingDispatch = await db
		.prepare("SELECT dispatch_id FROM cloud_runner_dispatches WHERE job_id = ? AND status IN ('dispatched', 'running', 'completed')")
		.bind(msg.jobId)
		.first<{ dispatch_id: string }>();
	if (existingDispatch) {
		return { processed: false, action: 'SKIPPED_ALREADY_DISPATCHED' };
	}

	const claim = await claimProductionJobAtomically(db, msg.jobId, options?.workerId || 'cf_queue_worker');
	if (!claim.claimed || !claim.job) {
		return { processed: false, action: 'SKIPPED_ALREADY_CLAIMED_OR_DONE' };
	}

	await advanceProductionJob(db, {
		jobId: msg.jobId,
		toStatus: 'RUNNING',
		completedCheckpoint: 'story_generated',
		nextStage: 'dispatching_media_runner',
		actorId: 'cf_queue_worker',
	});

	if (options?.skipGitHubDispatch) {
		await advanceProductionJob(db, {
			jobId: msg.jobId,
			toStatus: 'WAITING_PROVIDER',
			nextStage: 'awaiting_runner_callback',
			actorId: 'cf_queue_worker',
		});
		return { processed: true, action: 'CLAIMED_AND_WAITING_CALLBACK' };
	}

	let episodeTitleForDispatch = typeof msg.episodeTitle === 'string' ? msg.episodeTitle.trim() : '';
	let narrationLinesForDispatch: string[] = Array.isArray(msg.narrationLines)
		? msg.narrationLines.map((l) => String(l || '').trim()).filter(Boolean)
		: [];

	if (claim.job.jobType === 'EPISODE_ASSEMBLE') {
		if (!episodeTitleForDispatch || narrationLinesForDispatch.length === 0) {
			const epRow = await db
				.prepare('SELECT title, story_json, script_json FROM episode_production_state WHERE episode_id = ?')
				.bind(msg.episodeId || claim.job.episodeId)
				.first<{ title?: string; story_json?: string; script_json?: string }>()
				.catch(() => null);
			if (!episodeTitleForDispatch && epRow?.title) {
				episodeTitleForDispatch = String(epRow.title).trim();
			}
			if (narrationLinesForDispatch.length === 0 && epRow?.script_json) {
				try {
					const parsedScript = JSON.parse(epRow.script_json) as unknown;
					if (Array.isArray(parsedScript)) {
						for (const s of parsedScript) {
							if (s && typeof s === 'object' && typeof (s as { narration?: unknown }).narration === 'string' && (s as { narration: string }).narration.trim()) {
								narrationLinesForDispatch.push((s as { narration: string }).narration.trim());
							}
						}
					} else if (parsedScript && typeof parsedScript === 'object' && Array.isArray((parsedScript as { scenes?: unknown[] }).scenes)) {
						for (const s of (parsedScript as { scenes: Array<{ narration?: unknown }> }).scenes) {
							if (s && typeof s.narration === 'string' && s.narration.trim()) {
								narrationLinesForDispatch.push(s.narration.trim());
							}
						}
					}
				} catch {
					narrationLinesForDispatch = [];
				}
			}
		}

		const totalNarrationChars = narrationLinesForDispatch.reduce((acc, l) => acc + l.length, 0);
		if (
			!episodeTitleForDispatch ||
			episodeTitleForDispatch.length > 120 ||
			narrationLinesForDispatch.length === 0 ||
			narrationLinesForDispatch.length > 20 ||
			totalNarrationChars > 4000
		) {
			await handleProductionJobFailure(db, {
				jobId: msg.jobId,
				errorClass: 'PERMANENT',
				errorCode: 'EPISODE_ASSEMBLY_INPUT_MISSING_OR_INVALID',
				errorSummary: 'Approved episodeTitle or narrationLines missing/invalid for EPISODE_ASSEMBLE; never inventing script text.',
				actorId: 'cf_queue_worker',
			});
			const failNow = new Date().toISOString();
			await db
				.prepare(
					`UPDATE episode_production_state
					 SET current_stage = 'BLOCKED',
					     assembly_state = 'BLOCKED_MISSING_NARRATION_SCRIPT',
					     blockers_json = '["Approved episode title or narration lines missing/invalid; assembly blocked."]',
					     next_activity = 'Provide approved episode title and narration script before retrying assembly.',
					     updated_at_utc = ?
					 WHERE episode_id = ?`
				)
				.bind(failNow, msg.episodeId || claim.job.episodeId)
				.run()
				.catch(() => null);
			return {
				processed: false,
				action: 'ASSEMBLY_INPUT_MISSING_FAIL_CLOSED',
				errorCode: 'EPISODE_ASSEMBLY_INPUT_MISSING_OR_INVALID',
				retryable: false,
			};
		}
	}

	const dispatch = await dispatchGitHubMediaRunner({
		githubToken: options?.githubToken,
		githubRepo: options?.githubRepo || 'veloryngroup/veloryn-hq',
		jobId: msg.jobId,
		businessUnitId: msg.businessUnitId,
		episodeId: msg.episodeId || claim.job.episodeId,
		correlationId: msg.correlationId || claim.job.correlationId,
		callbackUrl: options?.callbackUrl || 'https://veloryn-api.veloryn-hq.workers.dev/api/v1/cloud/runner/callback',
		jobType: claim.job.jobType,
		shotAssetKeysJson: claim.job.jobType === 'EPISODE_ASSEMBLE' ? claim.job.inputReference : undefined,
		episodeTitle: claim.job.jobType === 'EPISODE_ASSEMBLE' ? episodeTitleForDispatch : undefined,
		narrationLinesJson: claim.job.jobType === 'EPISODE_ASSEMBLE' ? JSON.stringify(narrationLinesForDispatch) : undefined,
		fetchImpl: options?.fetchImpl,
	});

	if (!dispatch.dispatched) {
		const isPermanent = dispatch.errorClass === 'PERMANENT';
		await handleProductionJobFailure(db, {
			jobId: msg.jobId,
			errorClass: dispatch.errorClass || 'TRANSIENT',
			errorCode: dispatch.errorCode || 'GITHUB_DISPATCH_FAILED',
			errorSummary: dispatch.errorSummary || 'Failed to dispatch GitHub Actions media runner.',
			actorId: 'cf_queue_worker',
		});
		if (claim.job.jobType === 'EPISODE_ASSEMBLE' && claim.job.episodeId) {
			const failNow = new Date().toISOString();
			const errLabel = dispatch.errorSummary || dispatch.errorCode || 'GITHUB_DISPATCH_FAILED';
			await db
				.prepare(
					`UPDATE episode_production_state
					 SET current_stage = 'FAILED',
					     assembly_state = 'ASSEMBLY_DISPATCH_FAILED',
					     blockers_json = ?,
					     last_completed_activity = ?,
					     next_activity = 'Check GITHUB_DISPATCH_TOKEN and media_worker.yml, then retry assembly.',
					     updated_at_utc = ?
					 WHERE episode_id = ?`
				)
				.bind(JSON.stringify([errLabel]), `Off-laptop assembly dispatch failed (${dispatch.errorCode || 'GITHUB_DISPATCH_FAILED'})`, failNow, claim.job.episodeId)
				.run()
				.catch(() => null);
		}
		return {
			processed: false,
			action: 'DISPATCH_FAILED_NO_FALSE_PROGRESS',
			errorCode: dispatch.errorCode,
			retryable: !isPermanent,
		};
	}

	const now = new Date().toISOString();
	const dispatchId = `DSP-${msg.jobId}-${Date.now()}`;
	await db.batch([
		db
			.prepare(
				`INSERT INTO cloud_runner_dispatches (
					dispatch_id, job_id, business_unit_id, runner_type, workflow_file, status, dispatched_at_utc
				) VALUES (?, ?, ?, 'github_actions_media_runner', '.github/workflows/media_worker.yml', 'dispatched', ?)`
			)
			.bind(dispatchId, msg.jobId, msg.businessUnitId, now),
		await buildCloudAuditStmt(db, 'MEDIA_RUNNER_DISPATCHED', 'cf_queue_worker', msg.businessUnitId, claim.job.correlationId, {
			jobId: msg.jobId,
			dispatchId,
			workflow: '.github/workflows/media_worker.yml',
		}),
	]);

	await advanceProductionJob(db, {
		jobId: msg.jobId,
		toStatus: 'WAITING_PROVIDER',
		nextStage: 'awaiting_runner_callback',
		actorId: 'cf_queue_worker',
	});

	return { processed: true, action: 'DISPATCHED_TO_GITHUB_MEDIA_RUNNER' };
}

export async function recoverStaleEpisodeAssemblyJobsInD1(
	db: D1Database,
	opts?: {
		staleThresholdMs?: number;
		queue?: { send(msg: unknown): Promise<void> } | null;
	}
): Promise<{ checked: number; retried: number; failed: number }> {
	const thresholdMs = Math.max(1000, opts?.staleThresholdMs ?? 15 * 60 * 1000);
	const cutoff = new Date(Date.now() - thresholdMs).toISOString();
	const now = new Date().toISOString();
	const staleRes = await db
		.prepare(
			`SELECT job_id, business_unit_id, episode_id, correlation_id, input_reference, retry_count, max_retries
			 FROM cloud_production_jobs
			 WHERE job_type = 'EPISODE_ASSEMBLE'
			   AND status IN ('QUEUED', 'CLAIMED', 'RUNNING', 'WAITING_PROVIDER')
			   AND updated_at < ?`
		)
		.bind(cutoff)
		.all<Record<string, unknown>>()
		.catch(() => ({ results: [] as Record<string, unknown>[] }));

	const staleJobs = staleRes.results || [];
	let retried = 0;
	let failed = 0;

	for (const row of staleJobs) {
		const jobId = String(row.job_id);
		const epId = String(row.episode_id || '');
		const buId = (String(row.business_unit_id || 'MAYURIX') as 'MAYURIX' | 'SKANDORA');
		const retryCount = Number(row.retry_count || 0);
		const maxRetries = Number(row.max_retries || 3);

		if (retryCount < maxRetries && opts?.queue?.send) {
			await db
				.prepare(
					`UPDATE cloud_production_jobs
					 SET status = 'RETRY_SCHEDULED',
					     current_stage = 'assembly_retry_scheduled',
					     retry_count = retry_count + 1,
					     error_code = 'ASSEMBLY_STALE_RETRY',
					     error_summary = 'Off-laptop assembly job timed out; scheduled bounded retry.',
					     updated_at = ?
					 WHERE job_id = ?`
				)
				.bind(now, jobId)
				.run();
			await opts.queue.send({
				kind: 'cloud_production_job',
				jobId,
				businessUnitId: buId,
				episodeId: epId,
				correlationId: String(row.correlation_id || `CORR-${jobId}`),
				jobType: 'EPISODE_ASSEMBLE',
			});
			retried++;
		} else {
			await db
				.prepare(
					`UPDATE cloud_production_jobs
					 SET status = 'FAILED',
					     current_stage = 'assembly_timeout_failed',
					     error_code = 'ASSEMBLY_RUNNER_TIMEOUT',
					     error_summary = 'Off-laptop assembly runner timed out without callback after retry ceiling.',
					     completed_at = ?,
					     updated_at = ?
					 WHERE job_id = ?`
				)
				.bind(now, now, jobId)
				.run();
			if (epId) {
				await db
					.prepare(
						`UPDATE episode_production_state
						 SET current_stage = 'FAILED',
						     assembly_state = 'ASSEMBLY_TIMEOUT_FAILED',
						     blockers_json = '["Off-laptop assembly runner timed out without callback"]',
						     last_completed_activity = ?,
						     next_activity = 'Inspect System Health / media_worker.yml and retry episode assembly.',
						     updated_at_utc = ?
						 WHERE episode_id = ?`
					)
					.bind(`Assembly job ${jobId} timed out after ${retryCount} retries`, now, epId)
					.run()
					.catch(() => null);
			}
			await db
				.prepare(
					`INSERT INTO system_incidents (
						incident_id, severity, business_unit_id, episode_id, job_id, agent_id,
						canonical_state, friendly_summary, error_code, error_message, status, created_at_utc, updated_at_utc
					) VALUES (?, 'ERROR', ?, ?, ?, 'AG-PROD-001', 'FAILED', ?, 'ASSEMBLY_RUNNER_TIMEOUT', 'Off-laptop assembly runner timed out without callback.', 'OPEN', ?, ?)`
				)
				.bind(`INC-ASM-${jobId}`, buId, epId || null, jobId, `${epId || jobId} assembly timed out without callback`, now, now)
				.run()
				.catch(() => null);
			failed++;
		}
	}

	return { checked: staleJobs.length, retried, failed };
}

export function getProductionResourceManifest() {
	return {
		stage: 'MVP-2C',
		offLaptopStatus: 'OFF_LAPTOP_RUNTIME_VALIDATED_WITH_STAGED_PRODUCTION_ACTIVATION',
		paidMediaGenerationEnabled: false,
		publicPublishingEnabled: false,
		externalSpendMyrSen: 0,
		hardCapitalCeilingMyrSen: 20000,
		resources: [
			{ resource: 'veloryn-api (staging Worker)', environment: 'staging', status: 'PROVISIONED', billingImpact: 'RM0.00 Free Tier' },
			{ resource: 'veloryn-staging-d1', environment: 'staging', status: 'PROVISIONED', billingImpact: 'RM0.00 Free Tier' },
			{ resource: 'veloryn-staging-jobs (+ DLQ)', environment: 'staging', status: 'PROVISIONED', billingImpact: 'RM0.00 Free Tier' },
			{ resource: 'veloryn-api-production (Worker)', environment: 'production', status: 'IMPLEMENTED_READY_FOR_FOUNDER_PROVISIONING', billingImpact: 'RM0.00' },
			{ resource: 'veloryn-production-d1', environment: 'production', status: 'UNVERIFIED_REQUIRES_FOUNDER_D1_CREATE', billingImpact: 'RM0.00' },
			{ resource: 'veloryn-production-jobs (+ DLQ)', environment: 'production', status: 'IMPLEMENTED_READY_FOR_FOUNDER_PROVISIONING', billingImpact: 'RM0.00' },
			{ resource: 'GitHub Actions Media Runner (.github/workflows/media_worker.yml)', environment: 'shared_off_laptop', status: 'IMPLEMENTED', billingImpact: 'RM0.00 (Free GitHub Actions minutes)' },
			{ resource: 'D1MetadataStagingAssetStore / Future R2', environment: 'staging/production', status: 'IMPLEMENTED_R2_DEFERRED_CARD_FREE', billingImpact: 'RM0.00' },
		],
		runtimeLocationMatrix: [
			{ component: 'API', executionLocation: 'Cloud (Cloudflare Workers)' },
			{ component: 'Database', executionLocation: 'Cloud (Cloudflare D1)' },
			{ component: 'Queue', executionLocation: 'Cloud (Cloudflare Queues + DLQ)' },
			{ component: 'AI calls', executionLocation: 'Cloud (Cloudflare Workers AI)' },
			{ component: 'Media assets', executionLocation: 'Cloud / D1MetadataStagingAssetStore + GitHub Artifacts (R2 deferred)' },
			{ component: 'FFmpeg', executionLocation: 'Off-laptop runner (GitHub Actions ubuntu-latest)' },
			{ component: 'TTS (Piper)', executionLocation: 'Off-laptop runner (GitHub Actions ubuntu-latest)' },
			{ component: 'QA', executionLocation: 'Cloud + Off-laptop runner' },
			{ component: 'Founder review', executionLocation: 'Browser (Cloudflare Pages 2D Console)' },
		],
	};
}
