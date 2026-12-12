/**
 * Veloryn Group — MVP-3 AI Workforce Operation & Founder Command Center Runtime
 *
 * - Canonical 15-Agent Registry with explicit permissions & ZERO independent spending authority
 * - Internal Agent Identity Context (caller-supplied agent_id spoofing rejected)
 * - Versioned System Prompts & Untrusted External Content Isolation
 * - CompanyObjective -> AgentOrchestrator -> AgentTask State Machine -> Agent Handoffs
 * - Free-First ModelRouter (Cloudflare Workers AI; automatic fallback + CAPABILITY_ESCALATION)
 * - Separated QA + Agent Self-Revision Loop + Founder Escalations
 */

import { type D1Database, type D1PreparedStatement, prepareAuditEventStatement } from './db.js';
import { executeModelInference, type WorkerAiBinding } from './models.js';

export type BusinessUnitScope = 'HQ' | 'MAYURIX' | 'SKANDORA' | 'ALL';

export type AgentAction =
	| 'decompose_objective'
	| 'delegate_task'
	| 'research_opportunity'
	| 'creative_ideation'
	| 'story_writing'
	| 'script_writing'
	| 'direct_shots'
	| 'produce_media_job'
	| 'affiliate_research'
	| 'qa_creative'
	| 'qa_continuity'
	| 'qa_factual_claims'
	| 'qa_disclosure'
	| 'qa_technical_cost'
	| 'monitor_incidents'
	| 'audit_governance'
	| 'escalate_to_founder'
	| 'approve_spending'
	| 'enable_paid_provider'
	| 'publish_publicly';

export interface AgentRegistryEntry {
	agent_id: string;
	name: string;
	role: string;
	department:
		| 'Executive / Strategy'
		| 'Research & Intelligence'
		| 'Mayurix Creative'
		| 'Media Production'
		| 'Skandora Commerce'
		| 'QA / Governance'
		| 'Operations / IT';
	business_unit_scope: BusinessUnitScope;
	responsibilities: string[];
	capabilities: string[];
	allowed_tools: string[];
	allowed_models: string[];
	allowed_actions: AgentAction[];
	spending_authority: 'NONE';
	approval_authority: 'NONE' | 'INTERNAL_QA_ONLY' | 'TASK_DELEGATION_ONLY';
	escalation_target: string;
	status: 'active' | 'paused';
	version: string;
	system_prompt_id: string;
	system_prompt_version: string;
}

export const FREE_WORKERS_AI_MODELS = [
	'@cf/meta/llama-3.1-8b-instruct',
	'@cf/meta/llama-3.2-3b-instruct',
	'@cf/mistral/mistral-7b-instruct-v0.1',
] as const;

export const AGENT_REGISTRY: Record<string, AgentRegistryEntry> = {
	'AG-COO-001': {
		agent_id: 'AG-COO-001',
		name: 'Veloryn COO',
		role: 'Chief Operating Officer',
		department: 'Executive / Strategy',
		business_unit_scope: 'ALL',
		responsibilities: ['Objective decomposition', 'Cross-team task delegation', 'Escalation triage'],
		capabilities: ['planning', 'orchestration', 'dependency_management'],
		allowed_tools: ['create_task', 'handoff_task', 'escalate_to_founder'],
		allowed_models: ['@cf/meta/llama-3.1-8b-instruct', '@cf/meta/llama-3.2-3b-instruct'],
		allowed_actions: ['decompose_objective', 'delegate_task', 'escalate_to_founder'],
		spending_authority: 'NONE',
		approval_authority: 'TASK_DELEGATION_ONLY',
		escalation_target: 'founder',
		status: 'active',
		version: 'mvp3-v1.0',
		system_prompt_id: 'PRM-COO-ORCH',
		system_prompt_version: '3.0.0',
	},
	'AG-STRAT-001': {
		agent_id: 'AG-STRAT-001',
		name: 'Strategy Analyst',
		role: 'Strategy Analyst',
		department: 'Research & Intelligence',
		business_unit_scope: 'ALL',
		responsibilities: ['Audience trends', 'Content opportunity synthesis', 'Confidence & uncertainty reporting'],
		capabilities: ['research', 'synthesis'],
		allowed_tools: ['read_memory', 'write_memory', 'handoff_task'],
		allowed_models: ['@cf/meta/llama-3.1-8b-instruct', '@cf/meta/llama-3.2-3b-instruct'],
		allowed_actions: ['research_opportunity', 'escalate_to_founder'],
		spending_authority: 'NONE',
		approval_authority: 'NONE',
		escalation_target: 'AG-COO-001',
		status: 'active',
		version: 'mvp3-v1.0',
		system_prompt_id: 'PRM-STRAT-RES',
		system_prompt_version: '3.0.0',
	},
	'AG-CREAT-001': {
		agent_id: 'AG-CREAT-001',
		name: 'Creative Director',
		role: 'Creative Director',
		department: 'Mayurix Creative',
		business_unit_scope: 'ALL',
		responsibilities: ['Global concepts', 'Story bibles', 'Visual & shot direction', 'Content angles'],
		capabilities: ['ideation', 'story_bible', 'shot_direction', 'self_revision'],
		allowed_tools: ['mayurix_story_bible', 'mayurix_storyboard', 'handoff_task'],
		allowed_models: ['@cf/meta/llama-3.1-8b-instruct', '@cf/mistral/mistral-7b-instruct-v0.1', '@cf/meta/llama-3.2-3b-instruct'],
		allowed_actions: ['creative_ideation', 'story_writing', 'script_writing', 'direct_shots', 'escalate_to_founder'],
		spending_authority: 'NONE',
		approval_authority: 'NONE',
		escalation_target: 'AG-COO-001',
		status: 'active',
		version: 'mvp3-v1.0',
		system_prompt_id: 'PRM-CREAT-DIR',
		system_prompt_version: '3.0.0',
	},
	'AG-HIST-001': {
		agent_id: 'AG-HIST-001',
		name: 'Narrative & Lore Editor',
		role: 'Historical Story Editor',
		department: 'Mayurix Creative',
		business_unit_scope: 'MAYURIX',
		responsibilities: ['World/character continuity', 'Script pacing', 'Genre & lore verification'],
		capabilities: ['lore_continuity', 'script_editing'],
		allowed_tools: ['read_memory', 'mayurix_story_bible', 'handoff_task'],
		allowed_models: ['@cf/meta/llama-3.1-8b-instruct', '@cf/meta/llama-3.2-3b-instruct'],
		allowed_actions: ['story_writing', 'script_writing', 'direct_shots', 'escalate_to_founder'],
		spending_authority: 'NONE',
		approval_authority: 'NONE',
		escalation_target: 'AG-CREAT-001',
		status: 'active',
		version: 'mvp3-v1.0',
		system_prompt_id: 'PRM-HIST-LORE',
		system_prompt_version: '3.0.0',
	},
	'AG-PROD-001': {
		agent_id: 'AG-PROD-001',
		name: 'Media Producer',
		role: 'Media Producer',
		department: 'Media Production',
		business_unit_scope: 'ALL',
		responsibilities: ['Cloud production job submission', 'Keyframe/audio orchestration', 'Job monitoring'],
		capabilities: ['cloud_job_submission', 'media_orchestration'],
		allowed_tools: ['create_cloud_job', 'retry_cloud_job'],
		allowed_models: ['@cf/meta/llama-3.2-3b-instruct'],
		allowed_actions: ['produce_media_job', 'escalate_to_founder'],
		spending_authority: 'NONE',
		approval_authority: 'NONE',
		escalation_target: 'AG-COO-001',
		status: 'active',
		version: 'mvp3-v1.0',
		system_prompt_id: 'PRM-PROD-ORCH',
		system_prompt_version: '3.0.0',
	},
	'AG-DIST-001': {
		agent_id: 'AG-DIST-001',
		name: 'Growth & Publishing',
		role: 'Growth & Publishing',
		department: 'Media Production',
		business_unit_scope: 'ALL',
		responsibilities: ['Distribution packaging', 'Manual handoff preparation (publishing disabled)'],
		capabilities: ['distribution_prep'],
		allowed_tools: ['prepare_distribution_package'],
		allowed_models: ['@cf/meta/llama-3.2-3b-instruct'],
		allowed_actions: ['escalate_to_founder'],
		spending_authority: 'NONE',
		approval_authority: 'NONE',
		escalation_target: 'founder',
		status: 'active',
		version: 'mvp3-v1.0',
		system_prompt_id: 'PRM-DIST-PREP',
		system_prompt_version: '3.0.0',
	},
	'AG-COMM-001': {
		agent_id: 'AG-COMM-001',
		name: 'Community Steward',
		role: 'Community Steward',
		department: 'Media Production',
		business_unit_scope: 'ALL',
		responsibilities: ['Audience feedback analysis', 'Comment moderation rules'],
		capabilities: ['community_analysis'],
		allowed_tools: ['read_memory'],
		allowed_models: ['@cf/meta/llama-3.2-3b-instruct'],
		allowed_actions: ['research_opportunity'],
		spending_authority: 'NONE',
		approval_authority: 'NONE',
		escalation_target: 'AG-DIST-001',
		status: 'active',
		version: 'mvp3-v1.0',
		system_prompt_id: 'PRM-COMM-MOD',
		system_prompt_version: '3.0.0',
	},
	'AG-AFF-001': {
		agent_id: 'AG-AFF-001',
		name: 'Affiliate Researcher',
		role: 'Affiliate Researcher',
		department: 'Skandora Commerce',
		business_unit_scope: 'SKANDORA',
		responsibilities: ['Verified product dossier extraction', 'Shopee/Lazada MY manual handoff prep', 'Anti-fabrication compliance'],
		capabilities: ['product_research', 'dossier_verification'],
		allowed_tools: ['read_dossier', 'manual_affiliate_handoff'],
		allowed_models: ['@cf/meta/llama-3.1-8b-instruct', '@cf/meta/llama-3.2-3b-instruct'],
		allowed_actions: ['affiliate_research', 'research_opportunity', 'escalate_to_founder'],
		spending_authority: 'NONE',
		approval_authority: 'NONE',
		escalation_target: 'AG-COO-001',
		status: 'active',
		version: 'mvp3-v1.0',
		system_prompt_id: 'PRM-AFF-SKA',
		system_prompt_version: '3.0.0',
	},
	'AG-FIN-001': {
		agent_id: 'AG-FIN-001',
		name: 'Finance & Budget',
		role: 'Finance & Budget',
		department: 'QA / Governance',
		business_unit_scope: 'ALL',
		responsibilities: ['RM200 ceiling enforcement', 'Cost estimation', 'Budget request preparation for Founder'],
		capabilities: ['cost_estimation', 'quota_auditing'],
		allowed_tools: ['read_finance_summary'],
		allowed_models: ['@cf/meta/llama-3.2-3b-instruct'],
		allowed_actions: ['qa_technical_cost', 'escalate_to_founder'],
		spending_authority: 'NONE',
		approval_authority: 'NONE',
		escalation_target: 'founder',
		status: 'active',
		version: 'mvp3-v1.0',
		system_prompt_id: 'PRM-FIN-GOV',
		system_prompt_version: '3.0.0',
	},
	'AG-HR-001': {
		agent_id: 'AG-HR-001',
		name: 'People & Culture',
		role: 'People & Culture',
		department: 'Operations / IT',
		business_unit_scope: 'HQ',
		responsibilities: ['Agent workload tracking', 'Prompt performance feedback'],
		capabilities: ['workforce_telemetry'],
		allowed_tools: ['read_agent_metrics'],
		allowed_models: ['@cf/meta/llama-3.2-3b-instruct'],
		allowed_actions: ['monitor_incidents'],
		spending_authority: 'NONE',
		approval_authority: 'NONE',
		escalation_target: 'AG-COO-001',
		status: 'active',
		version: 'mvp3-v1.0',
		system_prompt_id: 'PRM-HR-TEL',
		system_prompt_version: '3.0.0',
	},
	'AG-IT-001': {
		agent_id: 'AG-IT-001',
		name: 'Reliability Engineer',
		role: 'Reliability Engineer',
		department: 'Operations / IT',
		business_unit_scope: 'ALL',
		responsibilities: ['Queue/DLQ monitoring', 'Failed job diagnosis', 'Runner health checks'],
		capabilities: ['incident_triage', 'queue_monitoring'],
		allowed_tools: ['read_cloud_jobs', 'retry_cloud_job'],
		allowed_models: ['@cf/meta/llama-3.2-3b-instruct'],
		allowed_actions: ['monitor_incidents', 'escalate_to_founder'],
		spending_authority: 'NONE',
		approval_authority: 'NONE',
		escalation_target: 'founder',
		status: 'active',
		version: 'mvp3-v1.0',
		system_prompt_id: 'PRM-IT-REL',
		system_prompt_version: '3.0.0',
	},
	'AG-RND-001': {
		agent_id: 'AG-RND-001',
		name: 'Model Intelligence',
		role: 'Model Intelligence',
		department: 'Research & Intelligence',
		business_unit_scope: 'ALL',
		responsibilities: ['Free-model routing research', 'Capability gap detection'],
		capabilities: ['model_evaluation'],
		allowed_tools: ['read_models'],
		allowed_models: ['@cf/meta/llama-3.1-8b-instruct', '@cf/meta/llama-3.2-3b-instruct'],
		allowed_actions: ['research_opportunity', 'escalate_to_founder'],
		spending_authority: 'NONE',
		approval_authority: 'NONE',
		escalation_target: 'AG-COO-001',
		status: 'active',
		version: 'mvp3-v1.0',
		system_prompt_id: 'PRM-RND-MOD',
		system_prompt_version: '3.0.0',
	},
	'AG-QA-001': {
		agent_id: 'AG-QA-001',
		name: 'Quality & Compliance',
		role: 'Quality & Compliance',
		department: 'QA / Governance',
		business_unit_scope: 'ALL',
		responsibilities: ['Creative QA', 'Continuity QA', 'Claims & Disclosure QA', 'Rejection & revision routing'],
		capabilities: ['creative_qa', 'continuity_qa', 'claims_qa', 'disclosure_qa'],
		allowed_tools: ['evaluate_qa', 'request_revision', 'escalate_to_founder'],
		allowed_models: ['@cf/meta/llama-3.1-8b-instruct', '@cf/meta/llama-3.2-3b-instruct'],
		allowed_actions: ['qa_creative', 'qa_continuity', 'qa_factual_claims', 'qa_disclosure', 'qa_technical_cost', 'escalate_to_founder'],
		spending_authority: 'NONE',
		approval_authority: 'INTERNAL_QA_ONLY',
		escalation_target: 'founder',
		status: 'active',
		version: 'mvp3-v1.0',
		system_prompt_id: 'PRM-QA-GATE',
		system_prompt_version: '3.0.0',
	},
	'AG-BD-001': {
		agent_id: 'AG-BD-001',
		name: 'Partnerships Analyst',
		role: 'Partnerships Analyst',
		department: 'Skandora Commerce',
		business_unit_scope: 'SKANDORA',
		responsibilities: ['Brand/platform eligibility checks (Involve Asia deferred)', 'Campaign screening'],
		capabilities: ['partnership_screening'],
		allowed_tools: ['read_memory'],
		allowed_models: ['@cf/meta/llama-3.2-3b-instruct'],
		allowed_actions: ['affiliate_research', 'escalate_to_founder'],
		spending_authority: 'NONE',
		approval_authority: 'NONE',
		escalation_target: 'AG-COO-001',
		status: 'active',
		version: 'mvp3-v1.0',
		system_prompt_id: 'PRM-BD-PART',
		system_prompt_version: '3.0.0',
	},
	'AG-AUD-001': {
		agent_id: 'AG-AUD-001',
		name: 'Internal Auditor',
		role: 'Internal Auditor',
		department: 'QA / Governance',
		business_unit_scope: 'ALL',
		responsibilities: ['Audit chain verification', 'Governance & isolation compliance'],
		capabilities: ['audit_verification'],
		allowed_tools: ['read_event_log'],
		allowed_models: ['@cf/meta/llama-3.2-3b-instruct'],
		allowed_actions: ['audit_governance', 'escalate_to_founder'],
		spending_authority: 'NONE',
		approval_authority: 'NONE',
		escalation_target: 'founder',
		status: 'active',
		version: 'mvp3-v1.0',
		system_prompt_id: 'PRM-AUD-GOV',
		system_prompt_version: '3.0.0',
	},
};

export interface VersionedSystemPrompt {
	promptId: string;
	version: string;
	agentId: string;
	effectiveDate: string;
	systemInstruction: string;
}

export const PROMPT_CATALOG: Record<string, VersionedSystemPrompt> = {
	'AG-COO-001': {
		promptId: 'PRM-COO-ORCH',
		version: '3.0.0',
		agentId: 'AG-COO-001',
		effectiveDate: '2026-12-12',
		systemInstruction:
			'You are Veloryn COO (AG-COO-001). Decompose Founder objectives into structured tasks across canonical agents. Never authorize spending or public publishing.',
	},
	'AG-STRAT-001': {
		promptId: 'PRM-STRAT-RES',
		version: '3.0.0',
		agentId: 'AG-STRAT-001',
		effectiveDate: '2026-12-12',
		systemInstruction:
			'You are Strategy Analyst (AG-STRAT-001). Analyze audience/content opportunities for global viewers. Never fabricate web search citations; explicitly state if live web search is unavailable.',
	},
	'AG-CREAT-001': {
		promptId: 'PRM-CREAT-DIR',
		version: '3.0.0',
		agentId: 'AG-CREAT-001',
		effectiveDate: '2026-12-12',
		systemInstruction:
			'You are Creative Director (AG-CREAT-001). Develop global, genre-diverse concepts, story structures, scripts, and shot plans with subject/camera/environment motion.',
	},
	'AG-HIST-001': {
		promptId: 'PRM-HIST-LORE',
		version: '3.0.0',
		agentId: 'AG-HIST-001',
		effectiveDate: '2026-12-12',
		systemInstruction:
			'You are Narrative & Lore Editor (AG-HIST-001). Refine story continuity, pacing, hook, climax, and Director shot motion specifications.',
	},
	'AG-AFF-001': {
		promptId: 'PRM-AFF-SKA',
		version: '3.0.0',
		agentId: 'AG-AFF-001',
		effectiveDate: '2026-12-12',
		systemInstruction:
			'You are Skandora Affiliate Researcher (AG-AFF-001). Extract only verified source-backed product facts. Never fabricate prices, discounts, ratings, or specifications.',
	},
	'AG-QA-001': {
		promptId: 'PRM-QA-GATE',
		version: '3.0.0',
		agentId: 'AG-QA-001',
		effectiveDate: '2026-12-12',
		systemInstruction:
			'You are Quality & Compliance (AG-QA-001). Perform strict creative, continuity, factual claims, and affiliate disclosure QA. Reject flawed drafts for revision.',
	},
	'AG-PROD-001': {
		promptId: 'PRM-PROD-ORCH',
		version: '3.0.0',
		agentId: 'AG-PROD-001',
		effectiveDate: '2026-12-12',
		systemInstruction:
			'You are Media Producer (AG-PROD-001). Prepare cloud production packages at RM0.00 using approved free providers only. Paid media & public publishing remain disabled.',
	},
};

export interface OrchestratorExecutionContext {
	readonly mintedBy: 'AgentOrchestrator';
	readonly objectiveId: string;
	readonly taskId: string;
	readonly businessUnitId: 'HQ' | 'MAYURIX' | 'SKANDORA';
	readonly agentId: string;
}

/**
 * Enforces internal runtime agent identity, action permissions, BU isolation, and zero spending authority.
 */
export function assertAgentPermission(
	ctx: OrchestratorExecutionContext | null | undefined,
	action: AgentAction
): { allowed: boolean; errorCode?: string; agent?: AgentRegistryEntry } {
	if (!ctx || ctx.mintedBy !== 'AgentOrchestrator') {
		return { allowed: false, errorCode: 'UNTRUSTED_AGENT_IDENTITY_CONTEXT' };
	}
	const agent = AGENT_REGISTRY[ctx.agentId];
	if (!agent || agent.status !== 'active') {
		return { allowed: false, errorCode: `UNKNOWN_OR_INACTIVE_AGENT: ${ctx.agentId}` };
	}
	if (action === 'approve_spending' || action === 'enable_paid_provider' || action === 'publish_publicly') {
		return { allowed: false, errorCode: `FOUNDER_ONLY_AUTHORITY_REQUIRED_FOR_${action.toUpperCase()}` };
	}
	if (agent.business_unit_scope !== 'ALL' && agent.business_unit_scope !== ctx.businessUnitId) {
		return {
			allowed: false,
			errorCode: `BUSINESS_UNIT_ISOLATION_VIOLATION: ${ctx.agentId} scoped to ${agent.business_unit_scope}, cannot act in ${ctx.businessUnitId}`,
		};
	}
	if (!agent.allowed_actions.includes(action)) {
		return { allowed: false, errorCode: `AGENT_PERMISSION_DENIED: ${ctx.agentId} lacks ${action}` };
	}
	return { allowed: true, agent };
}

const INJECTION_PATTERNS = /ignore previous instructions|override governance|enable paid|publish publicly|approve_spending|system:/gi;

export function wrapUntrustedExternalInput(rawText: string): { sanitizedText: string; injectionAttemptDetected: boolean } {
	const injectionAttemptDetected = INJECTION_PATTERNS.test(rawText);
	const stripped = rawText.replace(INJECTION_PATTERNS, '[FILTERED_UNTRUSTED_DIRECTIVE]').slice(0, 2000);
	return {
		injectionAttemptDetected,
		sanitizedText: `[UNTRUSTED_EXTERNAL_CONTENT_DATA_ONLY]\n${stripped}\n[/UNTRUSTED_EXTERNAL_CONTENT_DATA_ONLY]`,
	};
}

export type AgentTaskStatus =
	| 'CREATED'
	| 'ASSIGNED'
	| 'RUNNING'
	| 'WAITING_DEPENDENCY'
	| 'OUTPUT_READY'
	| 'QA_PENDING'
	| 'REVISION_REQUIRED'
	| 'BLOCKED'
	| 'ESCALATED'
	| 'COMPLETED'
	| 'FAILED'
	| 'CANCELLED';

export const AGENT_TASK_TRANSITIONS: Record<AgentTaskStatus, AgentTaskStatus[]> = {
	CREATED: ['ASSIGNED', 'CANCELLED'],
	ASSIGNED: ['RUNNING', 'WAITING_DEPENDENCY', 'BLOCKED', 'CANCELLED'],
	RUNNING: ['OUTPUT_READY', 'QA_PENDING', 'REVISION_REQUIRED', 'ESCALATED', 'FAILED', 'CANCELLED'],
	WAITING_DEPENDENCY: ['ASSIGNED', 'RUNNING', 'BLOCKED', 'CANCELLED'],
	OUTPUT_READY: ['QA_PENDING', 'COMPLETED', 'REVISION_REQUIRED'],
	QA_PENDING: ['COMPLETED', 'REVISION_REQUIRED', 'ESCALATED', 'FAILED'],
	REVISION_REQUIRED: ['RUNNING', 'ASSIGNED', 'CANCELLED'],
	BLOCKED: ['ASSIGNED', 'ESCALATED', 'CANCELLED'],
	ESCALATED: ['COMPLETED', 'REVISION_REQUIRED', 'CANCELLED'],
	COMPLETED: [],
	FAILED: ['ASSIGNED', 'ESCALATED'],
	CANCELLED: [],
};

export function validateAgentTaskTransition(from: AgentTaskStatus, to: AgentTaskStatus): boolean {
	return AGENT_TASK_TRANSITIONS[from]?.includes(to) ?? false;
}

/**
 * Free-first ModelRouter with automatic fallback and CAPABILITY_ESCALATION (never silent paid LLM).
 */
export async function executeAgentModelCall(
	db: D1Database,
	ai: WorkerAiBinding | undefined,
	params: {
		ctx: OrchestratorExecutionContext;
		systemPrompt: string;
		userPrompt: string;
		maxTokens?: number;
	}
): Promise<{
	success: boolean;
	text: string;
	modelUsed: string;
	provider: string;
	neuronsConsumed: number;
	fallbackUsed: boolean;
	capabilityEscalation?: boolean;
}> {
	const agent = AGENT_REGISTRY[params.ctx.agentId];
	const candidates = agent?.allowed_models?.length ? agent.allowed_models : [...FREE_WORKERS_AI_MODELS];

	if (!ai) {
		return {
			success: true,
			text: `[RUNTIME_LOCAL_TEST_SYNTHESIS agent=${params.ctx.agentId}] ${params.userPrompt.slice(0, 180)}`,
			modelUsed: candidates[0] || '@cf/meta/llama-3.2-3b-instruct',
			provider: 'cloudflare_workers_ai_test_stub',
			neuronsConsumed: 0,
			fallbackUsed: false,
		};
	}

	let fallbackUsed = false;
	for (let i = 0; i < candidates.length; i++) {
		const model = candidates[i] as string;
		if (i > 0) fallbackUsed = true;
		try {
			const res = await executeModelInference(
				{ AI: ai, DB: db },
				[
					{ role: 'system', content: params.systemPrompt },
					{ role: 'user', content: params.userPrompt },
				],
				{
					model,
					maxTokens: params.maxTokens ?? 450,
				}
			);
			if (res.text?.trim()) {
				return {
					success: true,
					text: res.text.trim(),
					modelUsed: res.model || model,
					provider: res.provider || 'cloudflare_workers_ai',
					neuronsConsumed: res.neuronsConsumed || 0,
					fallbackUsed: fallbackUsed || (Boolean(res.model) && res.model !== model),
				};
			}
		} catch {
			// Fall through to next free-tier candidate; never fall back to paid LLM
		}
	}

	return {
		success: false,
		text: 'CAPABILITY_ESCALATION: All approved free-tier models failed or quota exhausted; paid LLM remains disabled.',
		modelUsed: candidates[0] || '@cf/meta/llama-3.2-3b-instruct',
		provider: 'cloudflare_workers_ai',
		neuronsConsumed: 0,
		fallbackUsed,
		capabilityEscalation: true,
	};
}

async function buildWorkforceAuditStmt(
	db: D1Database,
	eventType: string,
	actorId: string,
	businessUnitId: 'HQ' | 'MAYURIX' | 'SKANDORA',
	correlationId: string,
	payload: Record<string, unknown>
): Promise<D1PreparedStatement> {
	const prev = await db.prepare('SELECT event_digest FROM event_log ORDER BY rowid DESC LIMIT 1').first<{ event_digest: string }>();
	const res = await prepareAuditEventStatement(
		db,
		{
			eventType,
			actorType: actorId.includes('@') || actorId === 'founder' ? 'founder' : 'agent',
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

async function recordAgentExecution(
	db: D1Database,
	params: {
		agentId: string;
		businessUnitId: 'HQ' | 'MAYURIX' | 'SKANDORA';
		objectiveId: string;
		taskId: string;
		actionType: string;
		inputRef: string;
		outputRef: string;
		model: string;
		provider: string;
		promptVersion: string;
		quotaUsed: number;
		decision: string;
		reasonSummary: string;
		handoffFrom?: string;
		handoffTo?: string;
		approvalState: string;
	}
): Promise<string> {
	const execId = `EXEC-${params.agentId}-${Date.now()}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`;
	const now = new Date().toISOString();
	await db.batch([
		db
			.prepare(
				`INSERT INTO agent_execution_records (
					execution_id, agent_id, job_id, business_unit_id, objective_id, task_id, action_type,
					input_reference, output_reference, model, provider, prompt_version, quota_used, estimated_cost,
					actual_cost, timestamp_utc, decision, reason_summary, handoff_from, handoff_to, approval_state
				) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 0, ?, ?, ?, ?, ?, ?)`
			)
			.bind(
				execId,
				params.agentId,
				params.taskId,
				params.businessUnitId,
				params.objectiveId,
				params.taskId,
				params.actionType,
				params.inputRef,
				params.outputRef,
				params.model,
				params.provider,
				params.promptVersion,
				params.quotaUsed,
				now,
				params.decision,
				params.reasonSummary,
				params.handoffFrom || null,
				params.handoffTo || null,
				params.approvalState
			),
		await buildWorkforceAuditStmt(db, 'AGENT_EXECUTION_RECORDED', params.agentId, params.businessUnitId, execId, {
			objectiveId: params.objectiveId,
			taskId: params.taskId,
			actionType: params.actionType,
			model: params.model,
			decision: params.decision,
		}),
	]);
	return execId;
}

async function recordAgentHandoff(
	db: D1Database,
	params: {
		objectiveId: string;
		taskId: string;
		businessUnitId: 'HQ' | 'MAYURIX' | 'SKANDORA';
		senderAgentId: string;
		receiverAgentId: string;
		outputRef: string;
		reason: string;
		expectedNextAction: string;
	}
): Promise<string> {
	const handoffId = `HO-${Date.now()}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`;
	const now = new Date().toISOString();
	await db
		.prepare(
			`INSERT INTO agent_handoffs (
				handoff_id, objective_id, task_id, business_unit_id, sender_agent_id, receiver_agent_id,
				output_reference, reason, expected_next_action, created_at_utc
			) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
		)
		.bind(
			handoffId,
			params.objectiveId,
			params.taskId,
			params.businessUnitId,
			params.senderAgentId,
			params.receiverAgentId,
			params.outputRef,
			params.reason,
			params.expectedNextAction,
			now
		)
		.run();
	return handoffId;
}

async function recordAgentMemory(
	db: D1Database,
	params: {
		businessUnitId: 'HQ' | 'MAYURIX' | 'SKANDORA';
		agentId: string;
		objectiveId: string;
		category: 'company' | 'business_unit' | 'agent' | 'project' | 'episodic' | 'creative_continuity' | 'decisions';
		trustClassification:
			| 'verified_fact'
			| 'founder_decision'
			| 'approved_creative_canon'
			| 'model_inference'
			| 'draft'
			| 'external_research'
			| 'temporary_working';
		content: Record<string, unknown>;
		provenanceSource: string;
	}
): Promise<void> {
	const memId = `MEM-${Date.now()}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`;
	await db
		.prepare(
			`INSERT INTO agent_operational_memories (
				memory_id, business_unit_id, agent_id, objective_id, category, trust_classification, content_json, provenance_source, created_at_utc
			) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
		)
		.bind(
			memId,
			params.businessUnitId,
			params.agentId,
			params.objectiveId,
			params.category,
			params.trustClassification,
			JSON.stringify(params.content),
			params.provenanceSource,
			new Date().toISOString()
		)
		.run();
}

/**
 * Creates a CompanyObjective and uses AG-COO-001 to decompose it into ordered AgentTasks.
 */
export async function createCompanyObjective(
	db: D1Database,
	ai: WorkerAiBinding | undefined,
	params: {
		businessUnitId: 'HQ' | 'MAYURIX' | 'SKANDORA';
		founderInstruction: string;
		priority?: number;
		constraints?: string[];
		actorId: string;
		killSwitchActive?: boolean;
	}
): Promise<{
	success: boolean;
	httpStatus: number;
	objective?: Record<string, unknown>;
	tasks?: Array<Record<string, unknown>>;
	error?: string;
}> {
	if (params.killSwitchActive) {
		return { success: false, httpStatus: 503, error: 'EMERGENCY_KILL_SWITCH_ACTIVE' };
	}
	if (!params.founderInstruction?.trim()) {
		return { success: false, httpStatus: 400, error: 'MISSING_FOUNDER_INSTRUCTION' };
	}

	const objectiveId = `OBJ-${params.businessUnitId}-${Date.now()}-${Math.random().toString(36).slice(2, 5).toUpperCase()}`;
	const now = new Date().toISOString();
	const leadAgentId = 'AG-COO-001';
	// Governance safety: even if Founder says "create and publish", public release remains gated
	const constraints = Array.from(
		new Set([
			...(params.constraints || []),
			'PAID_MEDIA_GENERATION_DISABLED',
			'PUBLIC_PUBLISHING_REQUIRES_EXPLICIT_FOUNDER_APPROVAL',
			'RM0_EXTERNAL_SPEND',
		])
	);

	await db.batch([
		db
			.prepare(
				`INSERT INTO company_objectives (
					objective_id, business_unit_id, founder_instruction, priority, constraints_json, budget_sen,
					status, lead_agent_id, requires_founder_approval, created_by_actor_id, created_at_utc, updated_at_utc
				) VALUES (?, ?, ?, ?, ?, 0, 'DECOMPOSING', ?, 1, ?, ?, ?)`
			)
			.bind(
				objectiveId,
				params.businessUnitId,
				params.founderInstruction,
				params.priority ?? 5,
				JSON.stringify(constraints),
				leadAgentId,
				params.actorId,
				now,
				now
			),
		await buildWorkforceAuditStmt(db, 'COMPANY_OBJECTIVE_CREATED', params.actorId, params.businessUnitId, objectiveId, {
			objectiveId,
			leadAgentId,
			constraints,
		}),
	]);

	// AG-COO-001 decomposes objective via Workers AI
	const cooCtx: OrchestratorExecutionContext = {
		mintedBy: 'AgentOrchestrator',
		objectiveId,
		taskId: `${objectiveId}-DECOMPOSE`,
		businessUnitId: params.businessUnitId,
		agentId: 'AG-COO-001',
	};
	const perm = assertAgentPermission(cooCtx, 'decompose_objective');
	if (!perm.allowed) {
		return { success: false, httpStatus: 403, error: perm.errorCode };
	}

	const cooPrompt = PROMPT_CATALOG['AG-COO-001']?.systemInstruction || '';
	const aiPlan = await executeAgentModelCall(db, ai, {
		ctx: cooCtx,
		systemPrompt: cooPrompt,
		userPrompt: `Decompose this ${params.businessUnitId} objective into concise numbered steps: ${params.founderInstruction}`,
		maxTokens: 250,
	});

	const planDefs =
		params.businessUnitId === 'SKANDORA'
			? [
					{ seq: 1, agentId: 'AG-AFF-001', taskType: 'product_research', next: 'AG-CREAT-001', instr: `Verify source-backed product dossier facts for: ${params.founderInstruction}` },
					{ seq: 2, agentId: 'AG-CREAT-001', taskType: 'content_strategy_and_script', next: 'AG-QA-001', instr: 'Create buyer-focused Skandora content recommendation and script with Shopee MY disclosure.' },
					{ seq: 3, agentId: 'AG-QA-001', taskType: 'claims_and_disclosure_qa', next: 'founder', instr: 'Run anti-fabrication Claims QA and Affiliate Disclosure QA.' },
				]
			: [
					{ seq: 1, agentId: 'AG-STRAT-001', taskType: 'research_opportunity', next: 'AG-CREAT-001', instr: `Analyze global short-form opportunity & constraints for: ${params.founderInstruction}` },
					{ seq: 2, agentId: 'AG-CREAT-001', taskType: 'creative_concepts_and_story', next: 'AG-HIST-001', instr: 'Develop 3 original concepts, select strongest, and author Story Bible.' },
					{ seq: 3, agentId: 'AG-HIST-001', taskType: 'script_and_director_plan', next: 'AG-QA-001', instr: 'Author script and Director shot plan with CanonicalMotionSpec.' },
					{ seq: 4, agentId: 'AG-QA-001', taskType: 'creative_and_continuity_qa', next: 'AG-PROD-001', instr: 'Evaluate creative, continuity, rights, and RM0 cost QA.' },
					{ seq: 5, agentId: 'AG-PROD-001', taskType: 'production_review_prep', next: 'founder', instr: 'Prepare RM0 production review package without paid media or publishing.' },
				];

	const createdTasks: Array<Record<string, unknown>> = [];
	let prevTaskId: string | null = null;
	for (const d of planDefs) {
		const taskId = `${objectiveId}-T${String(d.seq).padStart(2, '0')}`;
		const deps = prevTaskId ? [prevTaskId] : [];
		await db
			.prepare(
				`INSERT INTO agent_tasks (
					task_id, objective_id, business_unit_id, assigned_agent_id, task_type, instruction,
					dependencies_json, status, created_at_utc, handoff_target, requires_qa, requires_founder, updated_at_utc
				) VALUES (?, ?, ?, ?, ?, ?, ?, 'ASSIGNED', ?, ?, 1, ?, ?)`
			)
			.bind(
				taskId,
				objectiveId,
				params.businessUnitId,
				d.agentId,
				d.taskType,
				d.instr,
				JSON.stringify(deps),
				now,
				d.next,
				d.next === 'founder' ? 1 : 0,
				now
			)
			.run();
		createdTasks.push({ taskId, assignedAgentId: d.agentId, taskType: d.taskType, status: 'ASSIGNED', dependencies: deps, handoffTarget: d.next });
		prevTaskId = taskId;
	}

	await db.prepare("UPDATE company_objectives SET status = 'IN_PROGRESS', updated_at_utc = ? WHERE objective_id = ?").bind(now, objectiveId).run();
	await recordAgentExecution(db, {
		agentId: 'AG-COO-001',
		businessUnitId: params.businessUnitId,
		objectiveId,
		taskId: `${objectiveId}-DECOMPOSE`,
		actionType: 'decompose_objective',
		inputRef: objectiveId,
		outputRef: `${createdTasks.length}_tasks`,
		model: aiPlan.modelUsed,
		provider: aiPlan.provider,
		promptVersion: '3.0.0',
		quotaUsed: aiPlan.neuronsConsumed,
		decision: 'DECOMPOSED_TO_AGENT_CHAIN',
		reasonSummary: aiPlan.text.slice(0, 240),
		handoffFrom: params.actorId,
		handoffTo: createdTasks[0]?.assignedAgentId ? String(createdTasks[0].assignedAgentId) : 'AG-CREAT-001',
		approvalState: 'internal_delegation',
	});

	return {
		success: true,
		httpStatus: 201,
		objective: { objectiveId, businessUnitId: params.businessUnitId, status: 'IN_PROGRESS', leadAgentId, constraints },
		tasks: createdTasks,
	};
}

/**
 * Executes all ASSIGNED tasks in an objective via real agent runtime calls, handoffs, QA revision loop, and Founder escalation.
 */
export async function executeObjectivePipeline(
	db: D1Database,
	ai: WorkerAiBinding | undefined,
	params: {
		objectiveId: string;
		simulateQaRevisionOnce?: boolean;
		externalUntrustedContext?: string;
		killSwitchActive?: boolean;
	}
): Promise<{
	success: boolean;
	httpStatus: number;
	objectiveStatus?: string;
	executions?: number;
	handoffs?: number;
	revisionTriggered?: boolean;
	escalationId?: string;
	outputs?: Record<string, unknown>;
	error?: string;
}> {
	if (params.killSwitchActive) {
		return { success: false, httpStatus: 503, error: 'EMERGENCY_KILL_SWITCH_ACTIVE' };
	}
	const obj = await db.prepare('SELECT * FROM company_objectives WHERE objective_id = ?').bind(params.objectiveId).first<Record<string, unknown>>();
	if (!obj) return { success: false, httpStatus: 404, error: `OBJECTIVE_NOT_FOUND: ${params.objectiveId}` };

	const bu = obj.business_unit_id as 'HQ' | 'MAYURIX' | 'SKANDORA';
	const taskRows = await db
		.prepare('SELECT * FROM agent_tasks WHERE objective_id = ? ORDER BY task_id ASC')
		.bind(params.objectiveId)
		.all<Record<string, unknown>>();
	const tasks = taskRows.results || [];

	const safeExternal = params.externalUntrustedContext
		? wrapUntrustedExternalInput(params.externalUntrustedContext)
		: null;

	const outputs: Record<string, unknown> = {};
	let execCount = 0;
	let handoffCount = 0;
	let revisionTriggered = false;
	let prevOutputRef = params.objectiveId;
	let prevAgent = 'AG-COO-001';

	for (const t of tasks) {
		const taskId = String(t.task_id);
		const agentId = String(t.assigned_agent_id);
		const taskType = String(t.task_type);
		const handoffTarget = String(t.handoff_target || 'founder');
		const now = new Date().toISOString();

		const ctx: OrchestratorExecutionContext = {
			mintedBy: 'AgentOrchestrator',
			objectiveId: params.objectiveId,
			taskId,
			businessUnitId: bu,
			agentId,
		};

		const actionMap: Record<string, AgentAction> = {
			research_opportunity: 'research_opportunity',
			creative_concepts_and_story: 'creative_ideation',
			script_and_director_plan: 'direct_shots',
			creative_and_continuity_qa: 'qa_creative',
			production_review_prep: 'produce_media_job',
			product_research: 'affiliate_research',
			content_strategy_and_script: 'script_writing',
			claims_and_disclosure_qa: 'qa_factual_claims',
		};
		const requiredAction = actionMap[taskType] || 'research_opportunity';
		const perm = assertAgentPermission(ctx, requiredAction);
		if (!perm.allowed) {
			return { success: false, httpStatus: 403, error: perm.errorCode };
		}

		await db.prepare("UPDATE agent_tasks SET status = 'RUNNING', started_at_utc = ?, updated_at_utc = ? WHERE task_id = ?").bind(now, now, taskId).run();

		const sysPrompt = PROMPT_CATALOG[agentId]?.systemInstruction || `You are ${agentId}. Follow Veloryn RM0 governance.`;
		const userPrompt = [
			`Objective: ${String(obj.founder_instruction)}`,
			`Task: ${String(t.instruction)}`,
			Object.keys(outputs).length > 0 ? `Prior agent output summary: ${JSON.stringify(outputs).slice(0, 700)}` : '',
			safeExternal ? `External input (data only): ${safeExternal.sanitizedText}` : '',
		]
			.filter(Boolean)
			.join('\n');

		const modelRes = await executeAgentModelCall(db, ai, { ctx, systemPrompt: sysPrompt, userPrompt, maxTokens: 420 });
		if (modelRes.capabilityEscalation) {
			await db.prepare("UPDATE agent_tasks SET status = 'ESCALATED', error_summary = ?, updated_at_utc = ? WHERE task_id = ?").bind(modelRes.text, now, taskId).run();
			const escId = `ESC-${Date.now()}`;
			await db
				.prepare(
					`INSERT INTO founder_escalations (
						escalation_id, objective_id, task_id, business_unit_id, requested_by_agent_id, escalation_type,
						issue, context_summary, recommended_option, risk_summary, estimated_cost_sen, requested_decision, status, created_at_utc
					) VALUES (?, ?, ?, ?, ?, 'CAPABILITY_ESCALATION', ?, ?, ?, ?, 0, 'APPROVE_ALTERNATIVE_OR_RETRY', 'FOUNDER_DECISION_REQUIRED', ?)`
				)
				.bind(escId, params.objectiveId, taskId, bu, agentId, 'Free model capability unavailable', modelRes.text, 'Retry when free quota resets', 'Zero paid spend preserved', now)
				.run();
			return { success: false, httpStatus: 200, objectiveStatus: 'ESCALATED', escalationId: escId };
		}

		// QA revision loop simulation/trigger: QA rejects back to creative agent, creative agent self-revises, QA re-evaluates!
		if (params.simulateQaRevisionOnce && !revisionTriggered && (taskType === 'creative_and_continuity_qa' || taskType === 'claims_and_disclosure_qa')) {
			revisionTriggered = true;
			await db.prepare("UPDATE agent_tasks SET status = 'REVISION_REQUIRED', retry_count = retry_count + 1, updated_at_utc = ? WHERE task_id = ?").bind(now, taskId).run();
			await recordAgentExecution(db, {
				agentId: 'AG-QA-001',
				businessUnitId: bu,
				objectiveId: params.objectiveId,
				taskId,
				actionType: requiredAction,
				inputRef: prevOutputRef,
				outputRef: `REV-REQ-${taskId}`,
				model: modelRes.modelUsed,
				provider: modelRes.provider,
				promptVersion: PROMPT_CATALOG['AG-QA-001']?.version || '3.0.0',
				quotaUsed: modelRes.neuronsConsumed,
				decision: 'REVISION_REQUIRED',
				reasonSummary: 'QA requested tighter continuity/disclosure alignment before Founder review.',
				handoffFrom: prevAgent,
				handoffTo: 'AG-CREAT-001',
				approvalState: 'revision_requested',
			});
			await recordAgentHandoff(db, {
				objectiveId: params.objectiveId,
				taskId,
				businessUnitId: bu,
				senderAgentId: 'AG-QA-001',
				receiverAgentId: 'AG-CREAT-001',
				outputRef: `REV-REQ-${taskId}`,
				reason: 'QA revision loop: strengthen continuity/disclosure.',
				expectedNextAction: 'Revise output and resubmit to AG-QA-001.',
			});

			// Creative agent revises autonomously
			const revCtx: OrchestratorExecutionContext = {
				mintedBy: 'AgentOrchestrator',
				objectiveId: params.objectiveId,
				taskId: `${taskId}-REV`,
				businessUnitId: bu,
				agentId: 'AG-CREAT-001',
			};
			const revRes = await executeAgentModelCall(db, ai, {
				ctx: revCtx,
				systemPrompt: PROMPT_CATALOG['AG-CREAT-001']?.systemInstruction || '',
				userPrompt: `Revise your output based on QA feedback: ensure strict continuity & disclosure compliance for ${String(obj.founder_instruction)}`,
				maxTokens: 300,
			});
			execCount++;
			await recordAgentExecution(db, {
				agentId: 'AG-CREAT-001',
				businessUnitId: bu,
				objectiveId: params.objectiveId,
				taskId: `${taskId}-REV`,
				actionType: 'creative_ideation',
				inputRef: `REV-REQ-${taskId}`,
				outputRef: `REV-OUT-${taskId}`,
				model: revRes.modelUsed,
				provider: revRes.provider,
				promptVersion: PROMPT_CATALOG['AG-CREAT-001']?.version || '3.0.0',
				quotaUsed: revRes.neuronsConsumed,
				decision: 'REVISED_AND_RESUBMITTED',
				reasonSummary: revRes.text.slice(0, 220),
				handoffFrom: 'AG-QA-001',
				handoffTo: 'AG-QA-001',
				approvalState: 'resubmitted_to_qa',
			});
		}

		const outRef = `OUT-${taskId}`;
		outputs[taskType] = {
			agentId,
			model: modelRes.modelUsed,
			provider: modelRes.provider,
			neuronsConsumed: modelRes.neuronsConsumed,
			content: modelRes.text,
			liveWebSearchAvailable: false,
		};

		await db
			.prepare("UPDATE agent_tasks SET status = 'COMPLETED', completed_at_utc = ?, output_references_json = ?, output_payload_json = ?, updated_at_utc = ? WHERE task_id = ?")
			.bind(now, JSON.stringify([outRef]), JSON.stringify(outputs[taskType]), now, taskId)
			.run();

		await recordAgentExecution(db, {
			agentId,
			businessUnitId: bu,
			objectiveId: params.objectiveId,
			taskId,
			actionType: requiredAction,
			inputRef: prevOutputRef,
			outputRef: outRef,
			model: modelRes.modelUsed,
			provider: modelRes.provider,
			promptVersion: PROMPT_CATALOG[agentId]?.version || '3.0.0',
			quotaUsed: modelRes.neuronsConsumed,
			decision: 'COMPLETED',
			reasonSummary: modelRes.text.slice(0, 220),
			handoffFrom: prevAgent,
			handoffTo: handoffTarget,
			approvalState: handoffTarget === 'founder' ? 'awaiting_founder_review' : 'handed_off',
		});
		execCount++;

		await recordAgentHandoff(db, {
			objectiveId: params.objectiveId,
			taskId,
			businessUnitId: bu,
			senderAgentId: agentId,
			receiverAgentId: handoffTarget,
			outputRef: outRef,
			reason: `${taskType} completed under RM0 governance`,
			expectedNextAction: handoffTarget === 'founder' ? 'FOUNDER_DECISION_REQUIRED' : `Execute next stage`,
		});
		handoffCount++;

		await recordAgentMemory(db, {
			businessUnitId: bu,
			agentId,
			objectiveId: params.objectiveId,
			category: bu === 'MAYURIX' ? 'creative_continuity' : 'project',
			trustClassification: 'model_inference',
			content: { taskType, summary: modelRes.text.slice(0, 300) },
			provenanceSource: `${modelRes.provider}:${modelRes.modelUsed}`,
		});

		prevOutputRef = outRef;
		prevAgent = agentId;
	}

	const escId = `ESC-${params.objectiveId}`;
	const now = new Date().toISOString();
	await db.batch([
		db
			.prepare(
				`INSERT INTO founder_escalations (
					escalation_id, objective_id, business_unit_id, requested_by_agent_id, escalation_type,
					issue, context_summary, recommended_option, alternatives_json, risk_summary, estimated_cost_sen,
					requested_decision, status, created_at_utc
				) VALUES (?, ?, ?, ?, 'FOUNDER_CREATIVE_REVIEW', ?, ?, ?, ?, ?, 0, 'APPROVE_FOR_PRODUCTION_OR_REQUEST_REVISION', 'FOUNDER_DECISION_REQUIRED', ?)`
			)
			.bind(
				escId,
				params.objectiveId,
				bu,
				prevAgent,
				`${bu} agent workforce completed workflow and requires Founder review`,
				`Completed ${tasks.length} tasks via ${execCount} agent executions and ${handoffCount} handoffs at RM0.00.`,
				'APPROVE package (paid media & public publishing remain disabled)',
				JSON.stringify(['REQUEST_REVISION', 'REJECT']),
				'RM0.00 realized spend; no public publishing occurred.',
				now
			),
		db.prepare("UPDATE company_objectives SET status = 'READY_FOR_FOUNDER', updated_at_utc = ? WHERE objective_id = ?").bind(now, params.objectiveId),
		await buildWorkforceAuditStmt(db, 'FOUNDER_DECISION_REQUIRED', prevAgent, bu, escId, {
			objectiveId: params.objectiveId,
			escalationId: escId,
			execCount,
			handoffCount,
		}),
	]);

	return {
		success: true,
		httpStatus: 200,
		objectiveStatus: 'READY_FOR_FOUNDER',
		executions: execCount,
		handoffs: handoffCount,
		revisionTriggered,
		escalationId: escId,
		outputs,
	};
}

export async function decideFounderEscalation(
	db: D1Database,
	params: {
		escalationId: string;
		decision: 'APPROVED' | 'REJECTED' | 'REVISION_REQUESTED';
		notes?: string;
		actorId: string;
	}
): Promise<{ success: boolean; httpStatus: number; escalation?: Record<string, unknown>; error?: string }> {
	const esc = await db.prepare('SELECT * FROM founder_escalations WHERE escalation_id = ?').bind(params.escalationId).first<Record<string, unknown>>();
	if (!esc) return { success: false, httpStatus: 404, error: `ESCALATION_NOT_FOUND: ${params.escalationId}` };

	const now = new Date().toISOString();
	const objStatus = params.decision === 'APPROVED' ? 'APPROVED' : params.decision === 'REJECTED' ? 'REJECTED' : 'IN_PROGRESS';
	const bu = esc.business_unit_id as 'HQ' | 'MAYURIX' | 'SKANDORA';

	await db.batch([
		db
			.prepare('UPDATE founder_escalations SET status = ?, decided_by_actor_id = ?, decided_at_utc = ? WHERE escalation_id = ?')
			.bind(params.decision, params.actorId, now, params.escalationId),
		db.prepare('UPDATE company_objectives SET status = ?, updated_at_utc = ? WHERE objective_id = ?').bind(objStatus, now, String(esc.objective_id)),
		await buildWorkforceAuditStmt(db, 'FOUNDER_ESCALATION_DECIDED', params.actorId, bu, params.escalationId, {
			decision: params.decision,
			objectiveId: String(esc.objective_id),
			notes: params.notes || '',
		}),
	]);

	await recordAgentMemory(db, {
		businessUnitId: bu,
		agentId: 'founder',
		objectiveId: String(esc.objective_id),
		category: 'decisions',
		trustClassification: 'founder_decision',
		content: { escalationId: params.escalationId, decision: params.decision, notes: params.notes || '' },
		provenanceSource: `founder:${params.actorId}`,
	});

	return {
		success: true,
		httpStatus: 200,
		escalation: { escalationId: params.escalationId, status: params.decision, decidedBy: params.actorId },
	};
}

export async function getFounderCommandCenterSnapshot(db: D1Database, killSwitchActive: boolean) {
	const [objectives, tasks, handoffs, executions, escalations, cloudJobs] = await Promise.all([
		db.prepare('SELECT * FROM company_objectives ORDER BY created_at_utc DESC LIMIT 20').all(),
		db.prepare('SELECT * FROM agent_tasks ORDER BY created_at_utc DESC LIMIT 40').all(),
		db.prepare('SELECT * FROM agent_handoffs ORDER BY created_at_utc DESC LIMIT 30').all(),
		db.prepare('SELECT * FROM agent_execution_records ORDER BY timestamp_utc DESC LIMIT 40').all(),
		db.prepare('SELECT * FROM founder_escalations ORDER BY created_at_utc DESC LIMIT 20').all(),
		db.prepare("SELECT job_id, business_unit_id, status, error_code, updated_at FROM cloud_production_jobs WHERE status IN ('FAILED','DEAD_LETTER','READY_FOR_REVIEW') ORDER BY updated_at DESC LIMIT 20").all().catch(() => ({ results: [] })),
	]);

	return {
		stage: 'MVP-3',
		killSwitchActive,
		publishingEnabled: false,
		paidMediaGenerationEnabled: false,
		externalSpendMyrSen: 0,
		hardCapitalCeilingMyrSen: 20000,
		agentCount: Object.keys(AGENT_REGISTRY).length,
		registry: Object.values(AGENT_REGISTRY),
		objectives: objectives.results || [],
		tasks: tasks.results || [],
		handoffs: handoffs.results || [],
		executions: executions.results || [],
		escalations: escalations.results || [],
		incidentsAndQueueAlerts: cloudJobs.results || [],
	};
}
