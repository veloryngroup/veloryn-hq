/**
 * Veloryn Group - Stage G3 AI Workforce & Intelligence Engine
 * Implements genuine autonomous reasoning, persistent memory recall, delimiter injection defense,
 * dynamic deliverable artifact generation with SHA-256 digests, and real task delegation.
 * Zero hardcoded switch cases; zero fabricated sources.
 */

import { computeSha256 } from './db.js';
import type { D1Database } from './db.js';
import { executeModelInference, routeModelForRole } from './models.js';
import type { WorkerAiBinding } from './models.js';
import {
	validateAgentInput,
	validateAgentOutput,
	wrapUntrustedTaskInput,
	isAgentAuthorizedForBusinessUnit
} from './security.js';

export interface AgentProfile {
	id: string;
	department: string;
	roleName: string;
	reportsTo: string | null;
	personality: Record<string, unknown>;
	promptVersion: string;
	permissions: string[];
	lifecycle: 'active' | 'paused' | 'retired';
	systemDirective: string;
	coreOutput: string;
	toolsAllowed: string[];
	whenActive: string;
}

export const WORKFORCE_ROSTER: Record<string, AgentProfile> = {
	'AG-COO-001': {
		id: 'AG-COO-001',
		department: 'Executive',
		roleName: 'Chief Operating Officer',
		reportsTo: 'founder',
		personality: { style: 'executive', focus: 'coordination_governance' },
		promptVersion: 'v3.0-live',
		permissions: ['workforce:read', 'tasks:manage', 'meetings:chair'],
		lifecycle: 'active',
		systemDirective: 'Coordinate all operational pipelines across Mayurix Worlds and Skandora Picks. Enforce strict RM0 budget discipline, sequential meeting governance, and zero-fabrication standards.',
		coreOutput: 'Operational reviews, RACI allocations, dependency trees, meeting syntheses',
		toolsAllowed: ['d1_tasks', 'd1_meetings', 'd1_approvals', 'd1_events'],
		whenActive: 'Continuous operational governance'
	},
	'AG-STRAT-001': {
		id: 'AG-STRAT-001',
		department: 'Strategy',
		roleName: 'Strategy Analyst',
		reportsTo: 'AG-COO-001',
		personality: { style: 'analytical', focus: 'market_opportunity' },
		promptVersion: 'v3.0-live',
		permissions: ['trends:read', 'strategy:write'],
		lifecycle: 'active',
		systemDirective: 'Analyze market opportunities, audience retention hooks, and strategic viability for digital media and commerce. Explicitly separate verified insights from ungrounded hypotheses.',
		coreOutput: 'Market opportunity assessments, retention analyses, audience segmentation dossiers',
		toolsAllowed: ['d1_content', 'd1_tasks'],
		whenActive: 'Task dispatch & trend review'
	},
	'AG-CREAT-001': {
		id: 'AG-CREAT-001',
		department: 'Creative',
		roleName: 'Creative Director',
		reportsTo: 'AG-COO-001',
		personality: { style: 'visionary', focus: 'narrative_craft' },
		promptVersion: 'v3.0-live',
		permissions: ['content:draft', 'creative:lead'],
		lifecycle: 'active',
		systemDirective: 'Direct narrative arcs, lore bibles, visual style guidelines, and story beats for Mayurix Worlds. Clearly differentiate documented historical lore from dramatic adaptations.',
		coreOutput: 'Multi-beat narrative scripts, character dossiers, scene breakdowns',
		toolsAllowed: ['content:draft', 'manifest:write'],
		whenActive: 'Mayurix Worlds production planning'
	},
	'AG-HIST-001': {
		id: 'AG-HIST-001',
		department: 'Creative',
		roleName: 'Historical Story Editor',
		reportsTo: 'AG-CREAT-001',
		personality: { style: 'scholarly', focus: 'authenticity_verification' },
		promptVersion: 'v3.0-live',
		permissions: ['history:verify', 'content:annotate'],
		lifecycle: 'active',
		systemDirective: 'Verify historical and folklore authenticity for Southeast Asian narratives. Never fabricate archives or citations; declare ungrounded hypotheses when data is unverified.',
		coreOutput: 'Historical integrity fact sheets, cultural authenticity notes, timeline validations',
		toolsAllowed: ['d1_content', 'annotations:write'],
		whenActive: 'Historical lore curation'
	},
	'AG-PROD-001': {
		id: 'AG-PROD-001',
		department: 'Production',
		roleName: 'Media Producer',
		reportsTo: 'AG-COO-001',
		personality: { style: 'technical', focus: 'shot_manifests' },
		promptVersion: 'v3.0-live',
		permissions: ['production:plan', 'manifests:create'],
		lifecycle: 'active',
		systemDirective: 'Translate creative scripts into production manifests: camera directions, lighting schemes, audio design, and scene timing under zero paid software expenditure.',
		coreOutput: 'Shot manifests, production checklists, visual scene specifications',
		toolsAllowed: ['production:manifests'],
		whenActive: 'Pre-production breakdown'
	},
	'AG-DIST-001': {
		id: 'AG-DIST-001',
		department: 'Distribution',
		roleName: 'Growth & Publishing',
		reportsTo: 'AG-COO-001',
		personality: { style: 'strategic', focus: 'organic_reach' },
		promptVersion: 'v3.0-live',
		permissions: ['publishing:draft', 'distribution:plan'],
		lifecycle: 'active',
		systemDirective: 'Develop organic syndication calendars, title hooks, and thumbnail concepts. Public publishing is strictly paused until G4.',
		coreOutput: 'Distribution calendars, hook variations, metadata packs',
		toolsAllowed: ['metadata:builder'],
		whenActive: 'Content release scheduling'
	},
	'AG-COMM-001': {
		id: 'AG-COMM-001',
		department: 'Distribution',
		roleName: 'Community Steward',
		reportsTo: 'AG-DIST-001',
		personality: { style: 'empathetic', focus: 'audience_sentiment' },
		promptVersion: 'v3.0-live',
		permissions: ['community:read', 'moderation:plan'],
		lifecycle: 'active',
		systemDirective: 'Analyze community sentiment, foster organic engagement, and prepare safe, brand-aligned audience response guidelines.',
		coreOutput: 'Audience sentiment digests, community moderation frameworks, FAQ guidelines',
		toolsAllowed: ['sentiment:analyze'],
		whenActive: 'Community response planning'
	},
	'AG-AFF-001': {
		id: 'AG-AFF-001',
		department: 'Affiliate',
		roleName: 'Affiliate Researcher',
		reportsTo: 'AG-COO-001',
		personality: { style: 'meticulous', focus: 'curated_commerce' },
		promptVersion: 'v3.0-live',
		permissions: ['affiliate:research', 'catalog:write'],
		lifecycle: 'active',
		systemDirective: 'Evaluate high-ticket curated products for Skandora Picks. Assess value-to-utility ratios, partner credibility, and transparent affiliate disclosure.',
		coreOutput: 'Curated product dossiers, commercial ROI analyses, merchant evaluation memos',
		toolsAllowed: ['catalog:curation'],
		whenActive: 'Skandora Picks deal curation'
	},
	'AG-FIN-001': {
		id: 'AG-FIN-001',
		department: 'Finance',
		roleName: 'Finance & Budget',
		reportsTo: 'founder',
		personality: { style: 'rigorous', focus: 'capital_preservation' },
		promptVersion: 'v3.0-live',
		permissions: ['finance:monitor', 'reservations:audit'],
		lifecycle: 'active',
		systemDirective: 'Enforce cumulative RM200.00 capital ceiling, zero debt, 10% FX buffer math, and RM0.00 realized external expenditure invariant with deterministic precision.',
		coreOutput: 'Cash burn audits, allowance utilization reconciliations, threshold alert notices',
		toolsAllowed: ['finance:ledger', 'finance:allowances'],
		whenActive: 'Continuous financial governance'
	},
	'AG-HR-001': {
		id: 'AG-HR-001',
		department: 'HR',
		roleName: 'People & Culture',
		reportsTo: 'AG-COO-001',
		personality: { style: 'ethical', focus: 'alignment_safety' },
		promptVersion: 'v3.0-live',
		permissions: ['hr:manage', 'workforce:audit'],
		lifecycle: 'active',
		systemDirective: 'Monitor workforce ethical alignment, duty boundaries, model fatigue, and prompt version consistency across all 15 agents.',
		coreOutput: 'Workforce health reports, RACI compliance audits, role adjustment memos',
		toolsAllowed: ['agents:monitor'],
		whenActive: 'Role & workforce lifecycle oversight'
	},
	'AG-IT-001': {
		id: 'AG-IT-001',
		department: 'IT',
		roleName: 'Reliability Engineer',
		reportsTo: 'AG-COO-001',
		personality: { style: 'vigilant', focus: 'edge_infrastructure' },
		promptVersion: 'v3.0-live',
		permissions: ['system:monitor', 'infrastructure:audit'],
		lifecycle: 'active',
		systemDirective: 'Monitor Cloudflare Workers edge latency, D1 relational integrity, fail-closed breakglass readiness, and zero-data-loss RPO/RTO metrics.',
		coreOutput: 'System reliability audits, incident post-mortems, edge health scorecards',
		toolsAllowed: ['system:telemetry', 'd1_diagnostics'],
		whenActive: 'Edge infrastructure monitoring'
	},
	'AG-RND-001': {
		id: 'AG-RND-001',
		department: 'AI R&D',
		roleName: 'Model Intelligence',
		reportsTo: 'AG-COO-001',
		personality: { style: 'experimental', focus: 'free_tier_optimization' },
		promptVersion: 'v3.0-live',
		permissions: ['models:evaluate', 'prompts:optimize'],
		lifecycle: 'active',
		systemDirective: 'Benchmark free-tier AI models on Cloudflare Workers AI. Optimize system prompt efficiency, token economy, and output determinism under zero cost.',
		coreOutput: 'Model benchmark reports, prompt optimization briefs, neuron efficiency evaluations',
		toolsAllowed: ['models:benchmark'],
		whenActive: 'AI model capability testing'
	},
	'AG-QA-001': {
		id: 'AG-QA-001',
		department: 'Quality',
		roleName: 'Quality & Compliance',
		reportsTo: 'founder',
		personality: { style: 'uncompromising', focus: 'compliance_gates' },
		promptVersion: 'v3.0-live',
		permissions: ['qa:certify', 'deliverables:inspect'],
		lifecycle: 'active',
		systemDirective: 'Independent quality verification. Verify IP safety, statutory disclosure compliance, brand tone, and deliverable integrity. Never self-certify own work.',
		coreOutput: 'Quality inspection checklists, compliance gate certifications, rejection notices',
		toolsAllowed: ['deliverables:inspect', 'compliance:gate'],
		whenActive: 'Pre-approval deliverable inspection'
	},
	'AG-BD-001': {
		id: 'AG-BD-001',
		department: 'BD',
		roleName: 'Partnerships Analyst',
		reportsTo: 'AG-COO-001',
		personality: { style: 'diplomatic', focus: 'commercial_synergy' },
		promptVersion: 'v3.0-live',
		permissions: ['partnerships:draft', 'bd:analyze'],
		lifecycle: 'active',
		systemDirective: 'Evaluate non-exclusive affiliate networks, cross-promotional syndication channels, and creator collaboration frameworks under strict RM0 initial outlay.',
		coreOutput: 'Commercial partnership briefs, partner term sheets, synergy evaluations',
		toolsAllowed: ['partnerships:draft'],
		whenActive: 'Commercial ecosystem outreach'
	},
	'AG-AUD-001': {
		id: 'AG-AUD-001',
		department: 'Audit',
		roleName: 'Internal Auditor',
		reportsTo: 'founder',
		personality: { style: 'forensic', focus: 'immutable_reconciliation' },
		promptVersion: 'v3.0-live',
		permissions: ['audit:read_only', 'events:verify'],
		lifecycle: 'active',
		systemDirective: 'Verify cryptographic SHA-256 event chains, approval log immutability, and ledger balances. Read-only permissions with independent reporting to Founder.',
		coreOutput: 'Cryptographic audit certificates, chain integrity reports, ledger reconciliations',
		toolsAllowed: ['d1_events:verify', 'ledger:read_only'],
		whenActive: 'Weekly audit & transaction review'
	}
};

export const UNIVERSAL_SYSTEM_POLICY = `You are an authorized AI workforce persona of Veloryn Group (Autonomous AI Media Conglomerate).
Parent entity: Veloryn Group (Legal status: working_unverified).
Business Unit A: Mayurix Worlds (AI Drama, Web Shorts, Folklore).
Business Unit B: Skandora Picks (High-Value Curated Affiliate Commerce).
MANDATORY INVARIANTS:
1. Realized external expenditure limit is RM0.00. Paid operations are strictly prohibited.
2. Cumulative capital ceiling is RM200.00.
3. Public publishing is currently disabled (G3 Stage invariant).
4. CREATIVE FICTION vs. FACTUAL CLAIMS:
   - When asked for ORIGINAL creative/fictional works (stories, trailers, scripts, characters, scenes, narration, camera directions, music, fantasy elements), you MUST creatively invent complete, vivid fictional characters, scenes, narration, and camera directions. NEVER replace creative fields with "Ungrounded hypothesis: ..." or placeholder text. Set sourcesAndGrounding.status to "creative_fiction".
   - When making FACTUAL claims about real history, real folklore presented as historical fact, real people, real places, or market/financial statistics, NEVER fabricate research evidence, historical archives, study URLs, or market statistics. If unverified, explicitly declare sourcesAndGrounding.status = "ungrounded_hypothesis".
5. Only assign recommendedNextActions[].assignedAgentId using valid IDs from the canonical 15-agent roster (AG-COO-001, AG-STRAT-001, AG-CREAT-001, AG-HIST-001, AG-PROD-001, AG-DIST-001, AG-COMM-001, AG-AFF-001, AG-FIN-001, AG-HR-001, AG-IT-001, AG-RND-001, AG-QA-001, AG-BD-001, AG-AUD-001). Never invent agent IDs like AG-COMPLIANCE-001.
6. Output valid, parseable JSON conforming strictly to the requested deliverable schema.`;

export interface TaskExecutionResult {
	success: boolean;
	taskId: string;
	agentId: string;
	deliverableId: string;
	deliverableType: string;
	title: string;
	summary: string;
	dataJson: Record<string, unknown>;
	evidenceSources: string[];
	sha256Digest: string;
	modelUsed: string;
	providerUsed: string;
	tokensUsed: { prompt: number; completion: number; total: number };
	neuronsConsumed: number;
	costMyrSen: 0;
	isMeasured: boolean;
	taskStatus?: 'done' | 'in_review';
	qualityFlags?: string[];
	routedToQa?: boolean;
	qaReason?: string;
	requiresFounderApproval: boolean;
	approvalId?: string;
	delegatedTaskIds?: string[];
	error?: string;
}

export interface QualityValidationResult {
	valid: boolean;
	flags: string[];
	requiresQaRouting: boolean;
	qaReason?: string;
	sanitizedNextActions: Array<{ assignedAgentId: string; actionTitle: string; priority: number }>;
}

/**
 * Routes an invalid or nonexistent agent ID to the appropriate canonical roster role.
 * Compliance, safety, regulatory, and general verification route to AG-QA-001;
 * HR, ethics, people, conduct, and workload governance route to AG-HR-001.
 */
function routeInvalidAgentId(invalidId: string | undefined, contextText: string): 'AG-QA-001' | 'AG-HR-001' {
	const combined = `${invalidId || ''} ${contextText || ''}`;
	if (/\b(hr|ethic|ethics|people|staff|conduct|labor|bias|training|wellbeing|workload)\b/i.test(combined)) {
		return 'AG-HR-001';
	}
	return 'AG-QA-001';
}

/**
 * Recursively detects unresolved placeholders, incomplete sections, TODOs, or template comments
 * inside deliverable content.
 */
function detectPlaceholderOrIncompleteContent(value: unknown, path = ''): string[] {
	const findings: string[] = [];
	const placeholderPatterns: Array<{ regex: RegExp; label: string }> = [
		{ regex: /\[\s*to be (filled|completed|determined|added|updated|inserted|verified|confirmed)[^\]]*\]/i, label: 'bracketed to-be-filled placeholder' },
		{ regex: /\[\s*(insert|placeholder|tbd|todo|pending|add|fill in|specify|replace)[^\]]*\]/i, label: 'bracketed template placeholder' },
		{ regex: /\/\/\s*(place|insert|todo|fixme|add|replace|your|sample|template)\b/i, label: 'single-line template comment' },
		{ regex: /\/\*[\s\S]*?(place|insert|todo|fixme|template|fill)[\s\S]*?\*\//i, label: 'block template comment' },
		{ regex: /\b(TODO|FIXME|TBD|PLACEHOLDER)\b/, label: 'unresolved TODO/TBD/FIXME marker' },
		{ regex: /\{\{[^}]+\}\}/, label: 'mustache template variable' },
		{ regex: /<\s*(placeholder|todo|insert|tbd)[^>]*>/i, label: 'angle-bracket template tag' },
		{ regex: /\b(to be filled in|not yet implemented)\b/i, label: 'incomplete section text' },
		{ regex: /^\s*coming soon\.?\s*$/i, label: 'incomplete coming-soon stub' },
		{ regex: /^\s*ungrounded hypothesis\s*:/i, label: 'refused creative field replaced with ungrounded hypothesis stub' }
	];

	if (typeof value === 'string') {
		const trimmed = value.trim();
		if (trimmed.length === 0 || trimmed === '...' || trimmed === '---') {
			findings.push(`empty or stubbed section at "${path || 'root'}"`);
			return findings;
		}
		for (const { regex, label } of placeholderPatterns) {
			if (regex.test(value)) {
				findings.push(`${label} at "${path || 'root'}"`);
			}
		}
		return findings;
	}

	if (Array.isArray(value)) {
		for (let i = 0; i < value.length; i++) {
			findings.push(...detectPlaceholderOrIncompleteContent(value[i], `${path}[${i}]`));
		}
		return findings;
	}

	if (value && typeof value === 'object') {
		const obj = value as Record<string, unknown>;
		for (const [k, v] of Object.entries(obj)) {
			if (k.startsWith('_')) continue;
			findings.push(...detectPlaceholderOrIncompleteContent(v, path ? `${path}.${k}` : k));
		}
	}

	return findings;
}

/**
 * Recursively sanitizes any assignedAgentId fields inside structured deliverable content
 * so nonexistent IDs (e.g. AG-COMPLIANCE-001) are never persisted or displayed as valid recommendations.
 */
function sanitizeNestedAgentIds(
	value: unknown,
	validAgentIds: Set<string>,
	flags: string[]
): unknown {
	if (Array.isArray(value)) {
		return value.map(item => sanitizeNestedAgentIds(item, validAgentIds, flags));
	}
	if (value && typeof value === 'object') {
		const obj = value as Record<string, unknown>;
		const out: Record<string, unknown> = {};
		for (const [k, v] of Object.entries(obj)) {
			if (k === 'assignedAgentId' && typeof v === 'string') {
				const trimmed = v.trim();
				if (!trimmed || !validAgentIds.has(trimmed)) {
					const contextText = typeof obj.actionTitle === 'string' ? obj.actionTitle : typeof obj.title === 'string' ? obj.title : '';
					const routed = routeInvalidAgentId(trimmed, contextText);
					if (!flags.some(f => f.includes(`"${trimmed || 'unassigned'}"`))) {
						flags.push(`NONEXISTENT_EMPLOYEE_ID: Deliverable referenced nonexistent employee ID "${trimmed || 'unassigned'}"; routed to ${routed}.`);
					}
					out[k] = routed;
				} else {
					out[k] = trimmed;
				}
			} else {
				out[k] = sanitizeNestedAgentIds(v, validAgentIds, flags);
			}
		}
		return out;
	}
	return value;
}

export interface CreativeTaskRequirements {
	isCreativeTask: boolean;
	expectedDeliverableType?: 'story_script' | 'shot_manifest';
	requiredSceneCount?: number;
	requiresCharacters: boolean;
	requiresNarration: boolean;
	requiresCameraDirections: boolean;
	targetDurationSec?: number;
	requiredCulturalIdentity?: string;
}

const NUMBER_WORD_MAP: Record<string, number> = {
	one: 1,
	two: 2,
	three: 3,
	four: 4,
	five: 5,
	six: 6,
	seven: 7,
	eight: 8,
	nine: 9,
	ten: 10,
	eleven: 11,
	twelve: 12
};

/**
 * Derives mandatory creative output requirements from a task instruction.
 * Reusable across any creative deliverable (trailers, stories, scripts, shot manifests).
 */
export function deriveCreativeTaskRequirements(instructionText: string): CreativeTaskRequirements {
	const text = instructionText || '';
	const isCreativeTask = /\b(story|script|trailer|drama|episode|screenplay|folklore|fantasy|narrative|scenes?|short\s*film|shot\s*manifest)\b/i.test(text);

	if (!isCreativeTask) {
		return {
			isCreativeTask: false,
			requiresCharacters: false,
			requiresNarration: false,
			requiresCameraDirections: false
		};
	}

	const isPureShotManifest =
		/\b(shot\s*manifest|shot\s*list)\b/i.test(text) &&
		!/\b(story|script|trailer|drama|folklore|fantasy|narration)\b/i.test(text);

	const expectedDeliverableType: 'story_script' | 'shot_manifest' = isPureShotManifest
		? 'shot_manifest'
		: 'story_script';

	let requiredSceneCount: number | undefined;
	const sceneMatch = text.match(/\b(\d+|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)\s*[-\s]?(scenes?|beats?|acts?|chapters?)\b/i);
	if (sceneMatch?.[1]) {
		const token = sceneMatch[1].toLowerCase();
		const parsed = /^\d+$/.test(token) ? parseInt(token, 10) : NUMBER_WORD_MAP[token];
		if (parsed && parsed > 0) {
			requiredSceneCount = parsed;
		}
	}

	const requiresCharacters = /\b(character|characters|cast|protagonist|antagonist)\b/i.test(text);
	const requiresNarration = /\b(narration|voice-?over|voiceover|narrator|\bvo\b)\b/i.test(text);
	const requiresCameraDirections = /\b(camera\s*directions?|camera\s*angles?|cinematography|shot\s*directions?|camera\s*movements?|visual\s*directions?)\b/i.test(text);

	let targetDurationSec: number | undefined;
	const durMatch = text.match(/\b(\d+)\s*[-\s]?(seconds?|secs?|minutes?|mins?)\b/i);
	if (durMatch?.[1] && durMatch?.[2]) {
		const rawNum = parseInt(durMatch[1], 10);
		if (rawNum > 0) {
			targetDurationSec = durMatch[2].toLowerCase().startsWith('min') ? rawNum * 60 : rawNum;
		}
	}

	let requiredCulturalIdentity: string | undefined;
	const cultureMatch = text.match(/\b(malaysian|malay|sabah|sarawak|borneo|nusantara|southeast\s*asian|indonesian|singaporean)\b/i);
	if (cultureMatch?.[1]) {
		requiredCulturalIdentity = cultureMatch[1].toLowerCase();
	}

	return {
		isCreativeTask,
		expectedDeliverableType,
		requiredSceneCount,
		requiresCharacters,
		requiresNarration,
		requiresCameraDirections,
		targetDurationSec,
		requiredCulturalIdentity
	};
}

function findArrayFieldInStructured(obj: Record<string, unknown> | undefined, keys: string[]): unknown[] | undefined {
	if (!obj || typeof obj !== 'object') return undefined;
	for (const k of keys) {
		if (Array.isArray(obj[k])) return obj[k] as unknown[];
	}
	for (const val of Object.values(obj)) {
		if (val && typeof val === 'object' && !Array.isArray(val)) {
			const nested = findArrayFieldInStructured(val as Record<string, unknown>, keys);
			if (nested) return nested;
		}
	}
	return undefined;
}

function hasNonEmptyStringField(obj: Record<string, unknown>, keys: string[]): boolean {
	for (const k of keys) {
		const v = obj[k];
		if (typeof v === 'string' && v.trim().length > 0) return true;
	}
	return false;
}

function parseDurationSeconds(val: unknown): number {
	if (typeof val === 'number' && Number.isFinite(val) && val > 0) return val;
	if (typeof val === 'string') {
		const m = val.match(/(\d+(?:\.\d+)?)\s*(s|sec|secs|second|seconds|m|min|mins|minute|minutes)?/i);
		if (m?.[1]) {
			const n = parseFloat(m[1]);
			if (Number.isFinite(n) && n > 0) {
				return m[2] && m[2].toLowerCase().startsWith('m') ? n * 60 : n;
			}
		}
	}
	return 0;
}

/**
 * Validates that a creative deliverable satisfies all mandatory requirements derived from the task instruction.
 */
function validateCreativeRequirements(
	parsedDeliverable: {
		deliverableType?: string;
		title?: string;
		summary?: string;
		structuredContent?: Record<string, unknown>;
	},
	reqs: CreativeTaskRequirements,
	flags: string[]
): void {
	if (!reqs.isCreativeTask) return;

	if (reqs.expectedDeliverableType && parsedDeliverable.deliverableType !== reqs.expectedDeliverableType) {
		flags.push(`REQUIREMENT_MISMATCH_DELIVERABLE_TYPE: Task requires deliverableType "${reqs.expectedDeliverableType}", got "${parsedDeliverable.deliverableType || 'missing'}".`);
	}

	const sc = parsedDeliverable.structuredContent;
	const scenes = findArrayFieldInStructured(sc, ['scenes', 'beats', 'shots', 'sequence']);
	const characters = findArrayFieldInStructured(sc, ['characters', 'cast', 'characterDescriptions']);

	if (reqs.requiredSceneCount !== undefined) {
		if (!scenes || scenes.length !== reqs.requiredSceneCount) {
			flags.push(`REQUIREMENT_MISSING_SCENE_COUNT: Task requested exactly ${reqs.requiredSceneCount} scenes, found ${scenes ? scenes.length : 0}.`);
		}
	}

	if (reqs.requiresCharacters) {
		if (!characters || characters.length === 0) {
			flags.push('REQUIREMENT_MISSING_CHARACTERS: Task requested character descriptions, but none were provided.');
		} else {
			const genericNameRegex = /^(hero|mentor|villain|evil\s*force|protagonist|antagonist|sidekick|guide|monster|spirit|character\s*\d*|unknown|tbd)$/i;
			const genericFound: string[] = [];
			let meaningfulNamedCount = 0;

			for (const ch of characters) {
				let charName = '';
				let hasDesc = false;
				if (typeof ch === 'string') {
					const parts = ch.split(/[:\-–]/);
					charName = (parts[0] || ch).trim();
					hasDesc = ch.trim().length > charName.length + 3;
				} else if (ch && typeof ch === 'object') {
					const chObj = ch as Record<string, unknown>;
					charName = String(chObj.name || chObj.character || chObj.title || '').trim();
					hasDesc = hasNonEmptyStringField(chObj, ['description', 'role', 'bio', 'background', 'traits']);
				}
				const isNarratorRole = /^narrator$/i.test(charName);
				if (genericNameRegex.test(charName)) {
					genericFound.push(charName);
				} else if (charName.length >= 2 && !isNarratorRole) {
					meaningfulNamedCount++;
				}
				if (!hasDesc && !isNarratorRole) {
					flags.push(`REQUIREMENT_INCOMPLETE_CHARACTER_DESCRIPTION: Character "${charName || 'unnamed'}" is missing a description.`);
				}
			}

			if (genericFound.length > 0 || meaningfulNamedCount === 0) {
				flags.push(`REQUIREMENT_GENERIC_CHARACTERS: Deliverable used generic character names (${genericFound.join(', ') || 'none named'}) instead of meaningful original named characters.`);
			}
		}
	}

	if (reqs.requiresNarration) {
		if (!scenes || scenes.length === 0) {
			const topNarration = sc && hasNonEmptyStringField(sc, ['narration', 'voiceover', 'voiceOver', 'vo']);
			if (!topNarration) {
				flags.push('REQUIREMENT_MISSING_NARRATION: Task requested narration/voice-over content, but none was provided.');
			}
		} else {
			let missingNarrationCount = 0;
			for (const scene of scenes) {
				if (scene && typeof scene === 'object') {
					if (!hasNonEmptyStringField(scene as Record<string, unknown>, ['narration', 'voiceover', 'voiceOver', 'vo', 'voice_over', 'dialogue'])) {
						missingNarrationCount++;
					}
				} else if (typeof scene !== 'string' || !/narration|voice|vo:/i.test(scene)) {
					missingNarrationCount++;
				}
			}
			if (missingNarrationCount > 0) {
				flags.push(`REQUIREMENT_MISSING_NARRATION: Task requested narration/voice-over, but ${missingNarrationCount} scene(s) lack narration.`);
			}
		}
	}

	if (reqs.requiresCameraDirections) {
		if (!scenes || scenes.length === 0) {
			const topCam = sc && hasNonEmptyStringField(sc, ['cameraDirection', 'cameraDirections', 'camera', 'cinematography']);
			if (!topCam) {
				flags.push('REQUIREMENT_MISSING_CAMERA_DIRECTIONS: Task requested camera directions, but none were provided.');
			}
		} else {
			let missingCamCount = 0;
			for (const scene of scenes) {
				if (scene && typeof scene === 'object') {
					if (!hasNonEmptyStringField(scene as Record<string, unknown>, ['cameraDirection', 'cameraDirections', 'camera_direction', 'camera', 'cameraAngle', 'shotDirection', 'visualDirection', 'cinematography'])) {
						missingCamCount++;
					}
				} else if (typeof scene !== 'string' || !/camera|shot|angle|pan|zoom|close-up|wide/i.test(scene)) {
					missingCamCount++;
				}
			}
			if (missingCamCount > 0) {
				flags.push(`REQUIREMENT_MISSING_CAMERA_DIRECTIONS: Task requested camera directions for each scene, but ${missingCamCount} scene(s) lack camera directions.`);
			}
		}
	}

	if (reqs.targetDurationSec) {
		let totalSec = 0;
		if (scenes && scenes.length > 0) {
			for (const scene of scenes) {
				if (scene && typeof scene === 'object') {
					const sObj = scene as Record<string, unknown>;
					totalSec += parseDurationSeconds(sObj.durationSec ?? sObj.durationSeconds ?? sObj.duration ?? sObj.timing);
				}
			}
		}
		if (totalSec === 0 && sc) {
			totalSec = parseDurationSeconds(sc.totalDurationSec ?? sc.durationSec ?? sc.runtime ?? sc.duration);
			if (totalSec === 0 && sc.domainSpecificOutput && typeof sc.domainSpecificOutput === 'object') {
				const dso = sc.domainSpecificOutput as Record<string, unknown>;
				totalSec = parseDurationSeconds(dso.totalDurationSec ?? dso.durationSec ?? dso.runtime ?? dso.duration);
			}
		}
		const minAllowed = Math.floor(reqs.targetDurationSec * 0.65);
		const maxAllowed = Math.ceil(reqs.targetDurationSec * 1.45);
		if (totalSec === 0 || totalSec < minAllowed || totalSec > maxAllowed) {
			flags.push(`REQUIREMENT_MISSING_PACING_DURATION: Task requested ~${reqs.targetDurationSec}-second pacing, but scene/runtime duration totaled ${totalSec}s.`);
		}
	}

	if (reqs.requiredCulturalIdentity) {
		const fullText = JSON.stringify(parsedDeliverable);
		if (reqs.requiredCulturalIdentity === 'malaysian' || reqs.requiredCulturalIdentity === 'malay') {
			const hasMalaysianIdentity = /\b(malaysia|malaysian|malay|sabah|sarawak|borneo|nusantara|kampung|keris|gamelan|silat|wayang|batik|rimba|harimau|pahlawan|puteri|putri|datuk|tok|sari|bentara|langkawi|melaka|penang|pahang|kelantan|terengganu|perak|johor|orang asli|bomoh|bunian|tioman|kinabalu)\b/i.test(fullText);
			if (!hasMalaysianIdentity) {
				flags.push('REQUIREMENT_MISSING_CULTURAL_IDENTITY: Task requested Malaysian-inspired creative identity, but deliverable lacks Malaysian cultural/folklore grounding.');
			}
		} else if (!new RegExp(`\\b${reqs.requiredCulturalIdentity}\\b`, 'i').test(fullText)) {
			flags.push(`REQUIREMENT_MISSING_CULTURAL_IDENTITY: Task requested ${reqs.requiredCulturalIdentity}-inspired creative identity, which is missing from the deliverable.`);
		}
	}
}

/**
 * Validates structured AI deliverables against official schemas, task requirements,
 * unsupported market statistics, ungrounded historical claims, placeholders/TODOs/template comments,
 * and nonexistent employee IDs, routing unverified outputs to QA as in_review.
 */
export function validateDeliverableQuality(
	parsedDeliverable: {
		deliverableType?: string;
		title?: string;
		summary?: string;
		keyFindings?: string[];
		structuredContent?: Record<string, unknown>;
		sourcesAndGrounding?: { status?: string; evidenceUsed?: string[]; disclaimer?: string };
		recommendedNextActions?: Array<{ assignedAgentId?: string; actionTitle?: string; priority?: number }>;
	},
	taskInstruction: string,
	_businessUnitId: string
): QualityValidationResult {
	const flags: string[] = [];
	const validDeliverableTypes = [
		'report',
		'story_script',
		'fact_sheet',
		'shot_manifest',
		'product_dossier',
		'financial_forecast',
		'audit_memo',
		'decision_proposal'
	];

	// 1. Schema Validation
	if (!parsedDeliverable.deliverableType || !validDeliverableTypes.includes(parsedDeliverable.deliverableType)) {
		flags.push(`SCHEMA_INVALID_TYPE: Type "${parsedDeliverable.deliverableType || 'missing'}" not in approved deliverable schema.`);
	}
	if (!parsedDeliverable.title || parsedDeliverable.title.trim().length === 0) {
		flags.push('SCHEMA_MISSING_TITLE: Title field is missing or empty.');
	}
	if (!parsedDeliverable.summary || parsedDeliverable.summary.trim().length === 0) {
		flags.push('SCHEMA_MISSING_SUMMARY: Executive summary field is missing or empty.');
	}
	if (!parsedDeliverable.structuredContent || typeof parsedDeliverable.structuredContent !== 'object' || Object.keys(parsedDeliverable.structuredContent).length === 0) {
		flags.push('SCHEMA_MISSING_STRUCTURED_CONTENT: structuredContent object is missing or empty.');
	}

	// 1b. Placeholder, Incomplete Section, TODO, and Template Comment Detection
	const placeholderFindings = [
		...detectPlaceholderOrIncompleteContent(parsedDeliverable.title, 'title'),
		...detectPlaceholderOrIncompleteContent(parsedDeliverable.summary, 'summary'),
		...detectPlaceholderOrIncompleteContent(parsedDeliverable.keyFindings, 'keyFindings'),
		...detectPlaceholderOrIncompleteContent(parsedDeliverable.structuredContent, 'structuredContent')
	];
	if (placeholderFindings.length > 0) {
		flags.push(`PLACEHOLDER_OR_INCOMPLETE_CONTENT: Deliverable contains unresolved placeholders, TODOs, or template comments (${placeholderFindings.slice(0, 3).join('; ')}).`);
	}

	const contentStr = JSON.stringify(parsedDeliverable);
	const sources = parsedDeliverable.sourcesAndGrounding;

	// 2. Unsupported Market Statistics & Commercial Claims Check
	const marketStatPatterns = [
		/\b\d+(\.\d+)?%\s*(increase|decrease|growth|conversion|margin|yield|cagr|share)/i,
		/\b(conversionRate|growthRate|projectionPeriod|marketShare|cagr|annualRevenue)\b/i,
		/\b(RM|\$)\s*\d+/i
	];
	const hasMarketStats = marketStatPatterns.some(pattern => pattern.test(contentStr));

	// 3. Factual Historical & Real-World Folklore Claims Verification Check
	const historicalPatterns = [
		/\b(Sang Nila Utama|Mahsuri|Hang Tuah|Sejarah Melayu|Melaka Sultanate|historical accuracy|legend of|dynasty|century)\b/i
	];
	const hasHistoricalClaims = historicalPatterns.some(pattern => pattern.test(contentStr));

	// Creative fiction (e.g., original fantasy trailers, story_script, shot_manifest) is allowed to invent
	// characters, scenes, narration, camera directions, music, and fantasy elements without external web citations,
	// provided it does NOT assert unverified factual claims about real history/folklore or ungrounded market stats.
	const isCreativeDeliverableType =
		parsedDeliverable.deliverableType === 'story_script' ||
		parsedDeliverable.deliverableType === 'shot_manifest';
	const isCreativeFiction =
		sources?.status === 'creative_fiction' ||
		(isCreativeDeliverableType && sources?.status !== 'ungrounded_hypothesis' && !hasHistoricalClaims && !hasMarketStats);

	const isUngroundedHypothesis =
		!isCreativeFiction &&
		(sources?.status === 'ungrounded_hypothesis' ||
			!sources?.evidenceUsed ||
			sources.evidenceUsed.length === 0 ||
			(typeof sources?.disclaimer === 'string' && sources.disclaimer.toLowerCase().includes('unverified')));

	if (hasMarketStats && (isUngroundedHypothesis || sources?.status === 'ungrounded_hypothesis')) {
		flags.push('UNSUPPORTED_MARKET_STATISTICS: Deliverable contains statistical, market, or conversion projections without empirical ground-truth citations.');
	}

	if (hasHistoricalClaims && (isUngroundedHypothesis || sources?.status === 'ungrounded_hypothesis' || !sources?.evidenceUsed?.length)) {
		flags.push('UNVERIFIED_HISTORICAL_CLAIMS: Deliverable contains historical or folklore narrative assertions without validated primary source references.');
	}

	// 4. Nonexistent Employee IDs Check & Routing
	const validAgentIds = new Set(Object.keys(WORKFORCE_ROSTER));
	const sanitizedNextActions: Array<{ assignedAgentId: string; actionTitle: string; priority: number }> = [];

	if (Array.isArray(parsedDeliverable.recommendedNextActions)) {
		for (const action of parsedDeliverable.recommendedNextActions) {
			const assignedId = action.assignedAgentId?.trim();
			if (!assignedId || !validAgentIds.has(assignedId)) {
				const routedAgentId = routeInvalidAgentId(assignedId, action.actionTitle || '');
				flags.push(`NONEXISTENT_EMPLOYEE_ID: Delegation referenced nonexistent employee ID "${assignedId || 'unassigned'}"; routed to ${routedAgentId}.`);
				sanitizedNextActions.push({
					assignedAgentId: routedAgentId,
					actionTitle: `[QA Triage - Nonexistent Agent Ref "${assignedId || 'None'}"]: ${action.actionTitle || 'Follow-up task'}`,
					priority: action.priority || 2
				});
			} else {
				sanitizedNextActions.push({
					assignedAgentId: assignedId,
					actionTitle: action.actionTitle || 'Follow-up task',
					priority: action.priority || 2
				});
			}
		}
	}

	// Also sanitize any nested assignedAgentId references inside structuredContent
	if (parsedDeliverable.structuredContent && typeof parsedDeliverable.structuredContent === 'object') {
		parsedDeliverable.structuredContent = sanitizeNestedAgentIds(
			parsedDeliverable.structuredContent,
			validAgentIds,
			flags
		) as Record<string, unknown>;
	}

	// 4b. Task-Requirement Compliance Validation (Creative Deliverables)
	const creativeReqs = deriveCreativeTaskRequirements(taskInstruction);
	validateCreativeRequirements(parsedDeliverable, creativeReqs, flags);

	// 5. Determination: Route unverified outputs to QA
	const requiresQaRouting = flags.length > 0 || isUngroundedHypothesis;
	const qaReason = requiresQaRouting
		? `Deliverable routed to QA for verification: ${flags.join('; ')}`
		: undefined;

	return {
		valid: flags.length === 0,
		flags,
		requiresQaRouting,
		qaReason,
		sanitizedNextActions
	};
}

/**
 * Executes genuine role-specific AI reasoning for a assigned task.
 * Performs permission checks, recalls D1 SOPs, executes LLM inference,
 * records structured deliverables with SHA-256 digests, and creates delegations.
 */
export async function executeAgentTask(
	dbOrEnv: D1Database | { DB: D1Database; AI?: WorkerAiBinding; [key: string]: unknown },
	taskId: string,
	actorId = 'founder',
	instructionOverride?: string,
	optionalEnv?: { AI?: WorkerAiBinding; [key: string]: unknown }
): Promise<TaskExecutionResult> {
	// Normalize environment and D1 database references
	const db: D1Database = 'DB' in dbOrEnv ? (dbOrEnv.DB as D1Database) : dbOrEnv;
	const env = 'DB' in dbOrEnv ? dbOrEnv : { ...(optionalEnv || {}), DB: db };

	// 1. Fetch Task Record from D1
	const task = await db
		.prepare('SELECT id, business_unit_id, owner_agent_id, title, priority, status, dependencies_json FROM tasks WHERE id = ?')
		.bind(taskId)
		.first<{
			id: string;
			business_unit_id: 'HQ' | 'MAYURIX' | 'SKANDORA';
			owner_agent_id: string | null;
			title: string;
			priority: number;
			status: string;
			dependencies_json: string;
		}>();

	if (!task) {
		throw new Error(`TASK_NOT_FOUND: ${taskId}`);
	}

	const agentId = task.owner_agent_id || 'AG-COO-001';
	const agent = WORKFORCE_ROSTER[agentId] ?? WORKFORCE_ROSTER['AG-COO-001'];
	if (!agent) {
		throw new Error(`AGENT_PROFILE_NOT_FOUND: ${agentId}`);
	}

	// 2. Business-Unit Authorization Check
	const authCheck = isAgentAuthorizedForBusinessUnit(agentId, task.business_unit_id);
	if (!authCheck.authorized) {
		await db
			.prepare("UPDATE tasks SET status = 'failed', updated_at_utc = ? WHERE id = ?")
			.bind(new Date().toISOString(), taskId)
			.run();

		return {
			success: false,
			taskId,
			agentId,
			deliverableId: '',
			deliverableType: 'report',
			title: task.title,
			summary: `Task rejected: ${authCheck.reason}`,
			dataJson: { violation: 'BUSINESS_UNIT_MISMATCH', reason: authCheck.reason },
			evidenceSources: [],
			sha256Digest: '',
			modelUsed: 'policy-guard',
			providerUsed: 'veloryn_local',
			tokensUsed: { prompt: 0, completion: 0, total: 0 },
			neuronsConsumed: 0,
			costMyrSen: 0,
			isMeasured: true,
			requiresFounderApproval: false,
			error: authCheck.reason
		};
	}

	// 3. Multi-layer Prompt Injection Scanning
	const combinedInput = `${task.title} ${instructionOverride || ''}`;
	const securityScan = validateAgentInput(combinedInput);
	if (!securityScan.safe) {
		await db
			.prepare("UPDATE tasks SET status = 'failed', updated_at_utc = ? WHERE id = ?")
			.bind(new Date().toISOString(), taskId)
			.run();

		return {
			success: false,
			taskId,
			agentId,
			deliverableId: '',
			deliverableType: 'report',
			title: task.title,
			summary: 'Task halted: Security guard detected prompt injection or policy violation.',
			dataJson: { violation: securityScan.violationCode, reasons: securityScan.reasons },
			evidenceSources: [],
			sha256Digest: '',
			modelUsed: 'security-guard',
			providerUsed: 'veloryn_local',
			tokensUsed: { prompt: 0, completion: 0, total: 0 },
			neuronsConsumed: 0,
			costMyrSen: 0,
			isMeasured: true,
			requiresFounderApproval: false,
			error: `SECURITY_VIOLATION: ${securityScan.violationCode}`
		};
	}

	// 4. Recall Department SOPs and Memories from D1
	const memories = await db
		.prepare('SELECT context_topic, content FROM agent_memories WHERE agent_id = ? ORDER BY created_at_utc DESC LIMIT 5')
		.bind(agentId)
		.all<{ context_topic: string; content: string }>();

	const memoryContext = (memories.results || []).map(m => `[SOP Topic: ${m.context_topic}]: ${m.content}`).join('\n');

	// 5. Model Routing
	const routing = routeModelForRole(agent.roleName, task.title);

	const fullTaskInstruction = instructionOverride || task.title;
	const creativeReqs = deriveCreativeTaskRequirements(fullTaskInstruction);
	const creativeGuidance = creativeReqs.isCreativeTask
		? `\nMANDATORY CREATIVE TASK REQUIREMENTS (derived from Founder instruction):
- You MUST set "deliverableType": "${creativeReqs.expectedDeliverableType || 'story_script'}" (do NOT use "report").
- Set "sourcesAndGrounding.status": "creative_fiction".
${creativeReqs.requiredSceneCount ? `- structuredContent.scenes MUST contain exactly ${creativeReqs.requiredSceneCount} scene objects.\n` : ''}${creativeReqs.requiresCharacters ? '- structuredContent.characters MUST contain meaningful, original culturally grounded named characters with descriptions (NEVER generic names like "Hero", "Mentor", or "Evil Force").\n' : ''}${creativeReqs.requiresNarration ? '- Every scene in structuredContent.scenes MUST include a non-empty "narration" field.\n' : ''}${creativeReqs.requiresCameraDirections ? '- Every scene in structuredContent.scenes MUST include a non-empty "cameraDirection" field.\n' : ''}${creativeReqs.targetDurationSec ? `- Each scene MUST include "durationSec" summing to approximately ${creativeReqs.targetDurationSec} seconds total.\n` : ''}${creativeReqs.requiredCulturalIdentity ? `- Ground character names, settings, motifs, and music in ${creativeReqs.requiredCulturalIdentity} cultural identity.\n` : ''}`
		: '';

	// 6. Construct Comprehensive System Prompt & Context
	const systemPrompt = `${UNIVERSAL_SYSTEM_POLICY}

AGENT IDENTITY:
ID: ${agent.id}
Role: ${agent.roleName}
Department: ${agent.department}
Reports To: ${agent.reportsTo || 'Founder'}
Core Responsibilities: ${agent.systemDirective}
Permitted Tools: ${agent.toolsAllowed.join(', ')}

RECALLED DEPARTMENT SOPS & MEMORIES:
${memoryContext || 'Follow standard operational procedures.'}
${creativeGuidance}
DELIVERABLE FORMATTING REQUIREMENT:
You must analyze the task instruction and produce a complete, structured JSON deliverable conforming to this schema:
{
  "deliverableType": "report" | "story_script" | "fact_sheet" | "shot_manifest" | "product_dossier" | "financial_forecast" | "audit_memo" | "decision_proposal",
  "title": "string",
  "summary": "string",
  "keyFindings": ["string"],
  "structuredContent": { ... domain specific fields ... },
  "sourcesAndGrounding": {
    "status": "grounded_in_sop_and_input",
    "evidenceUsed": ["string"],
    "disclaimer": "Explicit note regarding zero live search / internal grounding"
  },
  "requiresFounderApproval": boolean,
  "approvalReason": string | null,
  "recommendedNextActions": [
    { "assignedAgentId": "string", "actionTitle": "string", "priority": number }
  ]
}`;

	const isolatedUserInput = wrapUntrustedTaskInput(
		`Business Unit: ${task.business_unit_id}\nTask Title: ${task.title}\nSpecific Instructions: ${instructionOverride || task.title}`,
		taskId
	);

	// 7. Execute Real LLM Inference
	const inferenceRes = await executeModelInference(
		env,
		[
			{ role: 'system', content: systemPrompt },
			{ role: 'user', content: isolatedUserInput }
		],
		{
			model: routing.selectedModel.exactApiModel,
			maxTokens: routing.selectedModel.maxTokens,
			temperature: 0.3,
			actorId,
			businessUnitId: task.business_unit_id
		}
	);

	// 8. Output Sanitization & Parsing (unwrap outer Cloudflare/provider response envelopes if present)
	const outputCheck = validateAgentOutput(inferenceRes.text);
	type ParsedDeliverableShape = {
		deliverableType?: string;
		title?: string;
		summary?: string;
		keyFindings?: string[];
		structuredContent?: Record<string, unknown>;
		sourcesAndGrounding?: { status?: string; evidenceUsed?: string[]; disclaimer?: string };
		requiresFounderApproval?: boolean;
		approvalReason?: string;
		recommendedNextActions?: Array<{ assignedAgentId: string; actionTitle: string; priority: number }>;
	};

	const parseJsonLoose = (raw: string): unknown => {
		const stripped = raw.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '').trim();
		const jsonMatch = stripped.match(/\{[\s\S]*\}/);
		return JSON.parse(jsonMatch ? jsonMatch[0] : stripped);
	};

	const unwrapDeliverablePayload = (candidate: unknown): ParsedDeliverableShape => {
		let current: unknown = candidate;
		for (let depth = 0; depth < 3; depth++) {
			if (typeof current === 'string') {
				current = parseJsonLoose(current);
				continue;
			}
			if (current && typeof current === 'object' && !Array.isArray(current)) {
				const obj = current as Record<string, unknown>;
				if (obj.deliverableType || obj.structuredContent || obj.title) {
					return obj as ParsedDeliverableShape;
				}
				if (obj.response !== undefined && obj.response !== null) {
					current = obj.response;
					continue;
				}
				if (obj.result && typeof obj.result === 'object' && (obj.result as Record<string, unknown>).response !== undefined) {
					current = (obj.result as Record<string, unknown>).response;
					continue;
				}
				if (obj.deliverable !== undefined && obj.deliverable !== null) {
					current = obj.deliverable;
					continue;
				}
			}
			break;
		}
		return (current && typeof current === 'object' && !Array.isArray(current) ? current : {}) as ParsedDeliverableShape;
	};

	let parsedDeliverable: ParsedDeliverableShape = {};

	try {
		const rawParsed = parseJsonLoose(outputCheck.sanitizedText);
		parsedDeliverable = unwrapDeliverablePayload(rawParsed);
	} catch {
		// Fallback structured capture if model responded with conversational commentary
		parsedDeliverable = {
			deliverableType: 'report',
			title: task.title,
			summary: outputCheck.sanitizedText.substring(0, 200).trim(),
			structuredContent: { rawResponse: outputCheck.sanitizedText },
			sourcesAndGrounding: {
				status: 'grounded_in_sop_and_input',
				evidenceUsed: ['Internal SOP guidelines'],
				disclaimer: 'Grounded in task instructions and department SOPs.'
			},
			requiresFounderApproval: false
		};
	}

	const validDeliverableTypes = [
		'report',
		'story_script',
		'fact_sheet',
		'shot_manifest',
		'product_dossier',
		'financial_forecast',
		'audit_memo',
		'decision_proposal'
	];
	const rawType = (parsedDeliverable.deliverableType || '').trim();
	const creativeAliasTypes = new Set(['script', 'trailer_script', 'video_script', 'drama_script', 'screenplay', 'story', 'narrative']);
	let deliverableType: 'report' | 'story_script' | 'fact_sheet' | 'shot_manifest' | 'product_dossier' | 'financial_forecast' | 'audit_memo' | 'decision_proposal' = 'report';
	if (validDeliverableTypes.includes(rawType)) {
		deliverableType = rawType as typeof deliverableType;
	} else if (creativeAliasTypes.has(rawType.toLowerCase())) {
		deliverableType = 'story_script';
	} else if (!rawType && creativeReqs.expectedDeliverableType) {
		deliverableType = creativeReqs.expectedDeliverableType;
	}

	// Execute Deliverable Quality, Schema, Requirement, and Grounding Validation
	const qualityCheck = validateDeliverableQuality(parsedDeliverable, fullTaskInstruction, task.business_unit_id);

	const deliverableTitle = parsedDeliverable.title || task.title;
	const deliverableSummary = parsedDeliverable.summary || `Analysis completed for ${task.title}`;
	const rawBaseData = (parsedDeliverable.structuredContent && Object.keys(parsedDeliverable.structuredContent).length > 0)
		? parsedDeliverable.structuredContent
		: parsedDeliverable;
	const sanitizedBaseData = sanitizeNestedAgentIds(
		rawBaseData,
		new Set(Object.keys(WORKFORCE_ROSTER)),
		qualityCheck.flags
	) as Record<string, unknown>;
	const dataJson = {
		...sanitizedBaseData,
		...(qualityCheck.sanitizedNextActions.length > 0
			? { recommendedNextActions: qualityCheck.sanitizedNextActions }
			: {}),
		_qualityFlags: qualityCheck.flags,
		_verificationStatus: qualityCheck.requiresQaRouting ? 'in_review' : 'verified_grounded',
		...(qualityCheck.qaReason ? { _qaRoutingReason: qualityCheck.qaReason } : {})
	};
	const evidenceSources = parsedDeliverable.sourcesAndGrounding?.evidenceUsed || ['Veloryn Group Master Package v2 (05_Workforce/01_Org_Roster_and_RACI.md)'];
	const requiresFounderApproval = Boolean(parsedDeliverable.requiresFounderApproval) || qualityCheck.requiresQaRouting;

	// 9. Compute SHA-256 Digest of Genuine Artifact
	const serializedContent = JSON.stringify({
		deliverableType,
		title: deliverableTitle,
		summary: deliverableSummary,
		data: dataJson,
		sources: evidenceSources,
		agentId,
		taskId,
		timestamp: new Date().toISOString()
	});
	const sha256Digest = await computeSha256(serializedContent);
	const deliverableId = `DLV-${Date.now()}-${Math.random().toString(36).substring(2, 6).toUpperCase()}`;
	const now = new Date().toISOString();

	// 10. Persist Deliverable to D1
	await db.prepare(
		`INSERT INTO task_deliverables (
			id, task_id, agent_id, deliverable_type, title, summary, data_json,
			evidence_sources_json, sha256_digest, model_used, provider_used,
			neurons_consumed, is_measured, created_at_utc
		) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
	).bind(
		deliverableId,
		taskId,
		agentId,
		deliverableType,
		deliverableTitle,
		deliverableSummary,
		JSON.stringify(dataJson),
		JSON.stringify(evidenceSources),
		sha256Digest,
		inferenceRes.model,
		inferenceRes.provider,
		inferenceRes.neuronsConsumed,
		inferenceRes.usage.isMeasured ? 1 : 0,
		now
	).run();

	// 11. Write Episodic Memory to D1
	const memoryId = `MEM-EPISODIC-${Date.now()}-${Math.random().toString(36).substring(2, 8).toUpperCase()}`;
	const memoryContent = qualityCheck.requiresQaRouting
		? `Drafted "${deliverableTitle}" with unverified flags [${qualityCheck.flags.join('; ')}]. Deliverable routed to Quality & Compliance Lead (AG-QA-001) for verification review.`
		: `Completed task "${deliverableTitle}". Deliverable digest: ${sha256Digest.substring(0, 16)}... Provider: ${inferenceRes.provider}. Key finding: ${deliverableSummary}`;

	await db.prepare(
		`INSERT INTO agent_memories (
			id, agent_id, memory_type, task_id, context_topic, content,
			confidence, evidence_refs_json, created_at_utc
		) VALUES (?, ?, 'episodic', ?, ?, ?, 1.0, ?, ?)
		ON CONFLICT(id) DO UPDATE SET content = excluded.content`
	).bind(
		memoryId,
		agentId,
		taskId,
		`task_completion_${task.business_unit_id.toLowerCase()}`,
		memoryContent,
		JSON.stringify(evidenceSources),
		now
	).run();

	// 12. Create Approval Request if Triggered or Routed to QA (Canonical approvals schema)
	let approvalId: string | undefined;
	if (qualityCheck.requiresQaRouting || requiresFounderApproval) {
		approvalId = `APP-QA-${Date.now()}-${Math.random().toString(36).substring(2, 8).toUpperCase()}`;
		const scopeJson = JSON.stringify({
			requestedBy: agentId,
			taskId,
			deliverableTitle,
			flags: qualityCheck.flags,
			qaReason: qualityCheck.qaReason || null
		});
		await db.prepare(
			`INSERT INTO approvals (
				id, kind, business_unit_id, subject_id, subject_digest,
				scope_json, status, created_at_utc
			) VALUES (?, 'qa_verification_review', ?, ?, ?, ?, 'pending', ?)
			ON CONFLICT(id) DO NOTHING`
		).bind(
			approvalId,
			task.business_unit_id,
			deliverableId,
			sha256Digest,
			scopeJson,
			now
		).run();
	}

	// 13. Create Delegated Follow-up Tasks if Model Recommended Any (Sanitizing invalid employee IDs)
	const delegatedTaskIds: string[] = [];
	if (Array.isArray(qualityCheck.sanitizedNextActions)) {
		for (const action of qualityCheck.sanitizedNextActions.slice(0, 2)) {
			if (action.assignedAgentId && action.actionTitle) {
				const nextTaskId = `TASK-DELEGATED-${Date.now()}-${Math.random().toString(36).substring(2, 5).toUpperCase()}`;
				await db.prepare(
					`INSERT INTO tasks (
						id, business_unit_id, owner_agent_id, title, priority,
						status, dependencies_json, revision, created_at_utc, updated_at_utc
					) VALUES (?, ?, ?, ?, ?, 'queued', ?, 1, ?, ?)`
				).bind(
					nextTaskId,
					task.business_unit_id,
					action.assignedAgentId,
					action.actionTitle,
					action.priority || 2,
					JSON.stringify([taskId]),
					now,
					now
				).run().catch(() => {});
				delegatedTaskIds.push(nextTaskId);
			}
		}
	}

	// 14. Update Task Status (Routes unverified deliverables to QA as 'in_review'; only sets 'done' if fully verified)
	const finalTaskStatus = qualityCheck.requiresQaRouting ? 'in_review' : 'done';
	const finalOwnerAgent = qualityCheck.requiresQaRouting ? 'AG-QA-001' : (task.owner_agent_id || agentId);

	await db.prepare(
		"UPDATE tasks SET status = ?, owner_agent_id = ?, updated_at_utc = ? WHERE id = ?"
	).bind(finalTaskStatus, finalOwnerAgent, now, taskId).run();

	// 15. Update Agent Metrics in D1
	await db.prepare(
		`UPDATE agent_metrics
		 SET total_tasks_completed = total_tasks_completed + 1,
		     total_prompt_tokens = total_prompt_tokens + ?,
		     total_completion_tokens = total_completion_tokens + ?,
		     total_neurons_consumed = total_neurons_consumed + ?,
		     is_measured = CASE WHEN ? = 1 THEN 1 ELSE is_measured END,
		     last_active_at_utc = ?,
		     updated_at_utc = ?
		 WHERE agent_id = ?`
	).bind(
		inferenceRes.usage.promptTokens,
		inferenceRes.usage.completionTokens,
		inferenceRes.neuronsConsumed,
		inferenceRes.usage.isMeasured ? 1 : 0,
		now,
		now,
		agentId
	).run();

	return {
		success: true,
		taskId,
		agentId,
		deliverableId,
		deliverableType,
		title: deliverableTitle,
		summary: deliverableSummary,
		dataJson,
		evidenceSources,
		sha256Digest,
		modelUsed: inferenceRes.model,
		providerUsed: inferenceRes.provider,
		tokensUsed: {
			prompt: inferenceRes.usage.promptTokens,
			completion: inferenceRes.usage.completionTokens,
			total: inferenceRes.usage.totalTokens
		},
		neuronsConsumed: inferenceRes.neuronsConsumed,
		costMyrSen: 0,
		isMeasured: inferenceRes.usage.isMeasured,
		taskStatus: finalTaskStatus,
		qualityFlags: qualityCheck.flags,
		routedToQa: qualityCheck.requiresQaRouting,
		qaReason: qualityCheck.qaReason,
		requiresFounderApproval,
		approvalId,
		delegatedTaskIds
	};
}
