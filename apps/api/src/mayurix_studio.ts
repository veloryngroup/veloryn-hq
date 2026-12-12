/**
 * Veloryn Group - MVP-2B.5: Mayurix Creative Direction, Storyboard & Cinematic Production Layer
 *
 * Genre-independent global AI entertainment studio layer:
 * Concept -> Story Bible -> Character/World Bibles -> Director -> Storyboard -> Keyframes -> I2V Interface -> Creative QA -> Founder Approval
 */

import { type D1Database, prepareAuditEventStatement } from './db.js';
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
	audioDirection: AudioDirectionSpec;
	voiceDirection: VoiceDirectionSpec;
	referenceAssetIds: string[];
	generatedKeyframeSha256?: string;
	generatedKeyframePath?: string;
}

export type CreativeQaVerdict = 'PASS' | 'REVISE_SHOTS' | 'REVISE_STORY' | 'REJECT';

export interface CreativeQaEvaluation {
	verdict: CreativeQaVerdict;
	overallScore: number;
	dimensions: Record<string, number>;
	reasons: string[];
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

export function buildShotKeyframePrompt(params: {
	storyBible: MayurixStoryBible;
	beat: StoryBeatSpec;
	characters: MayurixCharacterBible[];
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
	const referenceAssetIds = params.characters.flatMap((c) => c.visualReferenceAssets || []);
	const continuityReqs: string[] = [
		...params.characters.flatMap((c) => c.continuityConstraints || []),
		...(params.world?.continuityRules || []),
		...(params.previousShot ? [`Maintain visual continuity from ${params.previousShot.shotId}`] : []),
	];

	const worldClause = params.world
		? `${params.world.name}, ${params.world.architecture}, ${params.world.geography}, ${params.world.weather}, ${params.world.timeOfDay}, palette: ${params.world.visualPalette}`
		: `${params.storyBible.worldSetting}, ${params.storyBible.era}`;

	const objectsClause =
		params.beat.importantObjects && params.beat.importantObjects.length > 0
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
	worlds: MayurixWorldBible[];
}): MayurixStoryboard {
	const check = validateStoryBible(params.storyBible);
	if (!check.valid) {
		throw new Error(`INVALID_STORY_BIBLE: ${check.defects.join('; ')}`);
	}

	const charMap = new Map(params.characters.map((c) => [c.characterId, c]));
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
		overallScore: Math.round(avg * 10) / 10,
		dimensions,
		reasons,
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
	const worldRows = await db.prepare('SELECT world_json FROM mayurix_world_bibles WHERE story_id = ? OR story_id IS NULL').bind(storyId).all<{ world_json: string }>();
	const characters = (charRows.results || []).map((r) => JSON.parse(r.character_json) as MayurixCharacterBible);
	const worlds = (worldRows.results || []).map((r) => JSON.parse(r.world_json) as MayurixWorldBible);

	const storyboardId = `SB-MAYURIX-${Date.now()}`;
	const storyboard = directStoryboardFromBibles({ storyboardId, storyBible, characters, worlds });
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
