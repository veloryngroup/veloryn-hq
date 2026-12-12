-- MVP-3: AI Workforce Operation & Founder Command Center
-- Extends canonical 15 agents with runtime objectives, tasks, handoffs, execution attribution, escalations, and typed memories.

CREATE TABLE IF NOT EXISTS company_objectives (
	objective_id TEXT PRIMARY KEY,
	business_unit_id TEXT NOT NULL CHECK (business_unit_id IN ('HQ', 'MAYURIX', 'SKANDORA')),
	founder_instruction TEXT NOT NULL,
	priority INTEGER NOT NULL DEFAULT 5,
	constraints_json TEXT NOT NULL DEFAULT '[]',
	budget_sen INTEGER NOT NULL DEFAULT 0 CHECK (budget_sen >= 0),
	deadline_utc TEXT,
	status TEXT NOT NULL CHECK (
		status IN (
			'CREATED',
			'DECOMPOSING',
			'IN_PROGRESS',
			'QA_REVIEW',
			'ESCALATED',
			'READY_FOR_FOUNDER',
			'APPROVED',
			'REJECTED',
			'CANCELLED'
		)
	),
	lead_agent_id TEXT NOT NULL,
	requires_founder_approval INTEGER NOT NULL DEFAULT 1,
	created_by_actor_id TEXT NOT NULL,
	created_at_utc TEXT NOT NULL,
	updated_at_utc TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS agent_tasks (
	task_id TEXT PRIMARY KEY,
	objective_id TEXT NOT NULL REFERENCES company_objectives(objective_id) ON DELETE CASCADE,
	parent_task_id TEXT,
	business_unit_id TEXT NOT NULL CHECK (business_unit_id IN ('HQ', 'MAYURIX', 'SKANDORA')),
	assigned_agent_id TEXT NOT NULL,
	task_type TEXT NOT NULL,
	instruction TEXT NOT NULL,
	input_references_json TEXT NOT NULL DEFAULT '[]',
	dependencies_json TEXT NOT NULL DEFAULT '[]',
	status TEXT NOT NULL CHECK (
		status IN (
			'CREATED',
			'ASSIGNED',
			'RUNNING',
			'WAITING_DEPENDENCY',
			'OUTPUT_READY',
			'QA_PENDING',
			'REVISION_REQUIRED',
			'BLOCKED',
			'ESCALATED',
			'COMPLETED',
			'FAILED',
			'CANCELLED'
		)
	),
	priority INTEGER NOT NULL DEFAULT 5,
	created_at_utc TEXT NOT NULL,
	started_at_utc TEXT,
	completed_at_utc TEXT,
	output_references_json TEXT NOT NULL DEFAULT '[]',
	output_payload_json TEXT,
	handoff_target TEXT,
	requires_qa INTEGER NOT NULL DEFAULT 1,
	requires_founder INTEGER NOT NULL DEFAULT 0,
	error_summary TEXT,
	retry_count INTEGER NOT NULL DEFAULT 0,
	updated_at_utc TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_agent_tasks_obj
	ON agent_tasks (objective_id, status);

CREATE TABLE IF NOT EXISTS agent_handoffs (
	handoff_id TEXT PRIMARY KEY,
	objective_id TEXT NOT NULL REFERENCES company_objectives(objective_id) ON DELETE CASCADE,
	task_id TEXT NOT NULL REFERENCES agent_tasks(task_id) ON DELETE CASCADE,
	business_unit_id TEXT NOT NULL CHECK (business_unit_id IN ('HQ', 'MAYURIX', 'SKANDORA')),
	sender_agent_id TEXT NOT NULL,
	receiver_agent_id TEXT NOT NULL,
	output_reference TEXT NOT NULL,
	reason TEXT NOT NULL,
	expected_next_action TEXT NOT NULL,
	created_at_utc TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS agent_execution_records (
	execution_id TEXT PRIMARY KEY,
	agent_id TEXT NOT NULL,
	job_id TEXT,
	business_unit_id TEXT NOT NULL CHECK (business_unit_id IN ('HQ', 'MAYURIX', 'SKANDORA')),
	objective_id TEXT NOT NULL,
	task_id TEXT NOT NULL,
	action_type TEXT NOT NULL,
	input_reference TEXT NOT NULL,
	output_reference TEXT NOT NULL,
	model TEXT NOT NULL,
	provider TEXT NOT NULL,
	prompt_version TEXT NOT NULL,
	quota_used INTEGER NOT NULL DEFAULT 0,
	estimated_cost INTEGER NOT NULL DEFAULT 0,
	actual_cost INTEGER NOT NULL DEFAULT 0,
	timestamp_utc TEXT NOT NULL,
	decision TEXT NOT NULL,
	reason_summary TEXT NOT NULL,
	handoff_from TEXT,
	handoff_to TEXT,
	approval_state TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_agent_exec_agent_obj
	ON agent_execution_records (agent_id, objective_id, timestamp_utc);

CREATE TABLE IF NOT EXISTS founder_escalations (
	escalation_id TEXT PRIMARY KEY,
	objective_id TEXT NOT NULL REFERENCES company_objectives(objective_id) ON DELETE CASCADE,
	task_id TEXT,
	business_unit_id TEXT NOT NULL CHECK (business_unit_id IN ('HQ', 'MAYURIX', 'SKANDORA')),
	requested_by_agent_id TEXT NOT NULL,
	escalation_type TEXT NOT NULL CHECK (
		escalation_type IN (
			'SPENDING_REQUIRED',
			'CAPABILITY_ESCALATION',
			'PUBLIC_PUBLISHING',
			'STRATEGY_CHOICE',
			'RIGHTS_OR_POLICY',
			'REPEATED_FAILURE',
			'FOUNDER_CREATIVE_REVIEW'
		)
	),
	issue TEXT NOT NULL,
	context_summary TEXT NOT NULL,
	recommended_option TEXT NOT NULL,
	alternatives_json TEXT NOT NULL DEFAULT '[]',
	risk_summary TEXT NOT NULL,
	estimated_cost_sen INTEGER NOT NULL DEFAULT 0,
	requested_decision TEXT NOT NULL,
	status TEXT NOT NULL DEFAULT 'FOUNDER_DECISION_REQUIRED' CHECK (
		status IN ('FOUNDER_DECISION_REQUIRED', 'APPROVED', 'REJECTED', 'REVISION_REQUESTED')
	),
	decided_by_actor_id TEXT,
	decided_at_utc TEXT,
	created_at_utc TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS agent_operational_memories (
	memory_id TEXT PRIMARY KEY,
	business_unit_id TEXT NOT NULL CHECK (business_unit_id IN ('HQ', 'MAYURIX', 'SKANDORA')),
	agent_id TEXT NOT NULL,
	objective_id TEXT,
	category TEXT NOT NULL CHECK (
		category IN ('company', 'business_unit', 'agent', 'project', 'episodic', 'creative_continuity', 'decisions')
	),
	trust_classification TEXT NOT NULL CHECK (
		trust_classification IN (
			'verified_fact',
			'founder_decision',
			'approved_creative_canon',
			'model_inference',
			'draft',
			'external_research',
			'temporary_working'
		)
	),
	content_json TEXT NOT NULL,
	provenance_source TEXT NOT NULL,
	created_at_utc TEXT NOT NULL
);
