/**
 * Veloryn Group - Stage G4.2 Domain Pipelines & Claim / Rights / QA Gates
 *
 * Implements operational pre-render pipelines for:
 * - Business Unit A (MAYURIX): Trend brief -> Story & Series Bible continuity -> Cultural/Historical check -> Shot-plan prep -> AG-QA-001 Gate
 * - Business Unit B (SKANDORA): Product dossier -> Listing/Source evidence -> Factual claims table -> Script & disclosure prep -> AG-QA-001 Gate
 *
 * Invariants:
 * - Zero FFmpeg/media rendering in G4.2 (deferred to G4.3)
 * - RM0.00 external spend, paid APIs disabled, public publishing disabled
 * - Fail-closed Rights & Provenance validation
 * - Independent AG-QA-001 gate routes failures to `in_review` + `approvals`
 */

import { type D1Database, prepareAuditEventStatement } from './db.js';
import { getPromptTemplateFromD1 } from './prompts.js';
import { validateAgentInput } from './security.js';
import { WORKFORCE_ROSTER } from './workforce.js';

export interface SeriesBibleRecord {
	id: string;
	businessUnitId: 'MAYURIX';
	title: string;
	category: 'FRUIT_HUMAN' | 'ANIMAL_HUMAN' | 'REALISTIC_HUMAN' | 'FOLKLORE_FANTASY';
	logline: string;
	worldRules: Record<string, unknown>;
	characterBible: Array<{ name: string; role: string; visualTraits: string; voiceTone?: string }>;
	episodeTimeline: Array<{ episodeNumber: number; title: string; summary: string }>;
	inventedVsFactual: { creativeElements: string[]; factualReferences: string[] };
	status: 'draft' | 'active' | 'archived';
	createdByAgentId: string;
	createdAtUtc: string;
	updatedAtUtc: string;
}

export interface ProductClaimEntry {
	claimText: string;
	claimType: 'verified_spec' | 'seller_claim';
	evidenceRef: string;
}

export interface ProductDossierRecord {
	id: string;
	businessUnitId: 'SKANDORA';
	category: 'desk_tech' | 'home_kitchen' | 'travel_convenience';
	productName: string;
	listingId: string;
	listingUrl: string;
	sellerRef: string;
	priceSnapshotMyrSen: number;
	commissionRateBps: number;
	snapshotAtUtc: string;
	risksAndRefunds: Record<string, unknown>;
	claimsManifest: ProductClaimEntry[];
	rightsStatus: 'pending' | 'verified' | 'rejected';
	verifiedByAgentId: string | null;
	createdAtUtc: string;
	updatedAtUtc: string;
}

export interface RightsManifestRecord {
	id: string;
	businessUnitId: 'HQ' | 'MAYURIX' | 'SKANDORA';
	subjectType: 'media_asset' | 'content_item' | 'audio_track' | 'product_media';
	licenseType: string;
	sourceUrl: string;
	authorOrLicensor: string;
	commercialUseAllowed: boolean;
	modelTermsRef?: string | null;
	attributionText?: string | null;
	publicDomainJurisdiction?: string | null;
	sha256Digest: string;
	verificationStatus: 'pending' | 'verified' | 'rejected';
	verifiedByAgentId?: string | null;
	createdAtUtc: string;
	updatedAtUtc: string;
}

export interface ContentItemRecord {
	id: string;
	businessUnitId: 'MAYURIX' | 'SKANDORA';
	format: string;
	title: string;
	status: string;
	seriesId: string | null;
	scriptRef: string | null;
	rightsManifestRef: string | null;
	claimsManifestRef: string | null;
	masterR2Key: string | null;
	masterSha256: string | null;
	captionSha256: string | null;
	qaState: string;
	approvalId: string | null;
	createdAtUtc: string;
	updatedAtUtc: string;
}

export interface GateValidationResult {
	passed: boolean;
	defects: string[];
}

export function validateRightsAndProvenance(
	manifest: RightsManifestRecord | null | undefined,
	expectedBusinessUnit?: 'MAYURIX' | 'SKANDORA'
): GateValidationResult {
	const defects: string[] = [];
	if (!manifest) {
		return { passed: false, defects: ['MISSING_RIGHTS_MANIFEST: No rights_manifest record supplied.'] };
	}
	if (expectedBusinessUnit && manifest.businessUnitId !== expectedBusinessUnit) {
		defects.push(`BUSINESS_UNIT_ISOLATION_VIOLATION: Rights manifest belongs to ${manifest.businessUnitId}, expected ${expectedBusinessUnit}.`);
	}
	if (!manifest.commercialUseAllowed) {
		defects.push('COMMERCIAL_USE_NOT_ALLOWED: commercial_use_allowed must be true (1).');
	}
	if (manifest.verificationStatus !== 'verified') {
		defects.push(`RIGHTS_UNVERIFIED: verification_status is "${manifest.verificationStatus}", must be "verified".`);
	}
	const url = (manifest.sourceUrl || '').trim();
	const isValidSourceUrl = /^https:\/\/.+/i.test(url) || /^founder:\/\/original\/.+/i.test(url);
	if (!isValidSourceUrl) {
		defects.push(`INVALID_PROVENANCE_SOURCE_URL: source_url "${url || 'empty'}" must be a valid https:// or founder://original/ reference.`);
	}
	if (!manifest.licenseType || manifest.licenseType.trim().length < 2) {
		defects.push('INVALID_PROVENANCE_LICENSE: license_type is missing.');
	}
	if (!manifest.authorOrLicensor || manifest.authorOrLicensor.trim().length < 2) {
		defects.push('INVALID_PROVENANCE_AUTHOR: author_or_licensor is missing.');
	}
	if (!manifest.sha256Digest || manifest.sha256Digest.trim().length < 16 || /placeholder|tbd|todo/i.test(manifest.sha256Digest)) {
		defects.push('INVALID_PROVENANCE_DIGEST: sha256_digest is missing or placeholder.');
	}
	return { passed: defects.length === 0, defects };
}

export function validateMayurixContinuityAndCulturalGrounding(
	bible: SeriesBibleRecord | null | undefined,
	scriptPayload: {
		title?: string;
		characters?: Array<{ name?: string; role?: string; description?: string }>;
		scenes?: Array<{ scene?: number; narration?: string; visualAction?: string; cameraDirection?: string; durationSec?: number }>;
		factualClaims?: Array<{ claim: string; sourceRef?: string }>;
		sourcesAndGrounding?: { status?: string; evidenceUsed?: string[] };
	}
): GateValidationResult {
	const defects: string[] = [];
	if (!bible) {
		return { passed: false, defects: ['MISSING_SERIES_BIBLE: Mayurix production requires an active series_bible.'] };
	}
	if (bible.businessUnitId !== 'MAYURIX') {
		defects.push(`BUSINESS_UNIT_ISOLATION_VIOLATION: Series bible ${bible.id} is not scoped to MAYURIX.`);
	}
	if (bible.status !== 'active') {
		defects.push(`SERIES_BIBLE_INACTIVE: Series bible ${bible.id} status is "${bible.status}".`);
	}

	// Character & World Continuity check
	const canonicalNames = new Set(bible.characterBible.map((c) => c.name.trim().toLowerCase()));
	const scriptChars = Array.isArray(scriptPayload.characters) ? scriptPayload.characters : [];
	if (scriptChars.length === 0) {
		defects.push('CONTINUITY_MISSING_CHARACTERS: Script contains no characters aligned to series bible.');
	} else {
		const matchedBibleChar = scriptChars.some((sc) =>
			canonicalNames.has(String(sc.name || '').trim().toLowerCase())
		);
		if (!matchedBibleChar && canonicalNames.size > 0) {
			defects.push(`CONTINUITY_CHARACTER_DRIFT: None of the script characters match canonical series bible cast (${Array.from(canonicalNames).join(', ')}).`);
		}
	}

	if (!Array.isArray(scriptPayload.scenes) || scriptPayload.scenes.length === 0) {
		defects.push('SCRIPT_MISSING_SCENES: Mayurix script preparation requires structured scenes.');
	}

	// Separation of creative fiction vs factual/historical/cultural claims
	const factualClaims = Array.isArray(scriptPayload.factualClaims) ? scriptPayload.factualClaims : [];
	for (const fc of factualClaims) {
		if (!fc.sourceRef || fc.sourceRef.trim().length < 6 || /unverified|tbd|none/i.test(fc.sourceRef)) {
			defects.push(`UNVERIFIED_CULTURAL_OR_HISTORICAL_CLAIM: Factual claim "${fc.claim}" lacks a verified primary/authoritative sourceRef.`);
		}
	}

	// Also scan script text for ungrounded real-world historical assertions when not backed by evidenceUsed
	const combinedText = JSON.stringify(scriptPayload);
	const realHistoricalPattern = /\b(Sang Nila Utama|Hang Tuah|Sejarah Melayu|Melaka Sultanate|historically proven|documented fact|century\s+BCE|century\s+CE)\b/i;
	const hasEvidence = Array.isArray(scriptPayload.sourcesAndGrounding?.evidenceUsed) && scriptPayload.sourcesAndGrounding.evidenceUsed.length > 0 && scriptPayload.sourcesAndGrounding?.status !== 'ungrounded_hypothesis';
	if (realHistoricalPattern.test(combinedText) && !hasEvidence && factualClaims.length === 0) {
		defects.push('UNVERIFIED_CULTURAL_OR_HISTORICAL_CLAIM: Script references real historical/cultural assertions without verified source grounding.');
	}

	return { passed: defects.length === 0, defects };
}

export function validateSkandoraClaimsAndCompliance(
	dossier: ProductDossierRecord | null | undefined,
	scriptPayload: {
		listingId?: string;
		affiliateDisclosure?: string;
		scriptText?: string;
		scenes?: Array<{ scene?: number; narration?: string; visualAction?: string }>;
		claims?: Array<{ claimText: string; evidenceRef?: string }>;
	}
): GateValidationResult {
	const defects: string[] = [];
	if (!dossier) {
		return { passed: false, defects: ['MISSING_PRODUCT_DOSSIER: Skandora production requires a verified product_dossier.'] };
	}
	if (dossier.businessUnitId !== 'SKANDORA') {
		defects.push(`BUSINESS_UNIT_ISOLATION_VIOLATION: Product dossier ${dossier.id} is not scoped to SKANDORA.`);
	}
	if (!dossier.listingId || !/^https:\/\/.+/i.test(dossier.listingUrl) || !dossier.sellerRef) {
		defects.push('MISSING_LISTING_PROVENANCE: Dossier requires listing_id, valid https:// listing_url, and seller_ref.');
	}
	if (scriptPayload.listingId && scriptPayload.listingId !== dossier.listingId) {
		defects.push(`LISTING_ID_MISMATCH: Script listingId "${scriptPayload.listingId}" does not match dossier "${dossier.listingId}".`);
	}

	// Validate factual claims table in dossier & script
	if (!Array.isArray(dossier.claimsManifest) || dossier.claimsManifest.length === 0) {
		defects.push('MISSING_FACTUAL_CLAIMS_TABLE: Product dossier must include at least one traceable factual claim.');
	} else {
		for (const claim of dossier.claimsManifest) {
			if (!claim.evidenceRef || claim.evidenceRef.trim().length < 6 || /tbd|none|unverified/i.test(claim.evidenceRef)) {
				defects.push(`UNTRACED_PRODUCT_CLAIM: Claim "${claim.claimText}" lacks traceable evidenceRef.`);
			}
		}
	}

	const scriptClaims = Array.isArray(scriptPayload.claims) ? scriptPayload.claims : [];
	for (const sc of scriptClaims) {
		if (!sc.evidenceRef || sc.evidenceRef.trim().length < 6 || /tbd|none|unverified/i.test(sc.evidenceRef)) {
			defects.push(`UNTRACED_SCRIPT_PRODUCT_CLAIM: Script claim "${sc.claimText}" lacks traceable evidenceRef.`);
		}
	}

	// Block fabricated usage experiences, fake demos, unsupported benefits, deceptive scarcity
	const fullScriptStr = `${scriptPayload.scriptText || ''} ${JSON.stringify(scriptPayload.scenes || [])}`;
	const fabricatedExperiencePatterns: Array<{ regex: RegExp; code: string }> = [
		{
			regex: /\b(i bought|i purchased|i personally used|i tested this|after using this for \d+|my unboxing|in my hands-on test|we bought and tested)\b/i,
			code: 'FABRICATED_USAGE_EXPERIENCE: Script claims personal purchase/usage/testing without Founder verification.'
		},
		{
			regex: /\b(100% guaranteed|miracle cure|clinically proven to cure|melts fat|reverses aging|never breaks)\b/i,
			code: 'UNSUPPORTED_PRODUCT_BENEFIT: Script contains exaggerated or prohibited health/miracle/guarantee claims.'
		},
		{
			regex: /\b(only \d+ left in stock|offer expires in \d+ minutes|last chance ever|act now or lose)\b/i,
			code: 'DECEPTIVE_SCARCITY_CTA: Script contains manipulative or unverified scarcity claims.'
		}
	];
	for (const { regex, code } of fabricatedExperiencePatterns) {
		if (regex.test(fullScriptStr)) {
			defects.push(code);
		}
	}

	// Require affiliate disclosure readiness
	const disclosureText = `${scriptPayload.affiliateDisclosure || ''} ${fullScriptStr}`;
	if (!/\b(affiliate|commission|#ad|paid link|sponsored|disclosure)\b/i.test(disclosureText)) {
		defects.push('MISSING_AFFILIATE_DISCLOSURE: Script/metadata lacks required affiliate/commission disclosure readiness.');
	}

	return { passed: defects.length === 0, defects };
}

export async function createSeriesBibleInD1(
	db: D1Database,
	params: {
		id?: string;
		businessUnitId: string;
		title: string;
		category: 'FRUIT_HUMAN' | 'ANIMAL_HUMAN' | 'REALISTIC_HUMAN' | 'FOLKLORE_FANTASY';
		logline: string;
		worldRules: Record<string, unknown>;
		characterBible: Array<{ name: string; role: string; visualTraits: string; voiceTone?: string }>;
		episodeTimeline?: Array<{ episodeNumber: number; title: string; summary: string }>;
		inventedVsFactual?: { creativeElements: string[]; factualReferences: string[] };
		createdByAgentId?: string;
	}
): Promise<SeriesBibleRecord> {
	if (params.businessUnitId !== 'MAYURIX') {
		throw new Error(`BUSINESS_UNIT_ISOLATION_VIOLATION: series_bibles are strictly restricted to MAYURIX (got ${params.businessUnitId}).`);
	}
	const agentId = params.createdByAgentId || 'AG-HIST-001';
	if (!WORKFORCE_ROSTER[agentId]) {
		throw new Error(`INVALID_AGENT_ID: ${agentId} is not in the canonical 15-agent roster.`);
	}
	const now = new Date().toISOString();
	const id = params.id || `SB-MAYURIX-${Date.now()}-${Math.random().toString(36).substring(2, 6).toUpperCase()}`;
	const episodeTimeline = params.episodeTimeline || [];
	const inventedVsFactual = params.inventedVsFactual || { creativeElements: [], factualReferences: [] };

	await db.prepare(
		`INSERT INTO series_bibles (
			id, business_unit_id, title, category, logline, world_rules_json,
			character_bible_json, episode_timeline_json, invented_vs_factual_json,
			status, created_by_agent_id, created_at_utc, updated_at_utc
		) VALUES (?, 'MAYURIX', ?, ?, ?, ?, ?, ?, ?, 'active', ?, ?, ?)`
	).bind(
		id,
		params.title,
		params.category,
		params.logline,
		JSON.stringify(params.worldRules),
		JSON.stringify(params.characterBible),
		JSON.stringify(episodeTimeline),
		JSON.stringify(inventedVsFactual),
		agentId,
		now,
		now
	).run();

	return {
		id,
		businessUnitId: 'MAYURIX',
		title: params.title,
		category: params.category,
		logline: params.logline,
		worldRules: params.worldRules,
		characterBible: params.characterBible,
		episodeTimeline,
		inventedVsFactual,
		status: 'active',
		createdByAgentId: agentId,
		createdAtUtc: now,
		updatedAtUtc: now
	};
}

export async function getSeriesBiblesFromD1(db: D1Database): Promise<SeriesBibleRecord[]> {
	const res = await db.prepare(
		`SELECT id, business_unit_id, title, category, logline, world_rules_json, character_bible_json,
		        episode_timeline_json, invented_vs_factual_json, status, created_by_agent_id, created_at_utc, updated_at_utc
		 FROM series_bibles ORDER BY created_at_utc DESC`
	).all<{
		id: string;
		business_unit_id: 'MAYURIX';
		title: string;
		category: 'FRUIT_HUMAN' | 'ANIMAL_HUMAN' | 'REALISTIC_HUMAN' | 'FOLKLORE_FANTASY';
		logline: string;
		world_rules_json: string;
		character_bible_json: string;
		episode_timeline_json: string;
		invented_vs_factual_json: string;
		status: 'draft' | 'active' | 'archived';
		created_by_agent_id: string;
		created_at_utc: string;
		updated_at_utc: string;
	}>();

	return (res.results || []).map((r) => ({
		id: r.id,
		businessUnitId: r.business_unit_id,
		title: r.title,
		category: r.category,
		logline: r.logline,
		worldRules: JSON.parse(r.world_rules_json || '{}'),
		characterBible: JSON.parse(r.character_bible_json || '[]'),
		episodeTimeline: JSON.parse(r.episode_timeline_json || '[]'),
		inventedVsFactual: JSON.parse(r.invented_vs_factual_json || '{}'),
		status: r.status,
		createdByAgentId: r.created_by_agent_id,
		createdAtUtc: r.created_at_utc,
		updatedAtUtc: r.updated_at_utc
	}));
}

export async function createProductDossierInD1(
	db: D1Database,
	params: {
		id?: string;
		businessUnitId: string;
		category: 'desk_tech' | 'home_kitchen' | 'travel_convenience';
		productName: string;
		listingId: string;
		listingUrl: string;
		sellerRef: string;
		priceSnapshotMyrSen: number;
		commissionRateBps?: number;
		risksAndRefunds?: Record<string, unknown>;
		claimsManifest: ProductClaimEntry[];
		rightsStatus?: 'pending' | 'verified' | 'rejected';
		verifiedByAgentId?: string | null;
	}
): Promise<ProductDossierRecord> {
	if (params.businessUnitId !== 'SKANDORA') {
		throw new Error(`BUSINESS_UNIT_ISOLATION_VIOLATION: product_dossiers are strictly restricted to SKANDORA (got ${params.businessUnitId}).`);
	}
	const now = new Date().toISOString();
	const id = params.id || `PD-SKANDORA-${Date.now()}-${Math.random().toString(36).substring(2, 6).toUpperCase()}`;
	const risks = params.risksAndRefunds || {};
	const rightsStatus = params.rightsStatus || 'verified';
	const verifiedBy = params.verifiedByAgentId || 'AG-AFF-001';

	await db.prepare(
		`INSERT INTO product_dossiers (
			id, business_unit_id, category, product_name, listing_id, listing_url, seller_ref,
			price_snapshot_myr_sen, commission_rate_bps, snapshot_at_utc, risks_and_refunds_json,
			claims_manifest_json, rights_status, verified_by_agent_id, created_at_utc, updated_at_utc
		) VALUES (?, 'SKANDORA', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
	).bind(
		id,
		params.category,
		params.productName,
		params.listingId,
		params.listingUrl,
		params.sellerRef,
		params.priceSnapshotMyrSen,
		params.commissionRateBps || 0,
		now,
		JSON.stringify(risks),
		JSON.stringify(params.claimsManifest),
		rightsStatus,
		verifiedBy,
		now,
		now
	).run();

	return {
		id,
		businessUnitId: 'SKANDORA',
		category: params.category,
		productName: params.productName,
		listingId: params.listingId,
		listingUrl: params.listingUrl,
		sellerRef: params.sellerRef,
		priceSnapshotMyrSen: params.priceSnapshotMyrSen,
		commissionRateBps: params.commissionRateBps || 0,
		snapshotAtUtc: now,
		risksAndRefunds: risks,
		claimsManifest: params.claimsManifest,
		rightsStatus,
		verifiedByAgentId: verifiedBy,
		createdAtUtc: now,
		updatedAtUtc: now
	};
}

export async function getProductDossiersFromD1(db: D1Database): Promise<ProductDossierRecord[]> {
	const res = await db.prepare(
		`SELECT id, business_unit_id, category, product_name, listing_id, listing_url, seller_ref,
		        price_snapshot_myr_sen, commission_rate_bps, snapshot_at_utc, risks_and_refunds_json,
		        claims_manifest_json, rights_status, verified_by_agent_id, created_at_utc, updated_at_utc
		 FROM product_dossiers ORDER BY created_at_utc DESC`
	).all<{
		id: string;
		business_unit_id: 'SKANDORA';
		category: 'desk_tech' | 'home_kitchen' | 'travel_convenience';
		product_name: string;
		listing_id: string;
		listing_url: string;
		seller_ref: string;
		price_snapshot_myr_sen: number;
		commission_rate_bps: number;
		snapshot_at_utc: string;
		risks_and_refunds_json: string;
		claims_manifest_json: string;
		rights_status: 'pending' | 'verified' | 'rejected';
		verified_by_agent_id: string | null;
		created_at_utc: string;
		updated_at_utc: string;
	}>();

	return (res.results || []).map((r) => ({
		id: r.id,
		businessUnitId: r.business_unit_id,
		category: r.category,
		productName: r.product_name,
		listingId: r.listing_id,
		listingUrl: r.listing_url,
		sellerRef: r.seller_ref,
		priceSnapshotMyrSen: r.price_snapshot_myr_sen,
		commissionRateBps: r.commission_rate_bps,
		snapshotAtUtc: r.snapshot_at_utc,
		risksAndRefunds: JSON.parse(r.risks_and_refunds_json || '{}'),
		claimsManifest: JSON.parse(r.claims_manifest_json || '[]'),
		rightsStatus: r.rights_status,
		verifiedByAgentId: r.verified_by_agent_id,
		createdAtUtc: r.created_at_utc,
		updatedAtUtc: r.updated_at_utc
	}));
}

export async function createRightsManifestInD1(
	db: D1Database,
	params: {
		id?: string;
		businessUnitId: 'HQ' | 'MAYURIX' | 'SKANDORA';
		subjectType: 'media_asset' | 'content_item' | 'audio_track' | 'product_media';
		licenseType: string;
		sourceUrl: string;
		authorOrLicensor: string;
		commercialUseAllowed: boolean;
		modelTermsRef?: string;
		attributionText?: string;
		publicDomainJurisdiction?: string;
		sha256Digest: string;
		verificationStatus?: 'pending' | 'verified' | 'rejected';
		verifiedByAgentId?: string | null;
	}
): Promise<RightsManifestRecord> {
	const now = new Date().toISOString();
	const id = params.id || `RM-${params.businessUnitId}-${Date.now()}-${Math.random().toString(36).substring(2, 6).toUpperCase()}`;
	const verificationStatus = params.verificationStatus || 'pending';

	await db.prepare(
		`INSERT INTO rights_manifests (
			id, business_unit_id, subject_type, license_type, source_url, author_or_licensor,
			commercial_use_allowed, model_terms_ref, attribution_text, public_domain_jurisdiction,
			sha256_digest, verification_status, verified_by_agent_id, created_at_utc, updated_at_utc
		) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
	).bind(
		id,
		params.businessUnitId,
		params.subjectType,
		params.licenseType,
		params.sourceUrl,
		params.authorOrLicensor,
		params.commercialUseAllowed ? 1 : 0,
		params.modelTermsRef || null,
		params.attributionText || null,
		params.publicDomainJurisdiction || null,
		params.sha256Digest,
		verificationStatus,
		params.verifiedByAgentId || null,
		now,
		now
	).run();

	return {
		id,
		businessUnitId: params.businessUnitId,
		subjectType: params.subjectType,
		licenseType: params.licenseType,
		sourceUrl: params.sourceUrl,
		authorOrLicensor: params.authorOrLicensor,
		commercialUseAllowed: params.commercialUseAllowed,
		modelTermsRef: params.modelTermsRef || null,
		attributionText: params.attributionText || null,
		publicDomainJurisdiction: params.publicDomainJurisdiction || null,
		sha256Digest: params.sha256Digest,
		verificationStatus,
		verifiedByAgentId: params.verifiedByAgentId || null,
		createdAtUtc: now,
		updatedAtUtc: now
	};
}

export async function getRightsManifestsFromD1(db: D1Database): Promise<RightsManifestRecord[]> {
	const res = await db.prepare(
		`SELECT id, business_unit_id, subject_type, license_type, source_url, author_or_licensor,
		        commercial_use_allowed, model_terms_ref, attribution_text, public_domain_jurisdiction,
		        sha256_digest, verification_status, verified_by_agent_id, created_at_utc, updated_at_utc
		 FROM rights_manifests ORDER BY created_at_utc DESC`
	).all<{
		id: string;
		business_unit_id: 'HQ' | 'MAYURIX' | 'SKANDORA';
		subject_type: 'media_asset' | 'content_item' | 'audio_track' | 'product_media';
		license_type: string;
		source_url: string;
		author_or_licensor: string;
		commercial_use_allowed: number;
		model_terms_ref: string | null;
		attribution_text: string | null;
		public_domain_jurisdiction: string | null;
		sha256_digest: string;
		verification_status: 'pending' | 'verified' | 'rejected';
		verified_by_agent_id: string | null;
		created_at_utc: string;
		updated_at_utc: string;
	}>();

	return (res.results || []).map((r) => ({
		id: r.id,
		businessUnitId: r.business_unit_id,
		subjectType: r.subject_type,
		licenseType: r.license_type,
		sourceUrl: r.source_url,
		authorOrLicensor: r.author_or_licensor,
		commercialUseAllowed: r.commercial_use_allowed === 1,
		modelTermsRef: r.model_terms_ref,
		attributionText: r.attribution_text,
		publicDomainJurisdiction: r.public_domain_jurisdiction,
		sha256Digest: r.sha256_digest,
		verificationStatus: r.verification_status,
		verifiedByAgentId: r.verified_by_agent_id,
		createdAtUtc: r.created_at_utc,
		updatedAtUtc: r.updated_at_utc
	}));
}

export async function getContentItemsFromD1(db: D1Database): Promise<ContentItemRecord[]> {
	const res = await db.prepare(
		`SELECT id, business_unit_id, format, title, status, series_id, script_ref,
		        rights_manifest_ref, claims_manifest_ref, master_r2_key, master_sha256, caption_sha256,
		        qa_state, approval_id, created_at_utc, updated_at_utc
		 FROM content_items ORDER BY created_at_utc DESC`
	).all<{
		id: string;
		business_unit_id: 'MAYURIX' | 'SKANDORA';
		format: string;
		title: string;
		status: string;
		series_id: string | null;
		script_ref: string | null;
		rights_manifest_ref: string | null;
		claims_manifest_ref: string | null;
		master_r2_key: string | null;
		master_sha256: string | null;
		caption_sha256: string | null;
		qa_state: string;
		approval_id: string | null;
		created_at_utc: string;
		updated_at_utc: string;
	}>();

	return (res.results || []).map((r) => ({
		id: r.id,
		businessUnitId: r.business_unit_id,
		format: r.format,
		title: r.title,
		status: r.status,
		seriesId: r.series_id,
		scriptRef: r.script_ref,
		rightsManifestRef: r.rights_manifest_ref,
		claimsManifestRef: r.claims_manifest_ref,
		masterR2Key: r.master_r2_key,
		masterSha256: r.master_sha256,
		captionSha256: r.caption_sha256,
		qaState: r.qa_state,
		approvalId: r.approval_id,
		createdAtUtc: r.created_at_utc,
		updatedAtUtc: r.updated_at_utc
	}));
}

/**
 * Independent AG-QA-001 Quality & Compliance Gate.
 * Persists content_items state and routes any defects to `in_review` + D1 `approvals`.
 */
export async function runIndependentQaGate(
	db: D1Database,
	params: {
		contentId: string;
		businessUnitId: 'MAYURIX' | 'SKANDORA';
		format: string;
		title: string;
		seriesId?: string | null;
		scriptRef?: string | null;
		rightsManifestRef?: string | null;
		claimsManifestRef?: string | null;
		defects: string[];
		actorId: string;
	}
): Promise<{
	passed: boolean;
	contentId: string;
	status: 'shot_plan_ready' | 'in_review';
	qaState: 'passed' | 'failed';
	qaAgentId: 'AG-QA-001';
	approvalId?: string;
	defects: string[];
}> {
	const now = new Date().toISOString();
	const passed = params.defects.length === 0;
	const status = passed ? 'shot_plan_ready' : 'in_review';
	const qaState = passed ? 'passed' : 'failed';

	let approvalId: string | undefined;
	if (!passed) {
		approvalId = `APP-G4-QA-${Date.now()}-${Math.random().toString(36).substring(2, 6).toUpperCase()}`;
		const scopeJson = JSON.stringify({
			requestedBy: 'AG-QA-001',
			contentId: params.contentId,
			title: params.title,
			defects: params.defects
		});
		await db.prepare(
			`INSERT INTO approvals (
				id, kind, business_unit_id, subject_id, subject_digest,
				scope_json, status, created_at_utc
			) VALUES (?, 'g4_qa_compliance_review', ?, ?, ?, ?, 'pending', ?)`
		).bind(
			approvalId,
			params.businessUnitId,
			params.contentId,
			`QA-${params.contentId}`,
			scopeJson,
			now
		).run();
	}

	await db.prepare(
		`INSERT INTO content_items (
			id, business_unit_id, format, title, status, series_id, script_ref,
			rights_manifest_ref, claims_manifest_ref, qa_state, approval_id,
			created_at_utc, updated_at_utc
		) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
		ON CONFLICT(id) DO UPDATE SET
			status = excluded.status,
			qa_state = excluded.qa_state,
			approval_id = excluded.approval_id,
			updated_at_utc = excluded.updated_at_utc`
	).bind(
		params.contentId,
		params.businessUnitId,
		params.format,
		params.title,
		status,
		params.seriesId || null,
		params.scriptRef || null,
		params.rightsManifestRef || null,
		params.claimsManifestRef || null,
		qaState,
		approvalId || null,
		now,
		now
	).run();

	const lastEvent = await db
		.prepare('SELECT event_digest FROM event_log ORDER BY rowid DESC LIMIT 1')
		.first<{ event_digest: string }>();
	const previousDigest = lastEvent?.event_digest || 'GENESIS_DIGEST_VELORYN_G1_ACCEPTED';
	const { statement: auditStmt } = await prepareAuditEventStatement(
		db,
		{
			eventType: passed ? 'media.g4.qa_passed' : 'media.g4.qa_routed_in_review',
			actorType: 'agent',
			actorId: 'AG-QA-001',
			businessUnitId: params.businessUnitId,
			correlationId: `CORR-${params.contentId}`,
			payload: {
				contentId: params.contentId,
				status,
				qaState,
				defects: params.defects,
				approvalId: approvalId || null
			},
			outcome: passed ? 'success' : 'blocked'
		},
		previousDigest
	);
	await auditStmt.run();

	return {
		passed,
		contentId: params.contentId,
		status,
		qaState,
		qaAgentId: 'AG-QA-001',
		approvalId,
		defects: params.defects
	};
}

/**
 * Mayurix Worlds Pre-Render Production Pipeline (G4.2):
 * Trend Brief (AG-STRAT-001) -> Series Bible & Cultural Check (AG-HIST-001) ->
 * Story Script (AG-CREAT-001) -> Shot-Plan Prep (AG-PROD-001) -> Rights & Independent QA Gate (AG-QA-001).
 */
export async function prepareMayurixProductionPipeline(
	db: D1Database,
	params: {
		businessUnitId: string;
		seriesId: string;
		rightsManifestId?: string | null;
		title: string;
		trendBrief?: { premise: string; hook: string };
		scriptPayload: {
			title?: string;
			characters?: Array<{ name?: string; role?: string; description?: string }>;
			scenes?: Array<{ scene?: number; narration?: string; visualAction?: string; cameraDirection?: string; durationSec?: number }>;
			factualClaims?: Array<{ claim: string; sourceRef?: string }>;
			sourcesAndGrounding?: { status?: string; evidenceUsed?: string[] };
		};
		actorId: string;
	}
): Promise<{
	passed: boolean;
	contentId: string;
	status: 'shot_plan_ready' | 'in_review';
	qaState: 'passed' | 'failed';
	qaAgentId: 'AG-QA-001';
	approvalId?: string;
	defects: string[];
	shotPlanPrep: {
		promptId: string;
		promptVersion: string;
		renderTier: 'tier_1_static_motion_deferred_to_g4_3';
		estimatedCostMyrSen: 0;
		renderingDeferredTo: 'G4.3';
		scenesCount: number;
	} | null;
}> {
	if (params.businessUnitId !== 'MAYURIX') {
		throw new Error(`BUSINESS_UNIT_ISOLATION_VIOLATION: Mayurix pipeline strictly rejects unit "${params.businessUnitId}".`);
	}

	const inputScan = validateAgentInput(`${params.title} ${JSON.stringify(params.scriptPayload)}`);
	const defects: string[] = [];
	if (!inputScan.safe) {
		defects.push(`SECURITY_VIOLATION: ${inputScan.violationCode}`);
	}

	// Fetch series bible (scoped to MAYURIX)
	const bibles = await getSeriesBiblesFromD1(db);
	const bible = bibles.find((b) => b.id === params.seriesId) || null;
	const continuityRes = validateMayurixContinuityAndCulturalGrounding(bible, params.scriptPayload);
	defects.push(...continuityRes.defects);

	// Fetch & validate rights manifest (fail closed)
	const manifests = await getRightsManifestsFromD1(db);
	const manifest = params.rightsManifestId ? manifests.find((m) => m.id === params.rightsManifestId) : null;
	const rightsRes = validateRightsAndProvenance(manifest, 'MAYURIX');
	defects.push(...rightsRes.defects);

	// Verify clean-room shot planner prompt exists in prompt_registry
	const shotPrompt = await getPromptTemplateFromD1(db, 'VIDEO_SHOT_PLANNER');
	if (!shotPrompt) {
		defects.push('MISSING_PROMPT_TEMPLATE: VIDEO_SHOT_PLANNER not found in prompt_registry.');
	}

	const contentId = `CNT-MAYURIX-${Date.now()}-${Math.random().toString(36).substring(2, 6).toUpperCase()}`;
	const qaResult = await runIndependentQaGate(db, {
		contentId,
		businessUnitId: 'MAYURIX',
		format: 'vertical_9_16_short',
		title: params.title,
		seriesId: params.seriesId,
		scriptRef: `SCRIPT-${contentId}`,
		rightsManifestRef: params.rightsManifestId || null,
		defects,
		actorId: params.actorId
	});

	return {
		...qaResult,
		shotPlanPrep: qaResult.passed && shotPrompt
			? {
				promptId: shotPrompt.id,
				promptVersion: shotPrompt.version,
				renderTier: 'tier_1_static_motion_deferred_to_g4_3',
				estimatedCostMyrSen: 0,
				renderingDeferredTo: 'G4.3',
				scenesCount: Array.isArray(params.scriptPayload.scenes) ? params.scriptPayload.scenes.length : 0
			}
			: null
	};
}

/**
 * Skandora Picks Pre-Render Production Pipeline (G4.2):
 * Product Dossier & Claims Table (AG-AFF-001) -> Script & Disclosure Prep ->
 * Shot-Plan Prep (AG-PROD-001) -> Rights & Independent QA Gate (AG-QA-001).
 */
export async function prepareSkandoraProductionPipeline(
	db: D1Database,
	params: {
		businessUnitId: string;
		dossierId: string;
		rightsManifestId?: string | null;
		title: string;
		scriptPayload: {
			listingId?: string;
			affiliateDisclosure?: string;
			scriptText?: string;
			scenes?: Array<{ scene?: number; narration?: string; visualAction?: string }>;
			claims?: Array<{ claimText: string; evidenceRef?: string }>;
		};
		actorId: string;
	}
): Promise<{
	passed: boolean;
	contentId: string;
	status: 'shot_plan_ready' | 'in_review';
	qaState: 'passed' | 'failed';
	qaAgentId: 'AG-QA-001';
	approvalId?: string;
	defects: string[];
	shotPlanPrep: {
		promptId: string;
		promptVersion: string;
		renderTier: 'tier_1_static_motion_deferred_to_g4_3';
		estimatedCostMyrSen: 0;
		renderingDeferredTo: 'G4.3';
		listingId: string;
	} | null;
}> {
	if (params.businessUnitId !== 'SKANDORA') {
		throw new Error(`BUSINESS_UNIT_ISOLATION_VIOLATION: Skandora pipeline strictly rejects unit "${params.businessUnitId}".`);
	}

	const inputScan = validateAgentInput(`${params.title} ${JSON.stringify(params.scriptPayload)}`);
	const defects: string[] = [];
	if (!inputScan.safe) {
		defects.push(`SECURITY_VIOLATION: ${inputScan.violationCode}`);
	}

	// Fetch dossier (scoped to SKANDORA)
	const dossiers = await getProductDossiersFromD1(db);
	const dossier = dossiers.find((d) => d.id === params.dossierId) || null;
	const claimsRes = validateSkandoraClaimsAndCompliance(dossier, params.scriptPayload);
	defects.push(...claimsRes.defects);

	// Fetch & validate rights manifest (fail closed)
	const manifests = await getRightsManifestsFromD1(db);
	const manifest = params.rightsManifestId ? manifests.find((m) => m.id === params.rightsManifestId) : null;
	const rightsRes = validateRightsAndProvenance(manifest, 'SKANDORA');
	defects.push(...rightsRes.defects);

	const shotPrompt = await getPromptTemplateFromD1(db, 'VIDEO_SHOT_PLANNER');
	if (!shotPrompt) {
		defects.push('MISSING_PROMPT_TEMPLATE: VIDEO_SHOT_PLANNER not found in prompt_registry.');
	}

	const contentId = `CNT-SKANDORA-${Date.now()}-${Math.random().toString(36).substring(2, 6).toUpperCase()}`;
	const qaResult = await runIndependentQaGate(db, {
		contentId,
		businessUnitId: 'SKANDORA',
		format: 'vertical_9_16_affiliate',
		title: params.title,
		scriptRef: `SCRIPT-${contentId}`,
		rightsManifestRef: params.rightsManifestId || null,
		claimsManifestRef: params.dossierId,
		defects,
		actorId: params.actorId
	});

	return {
		...qaResult,
		shotPlanPrep: qaResult.passed && shotPrompt && dossier
			? {
				promptId: shotPrompt.id,
				promptVersion: shotPrompt.version,
				renderTier: 'tier_1_static_motion_deferred_to_g4_3',
				estimatedCostMyrSen: 0,
				renderingDeferredTo: 'G4.3',
				listingId: dossier.listingId
			}
			: null
	};
}
