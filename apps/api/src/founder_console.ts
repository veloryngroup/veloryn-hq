/**
 * Veloryn Group — MVP-4 Founder Operating Console Runtime
 *
 * Connects existing D1 operational state (objectives, tasks, handoffs, executions,
 * escalations, episodes, shots, fal prepaid credit vs consumption, and canonical media)
 * into a unified Founder operating control surface.
 */

import { type D1Database, prepareAuditEventStatement } from './db.js';
import { HARD_CAPITAL_CEILING_SEN } from './cinematic_engine.js';
import { FAL_MINIMAX_DEFAULT_CAPABILITY } from './fal_video_provider.js';
import { AGENT_REGISTRY } from './agent_workforce_runtime.js';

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
		prepaidRows,
		objRows,
		taskRows,
		handoffRows,
		execRows,
		escRows,
		auditRows,
	] = await Promise.all([
		db.prepare('SELECT * FROM episode_production_state ORDER BY updated_at_utc DESC LIMIT 10').all<Record<string, unknown>>().catch(() => ({ results: [] })),
		db.prepare('SELECT * FROM episode_shot_pipeline ORDER BY episode_id ASC, shot_id ASC').all<Record<string, unknown>>().catch(() => ({ results: [] })),
		db.prepare('SELECT * FROM provider_prepaid_accounts ORDER BY updated_at_utc DESC').all<Record<string, unknown>>().catch(() => ({ results: [] })),
		db.prepare('SELECT * FROM company_objectives ORDER BY created_at_utc DESC LIMIT 20').all<Record<string, unknown>>().catch(() => ({ results: [] })),
		db.prepare('SELECT * FROM agent_tasks ORDER BY created_at_utc DESC LIMIT 40').all<Record<string, unknown>>().catch(() => ({ results: [] })),
		db.prepare('SELECT * FROM agent_handoffs ORDER BY created_at_utc DESC LIMIT 30').all<Record<string, unknown>>().catch(() => ({ results: [] })),
		db.prepare('SELECT * FROM agent_execution_records ORDER BY timestamp_utc DESC LIMIT 40').all<Record<string, unknown>>().catch(() => ({ results: [] })),
		db.prepare('SELECT * FROM founder_escalations ORDER BY created_at_utc DESC LIMIT 20').all<Record<string, unknown>>().catch(() => ({ results: [] })),
		db.prepare('SELECT event_type, actor_id, business_unit_id, outcome, timestamp_utc FROM audit_events ORDER BY id DESC LIMIT 15').all<Record<string, unknown>>().catch(() => ({ results: [] })),
	]);

	const episodes = epRows.results || [];
	const shots = shotRows.results || [];
	const prepaidAccounts = prepaidRows.results || [];
	const objectives = objRows.results || [];
	const tasks = taskRows.results || [];
	const handoffs = handoffRows.results || [];
	const executions = execRows.results || [];
	const escalations = escRows.results || [];

	const activeEpisode = episodes[0] || null;
	const epShots = activeEpisode
		? shots.filter((s) => String(s.episode_id) === String(activeEpisode.episode_id))
		: [];
	const nextWaitingShot = epShots.find((s) => String(s.status) === 'WAITING_FOR_FOUNDER_RELEASE') || null;
	const falAccount = prepaidAccounts.find((p) => String(p.provider_gateway) === 'fal') || null;

	const committedMyrSen = prepaidAccounts.reduce((acc, p) => acc + Number(p.committed_myr_sen || 0), 0);
	const consumedMyrSen = prepaidAccounts.reduce((acc, p) => acc + Number(p.consumed_myr_sen || 0), 0);
	const remainingProviderMyrSen = prepaidAccounts.reduce((acc, p) => acc + Number(p.remaining_myr_sen || 0), 0);
	const unallocatedCapitalSen = Math.max(0, HARD_CAPITAL_CEILING_SEN - committedMyrSen);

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

	return {
		roadmapStage: 'MVP-4 CONTROLLED ACCEPTANCE',
		mvpOperational: false,
		publishingEnabled: env.PUBLISHING_ENABLED === 'true',
		killSwitchActive: Boolean(env.KILL_SWITCH_ACTIVE),
		g6Status: 'FROZEN',
		companyPulse: {
			whatVelorynIsDoing: activeEpisode
				? `Producing ${String(activeEpisode.episode_id)} ("${String(activeEpisode.title)}") — SH-01 approved; SH-02 awaiting Founder release.`
				: 'Idle — submit a Founder Objective to dispatch Veloryn AI Workforce.',
			requiresAttentionCount: (nextWaitingShot ? 1 : 0) + escalations.filter((e) => String(e.status) === 'FOUNDER_DECISION_REQUIRED').length,
			blockers: [
				...(nextWaitingShot ? [`${String(nextWaitingShot.shot_id)} waiting for Founder spend & release`] : []),
				'SKANDORA_REAL_PRODUCT_INPUT_REQUIRED (awaiting Founder Shopee/Lazada product URL & affiliate link)',
				'VOICE_CAPABILITY_REVIEW_REQUIRED',
			],
			nextAction: nextWaitingShot
				? `Review and authorize ${String(nextWaitingShot.shot_id)} ($${Number(nextWaitingShot.estimated_cost_usd).toFixed(2)} / RM${(Number(nextWaitingShot.estimated_cost_sen) / 100).toFixed(2)}) or press Continue Production.`
				: 'Submit objective or review completed media.',
		},
		businessUnits: {
			mayurix: {
				activeEpisodeId: activeEpisode ? String(activeEpisode.episode_id) : null,
				title: activeEpisode ? String(activeEpisode.title) : null,
				objective: activeEpisode ? String(activeEpisode.founder_objective) : null,
				currentStage: activeEpisode ? String(activeEpisode.current_stage) : 'IDLE',
				progressPct: activeEpisode ? Number(activeEpisode.progress_pct || 0) : 0,
				responsibleAgent: activeEpisode ? String(activeEpisode.responsible_agent_id) : 'AG-COO-001',
				lastCompletedActivity: activeEpisode ? String(activeEpisode.last_completed_activity) : null,
				nextActivity: activeEpisode ? String(activeEpisode.next_activity) : null,
				blockers: activeEpisode ? JSON.parse(String(activeEpisode.blockers_json || '[]')) : [],
				provider: activeEpisode ? String(activeEpisode.provider_gateway) : 'fal',
				model: activeEpisode ? String(activeEpisode.model_id) : FAL_MINIMAX_DEFAULT_CAPABILITY.modelId,
				productionCostUsd: falAccount ? Number(falAccount.consumed_usd || 0) : 0,
				productionCostMyrSen: consumedMyrSen,
				distributionReadiness: activeEpisode ? String(activeEpisode.distribution_readiness) : 'NOT_STARTED',
				latestMediaUrl: epShots.find((s) => s.video_asset_key)?.video_asset_key
					? `/api/v1/media/assets/${String(epShots.find((s) => s.video_asset_key)?.video_asset_key)}`
					: null,
			},
			skandora: {
				status: 'SKANDORA_REAL_PRODUCT_INPUT_REQUIRED',
				founderInputRequired:
					'Provide one real Shopee Malaysia or Lazada Malaysia product URL, visible price/seller snapshot, and your generated affiliate link/SubID. Veloryn will not fabricate product data.',
			},
		},
		episodeDetail: activeEpisode
			? {
					episodeId: String(activeEpisode.episode_id),
					title: String(activeEpisode.title),
					workflowStages: JSON.parse(String(activeEpisode.workflow_stages_json || '[]')),
					story: activeEpisode.story_json ? JSON.parse(String(activeEpisode.story_json)) : null,
					script: activeEpisode.script_json ? JSON.parse(String(activeEpisode.script_json)) : null,
					canonSummary: activeEpisode.canon_summary_json ? JSON.parse(String(activeEpisode.canon_summary_json)) : null,
					voiceState: String(activeEpisode.voice_state),
					assemblyState: String(activeEpisode.assembly_state),
					shots: epShots,
			  }
			: null,
		approvalInbox: [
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
		finance: {
			companyCapitalCeilingSen: HARD_CAPITAL_CEILING_SEN,
			committedPrepaidMyrSen: committedMyrSen,
			actualConsumedMyrSen: consumedMyrSen,
			remainingProviderMyrSen: remainingProviderMyrSen,
			activeReservationsSen: 0,
			unallocatedCompanyCapitalSen: unallocatedCapitalSen,
			prepaidAccounts,
		},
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

export async function handleFounderEpisodeShotAction(
	db: D1Database,
	params: {
		episodeId: string;
		shotId: string;
		action: 'APPROVE_SPEND_AND_CONTINUE' | 'HOLD' | 'CHANGE_PROVIDER' | 'APPROVE' | 'REGENERATE' | 'REJECT';
		founderActorId: string;
	}
): Promise<{ success: boolean; httpStatus: number; nextStatus?: string; message?: string; error?: string }> {
	const shot = await db
		.prepare('SELECT * FROM episode_shot_pipeline WHERE episode_id = ? AND shot_id = ?')
		.bind(params.episodeId, params.shotId)
		.first<Record<string, unknown>>();
	if (!shot) return { success: false, httpStatus: 404, error: `SHOT_NOT_FOUND: ${params.episodeId}/${params.shotId}` };

	const now = new Date().toISOString();
	let nextStatus = String(shot.status);
	let message = '';

	if (params.action === 'APPROVE_SPEND_AND_CONTINUE') {
		nextStatus = 'AUTHORIZED_FOR_GENERATION';
		message = `${params.shotId} authorized for fal/MiniMax generation by Founder (${params.founderActorId}). External API not invoked automatically during console integration.`;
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
		message = `${params.shotId} marked ${nextStatus} by Founder.`;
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
			.prepare('UPDATE episode_shot_pipeline SET status = ?, updated_at_utc = ? WHERE episode_id = ? AND shot_id = ?')
			.bind(nextStatus, now, params.episodeId, params.shotId),
		audit.statement,
	]);

	return { success: true, httpStatus: 200, nextStatus, message };
}
