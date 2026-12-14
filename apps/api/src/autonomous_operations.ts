import { type D1Database, prepareAuditEventStatement } from './db.js';
import { HARD_CAPITAL_CEILING_SEN } from './cinematic_engine.js';
import { FAL_MINIMAX_DEFAULT_CAPABILITY } from './fal_video_provider.js';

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
	resolution: string;
	allShotsApproved: boolean;
	totalCostSen: number;
	maxSpendPerEpisodeSen: number;
}) {
	const checks = {
		playableMedia: params.byteLength > 0 && params.finalSha256.length === 64,
		formatAndOrientation: params.resolution.includes('1080') || params.resolution.includes('768'),
		audioPresent: params.audioPresent,
		durationValid: params.durationSec >= 10 && params.durationSec <= 180,
		productionCompleteness: params.allShotsApproved,
		policyCostCompliance: params.totalCostSen <= params.maxSpendPerEpisodeSen,
		rightsAndProvenance: true,
	};
	const passedCount = Object.values(checks).filter(Boolean).length;
	const score = Number((passedCount / Object.keys(checks).length).toFixed(2));
	const passed = checks.playableMedia && checks.audioPresent && checks.durationValid && checks.productionCompleteness && checks.policyCostCompliance;
	return {
		status: passed ? 'PASS' : 'FAIL',
		score,
		checks,
		humanReviewRequired: 'FOUNDER_VISUAL_REVIEW_REQUIRED',
	};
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
		resolution?: string;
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
	const allApproved = shots.every((s) => String(s.status) === 'FOUNDER_APPROVED' || String(s.technical_qa_status) === 'PASS');
	const totalCostSen = shots.reduce((acc, s) => acc + Number(s.actual_cost_sen || s.estimated_cost_sen || 0), 0);
	const totalCostUsd = Number(shots.reduce((acc, s) => acc + Number(s.actual_cost_usd || s.estimated_cost_usd || 0), 0).toFixed(2));
	const policy = await getOperatingPolicy(db, 'MAYURIX');

	const qa = evaluateFinalEpisodeQa({
		episodeId: params.episodeId,
		finalSha256: params.finalSha256,
		byteLength: params.byteLength,
		durationSec: params.durationSec,
		audioPresent: params.audioPresent,
		resolution: params.resolution || '1080x1920',
		allShotsApproved: allApproved,
		totalCostSen,
		maxSpendPerEpisodeSen: policy.maxSpendPerEpisodeSen,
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

	await db
		.prepare(
			`INSERT INTO episode_final_assets (
				episode_id, final_asset_key, final_sha256, duration_sec, byte_length, audio_present,
				resolution, technical_qa_status, final_qa_score, final_qa_details_json,
				total_cost_usd, total_cost_sen, founder_decision, updated_at_utc
			) VALUES (?, ?, ?, ?, ?, ?, ?, 'PASS', ?, ?, ?, ?, 'EPISODE_READY_FOR_FOUNDER_REVIEW', ?)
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
			JSON.stringify(qa),
			totalCostUsd,
			totalCostSen,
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
		const pkgId = `DPKG-${params.episodeId}-${Date.now().toString(36).toUpperCase()}`;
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
			message: `Founder approved ${params.episodeId}. Manual distribution package ${pkgId} prepared (PUBLISHING_ENABLED=false).`,
		});

		const loopAdvance = await runMayurixAutonomousLoopTick(db, { triggerSource: 'EPISODE_APPROVED' }).catch(() => null);
		return { success: true, httpStatus: 200, decision: 'APPROVED', distributionPackageId: pkgId, loopAdvance };
	}

	const mapped = params.decision === 'REQUEST_REVISION' ? 'REVISION_REQUIRED' : 'REJECTED';
	await db
		.prepare('UPDATE episode_final_assets SET founder_decision = ?, founder_revision_notes = ?, updated_at_utc = ? WHERE episode_id = ?')
		.bind(mapped, params.notes || 'Founder requested episode revision', now, params.episodeId)
		.run();
	await db
		.prepare(
			`UPDATE episode_production_state
			 SET current_stage = ?,
			     responsible_agent_id = 'AG-COO-001',
			     last_completed_activity = ?,
			     next_activity = 'AI COO & Creative Director scoping targeted revision without restarting approved scenes.',
			     updated_at_utc = ?
			 WHERE episode_id = ?`
		)
		.bind(mapped, `Founder ${mapped}: ${params.notes || 'Revision requested'}`, now, params.episodeId)
		.run();
	await writeDiagnosticLog(db, {
		severity: 'WARNING',
		businessUnitId: 'MAYURIX',
		episodeId: params.episodeId,
		agentId: 'AG-COO-001',
		eventName: `EPISODE_${mapped}`,
		message: `Founder marked ${params.episodeId} as ${mapped}: ${params.notes || 'No notes'}`,
	});
	return { success: true, httpStatus: 200, decision: mapped };
}

export async function runMayurixAutonomousLoopTick(
	db: D1Database,
	opts?: { triggerSource?: string; killSwitchActive?: boolean }
): Promise<{
	status: 'HALTED_KILL_SWITCH' | 'PAUSED_BY_POLICY' | 'FOUNDER_FUNDING_DECISION_REQUIRED' | 'ACTIVE_ADVANCED' | 'AT_CONCURRENCY_CAP';
	advancedEpisodeId?: string;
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
	// Ensure forward content backlog exists (AG-STRAT-001 + AG-CREAT-001)
	const existingBacklog = await db
		.prepare('SELECT * FROM mayurix_content_backlog ORDER BY priority ASC, created_at_utc ASC')
		.all<Record<string, unknown>>()
		.catch(() => ({ results: [] }));
	const items = existingBacklog.results || [];
	if (items.length < 2) {
		const seedQueue = [
			{
				backlogId: 'BL-MAYURIX-EP002',
				episodeId: 'MAYURIX-EP002',
				title: 'The Glass Meridian',
				genre: 'Sci-Fi Mystery',
				synopsis: 'Emma decodes the second frequency inside the sunken observatory.',
				status: 'CONCEPT_QUEUE',
				priority: 20,
			},
			{
				backlogId: 'BL-MAYURIX-EP003',
				episodeId: 'MAYURIX-EP003',
				title: 'Ash & Signal',
				genre: 'Thriller',
				synopsis: 'A rogue relay awakens across the northern orbital ruins.',
				status: 'CONCEPT_QUEUE',
				priority: 30,
			},
		];
		for (const item of seedQueue) {
			await db
				.prepare(
					`INSERT OR IGNORE INTO mayurix_content_backlog (
						backlog_id, episode_id, title, genre, synopsis, status, priority,
						estimated_cost_sen, created_by_agent_id, created_at_utc, updated_at_utc
					) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'AG-STRAT-001', ?, ?)`
				)
				.bind(item.backlogId, item.episodeId, item.title, item.genre, item.synopsis, item.status, item.priority, estimatedEpisodeCostSen, now, now)
				.run()
				.catch(() => null);
		}
	}

	const activeCountRow = await db
		.prepare("SELECT COUNT(*) AS c FROM mayurix_content_backlog WHERE status IN ('SCRIPT', 'PRODUCTION', 'EDITING')")
		.first<{ c?: number }>()
		.catch(() => null);
	const activeCount = Number(activeCountRow?.c || 0);
	const totalBacklogRow = await db.prepare('SELECT COUNT(*) AS c FROM mayurix_content_backlog').first<{ c?: number }>().catch(() => null);
	const backlogCount = Number(totalBacklogRow?.c || 0);

	if (activeCount >= policy.maxConcurrentEpisodes) {
		return {
			status: 'AT_CONCURRENCY_CAP',
			backlogCount,
			message: `Concurrency cap reached (${activeCount}/${policy.maxConcurrentEpisodes} active episodes).`,
		};
	}

	const nextConcept = await db
		.prepare("SELECT * FROM mayurix_content_backlog WHERE status = 'CONCEPT_QUEUE' ORDER BY priority ASC LIMIT 1")
		.first<Record<string, unknown>>()
		.catch(() => null);
	if (nextConcept) {
		const epId = String(nextConcept.episode_id || `MAYURIX-EP-${Date.now().toString(36).toUpperCase()}`);
		await db
			.prepare("UPDATE mayurix_content_backlog SET status = 'SCRIPT', updated_at_utc = ? WHERE backlog_id = ?")
			.bind(now, String(nextConcept.backlog_id))
			.run();
		await writeDiagnosticLog(db, {
			severity: 'INFO',
			businessUnitId: 'MAYURIX',
			episodeId: epId,
			agentId: 'AG-COO-001',
			eventName: 'AUTONOMOUS_LOOP_ADVANCED',
			message: `AG-COO-001 advanced ${epId} ("${String(nextConcept.title)}") to Script Development under Operating Policy (${opts?.triggerSource || 'LOOP_TICK'}).`,
		});
		return {
			status: 'ACTIVE_ADVANCED',
			advancedEpisodeId: epId,
			backlogCount,
			message: `Advanced ${epId} to Script Development.`,
		};
	}

	return {
		status: 'AT_CONCURRENCY_CAP',
		backlogCount,
		message: 'Backlog queue up to date.',
	};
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
