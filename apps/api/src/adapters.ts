/**
 * Stage G5.2: Platform-Agnostic Adapter Contracts, Mock Adapters & Safe Publication Gate
 *
 * - Mock/sandbox fixtures ONLY (no real YouTube, TikTok, affiliate, or email accounts).
 * - Zero hard-coded external API quotas or approval assumptions.
 * - Newly connected accounts strictly default to publishing_mode = 'disabled'.
 * - Incapable of public posting in G5.2 (PUBLISHING_ENABLED remains false).
 */

import { type D1Database, getEmergencyControlsFromD1, prepareAuditEventStatement } from './db.js';
import { getDistributionPackagesFromD1 } from './distribution.js';
import { sanitizeExternalAnalytics, sanitizeExternalMetadata } from './external_sanitization.js';
import { verifyContentApprovalIntegrityInD1 } from './media_engine.js';
import { getContentItemsFromD1 } from './media_pipelines.js';

export type SupportedPlatform = 'youtube' | 'tiktok' | 'affiliate' | 'email_notification';

export interface SocialAccountRecord {
	id: string;
	businessUnitId: 'HQ' | 'MAYURIX' | 'SKANDORA';
	platform: SupportedPlatform;
	opaqueAccountRef: string | null;
	hasEncryptedToken: boolean;
	permissions: string[];
	publishingMode: 'disabled' | 'manual' | 'official';
	verifiedAtUtc: string | null;
	status: string;
}

export interface AdapterDraftResult {
	success: boolean;
	isMockOnly: true;
	platform: SupportedPlatform;
	mockPostId: string;
	mockDraftUrl: string;
	visibility: 'mock_private_draft';
	sanitizedMetadata: Record<string, unknown>;
}

export interface PlatformDistributionAdapter {
	readonly platform: SupportedPlatform;
	readonly isMockOnly: true;
	prepareMockDraft(input: {
		account: SocialAccountRecord;
		title: string;
		description?: string;
		renditionSha256: string;
		captionSha256: string;
		isPublicPublish?: boolean;
	}): Promise<AdapterDraftResult>;
	fetchMockMetrics(input: {
		publicationId: string;
		rawPayload: Record<string, unknown>;
	}): Promise<ReturnType<typeof sanitizeExternalAnalytics>>;
}

function assertMockSafety(isPublicPublish?: boolean, account?: SocialAccountRecord): void {
	if (isPublicPublish) {
		throw new Error('PUBLIC_PUBLISHING_DISABLED_IN_G5_2: Adapters cannot perform public posts.');
	}
	if (account && account.publishingMode === 'disabled') {
		throw new Error(`ACCOUNT_PUBLISHING_DISABLED: Account ${account.id} has publishing_mode = disabled.`);
	}
}

export class MockYouTubeAdapter implements PlatformDistributionAdapter {
	readonly platform = 'youtube' as const;
	readonly isMockOnly = true as const;

	async prepareMockDraft(input: {
		account: SocialAccountRecord;
		title: string;
		description?: string;
		renditionSha256: string;
		captionSha256: string;
		isPublicPublish?: boolean;
	}): Promise<AdapterDraftResult> {
		assertMockSafety(input.isPublicPublish, input.account);
		const sanitized = sanitizeExternalMetadata({
			title: input.title,
			description: input.description || 'Mayurix/Skandora mock draft',
			channelName: input.account.opaqueAccountRef || 'mock-yt-channel',
			tags: ['veloryn', 'g5_2_mock'],
		});
		const mockId = `MOCK-YT-${input.renditionSha256.slice(0, 10)}`;
		return {
			success: true,
			isMockOnly: true,
			platform: 'youtube',
			mockPostId: mockId,
			mockDraftUrl: `mock://youtube/studio/video/${mockId}/private`,
			visibility: 'mock_private_draft',
			sanitizedMetadata: sanitized.data,
		};
	}

	async fetchMockMetrics(input: {
		publicationId: string;
		rawPayload: Record<string, unknown>;
	}): Promise<ReturnType<typeof sanitizeExternalAnalytics>> {
		return sanitizeExternalAnalytics(input.rawPayload);
	}
}

export class MockTikTokAdapter implements PlatformDistributionAdapter {
	readonly platform = 'tiktok' as const;
	readonly isMockOnly = true as const;

	async prepareMockDraft(input: {
		account: SocialAccountRecord;
		title: string;
		description?: string;
		renditionSha256: string;
		captionSha256: string;
		isPublicPublish?: boolean;
	}): Promise<AdapterDraftResult> {
		assertMockSafety(input.isPublicPublish, input.account);
		const sanitized = sanitizeExternalMetadata({
			title: input.title,
			description: input.description || 'Mock TikTok inbox draft',
			channelName: input.account.opaqueAccountRef || 'mock-tt-creator',
			tags: ['veloryn', 'inbox_draft'],
		});
		const mockId = `MOCK-TT-${input.renditionSha256.slice(0, 10)}`;
		return {
			success: true,
			isMockOnly: true,
			platform: 'tiktok',
			mockPostId: mockId,
			mockDraftUrl: `mock://tiktok/inbox/draft/${mockId}`,
			visibility: 'mock_private_draft',
			sanitizedMetadata: sanitized.data,
		};
	}

	async fetchMockMetrics(input: {
		publicationId: string;
		rawPayload: Record<string, unknown>;
	}): Promise<ReturnType<typeof sanitizeExternalAnalytics>> {
		return sanitizeExternalAnalytics(input.rawPayload);
	}
}

export class MockAffiliateAdapter implements PlatformDistributionAdapter {
	readonly platform = 'affiliate' as const;
	readonly isMockOnly = true as const;

	async prepareMockDraft(input: {
		account: SocialAccountRecord;
		title: string;
		description?: string;
		renditionSha256: string;
		captionSha256: string;
		isPublicPublish?: boolean;
	}): Promise<AdapterDraftResult> {
		assertMockSafety(input.isPublicPublish, input.account);
		const sanitized = sanitizeExternalMetadata({
			title: input.title,
			description: input.description || 'Skandora verified affiliate draft',
			channelName: input.account.opaqueAccountRef || 'mock-skandora-aff',
			tags: ['skandora', 'affiliate_verified'],
		});
		const mockId = `MOCK-AFF-${input.renditionSha256.slice(0, 10)}`;
		return {
			success: true,
			isMockOnly: true,
			platform: 'affiliate',
			mockPostId: mockId,
			mockDraftUrl: `mock://affiliate/skandora/bundle/${mockId}`,
			visibility: 'mock_private_draft',
			sanitizedMetadata: sanitized.data,
		};
	}

	async fetchMockMetrics(input: {
		publicationId: string;
		rawPayload: Record<string, unknown>;
	}): Promise<ReturnType<typeof sanitizeExternalAnalytics>> {
		return sanitizeExternalAnalytics(input.rawPayload);
	}
}

export class MockEmailNotificationAdapter implements PlatformDistributionAdapter {
	readonly platform = 'email_notification' as const;
	readonly isMockOnly = true as const;

	async prepareMockDraft(input: {
		account: SocialAccountRecord;
		title: string;
		description?: string;
		renditionSha256: string;
		captionSha256: string;
		isPublicPublish?: boolean;
	}): Promise<AdapterDraftResult> {
		assertMockSafety(input.isPublicPublish, input.account);
		const sanitized = sanitizeExternalMetadata({
			title: input.title,
			description: input.description || 'Founder notification digest',
			channelName: input.account.opaqueAccountRef || 'mock-hq-email',
			tags: ['hq', 'founder_notify'],
		});
		const mockId = `MOCK-EMAIL-${input.renditionSha256.slice(0, 10)}`;
		return {
			success: true,
			isMockOnly: true,
			platform: 'email_notification',
			mockPostId: mockId,
			mockDraftUrl: `mock://email/founder/${mockId}`,
			visibility: 'mock_private_draft',
			sanitizedMetadata: sanitized.data,
		};
	}

	async fetchMockMetrics(input: {
		publicationId: string;
		rawPayload: Record<string, unknown>;
	}): Promise<ReturnType<typeof sanitizeExternalAnalytics>> {
		return sanitizeExternalAnalytics(input.rawPayload);
	}
}

export function getMockPlatformAdapter(platform: SupportedPlatform): PlatformDistributionAdapter {
	switch (platform) {
		case 'youtube':
			return new MockYouTubeAdapter();
		case 'tiktok':
			return new MockTikTokAdapter();
		case 'affiliate':
			return new MockAffiliateAdapter();
		case 'email_notification':
			return new MockEmailNotificationAdapter();
	}
}

export async function createSocialAccountInD1(
	db: D1Database,
	params: {
		businessUnitId: 'HQ' | 'MAYURIX' | 'SKANDORA';
		platform: SupportedPlatform;
		opaqueAccountRef: string;
		permissions?: string[];
		actorId?: string;
	}
): Promise<SocialAccountRecord> {
	const id = `ACC-${params.businessUnitId}-${params.platform.toUpperCase()}-${Date.now()}-${Math.random().toString(36).substring(2, 6).toUpperCase()}`;
	const perms = Array.isArray(params.permissions) ? params.permissions : [];

	// Strictly enforce publishing_mode = 'disabled' on all newly connected accounts
	await db
		.prepare(
			`INSERT INTO social_accounts (
				id, business_unit_id, platform, opaque_account_ref, auth_secret_ref,
				permissions_json, publishing_mode, eligibility_json, verified_at_utc, status
			) VALUES (?, ?, ?, ?, NULL, ?, 'disabled', '{}', NULL, 'active')`
		)
		.bind(id, params.businessUnitId, params.platform, params.opaqueAccountRef, JSON.stringify(perms))
		.run();

	const lastEvent = await db
		.prepare('SELECT event_digest FROM event_log ORDER BY rowid DESC LIMIT 1')
		.first<{ event_digest: string }>();
	const { statement } = await prepareAuditEventStatement(
		db,
		{
			eventType: 'security.g5.social_account_registered',
			actorType: 'founder',
			actorId: params.actorId || 'founder',
			businessUnitId: params.businessUnitId,
			correlationId: `CORR-${id}`,
			payload: {
				socialAccountId: id,
				platform: params.platform,
				publishingMode: 'disabled',
			},
			outcome: 'success',
		},
		lastEvent?.event_digest || 'GENESIS_DIGEST_VELORYN_G1_ACCEPTED'
	);
	await statement.run();

	return {
		id,
		businessUnitId: params.businessUnitId,
		platform: params.platform,
		opaqueAccountRef: params.opaqueAccountRef,
		hasEncryptedToken: false,
		permissions: perms,
		publishingMode: 'disabled',
		verifiedAtUtc: null,
		status: 'active',
	};
}

export async function getSocialAccountsFromD1(db: D1Database): Promise<SocialAccountRecord[]> {
	const rows = await db
		.prepare(
			`SELECT id, business_unit_id, platform, opaque_account_ref, auth_secret_ref,
			        permissions_json, publishing_mode, verified_at_utc, status
			 FROM social_accounts
			 ORDER BY id DESC`
		)
		.all<{
			id: string;
			business_unit_id: 'HQ' | 'MAYURIX' | 'SKANDORA';
			platform: SupportedPlatform;
			opaque_account_ref: string | null;
			auth_secret_ref: string | null;
			permissions_json: string;
			publishing_mode: 'disabled' | 'manual' | 'official';
			verified_at_utc: string | null;
			status: string;
		}>();

	return (rows.results || []).map((r) => ({
		id: r.id,
		businessUnitId: r.business_unit_id,
		platform: r.platform,
		opaqueAccountRef: r.opaque_account_ref,
		hasEncryptedToken: Boolean(r.auth_secret_ref),
		permissions: JSON.parse(r.permissions_json || '[]') as string[],
		publishingMode: r.publishing_mode,
		verifiedAtUtc: r.verified_at_utc,
		status: r.status,
	}));
}

async function sha256Hex(input: string): Promise<string> {
	const bytes = new TextEncoder().encode(input);
	const digest = await crypto.subtle.digest('SHA-256', bytes);
	return Array.from(new Uint8Array(digest))
		.map((b) => b.toString(16).padStart(2, '0'))
		.join('');
}

export async function executeSafeMockPublicationInD1(
	db: D1Database,
	params: {
		distributionPackageId: string;
		socialAccountId: string;
		businessUnitId: 'MAYURIX' | 'SKANDORA';
		idempotencyKey?: string;
		isPublicPublish?: boolean;
		isPaidOperation?: boolean;
		actorId?: string;
	}
): Promise<{
	success: boolean;
	httpStatus: number;
	idempotentReplay?: boolean;
	publicationId?: string;
	mockPostId?: string;
	mockDraftUrl?: string;
	status?: string;
	error?: string;
}> {
	// 1. Hard G5.2 Blocks: public publishing & paid operations
	if (params.isPublicPublish) {
		return {
			success: false,
			httpStatus: 403,
			error: 'PUBLIC_PUBLISHING_DISABLED_IN_G5_2: Public posting is strictly disabled.',
		};
	}
	if (params.isPaidOperation) {
		return {
			success: false,
			httpStatus: 403,
			error: 'PAID_OPERATIONS_DISABLED: Paid operations are blocked.',
		};
	}

	// 2. Emergency Publishing Kill Switch
	const emergency = await getEmergencyControlsFromD1(db);
	if (emergency.killSwitchActive || emergency.pausePublishingActive) {
		return {
			success: false,
			httpStatus: 423,
			error: 'PUBLISHING_KILL_SWITCH_ACTIVE: Publication halted by emergency_controls.',
		};
	}

	// 3. Social Account Isolation, Status & publishing_mode Gate
	const accounts = await getSocialAccountsFromD1(db);
	const account = accounts.find((a) => a.id === params.socialAccountId);
	if (!account) {
		return { success: false, httpStatus: 404, error: `SOCIAL_ACCOUNT_NOT_FOUND: ${params.socialAccountId}` };
	}
	if (account.businessUnitId !== params.businessUnitId) {
		return {
			success: false,
			httpStatus: 403,
			error: `BUSINESS_UNIT_ISOLATION_VIOLATION: Account ${account.id} belongs to ${account.businessUnitId}.`,
		};
	}
	if (account.status === 'revoked') {
		return { success: false, httpStatus: 403, error: `SOCIAL_ACCOUNT_REVOKED: ${account.id}` };
	}
	if (account.publishingMode === 'disabled') {
		return {
			success: false,
			httpStatus: 403,
			error: `ACCOUNT_PUBLISHING_DISABLED: Account ${account.id} has publishing_mode = disabled.`,
		};
	}

	// 4. Distribution Package & G4 Hash-Bound Approval Verification
	const packages = await getDistributionPackagesFromD1(db);
	const pkg = packages.find((p) => p.id === params.distributionPackageId);
	if (!pkg || pkg.status !== 'prepared') {
		return {
			success: false,
			httpStatus: 422,
			error: `INVALID_DISTRIBUTION_PACKAGE: ${params.distributionPackageId} is missing or not prepared.`,
		};
	}
	if (pkg.businessUnitId !== params.businessUnitId) {
		return {
			success: false,
			httpStatus: 403,
			error: `BUSINESS_UNIT_ISOLATION_VIOLATION: Package ${pkg.id} belongs to ${pkg.businessUnitId}.`,
		};
	}

	const items = await getContentItemsFromD1(db);
	const item = items.find((c) => c.id === pkg.contentId);
	if (!item || item.status !== 'ready_to_publish') {
		return { success: false, httpStatus: 422, error: 'CONTENT_NOT_READY_FOR_DISTRIBUTION' };
	}
	const integrity = await verifyContentApprovalIntegrityInD1(db, item.id);
	if (!integrity.valid || integrity.packageDigest !== pkg.packageDigest) {
		return {
			success: false,
			httpStatus: 422,
			error: `APPROVAL_DIGEST_MISMATCH: ${integrity.reason || 'Package digest mismatch'}`,
		};
	}

	// 5. Idempotency & Duplicate-Publication Prevention
	const idempotencyKey =
		params.idempotencyKey?.trim() ||
		(await sha256Hex(`PUB|${pkg.id}|${pkg.renditionSha256}|${account.id}`));

	const existingByKey = await db
		.prepare('SELECT id, platform_post_id, platform_url, status FROM publications WHERE idempotency_key = ?')
		.bind(idempotencyKey)
		.first<{ id: string; platform_post_id: string | null; platform_url: string | null; status: string }>();
	if (existingByKey) {
		return {
			success: true,
			httpStatus: 200,
			idempotentReplay: true,
			publicationId: existingByKey.id,
			mockPostId: existingByKey.platform_post_id || undefined,
			mockDraftUrl: existingByKey.platform_url || undefined,
			status: existingByKey.status,
		};
	}

	const existingByMediaAccount = await db
		.prepare('SELECT id FROM publications WHERE rendition_sha256 = ? AND social_account_id = ?')
		.bind(pkg.renditionSha256, account.id)
		.first<{ id: string }>();
	if (existingByMediaAccount) {
		return {
			success: false,
			httpStatus: 409,
			error: `DUPLICATE_PUBLICATION_BLOCKED: Media ${pkg.renditionSha256.slice(0, 12)} already staged for account ${account.id}.`,
		};
	}

	// 6. Execute Mock Adapter Draft (never posts publicly)
	const adapter = getMockPlatformAdapter(account.platform);
	const draft = await adapter.prepareMockDraft({
		account,
		title: item.title,
		description: pkg.disclosureText || undefined,
		renditionSha256: pkg.renditionSha256,
		captionSha256: pkg.captionSha256,
		isPublicPublish: false,
	});

	const now = new Date().toISOString();
	const pubId = `PUB-MOCK-${Date.now()}-${Math.random().toString(36).substring(2, 6).toUpperCase()}`;

	await db
		.prepare(
			`INSERT INTO publications (
				id, content_id, social_account_id, rendition_sha256, caption_sha256,
				approval_id, idempotency_key, platform_post_id, platform_url,
				status, created_at_utc, published_at_utc
			) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'mock_draft_verified', ?, NULL)`
		)
		.bind(
			pubId,
			item.id,
			account.id,
			pkg.renditionSha256,
			pkg.captionSha256,
			pkg.approvalId,
			idempotencyKey,
			draft.mockPostId,
			draft.mockDraftUrl,
			now
		)
		.run();

	const lastEvent = await db
		.prepare('SELECT event_digest FROM event_log ORDER BY rowid DESC LIMIT 1')
		.first<{ event_digest: string }>();
	const { statement } = await prepareAuditEventStatement(
		db,
		{
			eventType: 'media.g5.mock_draft_staged',
			actorType: 'agent',
			actorId: params.actorId || 'AG-DIST-001',
			businessUnitId: params.businessUnitId,
			approvalId: pkg.approvalId,
			correlationId: `CORR-${pubId}`,
			payload: {
				publicationId: pubId,
				distributionPackageId: pkg.id,
				socialAccountId: account.id,
				platform: account.platform,
				mockPostId: draft.mockPostId,
				isMockOnly: true,
			},
			outcome: 'success',
		},
		lastEvent?.event_digest || 'GENESIS_DIGEST_VELORYN_G1_ACCEPTED'
	);
	await statement.run();

	return {
		success: true,
		httpStatus: 201,
		idempotentReplay: false,
		publicationId: pubId,
		mockPostId: draft.mockPostId,
		mockDraftUrl: draft.mockDraftUrl,
		status: 'mock_draft_verified',
	};
}

export interface TikTokInboxDraftInitPayload {
	endpoint: 'https://open.tiktokapis.com/v2/post/publish/inbox/video/init/';
	workflowMode: 'inbox_draft';
	headers: {
		'Content-Type': 'application/json; charset=UTF-8';
	};
	body: {
		post_info: {
			title: string;
			is_aigc: boolean;
		};
		source_info: {
			source: 'FILE_UPLOAD';
			video_size: number;
			chunk_size: number;
			total_chunk_count: number;
		};
	};
}

/**
 * Builds a sanitized TikTok Content Posting API Inbox/Draft initialization payload
 * (`/v2/post/publish/inbox/video/init/`). Strictly fails closed while
 * `publishingEnabled` is false or `account.publishingMode === 'disabled'`.
 */
export function buildTikTokInboxDraftInitRequest(input: {
	account: SocialAccountRecord;
	publishingEnabled: boolean;
	title: string;
	videoSizeBytes: number;
	isAigc?: boolean;
}): TikTokInboxDraftInitPayload {
	if (input.account.platform !== 'tiktok') {
		throw new Error(`INVALID_PLATFORM_FOR_TIKTOK_INBOX: ${input.account.platform}`);
	}
	if (!input.publishingEnabled || input.account.publishingMode === 'disabled') {
		throw new Error(`TIKTOK_INBOX_DRAFT_DISABLED: Account ${input.account.id} has publishing_mode=${input.account.publishingMode}.`);
	}
	if (!Number.isFinite(input.videoSizeBytes) || input.videoSizeBytes <= 0) {
		throw new Error('INVALID_TIKTOK_VIDEO_SIZE');
	}
	const sanitized = sanitizeExternalMetadata({
		title: input.title,
		description: input.title,
		channelName: input.account.opaqueAccountRef || '@mayurixworlds',
		tags: ['veloryn', 'mayurix'],
	});
	const safeTitle = String(sanitized.data.title || 'Mayurix Worlds Draft').slice(0, 150);
	return {
		endpoint: 'https://open.tiktokapis.com/v2/post/publish/inbox/video/init/',
		workflowMode: 'inbox_draft',
		headers: {
			'Content-Type': 'application/json; charset=UTF-8',
		},
		body: {
			post_info: {
				title: safeTitle,
				is_aigc: input.isAigc ?? true,
			},
			source_info: {
				source: 'FILE_UPLOAD',
				video_size: input.videoSizeBytes,
				chunk_size: input.videoSizeBytes,
				total_chunk_count: 1,
			},
		},
	};
}

export type AffiliateManualNetwork = 'shopee_my' | 'lazada_my';

export interface AffiliateManualHandoffPackage {
	adapterMode: 'ManualHandoffAdapter';
	platform: 'affiliate';
	network: AffiliateManualNetwork;
	businessUnitId: 'SKANDORA';
	productDossierId: string;
	destinationUrl: string;
	subId: string;
	disclosureText: string;
	sanitizedTitle: string;
	handoffSteps: string[];
}

export type ShopeeManualHandoffPackage = AffiliateManualHandoffPackage;

/**
 * G5.3D-1 / G5.3D-2: Shared SKANDORA Affiliate ManualHandoffAdapter.
 * Prepares verified SKANDORA product dossiers and sanitized manual link-converter
 * handoff instructions for Shopee MY or Lazada MY without scraping or anti-bot bypass.
 */
export function buildAffiliateManualHandoffPackage(input: {
	network: AffiliateManualNetwork;
	businessUnitId: 'HQ' | 'MAYURIX' | 'SKANDORA';
	productDossierId: string;
	title: string;
	destinationUrl: string;
	subId: string;
	disclosureText: string;
}): AffiliateManualHandoffPackage {
	if (input.businessUnitId !== 'SKANDORA') {
		throw new Error(`BUSINESS_UNIT_ISOLATION_VIOLATION: Affiliate handoff is scoped to SKANDORA, got ${input.businessUnitId}.`);
	}
	if (!input.destinationUrl.startsWith('https://')) {
		throw new Error('INVALID_AFFILIATE_DESTINATION_URL: Must be an https:// URL.');
	}
	if (!input.disclosureText || input.disclosureText.trim().length < 10) {
		throw new Error('MISSING_AFFILIATE_DISCLOSURE: Mandatory disclosure text required.');
	}
	const sanitized = sanitizeExternalMetadata({
		title: input.title,
		description: input.disclosureText,
		channelName: '@skandorapicks',
		tags: ['skandora', input.network, 'manual_handoff'],
	});
	const safeSubId = input.subId.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 40) || 'skandora_tiktok';
	const handoffSteps =
		input.network === 'lazada_my'
			? [
					'1. Open adsense.lazada.com.my -> Link Convertor (logged in as Skandora Member 237620573).',
					`2. Paste the verified destinationUrl and append sub_aff_id=${safeSubId} (or sub_id1).`,
					'3. Copy the official Lazada tracking link and attach the mandatory disclosureText.',
				]
			: [
					'1. Open affiliate.shopee.com.my -> Offer -> Custom Link (logged in as Skandora).',
					`2. Paste the verified destinationUrl and set SubID to ${safeSubId}.`,
					'3. Copy the official Shopee short link and attach the mandatory disclosureText.',
				];
	return {
		adapterMode: 'ManualHandoffAdapter',
		platform: 'affiliate',
		network: input.network,
		businessUnitId: 'SKANDORA',
		productDossierId: input.productDossierId,
		destinationUrl: input.destinationUrl,
		subId: safeSubId,
		disclosureText: input.disclosureText.trim(),
		sanitizedTitle: String(sanitized.data.title || input.title).slice(0, 140),
		handoffSteps,
	};
}

export function buildShopeeManualHandoffPackage(input: {
	businessUnitId: 'HQ' | 'MAYURIX' | 'SKANDORA';
	productDossierId: string;
	title: string;
	destinationUrl: string;
	subId: string;
	disclosureText: string;
}): AffiliateManualHandoffPackage {
	return buildAffiliateManualHandoffPackage({ ...input, network: 'shopee_my' });
}

export function buildLazadaManualHandoffPackage(input: {
	businessUnitId: 'HQ' | 'MAYURIX' | 'SKANDORA';
	productDossierId: string;
	title: string;
	destinationUrl: string;
	subId: string;
	disclosureText: string;
}): AffiliateManualHandoffPackage {
	return buildAffiliateManualHandoffPackage({ ...input, network: 'lazada_my' });
}
