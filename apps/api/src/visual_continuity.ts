/**
 * Veloryn Group — MVP-4 R2 Visual Continuity, Canon-First Pipeline & Provenance Engine
 *
 * Implements:
 * - CANON FIRST -> SHOTS SECOND workflow state machine
 * - Canonical Character / Object / World reference persistence & SHA-256 tracking
 * - Episode Visual Style Specification lock
 * - Truthful multi-reference conditioning provenance (no null reference SHAs)
 * - 9-dimension deterministic Shot Continuity QA + Cross-Shot QA
 * - Bounded targeted regeneration (max 2 autonomous attempts per failed asset)
 * - Fail-closed Founder Visual Review gate before READY_FOR_PAID_MEDIA_DECISION
 * - Provider-neutral CinematicGenerationRequest builder with motion & negative constraints
 */

import { type D1Database } from './db.js';
import { type CanonicalMotionSpec, compileMotionPromptForProvider } from './cinematic_engine.js';

export type EpisodeRemediationState =
	| 'VISUAL_REMEDIATION_REQUIRED'
	| 'CANON_READY'
	| 'KEYFRAMES_REGENERATED'
	| 'CROSS_SHOT_CONTINUITY_PASS'
	| 'READY_FOR_FOUNDER_VISUAL_REVIEW'
	| 'READY_FOR_PAID_MEDIA_DECISION';

export type CanonAssetRole =
	| 'CHARACTER_CANON_REFERENCE'
	| 'OBJECT_CANON_REFERENCE'
	| 'WORLD_CANON_REFERENCE';

export type CanonQaStatus =
	| 'PENDING'
	| 'CHARACTER_CANON_APPROVED'
	| 'OBJECT_CANON_APPROVED'
	| 'WORLD_CANON_APPROVED'
	| 'REVISION_REQUIRED'
	| 'FOUNDER_VISUAL_DECISION_REQUIRED';

export const MAX_AUTONOMOUS_ASSET_REGEN_ATTEMPTS = 2;

export const EPISODE_REMEDIATION_TRANSITIONS: Record<EpisodeRemediationState, EpisodeRemediationState[]> = {
	VISUAL_REMEDIATION_REQUIRED: ['CANON_READY'],
	CANON_READY: ['KEYFRAMES_REGENERATED'],
	KEYFRAMES_REGENERATED: ['CROSS_SHOT_CONTINUITY_PASS', 'VISUAL_REMEDIATION_REQUIRED'],
	CROSS_SHOT_CONTINUITY_PASS: ['READY_FOR_FOUNDER_VISUAL_REVIEW'],
	READY_FOR_FOUNDER_VISUAL_REVIEW: ['READY_FOR_PAID_MEDIA_DECISION', 'VISUAL_REMEDIATION_REQUIRED'],
	READY_FOR_PAID_MEDIA_DECISION: [],
};

export interface EpisodeVisualStyleSpec {
	visual_style_id: string;
	cinematic_language: string;
	lighting_language: string;
	colour_language: string;
	contrast: string;
	lens_language: string;
	depth_of_field: string;
	texture_style: string;
	realism_level: string;
	character_rendering_style: string;
	environment_rendering_style: string;
	negative_style_constraints: string[];
}

export interface CanonAssetRecord {
	assetId: string;
	episodeId: string;
	businessUnitId: 'MAYURIX';
	assetRole: CanonAssetRole;
	subjectName: string;
	fileName: string;
	provider: string;
	model: string;
	prompt: string;
	negativeConstraints: string;
	width: number;
	height: number;
	neuronsUsed: number;
	outputSha256: string;
	attemptNumber: number;
	qaStatus: CanonQaStatus;
	qaNotes?: string;
}

export interface ProductionKeyframeRecord {
	imageAssetId: string;
	episodeId: string;
	businessUnitId: 'MAYURIX';
	shotId: string;
	fileName: string;
	provider: string;
	model: string;
	generationTimestamp: string;
	prompt: string;
	negativeConstraints: string;
	width: number;
	height: number;
	neuronsUsed: number;
	referenceAssetIds: string[];
	referenceSha256Values: string[];
	multiReferenceLimitationNote: string;
	outputSha256: string;
	generationAttempt: number;
	qaStatus: 'PENDING' | 'PASS' | 'REVISION_REQUIRED' | 'FAILED';
	qaScores?: ShotContinuityQaScores;
	qaNotes?: string;
}

export interface ShotContinuityQaScores {
	characterIdentityConsistency: number;
	characterWardrobeConsistency: number;
	objectIdentityConsistency: number;
	environmentConsistency: number;
	storyShotAlignment: number;
	composition: number;
	visualDefects: number;
	cinematicQuality: number;
	referenceAdherence: number;
}

export interface ShotContinuityQaResult {
	shotId: string;
	passed: boolean;
	criticalFailureReason?: string;
	scores: ShotContinuityQaScores;
	averageScore: number;
	notes: string;
}

export interface CrossShotContinuityResult {
	status: 'CROSS_SHOT_CONTINUITY_PASS' | 'CROSS_SHOT_CONTINUITY_FAIL';
	evaluatedShotIds: string[];
	failedShotIds: string[];
	summary: string;
}

export interface CinematicGenerationRequestV2 {
	episodeId: string;
	shotId: string;
	sourceImageAssetId: string;
	sourceImageSha256: string;
	sourceImageFileName: string;
	canonReferenceAssetIds: string[];
	canonReferenceSha256s: string[];
	visualStyleId: string;
	durationSec: number;
	aspectRatio: '9:16';
	desiredResolution: '1080x1920';
	motionSpecification: {
		compiledPrompt: string;
		referenceConditioningSupported: boolean;
	};
	motionContinuity: {
		camera: string;
		character: string;
		environment: string;
		echoCrystal: string;
	};
	negativeMotionConstraints: string[];
	continuityInstructions: string;
	requiresPaidImageToVideo: true;
}

export const DEFAULT_NEGATIVE_MOTION_CONSTRAINTS = [
	'no face morphing',
	'no character duplication',
	'no extra limbs',
	'no outfit changes',
	'no sudden hairstyle changes',
	'no object duplication',
	'no crystal geometry mutation',
	'no environment teleportation',
	'no random camera jump',
	'no unreadable generated text',
	'no unexplained new characters',
];

export function validateEpisodeRemediationTransition(
	from: EpisodeRemediationState,
	to: EpisodeRemediationState
): boolean {
	return (EPISODE_REMEDIATION_TRANSITIONS[from] || []).includes(to);
}

export function evaluateShotContinuityQa(params: {
	shotId: string;
	keyframe: ProductionKeyframeRecord;
	scores: ShotContinuityQaScores;
	notes: string;
}): ShotContinuityQaResult {
	const s = params.scores;
	const dims: Array<[keyof ShotContinuityQaScores, number]> = Object.entries(s) as Array<
		[keyof ShotContinuityQaScores, number]
	>;
	const avg = dims.reduce((acc, [, v]) => acc + v, 0) / dims.length;

	// Fail closed on missing reference provenance
	if (!params.keyframe.outputSha256 || params.keyframe.referenceAssetIds.length === 0 || params.keyframe.referenceSha256Values.length === 0) {
		return {
			shotId: params.shotId,
			passed: false,
			criticalFailureReason: 'INCOMPLETE_REFERENCE_PROVENANCE',
			scores: s,
			averageScore: Number(avg.toFixed(2)),
			notes: 'Reference asset IDs, reference SHA-256 values, and output SHA-256 are mandatory.',
		};
	}
	if (params.keyframe.referenceAssetIds.length !== params.keyframe.referenceSha256Values.length) {
		return {
			shotId: params.shotId,
			passed: false,
			criticalFailureReason: 'REFERENCE_SHA_MISMATCH',
			scores: s,
			averageScore: Number(avg.toFixed(2)),
			notes: 'Every reference asset ID must have a matching non-null SHA-256.',
		};
	}

	// Hard individual-dimension thresholds: never hide a critical failure behind an average score!
	if (s.characterIdentityConsistency < 7) {
		return {
			shotId: params.shotId,
			passed: false,
			criticalFailureReason: `CRITICAL_CHARACTER_IDENTITY_FAILURE (${s.characterIdentityConsistency}/10)`,
			scores: s,
			averageScore: Number(avg.toFixed(2)),
			notes: params.notes,
		};
	}
	if (s.characterWardrobeConsistency < 7) {
		return {
			shotId: params.shotId,
			passed: false,
			criticalFailureReason: `CRITICAL_WARDROBE_CONSISTENCY_FAILURE (${s.characterWardrobeConsistency}/10)`,
			scores: s,
			averageScore: Number(avg.toFixed(2)),
			notes: params.notes,
		};
	}
	if (s.objectIdentityConsistency < 7) {
		return {
			shotId: params.shotId,
			passed: false,
			criticalFailureReason: `CRITICAL_OBJECT_IDENTITY_FAILURE (${s.objectIdentityConsistency}/10)`,
			scores: s,
			averageScore: Number(avg.toFixed(2)),
			notes: params.notes,
		};
	}
	if (s.visualDefects < 7 || s.storyShotAlignment < 7 || s.referenceAdherence < 7) {
		return {
			shotId: params.shotId,
			passed: false,
			criticalFailureReason: `THRESHOLD_NOT_MET (defects=${s.visualDefects}, story=${s.storyShotAlignment}, ref=${s.referenceAdherence})`,
			scores: s,
			averageScore: Number(avg.toFixed(2)),
			notes: params.notes,
		};
	}
	if (avg < 7.5) {
		return {
			shotId: params.shotId,
			passed: false,
			criticalFailureReason: `AVERAGE_BELOW_THRESHOLD (${avg.toFixed(2)} < 7.5)`,
			scores: s,
			averageScore: Number(avg.toFixed(2)),
			notes: params.notes,
		};
	}

	return {
		shotId: params.shotId,
		passed: true,
		scores: s,
		averageScore: Number(avg.toFixed(2)),
		notes: params.notes,
	};
}

export function evaluateCrossShotContinuity(
	shotResults: ShotContinuityQaResult[],
	narrativeProgressionOk: boolean,
	crossShotNotes: string
): CrossShotContinuityResult {
	const failedShotIds = shotResults.filter((r) => !r.passed).map((r) => r.shotId);
	if (failedShotIds.length > 0 || !narrativeProgressionOk || shotResults.length < 4) {
		return {
			status: 'CROSS_SHOT_CONTINUITY_FAIL',
			evaluatedShotIds: shotResults.map((r) => r.shotId),
			failedShotIds,
			summary:
				failedShotIds.length > 0
					? `Cross-shot continuity failed on shots: ${failedShotIds.join(', ')}. ${crossShotNotes}`
					: `Cross-shot narrative progression failed: ${crossShotNotes}`,
		};
	}
	return {
		status: 'CROSS_SHOT_CONTINUITY_PASS',
		evaluatedShotIds: shotResults.map((r) => r.shotId),
		failedShotIds: [],
		summary: crossShotNotes,
	};
}

export function buildCinematicGenerationRequestV2(params: {
	episodeId: string;
	shotId: string;
	approvedKeyframe: ProductionKeyframeRecord;
	visualStyleId: string;
	durationSec: number;
	cameraMotion: string;
	characterMotion: string;
	environmentMotion: string;
	echoCrystalMotion: string;
	visualComposition: string;
	emotionalIntent: string;
	continuityInstructions: string;
	characterNames?: string[];
	worldName?: string;
}): CinematicGenerationRequestV2 {
	if (!params.approvedKeyframe.imageAssetId || !params.approvedKeyframe.outputSha256) {
		throw new Error(`CANNOT_BUILD_I2V_WITHOUT_APPROVED_SOURCE_SHA: ${params.shotId}`);
	}
	if (params.approvedKeyframe.qaStatus !== 'PASS') {
		throw new Error(`CANNOT_BUILD_I2V_FROM_UNAPPROVED_KEYFRAME: ${params.shotId} (${params.approvedKeyframe.qaStatus})`);
	}

	const canonicalSpec: CanonicalMotionSpec = {
		visualComposition: params.visualComposition,
		cameraMotion: params.cameraMotion,
		subjectMotion: params.characterMotion,
		environmentalMotion: `${params.environmentMotion}; ${params.echoCrystalMotion}`,
		speed: 'measured',
		emotionalIntent: params.emotionalIntent,
		continuityConstraints: [params.continuityInstructions, ...DEFAULT_NEGATIVE_MOTION_CONSTRAINTS.slice(0, 6)],
	};

	const compiled = compileMotionPromptForProvider('MOCK_VIDEO_PROVIDER', canonicalSpec, {
		characterNames: params.characterNames,
		worldName: params.worldName,
	});

	return {
		episodeId: params.episodeId,
		shotId: params.shotId,
		sourceImageAssetId: params.approvedKeyframe.imageAssetId,
		sourceImageSha256: params.approvedKeyframe.outputSha256,
		sourceImageFileName: params.approvedKeyframe.fileName,
		canonReferenceAssetIds: [...params.approvedKeyframe.referenceAssetIds],
		canonReferenceSha256s: [...params.approvedKeyframe.referenceSha256Values],
		visualStyleId: params.visualStyleId,
		durationSec: params.durationSec,
		aspectRatio: '9:16',
		desiredResolution: '1080x1920',
		motionSpecification: {
			compiledPrompt: compiled.compiledPrompt,
			referenceConditioningSupported: true,
		},
		motionContinuity: {
			camera: params.cameraMotion,
			character: params.characterMotion,
			environment: params.environmentMotion,
			echoCrystal: params.echoCrystalMotion,
		},
		negativeMotionConstraints: [...DEFAULT_NEGATIVE_MOTION_CONSTRAINTS],
		continuityInstructions: params.continuityInstructions,
		requiresPaidImageToVideo: true,
	};
}

export async function initOrTransitionEpisodeRemediation(
	db: D1Database,
	params: {
		episodeId: string;
		targetStatus: EpisodeRemediationState;
		visualStyleSpec?: EpisodeVisualStyleSpec;
		crossShotResult?: CrossShotContinuityResult;
		founderActorId?: string;
	}
): Promise<{ success: boolean; status?: EpisodeRemediationState; error?: string }> {
	const now = new Date().toISOString();
	const existing = await db
		.prepare('SELECT * FROM episode_visual_remediation_state WHERE episode_id = ?')
		.bind(params.episodeId)
		.first<Record<string, unknown>>();

	if (!existing) {
		if (params.targetStatus !== 'VISUAL_REMEDIATION_REQUIRED') {
			return { success: false, error: `EPISODE_MUST_START_AT_VISUAL_REMEDIATION_REQUIRED` };
		}
		await db
			.prepare(
				`INSERT INTO episode_visual_remediation_state (
					episode_id, business_unit_id, status, visual_style_id, visual_style_json, cross_shot_qa_status, updated_at_utc
				) VALUES (?, 'MAYURIX', ?, ?, ?, 'PENDING', ?)`
			)
			.bind(
				params.episodeId,
				params.targetStatus,
				params.visualStyleSpec?.visual_style_id || null,
				params.visualStyleSpec ? JSON.stringify(params.visualStyleSpec) : null,
				now
			)
			.run();
		return { success: true, status: params.targetStatus };
	}

	const currentStatus = String(existing.status) as EpisodeRemediationState;
	if (!validateEpisodeRemediationTransition(currentStatus, params.targetStatus)) {
		return {
			success: false,
			error: `INVALID_REMEDIATION_TRANSITION: ${currentStatus} -> ${params.targetStatus}`,
		};
	}

	if (params.targetStatus === 'READY_FOR_PAID_MEDIA_DECISION') {
		if (!params.founderActorId) {
			return { success: false, error: 'FOUNDER_VISUAL_APPROVAL_REQUIRED_BEFORE_PAID_MEDIA' };
		}
		if (String(existing.cross_shot_qa_status) !== 'CROSS_SHOT_CONTINUITY_PASS') {
			return { success: false, error: 'CROSS_SHOT_CONTINUITY_PASS_REQUIRED_BEFORE_PAID_MEDIA' };
		}
	}

	await db
		.prepare(
			`UPDATE episode_visual_remediation_state
			 SET status = ?,
			     visual_style_id = COALESCE(?, visual_style_id),
			     visual_style_json = COALESCE(?, visual_style_json),
			     cross_shot_qa_status = COALESCE(?, cross_shot_qa_status),
			     cross_shot_qa_json = COALESCE(?, cross_shot_qa_json),
			     founder_visual_approved = CASE WHEN ? = 'READY_FOR_PAID_MEDIA_DECISION' THEN 1 ELSE founder_visual_approved END,
			     founder_approved_by = COALESCE(?, founder_approved_by),
			     founder_approved_at_utc = CASE WHEN ? = 'READY_FOR_PAID_MEDIA_DECISION' THEN ? ELSE founder_approved_at_utc END,
			     updated_at_utc = ?
			 WHERE episode_id = ?`
		)
		.bind(
			params.targetStatus,
			params.visualStyleSpec?.visual_style_id || null,
			params.visualStyleSpec ? JSON.stringify(params.visualStyleSpec) : null,
			params.crossShotResult?.status || null,
			params.crossShotResult ? JSON.stringify(params.crossShotResult) : null,
			params.targetStatus,
			params.founderActorId || null,
			params.targetStatus,
			now,
			now,
			params.episodeId
		)
		.run();

	return { success: true, status: params.targetStatus };
}

export async function persistCanonAsset(db: D1Database, asset: CanonAssetRecord): Promise<void> {
	if (asset.attemptNumber > MAX_AUTONOMOUS_ASSET_REGEN_ATTEMPTS) {
		throw new Error(`MAX_AUTONOMOUS_REGEN_EXCEEDED: ${asset.assetId}`);
	}
	await db
		.prepare(
			`INSERT OR REPLACE INTO episode_canon_assets (
				asset_id, episode_id, business_unit_id, asset_role, subject_name, file_name, provider, model,
				prompt, negative_constraints, width, height, neurons_used, output_sha256, attempt_number, qa_status, qa_notes, created_at_utc
			) VALUES (?, ?, 'MAYURIX', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
		)
		.bind(
			asset.assetId,
			asset.episodeId,
			asset.assetRole,
			asset.subjectName,
			asset.fileName,
			asset.provider,
			asset.model,
			asset.prompt,
			asset.negativeConstraints,
			asset.width,
			asset.height,
			asset.neuronsUsed,
			asset.outputSha256,
			asset.attemptNumber,
			asset.qaStatus,
			asset.qaNotes || null,
			new Date().toISOString()
		)
		.run();
}

export async function persistProductionKeyframe(db: D1Database, kf: ProductionKeyframeRecord): Promise<void> {
	if (kf.generationAttempt > MAX_AUTONOMOUS_ASSET_REGEN_ATTEMPTS) {
		throw new Error(`MAX_AUTONOMOUS_REGEN_EXCEEDED: ${kf.shotId}`);
	}
	if (kf.referenceAssetIds.length === 0 || kf.referenceSha256Values.length !== kf.referenceAssetIds.length) {
		throw new Error(`INVALID_REFERENCE_PROVENANCE: ${kf.shotId}`);
	}
	await db
		.prepare(
			`INSERT OR REPLACE INTO episode_production_keyframes (
				image_asset_id, episode_id, business_unit_id, shot_id, file_name, provider, model, generation_timestamp,
				prompt, negative_constraints, width, height, neurons_used, reference_asset_ids_json, reference_sha256_values_json,
				multi_reference_limitation_note, output_sha256, generation_attempt, qa_status, qa_scores_json, qa_notes
			) VALUES (?, ?, 'MAYURIX', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
		)
		.bind(
			kf.imageAssetId,
			kf.episodeId,
			kf.shotId,
			kf.fileName,
			kf.provider,
			kf.model,
			kf.generationTimestamp,
			kf.prompt,
			kf.negativeConstraints,
			kf.width,
			kf.height,
			kf.neuronsUsed,
			JSON.stringify(kf.referenceAssetIds),
			JSON.stringify(kf.referenceSha256Values),
			kf.multiReferenceLimitationNote,
			kf.outputSha256,
			kf.generationAttempt,
			kf.qaStatus,
			kf.qaScores ? JSON.stringify(kf.qaScores) : null,
			kf.qaNotes || null
		)
		.run();
}
