/**
 * Veloryn Group — MVP-2B.6 RM0 Provider-Ready Cinematic Engine
 *
 * Status: CINEMATIC_ENGINE_PROVIDER_READY
 * Real Video Validation: DEFERRED_TO_MVP4
 * Paid Media Generation: DISABLED by default (PAID_MEDIA_GENERATION_ENABLED = false)
 */

import { type D1Database, type D1PreparedStatement, prepareAuditEventStatement } from './db.js';

export const CINEMATIC_ENGINE_STATUS = 'CINEMATIC_ENGINE_PROVIDER_READY' as const;
export const REAL_VIDEO_VALIDATION_STATUS = 'DEFERRED_TO_MVP4' as const;
export const DEFAULT_PAID_MEDIA_GENERATION_ENABLED = false;
export const HARD_CAPITAL_CEILING_SEN = 20000; // RM200.00

export type VideoProviderId = 'FAL' | 'RUNWAY' | 'GOOGLE_VEO' | 'KLING' | 'SEEDANCE' | 'FUTURE_PROVIDER' | 'MOCK_VIDEO_PROVIDER';

export type VideoAssetState =
	| 'PLANNED'
	| 'KEYFRAME_READY'
	| 'VIDEO_GENERATION_PENDING'
	| 'VIDEO_GENERATING'
	| 'VIDEO_GENERATED'
	| 'VIDEO_QA_PENDING'
	| 'VIDEO_QA_PASSED'
	| 'VIDEO_QA_FAILED'
	| 'REGENERATION_REQUIRED'
	| 'FOUNDER_REVIEW'
	| 'ANIMATED_STILL_FALLBACK';

export interface CanonicalMotionSpec {
	visualComposition: string;
	subjectMotion: string;
	cameraMotion: string;
	environmentalMotion: string;
	continuityConstraints: string[];
	speed?: 'slow' | 'measured' | 'dynamic';
	emotionalIntent?: string;
}

export interface AgentAttributionRecord {
	agent_id: string;
	job_id: string;
	business_unit_id: 'MAYURIX' | 'SKANDORA';
	action_type: string;
	input_reference: string;
	output_reference: string;
	model: string;
	provider: string;
	quota_used: number;
	cost_sen: number;
	timestamp_utc: string;
	decision: string;
	handoff_from?: string;
	handoff_to?: string;
	approval_state: string;
}

export interface VideoReferenceInput {
	referenceId: string;
	role: 'character' | 'object' | 'environment';
	sha256Digest: string;
	storagePath?: string;
}

export interface ImageToVideoRequest {
	businessUnitId: 'MAYURIX' | 'SKANDORA';
	projectId: string;
	episodeId: string;
	sceneId: string;
	shotId: string;
	startingKeyframe: { sha256Digest: string; path: string; width: number; height: number };
	endingKeyframe?: { sha256Digest: string; path: string; width: number; height: number };
	characterReferences: VideoReferenceInput[];
	objectReferences: VideoReferenceInput[];
	environmentReferences: VideoReferenceInput[];
	motionPrompt: string;
	negativePrompt: string;
	motionSpec: CanonicalMotionSpec;
	durationSec: number;
	aspectRatio: '9:16' | '16:9' | '1:1';
	requestedResolution: '720p' | '768p' | '1080p';
	seed?: number;
	continuityMetadata: string[];
	qualityProfile: 'draft' | 'standard' | 'cinematic';
	maxAllowedCostSen: number;
	preferredProviderId?: VideoProviderId;
	preferredModelId?: string;
	paidMediaGenerationEnabled?: boolean;
	approvedProductionBudgetSen?: number;
	spentBudgetSen?: number;
	agentAttribution?: AgentAttributionRecord;
}

export interface ImageToVideoResult {
	success: boolean;
	provider: VideoProviderId;
	model: string;
	providerRequestId: string;
	jobStatus: 'queued' | 'generating' | 'succeeded' | 'failed' | 'blocked';
	outputAssetReference?: {
		path: string;
		sha256Digest: string;
		mimeType: 'video/mp4';
		classification: 'AI_GENERATED_VIDEO' | 'ENGINEERING_FIXTURE';
	};
	durationSec: number;
	dimensions: { width: number; height: number };
	generationTimestampUtc: string;
	latencyMs: number;
	quotaConsumption: number;
	monetaryCostSen: number;
	referenceAssetsUsed: string[];
	referenceConditioningStatus: 'APPLIED' | 'REFERENCE_CONDITIONING_UNAVAILABLE';
	promptProvenance: {
		compiledPrompt: string;
		negativePrompt: string;
		motionSpec: CanonicalMotionSpec;
	};
	modelParameters: Record<string, unknown>;
	failureReason?: string;
	retryEligibility: boolean;
	contentRightsMetadata: {
		commercialUsePermitted: boolean;
		watermarked: boolean;
		licenseClassification: string;
	};
	isMockFixture: boolean;
	mockMarkers?: {
		MOCK_PROVIDER: true;
		NOT_REAL_AI_GENERATED_VIDEO: true;
		classification: 'ENGINEERING_FIXTURE' | 'MOCK_VIDEO_PROVIDER_OUTPUT';
	};
}

export interface ImageToVideoProvider {
	readonly providerId: VideoProviderId;
	readonly isPaidProvider: boolean;
	generateVideoShot(request: ImageToVideoRequest): Promise<ImageToVideoResult>;
}

export interface VideoProviderCapabilityEntry {
	providerId: Exclude<VideoProviderId, 'MOCK_VIDEO_PROVIDER'>;
	displayName: string;
	defaultModel: string;
	imageToVideo: boolean;
	textToVideo: boolean;
	referenceImageSupport: boolean;
	startEndFrameSupport: boolean;
	maxDurationSec: number;
	supportedAspectRatios: Array<'9:16' | '16:9' | '1:1'>;
	resolutions: Array<'720p' | '768p' | '1080p'>;
	audioGeneration: boolean;
	estimatedCostPerSecSen: number;
	commercialSuitability: 'commercial_on_paid_api' | 'verify_at_mvp4';
	enabled: boolean;
	credentialConfigured: boolean;
	productionApproved: boolean;
}

export const VIDEO_PROVIDER_REGISTRY: Record<Exclude<VideoProviderId, 'MOCK_VIDEO_PROVIDER'>, VideoProviderCapabilityEntry> = {
	FAL: {
		providerId: 'FAL',
		displayName: 'fal.ai Gateway (MiniMax H3 Max Turbo 768P)',
		defaultModel: 'minimax/h3-max-turbo/image-to-video',
		imageToVideo: true,
		textToVideo: false,
		referenceImageSupport: true,
		startEndFrameSupport: false,
		maxDurationSec: 10,
		supportedAspectRatios: ['9:16', '16:9', '1:1'],
		resolutions: ['768p'],
		audioGeneration: false,
		estimatedCostPerSecSen: 18, // $0.04/sec * 4.50 MYR/USD = 18 sen/sec ($0.24 / RM1.08 per 6s)
		commercialSuitability: 'commercial_on_paid_api',
		enabled: false,
		credentialConfigured: false,
		productionApproved: false,
	},
	RUNWAY: {
		providerId: 'RUNWAY',
		displayName: 'Runway Dev API (Gen-4 Turbo / Gen-4.5)',
		defaultModel: 'gen4_turbo',
		imageToVideo: true,
		textToVideo: true,
		referenceImageSupport: true,
		startEndFrameSupport: true,
		maxDurationSec: 10,
		supportedAspectRatios: ['9:16', '16:9', '1:1'],
		resolutions: ['720p', '1080p'],
		audioGeneration: false,
		estimatedCostPerSecSen: 23, // ~USD 0.05/sec
		commercialSuitability: 'commercial_on_paid_api',
		enabled: false,
		credentialConfigured: false,
		productionApproved: false,
	},
	GOOGLE_VEO: {
		providerId: 'GOOGLE_VEO',
		displayName: 'Google Gemini API (Veo 3 / 3.1 Fast)',
		defaultModel: 'veo-3.1-fast-generate-preview',
		imageToVideo: true,
		textToVideo: true,
		referenceImageSupport: true,
		startEndFrameSupport: false,
		maxDurationSec: 8,
		supportedAspectRatios: ['9:16', '16:9'],
		resolutions: ['720p', '1080p'],
		audioGeneration: true,
		estimatedCostPerSecSen: 68, // ~USD 0.15/sec
		commercialSuitability: 'commercial_on_paid_api',
		enabled: false,
		credentialConfigured: false,
		productionApproved: false,
	},
	KLING: {
		providerId: 'KLING',
		displayName: 'Kling AI Developer API',
		defaultModel: 'kling-v3',
		imageToVideo: true,
		textToVideo: true,
		referenceImageSupport: true,
		startEndFrameSupport: true,
		maxDurationSec: 10,
		supportedAspectRatios: ['9:16', '16:9', '1:1'],
		resolutions: ['720p', '1080p'],
		audioGeneration: true,
		estimatedCostPerSecSen: 35,
		commercialSuitability: 'commercial_on_paid_api',
		enabled: false,
		credentialConfigured: false,
		productionApproved: false,
	},
	SEEDANCE: {
		providerId: 'SEEDANCE',
		displayName: 'ByteDance Seedance (BytePlus Ark)',
		defaultModel: 'seedance-2.0',
		imageToVideo: true,
		textToVideo: true,
		referenceImageSupport: true,
		startEndFrameSupport: true,
		maxDurationSec: 10,
		supportedAspectRatios: ['9:16', '16:9'],
		resolutions: ['720p', '1080p'],
		audioGeneration: false,
		estimatedCostPerSecSen: 25,
		commercialSuitability: 'commercial_on_paid_api',
		enabled: false,
		credentialConfigured: false,
		productionApproved: false,
	},
	FUTURE_PROVIDER: {
		providerId: 'FUTURE_PROVIDER',
		displayName: 'Future Cloudflare-Native or Open Video Provider',
		defaultModel: 'tbd',
		imageToVideo: true,
		textToVideo: true,
		referenceImageSupport: false,
		startEndFrameSupport: false,
		maxDurationSec: 10,
		supportedAspectRatios: ['9:16'],
		resolutions: ['720p', '1080p'],
		audioGeneration: false,
		estimatedCostPerSecSen: 0,
		commercialSuitability: 'verify_at_mvp4',
		enabled: false,
		credentialConfigured: false,
		productionApproved: false,
	},
};

/**
 * Explicit spending gate: paid video generation is blocked by default until Founder enables and funds an envelope.
 */
export function checkPaidGenerationGate(params: {
	isPaidProvider: boolean;
	paidMediaGenerationEnabled?: boolean;
	estimatedCostSen: number;
	maxAllowedCostSen: number;
	approvedProductionBudgetSen?: number;
	spentBudgetSen?: number;
}): { allowed: boolean; errorCode?: string; reason?: string } {
	if (!params.isPaidProvider && params.estimatedCostSen === 0) {
		return { allowed: true };
	}
	if (!params.paidMediaGenerationEnabled) {
		return {
			allowed: false,
			errorCode: 'FOUNDER_SPENDING_APPROVAL_REQUIRED',
			reason: 'PAID_MEDIA_GENERATION_ENABLED is false; paid video generation is disabled.',
		};
	}
	if (params.estimatedCostSen > params.maxAllowedCostSen) {
		return {
			allowed: false,
			errorCode: 'SHOT_COST_LIMIT_EXCEEDED',
			reason: `Estimated shot cost (${params.estimatedCostSen} sen) exceeds maxAllowedCostSen (${params.maxAllowedCostSen} sen).`,
		};
	}
	if (typeof params.approvedProductionBudgetSen !== 'number' || params.approvedProductionBudgetSen <= 0) {
		return {
			allowed: false,
			errorCode: 'FOUNDER_PRODUCTION_BUDGET_REQUIRED',
			reason: 'An explicit Founder-approved episode production budget envelope is required.',
		};
	}
	const spent = params.spentBudgetSen || 0;
	if (spent + params.estimatedCostSen > params.approvedProductionBudgetSen || spent + params.estimatedCostSen > HARD_CAPITAL_CEILING_SEN) {
		return {
			allowed: false,
			errorCode: 'PRODUCTION_BUDGET_EXCEEDED',
			reason: `Budget envelope exhausted: spent=${spent}, est=${params.estimatedCostSen}, approved=${params.approvedProductionBudgetSen}.`,
		};
	}
	return { allowed: true };
}

/**
 * Provider-neutral motion prompt compiler: translates CanonicalMotionSpec into provider-specific payload.
 */
export function compileMotionPromptForProvider(
	providerId: VideoProviderId,
	spec: CanonicalMotionSpec,
	keyframeContext: { characterNames?: string[]; objectNames?: string[]; worldName?: string }
): { compiledPrompt: string; referenceConditioningSupported: boolean; providerPayload: Record<string, unknown> } {
	const continuity = spec.continuityConstraints.length > 0 ? `Preserve: ${spec.continuityConstraints.join('; ')}.` : '';
	const speed = spec.speed || 'measured';
	const corePrompt = [
		`${spec.visualComposition}.`,
		`Subject motion (${speed}): ${spec.subjectMotion}.`,
		`Camera: ${spec.cameraMotion}.`,
		`Environment motion: ${spec.environmentalMotion}.`,
		spec.emotionalIntent ? `Tone: ${spec.emotionalIntent}.` : '',
		continuity,
	]
		.filter(Boolean)
		.join(' ');

	const entry = providerId !== 'MOCK_VIDEO_PROVIDER' ? VIDEO_PROVIDER_REGISTRY[providerId] : null;
	const refSupported = providerId === 'MOCK_VIDEO_PROVIDER' ? true : Boolean(entry?.referenceImageSupport);

	if (providerId === 'RUNWAY') {
		return {
			compiledPrompt: corePrompt,
			referenceConditioningSupported: refSupported,
			providerPayload: { model: 'gen4_turbo', promptText: corePrompt, ratio: '720:1280' },
		};
	}
	if (providerId === 'GOOGLE_VEO') {
		return {
			compiledPrompt: corePrompt,
			referenceConditioningSupported: refSupported,
			providerPayload: {
				model: 'veo-3.1-fast-generate-preview',
				prompt: corePrompt,
				aspectRatio: '9:16',
				entities: [...(keyframeContext.characterNames || []), ...(keyframeContext.objectNames || [])],
			},
		};
	}
	if (providerId === 'KLING' || providerId === 'SEEDANCE') {
		return {
			compiledPrompt: corePrompt,
			referenceConditioningSupported: refSupported,
			providerPayload: { provider: providerId, prompt: corePrompt, camera_control: spec.cameraMotion },
		};
	}
	return {
		compiledPrompt: corePrompt,
		referenceConditioningSupported: refSupported,
		providerPayload: { prompt: corePrompt },
	};
}

/**
 * Lightweight selection engine: only considers Founder-approved & enabled providers within remaining budget.
 */
export function selectVideoProvider(params: {
	registry?: Record<Exclude<VideoProviderId, 'MOCK_VIDEO_PROVIDER'>, VideoProviderCapabilityEntry>;
	durationSec: number;
	aspectRatio: '9:16' | '16:9' | '1:1';
	requireReferenceConditioning?: boolean;
	remainingBudgetSen: number;
	paidMediaGenerationEnabled: boolean;
}): { selected?: VideoProviderCapabilityEntry; errorCode?: string; reason: string } {
	if (!params.paidMediaGenerationEnabled) {
		return {
			errorCode: 'FOUNDER_SPENDING_APPROVAL_REQUIRED',
			reason: 'PAID_MEDIA_GENERATION_ENABLED is false; no paid video provider may be selected.',
		};
	}
	const reg = params.registry || VIDEO_PROVIDER_REGISTRY;
	const candidates = Object.values(reg).filter(
		(p) =>
			p.enabled &&
			p.productionApproved &&
			p.credentialConfigured &&
			p.imageToVideo &&
			p.supportedAspectRatios.includes(params.aspectRatio) &&
			p.maxDurationSec >= params.durationSec &&
			(!params.requireReferenceConditioning || p.referenceImageSupport) &&
			p.estimatedCostPerSecSen * params.durationSec <= params.remainingBudgetSen
	);
	if (candidates.length === 0) {
		return {
			errorCode: 'NO_APPROVED_PROVIDER_AVAILABLE',
			reason: 'No Founder-approved, enabled, within-budget video provider satisfies the shot requirements.',
		};
	}
	candidates.sort((a, b) => a.estimatedCostPerSecSen - b.estimatedCostPerSecSen);
	const selected = candidates[0];
	if (!selected) {
		return { errorCode: 'NO_APPROVED_PROVIDER_AVAILABLE', reason: 'No provider matched.' };
	}
	return { selected, reason: `Selected ${selected.providerId} within budget envelope.` };
}

/**
 * Canonical Video Asset State Machine
 */
export const VIDEO_ASSET_TRANSITIONS: Record<VideoAssetState, VideoAssetState[]> = {
	PLANNED: ['KEYFRAME_READY'],
	KEYFRAME_READY: ['VIDEO_GENERATION_PENDING', 'ANIMATED_STILL_FALLBACK'],
	VIDEO_GENERATION_PENDING: ['VIDEO_GENERATING', 'ANIMATED_STILL_FALLBACK'],
	VIDEO_GENERATING: ['VIDEO_GENERATED', 'VIDEO_QA_FAILED', 'REGENERATION_REQUIRED'],
	VIDEO_GENERATED: ['VIDEO_QA_PENDING'],
	VIDEO_QA_PENDING: ['VIDEO_QA_PASSED', 'VIDEO_QA_FAILED'],
	VIDEO_QA_PASSED: ['FOUNDER_REVIEW'],
	VIDEO_QA_FAILED: ['REGENERATION_REQUIRED', 'ANIMATED_STILL_FALLBACK'],
	REGENERATION_REQUIRED: ['VIDEO_GENERATION_PENDING', 'ANIMATED_STILL_FALLBACK'],
	FOUNDER_REVIEW: ['REGENERATION_REQUIRED'],
	ANIMATED_STILL_FALLBACK: ['FOUNDER_REVIEW', 'REGENERATION_REQUIRED'],
};

export function validateVideoAssetTransition(from: VideoAssetState, to: VideoAssetState): boolean {
	return VIDEO_ASSET_TRANSITIONS[from]?.includes(to) ?? false;
}

/**
 * Fail-closed wrapper for paid video providers: blocks execution whenever spending gate is false.
 */
export class GatedPaidVideoProviderAdapter implements ImageToVideoProvider {
	readonly providerId: Exclude<VideoProviderId, 'MOCK_VIDEO_PROVIDER'>;
	readonly isPaidProvider = true;

	constructor(providerId: Exclude<VideoProviderId, 'MOCK_VIDEO_PROVIDER'>) {
		this.providerId = providerId;
	}

	async generateVideoShot(request: ImageToVideoRequest): Promise<ImageToVideoResult> {
		const entry = VIDEO_PROVIDER_REGISTRY[this.providerId];
		const estCostSen = entry.estimatedCostPerSecSen * Math.max(1, Math.round(request.durationSec));
		const gate = checkPaidGenerationGate({
			isPaidProvider: true,
			paidMediaGenerationEnabled: request.paidMediaGenerationEnabled ?? DEFAULT_PAID_MEDIA_GENERATION_ENABLED,
			estimatedCostSen: estCostSen,
			maxAllowedCostSen: request.maxAllowedCostSen,
			approvedProductionBudgetSen: request.approvedProductionBudgetSen,
			spentBudgetSen: request.spentBudgetSen,
		});
		const compiled = compileMotionPromptForProvider(this.providerId, request.motionSpec, {});
		if (!gate.allowed) {
			return {
				success: false,
				provider: this.providerId,
				model: entry.defaultModel,
				providerRequestId: `BLOCKED-${request.shotId}-${Date.now()}`,
				jobStatus: 'blocked',
				durationSec: request.durationSec,
				dimensions: request.requestedResolution === '1080p' ? { width: 1080, height: 1920 } : { width: 720, height: 1280 },
				generationTimestampUtc: new Date().toISOString(),
				latencyMs: 0,
				quotaConsumption: 0,
				monetaryCostSen: 0,
				referenceAssetsUsed: [],
				referenceConditioningStatus: compiled.referenceConditioningSupported ? 'APPLIED' : 'REFERENCE_CONDITIONING_UNAVAILABLE',
				promptProvenance: {
					compiledPrompt: compiled.compiledPrompt,
					negativePrompt: request.negativePrompt,
					motionSpec: request.motionSpec,
				},
				modelParameters: compiled.providerPayload,
				failureReason: `${gate.errorCode}: ${gate.reason}`,
				retryEligibility: false,
				contentRightsMetadata: {
					commercialUsePermitted: false,
					watermarked: false,
					licenseClassification: 'BLOCKED_UNAPPROVED_SPEND',
				},
				isMockFixture: false,
			};
		}

		// Live HTTP execution is intentionally deferred to MVP-4 when Founder activates credentials
		return {
			success: false,
			provider: this.providerId,
			model: entry.defaultModel,
			providerRequestId: `DEFERRED-${request.shotId}-${Date.now()}`,
			jobStatus: 'blocked',
			durationSec: request.durationSec,
			dimensions: { width: 720, height: 1280 },
			generationTimestampUtc: new Date().toISOString(),
			latencyMs: 0,
			quotaConsumption: 0,
			monetaryCostSen: 0,
			referenceAssetsUsed: [],
			referenceConditioningStatus: compiled.referenceConditioningSupported ? 'APPLIED' : 'REFERENCE_CONDITIONING_UNAVAILABLE',
			promptProvenance: {
				compiledPrompt: compiled.compiledPrompt,
				negativePrompt: request.negativePrompt,
				motionSpec: request.motionSpec,
			},
			modelParameters: compiled.providerPayload,
			failureReason: 'REAL_VIDEO_GENERATION_DEFERRED_TO_MVP4',
			retryEligibility: false,
			contentRightsMetadata: {
				commercialUsePermitted: false,
				watermarked: false,
				licenseClassification: 'DEFERRED_TO_MVP4',
			},
			isMockFixture: false,
		};
	}
}

/**
 * Strictly non-production mock video provider for workflow/budget/QA tests.
 * Impossible to mistake for real AI-generated video.
 */
export class MockImageToVideoProvider implements ImageToVideoProvider {
	readonly providerId = 'MOCK_VIDEO_PROVIDER' as const;
	readonly isPaidProvider = false;
	private readonly simulateFailureShotIds: Set<string>;

	constructor(options?: { simulateFailureShotIds?: string[] }) {
		this.simulateFailureShotIds = new Set(options?.simulateFailureShotIds || []);
	}

	async generateVideoShot(request: ImageToVideoRequest): Promise<ImageToVideoResult> {
		if (request.businessUnitId !== 'MAYURIX') {
			return {
				success: false,
				provider: this.providerId,
				model: 'mock-i2v-fixture-v1',
				providerRequestId: `MOCK-REQ-${request.shotId}`,
				jobStatus: 'failed',
				durationSec: request.durationSec,
				dimensions: { width: 720, height: 1280 },
				generationTimestampUtc: new Date().toISOString(),
				latencyMs: 1,
				quotaConsumption: 0,
				monetaryCostSen: 0,
				referenceAssetsUsed: [],
				referenceConditioningStatus: 'REFERENCE_CONDITIONING_UNAVAILABLE',
				promptProvenance: { compiledPrompt: request.motionPrompt, negativePrompt: request.negativePrompt, motionSpec: request.motionSpec },
				modelParameters: {},
				failureReason: 'BUSINESS_UNIT_ISOLATION_VIOLATION',
				retryEligibility: false,
				contentRightsMetadata: { commercialUsePermitted: false, watermarked: false, licenseClassification: 'ENGINEERING_FIXTURE_ONLY' },
				isMockFixture: true,
				mockMarkers: { MOCK_PROVIDER: true, NOT_REAL_AI_GENERATED_VIDEO: true, classification: 'MOCK_VIDEO_PROVIDER_OUTPUT' },
			};
		}

		const compiled = compileMotionPromptForProvider(request.preferredProviderId || 'RUNWAY', request.motionSpec, {});
		if (this.simulateFailureShotIds.has(request.shotId)) {
			return {
				success: false,
				provider: this.providerId,
				model: 'mock-i2v-fixture-v1',
				providerRequestId: `MOCK-FAIL-${request.shotId}`,
				jobStatus: 'failed',
				durationSec: request.durationSec,
				dimensions: { width: 720, height: 1280 },
				generationTimestampUtc: new Date().toISOString(),
				latencyMs: 5,
				quotaConsumption: 0,
				monetaryCostSen: 0,
				referenceAssetsUsed: [],
				referenceConditioningStatus: compiled.referenceConditioningSupported ? 'APPLIED' : 'REFERENCE_CONDITIONING_UNAVAILABLE',
				promptProvenance: { compiledPrompt: compiled.compiledPrompt, negativePrompt: request.negativePrompt, motionSpec: request.motionSpec },
				modelParameters: compiled.providerPayload,
				failureReason: 'SIMULATED_SHOT_GENERATION_FAILURE',
				retryEligibility: true,
				contentRightsMetadata: { commercialUsePermitted: false, watermarked: false, licenseClassification: 'ENGINEERING_FIXTURE_ONLY' },
				isMockFixture: true,
				mockMarkers: { MOCK_PROVIDER: true, NOT_REAL_AI_GENERATED_VIDEO: true, classification: 'MOCK_VIDEO_PROVIDER_OUTPUT' },
			};
		}

		const refs = [
			...request.characterReferences.map((r) => r.referenceId),
			...request.objectReferences.map((r) => r.referenceId),
			...request.environmentReferences.map((r) => r.referenceId),
		];
		return {
			success: true,
			provider: this.providerId,
			model: 'mock-i2v-fixture-v1',
			providerRequestId: `MOCK-OK-${request.shotId}-${Date.now()}`,
			jobStatus: 'succeeded',
			outputAssetReference: {
				path: `fixtures/${request.episodeId}/${request.shotId}_fixture.mp4`,
				sha256Digest: '0'.repeat(64),
				mimeType: 'video/mp4',
				classification: 'ENGINEERING_FIXTURE',
			},
			durationSec: request.durationSec,
			dimensions: request.requestedResolution === '1080p' ? { width: 1080, height: 1920 } : { width: 720, height: 1280 },
			generationTimestampUtc: new Date().toISOString(),
			latencyMs: 12,
			quotaConsumption: 0,
			monetaryCostSen: 0,
			referenceAssetsUsed: refs,
			referenceConditioningStatus: compiled.referenceConditioningSupported ? 'APPLIED' : 'REFERENCE_CONDITIONING_UNAVAILABLE',
			promptProvenance: { compiledPrompt: compiled.compiledPrompt, negativePrompt: request.negativePrompt, motionSpec: request.motionSpec },
			modelParameters: compiled.providerPayload,
			retryEligibility: false,
			contentRightsMetadata: { commercialUsePermitted: false, watermarked: false, licenseClassification: 'ENGINEERING_FIXTURE_ONLY' },
			isMockFixture: true,
			mockMarkers: { MOCK_PROVIDER: true, NOT_REAL_AI_GENERATED_VIDEO: true, classification: 'ENGINEERING_FIXTURE' },
		};
	}
}

/**
 * Video QA Contract (Separates STRUCTURAL_VIDEO_QA, VISUAL_VIDEO_QA, and FOUNDER_CREATIVE_APPROVAL)
 */
export interface VideoVisualQaChecklist {
	expectedSubjectExists: boolean;
	expectedActionOccurs: boolean;
	characterIdentityContinuity: boolean;
	clothingContinuity: boolean;
	objectContinuity: boolean;
	environmentContinuity: boolean;
	temporalStability: boolean;
	noUnwantedSubjectDuplication: boolean;
	noMalformedAnatomy: boolean;
	noImpossibleMovement: boolean;
	noUnwantedTextOrWatermark: boolean;
	noFrameCorruptionOrFlicker: boolean;
	noCameraFailure: boolean;
	semanticMatch: boolean;
}

export function evaluateVideoShotStructuralQa(params: {
	shotId: string;
	durationSec: number;
	expectedDurationSec: number;
	codecValid: boolean;
	width: number;
	height: number;
	isMockFixture: boolean;
}): { qaLayer: 'STRUCTURAL_VIDEO_QA'; passed: boolean; defects: string[]; visualQaStatus: 'PENDING_VISUAL_VIDEO_QA' } {
	const defects: string[] = [];
	if (!params.codecValid) defects.push('INVALID_VIDEO_CODEC');
	if (params.width <= 0 || params.height <= 0) defects.push('INVALID_DIMENSIONS');
	if (Math.abs(params.durationSec - params.expectedDurationSec) > 1.5) defects.push('DURATION_MISMATCH');
	if (params.isMockFixture) defects.push('ENGINEERING_FIXTURE_NOT_REAL_VIDEO');
	return {
		qaLayer: 'STRUCTURAL_VIDEO_QA',
		passed: defects.filter((d) => d !== 'ENGINEERING_FIXTURE_NOT_REAL_VIDEO').length === 0,
		defects,
		visualQaStatus: 'PENDING_VISUAL_VIDEO_QA',
	};
}

export function evaluateVideoShotVisualQa(params: {
	shotId: string;
	checklist: VideoVisualQaChecklist | null;
	isMockFixture: boolean;
}): { qaLayer: 'VISUAL_VIDEO_QA'; status: 'NOT_YET_REVIEWED' | 'VIDEO_QA_PASSED' | 'VIDEO_QA_FAILED'; defects: string[]; requiresFounderApproval: true } {
	if (!params.checklist || params.isMockFixture) {
		return {
			qaLayer: 'VISUAL_VIDEO_QA',
			status: 'NOT_YET_REVIEWED',
			defects: params.isMockFixture ? ['MOCK_FIXTURE_CANNOT_PASS_REAL_VISUAL_QA'] : ['VISUAL_INSPECTION_MISSING'],
			requiresFounderApproval: true,
		};
	}
	const defects: string[] = [];
	for (const [k, v] of Object.entries(params.checklist)) {
		if (!v) defects.push(`VISUAL_DEFECT_${k.toUpperCase()}`);
	}
	return {
		qaLayer: 'VISUAL_VIDEO_QA',
		status: defects.length === 0 ? 'VIDEO_QA_PASSED' : 'VIDEO_QA_FAILED',
		defects,
		requiresFounderApproval: true,
	};
}

export interface EpisodeVideoMetrics {
	totalShots: number;
	generatedVideoShots: number;
	animatedStillFallbackShots: number;
	failedShots: number;
	mockFixtureShots: number;
	generatedVideoShotRatio: number;
	generatedVideoDurationRatio: number;
	animatedStillFallbackRatio: number;
	failedGenerationRatio: number;
	regenerationRatio: number;
	videoGenerationCostSen: number;
	meetsProductionTarget: boolean;
	realVideoStatus: typeof REAL_VIDEO_VALIDATION_STATUS;
}

export function computeEpisodeVideoMetrics(
	shots: Array<{
		state: VideoAssetState;
		durationSec: number;
		attemptCount: number;
		actualCostSen: number;
		isMockFixture: boolean;
	}>
): EpisodeVideoMetrics {
	const totalShots = shots.length;
	const totalDur = shots.reduce((a, s) => a + s.durationSec, 0) || 1;
	const realGenShots = shots.filter(
		(s) => !s.isMockFixture && (s.state === 'VIDEO_GENERATED' || s.state === 'VIDEO_QA_PASSED' || s.state === 'FOUNDER_REVIEW')
	);
	const fallbackShots = shots.filter((s) => s.state === 'ANIMATED_STILL_FALLBACK');
	const failedShots = shots.filter((s) => s.state === 'VIDEO_QA_FAILED' || s.state === 'REGENERATION_REQUIRED');
	const mockFixtureShots = shots.filter((s) => s.isMockFixture);

	const genDur = realGenShots.reduce((a, s) => a + s.durationSec, 0);
	const totalAttempts = shots.reduce((a, s) => a + Math.max(1, s.attemptCount), 0);
	const regenAttempts = shots.reduce((a, s) => a + Math.max(0, s.attemptCount - 1), 0);

	const generatedVideoShotRatio = totalShots > 0 ? realGenShots.length / totalShots : 0;
	const generatedVideoDurationRatio = genDur / totalDur;
	const animatedStillFallbackRatio = totalShots > 0 ? fallbackShots.length / totalShots : 0;
	const failedGenerationRatio = totalShots > 0 ? failedShots.length / totalShots : 0;
	const regenerationRatio = totalAttempts > 0 ? regenAttempts / totalAttempts : 0;
	const videoGenerationCostSen = shots.reduce((a, s) => a + s.actualCostSen, 0);

	return {
		totalShots,
		generatedVideoShots: realGenShots.length,
		animatedStillFallbackShots: fallbackShots.length,
		failedShots: failedShots.length,
		mockFixtureShots: mockFixtureShots.length,
		generatedVideoShotRatio: Math.round(generatedVideoShotRatio * 1000) / 1000,
		generatedVideoDurationRatio: Math.round(generatedVideoDurationRatio * 1000) / 1000,
		animatedStillFallbackRatio: Math.round(animatedStillFallbackRatio * 1000) / 1000,
		failedGenerationRatio: Math.round(failedGenerationRatio * 1000) / 1000,
		regenerationRatio: Math.round(regenerationRatio * 1000) / 1000,
		videoGenerationCostSen,
		meetsProductionTarget: mockFixtureShots.length === 0 && generatedVideoDurationRatio >= 0.7,
		realVideoStatus: REAL_VIDEO_VALIDATION_STATUS,
	};
}

/**
 * Voice, Audio Production & Timeline Contracts
 */
export interface VoiceSynthesisRequest {
	businessUnitId: 'MAYURIX' | 'SKANDORA';
	speakerRole: 'narrator' | 'protagonist' | 'supporting_character';
	speakerName: string;
	mode: 'narration' | 'dialogue' | 'deliberate_silence';
	text: string;
	emotionalDirection: string;
	pacing: 'slow' | 'normal' | 'urgent';
	pronunciationOverrides?: Record<string, string>;
	pauseAfterMs?: number;
	language: string;
	voiceIdentity: string;
}

export interface AudioTrackProvenance {
	trackId: string;
	kind: 'voice' | 'music' | 'ambience' | 'sfx';
	sourceType: 'piper_tts' | 'cc0_library' | 'public_domain' | 'internal_open_source' | 'engineering_fixture';
	licenseClassification: string;
	commercialUsePermitted: boolean;
	attributionRequired: boolean;
	attributionText?: string;
	sha256Digest: string;
	filePath: string;
}

export interface AudioTimelineCue {
	shotId: string;
	startSec: number;
	endSec: number;
	voiceTrack?: { filePath: string; speakerRole: string; startSec: number; endSec: number; isTemporaryCadence: boolean; provenance: AudioTrackProvenance };
	musicCue?: { filePath: string; mood: string; duckingDb: number; provenance: AudioTrackProvenance };
	ambienceCue?: { filePath: string; environment: string; gainDb: number; provenance: AudioTrackProvenance };
	sfxCues: Array<{ filePath: string; triggerSec: number; label: string; gainDb: number; provenance: AudioTrackProvenance }>;
	captionText?: string;
}

export function validateProductionVoiceArtifact(params: {
	mode: 'narration' | 'dialogue' | 'deliberate_silence';
	isTemporaryCadence: boolean;
	isSyntheticTone: boolean;
	durationSec: number;
	rmsLevelDb?: number;
}): { valid: boolean; reason?: string } {
	if (params.mode === 'deliberate_silence') return { valid: true };
	if (params.isTemporaryCadence || params.isSyntheticTone) {
		return { valid: false, reason: 'TEMPORARY_CADENCE_OR_SYNTHETIC_TONE_REJECTED_AS_PRODUCTION_VOICE' };
	}
	if (params.durationSec <= 0.2) {
		return { valid: false, reason: 'VOICE_DURATION_TOO_SHORT' };
	}
	if (typeof params.rmsLevelDb === 'number' && params.rmsLevelDb < -55) {
		return { valid: false, reason: 'VOICE_AUDIO_SILENT_OR_CLIPPED' };
	}
	return { valid: true };
}

async function buildCinematicAuditStmt(
	db: D1Database,
	eventType: string,
	actorId: string,
	correlationId: string,
	payload: Record<string, unknown>
) {
	const prev = await db.prepare('SELECT event_digest FROM event_log ORDER BY rowid DESC LIMIT 1').first<{ event_digest: string }>();
	const res = await prepareAuditEventStatement(
		db,
		{
			eventType,
			actorType: actorId === 'founder' ? 'founder' : 'system',
			actorId,
			businessUnitId: 'MAYURIX',
			correlationId,
			payload,
			outcome: 'success',
		},
		prev?.event_digest || '0'.repeat(64)
	);
	return res.statement;
}

export async function createProductionBudgetInD1(
	db: D1Database,
	params: {
		businessUnitId: 'MAYURIX' | 'SKANDORA';
		episodeId: string;
		approvedBudgetSen: number;
		approvedProviders: VideoProviderId[];
		actorId: string;
	}
): Promise<{ success: boolean; httpStatus: number; budget?: Record<string, unknown>; error?: string }> {
	if (params.businessUnitId !== 'MAYURIX') {
		return { success: false, httpStatus: 403, error: 'BUSINESS_UNIT_ISOLATION_VIOLATION' };
	}
	if (!Number.isInteger(params.approvedBudgetSen) || params.approvedBudgetSen < 0 || params.approvedBudgetSen > HARD_CAPITAL_CEILING_SEN) {
		return { success: false, httpStatus: 422, error: 'INVALID_PRODUCTION_BUDGET_ENVELOPE' };
	}
	const id = `BUD-${params.episodeId}`;
	const now = new Date().toISOString();
	await db.batch([
		db
			.prepare(
				`INSERT INTO mayurix_production_budgets (
					id, business_unit_id, episode_id, approved_budget_sen, spent_sen, status, approved_providers_json, approved_by_actor_id, approved_at_utc, created_at_utc, updated_at_utc
				) VALUES (?, 'MAYURIX', ?, ?, 0, 'approved', ?, ?, ?, ?, ?)
				ON CONFLICT(episode_id) DO UPDATE SET approved_budget_sen=excluded.approved_budget_sen, approved_providers_json=excluded.approved_providers_json, updated_at_utc=excluded.updated_at_utc`
			)
			.bind(id, params.episodeId, params.approvedBudgetSen, JSON.stringify(params.approvedProviders), params.actorId, now, now, now),
		await buildCinematicAuditStmt(db, 'mayurix_production_budget_approved', params.actorId, id, {
			episodeId: params.episodeId,
			approvedBudgetSen: params.approvedBudgetSen,
			approvedProviders: params.approvedProviders,
		}),
	]);
	return {
		success: true,
		httpStatus: 201,
		budget: { id, episodeId: params.episodeId, approvedBudgetSen: params.approvedBudgetSen, spentSen: 0, status: 'approved' },
	};
}

export async function createOrUpdateVideoShotInD1(
	db: D1Database,
	params: {
		businessUnitId: 'MAYURIX' | 'SKANDORA';
		storyboardId: string;
		episodeId: string;
		shotId: string;
		orderIndex: number;
		state: VideoAssetState;
		providerId?: VideoProviderId;
		modelId?: string;
		estimatedCostSen?: number;
		actualCostSen?: number;
		isMockFixture?: boolean;
		motionSpec: CanonicalMotionSpec;
		outputAsset?: Record<string, unknown>;
		agentAttribution?: AgentAttributionRecord;
		actorId: string;
	}
): Promise<{ success: boolean; httpStatus: number; shot?: Record<string, unknown>; error?: string }> {
	if (params.businessUnitId !== 'MAYURIX') {
		return { success: false, httpStatus: 403, error: 'BUSINESS_UNIT_ISOLATION_VIOLATION' };
	}
	const id = `VSHOT-${params.episodeId}-${params.shotId}`;
	const now = new Date().toISOString();
	await db.batch([
		db
			.prepare(
				`INSERT INTO mayurix_video_shots (
					id, business_unit_id, storyboard_id, episode_id, shot_id, order_index, state, provider_id, model_id,
					attempt_count, estimated_cost_sen, actual_cost_sen, is_mock_fixture, motion_spec_json, output_asset_json, agent_attribution_json, created_at_utc, updated_at_utc
				) VALUES (?, 'MAYURIX', ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?, ?, ?, ?, ?, ?)
				ON CONFLICT(episode_id, shot_id) DO UPDATE SET state=excluded.state, provider_id=excluded.provider_id, output_asset_json=excluded.output_asset_json, updated_at_utc=excluded.updated_at_utc`
			)
			.bind(
				id,
				params.storyboardId,
				params.episodeId,
				params.shotId,
				params.orderIndex,
				params.state,
				params.providerId || null,
				params.modelId || null,
				params.estimatedCostSen || 0,
				params.actualCostSen || 0,
				params.isMockFixture ? 1 : 0,
				JSON.stringify(params.motionSpec),
				params.outputAsset ? JSON.stringify(params.outputAsset) : null,
				params.agentAttribution ? JSON.stringify(params.agentAttribution) : null,
				now,
				now
			),
		await buildCinematicAuditStmt(db, 'mayurix_video_shot_saved', params.actorId, id, {
			episodeId: params.episodeId,
			shotId: params.shotId,
			state: params.state,
			isMockFixture: Boolean(params.isMockFixture),
		}),
	]);
	return {
		success: true,
		httpStatus: 201,
		shot: { id, episodeId: params.episodeId, shotId: params.shotId, state: params.state, isMockFixture: Boolean(params.isMockFixture) },
	};
}

export async function transitionVideoShotInD1(
	db: D1Database,
	params: {
		episodeId: string;
		shotId: string;
		toState: VideoAssetState;
		rejectionReason?: string;
		actorId: string;
	}
): Promise<{ success: boolean; httpStatus: number; state?: VideoAssetState; error?: string }> {
	const row = await db
		.prepare('SELECT id, state FROM mayurix_video_shots WHERE episode_id = ? AND shot_id = ?')
		.bind(params.episodeId, params.shotId)
		.first<{ id: string; state: VideoAssetState }>();
	if (!row) return { success: false, httpStatus: 404, error: `VIDEO_SHOT_NOT_FOUND: ${params.shotId}` };
	if (!validateVideoAssetTransition(row.state, params.toState)) {
		return {
			success: false,
			httpStatus: 422,
			error: `INVALID_VIDEO_STATE_TRANSITION: ${row.state} -> ${params.toState}`,
		};
	}
	const now = new Date().toISOString();
	await db.batch([
		db
			.prepare('UPDATE mayurix_video_shots SET state = ?, rejection_reason = COALESCE(?, rejection_reason), updated_at_utc = ? WHERE id = ?')
			.bind(params.toState, params.rejectionReason || null, now, row.id),
		await buildCinematicAuditStmt(db, 'mayurix_video_shot_transitioned', params.actorId, row.id, {
			fromState: row.state,
			toState: params.toState,
		}),
	]);
	return { success: true, httpStatus: 200, state: params.toState };
}

export async function retrySingleVideoShotInD1(
	db: D1Database,
	params: { episodeId: string; shotId: string; actorId: string }
): Promise<{ success: boolean; httpStatus: number; attemptCount?: number; state?: VideoAssetState; error?: string }> {
	const row = await db
		.prepare('SELECT id, state, attempt_count FROM mayurix_video_shots WHERE episode_id = ? AND shot_id = ?')
		.bind(params.episodeId, params.shotId)
		.first<{ id: string; state: VideoAssetState; attempt_count: number }>();
	if (!row) return { success: false, httpStatus: 404, error: `VIDEO_SHOT_NOT_FOUND: ${params.shotId}` };
	if (!validateVideoAssetTransition(row.state, 'VIDEO_GENERATION_PENDING')) {
		return {
			success: false,
			httpStatus: 422,
			error: `SHOT_NOT_RETRYABLE_FROM_STATE: ${row.state}`,
		};
	}
	const nextAttempt = row.attempt_count + 1;
	const now = new Date().toISOString();
	await db.batch([
		db
			.prepare("UPDATE mayurix_video_shots SET state = 'VIDEO_GENERATION_PENDING', attempt_count = ?, updated_at_utc = ? WHERE id = ?")
			.bind(nextAttempt, now, row.id),
		await buildCinematicAuditStmt(db, 'mayurix_video_shot_retried', params.actorId, row.id, {
			episodeId: params.episodeId,
			shotId: params.shotId,
			attemptCount: nextAttempt,
		}),
	]);
	return { success: true, httpStatus: 200, attemptCount: nextAttempt, state: 'VIDEO_GENERATION_PENDING' };
}

export async function submitFounderEpisodeRevisionInD1(
	db: D1Database,
	params: {
		businessUnitId: 'MAYURIX' | 'SKANDORA';
		episodeId: string;
		storyboardId: string;
		decision: 'APPROVE' | 'REQUEST_REVISION' | 'REJECT';
		targetShotIds: string[];
		feedback: string;
		actorId: string;
	}
): Promise<{ success: boolean; httpStatus: number; revision?: Record<string, unknown>; error?: string }> {
	if (params.businessUnitId !== 'MAYURIX') {
		return { success: false, httpStatus: 403, error: 'BUSINESS_UNIT_ISOLATION_VIOLATION' };
	}
	const id = `REV-${params.episodeId}-${Date.now()}`;
	const now = new Date().toISOString();
	const stmts: D1PreparedStatement[] = [
		db
			.prepare(
				`INSERT INTO mayurix_founder_revisions (
					id, business_unit_id, episode_id, storyboard_id, decision, target_shot_ids_json, feedback, revision_status, decided_by_actor_id, decided_at_utc
				) VALUES (?, 'MAYURIX', ?, ?, ?, ?, ?, ?, ?, ?)`
			)
			.bind(
				id,
				params.episodeId,
				params.storyboardId,
				params.decision,
				JSON.stringify(params.targetShotIds),
				params.feedback,
				params.decision === 'APPROVE' ? 'resolved' : 'open',
				params.actorId,
				now
			),
	];

	if (params.decision === 'REQUEST_REVISION' && params.targetShotIds.length > 0) {
		for (const sId of params.targetShotIds) {
			stmts.push(
				db
					.prepare("UPDATE mayurix_video_shots SET state = 'REGENERATION_REQUIRED', rejection_reason = ?, updated_at_utc = ? WHERE episode_id = ? AND shot_id = ?")
					.bind(params.feedback, now, params.episodeId, sId)
			);
		}
	}
	stmts.push(
		await buildCinematicAuditStmt(db, `mayurix_founder_episode_${params.decision.toLowerCase()}`, params.actorId, id, {
			episodeId: params.episodeId,
			targetShotIds: params.targetShotIds,
			feedback: params.feedback,
		})
	);
	await db.batch(stmts);
	return {
		success: true,
		httpStatus: 201,
		revision: { id, episodeId: params.episodeId, decision: params.decision, targetShotIds: params.targetShotIds },
	};
}

export function getCinematicEngineStatusSummary() {
	return {
		stage: 'MVP-2B.6',
		status: CINEMATIC_ENGINE_STATUS,
		realVideoValidation: REAL_VIDEO_VALIDATION_STATUS,
		paidVideoProviders: 'DISABLED',
		paidMediaGenerationEnabled: DEFAULT_PAID_MEDIA_GENERATION_ENABLED,
		externalSpendMyrSen: 0,
		hardCapitalCeilingMyrSen: HARD_CAPITAL_CEILING_SEN,
		publicPublishingEnabled: false,
		registry: Object.values(VIDEO_PROVIDER_REGISTRY).map((p) => ({
			providerId: p.providerId,
			displayName: p.displayName,
			enabled: p.enabled,
			productionApproved: p.productionApproved,
			estimatedCostPerSecSen: p.estimatedCostPerSecSen,
		})),
	};
}
