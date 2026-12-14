/**
 * Veloryn Group - MVP-2B R2 Media Generation Provider Abstraction & Budget Guard
 *
 * - Enforces RM0.00 spend & 8,000 neurons/day safety ceiling inside Cloudflare's 10,000/day free allocation
 * - Supports Workers AI binding (env.AI) and REST API (server-side only, never exposed to Portal)
 * - Records full prompt/seed/model/SHA-256 provenance without secrets
 * - Includes ImageToVideoProvider extension point (disabled in MVP-2B)
 */

export const MAX_WORKERS_AI_NEURONS_PER_DAY = 8000;
export const CLOUDFLARE_FREE_NEURONS_PER_DAY = 10000;
export const MAX_IMAGE_GENERATION_ATTEMPTS_PER_SCENE = 2;

export const CLOUDFLARE_IMAGE_MODELS = {
	FLUX_2_KLEIN_4B: '@cf/black-forest-labs/flux-2-klein-4b',
	FLUX_1_SCHNELL: '@cf/black-forest-labs/flux-1-schnell',
	FLUX_2_KLEIN_9B: '@cf/black-forest-labs/flux-2-klein-9b',
	FLUX_2_DEV: '@cf/black-forest-labs/flux-2-dev',
} as const;

export const DEFAULT_MAYURIX_IMAGE_MODEL = CLOUDFLARE_IMAGE_MODELS.FLUX_2_KLEIN_4B;

export type ImageGenerationState =
	| 'requested'
	| 'generated'
	| 'technically_valid'
	| 'rejected'
	| 'retryable'
	| 'accepted';

export interface ReferenceConditioningInput {
	referenceId: string;
	role: 'character' | 'object' | 'environment';
	mimeType: 'image/png' | 'image/jpeg';
	bytes: Uint8Array;
	sha256Digest: string;
	width?: number;
	height?: number;
}

export interface MediaImageGenerationRequest {
	businessUnitId: 'MAYURIX' | 'SKANDORA';
	contentId: string;
	sceneId: string;
	prompt: string;
	negativePrompt?: string;
	width: number;
	height: number;
	steps?: number;
	seed?: number;
	styleProfile: string;
	isProductRepresentation?: boolean;
	referenceAssets?: string[];
	referenceImages?: ReferenceConditioningInput[];
	provenanceContext?: Record<string, string>;
	isPaidProvider?: boolean;
	externalPaidApisEnabled?: boolean;
}

export interface ReferenceConditioningProvenance {
	referenceId: string;
	role: 'character' | 'object' | 'environment';
	sha256Digest: string;
	inputField: string;
}

export interface ImageGenerationProvenance {
	provider: string;
	model: string;
	prompt: string;
	negativePrompt?: string;
	parameters: Record<string, unknown>;
	seed?: number;
	generationTimestampUtc: string;
	sha256Digest: string;
	contentId: string;
	sceneId: string;
	businessUnitId: 'MAYURIX' | 'SKANDORA';
	licenseClassification: string;
	estimatedNeurons: number;
	observedNeurons?: number;
	attemptNumber: number;
	referenceConditioning?: ReferenceConditioningProvenance[];
}

export interface MediaImageGenerationResult {
	success: boolean;
	state: ImageGenerationState;
	provider: string;
	model: string;
	imageBytes?: Uint8Array;
	mimeType?: 'image/png' | 'image/jpeg';
	width: number;
	height: number;
	sha256Digest?: string;
	generationTimestampUtc: string;
	provenance?: ImageGenerationProvenance;
	errorCode?: string;
	errorMessage?: string;
}

export interface MediaGenerationProvider {
	readonly providerId: string;
	readonly isZeroCostFreeTier: boolean;
	generateImage(request: MediaImageGenerationRequest): Promise<MediaImageGenerationResult>;
}

/**
 * Future extension point for Image-to-Video (architecture only; disabled in MVP-2B).
 */
export interface ImageToVideoProvider {
	readonly providerId: string;
	generateVideoClip(request: {
		businessUnitId: 'MAYURIX' | 'SKANDORA';
		contentId: string;
		sceneId: string;
		sourceImageSha256: string;
		durationSec: number;
		motionPrompt: string;
	}): Promise<{ supported: false; reason: string }>;
}

export interface AiMediaBudgetSnapshot {
	provider: string;
	model: string;
	quotaDayUtc: string;
	safetyCeilingNeurons: number;
	usedNeurons: number;
	dailyRequests: number;
	failures: number;
	rejectedGenerations: number;
}

/**
 * Fail-closed daily neuron guard keeping image generation inside Cloudflare's free allocation.
 */
export class AiMediaBudgetGuard {
	private quotaDayUtc: string;
	private usedNeurons = 0;
	private dailyRequests = 0;
	private failures = 0;
	private rejectedGenerations = 0;
	readonly safetyCeilingNeurons: number;
	readonly provider: string;
	readonly model: string;

	constructor(options?: {
		provider?: string;
		model?: string;
		safetyCeilingNeurons?: number;
		initialUsedNeurons?: number;
	}) {
		this.provider = options?.provider || 'cloudflare_workers_ai';
		this.model = options?.model || DEFAULT_MAYURIX_IMAGE_MODEL;
		this.safetyCeilingNeurons = Math.min(
			options?.safetyCeilingNeurons ?? MAX_WORKERS_AI_NEURONS_PER_DAY,
			CLOUDFLARE_FREE_NEURONS_PER_DAY - 500
		);
		this.quotaDayUtc = new Date().toISOString().slice(0, 10);
		this.usedNeurons = options?.initialUsedNeurons ?? 0;
	}

	private rollDayIfNeeded(): void {
		const today = new Date().toISOString().slice(0, 10);
		if (today !== this.quotaDayUtc) {
			this.quotaDayUtc = today;
			this.usedNeurons = 0;
			this.dailyRequests = 0;
			this.failures = 0;
			this.rejectedGenerations = 0;
		}
	}

	estimateNeurons(model: string, width: number, height: number, steps = 4): number {
		const tiles = Math.max(1, Math.ceil((width * height) / (512 * 512)));
		if (model === CLOUDFLARE_IMAGE_MODELS.FLUX_2_KLEIN_4B) {
			return Math.ceil(tiles * 26.05);
		}
		if (model === CLOUDFLARE_IMAGE_MODELS.FLUX_1_SCHNELL) {
			return Math.ceil(tiles * (4.8 + steps * 9.6));
		}
		if (model === CLOUDFLARE_IMAGE_MODELS.FLUX_2_KLEIN_9B) {
			const mp = Math.max(1, (width * height) / (1024 * 1024));
			return Math.ceil(1363.64 + Math.max(0, mp - 1) * 181.82);
		}
		return Math.ceil(tiles * 250);
	}

	checkAndReserve(estimatedNeurons: number): { allowed: boolean; errorCode?: string; remainingNeurons: number } {
		this.rollDayIfNeeded();
		if (this.usedNeurons + estimatedNeurons > this.safetyCeilingNeurons) {
			this.rejectedGenerations++;
			return {
				allowed: false,
				errorCode: 'FREE_AI_MEDIA_QUOTA_EXHAUSTED',
				remainingNeurons: Math.max(0, this.safetyCeilingNeurons - this.usedNeurons),
			};
		}
		this.usedNeurons += estimatedNeurons;
		this.dailyRequests++;
		return {
			allowed: true,
			remainingNeurons: Math.max(0, this.safetyCeilingNeurons - this.usedNeurons),
		};
	}

	recordFailure(): void {
		this.failures++;
	}

	getSnapshot(): AiMediaBudgetSnapshot {
		this.rollDayIfNeeded();
		return {
			provider: this.provider,
			model: this.model,
			quotaDayUtc: this.quotaDayUtc,
			safetyCeilingNeurons: this.safetyCeilingNeurons,
			usedNeurons: this.usedNeurons,
			dailyRequests: this.dailyRequests,
			failures: this.failures,
			rejectedGenerations: this.rejectedGenerations,
		};
	}
}

async function sha256HexBytes(bytes: Uint8Array): Promise<string> {
	const copy = new Uint8Array(bytes.byteLength);
	copy.set(bytes);
	const hash = await crypto.subtle.digest('SHA-256', copy.buffer);
	return Array.from(new Uint8Array(hash))
		.map((b) => b.toString(16).padStart(2, '0'))
		.join('');
}

export function detectValidImageBytes(bytes: Uint8Array): 'image/png' | 'image/jpeg' | null {
	if (!bytes || bytes.byteLength < 64) return null;
	if (
		bytes[0] === 0x89 &&
		bytes[1] === 0x50 &&
		bytes[2] === 0x4e &&
		bytes[3] === 0x47 &&
		bytes[4] === 0x0d &&
		bytes[5] === 0x0a &&
		bytes[6] === 0x1a &&
		bytes[7] === 0x0a
	) {
		return 'image/png';
	}
	if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
		return 'image/jpeg';
	}
	return null;
}

export interface WorkersAiRunner {
	run(model: string, input: unknown): Promise<unknown>;
}

export class CloudflareWorkersAiImageProvider implements MediaGenerationProvider {
	readonly providerId = 'cloudflare_workers_ai';
	readonly isZeroCostFreeTier = true;
	private readonly model: string;
	private readonly budgetGuard: AiMediaBudgetGuard;
	private readonly aiRunner?: WorkersAiRunner;
	private readonly accountId?: string;
	private readonly apiToken?: string;
	private readonly fetchImpl: typeof fetch;

	constructor(options: {
		model?: string;
		budgetGuard: AiMediaBudgetGuard;
		aiRunner?: WorkersAiRunner;
		accountId?: string;
		apiToken?: string;
		fetchImpl?: typeof fetch;
	}) {
		this.model = options.model || DEFAULT_MAYURIX_IMAGE_MODEL;
		this.budgetGuard = options.budgetGuard;
		this.aiRunner = options.aiRunner;
		this.accountId = options.accountId;
		this.apiToken = options.apiToken;
		this.fetchImpl = options.fetchImpl || ((input, init) => globalThis.fetch(input, init));
	}

	private async invokeModelOnce(req: MediaImageGenerationRequest): Promise<Uint8Array> {
		const isMultipartModel =
			this.model === CLOUDFLARE_IMAGE_MODELS.FLUX_2_KLEIN_4B ||
			this.model === CLOUDFLARE_IMAGE_MODELS.FLUX_2_KLEIN_9B ||
			this.model === CLOUDFLARE_IMAGE_MODELS.FLUX_2_DEV;

		const promptWithGuidance = req.negativePrompt
			? `${req.prompt}. Avoid: ${req.negativePrompt}`
			: req.prompt;

		const appendReferenceImages = (form: FormData) => {
			if (!req.referenceImages?.length) return;
			const refs = req.referenceImages.slice(0, 4);
			for (let i = 0; i < refs.length; i++) {
				const ref = refs[i];
				if (!ref) continue;
				if ((ref.width && ref.width >= 512) || (ref.height && ref.height >= 512)) {
					throw new Error(`REFERENCE_IMAGE_EXCEEDS_512_LIMIT: ${ref.referenceId} (${ref.width}x${ref.height})`);
				}
				const ext = ref.mimeType === 'image/png' ? 'png' : 'jpg';
				const blob = new Blob([new Uint8Array(ref.bytes)], { type: ref.mimeType });
				form.append(`input_image_${i}`, blob, `${ref.referenceId}.${ext}`);
			}
		};

		if (this.aiRunner) {
			let raw: unknown;
			if (isMultipartModel) {
				const form = new FormData();
				form.append('prompt', promptWithGuidance);
				form.append('width', String(req.width));
				form.append('height', String(req.height));
				if (typeof req.seed === 'number') form.append('seed', String(req.seed));
				appendReferenceImages(form);
				const formRes = new Response(form);
				raw = await this.aiRunner.run(this.model, {
					multipart: {
						body: formRes.body,
						headers: { 'content-type': formRes.headers.get('content-type') || 'multipart/form-data' },
					},
				});
			} else {
				raw = await this.aiRunner.run(this.model, {
					prompt: promptWithGuidance,
					steps: req.steps ?? 4,
				});
			}

			if (raw instanceof Uint8Array) return raw;
			if (raw instanceof ArrayBuffer) return new Uint8Array(raw);
			if (raw && typeof raw === 'object' && 'image' in raw && typeof (raw as { image: unknown }).image === 'string') {
				const binStr = atob((raw as { image: string }).image);
				const out = new Uint8Array(binStr.length);
				for (let i = 0; i < binStr.length; i++) out[i] = binStr.charCodeAt(i);
				return out;
			}
			throw new Error('INVALID_WORKERS_AI_RESPONSE: Expected binary image or base64 image payload.');
		}

		if (!this.accountId || !this.apiToken) {
			throw new Error('CLOUDFLARE_CREDENTIALS_MISSING: Server-side accountId/apiToken or env.AI binding required.');
		}

		const endpoint = `https://api.cloudflare.com/client/v4/accounts/${encodeURIComponent(this.accountId)}/ai/run/${this.model}`;
		let response: Response;
		if (isMultipartModel) {
			const form = new FormData();
			form.append('prompt', promptWithGuidance);
			form.append('width', String(req.width));
			form.append('height', String(req.height));
			if (typeof req.seed === 'number') form.append('seed', String(req.seed));
			appendReferenceImages(form);
			response = await this.fetchImpl(endpoint, {
				method: 'POST',
				headers: { Authorization: `Bearer ${this.apiToken}` },
				body: form,
			});
		} else {
			response = await this.fetchImpl(endpoint, {
				method: 'POST',
				headers: {
					Authorization: `Bearer ${this.apiToken}`,
					'Content-Type': 'application/json',
				},
				body: JSON.stringify({
					prompt: promptWithGuidance,
					steps: req.steps ?? 4,
				}),
			});
		}

		if (!response.ok) {
			throw new Error(`CLOUDFLARE_AI_HTTP_${response.status}`);
		}

		const ctype = (response.headers.get('content-type') || '').toLowerCase();
		if (ctype.includes('application/json')) {
			const json = (await response.json()) as { success?: boolean; result?: { image?: string } };
			if (!json?.success || !json.result?.image) {
				throw new Error('CLOUDFLARE_AI_JSON_ERROR');
			}
			const binStr = atob(json.result.image);
			const out = new Uint8Array(binStr.length);
			for (let i = 0; i < binStr.length; i++) out[i] = binStr.charCodeAt(i);
			return out;
		}
		return new Uint8Array(await response.arrayBuffer());
	}

	async generateImage(request: MediaImageGenerationRequest): Promise<MediaImageGenerationResult> {
		const now = new Date().toISOString();
		if (request.isPaidProvider || request.externalPaidApisEnabled) {
			return {
				success: false,
				state: 'rejected',
				provider: this.providerId,
				model: this.model,
				width: request.width,
				height: request.height,
				generationTimestampUtc: now,
				errorCode: 'PAID_MEDIA_PROVIDER_DISABLED',
				errorMessage: 'Paid image providers are strictly disabled (RM0.00 MVP-2B invariant).',
			};
		}

		if (request.businessUnitId === 'SKANDORA' && request.isProductRepresentation) {
			return {
				success: false,
				state: 'rejected',
				provider: this.providerId,
				model: this.model,
				width: request.width,
				height: request.height,
				generationTimestampUtc: now,
				errorCode: 'SKANDORA_PRODUCT_IMAGE_FABRICATION_BLOCKED',
				errorMessage: 'Skandora affiliate products must use real/Founder-verified product imagery, never AI-fabricated products.',
			};
		}

		const estNeurons = this.budgetGuard.estimateNeurons(this.model, request.width, request.height, request.steps ?? 4);
		let lastError = 'IMAGE_GENERATION_FAILED';

		for (let attempt = 1; attempt <= MAX_IMAGE_GENERATION_ATTEMPTS_PER_SCENE; attempt++) {
			const quota = this.budgetGuard.checkAndReserve(estNeurons);
			if (!quota.allowed) {
				return {
					success: false,
					state: 'rejected',
					provider: this.providerId,
					model: this.model,
					width: request.width,
					height: request.height,
					generationTimestampUtc: now,
					errorCode: quota.errorCode || 'FREE_AI_MEDIA_QUOTA_EXHAUSTED',
					errorMessage: 'Free daily AI media neuron ceiling reached; failing closed.',
				};
			}

			try {
				const bytes = await this.invokeModelOnce(request);
				const mime = detectValidImageBytes(bytes);
				if (!mime) {
					this.budgetGuard.recordFailure();
					lastError = 'INVALID_OR_CORRUPT_IMAGE_BYTES';
					continue;
				}
				const sha256Digest = await sha256HexBytes(bytes);
				return {
					success: true,
					state: 'accepted',
					provider: this.providerId,
					model: this.model,
					imageBytes: bytes,
					mimeType: mime,
					width: request.width,
					height: request.height,
					sha256Digest,
					generationTimestampUtc: now,
					provenance: {
						provider: this.providerId,
						model: this.model,
						prompt: request.prompt,
						negativePrompt: request.negativePrompt,
						parameters: {
							width: request.width,
							height: request.height,
							steps: request.steps ?? 4,
							styleProfile: request.styleProfile,
						},
						seed: request.seed,
						generationTimestampUtc: now,
						sha256Digest,
						contentId: request.contentId,
						sceneId: request.sceneId,
						businessUnitId: request.businessUnitId,
						licenseClassification:
							this.model === CLOUDFLARE_IMAGE_MODELS.FLUX_2_KLEIN_4B
								? 'Apache-2.0-WorkersAI-ZeroDataRetention'
								: 'WorkersAI-ZeroDataRetention-VerifyModelTerms',
						estimatedNeurons: estNeurons,
						attemptNumber: attempt,
						referenceConditioning: request.referenceImages?.slice(0, 4).map((ref, idx) => ({
							referenceId: ref.referenceId,
							role: ref.role,
							sha256Digest: ref.sha256Digest,
							inputField: `input_image_${idx}`,
						})),
					},
				};
			} catch (err) {
				this.budgetGuard.recordFailure();
				lastError = err instanceof Error ? err.message : 'PROVIDER_INVOCATION_FAILED';
				if (lastError.startsWith('REFERENCE_IMAGE_EXCEEDS_512_LIMIT')) {
					return {
						success: false,
						state: 'rejected',
						provider: this.providerId,
						model: this.model,
						width: request.width,
						height: request.height,
						generationTimestampUtc: now,
						errorCode: 'REFERENCE_IMAGE_EXCEEDS_512_LIMIT',
						errorMessage: lastError,
					};
				}
			}
		}

		return {
			success: false,
			state: 'rejected',
			provider: this.providerId,
			model: this.model,
			width: request.width,
			height: request.height,
			generationTimestampUtc: now,
			errorCode: 'MAX_GENERATION_RETRIES_EXCEEDED',
			errorMessage: lastError,
		};
	}
}
