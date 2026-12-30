/**
 * Veloryn Group - MVP-2B.5: Mayurix Creative Direction, Storyboard & Cinematic Production Layer
 *
 * Genre-independent global AI entertainment studio layer:
 * Concept -> Story Bible -> Character/World Bibles -> Director -> Storyboard -> Keyframes -> I2V Interface -> Creative QA -> Founder Approval
 */

import { type D1Database, prepareAuditEventStatement } from './db.js';
import type { CanonicalMotionSpec } from './cinematic_engine.js';
import { MAYURIX_NEGATIVE_PROMPT, type NarrativePurpose, type SceneAssetType } from './shot_planner.js';

export type MayurixGenre =
	| 'science_fiction'
	| 'fantasy'
	| 'horror'
	| 'mystery'
	| 'thriller'
	| 'adventure'
	| 'historical'
	| 'mythology'
	| 'drama'
	| 'romance'
	| 'survival'
	| 'dystopian';

export interface StoryBeatSpec {
	beatId: string;
	narrativePurpose: NarrativePurpose;
	summary: string;
	narration: string;
	dialogue?: string;
	speakerCharacterId?: string;
	environmentId: string;
	characterIds: string[];
	objectIds?: string[];
	importantObjects?: string[];
	action: string;
	emotionalObjective: string;
	shotSize?: string;
	cameraAngle?: string;
	cameraMovement?: 'zoom-in' | 'zoom-out' | 'pan-left' | 'pan-right';
	lensStyle?: string;
	lightingOverride?: string;
	assetType?: SceneAssetType;
	durationTargetSec?: number;
	audioDirection?: AudioDirectionSpec;
	voiceDirection?: VoiceDirectionSpec;
}

export interface MayurixStoryBible {
	storyId: string;
	businessUnitId: 'MAYURIX';
	workingTitle: string;
	genre: MayurixGenre | string;
	subgenre?: string;
	targetAudience: string;
	targetPlatform: 'youtube_shorts' | 'tiktok' | 'multi_vertical';
	targetDurationSec: number;
	tone: string;
	storytellingStyle: string;
	visualStyle: string;
	worldSetting: string;
	era: string;
	corePremise: string;
	hook: string;
	protagonist: string;
	antagonist?: string;
	supportingCharacters?: string[];
	centralConflict: string;
	stakes: string;
	storyBeats: StoryBeatSpec[];
	escalation: string;
	climax: string;
	resolution: string;
	ctaStrategy?: string;
	seriesUniverseId?: string;
	episodeNumber?: number;
	continuityReferences?: string[];
	localizationMetadata?: Record<string, string>;
}

export interface MayurixCharacterBible {
	characterId: string;
	businessUnitId: 'MAYURIX';
	storyId?: string;
	canonicalName: string;
	ageRange: string;
	genderPresentation?: string;
	physicalCharacteristics: string;
	facialCharacteristics: string;
	hair: string;
	bodyBuild: string;
	wardrobe: string;
	accessories?: string;
	distinguishingFeatures?: string;
	personality: string;
	emotionalBaseline: string;
	role: 'protagonist' | 'antagonist' | 'supporting';
	voiceProfileRef: string;
	visualReferenceAssets: string[];
	continuityConstraints: string[];
	locked: boolean;
}

export interface MayurixWorldBible {
	environmentId: string;
	businessUnitId: 'MAYURIX';
	storyId?: string;
	name: string;
	architecture: string;
	geography: string;
	era: string;
	technologyLevel: string;
	weather: string;
	timeOfDay: string;
	lighting: string;
	visualPalette: string;
	recurringLandmarks: string[];
	importantObjects: string[];
	atmosphere: string;
	continuityRules: string[];
	locked: boolean;
}

export interface VoiceDirectionSpec {
	speakerRole: 'narrator' | 'character';
	characterId?: string;
	voiceProfileRef: string;
	deliveryEmotion: string;
	pauseBeforeMs?: number;
	pauseAfterMs?: number;
	pronunciationOverrides?: Record<string, string>;
	languageTrack?: string;
}

export interface AudioDirectionSpec {
	ambienceCue?: string;
	musicMood?: string;
	sfxCues?: string[];
	silenceWindowMs?: number;
	transitionAudioCue?: string;
}

export interface DirectorShot {
	shotId: string;
	sequenceId: string;
	sceneId: string;
	orderIndex: number;
	narrativePurpose: NarrativePurpose;
	characterIds: string[];
	objectIds?: string[];
	environmentId: string;
	action: string;
	emotionalObjective: string;
	framing: string;
	shotSize: string;
	cameraAngle: string;
	cameraMovement: 'zoom-in' | 'zoom-out' | 'pan-left' | 'pan-right';
	lensStyle: string;
	composition: string;
	subjectPlacement: string;
	lighting: string;
	depth: string;
	foreground: string;
	midground: string;
	background: string;
	visualContinuityRequirements: string[];
	previousShotId: string | null;
	nextShotId: string | null;
	narration: string;
	dialogue?: string;
	intendedDurationSec: number;
	transitionStrategy: 'fade' | 'dissolve' | 'slide-left' | 'slide-right';
	assetType: SceneAssetType;
	keyframePrompt: string;
	negativePrompt: string;
	futureI2vMotionPrompt: string;
	motionDirection?: CanonicalMotionSpec;
	audioDirection: AudioDirectionSpec;
	voiceDirection: VoiceDirectionSpec;
	referenceAssetIds: string[];
	generatedKeyframeSha256?: string;
	generatedKeyframePath?: string;
}

export interface MayurixObjectBible {
	objectId: string;
	businessUnitId: 'MAYURIX';
	storyId?: string;
	canonicalName: string;
	category: 'prop' | 'artifact' | 'device' | 'vehicle' | 'symbol' | 'costume_item';
	visualAppearance: string;
	materialsAndColors: string;
	scaleAndProportions: string;
	distinguishingDetails: string;
	lightingOrEmissiveBehavior?: string;
	visualReferenceAssets: string[];
	continuityConstraints: string[];
	locked: boolean;
}

export interface CanonicalReferenceAsset {
	referenceId: string;
	businessUnitId: 'MAYURIX';
	entityType: 'character' | 'object' | 'environment';
	entityId: string;
	storyId?: string;
	role: string;
	provider: string;
	model: string;
	prompt: string;
	seed?: number;
	sha256Digest: string;
	mimeType: 'image/png' | 'image/jpeg';
	width: number;
	height: number;
	storagePath: string;
	provenance: Record<string, unknown>;
	status: 'active' | 'superseded' | 'rejected';
	createdAtUtc: string;
}

export type CreativeQaVerdict = 'PASS' | 'REVISE_SHOTS' | 'REVISE_STORY' | 'REJECT';

export type VisualReviewState =
	| 'NOT_YET_REVIEWED'
	| 'VISUAL_QA_PASSED'
	| 'VISUAL_QA_REVISION_REQUIRED'
	| 'VISUAL_QA_REJECTED';

export interface CreativeQaEvaluation {
	verdict: CreativeQaVerdict;
	qaScope?: 'STRUCTURAL_ONLY';
	visualReviewState?: VisualReviewState;
	overallScore: number;
	dimensions: Record<string, number>;
	reasons: string[];
	requiresFounderApproval: true;
	evaluatedAtUtc: string;
}

export interface ShotVisualInspection {
	shotId: string;
	generatedKeyframeSha256?: string;
	referenceIdsUsed: string[];
	characterConsistencyPassed: boolean;
	objectConsistencyPassed: boolean;
	environmentConsistencyPassed: boolean;
	noUnwantedTextOrArtifacts: boolean;
	notes?: string;
}

export interface GeneratedVisualQaEvaluation {
	structuralVerdict: CreativeQaVerdict;
	visualReviewState: VisualReviewState;
	inspectedShotCount: number;
	totalShotCount: number;
	referenceConditionedShotCount: number;
	defects: string[];
	requiresFounderApproval: true;
	evaluatedAtUtc: string;
}

export interface MayurixStoryboard {
	storyboardId: string;
	businessUnitId: 'MAYURIX';
	storyId: string;
	status: 'draft' | 'awaiting_founder_review' | 'approved' | 'rejected' | 'revision_requested';
	shots: DirectorShot[];
	creativeQa?: CreativeQaEvaluation;
}

/**
 * Provider-neutral Image-to-Video extension interface (Veo, Kling, Runway, Seedance, Cloudflare).
 * Paid execution is strictly disabled in MVP-2B.5.
 */
export interface ImageToVideoRequest {
	businessUnitId: 'MAYURIX';
	contentId: string;
	shotId: string;
	startingKeyframeSha256: string;
	endingOrReferenceKeyframeSha256?: string;
	motionPrompt: string;
	cameraMovement: string;
	durationSec: number;
	continuityMetadata: string[];
	isPaidProvider?: boolean;
	externalPaidApisEnabled?: boolean;
}

export interface ImageToVideoResult {
	success: boolean;
	status: 'disabled' | 'queued' | 'completed' | 'failed';
	providerId: string;
	modelId: string;
	videoBytes?: Uint8Array;
	sha256Digest?: string;
	costMyrSen: number;
	errorCode?: string;
	errorMessage?: string;
}

export interface FormalImageToVideoProvider {
	readonly providerId: string;
	readonly isPaidProvider: boolean;
	generateVideoShot(request: ImageToVideoRequest): Promise<ImageToVideoResult>;
}

export class DisabledPaidVideoProviderGuard implements FormalImageToVideoProvider {
	readonly providerId = 'veloryn_i2v_neutral_guard';
	readonly isPaidProvider = true;

	async generateVideoShot(request: ImageToVideoRequest): Promise<ImageToVideoResult> {
		return {
			success: false,
			status: 'disabled',
			providerId: this.providerId,
			modelId: `unconfigured_for_${request.shotId}`,
			costMyrSen: 0,
			errorCode: 'PAID_VIDEO_PROVIDER_DISABLED',
			errorMessage: 'Paid image-to-video generation is disabled in MVP-2B.5; using animated-keyframe storyboard mode.',
		};
	}
}

const TEXT_REQUEST_GUARD = /\b(render text|add text|write caption|include title|burn subtitle|put logo|with text)\b/gi;

export function validateStoryBible(story: MayurixStoryBible): { valid: boolean; defects: string[] } {
	const defects: string[] = [];
	if (story.businessUnitId !== 'MAYURIX') {
		defects.push('BUSINESS_UNIT_ISOLATION_VIOLATION: MayurixStoryBible requires businessUnitId = MAYURIX.');
	}
	if (!story.storyId?.trim() || !story.workingTitle?.trim() || !story.genre?.trim()) {
		defects.push('MISSING_STORY_METADATA: storyId, workingTitle, and genre are required.');
	}
	if (!story.hook?.trim() || !story.centralConflict?.trim() || !story.climax?.trim()) {
		defects.push('INCOMPLETE_NARRATIVE_ARC: hook, centralConflict, and climax are required.');
	}
	if (!Array.isArray(story.storyBeats) || story.storyBeats.length < 3) {
		defects.push('INSUFFICIENT_STORY_BEATS: At least 3 structured storyBeats are required.');
	}
	return { valid: defects.length === 0, defects };
}

export function buildCanonicalCharacterReferencePrompt(
	character: MayurixCharacterBible,
	world?: MayurixWorldBible
): { prompt: string; negativePrompt: string } {
	const worldHint = world ? `, ${world.lighting} lighting` : '';
	const prompt = [
		`Canonical character reference portrait of ${character.canonicalName}`,
		`${character.ageRange}, ${character.genderPresentation}, ${character.physicalCharacteristics}`,
		`${character.facialCharacteristics}, ${character.hair}`,
		`wearing ${character.wardrobe}`,
		character.accessories ? `with ${character.accessories}` : '',
		character.distinguishingFeatures ? character.distinguishingFeatures : '',
		`clean upper-body studio framing against neutral dark backdrop${worldHint}`,
		'consistent facial structure, sharp focus, no text, no watermark, no collage, no split screen',
	]
		.filter(Boolean)
		.join(', ');
	return { prompt, negativePrompt: MAYURIX_NEGATIVE_PROMPT };
}

export function buildCanonicalObjectReferencePrompt(
	obj: MayurixObjectBible,
	world?: MayurixWorldBible
): { prompt: string; negativePrompt: string } {
	const worldHint = world ? `, subtle ${world.visualPalette} ambient rim light` : '';
	const prompt = [
		`Canonical hero prop reference study of ${obj.canonicalName}`,
		`${obj.visualAppearance}, ${obj.materialsAndColors}, ${obj.scaleAndProportions}`,
		obj.distinguishingDetails,
		obj.lightingOrEmissiveBehavior || '',
		`isolated centered studio product/prop study against clean neutral dark backdrop${worldHint}`,
		'sharp detail, no hands, no text, no watermark, no collage',
	]
		.filter(Boolean)
		.join(', ');
	return { prompt, negativePrompt: MAYURIX_NEGATIVE_PROMPT };
}

export function buildShotKeyframePrompt(params: {
	storyBible: MayurixStoryBible;
	beat: StoryBeatSpec;
	characters: MayurixCharacterBible[];
	objects?: MayurixObjectBible[];
	world: MayurixWorldBible | undefined;
	previousShot: DirectorShot | null;
	shotSize: string;
	cameraAngle: string;
	lighting: string;
}): { keyframePrompt: string; negativePrompt: string; continuityReqs: string[]; referenceAssetIds: string[] } {
	const clean = (s: string) => s.replace(TEXT_REQUEST_GUARD, '').replace(/\s+/g, ' ').trim();
	const charSpecs = params.characters.map((c) =>
		`${c.canonicalName} (${c.ageRange}, ${c.physicalCharacteristics}, ${c.facialCharacteristics}, ${c.hair}, wearing ${c.wardrobe}${c.distinguishingFeatures ? `, ${c.distinguishingFeatures}` : ''})`
	);
	const objSpecs = (params.objects || []).map(
		(o) => `${o.canonicalName} (${o.visualAppearance}, ${o.materialsAndColors}, ${o.distinguishingDetails})`
	);
	const referenceAssetIds = [
		...params.characters.flatMap((c) => c.visualReferenceAssets || []),
		...(params.objects || []).flatMap((o) => o.visualReferenceAssets || []),
	];
	const continuityReqs: string[] = [
		...params.characters.flatMap((c) => c.continuityConstraints || []),
		...(params.objects || []).flatMap((o) => o.continuityConstraints || []),
		...(params.world?.continuityRules || []),
		...(params.previousShot ? [`Maintain visual continuity from ${params.previousShot.shotId}`] : []),
	];

	const worldClause = params.world
		? `${params.world.name}, ${params.world.architecture}, ${params.world.geography}, ${params.world.weather}, ${params.world.timeOfDay}, palette: ${params.world.visualPalette}`
		: `${params.storyBible.worldSetting}, ${params.storyBible.era}`;

	const objectsClause =
		objSpecs.length > 0
			? `featured recurring props: ${objSpecs.join('; ')}`
			: params.beat.importantObjects && params.beat.importantObjects.length > 0
				? `key props: ${params.beat.importantObjects.join(', ')}`
				: '';

	const promptParts = [
		charSpecs.length > 0 ? charSpecs.join(' and ') : '',
		clean(params.beat.action),
		objectsClause,
		clean(worldClause),
		`${params.shotSize}, ${params.cameraAngle}`,
		`${params.lighting}, ${params.world?.atmosphere || params.storyBible.tone} mood`,
		`style: ${clean(params.storyBible.visualStyle)}`,
		'strong foreground midground background depth separation, vertical 9:16 composition, no text, no subtitles, no logo, no watermark',
	].filter(Boolean);

	return {
		keyframePrompt: promptParts.join(', '),
		negativePrompt: MAYURIX_NEGATIVE_PROMPT,
		continuityReqs,
		referenceAssetIds,
	};
}

/**
 * Transforms Story Bible + Character Bibles + World Bibles into an ordered Director Storyboard.
 * Completely genre-independent.
 */
export function directStoryboardFromBibles(params: {
	storyboardId: string;
	storyBible: MayurixStoryBible;
	characters: MayurixCharacterBible[];
	objects?: MayurixObjectBible[];
	worlds: MayurixWorldBible[];
}): MayurixStoryboard {
	const check = validateStoryBible(params.storyBible);
	if (!check.valid) {
		throw new Error(`INVALID_STORY_BIBLE: ${check.defects.join('; ')}`);
	}

	const charMap = new Map(params.characters.map((c) => [c.characterId, c]));
	const objMap = new Map((params.objects || []).map((o) => [o.objectId, o]));
	const worldMap = new Map(params.worlds.map((w) => [w.environmentId, w]));
	const motions: Array<'zoom-in' | 'zoom-out' | 'pan-left' | 'pan-right'> = [
		'zoom-in',
		'pan-right',
		'zoom-out',
		'pan-left',
	];
	const transitions: Array<'fade' | 'dissolve' | 'slide-left' | 'slide-right'> = [
		'fade',
		'dissolve',
		'slide-left',
		'slide-right',
	];

	const shots: DirectorShot[] = [];
	const beats = params.storyBible.storyBeats;

	for (let i = 0; i < beats.length; i++) {
		const beat = beats[i] as StoryBeatSpec;
		const prevShot = i > 0 ? (shots[i - 1] ?? null) : null;
		const shotId = `${params.storyboardId}_SH_${String(i + 1).padStart(2, '0')}`;
		const sceneId = `${params.storyBible.storyId}_SC_${String(i + 1).padStart(2, '0')}`;
		const activeChars = (beat.characterIds || [])
			.map((id) => charMap.get(id))
			.filter((c): c is MayurixCharacterBible => Boolean(c));
		const activeObjs = (beat.objectIds || [])
			.map((id) => objMap.get(id))
			.filter((o): o is MayurixObjectBible => Boolean(o));
		const world = worldMap.get(beat.environmentId);

		const isCta = beat.narrativePurpose === 'cta';
		const assetType: SceneAssetType = beat.assetType || (isCta ? 'procedural_card' : 'ai_generated');
		const shotSize = beat.shotSize || (i === 0 ? 'medium close-up' : i % 2 === 0 ? 'wide establishing shot' : 'medium shot');
		const cameraAngle = beat.cameraAngle || (i === 0 ? 'low-angle 35mm cinematic lens' : 'eye-level 35mm anamorphic lens');
		const cameraMovement = beat.cameraMovement || motions[i % motions.length] || 'zoom-in';
		const lighting = beat.lightingOverride || world?.lighting || 'dramatic directional key light with rim separation';

		const { keyframePrompt, negativePrompt, continuityReqs, referenceAssetIds } = buildShotKeyframePrompt({
			storyBible: params.storyBible,
			beat,
			characters: activeChars,
			objects: activeObjs,
			world,
			previousShot: prevShot,
			shotSize,
			cameraAngle,
			lighting,
		});

		const shot: DirectorShot = {
			shotId,
			sequenceId: `${params.storyboardId}_SEQ_01`,
			sceneId,
			orderIndex: i + 1,
			narrativePurpose: beat.narrativePurpose,
			characterIds: activeChars.map((c) => c.characterId),
			objectIds: activeObjs.map((o) => o.objectId),
			environmentId: beat.environmentId,
			action: beat.action,
			emotionalObjective: beat.emotionalObjective,
			framing: 'vertical 9:16 rule-of-thirds',
			shotSize,
			cameraAngle,
			cameraMovement,
			lensStyle: beat.lensStyle || '35mm cinematic anamorphic',
			composition: `${shotSize}, clear focal hierarchy`,
			subjectPlacement: activeChars.length > 0 ? 'center-weighted upper-middle third above caption safe zone' : 'environmental focal center',
			lighting,
			depth: 'layered foreground, midground subject, atmospheric background',
			foreground: world?.importantObjects?.[0] || 'subtle environmental framing element',
			midground: activeChars.map((c) => c.canonicalName).join(', ') || beat.action,
			background: world?.name || params.storyBible.worldSetting,
			visualContinuityRequirements: continuityReqs,
			previousShotId: prevShot ? prevShot.shotId : null,
			nextShotId: i < beats.length - 1 ? `${params.storyboardId}_SH_${String(i + 2).padStart(2, '0')}` : null,
			narration: beat.narration,
			dialogue: beat.dialogue,
			intendedDurationSec: beat.durationTargetSec ?? (isCta ? 3.0 : 4.2),
			transitionStrategy: transitions[i % transitions.length] || 'fade',
			assetType,
			keyframePrompt: assetType === 'procedural_card' ? '' : keyframePrompt,
			negativePrompt,
			futureI2vMotionPrompt: `${cameraMovement} camera, ${beat.action}, natural subtle environmental motion`,
			motionDirection: {
				visualComposition: `${shotSize} (${cameraAngle}) inside ${world?.name || params.storyBible.worldSetting}; ${lighting}`,
				subjectMotion: activeChars.length > 0 ? `${activeChars.map((c) => c.canonicalName).join(', ')}: ${beat.action}` : beat.action,
				cameraMotion: `${cameraMovement} with smooth 35mm cinematic stabilization`,
				environmentalMotion: world?.weather ? `Subtle ${world.weather} and atmospheric lighting shifts` : 'Subtle ambient environmental motion',
				continuityConstraints: continuityReqs,
				speed: beat.narrativePurpose === 'climax' || beat.narrativePurpose === 'escalation' ? 'dynamic' : 'measured',
				emotionalIntent: beat.emotionalObjective,
			},
			audioDirection: beat.audioDirection || {
				ambienceCue: world?.atmosphere || 'subtle atmospheric bed',
				musicMood: params.storyBible.tone,
				sfxCues: [],
			},
			voiceDirection: beat.voiceDirection || {
				speakerRole: 'narrator',
				voiceProfileRef: 'mayurix_narrative',
				deliveryEmotion: beat.emotionalObjective,
			},
			referenceAssetIds,
		};

		shots.push(shot);
	}

	return {
		storyboardId: params.storyboardId,
		businessUnitId: 'MAYURIX',
		storyId: params.storyBible.storyId,
		status: 'awaiting_founder_review',
		shots,
	};
}

/**
 * Creative Quality Agent: evaluates storyboard + keyframes without overriding Founder authority.
 */
export function evaluateMayurixCreativeQuality(params: {
	storyBible: MayurixStoryBible;
	storyboard: MayurixStoryboard;
	characters: MayurixCharacterBible[];
	worlds: MayurixWorldBible[];
}): CreativeQaEvaluation {
	const reasons: string[] = [];
	const shots = params.storyboard.shots || [];
	const totalDur = shots.reduce((acc, s) => acc + s.intendedDurationSec, 0) || 1;
	const visualFirstDur = shots
		.filter((s) => s.assetType !== 'procedural_card')
		.reduce((acc, s) => acc + s.intendedDurationSec, 0);
	const visualFirstRatio = visualFirstDur / totalDur;

	const hasHook = shots[0]?.narrativePurpose === 'hook';
	const hasClimax = shots.some((s) => s.narrativePurpose === 'climax');
	const hasResolution = shots.some((s) => s.narrativePurpose === 'resolution');
	const uniqueEnvs = new Set(shots.map((s) => s.environmentId)).size;
	const uniqueShotSizes = new Set(shots.map((s) => s.shotSize)).size;

	const hashes = shots.map((s) => s.generatedKeyframeSha256).filter(Boolean) as string[];
	const duplicateHashes = hashes.length - new Set(hashes).size;

	if (!hasHook) reasons.push('WEAK_HOOK: Opening shot does not have narrativePurpose="hook".');
	if (!hasClimax || !hasResolution) reasons.push('INCOMPLETE_ARC: Missing climax or resolution shot.');
	if (shots.length < 5) reasons.push(`INSUFFICIENT_SHOT_DIVERSITY: Only ${shots.length} shots (recommend >= 5).`);
	if (visualFirstRatio < 0.7) reasons.push(`EXCESSIVE_TEXT_CARDS: Visual-first ratio ${(visualFirstRatio * 100).toFixed(1)}% < 70%.`);
	if (duplicateHashes > 0) reasons.push(`REPEATED_IMAGERY: ${duplicateHashes} duplicate keyframe SHA-256 detected.`);
	if (uniqueShotSizes < 2 && shots.length >= 4) reasons.push('LOW_SHOT_DIVERSITY: Vary shotSize across sequence.');

	// Check character/world consistency links
	const charIds = new Set(params.characters.map((c) => c.characterId));
	const worldIds = new Set(params.worlds.map((w) => w.environmentId));
	let continuityBroken = false;
	for (const sh of shots) {
		for (const cid of sh.characterIds) {
			if (!charIds.has(cid)) continuityBroken = true;
		}
		if (sh.assetType !== 'procedural_card' && !worldIds.has(sh.environmentId)) {
			continuityBroken = true;
		}
	}
	if (continuityBroken) {
		reasons.push('CONTINUITY_BIBLE_MISMATCH: Shot references unknown characterId or environmentId.');
	}

	const dimensions = {
		hookStrength: hasHook ? 5 : 2,
		storyCoherence: hasClimax && hasResolution ? 5 : 3,
		pacing: shots.length >= 5 && totalDur <= 45 ? 5 : 3,
		visualContinuity: continuityBroken ? 2 : 5,
		shotDiversity: uniqueShotSizes >= 2 || uniqueEnvs >= 2 ? 5 : 3,
		antiSlideshowScore: visualFirstRatio >= 0.7 ? 5 : 1,
	};

	const avg = Object.values(dimensions).reduce((a, b) => a + b, 0) / Object.values(dimensions).length;
	let verdict: CreativeQaVerdict = 'PASS';
	if (!hasClimax && !hasHook) verdict = 'REJECT';
	else if (!hasHook || !hasResolution) verdict = 'REVISE_STORY';
	else if (reasons.length > 0) verdict = 'REVISE_SHOTS';

	return {
		verdict,
		qaScope: 'STRUCTURAL_ONLY',
		visualReviewState: 'NOT_YET_REVIEWED',
		overallScore: Math.round(avg * 10) / 10,
		dimensions,
		reasons,
		requiresFounderApproval: true,
		evaluatedAtUtc: new Date().toISOString(),
	};
}

/**
 * Explicit structural QA entrypoint (distinct from generated visual QA).
 */
export const evaluateStoryboardStructureQA = evaluateMayurixCreativeQuality;

/**
 * Generated Visual QA: evaluates actual generated keyframe assets and visual inspection outcomes.
 * Never returns VISUAL_QA_PASSED if keyframes have not been generated and inspected.
 */
export function evaluateGeneratedVisualQA(params: {
	structuralQa: CreativeQaEvaluation;
	storyboard: MayurixStoryboard;
	shotInspections: ShotVisualInspection[];
	requireReferenceConditioningForCharactersAndObjects?: boolean;
}): GeneratedVisualQaEvaluation {
	const shots = params.storyboard.shots || [];
	const visualShots = shots.filter((s) => s.assetType !== 'procedural_card');
	const inspMap = new Map(params.shotInspections.map((ins) => [ins.shotId, ins]));
	const defects: string[] = [];
	let inspectedShotCount = 0;
	let referenceConditionedShotCount = 0;
	const seenHashes = new Set<string>();

	for (const shot of visualShots) {
		const insp = inspMap.get(shot.shotId);
		const sha = insp?.generatedKeyframeSha256 || shot.generatedKeyframeSha256;
		if (!sha || !insp) {
			defects.push(`NOT_YET_REVIEWED: ${shot.shotId} lacks generated keyframe or visual inspection.`);
			continue;
		}
		inspectedShotCount++;
		if (seenHashes.has(sha)) {
			defects.push(`DUPLICATE_GENERATED_KEYFRAME: ${shot.shotId} shares SHA-256 ${sha}.`);
		}
		seenHashes.add(sha);

		if (insp.referenceIdsUsed.length > 0) {
			referenceConditionedShotCount++;
		}
		const needsRef = (shot.characterIds?.length || 0) > 0 || (shot.objectIds?.length || 0) > 0;
		if (params.requireReferenceConditioningForCharactersAndObjects && needsRef && insp.referenceIdsUsed.length === 0) {
			defects.push(`UNCONDITIONED_CONTINUITY_SHOT: ${shot.shotId} has characters/objects without reference conditioning.`);
		}
		if (!insp.characterConsistencyPassed) defects.push(`CHARACTER_DRIFT: ${shot.shotId}`);
		if (!insp.objectConsistencyPassed) defects.push(`OBJECT_DRIFT: ${shot.shotId}`);
		if (!insp.environmentConsistencyPassed) defects.push(`ENVIRONMENT_DRIFT: ${shot.shotId}`);
		if (!insp.noUnwantedTextOrArtifacts) defects.push(`ARTIFACT_OR_TEXT_DETECTED: ${shot.shotId}`);
	}

	let visualReviewState: VisualReviewState = 'VISUAL_QA_PASSED';
	if (inspectedShotCount < visualShots.length || visualShots.length === 0) {
		visualReviewState = 'NOT_YET_REVIEWED';
	} else if (defects.some((d) => d.startsWith('DUPLICATE_GENERATED_KEYFRAME') || d.startsWith('ARTIFACT_OR_TEXT_DETECTED'))) {
		visualReviewState = 'VISUAL_QA_REJECTED';
	} else if (defects.length > 0) {
		visualReviewState = 'VISUAL_QA_REVISION_REQUIRED';
	}

	return {
		structuralVerdict: params.structuralQa.verdict,
		visualReviewState,
		inspectedShotCount,
		totalShotCount: visualShots.length,
		referenceConditionedShotCount,
		defects,
		requiresFounderApproval: true,
		evaluatedAtUtc: new Date().toISOString(),
	};
}

async function buildStudioAuditStmt(
	db: D1Database,
	eventType: string,
	actorId: string,
	correlationId: string,
	payload: Record<string, unknown>
) {
	const prev = await db
		.prepare('SELECT event_digest FROM event_log ORDER BY rowid DESC LIMIT 1')
		.first<{ event_digest: string }>();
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

export async function saveStoryBibleInD1(
	db: D1Database,
	story: MayurixStoryBible,
	actorId: string
): Promise<{ success: boolean; httpStatus: number; story?: MayurixStoryBible; defects?: string[] }> {
	const check = validateStoryBible(story);
	if (!check.valid) {
		const isBu = check.defects.some((d) => d.includes('BUSINESS_UNIT_ISOLATION_VIOLATION'));
		return { success: false, httpStatus: isBu ? 403 : 422, defects: check.defects };
	}
	const now = new Date().toISOString();
	await db.batch([
		db
			.prepare(
				`INSERT INTO mayurix_story_bibles (
					id, business_unit_id, working_title, genre, subgenre, tone, storytelling_style,
					visual_style, series_universe_id, episode_number, story_json, status, created_by_actor_id, created_at_utc, updated_at_utc
				) VALUES (?, 'MAYURIX', ?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', ?, ?, ?)
				ON CONFLICT(id) DO UPDATE SET working_title=excluded.working_title, story_json=excluded.story_json, updated_at_utc=excluded.updated_at_utc`
			)
			.bind(
				story.storyId,
				story.workingTitle,
				story.genre,
				story.subgenre || null,
				story.tone,
				story.storytellingStyle,
				story.visualStyle,
				story.seriesUniverseId || null,
				story.episodeNumber ?? null,
				JSON.stringify(story),
				actorId,
				now,
				now
			),
		await buildStudioAuditStmt(db, 'mayurix_story_bible_saved', actorId, story.storyId, {
			genre: story.genre,
			workingTitle: story.workingTitle,
		}),
	]);
	return { success: true, httpStatus: 201, story };
}

export async function saveCharacterBibleInD1(
	db: D1Database,
	char: MayurixCharacterBible,
	actorId: string
): Promise<{ success: boolean; httpStatus: number; character?: MayurixCharacterBible; error?: string }> {
	if (char.businessUnitId !== 'MAYURIX') {
		return { success: false, httpStatus: 403, error: 'BUSINESS_UNIT_ISOLATION_VIOLATION' };
	}
	const now = new Date().toISOString();
	await db.batch([
		db
			.prepare(
				`INSERT INTO mayurix_character_bibles (
					id, business_unit_id, story_id, canonical_name, character_json, locked, created_at_utc, updated_at_utc
				) VALUES (?, 'MAYURIX', ?, ?, ?, ?, ?, ?)
				ON CONFLICT(id) DO UPDATE SET character_json=excluded.character_json, locked=excluded.locked, updated_at_utc=excluded.updated_at_utc`
			)
			.bind(char.characterId, char.storyId || null, char.canonicalName, JSON.stringify(char), char.locked ? 1 : 0, now, now),
		await buildStudioAuditStmt(db, 'mayurix_character_bible_saved', actorId, char.characterId, {
			canonicalName: char.canonicalName,
			locked: char.locked,
		}),
	]);
	return { success: true, httpStatus: 201, character: char };
}

export async function saveWorldBibleInD1(
	db: D1Database,
	world: MayurixWorldBible,
	actorId: string
): Promise<{ success: boolean; httpStatus: number; world?: MayurixWorldBible; error?: string }> {
	if (world.businessUnitId !== 'MAYURIX') {
		return { success: false, httpStatus: 403, error: 'BUSINESS_UNIT_ISOLATION_VIOLATION' };
	}
	const now = new Date().toISOString();
	await db.batch([
		db
			.prepare(
				`INSERT INTO mayurix_world_bibles (
					id, business_unit_id, story_id, environment_name, world_json, locked, created_at_utc, updated_at_utc
				) VALUES (?, 'MAYURIX', ?, ?, ?, ?, ?, ?)
				ON CONFLICT(id) DO UPDATE SET world_json=excluded.world_json, locked=excluded.locked, updated_at_utc=excluded.updated_at_utc`
			)
			.bind(world.environmentId, world.storyId || null, world.name, JSON.stringify(world), world.locked ? 1 : 0, now, now),
		await buildStudioAuditStmt(db, 'mayurix_world_bible_saved', actorId, world.environmentId, {
			name: world.name,
			locked: world.locked,
		}),
	]);
	return { success: true, httpStatus: 201, world };
}

export async function createAndSaveStoryboardInD1(
	db: D1Database,
	storyId: string,
	actorId: string
): Promise<{ success: boolean; httpStatus: number; storyboard?: MayurixStoryboard; error?: string }> {
	const sRow = await db.prepare('SELECT story_json FROM mayurix_story_bibles WHERE id = ?').bind(storyId).first<{ story_json: string }>();
	if (!sRow) return { success: false, httpStatus: 404, error: `STORY_BIBLE_NOT_FOUND: ${storyId}` };

	const storyBible = JSON.parse(sRow.story_json) as MayurixStoryBible;
	const charRows = await db.prepare('SELECT character_json FROM mayurix_character_bibles WHERE story_id = ? OR story_id IS NULL').bind(storyId).all<{ character_json: string }>();
	const objRows = await db.prepare('SELECT object_json FROM mayurix_object_bibles WHERE story_id = ? OR story_id IS NULL').bind(storyId).all<{ object_json: string }>();
	const worldRows = await db.prepare('SELECT world_json FROM mayurix_world_bibles WHERE story_id = ? OR story_id IS NULL').bind(storyId).all<{ world_json: string }>();
	const characters = (charRows.results || []).map((r) => JSON.parse(r.character_json) as MayurixCharacterBible);
	const objects = (objRows.results || []).map((r) => JSON.parse(r.object_json) as MayurixObjectBible);
	const worlds = (worldRows.results || []).map((r) => JSON.parse(r.world_json) as MayurixWorldBible);

	const storyboardId = `SB-MAYURIX-${Date.now()}`;
	const storyboard = directStoryboardFromBibles({ storyboardId, storyBible, characters, objects, worlds });
	storyboard.creativeQa = evaluateMayurixCreativeQuality({ storyBible, storyboard, characters, worlds });

	const now = new Date().toISOString();
	await db.batch([
		db
			.prepare(
				`INSERT INTO mayurix_storyboards (
					id, business_unit_id, story_id, status, shots_json, creative_qa_json, created_at_utc, updated_at_utc
				) VALUES (?, 'MAYURIX', ?, ?, ?, ?, ?, ?)`
			)
			.bind(storyboardId, storyId, storyboard.status, JSON.stringify(storyboard.shots), JSON.stringify(storyboard.creativeQa), now, now),
		await buildStudioAuditStmt(db, 'mayurix_storyboard_created', actorId, storyboardId, {
			storyId,
			shotCount: storyboard.shots.length,
			creativeQaVerdict: storyboard.creativeQa.verdict,
		}),
	]);

	return { success: true, httpStatus: 201, storyboard };
}

export async function applyStoryboardActionInD1(
	db: D1Database,
	params: {
		storyboardId: string;
		action: 'approve' | 'reject' | 'edit_prompt' | 'reorder_shots' | 'replace_shot';
		shotId?: string;
		newPrompt?: string;
		orderedShotIds?: string[];
		replacementShot?: DirectorShot;
		actorId: string;
	}
): Promise<{ success: boolean; httpStatus: number; storyboard?: MayurixStoryboard; error?: string }> {
	const row = await db.prepare('SELECT * FROM mayurix_storyboards WHERE id = ?').bind(params.storyboardId).first<Record<string, unknown>>();
	if (!row) return { success: false, httpStatus: 404, error: `STORYBOARD_NOT_FOUND: ${params.storyboardId}` };

	let shots = JSON.parse(String(row.shots_json)) as DirectorShot[];
	let status = row.status as MayurixStoryboard['status'];

	if (params.action === 'approve') status = 'approved';
	else if (params.action === 'reject') status = 'rejected';
	else if (params.action === 'edit_prompt' && params.shotId && params.newPrompt) {
		shots = shots.map((s) => (s.shotId === params.shotId ? { ...s, keyframePrompt: params.newPrompt || s.keyframePrompt } : s));
	} else if (params.action === 'reorder_shots' && Array.isArray(params.orderedShotIds)) {
		const map = new Map(shots.map((s) => [s.shotId, s]));
		const reordered = params.orderedShotIds.map((id) => map.get(id)).filter((s): s is DirectorShot => Boolean(s));
		if (reordered.length !== shots.length) return { success: false, httpStatus: 400, error: 'INVALID_SHOT_REORDER_IDS' };
		shots = reordered.map((s, idx) => ({ ...s, orderIndex: idx + 1 }));
	} else if (params.action === 'replace_shot' && params.shotId && params.replacementShot) {
		shots = shots.map((s) => (s.shotId === params.shotId ? params.replacementShot || s : s));
	} else {
		return { success: false, httpStatus: 400, error: 'INVALID_STORYBOARD_ACTION' };
	}

	const now = new Date().toISOString();
	await db.batch([
		db
			.prepare('UPDATE mayurix_storyboards SET status = ?, shots_json = ?, approved_by_actor_id = ?, updated_at_utc = ? WHERE id = ?')
			.bind(status, JSON.stringify(shots), params.action === 'approve' ? params.actorId : null, now, params.storyboardId),
		await buildStudioAuditStmt(db, `mayurix_storyboard_${params.action}`, params.actorId, params.storyboardId, {
			status,
			shotId: params.shotId || null,
		}),
	]);

	return {
		success: true,
		httpStatus: 200,
		storyboard: {
			storyboardId: params.storyboardId,
			businessUnitId: 'MAYURIX',
			storyId: String(row.story_id),
			status,
			shots,
		},
	};
}

export async function saveObjectBibleInD1(
	db: D1Database,
	obj: MayurixObjectBible,
	actorId: string
): Promise<{ success: boolean; httpStatus: number; objectBible?: MayurixObjectBible; error?: string }> {
	if (obj.businessUnitId !== 'MAYURIX') {
		return { success: false, httpStatus: 403, error: 'BUSINESS_UNIT_ISOLATION_VIOLATION' };
	}
	const now = new Date().toISOString();
	await db.batch([
		db
			.prepare(
				`INSERT INTO mayurix_object_bibles (
					id, business_unit_id, story_id, canonical_name, object_json, locked, created_at_utc, updated_at_utc
				) VALUES (?, 'MAYURIX', ?, ?, ?, ?, ?, ?)
				ON CONFLICT(id) DO UPDATE SET object_json=excluded.object_json, locked=excluded.locked, updated_at_utc=excluded.updated_at_utc`
			)
			.bind(obj.objectId, obj.storyId || null, obj.canonicalName, JSON.stringify(obj), obj.locked ? 1 : 0, now, now),
		await buildStudioAuditStmt(db, 'mayurix_object_bible_saved', actorId, obj.objectId, {
			canonicalName: obj.canonicalName,
			category: obj.category,
		}),
	]);
	return { success: true, httpStatus: 201, objectBible: obj };
}

export async function registerReferenceAssetInD1(
	db: D1Database,
	ref: CanonicalReferenceAsset,
	actorId: string
): Promise<{ success: boolean; httpStatus: number; referenceAsset?: CanonicalReferenceAsset; error?: string }> {
	if (ref.businessUnitId !== 'MAYURIX') {
		return { success: false, httpStatus: 403, error: 'BUSINESS_UNIT_ISOLATION_VIOLATION' };
	}
	if (!ref.sha256Digest || !ref.model || !ref.provider || !ref.prompt) {
		return { success: false, httpStatus: 422, error: 'INCOMPLETE_REFERENCE_PROVENANCE' };
	}
	const now = ref.createdAtUtc || new Date().toISOString();
	await db.batch([
		db
			.prepare(
				`INSERT INTO mayurix_reference_assets (
					id, business_unit_id, entity_type, entity_id, story_id, role, provider, model, prompt, seed,
					sha256_digest, mime_type, width, height, storage_path, provenance_json, status, created_at_utc
				) VALUES (?, 'MAYURIX', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
				ON CONFLICT(id) DO UPDATE SET sha256_digest=excluded.sha256_digest, status=excluded.status, provenance_json=excluded.provenance_json`
			)
			.bind(
				ref.referenceId,
				ref.entityType,
				ref.entityId,
				ref.storyId || null,
				ref.role,
				ref.provider,
				ref.model,
				ref.prompt,
				ref.seed ?? null,
				ref.sha256Digest,
				ref.mimeType,
				ref.width,
				ref.height,
				ref.storagePath,
				JSON.stringify(ref.provenance),
				ref.status,
				now
			),
		await buildStudioAuditStmt(db, 'mayurix_reference_asset_registered', actorId, ref.referenceId, {
			entityType: ref.entityType,
			entityId: ref.entityId,
			sha256Digest: ref.sha256Digest,
		}),
	]);
	return { success: true, httpStatus: 201, referenceAsset: ref };
}

export async function saveVisualQaReviewInD1(
	db: D1Database,
	params: {
		storyboardId: string;
		shotInspections: ShotVisualInspection[];
		requireReferenceConditioningForCharactersAndObjects?: boolean;
		actorId: string;
	}
): Promise<{ success: boolean; httpStatus: number; visualQa?: GeneratedVisualQaEvaluation; error?: string }> {
	const sbRow = await db.prepare('SELECT * FROM mayurix_storyboards WHERE id = ?').bind(params.storyboardId).first<Record<string, unknown>>();
	if (!sbRow) return { success: false, httpStatus: 404, error: `STORYBOARD_NOT_FOUND: ${params.storyboardId}` };

	const shots = JSON.parse(String(sbRow.shots_json)) as DirectorShot[];
	const structuralQa = JSON.parse(String(sbRow.creative_qa_json || '{"verdict":"PASS","overallScore":5,"dimensions":{},"reasons":[],"requiresFounderApproval":true}')) as CreativeQaEvaluation;
	const storyboard: MayurixStoryboard = {
		storyboardId: params.storyboardId,
		businessUnitId: 'MAYURIX',
		storyId: String(sbRow.story_id),
		status: sbRow.status as MayurixStoryboard['status'],
		shots,
		creativeQa: structuralQa,
	};

	const visualQa = evaluateGeneratedVisualQA({
		structuralQa,
		storyboard,
		shotInspections: params.shotInspections,
		requireReferenceConditioningForCharactersAndObjects: params.requireReferenceConditioningForCharactersAndObjects,
	});

	const reviewId = `VQA-${params.storyboardId}-${Date.now()}`;
	await db.batch([
		db
			.prepare(
				`INSERT INTO mayurix_visual_qa_reviews (
					id, business_unit_id, storyboard_id, structural_verdict, visual_review_state,
					shot_inspections_json, defects_json, reviewed_by_actor_id, reviewed_at_utc
				) VALUES (?, 'MAYURIX', ?, ?, ?, ?, ?, ?, ?)`
			)
			.bind(
				reviewId,
				params.storyboardId,
				visualQa.structuralVerdict,
				visualQa.visualReviewState,
				JSON.stringify(params.shotInspections),
				JSON.stringify(visualQa.defects),
				params.actorId,
				visualQa.evaluatedAtUtc
			),
		await buildStudioAuditStmt(db, 'mayurix_visual_qa_recorded', params.actorId, params.storyboardId, {
			reviewId,
			visualReviewState: visualQa.visualReviewState,
			inspectedShotCount: visualQa.inspectedShotCount,
			referenceConditionedShotCount: visualQa.referenceConditionedShotCount,
		}),
	]);

	return { success: true, httpStatus: 201, visualQa };
}

export const DEFAULT_MAYURIX_VISION_MODEL = '@cf/meta/llama-3.2-11b-vision-instruct';

export interface VisionQaDimensionScores {
	characterIdentityConsistency: number;
	wardrobeConsistency: number;
	objectConsistency: number;
	environmentWorldConsistency: number;
	anatomyCoherence: number;
	limbsHandsFingersClean: number;
	noUnwantedTextOrWatermark: number;
	artifactFreeQuality: number;
	shotAdherence: number;
	continuityWithReferencesAndAdjacent: number;
}

export interface VisionQaInspectionInput {
	episodeId: string;
	shotId: string;
	keyframeMimeType: 'image/png' | 'image/jpeg';
	keyframeBytes: Uint8Array;
	keyframeSha256: string;
	shotPrompt: string;
	characterCanonSummary: string;
	objectCanonSummary: string;
	worldCanonSummary: string;
	referenceAssets: Array<{ referenceId: string; role: 'character' | 'object'; mimeType: 'image/png' | 'image/jpeg'; bytes: Uint8Array; sha256: string }>;
	adjacentPreviousShot?: { shotId: string; mimeType: 'image/png' | 'image/jpeg'; bytes: Uint8Array; sha256: string } | null;
	attempt: number;
}

export interface VisionQaInspectionResult {
	success: boolean;
	decision: 'PASS' | 'REVISION_REQUIRED' | 'BLOCKED';
	dimensionScores: VisionQaDimensionScores;
	findings: string[];
	requestedCorrections: string[];
	model: string;
	provider: string;
	inspectedAtUtc: string;
	errorCode?: string;
	errorMessage?: string;
}

export interface VisionQaInspector {
	inspectKeyframe(input: VisionQaInspectionInput): Promise<VisionQaInspectionResult>;
}

export interface TechnicalKeyframeValidationResult {
	valid: boolean;
	errors: string[];
	byteLength: number;
	mimeType: 'image/png' | 'image/jpeg' | null;
	width: number;
	height: number;
	sha256: string;
}

export function validateTechnicalKeyframe(params: {
	bytes: Uint8Array;
	expectedSha256: string;
	actualSha256: string;
	mimeType: 'image/png' | 'image/jpeg';
	width: number;
	height: number;
	minBytes: number;
	provider: string;
	model: string;
	referenceIdsUsed: string[];
	requiredReferenceIds: string[];
}): TechnicalKeyframeValidationResult {
	const errors: string[] = [];
	const isJpeg = params.bytes.length >= 3 && params.bytes[0] === 0xff && params.bytes[1] === 0xd8 && params.bytes[2] === 0xff;
	const isPng =
		params.bytes.length >= 8 &&
		params.bytes[0] === 0x89 &&
		params.bytes[1] === 0x50 &&
		params.bytes[2] === 0x4e &&
		params.bytes[3] === 0x47;
	if (!isJpeg && !isPng) errors.push('INVALID_IMAGE_MAGIC_HEADER');
	if (params.bytes.length < params.minBytes) errors.push(`UNDERSIZED_IMAGE_${params.bytes.length}_LT_${params.minBytes}`);
	if (params.width <= 0 || params.height <= 0) errors.push('INVALID_DIMENSIONS');
	if (!params.actualSha256 || params.actualSha256 !== params.expectedSha256) errors.push('SHA256_MISMATCH');
	if (!params.provider || !params.model) errors.push('MISSING_PROVIDER_PROVENANCE');
	for (const reqRef of params.requiredReferenceIds) {
		if (!params.referenceIdsUsed.includes(reqRef)) {
			errors.push(`MISSING_REQUIRED_REFERENCE_${reqRef}`);
		}
	}
	return {
		valid: errors.length === 0,
		errors,
		byteLength: params.bytes.length,
		mimeType: isPng ? 'image/png' : isJpeg ? 'image/jpeg' : null,
		width: params.width,
		height: params.height,
		sha256: params.actualSha256,
	};
}

function zeroDimensionScores(): VisionQaDimensionScores {
	return {
		characterIdentityConsistency: 0,
		wardrobeConsistency: 0,
		objectConsistency: 0,
		environmentWorldConsistency: 0,
		anatomyCoherence: 0,
		limbsHandsFingersClean: 0,
		noUnwantedTextOrWatermark: 0,
		artifactFreeQuality: 0,
		shotAdherence: 0,
		continuityWithReferencesAndAdjacent: 0,
	};
}

function bytesToBase64(bytes: Uint8Array): string {
	let bin = '';
	for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]!);
	return btoa(bin);
}

export class WorkersAiVisionQaInspector implements VisionQaInspector {
	private ai: { run(model: string, input: Record<string, unknown>): Promise<unknown> } | null;
	private model: string;

	constructor(ai: { run(model: string, input: Record<string, unknown>): Promise<unknown> } | null | undefined, model = DEFAULT_MAYURIX_VISION_MODEL) {
		this.ai = ai || null;
		this.model = model;
	}

	async inspectKeyframe(input: VisionQaInspectionInput): Promise<VisionQaInspectionResult> {
		const inspectedAtUtc = new Date().toISOString();
		if (!this.ai) {
			return {
				success: false,
				decision: 'BLOCKED',
				dimensionScores: zeroDimensionScores(),
				findings: ['Vision QA model binding unavailable'],
				requestedCorrections: [],
				model: this.model,
				provider: 'cloudflare_workers_ai',
				inspectedAtUtc,
				errorCode: 'VISION_QA_UNAVAILABLE',
				errorMessage: 'Workers AI binding unavailable for visual QA inspection.',
			};
		}

		const contentParts: Array<Record<string, unknown>> = [
			{
				type: 'text',
				text: [
					`Perform strict visual QA on Mayurix keyframe ${input.episodeId}/${input.shotId} (attempt ${input.attempt}).`,
					`Shot prompt: ${input.shotPrompt}`,
					`Character canon: ${input.characterCanonSummary}`,
					`Object canon: ${input.objectCanonSummary}`,
					`World canon: ${input.worldCanonSummary}`,
					`Evaluate all 10 dimensions (0-100): characterIdentityConsistency, wardrobeConsistency, objectConsistency, environmentWorldConsistency, anatomyCoherence, limbsHandsFingersClean, noUnwantedTextOrWatermark, artifactFreeQuality, shotAdherence, continuityWithReferencesAndAdjacent.`,
					`Return ONLY strict JSON: {"decision":"PASS"|"REVISION_REQUIRED"|"BLOCKED","dimensionScores":{...},"findings":["..."],"requestedCorrections":["..."]}`,
				].join('\n'),
			},
			{
				type: 'image_url',
				image_url: { url: `data:${input.keyframeMimeType};base64,${bytesToBase64(input.keyframeBytes)}` },
			},
		];
		for (const ref of input.referenceAssets) {
			contentParts.push({
				type: 'image_url',
				image_url: { url: `data:${ref.mimeType};base64,${bytesToBase64(ref.bytes)}` },
			});
		}
		if (input.adjacentPreviousShot) {
			contentParts.push({
				type: 'image_url',
				image_url: { url: `data:${input.adjacentPreviousShot.mimeType};base64,${bytesToBase64(input.adjacentPreviousShot.bytes)}` },
			});
		}

		try {
			const callVision = () =>
				this.ai!.run(this.model, {
					messages: [
						{
							role: 'system',
							content: 'You are AG-QA-001 Visual QA Inspector. Inspect the supplied keyframe against references for defects, extra hands/limbs, text/watermarks, and continuity. Output strict JSON only.',
						},
						{
							role: 'user',
							content: contentParts,
						},
					],
					max_tokens: 512,
					temperature: 0.1,
				});
			let raw: { response?: unknown } | string | null;
			try {
				raw = (await callVision()) as { response?: unknown } | string | null;
			} catch (err) {
				const msg = err instanceof Error ? err.message : String(err || '');
				if (msg.includes('5016') || msg.toLowerCase().includes("prompt 'agree'")) {
					await this.ai!.run(this.model, { prompt: 'agree' }).catch(() => null);
					raw = (await callVision()) as { response?: unknown } | string | null;
				} else {
					throw err;
				}
			}

			const text = typeof raw === 'string' ? raw : typeof raw?.response === 'string' ? raw.response : JSON.stringify(raw?.response || raw || '');
			const jsonMatch = text.match(/\{[\s\S]*\}/);
			if (!jsonMatch) {
				throw new Error('VISION_QA_NON_JSON_RESPONSE');
			}
			const parsed = JSON.parse(jsonMatch[0]) as {
				decision?: unknown;
				dimensionScores?: Record<string, unknown>;
				findings?: unknown;
				requestedCorrections?: unknown;
			};

			if (parsed.decision !== 'PASS' && parsed.decision !== 'REVISION_REQUIRED' && parsed.decision !== 'BLOCKED') {
				throw new Error('VISION_QA_INVALID_DECISION');
			}
			const ds = parsed.dimensionScores || {};
			const requiredKeys: Array<keyof VisionQaDimensionScores> = [
				'characterIdentityConsistency',
				'wardrobeConsistency',
				'objectConsistency',
				'environmentWorldConsistency',
				'anatomyCoherence',
				'limbsHandsFingersClean',
				'noUnwantedTextOrWatermark',
				'artifactFreeQuality',
				'shotAdherence',
				'continuityWithReferencesAndAdjacent',
			];
			const scores = zeroDimensionScores();
			for (const k of requiredKeys) {
				const v = Number(ds[k]);
				if (!Number.isFinite(v) || v < 0 || v > 100) {
					throw new Error(`VISION_QA_INVALID_SCORE_${k}`);
				}
				scores[k] = v;
			}

			return {
				success: true,
				decision: parsed.decision,
				dimensionScores: scores,
				findings: Array.isArray(parsed.findings) ? parsed.findings.map(String) : [],
				requestedCorrections: Array.isArray(parsed.requestedCorrections) ? parsed.requestedCorrections.map(String) : [],
				model: this.model,
				provider: 'cloudflare_workers_ai',
				inspectedAtUtc,
			};
		} catch (err) {
			return {
				success: false,
				decision: 'BLOCKED',
				dimensionScores: zeroDimensionScores(),
				findings: [err instanceof Error ? err.message : String(err)],
				requestedCorrections: [],
				model: this.model,
				provider: 'cloudflare_workers_ai',
				inspectedAtUtc,
				errorCode: 'VISION_QA_INSPECTION_FAILED',
				errorMessage: err instanceof Error ? err.message : String(err),
			};
		}
	}
}

export interface DialogueScreenplayScene {
	beatId?: string;
	speaker: string;
	speakerId?: number;
	spokenLine: string;
	visualAction: string;
	cameraFraming: string;
	location?: string;
}

const META_PROSE_PATTERN = /\b(scene\s+\d+|hinting\s+at|sparking\s+curiosity|in\s+this\s+scene|this\s+episode|viewers\s+will|establishing\s+shot)\b/i;

export function validateDialogueScreenplay(scenes: DialogueScreenplayScene[]): {
	valid: boolean;
	errors: string[];
} {
	const errors: string[] = [];
	if (!Array.isArray(scenes) || scenes.length < 4) {
		return { valid: false, errors: ['SCREENPLAY_TOO_SHORT: At least 4 dialogue scenes required.'] };
	}
	const seenLines = new Set<string>();
	const framings = new Set<string>();
	for (let i = 0; i < scenes.length; i++) {
		const s = scenes[i]!;
		const line = String(s.spokenLine || '').trim();
		const norm = line.toLowerCase().replace(/[^a-z0-9\s]/g, '').trim();
		if (!line) {
			errors.push(`EMPTY_SPOKEN_LINE_AT_${i + 1}`);
			continue;
		}
		if (META_PROSE_PATTERN.test(line)) {
			errors.push(`META_PROSE_DETECTED_AT_${i + 1}`);
		}
		const wordCount = line.split(/\s+/).filter(Boolean).length;
		if (wordCount > 22) {
			errors.push(`SPOKEN_LINE_TOO_LONG_AT_${i + 1}: ${wordCount} words (max 22)`);
		}
		if (seenLines.has(norm)) {
			errors.push(`DUPLICATE_SPOKEN_LINE_AT_${i + 1}`);
		}
		seenLines.add(norm);
		if (s.cameraFraming) framings.add(String(s.cameraFraming).toLowerCase());
	}
	if (framings.size < 2) {
		errors.push('INSUFFICIENT_CAMERA_VARIETY: At least 2 distinct camera framings required.');
	}
	return { valid: errors.length === 0, errors };
}
