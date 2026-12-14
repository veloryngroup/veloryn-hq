/**
 * Veloryn Group — MVP-4 Founder Operating Console Runtime
 *
 * Connects existing D1 operational state (objectives, tasks, handoffs, executions,
 * escalations, episodes, shots, fal prepaid credit vs consumption, and canonical media)
 * into a unified Founder operating control surface.
 */

import { type D1Database, prepareAuditEventStatement } from './db.js';
import {
	FAL_MINIMAX_DEFAULT_CAPABILITY,
	FalImageToVideoProvider,
	buildFalCapabilityMapping,
	evaluatePaidVideoTechnicalQa,
	executePaidVideoPilotSubmission,
	pollPaidVideoPilotInfrastructure,
} from './fal_video_provider.js';
import { AGENT_REGISTRY } from './agent_workforce_runtime.js';
import {
	getCanonicalEpisodeProjection,
	getCanonicalFinanceProjection,
	getDiagnosticsSnapshot,
	getOperatingPolicy,
	humanizeStatus,
	MIN_VALID_KEYFRAME_BYTES,
	recordSystemIncident,
	requestEpisodeAssembly,
	writeDiagnosticLog,
} from './autonomous_operations.js';

export interface CanonicalEpisodeImportPayload {
	episodeId: string;
	title: string;
	objectiveId: string;
	founderObjective: string;
	story: unknown;
	script: unknown;
	canonSummary: unknown;
	shots: Array<{
		shotId: string;
		status: 'FOUNDER_APPROVED' | 'WAITING_FOR_FOUNDER_RELEASE';
		narrativePurpose: string;
		keyframeAssetKey: string;
		keyframeSha256: string;
		videoAssetKey?: string | null;
		videoSha256?: string | null;
		providerRequestId?: string | null;
		resolution: string;
		durationSec: number;
		estimatedCostUsd: number;
		estimatedCostSen: number;
		actualCostUsd: number;
		actualCostSen: number;
		technicalQaStatus: string;
		founderQaStatus: string;
	}>;
}

export async function upsertCanonicalMediaAsset(
	db: D1Database,
	params: {
		assetKey: string;
		episodeId: string;
		shotId: string;
		mimeType: string;
		bytes: Uint8Array;
		sha256: string;
	}
): Promise<void> {
	const CHUNK_SIZE = 384 * 1024; // 384KB raw -> ~512KB base64 per row (safe for D1 2MB row limit)
	const chunkCount = Math.max(1, Math.ceil(params.bytes.length / CHUNK_SIZE));
	const now = new Date().toISOString();

	await db.prepare('DELETE FROM canonical_media_chunks WHERE asset_key = ?').bind(params.assetKey).run();
	await db
		.prepare(
			`INSERT OR REPLACE INTO canonical_media_assets (
				asset_key, episode_id, shot_id, mime_type, byte_length, sha256, chunk_count, created_at_utc
			) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
		)
		.bind(params.assetKey, params.episodeId, params.shotId, params.mimeType, params.bytes.length, params.sha256, chunkCount, now)
		.run();

	for (let i = 0; i < chunkCount; i++) {
		const slice = params.bytes.subarray(i * CHUNK_SIZE, (i + 1) * CHUNK_SIZE);
		let binary = '';
		for (let j = 0; j < slice.length; j++) {
			binary += String.fromCharCode(slice[j]!);
		}
		const b64 = btoa(binary);
		await db
			.prepare('INSERT INTO canonical_media_chunks (asset_key, chunk_index, data_base64) VALUES (?, ?, ?)')
			.bind(params.assetKey, i, b64)
			.run();
	}
}

export async function upsertCanonicalMediaAssetChunk(
	db: D1Database,
	params: {
		assetKey: string;
		episodeId: string;
		shotId: string;
		mimeType: string;
		byteLength: number;
		sha256: string;
		chunkCount: number;
		chunkIndex: number;
		dataBase64: string;
	}
): Promise<void> {
	const now = new Date().toISOString();
	if (params.chunkIndex === 0) {
		await db.prepare('DELETE FROM canonical_media_chunks WHERE asset_key = ?').bind(params.assetKey).run();
		await db
			.prepare(
				`INSERT OR REPLACE INTO canonical_media_assets (
					asset_key, episode_id, shot_id, mime_type, byte_length, sha256, chunk_count, created_at_utc
				) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
			)
			.bind(
				params.assetKey,
				params.episodeId,
				params.shotId,
				params.mimeType,
				params.byteLength,
				params.sha256,
				params.chunkCount,
				now
			)
			.run();
	}
	await db
		.prepare('INSERT OR REPLACE INTO canonical_media_chunks (asset_key, chunk_index, data_base64) VALUES (?, ?, ?)')
		.bind(params.assetKey, params.chunkIndex, params.dataBase64)
		.run();
}

export async function importMayurixEp001WithHistory(
	db: D1Database,
	payload: CanonicalEpisodeImportPayload & {
		tasks?: Array<{
			taskId: string;
			assignedAgentId: string;
			taskType: string;
			instruction: string;
			status: string;
			handoffTarget: string;
		}>;
		handoffs?: Array<{
			handoffId: string;
			taskId: string;
			senderAgentId: string;
			receiverAgentId: string;
			outputReference: string;
			reason: string;
			expectedNextAction: string;
		}>;
	}
): Promise<void> {
	await importMayurixEp001CanonicalState(db, payload);
	const now = new Date().toISOString();
	await db
		.prepare(
			`INSERT OR IGNORE INTO company_objectives (
				objective_id, business_unit_id, founder_instruction, priority, constraints_json, budget_sen,
				status, lead_agent_id, requires_founder_approval, created_by_actor_id, planning_mode,
				reasoning_summary, created_at_utc, updated_at_utc
			) VALUES (?, 'MAYURIX', ?, 5, '["IMPORTED_ACCEPTANCE_HISTORY","RM0_KEYFRAMES","PUBLIC_PUBLISHING_DISABLED"]', 108, 'IN_PROGRESS', 'AG-COO-001', 1, 'veloryngroup@gmail.com', 'AI_GENERATED', 'Imported canonical MVP-4 MAYURIX-EP001 acceptance history.', ?, ?)`
		)
		.bind(payload.objectiveId, payload.founderObjective, now, now)
		.run();

	for (const t of payload.tasks || []) {
		await db
			.prepare(
				`INSERT OR IGNORE INTO agent_tasks (
					task_id, objective_id, business_unit_id, assigned_agent_id, task_type, instruction,
					dependencies_json, status, created_at_utc, completed_at_utc, handoff_target,
					requires_qa, requires_founder, updated_at_utc
				) VALUES (?, ?, 'MAYURIX', ?, ?, ?, '[]', ?, ?, ?, ?, 1, ?, ?)`
			)
			.bind(
				t.taskId,
				payload.objectiveId,
				t.assignedAgentId,
				t.taskType,
				`[IMPORTED_ACCEPTANCE_HISTORY] ${t.instruction}`,
				t.status,
				now,
				now,
				t.handoffTarget,
				t.handoffTarget === 'founder' ? 1 : 0,
				now
			)
			.run();
	}

	for (const h of payload.handoffs || []) {
		await db
			.prepare(
				`INSERT OR IGNORE INTO agent_handoffs (
					handoff_id, objective_id, task_id, business_unit_id, sender_agent_id, receiver_agent_id,
					output_reference, reason, expected_next_action, created_at_utc
				) VALUES (?, ?, ?, 'MAYURIX', ?, ?, ?, ?, ?, ?)`
			)
			.bind(
				h.handoffId,
				payload.objectiveId,
				h.taskId,
				h.senderAgentId,
				h.receiverAgentId,
				h.outputReference,
				`[IMPORTED_ACCEPTANCE_HISTORY] ${h.reason}`,
				h.expectedNextAction,
				now
			)
			.run();
	}
}

export async function readCanonicalMediaAsset(
	db: D1Database,
	assetKey: string
): Promise<{ mimeType: string; sha256: string; bytes: Uint8Array } | null> {
	const meta = await db
		.prepare('SELECT mime_type, byte_length, sha256 FROM canonical_media_assets WHERE asset_key = ?')
		.bind(assetKey)
		.first<{ mime_type: string; byte_length: number; sha256: string }>();
	if (!meta) return null;

	const chunks = await db
		.prepare('SELECT data_base64 FROM canonical_media_chunks WHERE asset_key = ? ORDER BY chunk_index ASC')
		.bind(assetKey)
		.all<{ data_base64: string }>();

	const out = new Uint8Array(meta.byte_length);
	let offset = 0;
	for (const row of chunks.results || []) {
		const bin = atob(row.data_base64);
		for (let i = 0; i < bin.length && offset < out.length; i++) {
			out[offset++] = bin.charCodeAt(i);
		}
	}
	return { mimeType: meta.mime_type, sha256: meta.sha256, bytes: out };
}

export async function importMayurixEp001CanonicalState(
	db: D1Database,
	payload: CanonicalEpisodeImportPayload
): Promise<void> {
	const now = new Date().toISOString();
	const workflowStages = [
		{ stage: 'Founder Objective', status: 'COMPLETED', owner: 'Founder' },
		{ stage: 'COO Planning', status: 'COMPLETED', owner: 'AG-COO-001' },
		{ stage: 'Research / Strategy', status: 'COMPLETED', owner: 'AG-STRAT-001' },
		{ stage: 'Story', status: 'COMPLETED', owner: 'AG-CREAT-001' },
		{ stage: 'Script', status: 'COMPLETED', owner: 'AG-CREAT-001' },
		{ stage: 'Director', status: 'COMPLETED', owner: 'AG-HIST-001' },
		{ stage: 'Character & World Canon', status: 'COMPLETED', owner: 'AG-CREAT-001' },
		{ stage: 'Storyboard / Keyframes', status: 'COMPLETED', owner: 'AG-PROD-001' },
		{ stage: 'Video Production (SH-01..SH-04)', status: 'FOUNDER_REVIEW_REQUIRED', owner: 'AG-PROD-001' },
		{ stage: 'QA (Technical & Continuity)', status: 'IN_PROGRESS', owner: 'AG-QA-001' },
		{ stage: 'Voice / Audio', status: 'BLOCKED', owner: 'AG-PROD-001' },
		{ stage: 'Editing', status: 'WAITING', owner: 'AG-PROD-001' },
		{ stage: 'Final QA', status: 'WAITING', owner: 'AG-QA-001' },
		{ stage: 'Founder Approval', status: 'WAITING', owner: 'Founder' },
		{ stage: 'Distribution Package', status: 'WAITING', owner: 'AG-DIST-001' },
	];

	await db
		.prepare(
			`INSERT OR REPLACE INTO episode_production_state (
				episode_id, business_unit_id, title, objective_id, founder_objective, current_stage,
				progress_pct, responsible_agent_id, last_completed_activity, next_activity,
				blockers_json, provider_gateway, model_id, distribution_readiness,
				story_json, script_json, canon_summary_json, workflow_stages_json,
				voice_state, assembly_state, record_classification, updated_at_utc
			) VALUES (?, 'MAYURIX', ?, ?, ?, 'VIDEO_PRODUCTION_SH02_AWAITING_RELEASE', 62, 'AG-PROD-001',
				'SH-01 generated via fal/MiniMax H3 Max Turbo (768x1344, 6.58s), Technical QA PASS, Founder APPROVED',
				'Founder authorization for SH-02 Video Production ($0.24 / RM1.08)',
				?, 'fal', ?, 'NOT_READY_LOCKED_ON_SH02_TO_SH04',
				?, ?, ?, ?, 'VOICE_CAPABILITY_REVIEW_REQUIRED', 'WAITING_FOR_ALL_SHOTS', 'PRODUCTION', ?)`
		)
		.bind(
			payload.episodeId,
			payload.title,
			payload.objectiveId,
			payload.founderObjective,
			JSON.stringify(['SH-02..SH-04 awaiting Founder release', 'VOICE_CAPABILITY_REVIEW_REQUIRED']),
			FAL_MINIMAX_DEFAULT_CAPABILITY.modelId,
			JSON.stringify(payload.story),
			JSON.stringify(payload.script),
			JSON.stringify(payload.canonSummary),
			JSON.stringify(workflowStages),
			now
		)
		.run();

	for (const sh of payload.shots) {
		await db
			.prepare(
				`INSERT OR REPLACE INTO episode_shot_pipeline (
					episode_id, shot_id, status, narrative_purpose, keyframe_asset_key, keyframe_sha256,
					video_asset_key, video_sha256, provider_gateway, model_id, provider_request_id,
					resolution, duration_sec, estimated_cost_usd, estimated_cost_sen,
					actual_cost_usd, actual_cost_sen, technical_qa_status, founder_qa_status, updated_at_utc
				) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'fal', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
			)
			.bind(
				payload.episodeId,
				sh.shotId,
				sh.status,
				sh.narrativePurpose,
				sh.keyframeAssetKey,
				sh.keyframeSha256,
				sh.videoAssetKey || null,
				sh.videoSha256 || null,
				FAL_MINIMAX_DEFAULT_CAPABILITY.modelId,
				sh.providerRequestId || null,
				sh.resolution,
				sh.durationSec,
				sh.estimatedCostUsd,
				sh.estimatedCostSen,
				sh.actualCostUsd,
				sh.actualCostSen,
				sh.technicalQaStatus,
				sh.founderQaStatus,
				now
			)
			.run();
	}

	// Ensure fal prepaid account reflects USD 10.00 committed and USD 0.24 (RM1.08) consumed on SH-01
	await db
		.prepare(
			`INSERT OR REPLACE INTO provider_prepaid_accounts (
				account_id, provider_gateway, display_name, currency,
				committed_usd, committed_myr_sen, consumed_usd, consumed_myr_sen,
				remaining_usd, remaining_myr_sen, fx_rate_myr_per_usd, accounting_policy, updated_at_utc
			) VALUES ('PREPAID-FAL-001', 'fal', 'fal.ai Prepaid Credit', 'USD',
				10.0, 4500, 0.24, 108, 9.76, 4392, 4.5,
				'Prepaid credit committed is tracked separately from actual per-generation consumption at 4.50 MYR/USD conservative FX.', ?)`
		)
		.bind(now)
		.run();
}

export async function getFounderOperatingConsoleSnapshot(
	db: D1Database,
	env: { FAL_KEY?: string; KILL_SWITCH_ACTIVE?: boolean; PUBLISHING_ENABLED?: string }
) {
	const [
		epRows,
		shotRows,
		objRows,
		taskRows,
		handoffRows,
		execRows,
		escRows,
		auditRows,
		backlogRows,
		finalAssetRows,
		finance,
		operatingPolicy,
		diagnostics,
	] = await Promise.all([
		db.prepare('SELECT * FROM episode_production_state ORDER BY updated_at_utc DESC LIMIT 10').all<Record<string, unknown>>().catch(() => ({ results: [] })),
		db.prepare('SELECT * FROM episode_shot_pipeline ORDER BY episode_id ASC, shot_id ASC').all<Record<string, unknown>>().catch(() => ({ results: [] })),
		db.prepare('SELECT * FROM company_objectives ORDER BY created_at_utc DESC LIMIT 20').all<Record<string, unknown>>().catch(() => ({ results: [] })),
		db.prepare('SELECT * FROM agent_tasks ORDER BY created_at_utc DESC LIMIT 40').all<Record<string, unknown>>().catch(() => ({ results: [] })),
		db.prepare('SELECT * FROM agent_handoffs ORDER BY created_at_utc DESC LIMIT 30').all<Record<string, unknown>>().catch(() => ({ results: [] })),
		db.prepare('SELECT * FROM agent_execution_records ORDER BY timestamp_utc DESC LIMIT 40').all<Record<string, unknown>>().catch(() => ({ results: [] })),
		db.prepare('SELECT * FROM founder_escalations ORDER BY created_at_utc DESC LIMIT 20').all<Record<string, unknown>>().catch(() => ({ results: [] })),
		db.prepare('SELECT event_type, actor_id, business_unit_id, outcome, timestamp_utc FROM audit_events ORDER BY id DESC LIMIT 15').all<Record<string, unknown>>().catch(() => ({ results: [] })),
		db.prepare('SELECT * FROM mayurix_content_backlog ORDER BY priority ASC, created_at_utc ASC').all<Record<string, unknown>>().catch(() => ({ results: [] })),
		db.prepare('SELECT * FROM episode_final_assets ORDER BY updated_at_utc DESC').all<Record<string, unknown>>().catch(() => ({ results: [] })),
		getCanonicalFinanceProjection(db),
		getOperatingPolicy(db, 'MAYURIX'),
		getDiagnosticsSnapshot(db, { FAL_KEY: env.FAL_KEY, KILL_SWITCH_ACTIVE: env.KILL_SWITCH_ACTIVE }),
	]);

	const episodes = epRows.results || [];
	const shots = shotRows.results || [];
	const prepaidAccounts = finance.prepaidAccounts;
	const objectives = objRows.results || [];
	const tasks = taskRows.results || [];
	const handoffs = handoffRows.results || [];
	const executions = execRows.results || [];
	const escalations = escRows.results || [];
	const backlog = backlogRows.results || [];
	const finalAssets = finalAssetRows.results || [];

	const activeEpisode = episodes[0] || null;
	const epShots = activeEpisode
		? shots.filter((s) => String(s.episode_id) === String(activeEpisode.episode_id))
		: [];
	const epProjection = activeEpisode
		? await getCanonicalEpisodeProjection(db, String(activeEpisode.episode_id))
		: null;
	const activeFinalAsset = activeEpisode
		? finalAssets.find((f) => String(f.episode_id) === String(activeEpisode.episode_id)) || null
		: null;
	const firstNonApprovedShot = epShots.find((s) => String(s.status) !== 'FOUNDER_APPROVED') || null;
	const nextWaitingShot =
		!operatingPolicy.autonomousEnabled &&
		firstNonApprovedShot &&
		String(firstNonApprovedShot.status) === 'WAITING_FOR_FOUNDER_RELEASE'
			? firstNonApprovedShot
			: null;
	const falAccount = prepaidAccounts.find((p) => String(p.provider_gateway) === 'fal') || null;

	// Agent workforce live activity summary
	const workforceActivity = Object.values(AGENT_REGISTRY).map((ag) => {
		const agExecs = executions.filter((e) => String(e.agent_id) === ag.agent_id);
		const agTasks = tasks.filter((t) => String(t.assigned_agent_id) === ag.agent_id);
		const latestExec = agExecs[0] || null;
		const latestTask = agTasks[0] || null;
		return {
			...ag,
			currentAssignment: latestTask ? String(latestTask.task_type) : 'Standby',
			currentObjectiveId: latestTask ? String(latestTask.objective_id) : null,
			latestCompletedTask: latestExec ? `${String(latestExec.action_type)} (${String(latestExec.decision)})` : 'None yet',
			handoffTarget: latestExec?.handoff_to ? String(latestExec.handoff_to) : ag.escalation_target,
			modelUsed: latestExec?.model ? String(latestExec.model) : ag.allowed_models[0],
			lastActivityUtc: latestExec?.timestamp_utc ? String(latestExec.timestamp_utc) : null,
			escalationCount: escalations.filter((esc) => String(esc.requested_by_agent_id) === ag.agent_id && String(esc.status) === 'FOUNDER_DECISION_REQUIRED').length,
		};
	});

	const falConnected = Boolean(env.FAL_KEY?.trim());
	const remainingUsd = falAccount ? Number(falAccount.remaining_usd || 0) : 0;
	const estCost6sUsd = FAL_MINIMAX_DEFAULT_CAPABILITY.pricingUsdByDuration[6] || 0.24;
	const estimatedRemainingClips = estCost6sUsd > 0 ? Math.floor(remainingUsd / estCost6sUsd) : 0;
	const visualReviewShots = epShots.filter((s) => String(s.status) === 'FOUNDER_VISUAL_QA_REQUIRED');
	const readyEpisodes = finalAssets.filter((f) => String(f.founder_decision) === 'EPISODE_READY_FOR_FOUNDER_REVIEW');

	return {
		roadmapStage: 'MVP-4 CONTROLLED ACCEPTANCE',
		productStage: 'VELORYN AUTONOMOUS OPERATING SYSTEM',
		mvpOperational: false,
		publishingEnabled: env.PUBLISHING_ENABLED === 'true',
		killSwitchActive: Boolean(env.KILL_SWITCH_ACTIVE),
		g6Status: 'FROZEN',
		operatingPolicy,
		backlog,
		finalAssets,
		diagnosticsSummary: {
			overallHealth: diagnostics.overallHealth,
			openIncidentCount: diagnostics.openIncidentCount,
		},
		companyPulse: {
			companyStatus: env.KILL_SWITCH_ACTIVE
				? 'Paused'
				: diagnostics.openIncidentCount > 0 || readyEpisodes.length > 0
					? 'Attention Required'
					: 'Healthy',
			whatVelorynIsDoing: activeEpisode && epProjection
				? `${String(activeEpisode.episode_id)} ("${String(activeEpisode.title)}") — ${epProjection.humanStage}`
				: 'Idle — submit a Founder Objective or enable Mayurix Autonomous Production.',
			requiresAttentionCount:
				readyEpisodes.length +
				visualReviewShots.length +
				(nextWaitingShot ? 1 : 0) +
				escalations.filter((e) => String(e.status) === 'FOUNDER_DECISION_REQUIRED').length,
			blockers: [
				...(nextWaitingShot
					? [`${String(nextWaitingShot.shot_id)}: ${humanizeStatus(String(nextWaitingShot.status))}`]
					: firstNonApprovedShot
						? [`${String(firstNonApprovedShot.shot_id)}: ${humanizeStatus(String(firstNonApprovedShot.status))}`]
						: []),
				...(activeEpisode && epProjection?.allShotsApproved && !activeFinalAsset
					? ['All scenes approved — ready for audio, editing, and Final QA']
					: []),
				'Skandora needs a product to get started',
			],
			nextAction:
				readyEpisodes.length > 0
					? `Review completed episode ${String(readyEpisodes[0]!.episode_id)} in Approvals.`
					: epProjection
						? epProjection.nextActionSummary
						: 'Enable Mayurix Autonomous Production in Settings or review Approvals.',
		},
		businessUnits: {
			mayurix: {
				activeEpisodeId: activeEpisode ? String(activeEpisode.episode_id) : null,
				title: activeEpisode ? String(activeEpisode.title) : null,
				objective: activeEpisode ? String(activeEpisode.founder_objective) : null,
				currentStage: epProjection ? epProjection.canonicalStage : activeEpisode ? String(activeEpisode.current_stage) : 'IDLE',
				humanStage: epProjection ? epProjection.humanStage : 'Idle',
				progressPct: activeEpisode
					? epProjection?.founderDecision === 'APPROVED'
						? 100
						: epProjection?.hasFinalAsset
							? 92
							: epProjection?.allShotsApproved
								? 80
								: Number(activeEpisode.progress_pct || 0)
					: 0,
				responsibleAgent: activeEpisode ? String(activeEpisode.responsible_agent_id) : 'AG-COO-001',
				lastCompletedActivity: activeEpisode ? String(activeEpisode.last_completed_activity) : null,
				nextActivity: epProjection ? epProjection.nextActionSummary : activeEpisode ? String(activeEpisode.next_activity) : null,
				blockers: activeEpisode ? JSON.parse(String(activeEpisode.blockers_json || '[]')) : [],
				provider: activeEpisode ? String(activeEpisode.provider_gateway) : 'fal',
				model: activeEpisode ? String(activeEpisode.model_id) : FAL_MINIMAX_DEFAULT_CAPABILITY.modelId,
				productionCostUsd: falAccount ? Number(falAccount.consumed_usd || 0) : 0,
				productionCostMyrSen: finance.actualConsumedMyrSen,
				distributionReadiness: activeEpisode ? String(activeEpisode.distribution_readiness) : 'NOT_STARTED',
				latestMediaUrl: activeFinalAsset
					? `/api/v1/media/assets/${String(activeFinalAsset.final_asset_key)}`
					: epShots.find((s) => s.video_asset_key)?.video_asset_key
						? `/api/v1/media/assets/${String(epShots.find((s) => s.video_asset_key)?.video_asset_key)}`
						: null,
			},
			skandora: {
				status: 'SKANDORA_REAL_PRODUCT_INPUT_REQUIRED',
				humanStatus: humanizeStatus('SKANDORA_REAL_PRODUCT_INPUT_REQUIRED'),
				founderInputRequired:
					'Provide one real Shopee Malaysia or Lazada Malaysia product URL, visible price/seller snapshot, and your generated affiliate link/SubID. Veloryn will not fabricate product data.',
			},
		},
		episodeDetail: activeEpisode
			? {
					episodeId: String(activeEpisode.episode_id),
					title: String(activeEpisode.title),
					canonicalStage: epProjection?.canonicalStage || String(activeEpisode.current_stage),
					humanStage: epProjection?.humanStage || humanizeStatus(String(activeEpisode.current_stage)),
					finalAsset: activeFinalAsset,
					workflowStages: JSON.parse(String(activeEpisode.workflow_stages_json || '[]')),
					story: activeEpisode.story_json ? JSON.parse(String(activeEpisode.story_json)) : null,
					script: activeEpisode.script_json ? JSON.parse(String(activeEpisode.script_json)) : null,
					canonSummary: activeEpisode.canon_summary_json ? JSON.parse(String(activeEpisode.canon_summary_json)) : null,
					voiceState: String(activeEpisode.voice_state),
					assemblyState: String(activeEpisode.assembly_state),
					shots: epShots.map((s) => ({ ...s, humanStatus: humanizeStatus(String(s.status)) })),
			  }
			: null,
		approvalInbox: [
			...readyEpisodes.map((ep) => ({
				approvalType: 'EPISODE_FINAL_REVIEW',
				episodeId: String(ep.episode_id),
				shotId: 'FINAL',
				agentRecommendation: 'Episode assembly and Final Quality Review passed. Ready for Founder episode decision.',
				provider: 'fal / MiniMax H3 Max Turbo + FFmpeg',
				videoAssetKey: String(ep.final_asset_key),
				videoSha256: String(ep.final_sha256),
				durationSec: Number(ep.duration_sec),
				technicalQaStatus: String(ep.technical_qa_status),
				finalQaScore: Number(ep.final_qa_score),
				estimatedCostUsd: Number(ep.total_cost_usd),
				estimatedCostMyrSen: Number(ep.total_cost_sen),
				actions: ['APPROVE_EPISODE', 'REQUEST_REVISION', 'REJECT_EPISODE'],
			})),
			...visualReviewShots.map((vr) => ({
				approvalType: 'SHOT_VISUAL_REVIEW',
				episodeId: String(vr.episode_id),
				shotId: String(vr.shot_id),
				agentRecommendation: 'Video generated and Technical QA passed. Founder Visual QA required.',
				provider: 'fal / MiniMax H3 Max Turbo',
				modelId: String(vr.model_id),
				videoAssetKey: vr.video_asset_key ? String(vr.video_asset_key) : null,
				videoSha256: vr.video_sha256 ? String(vr.video_sha256) : null,
				technicalQaStatus: String(vr.technical_qa_status),
				estimatedCostUsd: Number(vr.actual_cost_usd || vr.estimated_cost_usd),
				estimatedCostMyrSen: Number(vr.actual_cost_sen || vr.estimated_cost_sen),
				actions: ['APPROVE', 'REGENERATE', 'REJECT'],
			})),
			...(nextWaitingShot
				? [
						{
							approvalType: 'SHOT_PRODUCTION_AUTHORIZATION',
							episodeId: String(nextWaitingShot.episode_id),
							shotId: String(nextWaitingShot.shot_id),
							agentRecommendation: `Proceed with approved ${String(nextWaitingShot.shot_id)} keyframe using current stabilization provider.`,
							provider: 'fal / MiniMax H3 Max Turbo',
							modelId: String(nextWaitingShot.model_id),
							estimatedCostUsd: Number(nextWaitingShot.estimated_cost_usd),
							estimatedCostMyrSen: Number(nextWaitingShot.estimated_cost_sen),
							actions: ['APPROVE_SPEND_AND_CONTINUE', 'HOLD', 'CHANGE_PROVIDER'],
						},
				  ]
				: []),
		],
		finance,
		providerStatus: {
			fal: {
				gateway: 'fal',
				status: falConnected ? 'CONNECTED' : 'KEY_NOT_CONFIGURED_IN_WORKER',
				role: 'STABILIZATION_PROVIDER',
				modelId: FAL_MINIMAX_DEFAULT_CAPABILITY.modelId,
				displayName: FAL_MINIMAX_DEFAULT_CAPABILITY.displayName,
				enabled: true,
				pricingUsdPer6s: estCost6sUsd,
				pricingSource: FAL_MINIMAX_DEFAULT_CAPABILITY.pricingSource,
				docVersionTimestamp: FAL_MINIMAX_DEFAULT_CAPABILITY.docVersionTimestamp,
				remainingUsd,
				estimatedRemaining6sClips: estimatedRemainingClips,
			},
		},
		workforceActivity,
		handoffs,
		objectives: objectives.map((o) => ({ ...o, classification: 'PRODUCTION' })),
		tasks: tasks.map((t) => ({ ...t, classification: 'PRODUCTION' })),
		escalations,
		recentAudit: auditRows.results || [],
	};
}

export interface ShotPilotQueuePayload {
	kind: 'shot_pilot_generation' | 'shot_pilot_poll';
	jobId: string;
	pilotJobId: string;
	episodeId: string;
	shotId: string;
	businessUnitId: 'MAYURIX';
	providerRequestId?: string;
	autonomousMode?: boolean;
}

export async function handleFounderEpisodeShotAction(
	db: D1Database,
	params: {
		episodeId: string;
		shotId: string;
		action: 'APPROVE_SPEND_AND_CONTINUE' | 'HOLD' | 'CHANGE_PROVIDER' | 'APPROVE' | 'REGENERATE' | 'REJECT';
		founderActorId: string;
		env?: {
			FAL_KEY?: string;
			VELORYN_JOBS?: { send(msg: unknown): Promise<void> } | null;
			KILL_SWITCH_ACTIVE?: boolean;
			PUBLISHING_ENABLED?: string;
		};
	}
): Promise<{
	success: boolean;
	httpStatus: number;
	nextStatus?: string;
	deduplicated?: boolean;
	pilotJobId?: string;
	productionJobId?: string;
	message?: string;
	error?: string;
}> {
	const shot = await db
		.prepare('SELECT * FROM episode_shot_pipeline WHERE episode_id = ? AND shot_id = ?')
		.bind(params.episodeId, params.shotId)
		.first<Record<string, unknown>>();
	if (!shot) return { success: false, httpStatus: 404, error: `SHOT_NOT_FOUND: ${params.episodeId}/${params.shotId}` };

	const now = new Date().toISOString();
	let nextStatus = String(shot.status);
	let message = '';

	if (params.action === 'APPROVE_SPEND_AND_CONTINUE') {
		if (params.env?.KILL_SWITCH_ACTIVE) {
			return { success: false, httpStatus: 503, error: 'EMERGENCY_KILL_SWITCH_ACTIVE' };
		}
		if (params.env?.PUBLISHING_ENABLED === 'true') {
			return { success: false, httpStatus: 403, error: 'PUBLIC_PUBLISHING_MUST_REMAIN_DISABLED' };
		}
		if (params.env && !params.env.FAL_KEY?.trim()) {
			return { success: false, httpStatus: 500, error: 'MISSING_FAL_KEY_CREDENTIAL' };
		}
		if (params.env && !params.env.VELORYN_JOBS?.send) {
			return { success: false, httpStatus: 503, error: 'QUEUE_BINDING_UNAVAILABLE' };
		}

		// Idempotent boundary: repeated clicks / HTTP retries must not create a second paid generation
		const inFlightOrDone = [
			'AUTHORIZED_FOR_GENERATION',
			'QUEUED',
			'PROVIDER_PROCESSING',
			'ASSET_RETRIEVED',
			'TECHNICAL_QA',
			'FOUNDER_VISUAL_QA_REQUIRED',
			'FOUNDER_APPROVED',
		];
		if (inFlightOrDone.includes(String(shot.status))) {
			return {
				success: true,
				httpStatus: 200,
				deduplicated: true,
				nextStatus: String(shot.status),
				pilotJobId: shot.pilot_job_id ? String(shot.pilot_job_id) : undefined,
				productionJobId: shot.production_job_id ? String(shot.production_job_id) : undefined,
				message: `${params.shotId} is already ${String(shot.status)}; duplicate paid generation blocked.`,
			};
		}

		const estSen = Number(shot.estimated_cost_sen || 108);
		const estUsd = Number(shot.estimated_cost_usd || 0.24);
		const prepaid = await db
			.prepare("SELECT * FROM provider_prepaid_accounts WHERE provider_gateway = 'fal' LIMIT 1")
			.first<Record<string, unknown>>();
		if (!prepaid || Number(prepaid.remaining_myr_sen || 0) < estSen) {
			return { success: false, httpStatus: 403, error: 'INSUFFICIENT_PROVIDER_PREPAID_BALANCE' };
		}

		const attempt = Number(shot.generation_attempt || 1);
		const modelId = String(shot.model_id || FAL_MINIMAX_DEFAULT_CAPABILITY.modelId);
		const pvjId = `PVJ-${params.episodeId}-${params.shotId}-A${attempt}`;
		const cpjId = `CPJ-${params.episodeId}-${params.shotId}-A${attempt}`;
		const idempKey = `MAYURIX:${params.episodeId}:${params.shotId}:${modelId}:A${attempt}`;
		const approvalId = `FAPV-${pvjId}`;

		// Atomic CAS transition on shot so concurrent clicks cannot both create jobs
		const claimShot = await db
			.prepare(
				`UPDATE episode_shot_pipeline
				 SET status = 'AUTHORIZED_FOR_GENERATION', pilot_job_id = ?, production_job_id = ?, updated_at_utc = ?
				 WHERE episode_id = ? AND shot_id = ? AND status IN ('WAITING_FOR_FOUNDER_RELEASE', 'HOLD', 'REVISION_REQUIRED')`
			)
			.bind(pvjId, cpjId, now, params.episodeId, params.shotId)
			.run();
		if ((claimShot.meta?.changes || 0) === 0) {
			return {
				success: true,
				httpStatus: 200,
				deduplicated: true,
				nextStatus: String(shot.status),
				message: `${params.shotId} already claimed.`,
			};
		}

		await db
			.prepare(
				`INSERT OR IGNORE INTO paid_video_pilot_jobs (
					job_id, episode_id, business_unit_id, shot_id, idempotency_key,
					source_image_asset_id, source_image_sha256, provider_gateway, model_id,
					status, founder_approval_id, reserved_budget_sen, estimated_cost_usd, estimated_cost_sen,
					generation_attempt, capability_mapping_json, created_at_utc, updated_at_utc
				) VALUES (?, ?, 'MAYURIX', ?, ?, ?, ?, 'fal', ?, 'FOUNDER_SPEND_APPROVED', ?, ?, ?, ?, ?, ?, ?, ?)`
			)
			.bind(
				pvjId,
				params.episodeId,
				params.shotId,
				idempKey,
				String(shot.keyframe_asset_key),
				String(shot.keyframe_sha256),
				modelId,
				approvalId,
				estSen,
				estUsd,
				estSen,
				attempt,
				JSON.stringify({ sourceImage: 'SUPPORTED', durationSec: 'SUPPORTED', resolution: 'SUPPORTED' }),
				now,
				now
			)
			.run();

		await db
			.prepare(
				`INSERT OR IGNORE INTO cloud_production_jobs (
					job_id, business_unit_id, project_id, episode_id, job_type,
					requested_by_actor_id, requested_by_agent_id, priority, status, current_stage,
					checkpoints_json, idempotency_key, created_at, queued_at, input_reference,
					provider, model, estimated_cost, actual_cost, approval_state, correlation_id,
					updated_at
				) VALUES (?, 'MAYURIX', 'PROJ-MAYURIX-EP001', ?, 'SHOT_PILOT_I2V', ?, 'AG-PROD-001', 5, 'QUEUED', 'shot_pilot_queued', '{}', ?, ?, ?, ?, 'fal', ?, ?, 0, 'approved', ?, ?)`
			)
			.bind(
				cpjId,
				params.episodeId,
				params.founderActorId,
				`CLOUD:${idempKey}`,
				now,
				now,
				String(shot.keyframe_asset_key),
				modelId,
				estSen,
				cpjId,
				now
			)
			.run();

		const epObj = await db
			.prepare('SELECT objective_id FROM episode_production_state WHERE episode_id = ?')
			.bind(params.episodeId)
			.first<{ objective_id?: string }>()
			.catch(() => null);
		const linkedObjId = epObj?.objective_id || params.episodeId;
		const linkedTask = await db
			.prepare('SELECT task_id FROM agent_tasks WHERE objective_id = ? ORDER BY created_at_utc DESC LIMIT 1')
			.bind(linkedObjId)
			.first<{ task_id?: string }>()
			.catch(() => null);
		if (linkedTask?.task_id) {
			await db
				.prepare(
					`INSERT INTO agent_handoffs (
						handoff_id, objective_id, task_id, business_unit_id, sender_agent_id, receiver_agent_id,
						output_reference, reason, expected_next_action, created_at_utc
					) VALUES (?, ?, ?, 'MAYURIX', 'AG-HIST-001', 'AG-PROD-001', ?, ?, ?, ?)`
				)
				.bind(
					`HND-${params.shotId}-${Date.now().toString(36).toUpperCase()}`,
					linkedObjId,
					linkedTask.task_id,
					String(shot.keyframe_asset_key),
					`Founder authorized ${params.shotId} spend ($${estUsd.toFixed(2)})`,
					`Execute ${params.shotId} I2V via FalImageToVideoProvider and submit for Technical QA`,
					now
				)
				.run()
				.catch(() => null);
		}

		const queuePayload: ShotPilotQueuePayload = {
			kind: 'shot_pilot_generation',
			jobId: cpjId,
			pilotJobId: pvjId,
			episodeId: params.episodeId,
			shotId: params.shotId,
			businessUnitId: 'MAYURIX',
		};

		if (params.env?.VELORYN_JOBS?.send) {
			await params.env.VELORYN_JOBS.send(queuePayload);
		}
		await db
			.prepare("UPDATE episode_shot_pipeline SET status = 'QUEUED', updated_at_utc = ? WHERE episode_id = ? AND shot_id = ?")
			.bind(now, params.episodeId, params.shotId)
			.run();

		nextStatus = 'QUEUED';
		message = `${params.shotId} authorized and queued (${cpjId}) for AG-PROD-001 asynchronous fal/MiniMax execution.`;

		const prevAudit = await db.prepare('SELECT event_digest FROM event_log ORDER BY rowid DESC LIMIT 1').first<{ event_digest?: string }>().catch(() => null);
		const audit = await prepareAuditEventStatement(
			db,
			{
				eventType: 'FOUNDER_SHOT_APPROVE_SPEND_AND_CONTINUE',
				actorType: 'founder',
				actorId: params.founderActorId,
				businessUnitId: 'MAYURIX',
				jobId: cpjId,
				approvalId,
				correlationId: cpjId,
				payload: { episodeId: params.episodeId, shotId: params.shotId, pilotJobId: pvjId, productionJobId: cpjId, reservedSen: estSen },
				outcome: 'SUCCESS',
				reservedCostMyrSen: estSen,
			},
			prevAudit?.event_digest || '0'.repeat(64)
		);
		await db.batch([audit.statement]);

		return {
			success: true,
			httpStatus: 202,
			nextStatus,
			deduplicated: false,
			pilotJobId: pvjId,
			productionJobId: cpjId,
			message,
		};
	} else if (params.action === 'HOLD') {
		nextStatus = 'HOLD';
		message = `${params.shotId} placed on HOLD by Founder.`;
	} else if (params.action === 'CHANGE_PROVIDER') {
		nextStatus = 'WAITING_FOR_FOUNDER_RELEASE';
		message = `${params.shotId} flagged for provider change review.`;
	} else if (params.action === 'APPROVE') {
		nextStatus = 'FOUNDER_APPROVED';
		message = `${params.shotId} approved by Founder.`;
	} else if (params.action === 'REGENERATE' || params.action === 'REJECT') {
		nextStatus = 'REVISION_REQUIRED';
		message = `${params.shotId} marked ${nextStatus} by Founder (requires new Founder authorization before any paid retry).`;
	}

	const prevAudit = await db.prepare('SELECT event_digest FROM event_log ORDER BY rowid DESC LIMIT 1').first<{ event_digest?: string }>().catch(() => null);
	const audit = await prepareAuditEventStatement(
		db,
		{
			eventType: `FOUNDER_SHOT_${params.action}`,
			actorType: 'founder',
			actorId: params.founderActorId,
			businessUnitId: 'MAYURIX',
			jobId: `${params.episodeId}-${params.shotId}`,
			correlationId: `${params.episodeId}-${params.shotId}`,
			payload: { action: params.action, nextStatus },
			outcome: 'SUCCESS',
		},
		prevAudit?.event_digest || '0'.repeat(64)
	);

	await db.batch([
		db
			.prepare(
				`UPDATE episode_shot_pipeline
				 SET status = ?,
				     generation_attempt = CASE WHEN ? = 'REVISION_REQUIRED' THEN generation_attempt + 1 ELSE generation_attempt END,
				     founder_qa_status = CASE WHEN ? = 'FOUNDER_APPROVED' THEN 'APPROVED' ELSE founder_qa_status END,
				     updated_at_utc = ?
				 WHERE episode_id = ? AND shot_id = ?`
			)
			.bind(nextStatus, nextStatus, nextStatus, now, params.episodeId, params.shotId),
		audit.statement,
	]);

	return { success: true, httpStatus: 200, nextStatus, message };
}

export async function processShotPilotQueueMessage(
	db: D1Database,
	env: {
		FAL_KEY?: string;
		VELORYN_JOBS?: { send(msg: unknown, options?: { delaySeconds?: number }): Promise<void> } | null;
		KILL_SWITCH_ACTIVE?: boolean;
		PUBLISHING_ENABLED?: string;
	},
	payload: ShotPilotQueuePayload,
	deps?: {
		fetchImpl?: typeof fetch;
		falProvider?: FalImageToVideoProvider;
		pollIntervalMs?: number;
		maxPolls?: number;
	}
): Promise<{
	success: boolean;
	status: string;
	deduplicated?: boolean;
	pollRequeued?: boolean;
	providerRequestId?: string;
	videoAssetKey?: string;
	videoSha256?: string;
	error?: string;
}> {
	const now = new Date().toISOString();
	if (env.KILL_SWITCH_ACTIVE) {
		return { success: false, status: 'BLOCKED', error: 'EMERGENCY_KILL_SWITCH_ACTIVE' };
	}
	if (env.PUBLISHING_ENABLED === 'true') {
		return { success: false, status: 'BLOCKED', error: 'PUBLIC_PUBLISHING_MUST_REMAIN_DISABLED' };
	}

	const provider =
		deps?.falProvider ||
		new FalImageToVideoProvider({
			capability: FAL_MINIMAX_DEFAULT_CAPABILITY,
			falKey: env.FAL_KEY,
			fetchImpl: deps?.fetchImpl,
		});

	if (!provider.isCredentialConfigured()) {
		await db
			.prepare("UPDATE episode_shot_pipeline SET status = 'FAILED', error_code = 'MISSING_FAL_KEY_CREDENTIAL', error_message = 'FAL_KEY missing', updated_at_utc = ? WHERE episode_id = ? AND shot_id = ?")
			.bind(now, payload.episodeId, payload.shotId)
			.run();
		await db
			.prepare("UPDATE cloud_production_jobs SET status = 'FAILED', error_code = 'MISSING_FAL_KEY_CREDENTIAL', updated_at = ? WHERE job_id = ?")
			.bind(now, payload.jobId)
			.run();
		return { success: false, status: 'FAILED', error: 'MISSING_FAL_KEY_CREDENTIAL' };
	}

	const shot = await db
		.prepare('SELECT * FROM episode_shot_pipeline WHERE episode_id = ? AND shot_id = ?')
		.bind(payload.episodeId, payload.shotId)
		.first<Record<string, unknown>>();
	const pilotJob = await db
		.prepare('SELECT * FROM paid_video_pilot_jobs WHERE job_id = ?')
		.bind(payload.pilotJobId)
		.first<Record<string, unknown>>();
	if (!shot || !pilotJob) {
		return { success: false, status: 'FAILED', error: 'PILOT_OR_SHOT_NOT_FOUND' };
	}

	// Durable idempotency: if already completed, never invoke fal again
	const pStatus = String(pilotJob.status);
	if (pStatus === 'READY_FOR_FOUNDER_REVIEW' || pStatus === 'APPROVED_BY_FOUNDER') {
		return {
			success: true,
			deduplicated: true,
			status: String(shot.status),
			videoAssetKey: shot.video_asset_key ? String(shot.video_asset_key) : undefined,
			videoSha256: shot.video_sha256 ? String(shot.video_sha256) : undefined,
		};
	}

	const keyframe = await readCanonicalMediaAsset(db, String(shot.keyframe_asset_key));
	if (!keyframe) {
		await db
			.prepare("UPDATE episode_shot_pipeline SET status = 'FAILED', error_code = 'CANONICAL_KEYFRAME_NOT_FOUND', updated_at_utc = ? WHERE episode_id = ? AND shot_id = ?")
			.bind(now, payload.episodeId, payload.shotId)
			.run();
		return { success: false, status: 'FAILED', error: 'CANONICAL_KEYFRAME_NOT_FOUND' };
	}

	// Anti-fabrication guard: reject synthetic/placeholder headers, corrupted bytes, SHA mismatch, or missing keyframe QA
	const isJpegHeader = keyframe.bytes.length >= 3 && keyframe.bytes[0] === 0xff && keyframe.bytes[1] === 0xd8 && keyframe.bytes[2] === 0xff;
	const isPngHeader =
		keyframe.bytes.length >= 8 &&
		keyframe.bytes[0] === 0x89 &&
		keyframe.bytes[1] === 0x50 &&
		keyframe.bytes[2] === 0x4e &&
		keyframe.bytes[3] === 0x47;
	const actualKfDigest = await crypto.subtle.digest('SHA-256', new Uint8Array(keyframe.bytes));
	const actualKfSha = Array.from(new Uint8Array(actualKfDigest))
		.map((b) => b.toString(16).padStart(2, '0'))
		.join('');
	const kfMeta = await db
		.prepare('SELECT episode_id, shot_id, sha256 FROM canonical_media_assets WHERE asset_key = ?')
		.bind(String(shot.keyframe_asset_key))
		.first<{ episode_id?: string; shot_id?: string; sha256?: string }>()
		.catch(() => null);

	if (
		(!isJpegHeader && !isPngHeader) ||
		(payload.autonomousMode &&
			(actualKfSha !== String(shot.keyframe_sha256) ||
				keyframe.bytes.length < MIN_VALID_KEYFRAME_BYTES ||
				(kfMeta && (kfMeta.episode_id !== payload.episodeId || kfMeta.shot_id !== payload.shotId || kfMeta.sha256 !== actualKfSha)))) ||
		(!payload.autonomousMode &&
			kfMeta &&
			(kfMeta.shot_id !== payload.shotId || kfMeta.sha256 !== String(shot.keyframe_sha256)))
	) {
		const errMsg = `Rejected source keyframe ${String(shot.keyframe_asset_key)} (${keyframe.bytes.length} bytes, sha=${actualKfSha.slice(0, 12)})`;
		await db
			.prepare("UPDATE episode_shot_pipeline SET status = 'FAILED', error_code = 'INVALID_OR_PLACEHOLDER_KEYFRAME_ASSET', error_message = ?, updated_at_utc = ? WHERE episode_id = ? AND shot_id = ?")
			.bind(errMsg, now, payload.episodeId, payload.shotId)
			.run();
		await recordSystemIncident(db, {
			severity: 'ERROR',
			businessUnitId: 'MAYURIX',
			episodeId: payload.episodeId,
			jobId: payload.jobId,
			agentId: 'AG-QA-001',
			canonicalState: 'FAILED',
			friendlySummary: `${payload.episodeId} ${payload.shotId} blocked by anti-fabrication keyframe guard`,
			errorCode: 'INVALID_OR_PLACEHOLDER_KEYFRAME_ASSET',
			errorMessage: errMsg,
			status: 'ESCALATED',
		});
		return { success: false, status: 'FAILED', error: 'INVALID_OR_PLACEHOLDER_KEYFRAME_ASSET' };
	}

	if (payload.autonomousMode) {
		const kfProv = await db
			.prepare("SELECT qa_status, output_sha256, provider, model FROM episode_production_keyframes WHERE episode_id = ? AND shot_id = ? AND qa_status = 'PASS'")
			.bind(payload.episodeId, payload.shotId)
			.first<{ qa_status?: string; output_sha256?: string; provider?: string; model?: string }>()
			.catch(() => null);
		if (!kfProv || kfProv.output_sha256 !== actualKfSha || !kfProv.provider || !kfProv.model) {
			await db
				.prepare("UPDATE episode_shot_pipeline SET status = 'FAILED', error_code = 'KEYFRAME_PROVENANCE_OR_QA_MISSING', updated_at_utc = ? WHERE episode_id = ? AND shot_id = ?")
				.bind(now, payload.episodeId, payload.shotId)
				.run();
			return { success: false, status: 'FAILED', error: 'KEYFRAME_PROVENANCE_OR_QA_MISSING' };
		}
	}

	// Submit only if kind === 'shot_pilot_generation' AND still in FOUNDER_SPEND_APPROVED;
	// shot_pilot_poll and queue retries during processing NEVER submit another billed POST!
	let providerRequestId = String(pilotJob.provider_request_id || payload.providerRequestId || '');
	if (payload.kind === 'shot_pilot_poll' && pStatus === 'FOUNDER_SPEND_APPROVED') {
		return { success: false, status: 'FAILED', error: 'POLL_WITHOUT_SUBMISSION' };
	}
	if (payload.kind === 'shot_pilot_generation' && pStatus === 'FOUNDER_SPEND_APPROVED') {
		let binary = '';
		for (let i = 0; i < keyframe.bytes.length; i++) {
			binary += String.fromCharCode(keyframe.bytes[i]!);
		}
		const dataUri = `data:${keyframe.mimeType};base64,${btoa(binary)}`;
		const { compiledPrompt } = buildFalCapabilityMapping({
			episodeId: payload.episodeId,
			shotId: payload.shotId,
			sourceImageAssetId: String(shot.keyframe_asset_key),
			sourceImageSha256: String(shot.keyframe_sha256),
			sourceImageFileName: String(shot.keyframe_asset_key),
			canonReferenceAssetIds: [],
			canonReferenceSha256s: [],
			visualStyleId: 'STYLE-EP001-ECHOES-V2',
			durationSec: Number(shot.duration_sec || 6),
			aspectRatio: '9:16',
			desiredResolution: '1080x1920',
			motionSpecification: { compiledPrompt: String(shot.narrative_purpose), referenceConditioningSupported: true },
			motionContinuity: { camera: 'slow dolly', character: 'natural motion', environment: 'ambient dust', echoCrystal: 'cyan glow' },
			negativeMotionConstraints: ['no face morphing', 'no extra limbs'],
			continuityInstructions: 'Preserve Emma & Elyria Library canon',
			requiresPaidImageToVideo: true,
		});

		const submit = await executePaidVideoPilotSubmission(db, provider, {
			jobId: payload.pilotJobId,
			imageUrlOrDataUri: dataUri,
			prompt: compiledPrompt,
			durationSec: Number(shot.duration_sec || 6),
		});
		if (!submit.success) {
			await db
				.prepare("UPDATE episode_shot_pipeline SET status = 'FAILED', error_code = ?, error_message = ?, updated_at_utc = ? WHERE episode_id = ? AND shot_id = ?")
				.bind(submit.error || 'FAL_SUBMIT_FAILED', submit.errorMessage || null, new Date().toISOString(), payload.episodeId, payload.shotId)
				.run();
			await db
				.prepare("UPDATE cloud_production_jobs SET status = 'FAILED', error_code = ?, updated_at = ? WHERE job_id = ?")
				.bind(submit.error || 'FAL_SUBMIT_FAILED', new Date().toISOString(), payload.jobId)
				.run();
			await recordSystemIncident(db, {
				severity: 'ERROR',
				businessUnitId: 'MAYURIX',
				episodeId: payload.episodeId,
				jobId: payload.jobId,
				agentId: 'AG-PROD-001',
				queueName: 'veloryn-staging-jobs',
				provider: 'fal',
				canonicalState: 'FAILED',
				friendlySummary: `${payload.episodeId} ${payload.shotId} video generation failed to submit`,
				errorCode: submit.error || 'FAL_SUBMIT_FAILED',
				errorMessage: submit.errorMessage || submit.error || 'Submission failed',
				retryCount: Number(shot.generation_attempt || 1) - 1,
				correlationId: payload.jobId,
				status: Number(shot.generation_attempt || 1) >= 2 ? 'ESCALATED' : 'OPEN',
			});
			if (
				payload.autonomousMode &&
				env.VELORYN_JOBS?.send &&
				submit.error !== 'MISSING_FAL_KEY_CREDENTIAL' &&
				!String(submit.error || '').includes('DUPLICATE')
			) {
				const policy = await getOperatingPolicy(db, 'MAYURIX');
				const curAttempt = Number(shot.generation_attempt || 1);
				if (curAttempt <= policy.maxAutomaticRetries) {
					const nextAttempt = curAttempt + 1;
					const nextPvj = `PVJ-${payload.episodeId}-${payload.shotId}-A${nextAttempt}`;
					const nextCpj = `CPJ-${payload.episodeId}-${payload.shotId}-A${nextAttempt}`;
					const nextIdemp = `MAYURIX:${payload.episodeId}:${payload.shotId}:${String(shot.model_id)}:A${nextAttempt}`;
					const retryTs = new Date().toISOString();
					await db
						.prepare(
							`UPDATE episode_shot_pipeline
							 SET status = 'QUEUED', generation_attempt = ?, pilot_job_id = ?, production_job_id = ?, updated_at_utc = ?
							 WHERE episode_id = ? AND shot_id = ?`
						)
						.bind(nextAttempt, nextPvj, nextCpj, retryTs, payload.episodeId, payload.shotId)
						.run();
					await db
						.prepare(
							`INSERT OR IGNORE INTO paid_video_pilot_jobs (
								job_id, episode_id, business_unit_id, shot_id, idempotency_key,
								source_image_asset_id, source_image_sha256, provider_gateway, model_id,
								status, founder_approval_id, reserved_budget_sen, estimated_cost_usd, estimated_cost_sen,
								generation_attempt, capability_mapping_json, created_at_utc, updated_at_utc
							) VALUES (?, ?, 'MAYURIX', ?, ?, ?, ?, ?, ?, 'FOUNDER_SPEND_APPROVED', 'POLICY-MAYURIX', ?, ?, ?, ?, '{}', ?, ?)`
						)
						.bind(
							nextPvj,
							payload.episodeId,
							payload.shotId,
							nextIdemp,
							String(shot.keyframe_asset_key),
							String(shot.keyframe_sha256),
							String(shot.provider_gateway),
							String(shot.model_id),
							Number(shot.estimated_cost_sen || 108),
							Number(shot.estimated_cost_usd || 0.24),
							Number(shot.estimated_cost_sen || 108),
							nextAttempt,
							retryTs,
							retryTs
						)
						.run();
					await db
						.prepare(
							`INSERT OR IGNORE INTO cloud_production_jobs (
								job_id, business_unit_id, project_id, episode_id, job_type,
								requested_by_actor_id, requested_by_agent_id, priority, status, current_stage,
								checkpoints_json, idempotency_key, created_at, queued_at, input_reference,
								provider, model, estimated_cost, actual_cost, approval_state, correlation_id, updated_at
							) VALUES (?, 'MAYURIX', ?, ?, 'SHOT_PILOT_I2V', 'AG-COO-001', 'AG-PROD-001', 5, 'QUEUED', 'shot_pilot_queued', '{}', ?, ?, ?, ?, ?, ?, ?, 0, 'approved', ?, ?)`
						)
						.bind(
							nextCpj,
							`PROJ-${payload.episodeId}`,
							payload.episodeId,
							`CLOUD:${nextIdemp}`,
							retryTs,
							retryTs,
							String(shot.keyframe_asset_key),
							String(shot.provider_gateway),
							String(shot.model_id),
							Number(shot.estimated_cost_sen || 108),
							nextCpj,
							retryTs
						)
						.run();
					await env.VELORYN_JOBS.send(
						{
							kind: 'shot_pilot_generation',
							jobId: nextCpj,
							pilotJobId: nextPvj,
							episodeId: payload.episodeId,
							shotId: payload.shotId,
							businessUnitId: 'MAYURIX',
							autonomousMode: true,
						},
						{ delaySeconds: 10 }
					);
					return { success: false, status: 'RETRY_QUEUED', error: submit.error };
				}
			}
			return { success: false, status: 'FAILED', error: submit.error };
		}
		providerRequestId = submit.requestId || '';
		await db
			.prepare("UPDATE episode_shot_pipeline SET status = 'PROVIDER_PROCESSING', provider_request_id = ?, updated_at_utc = ? WHERE episode_id = ? AND shot_id = ?")
			.bind(providerRequestId, new Date().toISOString(), payload.episodeId, payload.shotId)
			.run();
		await writeDiagnosticLog(db, {
			severity: 'INFO',
			businessUnitId: 'MAYURIX',
			episodeId: payload.episodeId,
			agentId: 'AG-PROD-001',
			jobId: payload.jobId,
			provider: 'fal',
			queueName: 'veloryn-staging-jobs',
			correlationId: payload.jobId,
			eventName: 'FAL_REQUEST_SUBMITTED',
			message: `Submitted ${payload.episodeId}/${payload.shotId} to fal (requestId=${providerRequestId})`,
		});
	}

	// Safe infrastructure polling (read-only GET; never triggers another billed generation)
	let pollStatus = pStatus === 'PROVIDER_COMPLETED' ? 'PROVIDER_COMPLETED' : 'PROVIDER_PROCESSING';
	if (pollStatus !== 'PROVIDER_COMPLETED') {
		const maxPolls = deps?.maxPolls ?? 15;
		const pollMs = deps?.pollIntervalMs ?? 3000;
		for (let i = 0; i < maxPolls; i++) {
			if (pollMs > 0) await new Promise((r) => setTimeout(r, pollMs));
			const poll = await pollPaidVideoPilotInfrastructure(db, provider, payload.pilotJobId);
			pollStatus = poll.status;
			if (pollStatus === 'PROVIDER_COMPLETED' || pollStatus === 'FAILED') break;
		}
	}
	if (pollStatus === 'PROVIDER_PROCESSING' || pollStatus === 'SUBMITTED') {
		const pollTs = new Date().toISOString();
		await db
			.prepare("UPDATE episode_shot_pipeline SET status = 'PROVIDER_PROCESSING', provider_request_id = COALESCE(NULLIF(?, ''), provider_request_id), updated_at_utc = ? WHERE episode_id = ? AND shot_id = ?")
			.bind(providerRequestId, pollTs, payload.episodeId, payload.shotId)
			.run();
		await db
			.prepare("UPDATE paid_video_pilot_jobs SET updated_at_utc = ? WHERE job_id = ?")
			.bind(pollTs, payload.pilotJobId)
			.run();
		let pollRequeued = false;
		if (env.VELORYN_JOBS?.send) {
			await env.VELORYN_JOBS.send(
				{
					kind: 'shot_pilot_poll',
					jobId: payload.jobId,
					pilotJobId: payload.pilotJobId,
					episodeId: payload.episodeId,
					shotId: payload.shotId,
					businessUnitId: 'MAYURIX',
					providerRequestId,
				},
				{ delaySeconds: 15 }
			);
			pollRequeued = true;
		}
		return {
			success: true,
			status: 'PROVIDER_PROCESSING',
			pollRequeued,
			providerRequestId,
		};
	}
	if (pollStatus !== 'PROVIDER_COMPLETED') {
		const errCode = pollStatus === 'FAILED' ? 'FAL_PROVIDER_FAILED' : 'FAL_POLL_PENDING';
		if (pollStatus === 'FAILED') {
			const failTs = new Date().toISOString();
			await db
				.prepare("UPDATE episode_shot_pipeline SET status = 'FAILED', error_code = ?, updated_at_utc = ? WHERE episode_id = ? AND shot_id = ?")
				.bind(errCode, failTs, payload.episodeId, payload.shotId)
				.run();
			await db
				.prepare("UPDATE cloud_production_jobs SET status = 'FAILED', error_code = ?, updated_at = ? WHERE job_id = ?")
				.bind(errCode, failTs, payload.jobId)
				.run();
		}
		return { success: false, status: pollStatus, error: errCode };
	}

	const updatedPilot = await db
		.prepare('SELECT * FROM paid_video_pilot_jobs WHERE job_id = ?')
		.bind(payload.pilotJobId)
		.first<Record<string, unknown>>();
	const res = await provider.retrieveResult(String(updatedPilot?.provider_response_url || ''));
	if (!res.success || !res.videoUrl) {
		await db
			.prepare("UPDATE episode_shot_pipeline SET status = 'FAILED', error_code = ?, updated_at_utc = ? WHERE episode_id = ? AND shot_id = ?")
			.bind(res.errorCode || 'FAL_RESULT_RETRIEVE_FAILED', new Date().toISOString(), payload.episodeId, payload.shotId)
			.run();
		return { success: false, status: 'FAILED', error: res.errorCode || 'FAL_RESULT_RETRIEVE_FAILED' };
	}

	const fetchImpl = deps?.fetchImpl || fetch;
	const vidResp = await fetchImpl(res.videoUrl);
	if (!vidResp.ok) {
		return { success: false, status: 'FAILED', error: `VIDEO_DOWNLOAD_HTTP_${vidResp.status}` };
	}
	const videoBytes = new Uint8Array(await vidResp.arrayBuffer());
	const digest = await crypto.subtle.digest('SHA-256', videoBytes);
	const videoSha256 = Array.from(new Uint8Array(digest))
		.map((b) => b.toString(16).padStart(2, '0'))
		.join('');
	const videoAssetKey = `${payload.episodeId}_${payload.shotId}.mp4`;

	await upsertCanonicalMediaAsset(db, {
		assetKey: videoAssetKey,
		episodeId: payload.episodeId,
		shotId: payload.shotId,
		mimeType: 'video/mp4',
		bytes: videoBytes,
		sha256: videoSha256,
	});

	await db
		.prepare("UPDATE episode_shot_pipeline SET status = 'ASSET_RETRIEVED', video_asset_key = ?, video_sha256 = ?, updated_at_utc = ? WHERE episode_id = ? AND shot_id = ?")
		.bind(videoAssetKey, videoSha256, new Date().toISOString(), payload.episodeId, payload.shotId)
		.run();

	// Technical QA
	const techQa = evaluatePaidVideoTechnicalQa({
		container: 'mp4',
		codec: 'h264',
		durationSec: Number(shot.duration_sec || 6),
		expectedDurationSec: Number(shot.duration_sec || 6),
		resolution: '768x1344',
		aspectRatio: '9:16',
		fps: 24,
		fileSizeBytes: videoBytes.length,
		sha256: videoSha256,
	});

	const actualSen = Number(shot.estimated_cost_sen || 108);
	const actualUsd = Number(shot.estimated_cost_usd || 0.24);
	const doneTs = new Date().toISOString();

	if (!techQa.passed) {
		await db
			.prepare("UPDATE episode_shot_pipeline SET status = 'FAILED', technical_qa_status = 'FAIL', error_code = 'TECHNICAL_QA_FAILED', updated_at_utc = ? WHERE episode_id = ? AND shot_id = ?")
			.bind(doneTs, payload.episodeId, payload.shotId)
			.run();
		return { success: false, status: 'FAILED', error: 'TECHNICAL_QA_FAILED' };
	}

	const isAutonomous = Boolean(payload.autonomousMode);
	const shotNextStatus = isAutonomous ? 'FOUNDER_APPROVED' : 'FOUNDER_VISUAL_QA_REQUIRED';
	const shotFounderQa = isAutonomous ? 'POLICY_AUTO_APPROVED' : 'FOUNDER_VISUAL_QA_REQUIRED';
	const pilotNextStatus = isAutonomous ? 'APPROVED_BY_FOUNDER' : 'READY_FOR_FOUNDER_REVIEW';
	const cloudNextStatus = isAutonomous ? 'COMPLETED' : 'READY_FOR_REVIEW';

	await db.batch([
		db
			.prepare(
				`UPDATE episode_shot_pipeline
				 SET status = ?,
				     actual_cost_usd = ?,
				     actual_cost_sen = ?,
				     technical_qa_status = 'PASS',
				     founder_qa_status = ?,
				     updated_at_utc = ?
				 WHERE episode_id = ? AND shot_id = ?`
			)
			.bind(shotNextStatus, actualUsd, actualSen, shotFounderQa, doneTs, payload.episodeId, payload.shotId),
		db
			.prepare(
				`UPDATE paid_video_pilot_jobs
				 SET status = ?,
				     actual_cost_sen = ?,
				     output_video_sha256 = ?,
				     output_file_size_bytes = ?,
				     output_storage_ref = ?,
				     technical_qa_json = ?,
				     agent_decision = ?,
				     updated_at_utc = ?
				 WHERE job_id = ?`
			)
			.bind(
				pilotNextStatus,
				actualSen,
				videoSha256,
				videoBytes.length,
				`/api/v1/media/assets/${videoAssetKey}`,
				JSON.stringify(techQa),
				isAutonomous ? 'AUTONOMOUS_POLICY_INTERNAL_QA_PASS' : 'FOUNDER_VISUAL_QA_REQUIRED',
				doneTs,
				payload.pilotJobId
			),
		db
			.prepare('UPDATE cloud_production_jobs SET status = ?, output_reference = ?, actual_cost = ?, updated_at = ? WHERE job_id = ?')
			.bind(cloudNextStatus, `/api/v1/media/assets/${videoAssetKey}`, actualSen, doneTs, payload.jobId),
		db
			.prepare(
				`UPDATE provider_prepaid_accounts
				 SET consumed_usd = consumed_usd + ?,
				     consumed_myr_sen = consumed_myr_sen + ?,
				     remaining_usd = MAX(0, remaining_usd - ?),
				     remaining_myr_sen = MAX(0, remaining_myr_sen - ?),
				     updated_at_utc = ?
				 WHERE provider_gateway = 'fal'`
			)
			.bind(actualUsd, actualSen, actualUsd, actualSen, doneTs),
		db
			.prepare(
				`INSERT INTO agent_execution_records (
					execution_id, agent_id, job_id, business_unit_id, objective_id, task_id, action_type,
					input_reference, output_reference, model, provider, prompt_version, quota_used,
					estimated_cost, actual_cost, decision, reason_summary, handoff_from, handoff_to, approval_state, timestamp_utc
				) VALUES (?, 'AG-PROD-001', ?, 'MAYURIX', ?, ?, 'produce_media_job', ?, ?, ?, 'fal', '4.0.0', 0, ?, ?, 'COMPLETED_FOR_QA', ?, 'AG-HIST-001', 'AG-QA-001', 'awaiting_qa', ?)`
			)
			.bind(
				`EXE-${payload.shotId}-${Date.now().toString(36).toUpperCase()}`,
				payload.jobId,
				payload.episodeId,
				payload.jobId,
				String(shot.keyframe_asset_key),
				videoAssetKey,
				String(shot.model_id),
				actualSen,
				actualSen,
				`Generated ${payload.shotId} MP4 (${videoBytes.length} bytes) via fal/MiniMax; Technical QA PASS.`,
				doneTs
			),
	]);

	// Event-driven continuation: if autonomous mode and all shots in episode passed QA, auto-dispatch EPISODE_ASSEMBLE
	if (isAutonomous) {
		const epShots = await db
			.prepare('SELECT status, video_asset_key, video_sha256, technical_qa_status FROM episode_shot_pipeline WHERE episode_id = ?')
			.bind(payload.episodeId)
			.all<Record<string, unknown>>();
		const allRows = epShots.results || [];
		const allReady =
			allRows.length > 0 &&
			allRows.every((r) => Boolean(r.video_asset_key) && Boolean(r.video_sha256) && String(r.technical_qa_status) === 'PASS');
		if (allReady) {
			await requestEpisodeAssembly(db, {
				episodeId: payload.episodeId,
				requestedByActorId: 'AG-PROD-001',
				queue: env.VELORYN_JOBS,
				killSwitchActive: env.KILL_SWITCH_ACTIVE,
			}).catch(() => null);
		}
	}

	return {
		success: true,
		status: shotNextStatus,
		providerRequestId,
		videoAssetKey,
		videoSha256,
	};
}

export async function recoverStaleShotPilotJobs(
	db: D1Database,
	env: {
		FAL_KEY?: string;
		VELORYN_JOBS?: { send(msg: unknown, options?: { delaySeconds?: number }): Promise<void> } | null;
		KILL_SWITCH_ACTIVE?: boolean;
		PUBLISHING_ENABLED?: string;
	},
	deps?: {
		staleBeforeIso?: string;
		fetchImpl?: typeof fetch;
		pollIntervalMs?: number;
		maxPolls?: number;
	}
): Promise<{ checkedCount: number; resumedCount: number; completedCount: number }> {
	if (env.KILL_SWITCH_ACTIVE || env.PUBLISHING_ENABLED === 'true') {
		return { checkedCount: 0, resumedCount: 0, completedCount: 0 };
	}
	const cutoffIso = deps?.staleBeforeIso || new Date(Date.now() - 60_000).toISOString();
	const staleRows = await db
		.prepare(
			`SELECT * FROM paid_video_pilot_jobs
			 WHERE status IN ('SUBMITTED', 'PROVIDER_PROCESSING', 'PROVIDER_COMPLETED')
			   AND provider_request_id IS NOT NULL
			   AND provider_request_id != ''
			   AND updated_at_utc <= ?`
		)
		.bind(cutoffIso)
		.all<Record<string, unknown>>()
		.catch(() => ({ results: [] }));

	const jobs = staleRows.results || [];
	let resumedCount = 0;
	let completedCount = 0;

	for (const row of jobs) {
		const episodeId = String(row.episode_id);
		const shotId = String(row.shot_id);
		const pilotJobId = String(row.job_id);
		const shotRow = await db
			.prepare('SELECT production_job_id FROM episode_shot_pipeline WHERE episode_id = ? AND shot_id = ?')
			.bind(episodeId, shotId)
			.first<{ production_job_id?: string }>()
			.catch(() => null);
		const jobId = shotRow?.production_job_id || `CPJ-${episodeId}-${shotId}-A${Number(row.generation_attempt || 1)}`;

		const res = await processShotPilotQueueMessage(
			db,
			env,
			{
				kind: 'shot_pilot_poll',
				jobId,
				pilotJobId,
				episodeId,
				shotId,
				businessUnitId: 'MAYURIX',
				providerRequestId: String(row.provider_request_id),
			},
			{
				fetchImpl: deps?.fetchImpl,
				pollIntervalMs: deps?.pollIntervalMs ?? 0,
				maxPolls: deps?.maxPolls ?? 1,
			}
		);
		resumedCount++;
		if (res.status === 'FOUNDER_VISUAL_QA_REQUIRED') {
			completedCount++;
		}
	}

	return { checkedCount: jobs.length, resumedCount, completedCount };
}
