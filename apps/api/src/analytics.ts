/**
 * Stage G5.5: Normalized Analytics & Revenue Foundation
 *
 * - MAYURIX: channel/content performance (views, watchTimeSec, retentionPct, distribution status)
 * - SKANDORA: affiliate clicks, conversions, commission_myr_sen, merchant/platform, SubID attribution
 * - Strictly sanitized external inputs (no scraping, no fabricated metrics, Involve Asia deferred).
 */

import { type D1Database, prepareAuditEventStatement } from './db.js';
import { sanitizeExternalAnalytics } from './external_sanitization.js';

export type MerchantPlatform = 'shopee_my' | 'lazada_my' | 'involve_asia' | 'tiktok_shop';
export type AnalyticsSourceMode = 'official_api' | 'verified_csv_import' | 'manual_entry';

function stripCsvFormulaPrefix(raw: string): string {
	const trimmed = raw.trim();
	return /^[=+\-@\t\r]/.test(trimmed) ? trimmed.replace(/^[=+\-@\t\r]+/, '') : trimmed;
}

export async function ingestChannelMetricSnapshotInD1(
	db: D1Database,
	params: {
		businessUnitId: 'MAYURIX' | 'SKANDORA';
		publicationId: string;
		windowStartUtc: string;
		windowEndUtc: string;
		rawMetrics: Record<string, unknown>;
		sourceRef?: string;
		actorId?: string;
	}
): Promise<{ success: boolean; httpStatus: number; snapshotId?: string; error?: string }> {
	const pub = await db
		.prepare(
			`SELECT p.id, c.business_unit_id
			 FROM publications p
			 JOIN content_items c ON p.content_id = c.id
			 WHERE p.id = ? LIMIT 1`
		)
		.bind(params.publicationId)
		.first<{ id: string; business_unit_id: string }>();

	if (!pub) {
		return { success: false, httpStatus: 404, error: `PUBLICATION_NOT_FOUND: ${params.publicationId}` };
	}
	if (pub.business_unit_id !== params.businessUnitId) {
		return {
			success: false,
			httpStatus: 403,
			error: `BUSINESS_UNIT_ISOLATION_VIOLATION: Publication ${params.publicationId} belongs to ${pub.business_unit_id}.`,
		};
	}

	const sanitized = sanitizeExternalAnalytics(params.rawMetrics);
	if (!sanitized.safe) {
		return {
			success: false,
			httpStatus: 422,
			error: `INVALID_ANALYTICS_PAYLOAD: ${sanitized.reasons.join(', ')}`,
		};
	}

	const snapshotId = `SNAP-${Date.now()}-${Math.random().toString(36).substring(2, 6).toUpperCase()}`;
	const now = new Date().toISOString();
	const safeSourceRef = params.sourceRef ? stripCsvFormulaPrefix(params.sourceRef).slice(0, 120) : 'official_or_manual';

	await db
		.prepare(
			`INSERT INTO metric_snapshots (
				id, publication_id, observed_or_estimated, fetched_at_utc,
				window_start_utc, window_end_utc, metrics_json, source_ref
			) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
		)
		.bind(
			snapshotId,
			params.publicationId,
			sanitized.data.observedOrEstimated,
			now,
			params.windowStartUtc,
			params.windowEndUtc,
			JSON.stringify(sanitized.data),
			safeSourceRef
		)
		.run();

	const lastEvent = await db
		.prepare('SELECT event_digest FROM event_log ORDER BY rowid DESC LIMIT 1')
		.first<{ event_digest: string }>();
	const { statement } = await prepareAuditEventStatement(
		db,
		{
			eventType: 'analytics.g5.channel_snapshot_ingested',
			actorType: 'agent',
			actorId: params.actorId || 'AG-DIST-001',
			businessUnitId: params.businessUnitId,
			correlationId: `CORR-${snapshotId}`,
			payload: {
				snapshotId,
				publicationId: params.publicationId,
				views: sanitized.data.views,
				watchTimeSec: sanitized.data.watchTimeSec,
				retentionPct: sanitized.data.retentionPct,
			},
			outcome: 'success',
		},
		lastEvent?.event_digest || 'GENESIS_DIGEST_VELORYN_G1_ACCEPTED'
	);
	await statement.run();

	return { success: true, httpStatus: 201, snapshotId };
}

export async function ingestAffiliateAnalyticsInD1(
	db: D1Database,
	params: {
		businessUnitId: 'HQ' | 'MAYURIX' | 'SKANDORA';
		merchantPlatform: MerchantPlatform;
		sourceMode: AnalyticsSourceMode;
		socialAccountId?: string;
		affiliateLinkId?: string;
		contentId?: string;
		subId?: string;
		windowStartUtc: string;
		windowEndUtc: string;
		clicks: unknown;
		conversions: unknown;
		commissionMyrSen: unknown;
		commissionStatus?: 'pending' | 'confirmed' | 'rejected';
		observedOrEstimated?: 'observed' | 'estimated';
		sourceRef?: string;
		actorId?: string;
	}
): Promise<{ success: boolean; httpStatus: number; entryId?: string; error?: string }> {
	if (params.businessUnitId !== 'SKANDORA') {
		return {
			success: false,
			httpStatus: 403,
			error: `BUSINESS_UNIT_ISOLATION_VIOLATION: Affiliate analytics are scoped to SKANDORA, got ${params.businessUnitId}.`,
		};
	}
	if (
		(params.merchantPlatform === 'involve_asia' || params.merchantPlatform === 'tiktok_shop') &&
		params.sourceMode === 'official_api'
	) {
		return {
			success: false,
			httpStatus: 403,
			error: `INTEGRATION_DEFERRED_ELIGIBILITY: ${params.merchantPlatform} API ingestion is dormant/deferred.`,
		};
	}

	const sanitized = sanitizeExternalAnalytics({
		views: 0,
		watchTimeSec: 0,
		retentionPct: 0,
		clicks: params.clicks,
		conversions: params.conversions,
		revenueMyrSen: params.commissionMyrSen,
		observedOrEstimated: params.observedOrEstimated || 'observed',
	});
	if (!sanitized.safe) {
		return {
			success: false,
			httpStatus: 422,
			error: `INVALID_AFFILIATE_ANALYTICS: ${sanitized.reasons.join(', ')}`,
		};
	}

	const entryId = `AFF-MET-${Date.now()}-${Math.random().toString(36).substring(2, 6).toUpperCase()}`;
	const now = new Date().toISOString();
	const safeSubId = params.subId ? stripCsvFormulaPrefix(params.subId).replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64) : null;
	const safeSourceRef = params.sourceRef ? stripCsvFormulaPrefix(params.sourceRef).slice(0, 120) : params.sourceMode;
	const commStatus = params.commissionStatus || 'pending';

	await db
		.prepare(
			`INSERT INTO affiliate_analytics_entries (
				id, business_unit_id, social_account_id, affiliate_link_id,
				merchant_platform, source_mode, sub_id, content_id,
				clicks, conversions, commission_myr_sen, commission_status,
				observed_or_estimated, window_start_utc, window_end_utc,
				source_ref, imported_by_actor_id, created_at_utc
			) VALUES (?, 'SKANDORA', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
		)
		.bind(
			entryId,
			params.socialAccountId || null,
			params.affiliateLinkId || null,
			params.merchantPlatform,
			params.sourceMode,
			safeSubId,
			params.contentId || null,
			sanitized.data.clicks,
			sanitized.data.conversions,
			sanitized.data.revenueMyrSen,
			commStatus,
			sanitized.data.observedOrEstimated,
			params.windowStartUtc,
			params.windowEndUtc,
			safeSourceRef,
			params.actorId || 'AG-AFF-001',
			now
		)
		.run();

	const lastEvent = await db
		.prepare('SELECT event_digest FROM event_log ORDER BY rowid DESC LIMIT 1')
		.first<{ event_digest: string }>();
	const { statement } = await prepareAuditEventStatement(
		db,
		{
			eventType: 'analytics.g5.affiliate_entry_ingested',
			actorType: 'agent',
			actorId: params.actorId || 'AG-AFF-001',
			businessUnitId: 'SKANDORA',
			correlationId: `CORR-${entryId}`,
			payload: {
				entryId,
				merchantPlatform: params.merchantPlatform,
				sourceMode: params.sourceMode,
				subId: safeSubId,
				clicks: sanitized.data.clicks,
				conversions: sanitized.data.conversions,
				commissionMyrSen: sanitized.data.revenueMyrSen,
			},
			outcome: 'success',
		},
		lastEvent?.event_digest || 'GENESIS_DIGEST_VELORYN_G1_ACCEPTED'
	);
	await statement.run();

	return { success: true, httpStatus: 201, entryId };
}

export async function importAffiliateCsvInD1(
	db: D1Database,
	params: {
		businessUnitId: 'HQ' | 'MAYURIX' | 'SKANDORA';
		merchantPlatform: MerchantPlatform;
		csvText: string;
		sourceRef?: string;
		actorId?: string;
	}
): Promise<{ success: boolean; httpStatus: number; importedCount?: number; entryIds?: string[]; error?: string }> {
	if (params.businessUnitId !== 'SKANDORA') {
		return { success: false, httpStatus: 403, error: 'BUSINESS_UNIT_ISOLATION_VIOLATION: CSV import scoped to SKANDORA.' };
	}
	const lines = params.csvText
		.split(/\r?\n/)
		.map((l) => l.trim())
		.filter(Boolean);
	if (lines.length < 2) {
		return { success: false, httpStatus: 400, error: 'INVALID_CSV: Expected header row + at least 1 data row.' };
	}

	const headerLine = lines[0];
	if (!headerLine) {
		return { success: false, httpStatus: 400, error: 'INVALID_CSV: Missing header row.' };
	}
	const headerCols = headerLine.split(',').map((h) => stripCsvFormulaPrefix(h).toLowerCase());
	const idxSubId = headerCols.indexOf('sub_id');
	const idxClicks = headerCols.indexOf('clicks');
	const idxConv = headerCols.indexOf('conversions');
	const idxCommSen = headerCols.indexOf('commission_myr_sen');
	const idxStatus = headerCols.indexOf('commission_status');
	const idxStart = headerCols.indexOf('window_start_utc');
	const idxEnd = headerCols.indexOf('window_end_utc');

	if (idxClicks === -1 || idxConv === -1 || idxCommSen === -1) {
		return {
			success: false,
			httpStatus: 400,
			error: 'INVALID_CSV_HEADERS: Required columns clicks, conversions, commission_myr_sen.',
		};
	}

	const entryIds: string[] = [];
	const fallbackDate = new Date().toISOString();
	for (let i = 1; i < lines.length; i++) {
		const rowLine = lines[i];
		if (!rowLine) continue;
		const cols = rowLine.split(',');
		const clicks = Number(stripCsvFormulaPrefix(cols[idxClicks] || ''));
		const conversions = Number(stripCsvFormulaPrefix(cols[idxConv] || ''));
		const commissionMyrSen = Number(stripCsvFormulaPrefix(cols[idxCommSen] || ''));
		const rawStatus = idxStatus >= 0 ? stripCsvFormulaPrefix(cols[idxStatus] || 'pending') : 'pending';
		const commissionStatus: 'pending' | 'confirmed' | 'rejected' =
			rawStatus === 'confirmed' || rawStatus === 'rejected' ? rawStatus : 'pending';

		const res = await ingestAffiliateAnalyticsInD1(db, {
			businessUnitId: 'SKANDORA',
			merchantPlatform: params.merchantPlatform,
			sourceMode: 'verified_csv_import',
			subId: idxSubId >= 0 ? cols[idxSubId] : undefined,
			windowStartUtc: idxStart >= 0 && cols[idxStart] ? stripCsvFormulaPrefix(cols[idxStart]) : fallbackDate,
			windowEndUtc: idxEnd >= 0 && cols[idxEnd] ? stripCsvFormulaPrefix(cols[idxEnd]) : fallbackDate,
			clicks,
			conversions,
			commissionMyrSen,
			commissionStatus,
			observedOrEstimated: 'observed',
			sourceRef: params.sourceRef || 'verified_csv_upload',
			actorId: params.actorId || 'founder',
		});
		if (!res.success || !res.entryId) {
			return { success: false, httpStatus: res.httpStatus, error: `CSV_ROW_${i}_ERROR: ${res.error}` };
		}
		entryIds.push(res.entryId);
	}

	return { success: true, httpStatus: 201, importedCount: entryIds.length, entryIds };
}

export async function getFounderAnalyticsSummaryFromD1(db: D1Database): Promise<{
	mayurix: {
		totalSnapshots: number;
		totalViews: number;
		totalWatchTimeSec: number;
		avgRetentionPct: number;
		distributionCounts: Record<string, number>;
		recentSnapshots: Array<Record<string, unknown>>;
	};
	skandora: {
		totalEntries: number;
		totalClicks: number;
		totalConversions: number;
		pendingCommissionMyrSen: number;
		confirmedCommissionMyrSen: number;
		byMerchantPlatform: Record<string, { clicks: number; conversions: number; commissionMyrSen: number }>;
		recentEntries: Array<Record<string, unknown>>;
	};
	integrationCheckpoints: Array<Record<string, unknown>>;
}> {
	const mayurixSnaps = await db
		.prepare(
			`SELECT m.id, m.publication_id, m.observed_or_estimated, m.metrics_json, m.source_ref, m.fetched_at_utc,
			        p.status AS publication_status, c.title AS content_title
			 FROM metric_snapshots m
			 JOIN publications p ON m.publication_id = p.id
			 JOIN content_items c ON p.content_id = c.id
			 WHERE c.business_unit_id = 'MAYURIX'
			 ORDER BY m.fetched_at_utc DESC LIMIT 20`
		)
		.all<Record<string, unknown>>();

	let totalViews = 0;
	let totalWatchTimeSec = 0;
	let retentionSum = 0;
	const recentSnapshots = (mayurixSnaps.results || []).map((r) => {
		const parsed = JSON.parse(String(r.metrics_json || '{}')) as Record<string, number>;
		const views = Number(parsed.views || 0);
		const watchTimeSec = Number(parsed.watchTimeSec || 0);
		const retentionPct = Number(parsed.retentionPct || 0);
		totalViews += views;
		totalWatchTimeSec += watchTimeSec;
		retentionSum += retentionPct;
		return {
			id: r.id,
			publicationId: r.publication_id,
			contentTitle: r.content_title,
			publicationStatus: r.publication_status,
			observedOrEstimated: r.observed_or_estimated,
			views,
			watchTimeSec,
			retentionPct,
			sourceRef: r.source_ref,
			fetchedAtUtc: r.fetched_at_utc,
		};
	});

	const pubCountsRes = await db
		.prepare(
			`SELECT p.status, COUNT(*) AS cnt
			 FROM publications p
			 JOIN content_items c ON p.content_id = c.id
			 WHERE c.business_unit_id = 'MAYURIX'
			 GROUP BY p.status`
		)
		.all<{ status: string; cnt: number }>();
	const distributionCounts: Record<string, number> = {};
	for (const row of pubCountsRes.results || []) {
		distributionCounts[String(row.status)] = Number(row.cnt || 0);
	}

	const skEntriesRes = await db
		.prepare(
			`SELECT id, merchant_platform, source_mode, sub_id, clicks, conversions,
			        commission_myr_sen, commission_status, observed_or_estimated, source_ref, created_at_utc
			 FROM affiliate_analytics_entries
			 WHERE business_unit_id = 'SKANDORA'
			 ORDER BY created_at_utc DESC LIMIT 50`
		)
		.all<Record<string, unknown>>();

	let totalClicks = 0;
	let totalConversions = 0;
	let pendingCommissionMyrSen = 0;
	let confirmedCommissionMyrSen = 0;
	const byMerchantPlatform: Record<string, { clicks: number; conversions: number; commissionMyrSen: number }> = {};

	for (const r of skEntriesRes.results || []) {
		const clicks = Number(r.clicks || 0);
		const conversions = Number(r.conversions || 0);
		const commSen = Number(r.commission_myr_sen || 0);
		const mp = String(r.merchant_platform || 'unknown');
		totalClicks += clicks;
		totalConversions += conversions;
		if (r.commission_status === 'confirmed') confirmedCommissionMyrSen += commSen;
		else if (r.commission_status === 'pending') pendingCommissionMyrSen += commSen;

		if (!byMerchantPlatform[mp]) byMerchantPlatform[mp] = { clicks: 0, conversions: 0, commissionMyrSen: 0 };
		byMerchantPlatform[mp].clicks += clicks;
		byMerchantPlatform[mp].conversions += conversions;
		byMerchantPlatform[mp].commissionMyrSen += commSen;
	}

	const checkpointsRes = await db
		.prepare('SELECT id, stage, business_unit_id, integration_key, status, notes, updated_at_utc FROM external_integration_checkpoints ORDER BY stage ASC')
		.all<Record<string, unknown>>();

	return {
		mayurix: {
			totalSnapshots: recentSnapshots.length,
			totalViews,
			totalWatchTimeSec,
			avgRetentionPct: recentSnapshots.length > 0 ? Number((retentionSum / recentSnapshots.length).toFixed(2)) : 0,
			distributionCounts,
			recentSnapshots,
		},
		skandora: {
			totalEntries: (skEntriesRes.results || []).length,
			totalClicks,
			totalConversions,
			pendingCommissionMyrSen,
			confirmedCommissionMyrSen,
			byMerchantPlatform,
			recentEntries: skEntriesRes.results || [],
		},
		integrationCheckpoints: checkpointsRes.results || [],
	};
}
