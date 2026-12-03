/**
 * Veloryn Group - Stage G4.1 Clean-Room Prompt Registry & Abstracted Media Adapter Contracts
 *
 * Architecture Note:
 * All media storage and rendering adapters are strictly abstracted behind interfaces
 * (MediaStorageAdapter, MediaRenderAdapter, MediaProviderAdapter). Local/CI FFmpeg or
 * local artifact storage may be used for zero-cost development and acceptance testing,
 * with zero permanent coupling to a local laptop. Cloud/R2/always-on renderers can
 * replace local adapters without redesigning the production pipeline.
 */

import type { D1Database } from './db.js';

export type StorageBackend =
	| 'local_ci_artifact'
	| 'r2_bucket'
	| 'cloud_render_worker'
	| 'external_signed_ref';

export interface MediaStorageObject {
	storageBackend: StorageBackend;
	storageRef: string;
	sha256Digest: string;
	byteSize: number;
	mimeType: string;
}

/**
 * Abstracted media storage interface.
 * Implementations may target R2 buckets, cloud object storage, or local CI artifact directories.
 */
export interface MediaStorageAdapter {
	readonly backend: StorageBackend;
	putObject(
		key: string,
		data: Uint8Array,
		mimeType: string
	): Promise<MediaStorageObject>;
	getObjectMetadata(storageRef: string): Promise<MediaStorageObject | null>;
}

export interface MediaRenderInput {
	contentId: string;
	businessUnitId: 'MAYURIX' | 'SKANDORA';
	shotManifest: Record<string, unknown>;
	verifiedAssets: Array<{
		assetId: string;
		assetType: 'image' | 'video' | 'audio' | 'subtitle';
		storageRef: string;
		rightsManifestId: string;
	}>;
	targetWidthPx: number;
	targetHeightPx: number;
	targetFps: number;
}

export interface MediaRenderResult {
	success: boolean;
	masterAsset?: MediaStorageObject;
	technicalMetadata?: {
		codecVideo: string;
		codecAudio: string;
		widthPx: number;
		heightPx: number;
		fps: number;
		durationMs: number;
		audioPeakDb?: number;
		captionPlacementMode: 'renderer_safe_area_generated' | 'none';
		structuralValidationPassed: boolean;
		visualQaStatus: 'pending_human_visual_review' | 'visually_verified' | 'visual_defect_flagged';
		captionsVerified?: boolean;
	};
	error?: string;
}

/**
 * Abstracted media rendering interface (e.g., local/CI FFmpeg or future cloud render worker).
 */
export interface MediaRenderAdapter {
	readonly rendererId: string;
	readonly isZeroCost: boolean;
	renderVerticalMaster(input: MediaRenderInput): Promise<MediaRenderResult>;
}

/**
 * Model-agnostic media generation provider interface (image, video, voiceover).
 */
export interface MediaProviderAdapter {
	readonly providerId: string;
	readonly isPaidProvider: boolean;
	generateAsset(request: {
		modality: 'image' | 'video' | 'audio';
		prompt: string;
		businessUnitId: 'MAYURIX' | 'SKANDORA';
		maxCostMyrSen: number;
	}): Promise<{
		assetBytes: Uint8Array;
		mimeType: string;
		costMyrSen: number;
		modelUsed: string;
	}>;
}

export interface PromptTemplateRecord {
	id: string;
	version: string;
	businessUnitScope: 'ALL' | 'HQ' | 'MAYURIX' | 'SKANDORA';
	roleOwnerAgentId: string;
	provenanceNote: string;
	commercialRightsStatus: 'clean_room_original' | 'mit_adapted_attributed' | 'restricted';
	systemTemplate: string;
	outputSchemaJson: Record<string, unknown>;
	evaluationRubricJson: Record<string, unknown>;
	isActive: boolean;
	createdAtUtc: string;
}

export const G4_CANONICAL_PROMPT_IDS = [
	'STRATEGY_TREND_BRIEF',
	'MAYURIX_STORY_EDITOR',
	'MAYURIX_HISTORICAL',
	'SKANDORA_PRODUCT',
	'VIDEO_SHOT_PLANNER',
	'QA_EDITOR'
] as const;

export type G4PromptId = (typeof G4_CANONICAL_PROMPT_IDS)[number];

/**
 * Retrieves the active version of a clean-room prompt template from D1 prompt_registry.
 */
export async function getPromptTemplateFromD1(
	db: D1Database,
	promptId: string,
	version?: string
): Promise<PromptTemplateRecord | null> {
	const query = version
		? `SELECT id, version, business_unit_scope, role_owner_agent_id, provenance_note,
		          commercial_rights_status, system_template, output_schema_json,
		          evaluation_rubric_json, is_active, created_at_utc
		   FROM prompt_registry
		   WHERE id = ? AND version = ?`
		: `SELECT id, version, business_unit_scope, role_owner_agent_id, provenance_note,
		          commercial_rights_status, system_template, output_schema_json,
		          evaluation_rubric_json, is_active, created_at_utc
		   FROM prompt_registry
		   WHERE id = ? AND is_active = 1
		   ORDER BY created_at_utc DESC
		   LIMIT 1`;

	const row = (version
		? await db.prepare(query).bind(promptId, version).first()
		: await db.prepare(query).bind(promptId).first()) as {
		id: string;
		version: string;
		business_unit_scope: 'ALL' | 'HQ' | 'MAYURIX' | 'SKANDORA';
		role_owner_agent_id: string;
		provenance_note: string;
		commercial_rights_status: 'clean_room_original' | 'mit_adapted_attributed' | 'restricted';
		system_template: string;
		output_schema_json: string;
		evaluation_rubric_json: string;
		is_active: number;
		created_at_utc: string;
	} | null;

	if (!row) return null;

	return {
		id: row.id,
		version: row.version,
		businessUnitScope: row.business_unit_scope,
		roleOwnerAgentId: row.role_owner_agent_id,
		provenanceNote: row.provenance_note,
		commercialRightsStatus: row.commercial_rights_status,
		systemTemplate: row.system_template,
		outputSchemaJson: JSON.parse(row.output_schema_json || '{}'),
		evaluationRubricJson: JSON.parse(row.evaluation_rubric_json || '{}'),
		isActive: row.is_active === 1,
		createdAtUtc: row.created_at_utc
	};
}

/**
 * Lists all active clean-room prompt templates from D1 prompt_registry.
 */
export async function listActivePromptsFromD1(db: D1Database): Promise<PromptTemplateRecord[]> {
	const res = await db
		.prepare(
			`SELECT id, version, business_unit_scope, role_owner_agent_id, provenance_note,
			        commercial_rights_status, system_template, output_schema_json,
			        evaluation_rubric_json, is_active, created_at_utc
			 FROM prompt_registry
			 WHERE is_active = 1
			 ORDER BY id ASC, version DESC`
		)
		.all<{
			id: string;
			version: string;
			business_unit_scope: 'ALL' | 'HQ' | 'MAYURIX' | 'SKANDORA';
			role_owner_agent_id: string;
			provenance_note: string;
			commercial_rights_status: 'clean_room_original' | 'mit_adapted_attributed' | 'restricted';
			system_template: string;
			output_schema_json: string;
			evaluation_rubric_json: string;
			is_active: number;
			created_at_utc: string;
		}>();

	return (res.results || []).map((row) => ({
		id: row.id,
		version: row.version,
		businessUnitScope: row.business_unit_scope,
		roleOwnerAgentId: row.role_owner_agent_id,
		provenanceNote: row.provenance_note,
		commercialRightsStatus: row.commercial_rights_status,
		systemTemplate: row.system_template,
		outputSchemaJson: JSON.parse(row.output_schema_json || '{}'),
		evaluationRubricJson: JSON.parse(row.evaluation_rubric_json || '{}'),
		isActive: row.is_active === 1,
		createdAtUtc: row.created_at_utc
	}));
}
