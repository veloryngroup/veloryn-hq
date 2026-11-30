/**
 * Veloryn Group - Stage G3 Model Routing, Quota & Free-Tier Engine
 * Strictly enforces RM0.00 realized external expenditure and routes to available zero-cost models.
 */

export interface ModelPolicy {
	id: string;
	providerId: string;
	exactApiModel: string;
	tier: 'free' | 'paid_prohibited';
	maxTokens: number;
	costPerMillionSen: number;
	bestFor: 'general' | 'creative' | 'analytical' | 'deterministic' | 'fast';
}

export const FREE_TIER_MODELS: Record<string, ModelPolicy> = {
	'local-deterministic': {
		id: 'local-deterministic',
		providerId: 'veloryn_local',
		exactApiModel: 'veloryn-rule-engine-v1',
		tier: 'free',
		maxTokens: 4096,
		costPerMillionSen: 0,
		bestFor: 'deterministic'
	},
	'cf-llama-3-8b': {
		id: 'cf-llama-3-8b',
		providerId: 'cloudflare_free',
		exactApiModel: '@cf/meta/llama-3-8b-instruct',
		tier: 'free',
		maxTokens: 2048,
		costPerMillionSen: 0,
		bestFor: 'general'
	},
	'cf-mistral-7b': {
		id: 'cf-mistral-7b',
		providerId: 'cloudflare_free',
		exactApiModel: '@cf/mistral/mistral-7b-instruct-v0.1',
		tier: 'free',
		maxTokens: 2048,
		costPerMillionSen: 0,
		bestFor: 'analytical'
	},
	'cf-qwen-1.5-7b': {
		id: 'cf-qwen-1.5-7b',
		providerId: 'cloudflare_free',
		exactApiModel: '@cf/qwen/qwen1.5-7b-chat',
		tier: 'free',
		maxTokens: 2048,
		costPerMillionSen: 0,
		bestFor: 'creative'
	},
	'gemini-1.5-flash-free': {
		id: 'gemini-1.5-flash-free',
		providerId: 'google_free',
		exactApiModel: 'gemini-1.5-flash',
		tier: 'free',
		maxTokens: 8192,
		costPerMillionSen: 0,
		bestFor: 'fast'
	}
};

export interface ModelRoutingDecision {
	selectedModel: ModelPolicy;
	reason: string;
	costMyrSen: 0; // Guaranteed 0 sen
	maxTurnsAllowed: number;
}

/**
 * Routes a task or meeting turn to the optimal free-tier AI model.
 * Fails closed if any paid model is requested without authorized reservation.
 */
export function routeModelForRole(
	roleName: string,
	_taskType?: string,
	preferredModelId?: string
): ModelRoutingDecision {
	const defaultModel: ModelPolicy = FREE_TIER_MODELS['local-deterministic'] ?? {
		id: 'local-deterministic',
		providerId: 'veloryn_local',
		exactApiModel: 'veloryn-rule-engine-v1',
		tier: 'free',
		maxTokens: 4096,
		costPerMillionSen: 0,
		bestFor: 'deterministic'
	};
	if (preferredModelId) {
		const model = FREE_TIER_MODELS[preferredModelId];
		if (model) {
			return {
				selectedModel: model,
				reason: `Requested preferred free-tier model ${preferredModelId}`,
				costMyrSen: 0,
				maxTurnsAllowed: 4
			};
		}
	}

	// Role-specific routing optimization
	switch (roleName) {
		case 'Creative Director':
		case 'Historical Story Editor':
			return {
				selectedModel: FREE_TIER_MODELS['cf-qwen-1.5-7b'] ?? defaultModel,
				reason: 'Routed to multilingual creative model for rich storytelling and historical narrative',
				costMyrSen: 0,
				maxTurnsAllowed: 4
			};

		case 'Finance & Budget':
		case 'Internal Auditor':
		case 'Quality & Compliance':
			return {
				selectedModel: defaultModel,
				reason: 'Routed to deterministic rule engine for zero-hallucination arithmetic and compliance logic',
				costMyrSen: 0,
				maxTurnsAllowed: 4
			};

		case 'Strategy Analyst':
		case 'Model Intelligence':
		case 'Affiliate Researcher':
			return {
				selectedModel: FREE_TIER_MODELS['cf-mistral-7b'] ?? defaultModel,
				reason: 'Routed to analytical reasoning model for structured data evaluation and trend synthesis',
				costMyrSen: 0,
				maxTurnsAllowed: 4
			};

		default:
			return {
				selectedModel: FREE_TIER_MODELS['cf-llama-3-8b'] ?? defaultModel,
				reason: 'Routed to general instruction model for operational coordination and task execution',
				costMyrSen: 0,
				maxTurnsAllowed: 4
			};
	}
}

/**
 * Estimates token counts conservatively from text (roughly 4 characters per token)
 */
export function estimateTokens(text: string): number {
	if (!text) return 0;
	return Math.ceil(text.length / 4);
}
