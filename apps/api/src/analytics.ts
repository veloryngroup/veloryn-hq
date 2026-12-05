/**
 * Stage G5.5: Normalized Analytics & Revenue Foundation (R2 Remediated)
 *
 * - MAYURIX: channel/content performance (views, watchTimeSec, retentionPct, distribution status)
 * - SKANDORA: affiliate clicks, conversions, commission_myr_sen, merchant/platform, SubID attribution
 * - R2-01: Independent BU ownership validation on optional socialAccountId, affiliateLinkId, contentId
 * - R2-02: Full-dataset SQL aggregation separated from bounded recent-history display
 * - R2-03: Dependency-free RFC-4180 CSV parser (quoted commas, escaped quotes, empty fields, CRLF)
 */

import { type D1Database, prepareAuditEventStatement } from './db.js';
import { sanitizeExternalAnalytics } from './external_sanitization.js';

export type MerchantPlatform = 'shopee_my' | 'lazada_my' | 'involve_asia' | 'tiktok_shop';
export type AnalyticsSourceMode = 'official_api' | 'verified_csv_import' | 'manual_entry';

function stripCsvFormulaPrefix(raw: string): string {
	const trimmed = raw.trim();
	return /^[=+\-@\t\r]/.test(trimmed) ? trimmed.replace(/^[=+\-@\t\r]+/, '') : trimmed;
}

/**
 * Dependency-free RFC-4180 CSV parser supporting quoted commas, escaped quotes (""),
 * empty quoted fields, and CRLF/LF line endings. Fails closed on unclosed quotes.
 */
export function parseCsvRecords(csvText: string): string[][] {
	const rows: string[][] = [];
	let currentRow: string[] = [];
	let currentField = '';
	let inQuotes = false;

	for (let i = 0; i < csvText.length; i++) {
		const ch = csvText[i] ?? '';
		if (inQuotes) {
			if (ch === '"') {
				if (csvText[i + 1] === '"') {
					currentField += '"';
					i++;
				} else {
					inQuotes = false;
				}
			} else {
				currentField += ch;
			}
		} else if (ch === '"') {
			inQuotes = true;
		} else if (ch === ',') {
			currentRow.push(currentField);
			currentField = '';
		} else if (ch === '\r' || ch === '\n') {
			if (ch === '\r' && csvText[i + 1] === '\n') i++;
			currentRow.push(currentField);
			currentField = '';
			if (currentRow.some((cell) => cell.length > 0)) {
				rows.push(currentRow);
			}
			currentRow = [];
		} else {
			currentField += ch;
		}
	}

	if (inQuotes) {
		throw new Error('INVALID_CSV: Unclosed quoted field.');
	}
	if (currentField.length > 0 || currentRow.length > 0) {
		currentRow.push(currentField);
		if (currentRow.some((cell) => cell.length > 0)) {
			rows.push(currentRow);
		}
	}
	return rows;
}

async function verifySkandoraEntityOwnership(
	db: D1Database,
	table: 'social_accounts' | 'affiliate_links' | 'content_items',
	id: string,
	notFoundCode: string,
	label: string
): Promise<{ valid: true } | { valid: false; httpStatus: number; error: string }> {
	const row = await db
		.prepare(`SELECT id, business_unit_id FROM ${table} WHERE id = ? LIMIT 1`)
		.bind(id)
		.first<{ id: string; business_unit_id: string }>();
	if (!row) {
		return { valid: false, httpStatus: 404, error: `${notFoundCode}: ${id}` };
	}
	if (row.business_unit_id !== 'SKANDORA') {
		return {
			valid: false,
			httpStatus: 403,
			error: `BUSINESS_UNIT_ISOLATION_VIOLATION: ${label} ${id} belongs to ${row.business_unit_id}, expected SKANDORA.`,
		};
	}
	return { valid: true };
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

	// R2-01: Independently verify optional referenced entities belong to SKANDORA
	if (params.socialAccountId) {
		const chk = await verifySkandoraEntityOwnership(
			db,
			'social_accounts',
			params.socialAccountId,
			'SOCIAL_ACCOUNT_NOT_FOUND',
			'socialAccountId'
		);
		if (!chk.valid) return { success: false, httpStatus: chk.httpStatus, error: chk.error };
	}
	if (params.affiliateLinkId) {
		const chk = await verifySkandoraEntityOwnership(
			db,
			'affiliate_links',
			params.affiliateLinkId,
			'AFFILIATE_LINK_NOT_FOUND',
			'affiliateLinkId'
		);
		if (!chk.valid) return { success: false, httpStatus: chk.httpStatus, error: chk.error };
	}
	if (params.contentId) {
		const chk = await verifySkandoraEntityOwnership(
			db,
			'content_items',
			params.contentId,
			'CONTENT_NOT_FOUND',
			'contentId'
		);
		if (!chk.valid) return { success: false, httpStatus: chk.httpStatus, error: chk.error };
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

	let rows: string[][];
	try {
		rows = parseCsvRecords(params.csvText);
	} catch (err) {
		return { success: false, httpStatus: 400, error: (err as Error).message };
	}

	if (rows.length < 2) {
		return { success: false, httpStatus: 400, error: 'INVALID_CSV: Expected header row + at least 1 data row.' };
	}

	const headerRow = rows[0];
	if (!headerRow) {
		return { success: false, httpStatus: 400, error: 'INVALID_CSV: Missing header row.' };
	}
	const headerCols = headerRow.map((h) => stripCsvFormulaPrefix(h).toLowerCase());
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
	for (let i = 1; i < rows.length; i++) {
		const cols = rows[i];
		if (!cols) continue;
		const clicks = Number(stripCsvFormulaPrefix(cols[idxClicks] ?? ''));
		const conversions = Number(stripCsvFormulaPrefix(cols[idxConv] ?? ''));
		const commissionMyrSen = Number(stripCsvFormulaPrefix(cols[idxCommSen] ?? ''));
		const rawStatus = idxStatus >= 0 ? stripCsvFormulaPrefix(cols[idxStatus] ?? 'pending') : 'pending';
		const commissionStatus: 'pending' | 'confirmed' | 'rejected' =
			rawStatus === 'confirmed' || rawStatus === 'rejected' ? rawStatus : 'pending';

		const res = await ingestAffiliateAnalyticsInD1(db, {
			businessUnitId: 'SKANDORA',
			merchantPlatform: params.merchantPlatform,
			sourceMode: 'verified_csv_import',
			subId: idxSubId >= 0 ? cols[idxSubId] : undefined,
			windowStartUtc: idxStart >= 0 && cols[idxStart] ? stripCsvFormulaPrefix(cols[idxStart] ?? '') : fallbackDate,
			windowEndUtc: idxEnd >= 0 && cols[idxEnd] ? stripCsvFormulaPrefix(cols[idxEnd] ?? '') : fallbackDate,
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
	// R2-02: Full-dataset SQL aggregation for MAYURIX totals (independent of LIMIT 20 display)
	const mayurixAgg = await db
		.prepare(
			`SELECT COUNT(*) AS total_snapshots,
			        COALESCE(SUM(CAST(json_extract(m.metrics_json, '$.views') AS INTEGER)), 0) AS total_views,
			        COALESCE(SUM(CAST(json_extract(m.metrics_json, '$.watchTimeSec') AS INTEGER)), 0) AS total_watch_time_sec,
			        COALESCE(AVG(CAST(json_extract(m.metrics_json, '$.retentionPct') AS REAL)), 0) AS avg_retention_pct
			 FROM metric_snapshots m
			 JOIN publications p ON m.publication_id = p.id
			 JOIN content_items c ON p.content_id = c.id
			 WHERE c.business_unit_id = 'MAYURIX'`
		)
		.first<{
			total_snapshots: number;
			total_views: number;
			total_watch_time_sec: number;
			avg_retention_pct: number;
		}>();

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

	const recentSnapshots = (mayurixSnaps.results || []).map((r) => {
		const parsed = JSON.parse(String(r.metrics_json || '{}')) as Record<string, number>;
		return {
			id: r.id,
			publicationId: r.publication_id,
			contentTitle: r.content_title,
			publicationStatus: r.publication_status,
			observedOrEstimated: r.observed_or_estimated,
			views: Number(parsed.views || 0),
			watchTimeSec: Number(parsed.watchTimeSec || 0),
			retentionPct: Number(parsed.retentionPct || 0),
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

	// R2-02: Full-dataset SQL aggregation for SKANDORA totals (independent of LIMIT 50 display)
	const skAggRes = await db
		.prepare(
			`SELECT merchant_platform,
			        commission_status,
			        COUNT(*) AS entry_count,
			        COALESCE(SUM(clicks), 0) AS sum_clicks,
			        COALESCE(SUM(conversions), 0) AS sum_conversions,
			        COALESCE(SUM(commission_myr_sen), 0) AS sum_commission_myr_sen
			 FROM affiliate_analytics_entries
			 WHERE business_unit_id = 'SKANDORA'
			 GROUP BY merchant_platform, commission_status`
		)
		.all<{
			merchant_platform: string;
			commission_status: string;
			entry_count: number;
			sum_clicks: number;
			sum_conversions: number;
			sum_commission_myr_sen: number;
		}>();

	let totalEntries = 0;
	let totalClicks = 0;
	let totalConversions = 0;
	let pendingCommissionMyrSen = 0;
	let confirmedCommissionMyrSen = 0;
	const byMerchantPlatform: Record<string, { clicks: number; conversions: number; commissionMyrSen: number }> = {};

	for (const row of skAggRes.results || []) {
		const count = Number(row.entry_count || 0);
		const clicks = Number(row.sum_clicks || 0);
		const conversions = Number(row.sum_conversions || 0);
		const commSen = Number(row.sum_commission_myr_sen || 0);
		const mp = String(row.merchant_platform || 'unknown');
		totalEntries += count;
		totalClicks += clicks;
		totalConversions += conversions;
		if (row.commission_status === 'confirmed') confirmedCommissionMyrSen += commSen;
		else if (row.commission_status === 'pending') pendingCommissionMyrSen += commSen;

		if (!byMerchantPlatform[mp]) byMerchantPlatform[mp] = { clicks: 0, conversions: 0, commissionMyrSen: 0 };
		byMerchantPlatform[mp].clicks += clicks;
		byMerchantPlatform[mp].conversions += conversions;
		byMerchantPlatform[mp].commissionMyrSen += commSen;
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

	const checkpointsRes = await db
		.prepare('SELECT id, stage, business_unit_id, integration_key, status, notes, updated_at_utc FROM external_integration_checkpoints ORDER BY stage ASC')
		.all<Record<string, unknown>>();

	return {
		mayurix: {
			totalSnapshots: Number(mayurixAgg?.total_snapshots || 0),
			totalViews: Number(mayurixAgg?.total_views || 0),
			totalWatchTimeSec: Number(mayurixAgg?.total_watch_time_sec || 0),
			avgRetentionPct: Number(Number(mayurixAgg?.avg_retention_pct || 0).toFixed(2)),
			distributionCounts,
			recentSnapshots,
		},
		skandora: {
			totalEntries,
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
