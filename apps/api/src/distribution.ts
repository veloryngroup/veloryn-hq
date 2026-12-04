import { type D1Database, getEmergencyControlsFromD1, prepareAuditEventStatement } from './db.js';
import { verifyContentApprovalIntegrityInD1 } from './media_engine.js';
import {
	getContentItemsFromD1,
	getProductDossiersFromD1,
	getRightsManifestsFromD1,
	validateRightsAndProvenance,
} from './media_pipelines.js';

export interface AffiliateLinkRecord {
	id: string;
	businessUnitId: 'SKANDORA';
	productDossierId: string;
	programType: string;
	destinationUrl: string;
	disclosureRequired: boolean;
	disclosureText: string;
	status: 'prepared' | 'verified' | 'revoked';
	createdByAgentId: string;
	createdAtUtc: string;
	updatedAtUtc: string;
}

export interface DistributionPackageRecord {
	id: string;
	businessUnitId: 'MAYURIX' | 'SKANDORA';
	contentId: string;
	approvalId: string;
	packageDigest: string;
	renditionSha256: string;
	captionSha256: string;
	preparedByAgentId: string;
	targetChannelType: string;
	affiliateLinkRef: string | null;
	disclosureText: string | null;
	distributionManifest: Record<string, unknown>;
	idempotencyKey: string;
	status: 'prepared' | 'blocked_kill_switch' | 'invalidated_hash_mismatch' | 'cancelled';
	createdAtUtc: string;
	updatedAtUtc: string;
}

export interface NotificationRecord {
	id: string;
	notificationType: string;
	dedupKey: string;
	recipientRef: string;
	status: string;
	sentAtUtc: string | null;
	receiptId: string | null;
	relatedIncidentId: string | null;
	createdAtUtc: string;
}

async function sha256Hex(input: string): Promise<string> {
	const data = new TextEncoder().encode(input);
	const hashBuf = await crypto.subtle.digest('SHA-256', data);
	return Array.from(new Uint8Array(hashBuf))
		.map((b) => b.toString(16).padStart(2, '0'))
		.join('');
}

async function getLastEventDigest(db: D1Database): Promise<string> {
	const lastEvent = await db
		.prepare('SELECT event_digest FROM event_log ORDER BY rowid DESC LIMIT 1')
		.first<{ event_digest: string }>();
	return lastEvent?.event_digest || 'GENESIS_DIGEST_VELORYN_G1_ACCEPTED';
}

/**
 * Internal notification dispatcher with strict dedup_key enforcement.
 * G5.1 boundary: queues internal notifications in D1 only (zero external email/webhook calls).
 */
export async function dispatchInternalNotificationInD1(
	db: D1Database,
	params: {
		notificationType: string;
		dedupKey: string;
		recipientRef: string;
		businessUnitId?: 'HQ' | 'MAYURIX' | 'SKANDORA';
		actorId?: string;
		relatedIncidentId?: string;
		payload?: Record<string, unknown>;
	}
): Promise<{
	created: boolean;
	deduplicated: boolean;
	notificationId: string;
	dedupKey: string;
}> {
	const dedupKey = params.dedupKey.trim();
	if (!dedupKey) {
		throw new Error('NOTIFICATION_DEDUP_KEY_REQUIRED');
	}

	const existing = await db
		.prepare('SELECT id FROM notifications WHERE dedup_key = ? LIMIT 1')
		.bind(dedupKey)
		.first<{ id: string }>();
	if (existing) {
		return {
			created: false,
			deduplicated: true,
			notificationId: existing.id,
			dedupKey,
		};
	}

	const now = new Date().toISOString();
	const notificationId = `NTF-${Date.now()}-${Math.random().toString(36).substring(2, 6).toUpperCase()}`;

	const insertRes = await db
		.prepare(
			`INSERT OR IGNORE INTO notifications (
				id, notification_type, dedup_key, recipient_ref, status,
				sent_at_utc, receipt_id, related_incident_id, created_at_utc
			) VALUES (?, ?, ?, ?, 'queued_internal', NULL, NULL, ?, ?)`
		)
		.bind(
			notificationId,
			params.notificationType,
			dedupKey,
			params.recipientRef,
			params.relatedIncidentId || null,
			now
		)
		.run();

	if (!insertRes.meta?.changes || insertRes.meta.changes === 0) {
		const raceRow = await db
			.prepare('SELECT id FROM notifications WHERE dedup_key = ? LIMIT 1')
			.bind(dedupKey)
			.first<{ id: string }>();
		return {
			created: false,
			deduplicated: true,
			notificationId: raceRow?.id || notificationId,
			dedupKey,
		};
	}

	const prevDigest = await getLastEventDigest(db);
	const { statement: auditStmt } = await prepareAuditEventStatement(
		db,
		{
			eventType: 'system.g5.notification_queued',
			actorType: 'agent',
			actorId: params.actorId || 'AG-DIST-001',
			businessUnitId: params.businessUnitId || 'HQ',
			correlationId: `CORR-${notificationId}`,
			payload: {
				notificationId,
				notificationType: params.notificationType,
				dedupKey,
				recipientRef: params.recipientRef,
				...(params.payload || {}),
			},
			outcome: 'success',
		},
		prevDigest
	);
	await auditStmt.run();

	return {
		created: true,
		deduplicated: false,
		notificationId,
		dedupKey,
	};
}

/**
 * Skandora Picks affiliate-link preparation structure (platform-agnostic, zero external API calls).
 */
export async function prepareAffiliateLinkInD1(
	db: D1Database,
	params: {
		businessUnitId?: string;
		productDossierId: string;
		destinationUrl: string;
		disclosureText: string;
		programType?: string;
		actorId?: string;
	}
): Promise<{
	success: boolean;
	affiliateLinkId?: string;
	error?: string;
}> {
	if (params.businessUnitId && params.businessUnitId !== 'SKANDORA') {
		return { success: false, error: `BUSINESS_UNIT_ISOLATION_VIOLATION: Affiliate links are scoped to SKANDORA, got ${params.businessUnitId}.` };
	}
	const dossiers = await getProductDossiersFromD1(db);
	const dossier = dossiers.find((d) => d.id === params.productDossierId);
	if (!dossier) {
		return { success: false, error: `PRODUCT_DOSSIER_NOT_FOUND: ${params.productDossierId}` };
	}
	if (dossier.businessUnitId !== 'SKANDORA') {
		return { success: false, error: 'BUSINESS_UNIT_ISOLATION_VIOLATION: Affiliate links are scoped to SKANDORA.' };
	}
	if (dossier.rightsStatus !== 'verified') {
		return { success: false, error: `DOSSIER_RIGHTS_UNVERIFIED: ${dossier.rightsStatus}` };
	}
	const url = (params.destinationUrl || '').trim();
	if (!/^https:\/\/.+/i.test(url)) {
		return { success: false, error: 'INVALID_AFFILIATE_DESTINATION_URL: Must be a valid https:// URL.' };
	}
	const disclosure = (params.disclosureText || '').trim();
	if (disclosure.length < 10) {
		return { success: false, error: 'MISSING_AFFILIATE_DISCLOSURE: Mandatory disclosure text required.' };
	}

	const now = new Date().toISOString();
	const affiliateLinkId = `AFF-LINK-${Date.now()}-${Math.random().toString(36).substring(2, 6).toUpperCase()}`;

	await db
		.prepare(
			`INSERT INTO affiliate_links (
				id, business_unit_id, product_dossier_id, program_type, destination_url,
				disclosure_required, disclosure_text, status, created_by_agent_id,
				created_at_utc, updated_at_utc
			) VALUES (?, 'SKANDORA', ?, ?, ?, 1, ?, 'prepared', 'AG-AFF-001', ?, ?)`
		)
		.bind(
			affiliateLinkId,
			dossier.id,
			params.programType || 'platform_agnostic_verified_link',
			url,
			disclosure,
			now,
			now
		)
		.run();

	const prevDigest = await getLastEventDigest(db);
	const { statement: auditStmt } = await prepareAuditEventStatement(
		db,
		{
			eventType: 'affiliate.g5.link_prepared',
			actorType: 'agent',
			actorId: params.actorId || 'AG-AFF-001',
			businessUnitId: 'SKANDORA',
			correlationId: `CORR-${affiliateLinkId}`,
			payload: { affiliateLinkId, productDossierId: dossier.id },
			outcome: 'success',
		},
		prevDigest
	);
	await auditStmt.run();

	return { success: true, affiliateLinkId };
}

/**
 * AG-DIST-001 Internal Distribution Preparation Service.
 * Enforces ALL mandatory G5.1 gates fail-closed:
 * - Publishing kill switch (emergency_controls.pause_publishing_active || kill_switch_active)
 * - Cross-business-unit isolation
 * - content_items.status === 'ready_to_publish' & qa_state === 'passed'
 * - Valid rights_manifest
 * - Valid Founder hash-bound approval & intact package digest
 * - Idempotent distribution_packages creation + deduplicated internal notification + event_log
 */
export async function prepareDistributionPackageInD1(
	db: D1Database,
	params: {
		contentId: string;
		businessUnitId: 'MAYURIX' | 'SKANDORA';
		targetChannelType?: string;
		affiliateLinkId?: string;
		taskId?: string;
		idempotencyKey?: string;
		actorId?: string;
	}
): Promise<{
	success: boolean;
	distributionPackageId?: string;
	idempotencyKey?: string;
	idempotentReplay?: boolean;
	notificationId?: string;
	status?: string;
	error?: string;
}> {
	const emergency = await getEmergencyControlsFromD1(db);
	if (emergency.killSwitchActive || emergency.pausePublishingActive) {
		const prevDigest = await getLastEventDigest(db);
		const { statement: blockAudit } = await prepareAuditEventStatement(
			db,
			{
				eventType: 'media.g5.distribution_blocked_kill_switch',
				actorType: 'agent',
				actorId: params.actorId || 'AG-DIST-001',
				businessUnitId: params.businessUnitId,
				taskId: params.taskId,
				correlationId: `CORR-${params.contentId}`,
				payload: {
					contentId: params.contentId,
					killSwitchActive: emergency.killSwitchActive,
					pausePublishingActive: emergency.pausePublishingActive,
				},
				outcome: 'blocked',
			},
			prevDigest
		);
		await blockAudit.run();
		return {
			success: false,
			status: 'blocked_kill_switch',
			error: 'PUBLISHING_KILL_SWITCH_ACTIVE: Distribution preparation halted by emergency controls.',
		};
	}

	const items = await getContentItemsFromD1(db);
	const item = items.find((c) => c.id === params.contentId);
	if (!item) {
		return { success: false, error: `CONTENT_ITEM_NOT_FOUND: ${params.contentId}` };
	}
	if (item.businessUnitId !== params.businessUnitId) {
		return {
			success: false,
			error: `BUSINESS_UNIT_ISOLATION_VIOLATION: Content ${item.id} belongs to ${item.businessUnitId}, not ${params.businessUnitId}.`,
		};
	}
	if (item.status !== 'ready_to_publish') {
		return {
			success: false,
			status: item.status,
			error: `CONTENT_NOT_READY_FOR_DISTRIBUTION: Status is "${item.status}", expected "ready_to_publish".`,
		};
	}
	if (item.qaState !== 'passed') {
		return {
			success: false,
			status: item.status,
			error: `QA_NOT_PASSED: qa_state is "${item.qaState}", expected "passed".`,
		};
	}

	const manifests = await getRightsManifestsFromD1(db);
	const manifest = item.rightsManifestRef
		? manifests.find((m) => m.id === item.rightsManifestRef)
		: null;
	const rightsCheck = validateRightsAndProvenance(manifest, item.businessUnitId);
	if (!rightsCheck.passed || !item.rightsManifestRef) {
		return {
			success: false,
			status: item.status,
			error: `RIGHTS_PRECONDITION_FAILED: ${rightsCheck.defects.join('; ')}`,
		};
	}

	// Verify Founder hash-bound approval and re-compute package digest against current content/media
	const integrity = await verifyContentApprovalIntegrityInD1(db, item.id);
	if (!integrity.valid || !integrity.approvalId || !integrity.packageDigest) {
		return {
			success: false,
			status: integrity.status,
			error: `APPROVAL_INTEGRITY_FAILED: ${integrity.reason || 'Approval missing or hash mismatch'}`,
		};
	}

	let affiliateLinkRef: string | null = null;
	let disclosureText: string | null = null;
	if (params.affiliateLinkId) {
		if (item.businessUnitId !== 'SKANDORA') {
			return {
				success: false,
				error: 'BUSINESS_UNIT_ISOLATION_VIOLATION: affiliateLinkId is only valid for SKANDORA.',
			};
		}
		const linkRow = await db
			.prepare(
				`SELECT id, business_unit_id, disclosure_required, disclosure_text, status
				 FROM affiliate_links WHERE id = ? LIMIT 1`
			)
			.bind(params.affiliateLinkId)
			.first<{
				id: string;
				business_unit_id: string;
				disclosure_required: number;
				disclosure_text: string;
				status: string;
			}>();
		if (linkRow?.business_unit_id !== 'SKANDORA' || linkRow.status === 'revoked') {
			return { success: false, error: `INVALID_AFFILIATE_LINK: ${params.affiliateLinkId}` };
		}
		if (linkRow.disclosure_required !== 1 || !linkRow.disclosure_text?.trim()) {
			return { success: false, error: 'MISSING_AFFILIATE_DISCLOSURE: Affiliate link lacks disclosure.' };
		}
		affiliateLinkRef = linkRow.id;
		disclosureText = linkRow.disclosure_text;
	}

	const targetChannelType = params.targetChannelType || 'platform_agnostic_draft';
	const idempotencyKey =
		params.idempotencyKey?.trim() ||
		`DIST-${await sha256Hex(`${item.id}|${integrity.approvalId}|${integrity.packageDigest}|${targetChannelType}`)}`;

	const existing = await db
		.prepare('SELECT id, status FROM distribution_packages WHERE idempotency_key = ? LIMIT 1')
		.bind(idempotencyKey)
		.first<{ id: string; status: string }>();
	if (existing) {
		return {
			success: true,
			distributionPackageId: existing.id,
			idempotencyKey,
			idempotentReplay: true,
			status: existing.status,
		};
	}

	const now = new Date().toISOString();
	const distributionPackageId = `DIST-${item.businessUnitId}-${Date.now()}-${Math.random().toString(36).substring(2, 6).toUpperCase()}`;
	const manifestJson = JSON.stringify({
		contentId: item.id,
		title: item.title,
		format: item.format,
		businessUnitId: item.businessUnitId,
		rightsManifestRef: item.rightsManifestRef,
		approvalId: integrity.approvalId,
		packageDigest: integrity.packageDigest,
		renditionSha256: item.masterSha256,
		captionSha256: item.captionSha256 || '',
		targetChannelType,
		affiliateLinkRef,
		disclosureText,
		taskId: params.taskId || null,
		publicPublishingEnabled: false,
	});

	await db
		.prepare(
			`INSERT INTO distribution_packages (
				id, business_unit_id, content_id, approval_id, package_digest,
				rendition_sha256, caption_sha256, prepared_by_agent_id, target_channel_type,
				affiliate_link_ref, disclosure_text, distribution_manifest_json,
				idempotency_key, status, created_at_utc, updated_at_utc
			) VALUES (?, ?, ?, ?, ?, ?, ?, 'AG-DIST-001', ?, ?, ?, ?, ?, 'prepared', ?, ?)`
		)
		.bind(
			distributionPackageId,
			item.businessUnitId,
			item.id,
			integrity.approvalId,
			integrity.packageDigest,
			item.masterSha256 || '',
			item.captionSha256 || '',
			targetChannelType,
			affiliateLinkRef,
			disclosureText,
			manifestJson,
			idempotencyKey,
			now,
			now
		)
		.run();

	const notifyRes = await dispatchInternalNotificationInD1(db, {
		notificationType: 'g5.distribution_prepared',
		dedupKey: `DIST-PREP:${idempotencyKey}`,
		recipientRef: 'founder',
		businessUnitId: item.businessUnitId,
		actorId: 'AG-DIST-001',
		payload: {
			distributionPackageId,
			contentId: item.id,
			approvalId: integrity.approvalId,
		},
	});

	const prevDigest = await getLastEventDigest(db);
	const { statement: auditStmt } = await prepareAuditEventStatement(
		db,
		{
			eventType: 'media.g5.distribution_prepared',
			actorType: 'agent',
			actorId: 'AG-DIST-001',
			businessUnitId: item.businessUnitId,
			taskId: params.taskId,
			approvalId: integrity.approvalId,
			correlationId: `CORR-${distributionPackageId}`,
			payload: {
				distributionPackageId,
				contentId: item.id,
				packageDigest: integrity.packageDigest,
				targetChannelType,
				notificationId: notifyRes.notificationId,
				publicPublishingEnabled: false,
			},
			outcome: 'success',
		},
		prevDigest
	);
	await auditStmt.run();

	return {
		success: true,
		distributionPackageId,
		idempotencyKey,
		idempotentReplay: false,
		notificationId: notifyRes.notificationId,
		status: 'prepared',
	};
}

export async function getDistributionPackagesFromD1(db: D1Database): Promise<DistributionPackageRecord[]> {
	const { results } = await db
		.prepare(
			`SELECT id, business_unit_id, content_id, approval_id, package_digest,
				rendition_sha256, caption_sha256, prepared_by_agent_id, target_channel_type,
				affiliate_link_ref, disclosure_text, distribution_manifest_json,
				idempotency_key, status, created_at_utc, updated_at_utc
			 FROM distribution_packages
			 ORDER BY created_at_utc DESC`
		)
		.all<Record<string, unknown>>();

	return (results || []).map((r) => ({
		id: String(r.id),
		businessUnitId: String(r.business_unit_id) as 'MAYURIX' | 'SKANDORA',
		contentId: String(r.content_id),
		approvalId: String(r.approval_id),
		packageDigest: String(r.package_digest),
		renditionSha256: String(r.rendition_sha256),
		captionSha256: String(r.caption_sha256),
		preparedByAgentId: String(r.prepared_by_agent_id),
		targetChannelType: String(r.target_channel_type),
		affiliateLinkRef: r.affiliate_link_ref ? String(r.affiliate_link_ref) : null,
		disclosureText: r.disclosure_text ? String(r.disclosure_text) : null,
		distributionManifest: (() => {
			try {
				return JSON.parse(String(r.distribution_manifest_json || '{}'));
			} catch {
				return {};
			}
		})(),
		idempotencyKey: String(r.idempotency_key),
		status: String(r.status) as DistributionPackageRecord['status'],
		createdAtUtc: String(r.created_at_utc),
		updatedAtUtc: String(r.updated_at_utc),
	}));
}

export async function getAffiliateLinksFromD1(db: D1Database): Promise<AffiliateLinkRecord[]> {
	const { results } = await db
		.prepare(
			`SELECT id, business_unit_id, product_dossier_id, program_type, destination_url,
				disclosure_required, disclosure_text, status, created_by_agent_id,
				created_at_utc, updated_at_utc
			 FROM affiliate_links
			 ORDER BY created_at_utc DESC`
		)
		.all<Record<string, unknown>>();

	return (results || []).map((r) => ({
		id: String(r.id),
		businessUnitId: 'SKANDORA',
		productDossierId: String(r.product_dossier_id),
		programType: String(r.program_type),
		destinationUrl: String(r.destination_url),
		disclosureRequired: Number(r.disclosure_required) === 1,
		disclosureText: String(r.disclosure_text),
		status: String(r.status) as AffiliateLinkRecord['status'],
		createdByAgentId: String(r.created_by_agent_id),
		createdAtUtc: String(r.created_at_utc),
		updatedAtUtc: String(r.updated_at_utc),
	}));
}

export async function getNotificationsFromD1(db: D1Database): Promise<NotificationRecord[]> {
	const { results } = await db
		.prepare(
			`SELECT id, notification_type, dedup_key, recipient_ref, status,
				sent_at_utc, receipt_id, related_incident_id, created_at_utc
			 FROM notifications
			 ORDER BY created_at_utc DESC
			 LIMIT 50`
		)
		.all<Record<string, unknown>>();

	return (results || []).map((r) => ({
		id: String(r.id),
		notificationType: String(r.notification_type),
		dedupKey: String(r.dedup_key),
		recipientRef: String(r.recipient_ref),
		status: String(r.status),
		sentAtUtc: r.sent_at_utc ? String(r.sent_at_utc) : null,
		receiptId: r.receipt_id ? String(r.receipt_id) : null,
		relatedIncidentId: r.related_incident_id ? String(r.related_incident_id) : null,
		createdAtUtc: String(r.created_at_utc),
	}));
}
