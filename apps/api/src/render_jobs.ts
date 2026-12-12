/**
 * Veloryn Group - MVP-2A: Secure Media Foundation
 *
 * Implements:
 * - Persistent Render Job state machine with fail-closed transition validation
 * - Deterministic render-job idempotency (D1 UNIQUE idempotency_key)
 * - Canonical Render Job Manifest schema + server-side secret-exclusion check
 * - HMAC-SHA256 render worker authentication, clock-skew check & single-use D1 nonce replay guard
 * - Business-unit isolation (MAYURIX / SKANDORA)
 * - Extended Rights & Provenance validation
 * - External input security contracts (HTTPS, domain allowlist, anti-SSRF, MIME, size, filename)
 * - Stalled render job recovery (timeout + max_attempts + idempotency)
 */

import { type D1Database, prepareAuditEventStatement } from './db.js';
import { sanitizeExternalMetadata } from './external_sanitization.js';
import {
	registerRenderedMasterInD1,
	sanitizeRenderCaptionText,
	validateBeforeRender,
} from './media_engine.js';
import {
	getContentItemsFromD1,
	getRightsManifestsFromD1,
	type RightsManifestRecord,
	validateRightsAndProvenance,
} from './media_pipelines.js';
import type { MediaRenderResult, StorageBackend } from './prompts.js';

export type RenderJobStatus =
	| 'render_queued'
	| 'render_running'
	| 'render_retryable'
	| 'render_failed'
	| 'render_complete'
	| 'technical_qa_failed'
	| 'awaiting_visual_qa'
	| 'awaiting_founder_approval';

export type RenderBrandTemplate = 'mayurix_vertical_v1' | 'skandora_vertical_v1';

export const RENDER_JOB_TRANSITIONS: Record<RenderJobStatus, readonly RenderJobStatus[]> = {
	render_queued: ['render_running', 'render_failed'],
	render_running: ['render_complete', 'render_retryable', 'render_failed'],
	render_retryable: ['render_running', 'render_failed'],
	render_complete: ['technical_qa_failed', 'awaiting_visual_qa'],
	technical_qa_failed: ['render_retryable', 'render_failed'],
	awaiting_visual_qa: ['awaiting_founder_approval', 'render_retryable', 'render_failed'],
	awaiting_founder_approval: [],
	render_failed: [],
};

export const RENDER_MAX_CLOCK_SKEW_SEC = 300;
export const RENDER_STALL_TIMEOUT_MINUTES = 20;
export const MAX_EXTERNAL_ASSET_BYTES = 25 * 1024 * 1024;

export const APPROVED_EXTERNAL_MEDIA_DOMAINS = [
	'images.pexels.com',
	'cdn.pixabay.com',
	'upload.wikimedia.org',
	'dl.polyhaven.org',
	'cdn.veloryn.internal',
] as const;

export const ALLOWED_EXTERNAL_MIME_TYPES = [
	'image/png',
	'image/jpeg',
	'image/webp',
	'audio/mpeg',
	'audio/wav',
	'audio/aac',
	'video/mp4',
] as const;

export interface ExternalAssetInput {
	sourceUrl: string;
	provider: string;
	licenseType: string;
	retrievalTimestampUtc: string;
	originalFilename: string;
	sha256Digest: string;
	mimeType: string;
	byteSize: number;
	attributionRequired: boolean;
	attributionText?: string;
	commercialUseAllowed: boolean;
	transformationsApplied?: string;
}

export interface RenderSceneSpec {
	sceneIndex: number;
	durationSec: number;
	visualType: 'external_asset' | 'internal_procedural' | 'founder_supplied';
	assetRef?: string;
	narrationText: string;
	captionText: string;
	transition?: 'fade' | 'slideleft' | 'cut';
}

export interface RenderJobManifest {
	manifestVersion: '1.0';
	jobId: string;
	contentId: string;
	businessUnitId: 'MAYURIX' | 'SKANDORA';
	scriptSha256: string;
	shotPlanSha256: string;
	brandTemplate: RenderBrandTemplate;
	scenes: RenderSceneSpec[];
	assetRequirements: ExternalAssetInput[];
	narration: {
		voiceProfile: string;
		language: string;
	};
	captions: {
		safeAreaOnly: true;
		segments: Array<{ startSec: number; endSec: number; text: string }>;
	};
	disclosureText: string;
	expectedOutputSpec: {
		widthPx: 1080;
		heightPx: 1920;
		codecVideo: 'h264';
		codecAudio: 'aac';
		fps: 24;
	};
}

export interface RenderJobRecord {
	id: string;
	businessUnitId: 'MAYURIX' | 'SKANDORA';
	contentId: string;
	idempotencyKey: string;
	scriptSha256: string;
	shotPlanSha256: string;
	brandTemplate: RenderBrandTemplate;
	status: RenderJobStatus;
	manifestSha256: string;
	attemptCount: number;
	maxAttempts: number;
	lastError: string | null;
	outputAssetId: string | null;
	createdByActorId: string;
	createdAtUtc: string;
	startedAtUtc: string | null;
	completedAtUtc: string | null;
	updatedAtUtc: string;
}

export async function sha256Hex(input: string): Promise<string> {
	const data = new TextEncoder().encode(input);
	const hash = await crypto.subtle.digest('SHA-256', data);
	return Array.from(new Uint8Array(hash))
		.map((b) => b.toString(16).padStart(2, '0'))
		.join('');
}

export function generateSecureNonce(byteLength = 16): string {
	const bytes = new Uint8Array(byteLength);
	crypto.getRandomValues(bytes);
	return Array.from(bytes)
		.map((b) => b.toString(16).padStart(2, '0'))
		.join('');
}

function constantTimeEqual(a: string, b: string): boolean {
	if (a.length !== b.length || a.length === 0) return false;
	let diff = 0;
	for (let i = 0; i < a.length; i++) {
		diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
	}
	return diff === 0;
}

export function isValidRenderTransition(from: RenderJobStatus, to: RenderJobStatus): boolean {
	return RENDER_JOB_TRANSITIONS[from]?.includes(to) ?? false;
}

export function assertValidRenderTransition(from: RenderJobStatus, to: RenderJobStatus): void {
	if (!isValidRenderTransition(from, to)) {
		throw new Error(`INVALID_RENDER_STATE_TRANSITION: Cannot transition from "${from}" to "${to}".`);
	}
}

function isPrivateOrLocalHostname(hostname: string): boolean {
	const h = hostname.toLowerCase().replace(/^\[|\]$/g, '');
	if (
		h === 'localhost' ||
		h.endsWith('.localhost') ||
		h.endsWith('.local') ||
		h === '0.0.0.0' ||
		h === '::1' ||
		h.startsWith('fc') ||
		h.startsWith('fd') ||
		h.startsWith('fe80:')
	) {
		return true;
	}
	const ipv4Match = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(h);
	if (ipv4Match) {
		const [a, b] = [Number(ipv4Match[1]), Number(ipv4Match[2])];
		if (
			a === 10 ||
			a === 127 ||
			a === 0 ||
			(a === 169 && b === 254) ||
			(a === 172 && b >= 16 && b <= 31) ||
			(a === 192 && b === 168)
		) {
			return true;
		}
	}
	return false;
}

/**
 * External Input Security Contract (used by MVP-2A validation and MVP-2B asset fetcher).
 */
export function validateExternalAssetInput(input: ExternalAssetInput): { valid: boolean; defects: string[] } {
	const defects: string[] = [];

	let parsedUrl: URL | null = null;
	try {
		parsedUrl = new URL((input.sourceUrl || '').trim());
	} catch {
		defects.push('INVALID_EXTERNAL_URL: sourceUrl must be a valid HTTPS URL.');
	}

	if (parsedUrl) {
		if (parsedUrl.protocol !== 'https:') {
			defects.push('INSECURE_PROTOCOL: External media sourceUrl must use https://.');
		}
		if (isPrivateOrLocalHostname(parsedUrl.hostname)) {
			defects.push(`SSRF_BLOCKED_HOST: Host "${parsedUrl.hostname}" is private, loopback, or link-local.`);
		}
		if (!(APPROVED_EXTERNAL_MEDIA_DOMAINS as readonly string[]).includes(parsedUrl.hostname.toLowerCase())) {
			defects.push(`UNAPPROVED_PROVIDER_DOMAIN: Domain "${parsedUrl.hostname}" is not on the approved allowlist.`);
		}
	}

	if (!(ALLOWED_EXTERNAL_MIME_TYPES as readonly string[]).includes((input.mimeType || '').toLowerCase())) {
		defects.push(`DISALLOWED_MIME_TYPE: "${input.mimeType}" is not in the allowed media MIME list.`);
	}

	if (typeof input.byteSize !== 'number' || input.byteSize <= 0 || input.byteSize > MAX_EXTERNAL_ASSET_BYTES) {
		defects.push(`INVALID_ASSET_SIZE: byteSize must be between 1 and ${MAX_EXTERNAL_ASSET_BYTES} bytes.`);
	}

	const fname = (input.originalFilename || '').trim();
	if (!fname || fname.length > 128 || fname.includes('..') || !/^[a-zA-Z0-9._-]+$/.test(fname)) {
		defects.push('UNSAFE_FILENAME: originalFilename must match ^[a-zA-Z0-9._-]+$ without path traversal.');
	}

	if (!/^[a-f0-9]{64}$/i.test((input.sha256Digest || '').trim())) {
		defects.push('INVALID_ASSET_SHA256: sha256Digest must be a 64-character hex digest.');
	}

	if (!input.commercialUseAllowed) {
		defects.push('COMMERCIAL_USE_REQUIRED: commercialUseAllowed must be true.');
	}
	if (!(input.licenseType || '').trim() || !(input.provider || '').trim()) {
		defects.push('PROVENANCE_INCOMPLETE: provider and licenseType are required.');
	}
	if (!input.retrievalTimestampUtc || Number.isNaN(Date.parse(input.retrievalTimestampUtc))) {
		defects.push('INVALID_RETRIEVAL_TIMESTAMP: retrievalTimestampUtc must be a valid ISO-8601 timestamp.');
	}
	if (input.attributionRequired && !(input.attributionText || '').trim()) {
		defects.push('ATTRIBUTION_TEXT_REQUIRED: attributionText is required when attributionRequired is true.');
	}

	if (input.attributionText) {
		const sanitized = sanitizeExternalMetadata({ description: input.attributionText });
		if (!sanitized.safe) {
			defects.push('UNSAFE_ATTRIBUTION_METADATA: Prompt/control injection detected in attributionText.');
		}
	}

	return { valid: defects.length === 0, defects };
}

export interface ExtendedRightsProvenance extends RightsManifestRecord {
	providerName?: string | null;
	retrievalTimestampUtc?: string | null;
	originalFilename?: string | null;
	attributionRequired?: boolean;
	transformationsApplied?: string | null;
}

/**
 * Validates G4 rights manifest plus MVP-2A external provenance requirements when external inputs exist.
 */
export function validateExtendedRightsManifest(
	manifest: ExtendedRightsProvenance | null | undefined,
	expectedBusinessUnit: 'MAYURIX' | 'SKANDORA',
	requireExternalProvenance = false
): { passed: boolean; defects: string[] } {
	const base = validateRightsAndProvenance(manifest, expectedBusinessUnit);
	const defects = [...base.defects];
	if (!manifest) return { passed: false, defects };

	if (requireExternalProvenance) {
		if (!manifest.providerName?.trim()) {
			defects.push('MISSING_PROVIDER_NAME: providerName is required for external media provenance.');
		}
		if (!manifest.retrievalTimestampUtc || Number.isNaN(Date.parse(manifest.retrievalTimestampUtc))) {
			defects.push('MISSING_RETRIEVAL_TIMESTAMP: retrievalTimestampUtc must be a valid ISO-8601 timestamp.');
		}
		if (!manifest.originalFilename?.trim() || !/^[a-zA-Z0-9._-]+$/.test(manifest.originalFilename)) {
			defects.push('INVALID_ORIGINAL_FILENAME: originalFilename is required and must be safe.');
		}
		if (manifest.attributionRequired && !manifest.attributionText?.trim()) {
			defects.push('MISSING_ATTRIBUTION_TEXT: attributionText required when attributionRequired is true.');
		}
	}

	return { passed: defects.length === 0, defects };
}

const FORBIDDEN_MANIFEST_KEY_PATTERN =
	/"(token|access_token|refresh_token|secret|password|otp|mykad|tin|bank_account|cookie|authorization|oauth_token)"\s*:/i;

export function validateRenderManifestServerSide(manifest: RenderJobManifest): {
	valid: boolean;
	defects: string[];
} {
	const defects: string[] = [];

	if (manifest.manifestVersion !== '1.0') {
		defects.push('INVALID_MANIFEST_VERSION: Expected "1.0".');
	}
	if (!manifest.jobId?.trim() || !manifest.contentId?.trim()) {
		defects.push('MISSING_JOB_OR_CONTENT_ID: jobId and contentId are required.');
	}
	if (manifest.businessUnitId !== 'MAYURIX' && manifest.businessUnitId !== 'SKANDORA') {
		defects.push('INVALID_BUSINESS_UNIT: Must be MAYURIX or SKANDORA.');
	}
	if (!/^[a-f0-9]{64}$/i.test(manifest.scriptSha256) || !/^[a-f0-9]{64}$/i.test(manifest.shotPlanSha256)) {
		defects.push('INVALID_CONTENT_HASHES: scriptSha256 and shotPlanSha256 must be 64-char hex SHA-256 digests.');
	}
	const expectedTemplate: RenderBrandTemplate =
		manifest.businessUnitId === 'MAYURIX' ? 'mayurix_vertical_v1' : 'skandora_vertical_v1';
	if (manifest.brandTemplate !== expectedTemplate) {
		defects.push(`TEMPLATE_BU_MISMATCH: ${manifest.businessUnitId} requires ${expectedTemplate}.`);
	}

	if (!Array.isArray(manifest.scenes) || manifest.scenes.length === 0) {
		defects.push('MISSING_SCENES: Render manifest requires at least 1 scene.');
	} else {
		for (const sc of manifest.scenes) {
			if (typeof sc.durationSec !== 'number' || sc.durationSec <= 0 || sc.durationSec > 60) {
				defects.push(`INVALID_SCENE_DURATION: Scene ${sc.sceneIndex} durationSec must be 1..60.`);
			}
			const capCheck = sanitizeRenderCaptionText(sc.captionText || '');
			if (!capCheck.safe) {
				defects.push(`UNSAFE_SCENE_CAPTION_${sc.sceneIndex}: ${capCheck.reason || 'Unsafe caption'}`);
			}
		}
	}

	for (const asset of manifest.assetRequirements || []) {
		const assetCheck = validateExternalAssetInput(asset);
		defects.push(...assetCheck.defects);
	}

	if (manifest.businessUnitId === 'SKANDORA' && !manifest.disclosureText?.trim()) {
		defects.push('MISSING_AFFILIATE_DISCLOSURE: SKANDORA render manifest requires non-empty disclosureText.');
	}

	if (
		manifest.expectedOutputSpec?.widthPx !== 1080 ||
		manifest.expectedOutputSpec?.heightPx !== 1920 ||
		manifest.expectedOutputSpec?.codecVideo !== 'h264' ||
		manifest.expectedOutputSpec?.codecAudio !== 'aac'
	) {
		defects.push('INVALID_OUTPUT_SPEC: Expected 1080x1920 H.264/AAC vertical master spec.');
	}

	const serialized = JSON.stringify(manifest);
	if (FORBIDDEN_MANIFEST_KEY_PATTERN.test(serialized)) {
		defects.push('SECRET_CONTAMINATION_BLOCKED: Manifest contains forbidden credential/PII field.');
	}

	return { valid: defects.length === 0, defects };
}

export async function signRenderHmacRequest(params: {
	secret: string;
	method: string;
	path: string;
	jobId: string;
	timestampSec: number;
	nonce: string;
	bodyText: string;
}): Promise<string> {
	if (!params.secret?.trim()) {
		throw new Error('RENDER_CALLBACK_SECRET_MISSING');
	}
	const bodySha256 = await sha256Hex(params.bodyText || '');
	const canonical = `${params.method.toUpperCase()}|${params.path}|${params.jobId}|${params.timestampSec}|${params.nonce}|${bodySha256}`;
	const key = await crypto.subtle.importKey(
		'raw',
		new TextEncoder().encode(params.secret),
		{ name: 'HMAC', hash: 'SHA-256' },
		false,
		['sign']
	);
	const sig = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(canonical));
	return Array.from(new Uint8Array(sig))
		.map((b) => b.toString(16).padStart(2, '0'))
		.join('');
}

export async function verifyRenderHmacRequest(
	db: D1Database,
	params: {
		secret?: string;
		method: string;
		path: string;
		jobId: string;
		timestampHeader: string | null;
		nonceHeader: string | null;
		signatureHeader: string | null;
		bodyText: string;
	}
): Promise<{ valid: boolean; httpStatus: number; errorCode?: string }> {
	if (!params.secret?.trim()) {
		return { valid: false, httpStatus: 500, errorCode: 'RENDER_CALLBACK_SECRET_MISSING' };
	}
	if (!params.timestampHeader || !params.nonceHeader || !params.signatureHeader) {
		return { valid: false, httpStatus: 401, errorCode: 'MISSING_RENDER_HMAC_HEADERS' };
	}

	const ts = Number(params.timestampHeader);
	const nowSec = Math.floor(Date.now() / 1000);
	if (!Number.isFinite(ts) || Math.abs(nowSec - ts) > RENDER_MAX_CLOCK_SKEW_SEC) {
		return { valid: false, httpStatus: 401, errorCode: 'RENDER_HMAC_TIMESTAMP_EXPIRED' };
	}

	const nonce = params.nonceHeader.trim();
	if (!/^[a-f0-9]{16,64}$/i.test(nonce)) {
		return { valid: false, httpStatus: 401, errorCode: 'INVALID_RENDER_NONCE_FORMAT' };
	}

	const expectedSig = await signRenderHmacRequest({
		secret: params.secret,
		method: params.method,
		path: params.path,
		jobId: params.jobId,
		timestampSec: ts,
		nonce,
		bodyText: params.bodyText,
	});

	if (!constantTimeEqual(expectedSig, params.signatureHeader.trim().toLowerCase())) {
		return { valid: false, httpStatus: 401, errorCode: 'INVALID_RENDER_HMAC_SIGNATURE' };
	}

	// Single-use nonce enforcement in D1 (PRIMARY KEY fails closed on replay)
	const nowIso = new Date().toISOString();
	const expiresIso = new Date((ts + RENDER_MAX_CLOCK_SKEW_SEC) * 1000).toISOString();
	try {
		await db
			.prepare('INSERT INTO render_nonces (nonce, job_id, used_at_utc, expires_at_utc) VALUES (?, ?, ?, ?)')
			.bind(nonce, params.jobId, nowIso, expiresIso)
			.run();
	} catch {
		return { valid: false, httpStatus: 401, errorCode: 'RENDER_NONCE_REPLAY_REJECTED' };
	}

	return { valid: true, httpStatus: 200 };
}

async function buildRenderAuditStmt(
	db: D1Database,
	eventType: string,
	businessUnitId: 'MAYURIX' | 'SKANDORA',
	actorId: string,
	jobId: string,
	payload: Record<string, unknown>,
	outcome = 'success'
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
			businessUnitId,
			jobId,
			correlationId: jobId,
			payload,
			outcome,
		},
		prev?.event_digest || '0'.repeat(64)
	);
	return res.statement;
}

function mapRenderJobRow(row: Record<string, unknown>): RenderJobRecord {
	return {
		id: String(row.id),
		businessUnitId: row.business_unit_id as 'MAYURIX' | 'SKANDORA',
		contentId: String(row.content_id),
		idempotencyKey: String(row.idempotency_key),
		scriptSha256: String(row.script_sha256),
		shotPlanSha256: String(row.shot_plan_sha256),
		brandTemplate: row.brand_template as RenderBrandTemplate,
		status: row.status as RenderJobStatus,
		manifestSha256: String(row.manifest_sha256),
		attemptCount: Number(row.attempt_count || 0),
		maxAttempts: Number(row.max_attempts || 3),
		lastError: row.last_error ? String(row.last_error) : null,
		outputAssetId: row.output_asset_id ? String(row.output_asset_id) : null,
		createdByActorId: String(row.created_by_actor_id),
		createdAtUtc: String(row.created_at_utc),
		startedAtUtc: row.started_at_utc ? String(row.started_at_utc) : null,
		completedAtUtc: row.completed_at_utc ? String(row.completed_at_utc) : null,
		updatedAtUtc: String(row.updated_at_utc),
	};
}

export async function createOrGetRenderJobInD1(
	db: D1Database,
	params: {
		contentId: string;
		businessUnitId: 'MAYURIX' | 'SKANDORA';
		scriptSha256: string;
		shotPlanSha256: string;
		scenes: RenderSceneSpec[];
		assetRequirements?: ExternalAssetInput[];
		voiceProfile?: string;
		language?: string;
		disclosureText?: string;
		requireExternalProvenance?: boolean;
		actorId: string;
	}
): Promise<{
	success: boolean;
	httpStatus: number;
	idempotentReplay?: boolean;
	job?: RenderJobRecord;
	manifest?: RenderJobManifest;
	defects?: string[];
	error?: string;
}> {
	const precheck = await validateBeforeRender(db, {
		contentId: params.contentId,
		businessUnitId: params.businessUnitId,
	});
	if (!precheck.allowed) {
		const isBu = precheck.defects.some((d) => d.includes('BUSINESS_UNIT_ISOLATION_VIOLATION'));
		return {
			success: false,
			httpStatus: isBu ? 403 : 422,
			error: precheck.defects[0],
			defects: precheck.defects,
		};
	}

	const manifests = await getRightsManifestsFromD1(db);
	const items = await getContentItemsFromD1(db);
	const item = items.find((c) => c.id === params.contentId);
	const rmRow = await db
		.prepare(
			'SELECT provider_name, retrieval_timestamp_utc, original_filename, attribution_required, transformations_applied FROM rights_manifests WHERE id = ?'
		)
		.bind(item?.rightsManifestRef || '')
		.first<Record<string, unknown>>();
	const baseRm = manifests.find((m) => m.id === item?.rightsManifestRef);
	const extendedRm: ExtendedRightsProvenance | undefined = baseRm
		? {
				...baseRm,
				providerName: rmRow?.provider_name ? String(rmRow.provider_name) : null,
				retrievalTimestampUtc: rmRow?.retrieval_timestamp_utc ? String(rmRow.retrieval_timestamp_utc) : null,
				originalFilename: rmRow?.original_filename ? String(rmRow.original_filename) : null,
				attributionRequired: Number(rmRow?.attribution_required || 0) === 1,
				transformationsApplied: rmRow?.transformations_applied ? String(rmRow.transformations_applied) : null,
			}
		: undefined;

	const provCheck = validateExtendedRightsManifest(
		extendedRm,
		params.businessUnitId,
		Boolean(params.requireExternalProvenance) || (params.assetRequirements?.length || 0) > 0
	);
	if (!provCheck.passed) {
		return {
			success: false,
			httpStatus: 422,
			error: provCheck.defects[0],
			defects: provCheck.defects,
		};
	}

	const idempotencyKey = await sha256Hex(
		`RND|${params.contentId}|${params.scriptSha256}|${params.shotPlanSha256}`
	);

	const existing = await db
		.prepare('SELECT * FROM render_jobs WHERE idempotency_key = ?')
		.bind(idempotencyKey)
		.first<Record<string, unknown>>();
	if (existing) {
		if (String(existing.business_unit_id) !== params.businessUnitId) {
			return {
				success: false,
				httpStatus: 403,
				error: 'BUSINESS_UNIT_ISOLATION_VIOLATION: Existing render job belongs to another unit.',
			};
		}
		return {
			success: true,
			httpStatus: 200,
			idempotentReplay: true,
			job: mapRenderJobRow(existing),
			manifest: JSON.parse(String(existing.manifest_json)) as RenderJobManifest,
		};
	}

	const jobId = `RND-${params.businessUnitId}-${Date.now()}-${generateSecureNonce(3).toUpperCase()}`;
	const brandTemplate: RenderBrandTemplate =
		params.businessUnitId === 'MAYURIX' ? 'mayurix_vertical_v1' : 'skandora_vertical_v1';

	let cursor = 0;
	const segments = params.scenes.map((sc) => {
		const seg = {
			startSec: cursor,
			endSec: cursor + sc.durationSec,
			text: sc.captionText,
		};
		cursor += sc.durationSec;
		return seg;
	});

	const manifest: RenderJobManifest = {
		manifestVersion: '1.0',
		jobId,
		contentId: params.contentId,
		businessUnitId: params.businessUnitId,
		scriptSha256: params.scriptSha256,
		shotPlanSha256: params.shotPlanSha256,
		brandTemplate,
		scenes: params.scenes,
		assetRequirements: params.assetRequirements || [],
		narration: {
			voiceProfile:
				params.voiceProfile ||
				(params.businessUnitId === 'MAYURIX' ? 'en_GB-alan-medium' : 'en_US-amy-medium'),
			language: params.language || 'en',
		},
		captions: {
			safeAreaOnly: true,
			segments,
		},
		disclosureText:
			params.disclosureText ||
			(params.businessUnitId === 'SKANDORA' ? 'Affiliate disclosure: Commission earned via verified link.' : ''),
		expectedOutputSpec: {
			widthPx: 1080,
			heightPx: 1920,
			codecVideo: 'h264',
			codecAudio: 'aac',
			fps: 24,
		},
	};

	const manifestCheck = validateRenderManifestServerSide(manifest);
	if (!manifestCheck.valid) {
		return {
			success: false,
			httpStatus: 422,
			error: manifestCheck.defects[0],
			defects: manifestCheck.defects,
		};
	}

	const manifestJson = JSON.stringify(manifest);
	const manifestSha256 = await sha256Hex(manifestJson);
	const now = new Date().toISOString();

	await db.batch([
		db
			.prepare(
				`INSERT INTO render_jobs (
					id, business_unit_id, content_id, idempotency_key, script_sha256, shot_plan_sha256,
					brand_template, status, manifest_json, manifest_sha256, attempt_count, max_attempts,
					created_by_actor_id, created_at_utc, updated_at_utc
				) VALUES (?, ?, ?, ?, ?, ?, ?, 'render_queued', ?, ?, 0, 3, ?, ?, ?)`
			)
			.bind(
				jobId,
				params.businessUnitId,
				params.contentId,
				idempotencyKey,
				params.scriptSha256,
				params.shotPlanSha256,
				brandTemplate,
				manifestJson,
				manifestSha256,
				params.actorId,
				now,
				now
			),
		await buildRenderAuditStmt(
			db,
			'render_job_queued',
			params.businessUnitId,
			params.actorId,
			jobId,
			{ contentId: params.contentId, idempotencyKey, manifestSha256 }
		),
	]);

	const created = await db.prepare('SELECT * FROM render_jobs WHERE id = ?').bind(jobId).first<Record<string, unknown>>();
	return {
		success: true,
		httpStatus: 201,
		idempotentReplay: false,
		job: created ? mapRenderJobRow(created) : undefined,
		manifest,
	};
}

export async function transitionRenderJobInD1(
	db: D1Database,
	params: {
		jobId: string;
		businessUnitId: 'MAYURIX' | 'SKANDORA';
		toStatus: RenderJobStatus;
		actorId: string;
		errorReason?: string;
	}
): Promise<{ success: boolean; httpStatus: number; job?: RenderJobRecord; error?: string }> {
	const row = await db.prepare('SELECT * FROM render_jobs WHERE id = ?').bind(params.jobId).first<Record<string, unknown>>();
	if (!row) {
		return { success: false, httpStatus: 404, error: `RENDER_JOB_NOT_FOUND: ${params.jobId}` };
	}
	if (String(row.business_unit_id) !== params.businessUnitId) {
		return {
			success: false,
			httpStatus: 403,
			error: `BUSINESS_UNIT_ISOLATION_VIOLATION: Render job ${params.jobId} belongs to ${row.business_unit_id}.`,
		};
	}

	const fromStatus = row.status as RenderJobStatus;
	if (!isValidRenderTransition(fromStatus, params.toStatus)) {
		return {
			success: false,
			httpStatus: 422,
			error: `INVALID_RENDER_STATE_TRANSITION: Cannot transition from "${fromStatus}" to "${params.toStatus}".`,
		};
	}

	const now = new Date().toISOString();
	const upd = await db
		.prepare('UPDATE render_jobs SET status = ?, last_error = COALESCE(?, last_error), updated_at_utc = ? WHERE id = ? AND status = ?')
		.bind(params.toStatus, params.errorReason || null, now, params.jobId, fromStatus)
		.run();
	if (!upd.success || (upd.meta?.changes ?? 0) !== 1) {
		return {
			success: false,
			httpStatus: 409,
			error: `RENDER_JOB_STATE_CONFLICT: Job ${params.jobId} state changed concurrently.`,
		};
	}
	await db.batch([
		await buildRenderAuditStmt(db, 'render_job_transitioned', params.businessUnitId, params.actorId, params.jobId, {
			fromStatus,
			toStatus: params.toStatus,
			errorReason: params.errorReason || null,
		}),
	]);

	const updated = await db.prepare('SELECT * FROM render_jobs WHERE id = ?').bind(params.jobId).first<Record<string, unknown>>();
	return {
		success: true,
		httpStatus: 200,
		job: updated ? mapRenderJobRow(updated) : undefined,
	};
}

export async function getAuthorizedRenderManifestInD1(
	db: D1Database,
	jobId: string
): Promise<{ success: boolean; httpStatus: number; manifest?: RenderJobManifest; job?: RenderJobRecord; error?: string }> {
	const row = await db.prepare('SELECT * FROM render_jobs WHERE id = ?').bind(jobId).first<Record<string, unknown>>();
	if (!row) {
		return { success: false, httpStatus: 404, error: `RENDER_JOB_NOT_FOUND: ${jobId}` };
	}

	const status = row.status as RenderJobStatus;
	const bu = row.business_unit_id as 'MAYURIX' | 'SKANDORA';

	if (status === 'render_running') {
		return {
			success: false,
			httpStatus: 409,
			error: `RENDER_JOB_ALREADY_CLAIMED: Job ${jobId} is already in "render_running".`,
		};
	}
	if (status !== 'render_queued' && status !== 'render_retryable') {
		return {
			success: false,
			httpStatus: 422,
			error: `INVALID_RENDER_STATE_TRANSITION: Manifest cannot be claimed in status "${status}".`,
		};
	}

	assertValidRenderTransition(status, 'render_running');

	const manifest = JSON.parse(String(row.manifest_json)) as RenderJobManifest;
	const check = validateRenderManifestServerSide(manifest);
	if (!check.valid) {
		return { success: false, httpStatus: 422, error: check.defects[0] };
	}

	// Atomic compare-and-set claim; refreshes started_at_utc on every claimed attempt (R2-01 & R2-02)
	const now = new Date().toISOString();
	const claimRes = await db
		.prepare(
			"UPDATE render_jobs SET status = 'render_running', attempt_count = attempt_count + 1, started_at_utc = ?, updated_at_utc = ? WHERE id = ? AND status IN ('render_queued', 'render_retryable')"
		)
		.bind(now, now, jobId)
		.run();

	if (!claimRes.success || (claimRes.meta?.changes ?? 0) !== 1) {
		return {
			success: false,
			httpStatus: 409,
			error: `RENDER_JOB_ALREADY_CLAIMED: Concurrent worker already claimed ${jobId}.`,
		};
	}

	const latest = await db.prepare('SELECT * FROM render_jobs WHERE id = ?').bind(jobId).first<Record<string, unknown>>();
	const claimedJob = latest ? mapRenderJobRow(latest) : undefined;
	await db.batch([
		await buildRenderAuditStmt(db, 'render_job_started', bu, 'render_worker_hmac', jobId, {
			fromStatus: status,
			toStatus: 'render_running',
			attemptCount: claimedJob?.attemptCount ?? Number(row.attempt_count || 0) + 1,
			startedAtUtc: now,
		}),
	]);

	return {
		success: true,
		httpStatus: 200,
		manifest,
		job: claimedJob,
	};
}

export async function processRenderCallbackInD1(
	db: D1Database,
	params: {
		jobId: string;
		businessUnitId: 'MAYURIX' | 'SKANDORA';
		outcome: 'complete' | 'failed';
		storageBackend?: StorageBackend;
		storageRef?: string;
		sha256Digest?: string;
		byteSize?: number;
		sourceProvider?: string;
		technicalMetadata?: MediaRenderResult['technicalMetadata'];
		errorMessage?: string;
	}
): Promise<{
	success: boolean;
	httpStatus: number;
	idempotentReplay?: boolean;
	job?: RenderJobRecord;
	assetId?: string;
	defects?: string[];
	error?: string;
}> {
	const row = await db.prepare('SELECT * FROM render_jobs WHERE id = ?').bind(params.jobId).first<Record<string, unknown>>();
	if (!row) {
		return { success: false, httpStatus: 404, error: `RENDER_JOB_NOT_FOUND: ${params.jobId}` };
	}
	if (String(row.business_unit_id) !== params.businessUnitId) {
		return {
			success: false,
			httpStatus: 403,
			error: `BUSINESS_UNIT_ISOLATION_VIOLATION: Callback BU ${params.businessUnitId} does not match job BU ${row.business_unit_id}.`,
		};
	}

	const currentStatus = row.status as RenderJobStatus;
	if (currentStatus === 'awaiting_visual_qa' || currentStatus === 'awaiting_founder_approval') {
		return {
			success: true,
			httpStatus: 200,
			idempotentReplay: true,
			job: mapRenderJobRow(row),
			assetId: row.output_asset_id ? String(row.output_asset_id) : undefined,
		};
	}

	if (currentStatus !== 'render_running') {
		return {
			success: false,
			httpStatus: 422,
			error: `INVALID_RENDER_STATE_TRANSITION: Callback invalid when job is "${currentStatus}".`,
		};
	}

	const now = new Date().toISOString();
	if (params.outcome === 'failed') {
		const attempts = Number(row.attempt_count || 1);
		const maxAttempts = Number(row.max_attempts || 3);
		const nextStatus: RenderJobStatus = attempts < maxAttempts ? 'render_retryable' : 'render_failed';
		assertValidRenderTransition('render_running', nextStatus);

		const failUpd = await db
			.prepare("UPDATE render_jobs SET status = ?, last_error = ?, updated_at_utc = ? WHERE id = ? AND status = 'render_running'")
			.bind(nextStatus, params.errorMessage || 'RENDER_EXECUTION_FAILED', now, params.jobId)
			.run();
		if (!failUpd.success || (failUpd.meta?.changes ?? 0) !== 1) {
			return { success: false, httpStatus: 409, error: `RENDER_JOB_STATE_CONFLICT: ${params.jobId}` };
		}

		await db.batch([
			await buildRenderAuditStmt(
				db,
				nextStatus === 'render_failed' ? 'render_job_terminal_failure' : 'render_job_retry_scheduled',
				params.businessUnitId,
				'render_worker_hmac',
				params.jobId,
				{ fromStatus: 'render_running', toStatus: nextStatus, attempts, maxAttempts, errorMessage: params.errorMessage || null },
				nextStatus === 'render_failed' ? 'failed' : 'retryable'
			),
		]);
		const updated = await db.prepare('SELECT * FROM render_jobs WHERE id = ?').bind(params.jobId).first<Record<string, unknown>>();
		return { success: true, httpStatus: 200, job: updated ? mapRenderJobRow(updated) : undefined };
	}

	// Step 1 (R2-03): Enforce canonical transition render_running -> render_complete
	assertValidRenderTransition('render_running', 'render_complete');
	const completeUpd = await db
		.prepare("UPDATE render_jobs SET status = 'render_complete', completed_at_utc = ?, updated_at_utc = ? WHERE id = ? AND status = 'render_running'")
		.bind(now, now, params.jobId)
		.run();
	if (!completeUpd.success || (completeUpd.meta?.changes ?? 0) !== 1) {
		return { success: false, httpStatus: 409, error: `RENDER_JOB_STATE_CONFLICT: ${params.jobId}` };
	}
	await db.batch([
		await buildRenderAuditStmt(db, 'render_job_render_complete', params.businessUnitId, 'render_worker_hmac', params.jobId, {
			fromStatus: 'render_running',
			toStatus: 'render_complete',
		}),
	]);

	// Step 2: Technical QA & D1 master registration
	const reg = await registerRenderedMasterInD1(db, {
		contentId: String(row.content_id),
		businessUnitId: params.businessUnitId,
		storageBackend: params.storageBackend || 'external_signed_ref',
		storageRef: params.storageRef || '',
		sha256Digest: params.sha256Digest || '',
		byteSize: params.byteSize || 0,
		sourceProvider: params.sourceProvider || 'github_actions_render_worker',
		technicalMetadata: params.technicalMetadata,
		actorId: 'render_worker_hmac',
	});

	if (!reg.success) {
		// Step 3a (R2-03): Enforce canonical transition render_complete -> technical_qa_failed
		assertValidRenderTransition('render_complete', 'technical_qa_failed');
		await db.batch([
			db
				.prepare("UPDATE render_jobs SET status = 'technical_qa_failed', last_error = ?, updated_at_utc = ? WHERE id = ? AND status = 'render_complete'")
				.bind(reg.defects.join('; '), now, params.jobId),
			await buildRenderAuditStmt(
				db,
				'render_technical_qa_failed',
				params.businessUnitId,
				'render_worker_hmac',
				params.jobId,
				{ fromStatus: 'render_complete', toStatus: 'technical_qa_failed', defects: reg.defects },
				'failed'
			),
		]);
		const updated = await db.prepare('SELECT * FROM render_jobs WHERE id = ?').bind(params.jobId).first<Record<string, unknown>>();
		return {
			success: false,
			httpStatus: 422,
			job: updated ? mapRenderJobRow(updated) : undefined,
			defects: reg.defects,
			error: reg.defects[0],
		};
	}

	// Step 3b (R2-03): Enforce canonical transition render_complete -> awaiting_visual_qa
	assertValidRenderTransition('render_complete', 'awaiting_visual_qa');
	await db.batch([
		db
			.prepare(
				"UPDATE render_jobs SET status = 'awaiting_visual_qa', output_asset_id = ?, updated_at_utc = ? WHERE id = ? AND status = 'render_complete'"
			)
			.bind(reg.assetId || null, now, params.jobId),
		await buildRenderAuditStmt(
			db,
			'render_job_completed_awaiting_visual_qa',
			params.businessUnitId,
			'render_worker_hmac',
			params.jobId,
			{ fromStatus: 'render_complete', toStatus: 'awaiting_visual_qa', assetId: reg.assetId, sha256Digest: reg.sha256Digest }
		),
	]);

	const updated = await db.prepare('SELECT * FROM render_jobs WHERE id = ?').bind(params.jobId).first<Record<string, unknown>>();
	return {
		success: true,
		httpStatus: 200,
		job: updated ? mapRenderJobRow(updated) : undefined,
		assetId: reg.assetId,
	};
}

export async function listRenderJobsFromD1(db: D1Database): Promise<RenderJobRecord[]> {
	const { results } = await db
		.prepare('SELECT * FROM render_jobs ORDER BY created_at_utc DESC LIMIT 50')
		.all<Record<string, unknown>>();
	return (results || []).map(mapRenderJobRow);
}

export async function recoverStalledRenderJobsInD1(
	db: D1Database
): Promise<{ retryableCount: number; failedCount: number }> {
	const cutoffIso = new Date(Date.now() - RENDER_STALL_TIMEOUT_MINUTES * 60 * 1000).toISOString();
	const { results } = await db
		.prepare("SELECT * FROM render_jobs WHERE status = 'render_running' AND started_at_utc IS NOT NULL AND started_at_utc < ?")
		.bind(cutoffIso)
		.all<Record<string, unknown>>();

	let retryableCount = 0;
	let failedCount = 0;
	const now = new Date().toISOString();

	for (const row of results || []) {
		const jobId = String(row.id);
		const bu = row.business_unit_id as 'MAYURIX' | 'SKANDORA';
		const attempts = Number(row.attempt_count || 0);
		const maxAttempts = Number(row.max_attempts || 3);
		const nextStatus: RenderJobStatus = attempts < maxAttempts ? 'render_retryable' : 'render_failed';
		assertValidRenderTransition('render_running', nextStatus);

		const recUpd = await db
			.prepare("UPDATE render_jobs SET status = ?, last_error = ?, updated_at_utc = ? WHERE id = ? AND status = 'render_running'")
			.bind(nextStatus, 'RENDER_JOB_TIMEOUT_RECOVERED', now, jobId)
			.run();
		if (!recUpd.success || (recUpd.meta?.changes ?? 0) !== 1) continue;

		await db.batch([
			await buildRenderAuditStmt(
				db,
				nextStatus === 'render_failed' ? 'render_job_timeout_failed' : 'render_job_timeout_retryable',
				bu,
				'system_cron',
				jobId,
				{ fromStatus: 'render_running', toStatus: nextStatus, attempts, maxAttempts, cutoffIso },
				nextStatus === 'render_failed' ? 'failed' : 'retryable'
			),
		]);

		if (nextStatus === 'render_retryable') retryableCount++;
		else failedCount++;
	}

	// Prune expired single-use nonces cleanly
	await db.prepare('DELETE FROM render_nonces WHERE expires_at_utc < ?').bind(now).run();

	return { retryableCount, failedCount };
}
