/**
 * Veloryn Group - MVP-2B R2 Mayurix Cinematic Shot Planner & Visual Prompt Builder
 *
 * - Converts stories into structured 5-7 scene sequences (Hook -> Establishing -> Development -> Escalation -> Climax -> Resolution -> CTA)
 * - Builds coherent cinematic vertical 9:16 prompts with explicit anti-text and anti-artifact controls
 * - Enforces >= 70% visual-first story imagery (<= 30% procedural cards)
 */

export type NarrativePurpose =
	| 'hook'
	| 'establishing'
	| 'development'
	| 'escalation'
	| 'climax'
	| 'resolution'
	| 'cta';

export type SceneAssetType = 'ai_generated' | 'public_domain_cc0' | 'founder_supplied' | 'procedural_card';

export interface CinematicScenePlan {
	sceneId: string;
	narrativePurpose: NarrativePurpose;
	narration: string;
	visualSubject: string;
	environment: string;
	timePeriod: string;
	cameraFraming: string;
	cameraAngle: string;
	lighting: string;
	mood: string;
	action: string;
	continuityReferences: string[];
	motionIntent: 'zoom-in' | 'zoom-out' | 'pan-left' | 'pan-right';
	durationTarget: number;
	captionStrategy: 'phrase_highlight' | 'story_subtitle' | 'cta_overlay';
	assetType: SceneAssetType;
	generationPrompt: string;
	negativePrompt: string;
	rightsRequirements: string;
}

export const MAYURIX_NEGATIVE_PROMPT =
	'text, subtitles, captions, typography, letters, watermark, logo, signature, frame borders, collage layout, split screen, malformed anatomy, distorted faces, extra limbs, duplicated people, duplicated objects, floating objects, impossible ship geometry, modern objects in historical scenes, plastic texture, lowres, blurry';

const TEXT_REQUEST_GUARD = /\b(render text|add text|write caption|include title|burn subtitle|put logo|with text)\b/gi;

export function buildMayurixVisualPrompt(input: {
	visualSubject: string;
	environment: string;
	timePeriod: string;
	cameraFraming: string;
	cameraAngle: string;
	lighting: string;
	mood: string;
	action: string;
	continuityDescriptor?: string;
	colorLanguage?: string;
}): { prompt: string; negativePrompt: string } {
	const stripTextRequests = (s: string) => s.replace(TEXT_REQUEST_GUARD, '').replace(/\s+/g, ' ').trim();
	const parts = [
		stripTextRequests(`${input.visualSubject} ${input.action}`),
		stripTextRequests(`${input.environment}, ${input.timePeriod}`),
		`${input.cameraFraming}, ${input.cameraAngle}`,
		`${input.lighting}, ${input.mood} atmosphere`,
		input.continuityDescriptor ? `visual continuity: ${stripTextRequests(input.continuityDescriptor)}` : '',
		input.colorLanguage || 'rich cinematic color grading, deep shadows and warm amber highlights',
		'film grain texture, strong foreground and background depth separation, vertical 9:16 composition, no text, no watermark, no logo',
	].filter(Boolean);

	return {
		prompt: parts.join(', '),
		negativePrompt: MAYURIX_NEGATIVE_PROMPT,
	};
}

export function buildMayurixCinematicShotPlan(input: {
	contentId: string;
	title: string;
	continuityBible: string;
	scenes: Array<{
		narrativePurpose: NarrativePurpose;
		narration: string;
		visualSubject: string;
		environment: string;
		timePeriod: string;
		cameraFraming?: string;
		cameraAngle?: string;
		lighting?: string;
		mood?: string;
		action: string;
		motionIntent?: 'zoom-in' | 'zoom-out' | 'pan-left' | 'pan-right';
		durationTarget?: number;
		assetType?: SceneAssetType;
	}>;
}): {
	contentId: string;
	businessUnitId: 'MAYURIX';
	visualFirstRatio: number;
	passesAntiSlideshowRule: boolean;
	scenes: CinematicScenePlan[];
} {
	const motions: Array<'zoom-in' | 'zoom-out' | 'pan-left' | 'pan-right'> = [
		'zoom-in',
		'pan-right',
		'zoom-out',
		'pan-left',
	];

	const built: CinematicScenePlan[] = input.scenes.map((sc, idx) => {
		const isCta = sc.narrativePurpose === 'cta';
		const assetType: SceneAssetType = sc.assetType || (isCta ? 'procedural_card' : 'ai_generated');
		const cameraFraming = sc.cameraFraming || (idx === 0 ? 'dramatic medium-wide shot' : 'cinematic wide shot');
		const cameraAngle = sc.cameraAngle || 'eye-level cinematic lens 35mm';
		const lighting = sc.lighting || 'moody golden-hour rim lighting';
		const mood = sc.mood || 'mysterious and epic';
		const { prompt, negativePrompt } = buildMayurixVisualPrompt({
			visualSubject: sc.visualSubject,
			environment: sc.environment,
			timePeriod: sc.timePeriod,
			cameraFraming,
			cameraAngle,
			lighting,
			mood,
			action: sc.action,
			continuityDescriptor: input.continuityBible,
		});

		return {
			sceneId: `${input.contentId}_SC_${String(idx + 1).padStart(2, '0')}`,
			narrativePurpose: sc.narrativePurpose,
			narration: sc.narration,
			visualSubject: sc.visualSubject,
			environment: sc.environment,
			timePeriod: sc.timePeriod,
			cameraFraming,
			cameraAngle,
			lighting,
			mood,
			action: sc.action,
			continuityReferences: [input.continuityBible],
			motionIntent: sc.motionIntent || motions[idx % motions.length] || 'zoom-in',
			durationTarget: sc.durationTarget ?? 4.0,
			captionStrategy: isCta ? 'cta_overlay' : idx === 0 ? 'phrase_highlight' : 'story_subtitle',
			assetType,
			generationPrompt: assetType === 'procedural_card' ? '' : prompt,
			negativePrompt,
			rightsRequirements:
				assetType === 'ai_generated'
					? 'WorkersAI-ZeroDataRetention + SHA256 provenance'
					: assetType === 'procedural_card'
					? 'Proprietary-Internal'
					: 'Verified CC0/Public-Domain or Founder-supplied rights_manifest',
		};
	});

	const totalDur = built.reduce((acc, s) => acc + s.durationTarget, 0) || 1;
	const visualFirstDur = built
		.filter((s) => s.assetType !== 'procedural_card')
		.reduce((acc, s) => acc + s.durationTarget, 0);
	const visualFirstRatio = Math.round((visualFirstDur / totalDur) * 1000) / 1000;

	return {
		contentId: input.contentId,
		businessUnitId: 'MAYURIX',
		visualFirstRatio,
		passesAntiSlideshowRule: visualFirstRatio >= 0.7,
		scenes: built,
	};
}
