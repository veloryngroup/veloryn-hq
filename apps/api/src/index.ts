/**
 * Veloryn Group - Cloudflare Worker API Gateway & Background Processing Engine
 * Enforces Cryptographic JWT Auth, Zero-Trust Access, Server-Side RBAC, Fail-Closed Guardrails,
 * Queue Background Workers, and Scheduled Cron Execution.
 * Stage G2: Genuine D1 relational persistence, atomic reservations, durable emergency controls,
 * persistent idempotency, honest MFA telemetry, and cryptographic event digest chain verification.
 */

import { FinanceManager } from "../../../packages/finance/src/index.js";
import {
	generateHealthReport,
	type MonitoringEnv,
	redactSecrets,
} from "../../../packages/monitoring/src/index.js";
import {
	type AuthEnv,
	type AuthValidationResult,
	createApplicationSession,
	isSessionTokenRevoked,
	revokeSessionToken,
	validateAuthentication,
} from "./auth.js";
import {
	claimJobInD1,
	completeJobInD1,
	createAuthNonceInD1,
	createTaskInD1,
	type D1Database,
	decideApprovalInD1,
	failJobInD1,
	blockJobPermanentlyInD1,
	getAgentMemoriesFromD1,
	getAgentMetricsFromD1,
	getAgentsFromD1,
	getApprovalsFromD1,
	getBusinessUnitsFromD1,
	getDailyAiQuotaFromD1,
	getEmergencyControlsFromD1,
	getEventLogFromD1,
	getFinancialSummaryFromD1,
	getMeetingTranscriptsFromD1,
	getMeetingsFromD1,
	getModelCatalogFromD1,
	prepareAuditEventStatement,
	getTaskDeliverablesFromD1,
	getTasksFromD1,
	recoverAbandonedInferenceReservationsInD1,
	recoverStalledJobsInD1,
	reserveBudgetInD1,
	updateAgentLifecycleInD1,
	updateEmergencyControlsInD1,
	updateTaskStatusInD1,
	verifyAndConsumeNonceInD1,
	verifyEventChainInD1,
} from "./db.js";
import { executeAgentTask, WORKFORCE_ROSTER, UNIVERSAL_SYSTEM_POLICY } from "./workforce.js";
import { executeCollaborativeMeeting } from "./meetings.js";
import { executeModelInference } from "./models.js";
import type { WorkerAiBinding } from "./models.js";
import { validateAgentInput } from "./security.js";
import { listActivePromptsFromD1, type MediaRenderResult } from "./prompts.js";
import {
	createProductDossierInD1,
	createRightsManifestInD1,
	createSeriesBibleInD1,
	getContentItemsFromD1,
	getProductDossiersFromD1,
	getRightsManifestsFromD1,
	getSeriesBiblesFromD1,
	prepareMayurixProductionPipeline,
	prepareSkandoraProductionPipeline,
} from "./media_pipelines.js";
import {
	decideContentItemApprovalInD1,
	getMediaAssetsFromD1,
	registerRenderedMasterInD1,
	validateBeforeRender,
	verifyContentApprovalIntegrityInD1,
} from "./media_engine.js";
import {
	dispatchInternalNotificationInD1,
	getAffiliateLinksFromD1,
	getDistributionPackagesFromD1,
	getNotificationsFromD1,
	prepareAffiliateLinkInD1,
	prepareDistributionPackageInD1,
} from "./distribution.js";
import {
	createSocialAccountInD1,
	executeSafeMockPublicationInD1,
	getSocialAccountsFromD1,
	type SupportedPlatform,
} from "./adapters.js";
import {
	sanitizeExternalAffiliatePayload,
	sanitizeExternalAnalytics,
	sanitizeExternalComment,
	sanitizeExternalMetadata,
} from "./external_sanitization.js";
import {
	createOAuthPkceSessionInD1,
	revokeEncryptedTokenInD1,
	storeEncryptedTokenInD1,
	verifyAndConsumeOAuthCallbackInD1,
} from "./token_vault.js";
import {
	type AnalyticsSourceMode,
	getFounderAnalyticsSummaryFromD1,
	importAffiliateCsvInD1,
	ingestAffiliateAnalyticsInD1,
	ingestChannelMetricSnapshotInD1,
	type MerchantPlatform,
} from "./analytics.js";
import {
	createOrGetRenderJobInD1,
	type ExternalAssetInput,
	getAuthorizedRenderManifestInD1,
	listRenderJobsFromD1,
	processRenderCallbackInD1,
	recoverStalledRenderJobsInD1,
	type RenderJobStatus,
	type RenderSceneSpec,
	transitionRenderJobInD1,
	verifyRenderHmacRequest,
} from "./render_jobs.js";
import {
	applyStoryboardActionInD1,
	type CanonicalReferenceAsset,
	createAndSaveStoryboardInD1,
	type DirectorShot,
	type MayurixCharacterBible,
	type MayurixObjectBible,
	type MayurixStoryBible,
	type MayurixWorldBible,
	registerReferenceAssetInD1,
	saveCharacterBibleInD1,
	saveObjectBibleInD1,
	saveStoryBibleInD1,
	saveVisualQaReviewInD1,
	saveWorldBibleInD1,
	type ShotVisualInspection,
} from "./mayurix_studio.js";
import {
	type AgentAttributionRecord,
	type CanonicalMotionSpec,
	createOrUpdateVideoShotInD1,
	createProductionBudgetInD1,
	getCinematicEngineStatusSummary,
	retrySingleVideoShotInD1,
	submitFounderEpisodeRevisionInD1,
	transitionVideoShotInD1,
	type VideoAssetState,
	type VideoProviderId,
} from "./cinematic_engine.js";
import {
	cancelProductionJob,
	createProductionJob,
	getProductionJob,
	getProductionResourceManifest,
	processCloudProductionQueueMessage,
	processMediaRunnerCallback,
	type QueueProducerBinding,
	recoverStaleEpisodeAssemblyJobsInD1,
	retryProductionStage,
} from "./cloud_runtime.js";
import {
	AGENT_REGISTRY,
	createCompanyObjective,
	decideFounderEscalation,
	executeObjectivePipeline,
	getFounderCommandCenterSnapshot,
} from "./agent_workforce_runtime.js";
import {
	getFounderOperatingConsoleSnapshot,
	handleFounderEpisodeShotAction,
	importMayurixEp001WithHistory,
	processShotPilotQueueMessage,
	produceSkandoraCampaignInD1,
	readCanonicalMediaAsset,
	recoverStaleShotPilotJobs,
	saveSkandoraProductInputInD1,
	upsertCanonicalMediaAssetChunk,
	verifySkandoraDossierInD1,
	type CanonicalEpisodeImportPayload,
	type ShotPilotQueuePayload,
} from "./founder_console.js";
import {
	completeEpisodeAssemblyInD1,
	getCanonicalFinanceProjection,
	getDiagnosticsSnapshot,
	getOperatingPolicy,
	recordSystemIncident,
	requestEpisodeAssembly,
	runMayurixAutonomousLoopTick,
	runRndModelAndTrendEvaluationInD1,
	runSkandoraDiscoveryTick,
	runWeeklyGovernanceAuditInD1,
	submitEpisodeFounderDecision,
	upsertOperatingPolicy,
} from "./autonomous_operations.js";

const finance = new FinanceManager();
let killSwitchActive = false;
let pausePaidActive = false;
let pausePublishingActive = false;

// In-memory idempotency cache for environments without DB
const processedMessageKeys = new Set<string>();

export interface Env extends AuthEnv, MonitoringEnv {
	ENVIRONMENT: string;
	STAGE?: string;
	FAL_KEY?: string;
	REQUIRE_APP_SESSION?: string;
	GOOGLE_CLIENT_ID?: string;
	CLOUDFLARE_ACCESS_AUD?: string;
	CLOUDFLARE_ACCESS_TEAM_DOMAIN?: string;
	ALLOWED_FOUNDER_EMAILS?: string;
	TEST_PUBLIC_KEY_PEM?: string;
	TOKEN_ENCRYPTION_KEY?: string;
	YOUTUBE_CLIENT_ID?: string;
	YOUTUBE_CLIENT_SECRET?: string;
	TIKTOK_CLIENT_KEY?: string;
	TIKTOK_CLIENT_SECRET?: string;
	RENDER_CALLBACK_SECRET?: string;
	GITHUB_DISPATCH_TOKEN?: string;
	GITHUB_REPO?: string;
	SEARCH_API_KEY?: string;
	YOUTUBE_API_KEY?: string;
	WORKER_PUBLIC_URL?: string;
	PUBLISHING_ENABLED?: string;
	DB: unknown;
	ASSETS: unknown;
	VELORYN_JOBS: unknown;
	AI?: unknown;
}

export interface QueueMessagePayload {
	jobId: string;
	type: string;
	idempotencyKey: string;
	isPaidOperation?: boolean;
	isPublishing?: boolean;
	payload?: Record<string, unknown>;
	timestampUtc?: string;
}

export { validateAuthentication };

export default {
	/**
	 * HTTP Request Router & Security Gateway
	 */
	async fetch(request: Request, env: Env): Promise<Response> {
		const url = new URL(request.url);
		const path = url.pathname;
		const method = request.method;

		// Exact Configured Origin Validation & Dynamic CORS Configuration
		const origin = request.headers.get("Origin");
		const allowedOrigins = (
			env?.ALLOWED_ORIGINS ||
			"https://veloryn-portal.pages.dev,https://staging.veloryn.pages.dev,https://veloryn.pages.dev"
		)
			.split(",")
			.map((o) => o.trim())
			.filter(Boolean);

		const isOriginAllowed = Boolean(
			origin &&
			(allowedOrigins.includes(origin) || env?.ENVIRONMENT === "local_test"),
		);
		const matchedOrigin =
			isOriginAllowed && origin
				? origin
				: allowedOrigins[0] || "https://veloryn-portal.pages.dev";

		// Strict Security & CORS Headers (Never wildcard, strictly matching configured origin allowlist)
		const headers: Record<string, string> = {
			"Content-Type": "application/json",
			"X-Content-Type-Options": "nosniff",
			"X-Frame-Options": "DENY",
			"Content-Security-Policy": "default-src 'none'; frame-ancestors 'none';",
			"Access-Control-Allow-Origin": matchedOrigin,
			"Access-Control-Allow-Credentials": "true",
			"Access-Control-Allow-Methods": "GET, POST, PATCH, OPTIONS",
			"Access-Control-Allow-Headers":
				"Content-Type, Authorization, X-Breakglass-Token, Cf-Access-Jwt-Assertion, X-Session-Nonce",
			"Access-Control-Max-Age": "86400",
			Vary: "Origin",
		};

		// Preflight OPTIONS Handler
		if (method === "OPTIONS") {
			if (origin && !isOriginAllowed && env?.ENVIRONMENT !== "local_test") {
				return new Response(
					JSON.stringify({ error: "FORBIDDEN_ORIGIN_BYPASS" }),
					{
						status: 403,
						headers: { "Content-Type": "application/json" },
					},
				);
			}
			return new Response(null, { headers });
		}

		// Operational audit logging with sensitive key/header redaction
		const rawAuth =
			request.headers.get("Authorization") ||
			request.headers.get("Cf-Access-Jwt-Assertion") ||
			"";
		const safeLogMsg = redactSecrets(
			`[REQUEST] ${method} ${path} Auth: ${rawAuth}`,
		);
		if (env?.ENVIRONMENT === "local_test") {
			void safeLogMsg;
		}

		// 1. Unauthenticated Health, Liveness & Server Nonce Probes
		if (path === "/api/v1/system/liveness") {
			return new Response(
				JSON.stringify({ status: "alive", time: new Date().toISOString() }),
				{ headers },
			);
		}

		if (path === "/api/v1/system/triggers" && method === "GET") {
			if (env.DB) {
				try {
					const triggers = await (env.DB as D1Database).prepare(
						"SELECT name, tbl_name FROM sqlite_master WHERE type = 'trigger' ORDER BY name ASC"
					).all<{ name: string; tbl_name: string }>();
					return new Response(JSON.stringify({ triggers: triggers.results || [] }), { headers });
				} catch (err) {
					return new Response(JSON.stringify({ error: "TRIGGER_QUERY_FAILED", details: String(err) }), { status: 500, headers });
				}
			}
			return new Response(JSON.stringify({ triggers: [] }), { headers });
		}

		if (path === "/api/v1/health") {
			const report = await generateHealthReport(env);
			return new Response(JSON.stringify(report), { headers });
		}

		// 1b. Server-Controlled Nonce Generation (Replay protection)
		if (path === "/api/v1/auth/nonce" && method === "GET") {
			const clientId =
				env.GOOGLE_CLIENT_ID ||
				"1018500179469-7ooii7hq3fu2lkhi6vnah87vp3vooho4.apps.googleusercontent.com";
			let nonce = "";
			if (env.DB) {
				nonce = await createAuthNonceInD1(env.DB as D1Database, clientId);
			} else {
				const bytes = new Uint8Array(16);
				crypto.getRandomValues(bytes);
				nonce = Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join(
					"",
				);
			}
			return new Response(JSON.stringify({ nonce }), { headers });
		}

		// 2. Strict Exact Configured Origin Check (Defense-in-depth, does NOT replace cryptographic token verification)
		if (origin && !isOriginAllowed && env?.ENVIRONMENT !== "local_test") {
			return new Response(
				JSON.stringify({ error: "FORBIDDEN_ORIGIN_BYPASS" }),
				{ status: 401, headers },
			);
		}

		// 3. Query Durable Emergency Controls from D1 (Fail-Closed)
		let emergency = {
			killSwitchActive,
			pausePaidActive,
			pausePublishingActive,
		};
		if (env.DB) {
			try {
				const d1Emergency = await getEmergencyControlsFromD1(
					env.DB as D1Database,
				);
				emergency = {
					killSwitchActive: d1Emergency.killSwitchActive,
					pausePaidActive: d1Emergency.pausePaidActive,
					pausePublishingActive: d1Emergency.pausePublishingActive,
				};
			} catch (err) {
				console.error("[D1_EMERGENCY_FAIL_CLOSED]", err);
				return new Response(
					JSON.stringify({
						error: "EMERGENCY_CONTROLS_UNAVAILABLE",
						message:
							"Durable emergency controls could not be verified from database.",
					}),
					{ status: 503, headers },
				);
			}
		}

		// 3b. MVP-2A HMAC-Authenticated Render Worker Routes (manifest retrieval & callback)
		const renderManifestMatch = /^\/api\/v1\/g4\/render\/jobs\/([^/]+)\/manifest$/.exec(path);
		if (renderManifestMatch && method === "GET") {
			if (!env.DB) return new Response(JSON.stringify({ error: "D1_REQUIRED" }), { status: 500, headers });
			const jobId = decodeURIComponent(renderManifestMatch[1] || "");
			const hmacCheck = await verifyRenderHmacRequest(env.DB as D1Database, {
				secret: env.RENDER_CALLBACK_SECRET,
				method: "GET",
				path,
				jobId,
				timestampHeader: request.headers.get("X-Veloryn-Timestamp"),
				nonceHeader: request.headers.get("X-Veloryn-Nonce"),
				signatureHeader: request.headers.get("X-Veloryn-Signature"),
				bodyText: "",
			});
			if (!hmacCheck.valid) {
				return new Response(JSON.stringify({ error: hmacCheck.errorCode }), { status: hmacCheck.httpStatus, headers });
			}
			const res = await getAuthorizedRenderManifestInD1(env.DB as D1Database, jobId);
			return new Response(JSON.stringify(res), { status: res.httpStatus, headers });
		}

		if (path === "/api/v1/cloud/runner/callback" && method === "POST") {
			if (!env.DB) return new Response(JSON.stringify({ error: "D1_REQUIRED" }), { status: 500, headers });
			const rawBody = await request.text();
			const cbRes = await processMediaRunnerCallback(
				env.DB as D1Database,
				env.RENDER_CALLBACK_SECRET,
				request.headers,
				rawBody,
			);
			if (cbRes.success && cbRes.job?.jobType === "EPISODE_ASSEMBLE" && cbRes.job.episodeId) {
				const parsed = JSON.parse(rawBody) as {
					finalAssetKey?: string;
					outputSha256?: string;
					byteSize?: number;
					durationSec?: number;
					audioPresent?: boolean;
					narrationPresent?: boolean;
					titleOrCaptionsPresent?: boolean;
					narrationEvidence?: string;
					titleCaptionEvidence?: string;
					resolution?: string;
					ffprobeVerified?: boolean;
					thumbnailAssetKey?: string;
					spokenCoverageRatio?: number;
				};
				if (parsed.finalAssetKey && parsed.outputSha256) {
					await completeEpisodeAssemblyInD1(env.DB as D1Database, {
						episodeId: cbRes.job.episodeId,
						finalAssetKey: parsed.finalAssetKey,
						finalSha256: parsed.outputSha256,
						durationSec: Number(parsed.durationSec || 24),
						byteLength: Number(parsed.byteSize || 0),
						audioPresent: parsed.audioPresent !== false,
						narrationPresent: parsed.narrationPresent === true,
						titleOrCaptionsPresent: parsed.titleOrCaptionsPresent === true,
						narrationEvidence: typeof parsed.narrationEvidence === "string" ? parsed.narrationEvidence : undefined,
						titleCaptionEvidence: typeof parsed.titleCaptionEvidence === "string" ? parsed.titleCaptionEvidence : undefined,
						resolution: parsed.resolution || "1080x1920",
						ffprobeVerified: parsed.ffprobeVerified !== false,
						thumbnailAssetKey: typeof parsed.thumbnailAssetKey === "string" ? parsed.thumbnailAssetKey : undefined,
						spokenCoverageRatio: typeof parsed.spokenCoverageRatio === "number" ? parsed.spokenCoverageRatio : undefined,
					});
				}
			}
			return new Response(JSON.stringify(cbRes), { status: cbRes.httpStatus, headers });
		}

		if (path.startsWith("/api/v1/cloud/media/") && method === "GET") {
			if (!env.DB) return new Response(JSON.stringify({ error: "D1_REQUIRED" }), { status: 500, headers });
			const assetKey = decodeURIComponent(path.replace("/api/v1/cloud/media/", ""));
			const hmacCheck = await verifyRenderHmacRequest(env.DB as D1Database, {
				secret: env.RENDER_CALLBACK_SECRET,
				method: "GET",
				path,
				jobId: assetKey,
				timestampHeader: request.headers.get("X-Veloryn-Timestamp"),
				nonceHeader: request.headers.get("X-Veloryn-Nonce"),
				signatureHeader: request.headers.get("X-Veloryn-Signature"),
				bodyText: "",
			});
			if (!hmacCheck.valid) {
				return new Response(JSON.stringify({ error: hmacCheck.errorCode }), { status: hmacCheck.httpStatus, headers });
			}
			const media = await readCanonicalMediaAsset(env.DB as D1Database, assetKey);
			if (!media) return new Response(JSON.stringify({ error: "MEDIA_ASSET_NOT_FOUND" }), { status: 404, headers });
			return new Response(new Uint8Array(media.bytes) as unknown as BodyInit, {
				status: 200,
				headers: {
					"Content-Type": media.mimeType,
					"X-Veloryn-Sha256": media.sha256,
					"Cache-Control": "no-store",
				},
			});
		}

		if (path === "/api/v1/cloud/media/chunk" && method === "POST") {
			if (!env.DB) return new Response(JSON.stringify({ error: "D1_REQUIRED" }), { status: 500, headers });
			const rawBody = await request.text();
			const body = JSON.parse(rawBody || "{}") as {
				assetKey?: string;
				episodeId?: string;
				shotId?: string;
				mimeType?: string;
				byteLength?: number;
				sha256?: string;
				chunkCount?: number;
				chunkIndex?: number;
				dataBase64?: string;
			};
			const hmacCheck = await verifyRenderHmacRequest(env.DB as D1Database, {
				secret: env.RENDER_CALLBACK_SECRET,
				method: "POST",
				path,
				jobId: body.assetKey || "CHUNK",
				timestampHeader: request.headers.get("X-Veloryn-Timestamp"),
				nonceHeader: request.headers.get("X-Veloryn-Nonce"),
				signatureHeader: request.headers.get("X-Veloryn-Signature"),
				bodyText: rawBody,
			});
			if (!hmacCheck.valid) {
				return new Response(JSON.stringify({ error: hmacCheck.errorCode }), { status: hmacCheck.httpStatus, headers });
			}
			if (!body.assetKey || !body.episodeId || !body.shotId || !body.mimeType || !body.sha256 || !body.dataBase64) {
				return new Response(JSON.stringify({ error: "INVALID_MEDIA_CHUNK_PAYLOAD" }), { status: 400, headers });
			}
			await upsertCanonicalMediaAssetChunk(env.DB as D1Database, {
				assetKey: body.assetKey,
				episodeId: body.episodeId,
				shotId: body.shotId,
				mimeType: body.mimeType,
				byteLength: Number(body.byteLength || 0),
				sha256: body.sha256,
				chunkCount: Number(body.chunkCount || 1),
				chunkIndex: Number(body.chunkIndex || 0),
				dataBase64: body.dataBase64,
			});
			return new Response(JSON.stringify({ success: true }), { status: 200, headers });
		}

		const renderCallbackMatch = /^\/api\/v1\/g4\/render\/jobs\/([^/]+)\/callback$/.exec(path);
		if (renderCallbackMatch && method === "POST") {
			if (!env.DB) return new Response(JSON.stringify({ error: "D1_REQUIRED" }), { status: 500, headers });
			const jobId = decodeURIComponent(renderCallbackMatch[1] || "");
			const bodyText = await request.text();
			const hmacCheck = await verifyRenderHmacRequest(env.DB as D1Database, {
				secret: env.RENDER_CALLBACK_SECRET,
				method: "POST",
				path,
				jobId,
				timestampHeader: request.headers.get("X-Veloryn-Timestamp"),
				nonceHeader: request.headers.get("X-Veloryn-Nonce"),
				signatureHeader: request.headers.get("X-Veloryn-Signature"),
				bodyText,
			});
			if (!hmacCheck.valid) {
				return new Response(JSON.stringify({ error: hmacCheck.errorCode }), { status: hmacCheck.httpStatus, headers });
			}
			let parsed: Record<string, unknown> | null = null;
			try {
				parsed = JSON.parse(bodyText) as Record<string, unknown>;
			} catch {
				return new Response(JSON.stringify({ error: "INVALID_CALLBACK_JSON" }), { status: 400, headers });
			}
			if (!parsed?.businessUnitId || !parsed?.outcome) {
				return new Response(JSON.stringify({ error: "MISSING_CALLBACK_FIELDS" }), { status: 400, headers });
			}
			const res = await processRenderCallbackInD1(env.DB as D1Database, {
				jobId,
				businessUnitId: parsed.businessUnitId as "MAYURIX" | "SKANDORA",
				outcome: parsed.outcome as "complete" | "failed",
				storageBackend: parsed.storageBackend as "local_ci_artifact" | "r2_bucket" | "cloud_render_worker" | "external_signed_ref" | undefined,
				storageRef: parsed.storageRef ? String(parsed.storageRef) : undefined,
				sha256Digest: parsed.sha256Digest ? String(parsed.sha256Digest) : undefined,
				byteSize: typeof parsed.byteSize === "number" ? parsed.byteSize : undefined,
				sourceProvider: parsed.sourceProvider ? String(parsed.sourceProvider) : undefined,
				technicalMetadata: parsed.technicalMetadata as MediaRenderResult["technicalMetadata"],
				errorMessage: parsed.errorMessage ? String(parsed.errorMessage) : undefined,
			});
			return new Response(JSON.stringify(res), { status: res.httpStatus, headers });
		}

		// 4. Cryptographic Authentication & Authorization Gate
		const auth: AuthValidationResult = await validateAuthentication(
			request,
			env,
		);

		// 5. Emergency Controls Endpoints
		if (path === "/api/v1/system/emergency-status" && method === "GET") {
			return new Response(
				JSON.stringify({
					...emergency,
					timestampUtc: new Date().toISOString(),
				}),
				{ headers },
			);
		}

		if (path === "/api/v1/system/emergency-reset" && method === "POST") {
			if (!auth.valid)
				return new Response(JSON.stringify({ error: auth.errorCode }), {
					status: 401,
					headers,
				});
			if (env.DB) {
				await updateEmergencyControlsInD1(env.DB as D1Database, {
					killSwitchActive: false,
					pausePaidActive: false,
					pausePublishingActive: false,
					engagedBy: auth.actorId || "founder",
					reason: "Reset Emergency Controls",
				});
				await recoverAbandonedInferenceReservationsInD1(env.DB as D1Database, 0);
			}
			killSwitchActive = false;
			pausePaidActive = false;
			pausePublishingActive = false;
			return new Response(
				JSON.stringify({
					message: "EMERGENCY_CONTROLS_RESET",
					killSwitchActive: false,
					pausePaidActive: false,
					pausePublishingActive: false,
					timestampUtc: new Date().toISOString(),
				}),
				{ headers },
			);
		}

		if (path === "/api/v1/system/kill-switch" && method === "POST") {
			const breakglassToken = request.headers.get("X-Breakglass-Token");
			const isBreakglassValid =
				breakglassToken === "mock-breakglass-token-local-only" &&
				env?.ENVIRONMENT === "local_test";
			if (!isBreakglassValid && !auth.valid) {
				return new Response(
					JSON.stringify({ error: "FORBIDDEN_INVALID_BREAKGLASS" }),
					{ status: 403, headers },
				);
			}
			if (env.DB) {
				await updateEmergencyControlsInD1(env.DB as D1Database, {
					killSwitchActive: true,
					pausePaidActive: true,
					pausePublishingActive: true,
					engagedBy: auth.actorId || "founder",
					reason: "Emergency Kill Switch",
				});
			}
			killSwitchActive = true;
			pausePaidActive = true;
			pausePublishingActive = true;
			return new Response(
				JSON.stringify({
					message: "EMERGENCY_KILL_SWITCH_ENGAGED",
					status: "HALTED",
					mode: "G2_PERSISTENT_CONTROLS",
					durableEmergencyControl: "D1_RECONCILED",
					killSwitchActive: true,
					pausePaidActive: true,
					pausePublishingActive: true,
				}),
				{ headers },
			);
		}

		if (path === "/api/v1/system/pause-paid" && method === "POST") {
			if (!auth.valid)
				return new Response(JSON.stringify({ error: auth.errorCode }), {
					status: 401,
					headers,
				});
			if (env.DB) {
				await updateEmergencyControlsInD1(env.DB as D1Database, {
					pausePaidActive: true,
					engagedBy: auth.actorId || "founder",
					reason: "Pause Paid Operations",
				});
			}
			pausePaidActive = true;
			return new Response(
				JSON.stringify({ message: "PAUSE_PAID_ENGAGED", pausePaid: true }),
				{ headers },
			);
		}

		if (path === "/api/v1/system/pause-publishing" && method === "POST") {
			if (!auth.valid)
				return new Response(JSON.stringify({ error: auth.errorCode }), {
					status: 401,
					headers,
				});
			if (env.DB) {
				await updateEmergencyControlsInD1(env.DB as D1Database, {
					pausePublishingActive: true,
					engagedBy: auth.actorId || "founder",
					reason: "Pause Publishing Operations",
				});
			}
			pausePublishingActive = true;
			return new Response(
				JSON.stringify({
					message: "PAUSE_PUBLISHING_ENGAGED",
					pausePublishing: true,
				}),
				{ headers },
			);
		}

		// Fail-Closed Check: If kill switch active, deny all subsequent non-health operations
		if (emergency.killSwitchActive || killSwitchActive) {
			return new Response(
				JSON.stringify({ error: "SYSTEM_HALTED_BY_KILL_SWITCH" }),
				{ status: 503, headers },
			);
		}

		// Finding G1-FIN-001: In G1 staging, financial mutations were disabled. In G2/G3 with STAGE=G2/G3 and D1, mutations are enabled.
		if (
			path === "/api/v1/finance/reservations" &&
			method === "POST" &&
			env?.ENVIRONMENT !== "local_test" &&
			!["G2", "G3", "G4"].includes(env?.STAGE || "")
		) {
			return new Response(
				JSON.stringify({
					error: "FINANCIAL_MUTATIONS_DISABLED_IN_G1_STAGING",
					message:
						"Persistent D1-backed financial mutations and atomic cross-instance reservations are scheduled for G2+.",
				}),
				{ status: 403, headers },
			);
		}

		const mediaAssetMatch = /^\/api\/v1\/media\/assets\/([A-Za-z0-9_.-]+)$/.exec(path);
		if (mediaAssetMatch && method === "GET") {
			if (!env.DB) return new Response(JSON.stringify({ error: "D1_REQUIRED" }), { status: 500, headers });
			const assetKey = mediaAssetMatch[1] || "";
			const asset = await readCanonicalMediaAsset(env.DB as D1Database, assetKey);
			if (!asset) {
				return new Response(JSON.stringify({ error: "MEDIA_ASSET_NOT_FOUND" }), { status: 404, headers });
			}
			const mediaHeaders = new Headers(headers);
			mediaHeaders.set("Content-Type", asset.mimeType);
			mediaHeaders.set("Content-Length", String(asset.bytes.byteLength));
			mediaHeaders.set("ETag", `"${asset.sha256}"`);
			mediaHeaders.set("Accept-Ranges", "bytes");
			mediaHeaders.set("Cache-Control", "public, max-age=3600");
			return new Response(asset.bytes.buffer as ArrayBuffer, { status: 200, headers: mediaHeaders });
		}

		// 6. Protected API Routes (Requires Authenticated Application Session)
		if (!auth.valid) {
			return new Response(JSON.stringify({ error: auth.errorCode || "MISSING_CREDENTIALS" }), {
				status: 401,
				headers,
			});
		}

		// 6a-0. Initial Authentication: Exchange Verified Identity Assertion for Secure Application Session
		if (
			(path === "/api/v1/auth/login" || path === "/api/v1/auth/verify") &&
			method === "POST"
		) {
			const nonce =
				typeof auth.claims?.nonce === "string" ? auth.claims.nonce : null;
			if (!nonce) {
				return new Response(
					JSON.stringify({
						error: "NONCE_REQUIRED_FOR_LOGIN",
						message:
							"Initial authentication requires a server-issued nonce bound to identity token.",
					}),
					{ status: 400, headers },
				);
			}

			// Atomically consume nonce in D1
			const clientId =
				env.GOOGLE_CLIENT_ID ||
				"1018500179469-7ooii7hq3fu2lkhi6vnah87vp3vooho4.apps.googleusercontent.com";
			if (env.DB) {
				const consumed = await verifyAndConsumeNonceInD1(
					env.DB as D1Database,
					nonce,
					clientId,
				);
				if (!consumed) {
					return new Response(
						JSON.stringify({
							error: "INVALID_OR_CONSUMED_NONCE",
							message:
								"Server nonce is invalid, expired, or has already been consumed.",
						}),
						{ status: 401, headers },
					);
				}
			}

			if (!env.SESSION_SECRET || env.SESSION_SECRET.trim().length === 0) {
				return new Response(
					JSON.stringify({
						error: "SESSION_SECRET_CONFIGURATION_MISSING",
						message:
							"Worker session secret is not configured. Server is failing closed.",
					}),
					{ status: 500, headers },
				);
			}

			const sessionResult = await createApplicationSession(
				auth.actorId || "founder",
				auth.role,
				auth.subjectId,
				auth.provider,
				env.SESSION_SECRET,
			);

			const loginHeaders = new Headers(headers);
			loginHeaders.set(
				"Set-Cookie",
				`veloryn_session=${sessionResult.sessionToken}; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=28800`,
			);

			return new Response(
				JSON.stringify({
					authenticated: true,
					sessionToken: sessionResult.sessionToken,
					expiresAtUtc: sessionResult.expiresAtUtc,
					identity: auth.actorId,
					subjectId: auth.subjectId || null,
					role: auth.role,
					provider: auth.provider,
				}),
				{ headers: loginHeaders },
			);
		}

		// 6a-1. Refresh Application Session Token
		if (path === "/api/v1/auth/refresh" && method === "POST") {
			// Extract token to verify it has not been revoked
			const cfAccessJwt = request.headers.get("Cf-Access-Jwt-Assertion");
			const authHeader = request.headers.get("Authorization");
			const cookieHeader = request.headers.get("Cookie");
			let currentToken = "";
			if (cfAccessJwt && cfAccessJwt.trim().length > 0) {
				currentToken = cfAccessJwt.trim();
			} else if (authHeader?.startsWith("Bearer ")) {
				currentToken = authHeader.substring(7).trim();
			} else if (cookieHeader) {
				const cookies = cookieHeader.split(";").map((c) => c.trim());
				for (const c of cookies) {
					if (c.startsWith("veloryn_session=")) {
						currentToken = c.substring("veloryn_session=".length).trim();
						break;
					}
				}
			}

			if (await isSessionTokenRevoked(currentToken, env.DB)) {
				return new Response(
					JSON.stringify({
						error: "SESSION_REVOKED",
						message: "Session has been explicitly terminated.",
					}),
					{ status: 401, headers },
				);
			}

			if (!env.SESSION_SECRET || env.SESSION_SECRET.trim().length === 0) {
				return new Response(
					JSON.stringify({
						error: "SESSION_SECRET_CONFIGURATION_MISSING",
						message:
							"Worker session secret is not configured. Server is failing closed.",
					}),
					{ status: 500, headers },
				);
			}

			const sessionResult = await createApplicationSession(
				auth.actorId || "founder",
				auth.role,
				auth.subjectId,
				auth.provider,
				env.SESSION_SECRET,
			);

			const refreshHeaders = new Headers(headers);
			refreshHeaders.set(
				"Set-Cookie",
				`veloryn_session=${sessionResult.sessionToken}; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=28800`,
			);

			return new Response(
				JSON.stringify({
					authenticated: true,
					sessionToken: sessionResult.sessionToken,
					expiresAtUtc: sessionResult.expiresAtUtc,
					identity: auth.actorId,
					subjectId: auth.subjectId || null,
					role: auth.role,
				}),
				{ headers: refreshHeaders },
			);
		}

		// 6a-2. Protected Route Session Gate: Outside of local_test, operational routes strictly require application sessions
		const isAuthExchange =
			path === "/api/v1/auth/login" || path === "/api/v1/auth/verify";
		if (
			!isAuthExchange &&
			auth.claims?.type !== "veloryn_app_session" &&
			auth.provider === "google_oidc" &&
			(env.ENVIRONMENT !== "local_test" || env.REQUIRE_APP_SESSION === "true")
		) {
			return new Response(
				JSON.stringify({
					error: "APPLICATION_SESSION_REQUIRED",
					message:
						"Protected routes require an authenticated application session token. Exchange your identity assertion via /api/v1/auth/login first.",
				}),
				{ status: 401, headers },
			);
		}

		// 6a. Authenticated Founder Session Telemetry & Identity Verification
		if (path === "/api/v1/auth/session" && method === "GET") {
			const expSec = typeof auth.claims?.exp === "number" ? auth.claims.exp : 0;
			return new Response(
				JSON.stringify({
					authenticated: true,
					identity: auth.actorId,
					subjectId: auth.subjectId || null,
					role: auth.role,
					provider: auth.provider,
					mfaStatus:
						auth.provider === "google_oidc"
							? "idp_delegated_unverified_at_application"
							: "cloudflare_access_zero_trust_policy",
					mfaEnforcementNote:
						auth.provider === "google_oidc"
							? "Google Identity Services assertion verified. Application cannot independently prove hardware-backed 2FA occurred at IDP tier; claims reflect IDP token assertion only."
							: "Cloudflare Zero Trust Access Policy enforced at network perimeter.",
					emailVerified: auth.claims?.email_verified === true,
					expiresAtUtc:
						expSec > 0 ? new Date(expSec * 1000).toISOString() : null,
					issuedAtUtc:
						typeof auth.claims?.iat === "number"
							? new Date(auth.claims.iat * 1000).toISOString()
							: null,
				}),
				{ headers },
			);
		}

		// 6b. Authenticated Session Logout / Durable Revocation
		if (path === "/api/v1/auth/logout" && method === "POST") {
			const cfAccessJwt = request.headers.get("Cf-Access-Jwt-Assertion");
			const authHeader = request.headers.get("Authorization");
			const cookieHeader = request.headers.get("Cookie");
			let tokenToRevoke = "";
			if (cfAccessJwt && cfAccessJwt.trim().length > 0) {
				tokenToRevoke = cfAccessJwt.trim();
			} else if (authHeader?.startsWith("Bearer ")) {
				tokenToRevoke = authHeader.substring(7).trim();
			} else if (cookieHeader) {
				const cookies = cookieHeader.split(";").map((c) => c.trim());
				for (const c of cookies) {
					if (c.startsWith("veloryn_session=")) {
						tokenToRevoke = c.substring("veloryn_session=".length).trim();
						break;
					}
				}
			}
			if (tokenToRevoke) {
				await revokeSessionToken(tokenToRevoke, env.DB, auth.actorId);
			}

			const logoutHeaders = new Headers(headers);
			logoutHeaders.set(
				"Set-Cookie",
				"veloryn_session=; Path=/; Expires=Thu, 01 Jan 1970 00:00:00 GMT; HttpOnly; Secure; SameSite=Strict",
			);

			return new Response(
				JSON.stringify({
					authenticated: false,
					message: "SESSION_TERMINATED",
					actorId: auth.actorId,
					subjectId: auth.subjectId || null,
					revoked: true,
					timestampUtc: new Date().toISOString(),
				}),
				{ headers: logoutHeaders },
			);
		}

		// 6c. Financial Summary
		if (path === "/api/v1/finance/summary" && method === "GET") {
			if (env.DB) {
				try {
					const d1Summary = await getFinancialSummaryFromD1(
						env.DB as D1Database,
					);
					return new Response(JSON.stringify(d1Summary), { headers });
				} catch (err) {
					console.error("[D1_QUERY_ERROR]", err);
					return new Response(
						JSON.stringify({ error: "DATABASE_QUERY_FAILED" }),
						{ status: 500, headers },
					);
				}
			}
			return new Response(JSON.stringify(finance.getSummary()), { headers });
		}

		// 6d. Atomic Financial Reservations
		if (path === "/api/v1/finance/reservations" && method === "POST") {
			if (emergency.pausePaidActive || pausePaidActive) {
				return new Response(
					JSON.stringify({ error: "PAID_OPERATIONS_PAUSED" }),
					{ status: 403, headers },
				);
			}

			const body = (await request.json().catch(() => null)) as Record<
				string,
				unknown
			> | null;
			if (!body || typeof body !== "object") {
				return new Response(
					JSON.stringify({ success: false, error: "INVALID_REQUEST_BODY" }),
					{ status: 400, headers },
				);
			}

			if (env.DB) {
				const res = await reserveBudgetInD1(env.DB as D1Database, {
					businessUnitId: body.businessUnitId as "HQ" | "MAYURIX" | "SKANDORA",
					allowanceId: String(body.allowanceId || ""),
					estimatedCostMyrSen: Number(body.estimatedCostMyrSen),
					idempotencyKey: body.idempotencyKey
						? String(body.idempotencyKey)
						: undefined,
					actorId: auth.actorId || "founder",
				});
				if (!res.success) {
					return new Response(JSON.stringify(res), { status: 400, headers });
				}
				return new Response(JSON.stringify(res), { status: 201, headers });
			}

			const res = finance.reserve({
				businessUnitId: body.businessUnitId as "HQ" | "MAYURIX" | "SKANDORA",
				allowanceId: String(body.allowanceId || ""),
				estimatedCostMyrSen: Number(body.estimatedCostMyrSen),
			});
			if (!res.success) {
				return new Response(JSON.stringify(res), { status: 400, headers });
			}
			return new Response(JSON.stringify(res), { status: 201, headers });
		}

		// 6e. Business Units Management
		if (path === "/api/v1/business-units" && method === "GET") {
			if (env.DB) {
				try {
					const units = await getBusinessUnitsFromD1(env.DB as D1Database);
					return new Response(JSON.stringify({ businessUnits: units }), {
						headers,
					});
				} catch (err) {
					console.error("[D1_BU_ERROR]", err);
					return new Response(
						JSON.stringify({ error: "DATABASE_QUERY_FAILED" }),
						{ status: 500, headers },
					);
				}
			}
			return new Response(
				JSON.stringify({
					businessUnits: [
						{
							id: "HQ",
							displayName: "Veloryn Group HQ",
							legalStatus: "working_unverified",
						},
						{
							id: "MAYURIX",
							displayName: "Mayurix Worlds",
							legalStatus: "working_unverified",
						},
						{
							id: "SKANDORA",
							displayName: "Skandora Picks",
							legalStatus: "working_unverified",
						},
					],
				}),
				{ headers },
			);
		}

		// 6f. AI Workforce Management (15 Canonical Profiles)
		if (path === "/api/v1/workforce/agents" && method === "GET") {
			if (env.DB) {
				try {
					const agents = await getAgentsFromD1(env.DB as D1Database);
					return new Response(
						JSON.stringify({ agents, count: agents.length }),
						{ headers },
					);
				} catch (err) {
					console.error("[D1_AGENTS_ERROR]", err);
					return new Response(
						JSON.stringify({ error: "DATABASE_QUERY_FAILED" }),
						{ status: 500, headers },
					);
				}
			}
			return new Response(JSON.stringify({ agents: [], count: 0 }), {
				headers,
			});
		}

		if (path.startsWith("/api/v1/workforce/agents/") && method === "PATCH") {
			const parts = path.split("/");
			const agentId = parts[parts.length - 1] || "";
			const body = (await request.json().catch(() => null)) as Record<
				string,
				unknown
			> | null;
			const lifecycle = body?.lifecycle;
			if (
				lifecycle !== "active" &&
				lifecycle !== "paused" &&
				lifecycle !== "retired"
			) {
				return new Response(JSON.stringify({ error: "INVALID_LIFECYCLE" }), {
					status: 400,
					headers,
				});
			}
			if (env.DB) {
				const res = await updateAgentLifecycleInD1(
					env.DB as D1Database,
					agentId,
					lifecycle,
					auth.actorId || "founder",
				);
				if (!res.success)
					return new Response(JSON.stringify(res), { status: 400, headers });
				return new Response(JSON.stringify(res), { headers });
			}
			return new Response(
				JSON.stringify({ success: true, agentId, lifecycle }),
				{ headers },
			);
		}

		// 6f-1. Agent Memories & Knowledge Management
		if (path.startsWith("/api/v1/workforce/agents/") && path.endsWith("/memories") && method === "GET") {
			const parts = path.split("/");
			const agentId = parts[parts.length - 2] || "";
			if (env.DB) {
				try {
					const memories = await getAgentMemoriesFromD1(env.DB as D1Database, agentId);
					return new Response(JSON.stringify({ memories, count: memories.length }), { headers });
				} catch (err) {
					console.error("[D1_MEMORIES_ERROR]", err);
					return new Response(JSON.stringify({ error: "DATABASE_QUERY_FAILED" }), { status: 500, headers });
				}
			}
			return new Response(JSON.stringify({ memories: [], count: 0 }), { headers });
		}

		// 6f-2. Agent Metrics & Token/Quota Usage Tracking
		if (path === "/api/v1/workforce/metrics" && method === "GET") {
			if (env.DB) {
				try {
					const metrics = await getAgentMetricsFromD1(env.DB as D1Database);
					return new Response(JSON.stringify({ metrics, count: metrics.length }), { headers });
				} catch (err) {
					console.error("[D1_METRICS_ERROR]", err);
					return new Response(JSON.stringify({ error: "DATABASE_QUERY_FAILED" }), { status: 500, headers });
				}
			}
			return new Response(JSON.stringify({ metrics: [], count: 0 }), { headers });
		}

		// 6f-3. Model Catalog & Free-Tier Policies
		if (path === "/api/v1/workforce/models" && method === "GET") {
			if (env.DB) {
				try {
					const catalog = await getModelCatalogFromD1(env.DB as D1Database);
					return new Response(JSON.stringify({ models: catalog, count: catalog.length }), { headers });
				} catch (err) {
					console.error("[D1_MODELS_ERROR]", err);
					return new Response(JSON.stringify({ error: "DATABASE_QUERY_FAILED" }), { status: 500, headers });
				}
			}
			return new Response(JSON.stringify({ models: [], count: 0 }), { headers });
		}

		// 6f-4. Task Deliverables Retrieval
		if (path === "/api/v1/workforce/deliverables" && method === "GET") {
			if (env.DB) {
				try {
					const deliverables = await getTaskDeliverablesFromD1(env.DB as D1Database);
					return new Response(JSON.stringify({ deliverables, count: deliverables.length }), { headers });
				} catch (err) {
					console.error("[D1_DELIVERABLES_ERROR]", err);
					return new Response(JSON.stringify({ error: "DATABASE_QUERY_FAILED" }), { status: 500, headers });
				}
			}
			return new Response(JSON.stringify({ deliverables: [], count: 0 }), { headers });
		}

		// 6f-4b. Daily AI Quota & Free Neurons Telemetry
		if (path === "/api/v1/workforce/quotas" && method === "GET") {
			if (env.DB) {
				try {
					await recoverAbandonedInferenceReservationsInD1(env.DB as D1Database);
					const quotas = await getDailyAiQuotaFromD1(env.DB as D1Database);
					return new Response(JSON.stringify({ quotas }), { headers });
				} catch (err) {
					console.error("[D1_QUOTAS_ERROR]", err);
					return new Response(JSON.stringify({ error: "DATABASE_QUERY_FAILED" }), { status: 500, headers });
				}
			}
			return new Response(JSON.stringify({ quotas: { dateUtc: "today", neuronsConsumed: 0, neuronCeiling: 10000, activeInferences: 0 } }), { headers });
		}

		// 6f-5. Autonomous Task Execution Engine
		if (path.startsWith("/api/v1/workforce/tasks/") && path.endsWith("/execute") && method === "POST") {
			const parts = path.split("/");
			const taskId = parts[parts.length - 2] || "";
			const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
			if (env.DB) {
				try {
					const result = await executeAgentTask(
						env.DB as D1Database,
						taskId,
						auth.actorId || "founder",
						body?.instruction ? String(body.instruction) : undefined,
						env as unknown as { AI?: WorkerAiBinding;[key: string]: unknown }
					);
					if (!result.success) {
						return new Response(JSON.stringify(result), { status: 400, headers });
					}
					return new Response(JSON.stringify(result), { status: 200, headers });
				} catch (err) {
					console.error("[TASK_EXECUTION_ERROR]", err);
					return new Response(
						JSON.stringify({ error: err instanceof Error ? err.message : "TASK_EXECUTION_FAILED" }),
						{ status: 500, headers }
					);
				}
			}
			return new Response(JSON.stringify({ success: true, taskId }), { headers });
		}

		// 6f-6. Multi-Agent Collaborative Meetings
		if (path === "/api/v1/workforce/meetings/run" && method === "POST") {
			const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
			if (!body?.title || !body?.businessUnitId || !Array.isArray(body?.agenda)) {
				return new Response(JSON.stringify({ error: "MISSING_MEETING_PARAMETERS" }), { status: 400, headers });
			}
			if (env.DB) {
				try {
					const result = await executeCollaborativeMeeting(
						env.DB as D1Database,
						{
							meetingId: body.meetingId ? String(body.meetingId) : undefined,
							title: String(body.title),
							businessUnitId: body.businessUnitId as "HQ" | "MAYURIX" | "SKANDORA",
							agenda: body.agenda as string[],
							participants: Array.isArray(body.participants) ? (body.participants as string[]) : undefined
						},
						env as unknown as { AI?: WorkerAiBinding;[key: string]: unknown }
					);
					return new Response(JSON.stringify(result), { status: 200, headers });
				} catch (err) {
					console.error("[MEETING_RUN_ERROR]", err);
					return new Response(
						JSON.stringify({ error: err instanceof Error ? err.message : "MEETING_EXECUTION_FAILED" }),
						{ status: 500, headers }
					);
				}
			}
			return new Response(JSON.stringify({ success: true }), { headers });
		}

		// 6f-7. Meeting Transcript Retrieval
		if (path.startsWith("/api/v1/workforce/meetings/") && path.endsWith("/transcript") && method === "GET") {
			const parts = path.split("/");
			const meetingId = parts[parts.length - 2] || "";
			if (env.DB) {
				try {
					const transcript = await getMeetingTranscriptsFromD1(env.DB as D1Database, meetingId);
					return new Response(JSON.stringify({ transcript, count: transcript.length }), { headers });
				} catch (err) {
					console.error("[D1_TRANSCRIPTS_ERROR]", err);
					return new Response(JSON.stringify({ error: "DATABASE_QUERY_FAILED" }), { status: 500, headers });
				}
			}
			return new Response(JSON.stringify({ transcript: [], count: 0 }), { headers });
		}

		// 6f-8. Inter-Agent Chat with Security Filtering & Genuine Reasoning
		if (path === "/api/v1/workforce/chat" && method === "POST") {
			const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
			if (!body?.message || !body?.agentId) {
				return new Response(JSON.stringify({ error: "MISSING_CHAT_PARAMETERS" }), { status: 400, headers });
			}
			const securityCheck = validateAgentInput(String(body.message));
			if (!securityCheck.safe) {
				return new Response(
					JSON.stringify({
						success: false,
						error: `SECURITY_VIOLATION: ${securityCheck.violationCode}`,
						reasons: securityCheck.reasons
					}),
					{ status: 400, headers }
				);
			}
			const agentId = String(body.agentId);
			const agent = WORKFORCE_ROSTER[agentId];
			let replyText = `Acknowledged by ${agentId}. Guidelines verified under universal system policy.`;
			if (agent) {
				try {
					const chatInf = await executeModelInference(
						env as unknown as { AI?: WorkerAiBinding;[key: string]: unknown },
						[
							{ role: "system", content: `${UNIVERSAL_SYSTEM_POLICY}\nYou are ${agent.roleName} (${agent.id}). Respond concisely and professionally in persona to an internal staff inquiry.` },
							{ role: "user", content: securityCheck.sanitizedText }
						],
						{ maxTokens: 256, temperature: 0.3 }
					);
					if (chatInf?.text) {
						replyText = chatInf.text.trim();
					}
				} catch {
					// Fallback to standard policy acknowledgment if offline
				}
			}
			return new Response(
				JSON.stringify({
					success: true,
					sender: auth.actorId || "founder",
					agentId: body.agentId,
					sanitizedMessage: securityCheck.sanitizedText,
					reply: replyText
				}),
				{ headers }
			);
		}

		// 6f-9. High-Integrity Autonomous Workforce Demonstration (Strictly Requires Valid Founder Application Session)
		if (path === "/api/v1/workforce/demonstrate" && method === "POST") {
			if (!auth.valid || auth.role !== "founder" || auth.claims?.type !== "veloryn_app_session") {
				return new Response(
					JSON.stringify({
						error: "FOUNDER_SESSION_REQUIRED",
						message: "Autonomous workforce demonstration strictly requires an authenticated Founder application session.",
					}),
					{ status: 401, headers },
				);
			}
			if (!env.DB) {
				return new Response(
					JSON.stringify({ error: "DATABASE_NOT_BOUND" }),
					{ status: 500, headers },
				);
			}

			try {
				const runTs = Date.now();
				const nowUtc = new Date(runTs).toISOString();
				// 1. Task 1: Mayurix Worlds Folklore Pilot Episode Script
				const taskId1 = `TASK-G3-DEMO-MAYURIX-${runTs}`;
				await (env.DB as D1Database).prepare(
					`INSERT INTO tasks (id, business_unit_id, title, priority, status, owner_agent_id, created_at_utc, updated_at_utc)
					 VALUES (?, 'MAYURIX', 'Pilot Episode Script: The Keris of the Sang Nila Utama', 1, 'in_progress', 'AG-CREAT-001', ?, ?)
					 ON CONFLICT(id) DO UPDATE SET status = 'in_progress', updated_at_utc = excluded.updated_at_utc`
				).bind(taskId1, nowUtc, nowUtc).run();

				const task1Res = await executeAgentTask(
					env.DB as D1Database,
					taskId1,
					auth.actorId || "founder",
					"Draft a comprehensive 3-act pilot episode script integrating Malay folklore, historical grounding, and narrative dramatic tension.",
					env as unknown as { AI?: WorkerAiBinding;[key: string]: unknown }
				);

				// 2. Task 2: Skandora Picks Commercial Curation & Affiliate Dossier
				const taskId2 = `TASK-G3-DEMO-SKANDORA-${runTs}`;
				await (env.DB as D1Database).prepare(
					`INSERT INTO tasks (id, business_unit_id, title, priority, status, owner_agent_id, created_at_utc, updated_at_utc)
					 VALUES (?, 'SKANDORA', 'Commercial Analysis & Curation: Premium Multi-Clad Stainless Steel Cookware', 1, 'in_progress', 'AG-AFF-001', ?, ?)
					 ON CONFLICT(id) DO UPDATE SET status = 'in_progress', updated_at_utc = excluded.updated_at_utc`
				).bind(taskId2, nowUtc, nowUtc).run();

				const task2Res = await executeAgentTask(
					env.DB as D1Database,
					taskId2,
					auth.actorId || "founder",
					"Conduct a deep commercial and affiliate analysis of multi-clad stainless cookware with affiliate conversion projections.",
					env as unknown as { AI?: WorkerAiBinding;[key: string]: unknown }
				);

				// 3. Meeting 1: Mayurix Pilot Production Meeting
				const meeting1Res = await executeCollaborativeMeeting(
					env.DB as D1Database,
					{
						meetingId: `MTG-G3-DEMO-MAYURIX-${runTs}`,
						title: "Mayurix Worlds: Pilot Drama Script Review & Cultural Grounding",
						businessUnitId: "MAYURIX",
						agenda: [
							"Evaluate narrative pacing and character arcs",
							"Verify historical and folklore fidelity with Sejarah Melayu",
							"Confirm production feasibility and render budget"
						],
						participants: ["AG-COO-001", "AG-STRAT-001", "AG-CREAT-001", "AG-HIST-001", "AG-FIN-001", "AG-QA-001"]
					},
					env as unknown as { AI?: WorkerAiBinding;[key: string]: unknown }
				);

				// 4. Meeting 2: Skandora Commercial Curation Meeting
				const meeting2Res = await executeCollaborativeMeeting(
					env.DB as D1Database,
					{
						meetingId: `MTG-G3-DEMO-SKANDORA-${runTs}`,
						title: "Skandora Picks: Q1 Commercial Curation & High-Yield Affiliate Strategy",
						businessUnitId: "SKANDORA",
						agenda: [
							"Review commercial performance of premium home goods series",
							"Validate affiliate commission structures and vendor compliance",
							"Establish zero-cost promotional schedule across social channels"
						],
						participants: ["AG-COO-001", "AG-STRAT-001", "AG-AFF-001", "AG-BD-001", "AG-FIN-001", "AG-QA-001"]
					},
					env as unknown as { AI?: WorkerAiBinding;[key: string]: unknown }
				);

				// 5. Fetch updated daily quota
				const quota = await getDailyAiQuotaFromD1(env.DB as D1Database);

				// 6. Record demonstration execution event in immutable audit log
				try {
					const lastEvent = await (env.DB as D1Database)
						.prepare('SELECT event_digest FROM event_log ORDER BY rowid DESC LIMIT 1')
						.first<{ event_digest: string }>();
					const prevDigest = lastEvent?.event_digest || 'GENESIS_DIGEST_VELORYN_G1_ACCEPTED';
					const auditStmt = await prepareAuditEventStatement(
						env.DB as D1Database,
						{
							eventType: 'workforce.demonstration.executed',
							actorType: 'founder',
							actorId: auth.actorId || 'founder',
							businessUnitId: 'HQ',
							correlationId: `DEMO-${runTs}`,
							payload: {
								runTs,
								taskId1,
								taskId2,
								task1Digest: task1Res.sha256Digest,
								task2Digest: task2Res.sha256Digest,
								meeting1Turns: meeting1Res.totalTurns,
								meeting2Turns: meeting2Res.totalTurns,
								neuronsConsumed: quota.neuronsConsumed
							},
							outcome: 'success'
						},
						prevDigest
					);
					await auditStmt.statement.run();
				} catch (auditErr) {
					console.warn('[DEMO_AUDIT_LOG_WARNING]', auditErr);
				}

				return new Response(
					JSON.stringify({
						success: true,
						timestampUtc: new Date().toISOString(),
						provider: task1Res.providerUsed || "cloudflare_workers_ai_binding",
						isMeasured: task1Res.isMeasured,
						task1: task1Res,
						task2: task2Res,
						meeting1: meeting1Res,
						meeting2: meeting2Res,
						quota
					}),
					{ status: 200, headers }
				);
			} catch (err) {
				console.error("[WORKFORCE_DEMONSTRATION_ERROR]", err);
				return new Response(
					JSON.stringify({
						success: false,
						error: err instanceof Error ? err.message : "DEMONSTRATION_EXECUTION_FAILED"
					}),
					{ status: 500, headers }
				);
			}
		}

		// 6g. Task Management
		if (path === "/api/v1/tasks" && method === "GET") {
			if (env.DB) {
				try {
					const tasks = await getTasksFromD1(env.DB as D1Database);
					return new Response(JSON.stringify({ tasks, count: tasks.length }), {
						headers,
					});
				} catch (err) {
					console.error("[D1_TASKS_ERROR]", err);
					return new Response(
						JSON.stringify({ error: "DATABASE_QUERY_FAILED" }),
						{ status: 500, headers },
					);
				}
			}
			return new Response(JSON.stringify({ tasks: [], count: 0 }), { headers });
		}

		if (path === "/api/v1/tasks" && method === "POST") {
			const body = (await request.json().catch(() => null)) as Record<
				string,
				unknown
			> | null;
			if (!body?.title || !body?.businessUnitId) {
				return new Response(JSON.stringify({ error: "MISSING_TASK_FIELDS" }), {
					status: 400,
					headers,
				});
			}
			if (env.DB) {
				const res = await createTaskInD1(env.DB as D1Database, {
					businessUnitId: body.businessUnitId as "HQ" | "MAYURIX" | "SKANDORA",
					title: String(body.title),
					priority: typeof body.priority === "number" ? body.priority : 3,
					ownerAgentId: body.ownerAgentId ? String(body.ownerAgentId) : null,
					dependenciesJson: Array.isArray(body.dependenciesJson)
						? (body.dependenciesJson as string[])
						: [],
					actorId: auth.actorId || "founder",
				});
				if (!res.success)
					return new Response(JSON.stringify(res), { status: 400, headers });
				return new Response(JSON.stringify(res), { status: 201, headers });
			}
			return new Response(JSON.stringify({ success: true }), {
				status: 201,
				headers,
			});
		}

		if (path.startsWith("/api/v1/tasks/") && method === "PATCH") {
			const parts = path.split("/");
			const taskId = parts[parts.length - 1] || "";
			const body = (await request.json().catch(() => null)) as Record<
				string,
				unknown
			> | null;
			if (!body?.status || typeof body.status !== "string") {
				return new Response(JSON.stringify({ error: "MISSING_STATUS" }), {
					status: 400,
					headers,
				});
			}
			if (env.DB) {
				const res = await updateTaskStatusInD1(
					env.DB as D1Database,
					taskId,
					body.status as
					| "draft"
					| "queued"
					| "running"
					| "awaiting_review"
					| "blocked"
					| "failed"
					| "done",
					auth.actorId || "founder",
				);
				if (!res.success)
					return new Response(JSON.stringify(res), { status: 400, headers });
				return new Response(JSON.stringify(res), { headers });
			}
			return new Response(
				JSON.stringify({ success: true, taskId, status: body.status }),
				{ headers },
			);
		}

		// 6h. Meetings & Strategic Sessions
		if (path === "/api/v1/meetings" && method === "GET") {
			if (env.DB) {
				try {
					const meetings = await getMeetingsFromD1(env.DB as D1Database);
					return new Response(
						JSON.stringify({ meetings, count: meetings.length }),
						{ headers },
					);
				} catch (err) {
					console.error("[D1_MEETINGS_ERROR]", err);
					return new Response(
						JSON.stringify({ error: "DATABASE_QUERY_FAILED" }),
						{ status: 500, headers },
					);
				}
			}
			return new Response(JSON.stringify({ meetings: [], count: 0 }), {
				headers,
			});
		}

		// 6i. Approvals Governance
		if (path === "/api/v1/approvals" && method === "GET") {
			if (env.DB) {
				try {
					const approvals = await getApprovalsFromD1(env.DB as D1Database);
					return new Response(
						JSON.stringify({ approvals, count: approvals.length }),
						{ headers },
					);
				} catch (err) {
					console.error("[D1_APPROVALS_ERROR]", err);
					return new Response(
						JSON.stringify({ error: "DATABASE_QUERY_FAILED" }),
						{ status: 500, headers },
					);
				}
			}
			return new Response(JSON.stringify({ approvals: [], count: 0 }), {
				headers,
			});
		}

		if (
			path.startsWith("/api/v1/approvals/") &&
			path.endsWith("/decide") &&
			method === "POST"
		) {
			const parts = path.split("/");
			const approvalId = parts[parts.length - 2] || "";
			const body = (await request.json().catch(() => null)) as Record<
				string,
				unknown
			> | null;
			const decision = body?.decision;
			if (decision !== "approved" && decision !== "rejected") {
				return new Response(JSON.stringify({ error: "INVALID_DECISION" }), {
					status: 400,
					headers,
				});
			}
			if (env.DB) {
				const res = await decideApprovalInD1(
					env.DB as D1Database,
					approvalId,
					decision,
					auth.actorId || "founder",
				);
				if (!res.success)
					return new Response(JSON.stringify(res), { status: 400, headers });
				return new Response(JSON.stringify(res), { headers });
			}
			return new Response(
				JSON.stringify({ success: true, approvalId, decision }),
				{ headers },
			);
		}

		// 6j. Activity Centre & Audit Event Log
		if (path === "/api/v1/events" && method === "GET") {
			if (env.DB) {
				try {
					const events = await getEventLogFromD1(env.DB as D1Database);
					return new Response(
						JSON.stringify({ events, count: events.length }),
						{ headers },
					);
				} catch (err) {
					console.error("[D1_EVENTS_ERROR]", err);
					return new Response(
						JSON.stringify({ error: "DATABASE_QUERY_FAILED" }),
						{ status: 500, headers },
					);
				}
			}
			return new Response(JSON.stringify({ events: [], count: 0 }), {
				headers,
			});
		}

		if (path === "/api/v1/events/verify" && method === "GET") {
			if (env.DB) {
				try {
					const chainResult = await verifyEventChainInD1(env.DB as D1Database);
					return new Response(JSON.stringify(chainResult), { headers });
				} catch (err) {
					return new Response(
						JSON.stringify({ valid: false, error: (err as Error).message }),
						{ status: 500, headers },
					);
				}
			}
			return new Response(
				JSON.stringify({ valid: true, eventCount: 0, mode: "simulated" }),
				{ headers },
			);
		}

		// Stage G4.2: Domain Pipelines, Series Bibles, Product Dossiers, Rights Manifests & QA Gates
		if (path === "/api/v1/g4/prompts" && method === "GET") {
			if (!env.DB) return new Response(JSON.stringify({ prompts: [] }), { headers });
			const prompts = await listActivePromptsFromD1(env.DB as D1Database);
			return new Response(JSON.stringify({ prompts, count: prompts.length }), { headers });
		}

		if (path === "/api/v1/g4/series-bibles" && method === "GET") {
			if (!env.DB) return new Response(JSON.stringify({ seriesBibles: [] }), { headers });
			const seriesBibles = await getSeriesBiblesFromD1(env.DB as D1Database);
			return new Response(JSON.stringify({ seriesBibles, count: seriesBibles.length }), { headers });
		}

		if (path === "/api/v1/g4/series-bibles" && method === "POST") {
			if (!env.DB) return new Response(JSON.stringify({ error: "D1_REQUIRED" }), { status: 500, headers });
			const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
			if (!body?.title || !body?.category || !body?.logline) {
				return new Response(JSON.stringify({ error: "MISSING_SERIES_BIBLE_FIELDS" }), { status: 400, headers });
			}
			try {
				const bible = await createSeriesBibleInD1(env.DB as D1Database, {
					businessUnitId: String(body.businessUnitId || "MAYURIX"),
					title: String(body.title),
					category: body.category as "FRUIT_HUMAN" | "ANIMAL_HUMAN" | "REALISTIC_HUMAN" | "FOLKLORE_FANTASY",
					logline: String(body.logline),
					worldRules: (body.worldRules as Record<string, unknown>) || {},
					characterBible: Array.isArray(body.characterBible) ? (body.characterBible as Array<{ name: string; role: string; visualTraits: string; voiceTone?: string }>) : [],
					episodeTimeline: Array.isArray(body.episodeTimeline) ? (body.episodeTimeline as Array<{ episodeNumber: number; title: string; summary: string }>) : [],
					inventedVsFactual: (body.inventedVsFactual as { creativeElements: string[]; factualReferences: string[] }) || { creativeElements: [], factualReferences: [] },
					createdByAgentId: body.createdByAgentId ? String(body.createdByAgentId) : "AG-HIST-001",
				});
				return new Response(JSON.stringify({ success: true, seriesBible: bible }), { status: 201, headers });
			} catch (err) {
				const msg = (err as Error).message;
				const status = msg.includes("BUSINESS_UNIT_ISOLATION_VIOLATION") ? 403 : 400;
				return new Response(JSON.stringify({ error: msg }), { status, headers });
			}
		}

		if (path === "/api/v1/g4/product-dossiers" && method === "GET") {
			if (!env.DB) return new Response(JSON.stringify({ productDossiers: [] }), { headers });
			const productDossiers = await getProductDossiersFromD1(env.DB as D1Database);
			return new Response(JSON.stringify({ productDossiers, count: productDossiers.length }), { headers });
		}

		if (path === "/api/v1/g4/product-dossiers" && method === "POST") {
			if (!env.DB) return new Response(JSON.stringify({ error: "D1_REQUIRED" }), { status: 500, headers });
			const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
			if (!body?.productName || !body?.listingId || !body?.listingUrl || !body?.sellerRef) {
				return new Response(JSON.stringify({ error: "MISSING_PRODUCT_DOSSIER_FIELDS" }), { status: 400, headers });
			}
			try {
				const dossier = await createProductDossierInD1(env.DB as D1Database, {
					businessUnitId: String(body.businessUnitId || "SKANDORA"),
					category: (body.category as "desk_tech" | "home_kitchen" | "travel_convenience") || "desk_tech",
					productName: String(body.productName),
					listingId: String(body.listingId),
					listingUrl: String(body.listingUrl),
					sellerRef: String(body.sellerRef),
					priceSnapshotMyrSen: typeof body.priceSnapshotMyrSen === "number" ? body.priceSnapshotMyrSen : 0,
					commissionRateBps: typeof body.commissionRateBps === "number" ? body.commissionRateBps : 0,
					risksAndRefunds: (body.risksAndRefunds as Record<string, unknown>) || {},
					claimsManifest: Array.isArray(body.claimsManifest) ? (body.claimsManifest as Array<{ claimText: string; claimType: "verified_spec" | "seller_claim"; evidenceRef: string }>) : [],
				});
				return new Response(JSON.stringify({ success: true, productDossier: dossier }), { status: 201, headers });
			} catch (err) {
				const msg = (err as Error).message;
				const status = msg.includes("BUSINESS_UNIT_ISOLATION_VIOLATION") ? 403 : 400;
				return new Response(JSON.stringify({ error: msg }), { status, headers });
			}
		}

		if (path === "/api/v1/g4/rights-manifests" && method === "GET") {
			if (!env.DB) return new Response(JSON.stringify({ rightsManifests: [] }), { headers });
			const rightsManifests = await getRightsManifestsFromD1(env.DB as D1Database);
			return new Response(JSON.stringify({ rightsManifests, count: rightsManifests.length }), { headers });
		}

		if (path === "/api/v1/g4/rights-manifests" && method === "POST") {
			if (!env.DB) return new Response(JSON.stringify({ error: "D1_REQUIRED" }), { status: 500, headers });
			const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
			if (!body?.licenseType || !body?.sourceUrl || !body?.authorOrLicensor || !body?.sha256Digest) {
				return new Response(JSON.stringify({ error: "MISSING_RIGHTS_MANIFEST_FIELDS" }), { status: 400, headers });
			}
			const manifest = await createRightsManifestInD1(env.DB as D1Database, {
				businessUnitId: (body.businessUnitId as "HQ" | "MAYURIX" | "SKANDORA") || "MAYURIX",
				subjectType: (body.subjectType as "media_asset" | "content_item" | "audio_track" | "product_media") || "content_item",
				licenseType: String(body.licenseType),
				sourceUrl: String(body.sourceUrl),
				authorOrLicensor: String(body.authorOrLicensor),
				commercialUseAllowed: Boolean(body.commercialUseAllowed),
				sha256Digest: String(body.sha256Digest),
				verificationStatus: (body.verificationStatus as "pending" | "verified" | "rejected") || "pending",
				verifiedByAgentId: body.verifiedByAgentId ? String(body.verifiedByAgentId) : null,
			});
			return new Response(JSON.stringify({ success: true, rightsManifest: manifest }), { status: 201, headers });
		}

		if (path === "/api/v1/g4/content-items" && method === "GET") {
			if (!env.DB) return new Response(JSON.stringify({ contentItems: [] }), { headers });
			const contentItems = await getContentItemsFromD1(env.DB as D1Database);
			return new Response(JSON.stringify({ contentItems, count: contentItems.length }), { headers });
		}

		if (path === "/api/v1/g4/pipelines/mayurix/prepare" && method === "POST") {
			if (!env.DB) return new Response(JSON.stringify({ error: "D1_REQUIRED" }), { status: 500, headers });
			const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
			if (!body?.seriesId || !body?.title || !body?.scriptPayload) {
				return new Response(JSON.stringify({ error: "MISSING_MAYURIX_PIPELINE_FIELDS" }), { status: 400, headers });
			}
			try {
				const result = await prepareMayurixProductionPipeline(env.DB as D1Database, {
					businessUnitId: String(body.businessUnitId || "MAYURIX"),
					seriesId: String(body.seriesId),
					rightsManifestId: body.rightsManifestId ? String(body.rightsManifestId) : null,
					title: String(body.title),
					scriptPayload: body.scriptPayload as Record<string, unknown>,
					actorId: auth.actorId || "founder",
				});
				return new Response(JSON.stringify(result), { status: result.passed ? 200 : 422, headers });
			} catch (err) {
				const msg = (err as Error).message;
				const status = msg.includes("BUSINESS_UNIT_ISOLATION_VIOLATION") ? 403 : 400;
				return new Response(JSON.stringify({ error: msg }), { status, headers });
			}
		}

		if (path === "/api/v1/g4/pipelines/skandora/prepare" && method === "POST") {
			if (!env.DB) return new Response(JSON.stringify({ error: "D1_REQUIRED" }), { status: 500, headers });
			const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
			if (!body?.dossierId || !body?.title || !body?.scriptPayload) {
				return new Response(JSON.stringify({ error: "MISSING_SKANDORA_PIPELINE_FIELDS" }), { status: 400, headers });
			}
			try {
				const result = await prepareSkandoraProductionPipeline(env.DB as D1Database, {
					businessUnitId: String(body.businessUnitId || "SKANDORA"),
					dossierId: String(body.dossierId),
					rightsManifestId: body.rightsManifestId ? String(body.rightsManifestId) : null,
					title: String(body.title),
					scriptPayload: body.scriptPayload as Record<string, unknown>,
					actorId: auth.actorId || "founder",
				});
				return new Response(JSON.stringify(result), { status: result.passed ? 200 : 422, headers });
			} catch (err) {
				const msg = (err as Error).message;
				const status = msg.includes("BUSINESS_UNIT_ISOLATION_VIOLATION") ? 403 : 400;
				return new Response(JSON.stringify({ error: msg }), { status, headers });
			}
		}

		if (path === "/api/v1/g4/media-assets" && method === "GET") {
			if (!env.DB) return new Response(JSON.stringify({ mediaAssets: [] }), { headers });
			const mediaAssets = await getMediaAssetsFromD1(env.DB as D1Database);
			return new Response(JSON.stringify({ mediaAssets, count: mediaAssets.length }), { headers });
		}

		if (path === "/api/v1/g4/render/prepare" && method === "POST") {
			if (!env.DB) return new Response(JSON.stringify({ error: "D1_REQUIRED" }), { status: 500, headers });
			const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
			if (!body?.contentId || !body?.businessUnitId) {
				return new Response(JSON.stringify({ error: "MISSING_RENDER_PREPARE_FIELDS" }), { status: 400, headers });
			}
			const precheck = await validateBeforeRender(env.DB as D1Database, {
				contentId: String(body.contentId),
				businessUnitId: body.businessUnitId as "MAYURIX" | "SKANDORA",
				providerId: body.providerId ? String(body.providerId) : undefined,
				isPaidProvider: Boolean(body.isPaidProvider),
				captions: Array.isArray(body.captions) ? (body.captions as Array<{ startSec: number; endSec: number; text: string }>) : undefined,
			});
			const status = precheck.allowed
				? 200
				: precheck.defects.some((d) => d.includes("BUSINESS_UNIT_ISOLATION_VIOLATION"))
				? 403
				: 422;
			return new Response(JSON.stringify(precheck), { status, headers });
		}

		if (path === "/api/v1/g4/render/complete" && method === "POST") {
			if (!env.DB) return new Response(JSON.stringify({ error: "D1_REQUIRED" }), { status: 500, headers });
			const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
			if (!body?.contentId || !body?.businessUnitId || !body?.storageRef || !body?.sha256Digest) {
				return new Response(JSON.stringify({ error: "MISSING_RENDER_COMPLETE_FIELDS" }), { status: 400, headers });
			}
			const result = await registerRenderedMasterInD1(env.DB as D1Database, {
				contentId: String(body.contentId),
				businessUnitId: body.businessUnitId as "MAYURIX" | "SKANDORA",
				storageBackend: (body.storageBackend as "local_ci_artifact" | "r2_bucket" | "cloud_render_worker" | "external_signed_ref") || "local_ci_artifact",
				storageRef: String(body.storageRef),
				sha256Digest: String(body.sha256Digest),
				byteSize: typeof body.byteSize === "number" ? body.byteSize : 0,
				sourceProvider: String(body.sourceProvider || "ffmpeg_tier1_zero_cost"),
				technicalMetadata: body.technicalMetadata as MediaRenderResult["technicalMetadata"],
				captionText: body.captionText ? String(body.captionText) : undefined,
				actorId: auth.actorId || "founder",
			});
			return new Response(JSON.stringify(result), { status: result.success ? 201 : 422, headers });
		}

		// MVP-2A: Founder-Authenticated Persistent Render Jobs
		if (path === "/api/v1/g4/render/jobs" && method === "GET") {
			if (!env.DB) return new Response(JSON.stringify({ renderJobs: [] }), { headers });
			const jobs = await listRenderJobsFromD1(env.DB as D1Database);
			return new Response(JSON.stringify({ renderJobs: jobs, count: jobs.length }), { headers });
		}

		if (path === "/api/v1/g4/render/jobs" && method === "POST") {
			if (!env.DB) return new Response(JSON.stringify({ error: "D1_REQUIRED" }), { status: 500, headers });
			const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
			if (!body?.contentId || !body?.businessUnitId || !body?.scriptSha256 || !body?.shotPlanSha256 || !Array.isArray(body?.scenes)) {
				return new Response(JSON.stringify({ error: "MISSING_RENDER_JOB_FIELDS" }), { status: 400, headers });
			}
			const result = await createOrGetRenderJobInD1(env.DB as D1Database, {
				contentId: String(body.contentId),
				businessUnitId: body.businessUnitId as "MAYURIX" | "SKANDORA",
				scriptSha256: String(body.scriptSha256),
				shotPlanSha256: String(body.shotPlanSha256),
				scenes: body.scenes as RenderSceneSpec[],
				assetRequirements: Array.isArray(body.assetRequirements) ? (body.assetRequirements as ExternalAssetInput[]) : undefined,
				voiceProfile: body.voiceProfile ? String(body.voiceProfile) : undefined,
				language: body.language ? String(body.language) : undefined,
				disclosureText: body.disclosureText ? String(body.disclosureText) : undefined,
				requireExternalProvenance: Boolean(body.requireExternalProvenance),
				actorId: auth.actorId || "founder",
			});
			return new Response(JSON.stringify(result), { status: result.httpStatus, headers });
		}

		const renderTransitionMatch = /^\/api\/v1\/g4\/render\/jobs\/([^/]+)\/transition$/.exec(path);
		if (renderTransitionMatch && method === "POST") {
			if (!env.DB) return new Response(JSON.stringify({ error: "D1_REQUIRED" }), { status: 500, headers });
			const jobId = decodeURIComponent(renderTransitionMatch[1] || "");
			const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
			if (!body?.businessUnitId || !body?.toStatus) {
				return new Response(JSON.stringify({ error: "MISSING_RENDER_TRANSITION_FIELDS" }), { status: 400, headers });
			}
			const result = await transitionRenderJobInD1(env.DB as D1Database, {
				jobId,
				businessUnitId: body.businessUnitId as "MAYURIX" | "SKANDORA",
				toStatus: body.toStatus as RenderJobStatus,
				actorId: auth.actorId || "founder",
				errorReason: body.errorReason ? String(body.errorReason) : undefined,
			});
			return new Response(JSON.stringify(result), { status: result.httpStatus, headers });
		}

		// MVP-2B.5: Mayurix Creative Studio (Story, Character, World Bibles & Storyboard)
		if (path === "/api/v1/mayurix/story-bibles" && method === "POST") {
			if (!env.DB) return new Response(JSON.stringify({ error: "D1_REQUIRED" }), { status: 500, headers });
			const body = (await request.json().catch(() => null)) as MayurixStoryBible | null;
			if (!body) return new Response(JSON.stringify({ error: "INVALID_JSON" }), { status: 400, headers });
			const res = await saveStoryBibleInD1(env.DB as D1Database, body, auth.actorId || "founder");
			return new Response(JSON.stringify(res), { status: res.httpStatus, headers });
		}

		if (path === "/api/v1/mayurix/characters" && method === "POST") {
			if (!env.DB) return new Response(JSON.stringify({ error: "D1_REQUIRED" }), { status: 500, headers });
			const body = (await request.json().catch(() => null)) as MayurixCharacterBible | null;
			if (!body) return new Response(JSON.stringify({ error: "INVALID_JSON" }), { status: 400, headers });
			const res = await saveCharacterBibleInD1(env.DB as D1Database, body, auth.actorId || "founder");
			return new Response(JSON.stringify(res), { status: res.httpStatus, headers });
		}

		if (path === "/api/v1/mayurix/worlds" && method === "POST") {
			if (!env.DB) return new Response(JSON.stringify({ error: "D1_REQUIRED" }), { status: 500, headers });
			const body = (await request.json().catch(() => null)) as MayurixWorldBible | null;
			if (!body) return new Response(JSON.stringify({ error: "INVALID_JSON" }), { status: 400, headers });
			const res = await saveWorldBibleInD1(env.DB as D1Database, body, auth.actorId || "founder");
			return new Response(JSON.stringify(res), { status: res.httpStatus, headers });
		}

		if (path === "/api/v1/mayurix/objects" && method === "POST") {
			if (!env.DB) return new Response(JSON.stringify({ error: "D1_REQUIRED" }), { status: 500, headers });
			const body = (await request.json().catch(() => null)) as MayurixObjectBible | null;
			if (!body) return new Response(JSON.stringify({ error: "INVALID_JSON" }), { status: 400, headers });
			const res = await saveObjectBibleInD1(env.DB as D1Database, body, auth.actorId || "founder");
			return new Response(JSON.stringify(res), { status: res.httpStatus, headers });
		}

		if (path === "/api/v1/mayurix/references" && method === "POST") {
			if (!env.DB) return new Response(JSON.stringify({ error: "D1_REQUIRED" }), { status: 500, headers });
			const body = (await request.json().catch(() => null)) as CanonicalReferenceAsset | null;
			if (!body) return new Response(JSON.stringify({ error: "INVALID_JSON" }), { status: 400, headers });
			const res = await registerReferenceAssetInD1(env.DB as D1Database, body, auth.actorId || "founder");
			return new Response(JSON.stringify(res), { status: res.httpStatus, headers });
		}

		const sbVisualQaMatch = /^\/api\/v1\/mayurix\/storyboards\/([^/]+)\/visual-qa$/.exec(path);
		if (sbVisualQaMatch && method === "POST") {
			if (!env.DB) return new Response(JSON.stringify({ error: "D1_REQUIRED" }), { status: 500, headers });
			const storyboardId = decodeURIComponent(sbVisualQaMatch[1] || "");
			const body = (await request.json().catch(() => null)) as {
				shotInspections?: ShotVisualInspection[];
				requireReferenceConditioningForCharactersAndObjects?: boolean;
			} | null;
			if (!body || !Array.isArray(body.shotInspections)) {
				return new Response(JSON.stringify({ error: "MISSING_SHOT_INSPECTIONS" }), { status: 400, headers });
			}
			const res = await saveVisualQaReviewInD1(env.DB as D1Database, {
				storyboardId,
				shotInspections: body.shotInspections,
				requireReferenceConditioningForCharactersAndObjects: Boolean(body.requireReferenceConditioningForCharactersAndObjects),
				actorId: auth.actorId || "founder",
			});
			return new Response(JSON.stringify(res), { status: res.httpStatus, headers });
		}

		if (path === "/api/v1/mayurix/storyboards" && method === "POST") {
			if (!env.DB) return new Response(JSON.stringify({ error: "D1_REQUIRED" }), { status: 500, headers });
			const body = (await request.json().catch(() => null)) as { storyId?: string } | null;
			if (!body?.storyId) return new Response(JSON.stringify({ error: "MISSING_STORY_ID" }), { status: 400, headers });
			const res = await createAndSaveStoryboardInD1(env.DB as D1Database, String(body.storyId), auth.actorId || "founder");
			return new Response(JSON.stringify(res), { status: res.httpStatus, headers });
		}

		const sbActionMatch = /^\/api\/v1\/mayurix\/storyboards\/([^/]+)\/action$/.exec(path);
		if (sbActionMatch && method === "POST") {
			if (!env.DB) return new Response(JSON.stringify({ error: "D1_REQUIRED" }), { status: 500, headers });
			const storyboardId = decodeURIComponent(sbActionMatch[1] || "");
			const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
			if (!body?.action) return new Response(JSON.stringify({ error: "MISSING_STORYBOARD_ACTION" }), { status: 400, headers });
			const res = await applyStoryboardActionInD1(env.DB as D1Database, {
				storyboardId,
				action: body.action as "approve" | "reject" | "edit_prompt" | "reorder_shots" | "replace_shot",
				shotId: body.shotId ? String(body.shotId) : undefined,
				newPrompt: body.newPrompt ? String(body.newPrompt) : undefined,
				orderedShotIds: Array.isArray(body.orderedShotIds) ? (body.orderedShotIds as string[]) : undefined,
				replacementShot: body.replacementShot as DirectorShot | undefined,
				actorId: auth.actorId || "founder",
			});
			return new Response(JSON.stringify(res), { status: res.httpStatus, headers });
		}

		// MVP-2B.6: RM0 Provider-Ready Cinematic Engine Routes
		if (path === "/api/v1/mayurix/cinematic/status" && method === "GET") {
			return new Response(JSON.stringify(getCinematicEngineStatusSummary()), { status: 200, headers });
		}

		if (path === "/api/v1/mayurix/cinematic/budgets" && method === "POST") {
			if (
				!auth.valid ||
				auth.role !== "founder" ||
				auth.claims?.type !== "veloryn_app_session" ||
				!auth.actorId
			) {
				return new Response(
					JSON.stringify({
						error: "FOUNDER_AUTHORITY_REQUIRED",
						message: "Creating or modifying an approved production budget strictly requires an authenticated Founder application session.",
					}),
					{ status: 403, headers },
				);
			}
			if (!env.DB) return new Response(JSON.stringify({ error: "D1_REQUIRED" }), { status: 500, headers });
			const body = (await request.json().catch(() => null)) as {
				businessUnitId?: "MAYURIX" | "SKANDORA";
				episodeId?: string;
				approvedBudgetSen?: number;
				approvedProviders?: VideoProviderId[];
			} | null;
			if (!body?.episodeId || !body?.businessUnitId || typeof body.approvedBudgetSen !== "number") {
				return new Response(JSON.stringify({ error: "MISSING_BUDGET_FIELDS" }), { status: 400, headers });
			}
			const res = await createProductionBudgetInD1(env.DB as D1Database, {
				businessUnitId: body.businessUnitId,
				episodeId: String(body.episodeId),
				approvedBudgetSen: body.approvedBudgetSen,
				approvedProviders: Array.isArray(body.approvedProviders) ? body.approvedProviders : [],
				actorId: auth.actorId,
			});
			return new Response(JSON.stringify(res), { status: res.httpStatus, headers });
		}

		if (path === "/api/v1/mayurix/cinematic/shots" && method === "POST") {
			if (!env.DB) return new Response(JSON.stringify({ error: "D1_REQUIRED" }), { status: 500, headers });
			const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
			if (!body?.businessUnitId || !body?.storyboardId || !body?.episodeId || !body?.shotId || !body?.state || !body?.motionSpec) {
				return new Response(JSON.stringify({ error: "MISSING_VIDEO_SHOT_FIELDS" }), { status: 400, headers });
			}
			const res = await createOrUpdateVideoShotInD1(env.DB as D1Database, {
				businessUnitId: body.businessUnitId as "MAYURIX" | "SKANDORA",
				storyboardId: String(body.storyboardId),
				episodeId: String(body.episodeId),
				shotId: String(body.shotId),
				orderIndex: Number(body.orderIndex || 1),
				state: body.state as VideoAssetState,
				providerId: body.providerId ? (String(body.providerId) as VideoProviderId) : undefined,
				modelId: body.modelId ? String(body.modelId) : undefined,
				estimatedCostSen: Number(body.estimatedCostSen || 0),
				actualCostSen: Number(body.actualCostSen || 0),
				isMockFixture: Boolean(body.isMockFixture),
				motionSpec: body.motionSpec as CanonicalMotionSpec,
				outputAsset: body.outputAsset as Record<string, unknown> | undefined,
				agentAttribution: body.agentAttribution as AgentAttributionRecord | undefined,
				actorId: auth.actorId || "founder",
			});
			return new Response(JSON.stringify(res), { status: res.httpStatus, headers });
		}

		const cinShotTransMatch = /^\/api\/v1\/mayurix\/cinematic\/shots\/([^/]+)\/transition$/.exec(path);
		if (cinShotTransMatch && method === "POST") {
			if (!env.DB) return new Response(JSON.stringify({ error: "D1_REQUIRED" }), { status: 500, headers });
			const shotId = decodeURIComponent(cinShotTransMatch[1] || "");
			const body = (await request.json().catch(() => null)) as { episodeId?: string; toState?: VideoAssetState; rejectionReason?: string } | null;
			if (!body?.episodeId || !body?.toState) {
				return new Response(JSON.stringify({ error: "MISSING_TRANSITION_FIELDS" }), { status: 400, headers });
			}
			const res = await transitionVideoShotInD1(env.DB as D1Database, {
				episodeId: String(body.episodeId),
				shotId,
				toState: body.toState,
				rejectionReason: body.rejectionReason,
				actorId: auth.actorId || "founder",
			});
			return new Response(JSON.stringify(res), { status: res.httpStatus, headers });
		}

		const cinShotRetryMatch = /^\/api\/v1\/mayurix\/cinematic\/shots\/([^/]+)\/retry$/.exec(path);
		if (cinShotRetryMatch && method === "POST") {
			if (!env.DB) return new Response(JSON.stringify({ error: "D1_REQUIRED" }), { status: 500, headers });
			const shotId = decodeURIComponent(cinShotRetryMatch[1] || "");
			const body = (await request.json().catch(() => null)) as { episodeId?: string } | null;
			if (!body?.episodeId) return new Response(JSON.stringify({ error: "MISSING_EPISODE_ID" }), { status: 400, headers });
			const res = await retrySingleVideoShotInD1(env.DB as D1Database, {
				episodeId: String(body.episodeId),
				shotId,
				actorId: auth.actorId || "founder",
			});
			return new Response(JSON.stringify(res), { status: res.httpStatus, headers });
		}

		const cinEpRevMatch = /^\/api\/v1\/mayurix\/cinematic\/episodes\/([^/]+)\/revision$/.exec(path);
		if (cinEpRevMatch && method === "POST") {
			if (
				!auth.valid ||
				auth.role !== "founder" ||
				auth.claims?.type !== "veloryn_app_session" ||
				!auth.actorId
			) {
				return new Response(
					JSON.stringify({
						error: "FOUNDER_AUTHORITY_REQUIRED",
						message: "Episode approval/revision decisions strictly require an authenticated Founder application session.",
					}),
					{ status: 403, headers },
				);
			}
			if (!env.DB) return new Response(JSON.stringify({ error: "D1_REQUIRED" }), { status: 500, headers });
			const episodeId = decodeURIComponent(cinEpRevMatch[1] || "");
			const body = (await request.json().catch(() => null)) as {
				businessUnitId?: "MAYURIX" | "SKANDORA";
				storyboardId?: string;
				decision?: "APPROVE" | "REQUEST_REVISION" | "REJECT";
				targetShotIds?: string[];
				feedback?: string;
			} | null;
			if (!body?.businessUnitId || !body?.storyboardId || !body?.decision || !body?.feedback) {
				return new Response(JSON.stringify({ error: "MISSING_REVISION_FIELDS" }), { status: 400, headers });
			}
			const res = await submitFounderEpisodeRevisionInD1(env.DB as D1Database, {
				businessUnitId: body.businessUnitId,
				episodeId,
				storyboardId: String(body.storyboardId),
				decision: body.decision,
				targetShotIds: Array.isArray(body.targetShotIds) ? body.targetShotIds : [],
				feedback: String(body.feedback),
				actorId: auth.actorId,
			});
			return new Response(JSON.stringify(res), { status: res.httpStatus, headers });
		}

		// MVP-2C: Off-Laptop Cloud Production Runtime Routes
		if (path === "/api/v1/cloud/runtime/manifest" && method === "GET") {
			return new Response(JSON.stringify(getProductionResourceManifest()), { status: 200, headers });
		}

		if (path === "/api/v1/cloud/jobs" && method === "POST") {
			if (!env.DB) return new Response(JSON.stringify({ error: "D1_REQUIRED" }), { status: 500, headers });
			const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
			if (!body?.businessUnitId || !body?.projectId || !body?.episodeId || !body?.jobType) {
				return new Response(JSON.stringify({ error: "MISSING_CLOUD_JOB_FIELDS" }), { status: 400, headers });
			}
			const res = await createProductionJob(
				env.DB as D1Database,
				env.VELORYN_JOBS as QueueProducerBinding | undefined,
				{
					businessUnitId: body.businessUnitId as "MAYURIX" | "SKANDORA",
					projectId: String(body.projectId),
					episodeId: String(body.episodeId),
					jobType: String(body.jobType),
					requestedByActorId: auth.actorId || "system",
					requestedByAgentId: body.requestedByAgentId ? String(body.requestedByAgentId) : undefined,
					priority: typeof body.priority === "number" ? body.priority : undefined,
					maxRetries: typeof body.maxRetries === "number" ? body.maxRetries : undefined,
					inputReference: body.inputReference ? String(body.inputReference) : undefined,
					provider: body.provider ? String(body.provider) : undefined,
					model: body.model ? String(body.model) : undefined,
					estimatedCost: typeof body.estimatedCost === "number" ? body.estimatedCost : 0,
					killSwitchActive,
				},
			);
			return new Response(JSON.stringify(res), { status: res.httpStatus, headers });
		}

		const cloudJobGetMatch = /^\/api\/v1\/cloud\/jobs\/([^/]+)$/.exec(path);
		if (cloudJobGetMatch && method === "GET") {
			if (!env.DB) return new Response(JSON.stringify({ error: "D1_REQUIRED" }), { status: 500, headers });
			const jobId = decodeURIComponent(cloudJobGetMatch[1] || "");
			const buParam = url.searchParams.get("businessUnitId") as "MAYURIX" | "SKANDORA" | null;
			const res = await getProductionJob(env.DB as D1Database, jobId, buParam || undefined);
			return new Response(JSON.stringify(res), { status: res.httpStatus, headers });
		}

		const cloudJobRetryMatch = /^\/api\/v1\/cloud\/jobs\/([^/]+)\/retry$/.exec(path);
		if (cloudJobRetryMatch && method === "POST") {
			if (!env.DB) return new Response(JSON.stringify({ error: "D1_REQUIRED" }), { status: 500, headers });
			const jobId = decodeURIComponent(cloudJobRetryMatch[1] || "");
			const res = await retryProductionStage(
				env.DB as D1Database,
				env.VELORYN_JOBS as QueueProducerBinding | undefined,
				{
				jobId,
				actorId: auth.actorId || "system",
				killSwitchActive,
			});
			return new Response(JSON.stringify(res), { status: res.httpStatus, headers });
		}

		const cloudJobCancelMatch = /^\/api\/v1\/cloud\/jobs\/([^/]+)\/cancel$/.exec(path);
		if (cloudJobCancelMatch && method === "POST") {
			if (
				!auth.valid ||
				auth.role !== "founder" ||
				auth.claims?.type !== "veloryn_app_session" ||
				!auth.actorId
			) {
				return new Response(
					JSON.stringify({ error: "FOUNDER_AUTHORITY_REQUIRED" }),
					{ status: 403, headers },
				);
			}
			if (!env.DB) return new Response(JSON.stringify({ error: "D1_REQUIRED" }), { status: 500, headers });
			const jobId = decodeURIComponent(cloudJobCancelMatch[1] || "");
			const body = (await request.json().catch(() => null)) as { reason?: string } | null;
			const res = await cancelProductionJob(env.DB as D1Database, {
				jobId,
				reason: body?.reason ? String(body.reason) : "Cancelled by Founder",
				actorId: auth.actorId,
			});
			return new Response(JSON.stringify(res), { status: res.httpStatus, headers });
		}

		// MVP-3: AI Workforce Operation & Founder Command Center Routes
		if (path === "/api/v1/workforce/registry" && method === "GET") {
			return new Response(
				JSON.stringify({
					agentCount: Object.keys(AGENT_REGISTRY).length,
					agents: Object.values(AGENT_REGISTRY),
				}),
				{ status: 200, headers },
			);
		}

		if (path === "/api/v1/workforce/command-center" && method === "GET") {
			if (!env.DB) return new Response(JSON.stringify({ error: "D1_REQUIRED" }), { status: 500, headers });
			const snap = await getFounderCommandCenterSnapshot(env.DB as D1Database, killSwitchActive);
			return new Response(JSON.stringify(snap), { status: 200, headers });
		}

		if (path === "/api/v1/workforce/objectives" && method === "POST") {
			if (!env.DB) return new Response(JSON.stringify({ error: "D1_REQUIRED" }), { status: 500, headers });
			const body = (await request.json().catch(() => null)) as {
				businessUnitId?: "HQ" | "MAYURIX" | "SKANDORA";
				founderInstruction?: string;
				priority?: number;
				constraints?: string[];
				autoRun?: boolean;
				simulateQaRevisionOnce?: boolean;
				initialDraftOverride?: Record<string, string>;
				externalUntrustedContext?: string;
			} | null;
			if (!body?.businessUnitId || !body?.founderInstruction) {
				return new Response(JSON.stringify({ error: "MISSING_OBJECTIVE_FIELDS" }), { status: 400, headers });
			}
			const created = await createCompanyObjective(env.DB as D1Database, env.AI as never, {
				businessUnitId: body.businessUnitId,
				founderInstruction: String(body.founderInstruction),
				priority: typeof body.priority === "number" ? body.priority : undefined,
				constraints: Array.isArray(body.constraints) ? body.constraints : undefined,
				actorId: auth.actorId || "founder",
				killSwitchActive,
			});
			if (!created.success || !created.objective) {
				return new Response(JSON.stringify(created), { status: created.httpStatus, headers });
			}
			if (body.autoRun === false) {
				return new Response(JSON.stringify(created), { status: 201, headers });
			}
			const runRes = await executeObjectivePipeline(env.DB as D1Database, env.AI as never, {
				objectiveId: String(created.objective.objectiveId),
				simulateQaRevisionOnce: Boolean(body.simulateQaRevisionOnce),
				initialDraftOverride: body.initialDraftOverride,
				externalUntrustedContext: body.externalUntrustedContext ? String(body.externalUntrustedContext) : undefined,
				killSwitchActive,
			});
			return new Response(
				JSON.stringify({
					success: runRes.success,
					httpStatus: 201,
					objective: created.objective,
					tasks: created.tasks,
					executionSummary: runRes,
				}),
				{ status: 201, headers },
			);
		}

		const objRunMatch = /^\/api\/v1\/workforce\/objectives\/([^/]+)\/run$/.exec(path);
		if (objRunMatch && method === "POST") {
			if (!env.DB) return new Response(JSON.stringify({ error: "D1_REQUIRED" }), { status: 500, headers });
			const objectiveId = decodeURIComponent(objRunMatch[1] || "");
			const body = (await request.json().catch(() => null)) as {
				simulateQaRevisionOnce?: boolean;
				initialDraftOverride?: Record<string, string>;
				externalUntrustedContext?: string;
			} | null;
			const runRes = await executeObjectivePipeline(env.DB as D1Database, env.AI as never, {
				objectiveId,
				simulateQaRevisionOnce: Boolean(body?.simulateQaRevisionOnce),
				initialDraftOverride: body?.initialDraftOverride,
				externalUntrustedContext: body?.externalUntrustedContext ? String(body.externalUntrustedContext) : undefined,
				killSwitchActive,
			});
			return new Response(JSON.stringify(runRes), { status: runRes.httpStatus, headers });
		}

		const escDecideMatch = /^\/api\/v1\/workforce\/escalations\/([^/]+)\/decide$/.exec(path);
		if (escDecideMatch && method === "POST") {
			if (
				!auth.valid ||
				auth.role !== "founder" ||
				auth.claims?.type !== "veloryn_app_session" ||
				!auth.actorId
			) {
				return new Response(JSON.stringify({ error: "FOUNDER_AUTHORITY_REQUIRED" }), { status: 403, headers });
			}
			if (!env.DB) return new Response(JSON.stringify({ error: "D1_REQUIRED" }), { status: 500, headers });
			const escalationId = decodeURIComponent(escDecideMatch[1] || "");
			const body = (await request.json().catch(() => null)) as {
				decision?: "APPROVED" | "REJECTED" | "REVISION_REQUESTED";
				notes?: string;
			} | null;
			if (!body?.decision) {
				return new Response(JSON.stringify({ error: "MISSING_ESCALATION_DECISION" }), { status: 400, headers });
			}
			const res = await decideFounderEscalation(env.DB as D1Database, {
				escalationId,
				decision: body.decision,
				notes: body.notes,
				actorId: auth.actorId,
			});
			return new Response(JSON.stringify(res), { status: res.httpStatus, headers });
		}

		// MVP-4 Founder Operating Console Unified Snapshot & Actions
		if (path === "/api/v1/founder/operating-console" && method === "GET") {
			if (!env.DB) return new Response(JSON.stringify({ error: "D1_REQUIRED" }), { status: 500, headers });
			const snap = await getFounderOperatingConsoleSnapshot(env.DB as D1Database, {
				FAL_KEY: env.FAL_KEY,
				KILL_SWITCH_ACTIVE: emergency.killSwitchActive || killSwitchActive,
				PUBLISHING_ENABLED: env.PUBLISHING_ENABLED,
			});
			return new Response(JSON.stringify(snap), { status: 200, headers });
		}

		if (path === "/api/v1/founder/skandora/product-input" && method === "POST") {
			if (
				!auth.valid ||
				auth.role !== "founder" ||
				auth.claims?.type !== "veloryn_app_session" ||
				!auth.actorId
			) {
				return new Response(JSON.stringify({ error: "FOUNDER_AUTHORITY_REQUIRED" }), { status: 403, headers });
			}
			if (!env.DB) return new Response(JSON.stringify({ error: "D1_REQUIRED" }), { status: 500, headers });
			const body = (await request.json().catch(() => null)) as {
				listingUrl?: string;
				priceMyr?: string | number;
				affiliateLink?: string;
				productName?: string;
				listingId?: string;
			} | null;
			const res = await saveSkandoraProductInputInD1(env.DB as D1Database, {
				listingUrl: String(body?.listingUrl || ""),
				priceMyr: body?.priceMyr ?? "",
				affiliateLink: String(body?.affiliateLink || ""),
				productName: body?.productName,
				listingId: body?.listingId,
				founderActorId: auth.actorId,
			});
			return new Response(JSON.stringify(res), { status: res.httpStatus, headers });
		}

		if (path === "/api/v1/founder/skandora/discover" && method === "POST") {
			if (!auth.valid || auth.role !== "founder" || auth.claims?.type !== "veloryn_app_session" || !auth.actorId) {
				return new Response(JSON.stringify({ error: "FOUNDER_AUTHORITY_REQUIRED" }), { status: 403, headers });
			}
			if (!env.DB) return new Response(JSON.stringify({ error: "D1_REQUIRED" }), { status: 500, headers });
			const body = (await request.json().catch(() => null)) as { query?: string } | null;
			const emergency = await getEmergencyControlsFromD1(env.DB as D1Database);
			const res = await runSkandoraDiscoveryTick(env.DB as D1Database, {
				searchApiKey: env.SEARCH_API_KEY,
				query: body?.query,
				killSwitchActive: emergency.killSwitchActive || killSwitchActive,
			});
			return new Response(JSON.stringify(res), { status: 200, headers });
		}

		if (path.startsWith("/api/v1/founder/skandora/dossiers/") && path.endsWith("/verify") && method === "POST") {
			if (!auth.valid || auth.role !== "founder" || auth.claims?.type !== "veloryn_app_session" || !auth.actorId) {
				return new Response(JSON.stringify({ error: "FOUNDER_AUTHORITY_REQUIRED" }), { status: 403, headers });
			}
			if (!env.DB) return new Response(JSON.stringify({ error: "D1_REQUIRED" }), { status: 500, headers });
			const dossierId = path.split("/")[6] || "";
			const body = (await request.json().catch(() => null)) as {
				sellerRef?: string;
				stockAvailable?: boolean;
				commissionRateBps?: number;
				claims?: string[];
				affiliateLinkId?: string;
			} | null;
			const res = await verifySkandoraDossierInD1(env.DB as D1Database, {
				dossierId,
				sellerRef: String(body?.sellerRef || ""),
				stockAvailable: body?.stockAvailable === true,
				commissionRateBps: Number(body?.commissionRateBps || 0),
				claims: Array.isArray(body?.claims) ? body.claims.map(String) : [],
				affiliateLinkId: String(body?.affiliateLinkId || ""),
				actorId: auth.actorId,
			});
			return new Response(JSON.stringify(res), { status: res.httpStatus, headers });
		}

		if (path.startsWith("/api/v1/founder/skandora/dossiers/") && path.endsWith("/produce") && method === "POST") {
			if (!auth.valid || auth.role !== "founder" || auth.claims?.type !== "veloryn_app_session" || !auth.actorId) {
				return new Response(JSON.stringify({ error: "FOUNDER_AUTHORITY_REQUIRED" }), { status: 403, headers });
			}
			if (!env.DB) return new Response(JSON.stringify({ error: "D1_REQUIRED" }), { status: 500, headers });
			const dossierId = path.split("/")[6] || "";
			const res = await produceSkandoraCampaignInD1(env.DB as D1Database, {
				dossierId,
				founderActorId: auth.actorId,
			});
			return new Response(JSON.stringify(res), { status: res.httpStatus, headers });
		}

		if (path === "/api/v1/founder/episodes/import-ep001" && method === "POST") {
			if (
				!auth.valid ||
				auth.role !== "founder" ||
				auth.claims?.type !== "veloryn_app_session" ||
				!auth.actorId
			) {
				return new Response(JSON.stringify({ error: "FOUNDER_AUTHORITY_REQUIRED" }), { status: 403, headers });
			}
			if (!env.DB) return new Response(JSON.stringify({ error: "D1_REQUIRED" }), { status: 500, headers });
			const body = (await request.json().catch(() => null)) as CanonicalEpisodeImportPayload | null;
			if (!body?.episodeId || !Array.isArray(body.shots)) {
				return new Response(JSON.stringify({ error: "INVALID_IMPORT_PAYLOAD" }), { status: 400, headers });
			}
			await importMayurixEp001WithHistory(env.DB as D1Database, body);
			return new Response(JSON.stringify({ success: true, episodeId: body.episodeId }), { status: 200, headers });
		}

		if (path === "/api/v1/founder/media/assets/chunk" && method === "POST") {
			if (
				!auth.valid ||
				auth.role !== "founder" ||
				auth.claims?.type !== "veloryn_app_session" ||
				!auth.actorId
			) {
				return new Response(JSON.stringify({ error: "FOUNDER_AUTHORITY_REQUIRED" }), { status: 403, headers });
			}
			if (!env.DB) return new Response(JSON.stringify({ error: "D1_REQUIRED" }), { status: 500, headers });
			const body = (await request.json().catch(() => null)) as {
				assetKey?: string;
				episodeId?: string;
				shotId?: string;
				mimeType?: string;
				byteLength?: number;
				sha256?: string;
				chunkCount?: number;
				chunkIndex?: number;
				dataBase64?: string;
			} | null;
			if (
				!body?.assetKey ||
				!body.episodeId ||
				!body.shotId ||
				!body.mimeType ||
				typeof body.byteLength !== "number" ||
				!body.sha256 ||
				typeof body.chunkCount !== "number" ||
				typeof body.chunkIndex !== "number" ||
				!body.dataBase64
			) {
				return new Response(JSON.stringify({ error: "INVALID_MEDIA_CHUNK_PAYLOAD" }), { status: 400, headers });
			}
			await upsertCanonicalMediaAssetChunk(env.DB as D1Database, {
				assetKey: body.assetKey,
				episodeId: body.episodeId,
				shotId: body.shotId,
				mimeType: body.mimeType,
				byteLength: body.byteLength,
				sha256: body.sha256,
				chunkCount: body.chunkCount,
				chunkIndex: body.chunkIndex,
				dataBase64: body.dataBase64,
			});
			return new Response(JSON.stringify({ success: true, assetKey: body.assetKey, chunkIndex: body.chunkIndex }), { status: 200, headers });
		}

		const epContinueMatch = /^\/api\/v1\/founder\/episodes\/([^/]+)\/continue$/.exec(path);
		if (epContinueMatch && method === "POST") {
			if (
				!auth.valid ||
				auth.role !== "founder" ||
				auth.claims?.type !== "veloryn_app_session" ||
				!auth.actorId
			) {
				return new Response(JSON.stringify({ error: "FOUNDER_AUTHORITY_REQUIRED" }), { status: 403, headers });
			}
			if (!env.DB) return new Response(JSON.stringify({ error: "D1_REQUIRED" }), { status: 500, headers });
			const episodeId = decodeURIComponent(epContinueMatch[1] || "");
			const nextShot = await (env.DB as D1Database)
				.prepare("SELECT * FROM episode_shot_pipeline WHERE episode_id = ? AND status = 'WAITING_FOR_FOUNDER_RELEASE' ORDER BY shot_id ASC LIMIT 1")
				.bind(episodeId)
				.first<Record<string, unknown>>();
			if (!nextShot) {
				return new Response(
					JSON.stringify({
						success: true,
						episodeId,
						nextAction: "NO_WAITING_SHOTS",
						message: "No shots currently waiting for Founder release.",
					}),
					{ status: 200, headers }
				);
			}
			const res = await handleFounderEpisodeShotAction(env.DB as D1Database, {
				episodeId,
				shotId: String(nextShot.shot_id),
				action: "APPROVE_SPEND_AND_CONTINUE",
				founderActorId: auth.actorId,
				env: {
					FAL_KEY: env.FAL_KEY,
					VELORYN_JOBS: env.VELORYN_JOBS as { send(msg: unknown): Promise<void> } | null,
					KILL_SWITCH_ACTIVE: emergency.killSwitchActive || killSwitchActive,
					PUBLISHING_ENABLED: env.PUBLISHING_ENABLED,
				},
			});
			return new Response(
				JSON.stringify({
					...res,
					episodeId,
					shotId: String(nextShot.shot_id),
					estimatedCostUsd: Number(nextShot.estimated_cost_usd),
					estimatedCostSen: Number(nextShot.estimated_cost_sen),
				}),
				{ status: res.httpStatus, headers }
			);
		}

		const shotActionMatch = /^\/api\/v1\/founder\/episodes\/([^/]+)\/shots\/([^/]+)\/action$/.exec(path);
		if (shotActionMatch && method === "POST") {
			if (
				!auth.valid ||
				auth.role !== "founder" ||
				auth.claims?.type !== "veloryn_app_session" ||
				!auth.actorId
			) {
				return new Response(JSON.stringify({ error: "FOUNDER_AUTHORITY_REQUIRED" }), { status: 403, headers });
			}
			if (!env.DB) return new Response(JSON.stringify({ error: "D1_REQUIRED" }), { status: 500, headers });
			const episodeId = decodeURIComponent(shotActionMatch[1] || "");
			const shotId = decodeURIComponent(shotActionMatch[2] || "");
			const body = (await request.json().catch(() => null)) as {
				action?: "APPROVE_SPEND_AND_CONTINUE" | "HOLD" | "CHANGE_PROVIDER" | "APPROVE" | "REGENERATE" | "REJECT";
			} | null;
			if (!body?.action) {
				return new Response(JSON.stringify({ error: "MISSING_ACTION" }), { status: 400, headers });
			}
			const res = await handleFounderEpisodeShotAction(env.DB as D1Database, {
				episodeId,
				shotId,
				action: body.action,
				founderActorId: auth.actorId,
				env: {
					FAL_KEY: env.FAL_KEY,
					VELORYN_JOBS: env.VELORYN_JOBS as { send(msg: unknown): Promise<void> } | null,
					KILL_SWITCH_ACTIVE: emergency.killSwitchActive || killSwitchActive,
					PUBLISHING_ENABLED: env.PUBLISHING_ENABLED,
				},
			});
			return new Response(JSON.stringify(res), { status: res.httpStatus, headers });
		}

		// Final Productization: Operating Policy, Episode Assembly & Decision, Autonomous Loop, Diagnostics
		if (path === "/api/v1/founder/operating-policy" && method === "GET") {
			if (!env.DB) return new Response(JSON.stringify({ error: "D1_REQUIRED" }), { status: 500, headers });
			const policy = await getOperatingPolicy(env.DB as D1Database, "MAYURIX");
			return new Response(JSON.stringify({ success: true, policy }), { status: 200, headers });
		}

		if (path === "/api/v1/founder/operating-policy" && method === "POST") {
			if (
				!auth.valid ||
				auth.role !== "founder" ||
				auth.claims?.type !== "veloryn_app_session" ||
				!auth.actorId
			) {
				return new Response(JSON.stringify({ error: "FOUNDER_AUTHORITY_REQUIRED" }), { status: 403, headers });
			}
			if (!env.DB) return new Response(JSON.stringify({ error: "D1_REQUIRED" }), { status: 500, headers });
			const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
			if (!body) return new Response(JSON.stringify({ error: "INVALID_BODY" }), { status: 400, headers });
			const res = await upsertOperatingPolicy(env.DB as D1Database, {
				businessUnitId: body.businessUnitId === "SKANDORA" ? "SKANDORA" : "MAYURIX",
				autonomousEnabled: Boolean(body.autonomousEnabled),
				maxSpendPerEpisodeSen: Number(body.maxSpendPerEpisodeSen || 500),
				maxSpendPerDaySen: Number(body.maxSpendPerDaySen || 1500),
				maxSpendPerWeekSen: Number(body.maxSpendPerWeekSen || 4500),
				maxSpendPerMonthSen: Number(body.maxSpendPerMonthSen || 10000),
				maxConcurrentEpisodes: Number(body.maxConcurrentEpisodes || 1),
				preferredProvider: String(body.preferredProvider || "fal"),
				preferredModel: String(body.preferredModel || "minimax/h3-max-turbo/image-to-video"),
				maxAutomaticRetries: Number(body.maxAutomaticRetries ?? 2),
				targetEpisodeDurationSec: Number(body.targetEpisodeDurationSec || 24),
				targetPublishingFrequency: String(body.targetPublishingFrequency || "2_per_week"),
				minQaThreshold: Number(body.minQaThreshold || 0.85),
				founderActorId: auth.actorId,
			});
			return new Response(JSON.stringify(res), { status: res.httpStatus, headers });
		}

		if (path.startsWith("/api/v1/founder/episodes/") && path.endsWith("/assemble") && method === "POST") {
			if (
				!auth.valid ||
				auth.role !== "founder" ||
				auth.claims?.type !== "veloryn_app_session" ||
				!auth.actorId
			) {
				return new Response(JSON.stringify({ error: "FOUNDER_AUTHORITY_REQUIRED" }), { status: 403, headers });
			}
			if (!env.DB) return new Response(JSON.stringify({ error: "D1_REQUIRED" }), { status: 500, headers });
			const episodeId = path.split("/")[5] || "";
			if (!episodeId) {
				return new Response(JSON.stringify({ error: "EPISODE_ID_REQUIRED" }), { status: 400, headers });
			}
			const emergency = await getEmergencyControlsFromD1(env.DB as D1Database);
			const res = await requestEpisodeAssembly(env.DB as D1Database, {
				episodeId,
				requestedByActorId: auth.actorId,
				queue: env.VELORYN_JOBS as { send(msg: unknown): Promise<void> } | null,
				killSwitchActive: emergency.killSwitchActive || killSwitchActive,
			});
			return new Response(JSON.stringify(res), { status: res.httpStatus, headers });
		}

		if (path.startsWith("/api/v1/founder/episodes/") && path.endsWith("/decision") && method === "POST") {
			if (
				!auth.valid ||
				auth.role !== "founder" ||
				auth.claims?.type !== "veloryn_app_session" ||
				!auth.actorId
			) {
				return new Response(JSON.stringify({ error: "FOUNDER_AUTHORITY_REQUIRED" }), { status: 403, headers });
			}
			if (!env.DB) return new Response(JSON.stringify({ error: "D1_REQUIRED" }), { status: 500, headers });
			const episodeId = path.split("/")[5] || "";
			const body = (await request.json().catch(() => null)) as { decision?: string; notes?: string } | null;
			const decision =
				body?.decision === "APPROVE_EPISODE" || body?.decision === "REQUEST_REVISION" || body?.decision === "REJECT_EPISODE"
					? body.decision
					: null;
			if (!episodeId || !decision) {
				return new Response(JSON.stringify({ error: "INVALID_EPISODE_DECISION" }), { status: 400, headers });
			}
			const emergency = await getEmergencyControlsFromD1(env.DB as D1Database);
			const res = await submitEpisodeFounderDecision(env.DB as D1Database, {
				episodeId,
				decision,
				notes: body?.notes,
				founderActorId: auth.actorId,
				ai: env.AI as WorkerAiBinding | undefined,
				queue: env.VELORYN_JOBS as { send(msg: unknown): Promise<void> } | undefined,
				killSwitchActive: Boolean(emergency.killSwitchActive),
			});
			return new Response(JSON.stringify(res), { status: res.httpStatus, headers });
		}

		if (path === "/api/v1/founder/mayurix/loop-tick" && method === "POST") {
			if (
				!auth.valid ||
				auth.role !== "founder" ||
				auth.claims?.type !== "veloryn_app_session" ||
				!auth.actorId
			) {
				return new Response(JSON.stringify({ error: "FOUNDER_AUTHORITY_REQUIRED" }), { status: 403, headers });
			}
			if (!env.DB) return new Response(JSON.stringify({ error: "D1_REQUIRED" }), { status: 500, headers });
			const emergency = await getEmergencyControlsFromD1(env.DB as D1Database);
			const res = await runMayurixAutonomousLoopTick(env.DB as D1Database, {
				triggerSource: "FOUNDER_TRIGGER",
				killSwitchActive: emergency.killSwitchActive || killSwitchActive,
				ai: env.AI as WorkerAiBinding | undefined,
				queue: env.VELORYN_JOBS as { send(msg: unknown): Promise<void> } | null,
				falKey: env.FAL_KEY,
				searchApiKey: env.SEARCH_API_KEY,
				youtubeApiKey: env.YOUTUBE_API_KEY,
			});
			return new Response(JSON.stringify({ success: true, ...res }), { status: 200, headers });
		}

		if (path === "/api/v1/founder/diagnostics" && method === "GET") {
			if (
				!auth.valid ||
				auth.role !== "founder" ||
				auth.claims?.type !== "veloryn_app_session" ||
				!auth.actorId
			) {
				return new Response(JSON.stringify({ error: "FOUNDER_AUTHORITY_REQUIRED" }), { status: 403, headers });
			}
			if (!env.DB) return new Response(JSON.stringify({ error: "D1_REQUIRED" }), { status: 500, headers });
			const emergency = await getEmergencyControlsFromD1(env.DB as D1Database);
			const diag = await getDiagnosticsSnapshot(
				env.DB as D1Database,
				{
					FAL_KEY: env.FAL_KEY,
					VELORYN_JOBS: env.VELORYN_JOBS,
					AI: env.AI,
					KILL_SWITCH_ACTIVE: emergency.killSwitchActive || killSwitchActive,
				},
				{
					severity: url.searchParams.get("severity") || undefined,
					businessUnitId: url.searchParams.get("businessUnitId") || undefined,
					episodeId: url.searchParams.get("episodeId") || undefined,
					agentId: url.searchParams.get("agentId") || undefined,
					jobId: url.searchParams.get("jobId") || undefined,
					provider: url.searchParams.get("provider") || undefined,
					queueName: url.searchParams.get("queueName") || undefined,
					correlationId: url.searchParams.get("correlationId") || undefined,
				}
			);
			const financeCanonical = await getCanonicalFinanceProjection(env.DB as D1Database);
			return new Response(JSON.stringify({ success: true, ...diag, financeCanonical }), { status: 200, headers });
		}

		// Stage G4.4: Founder Hash-Bound Approval, Integrity Check & G4 Queue Dispatch
		if (
			path.startsWith("/api/v1/g4/content-items/") &&
			path.endsWith("/decide") &&
			method === "POST"
		) {
			if (!env.DB) return new Response(JSON.stringify({ error: "D1_REQUIRED" }), { status: 500, headers });
			const parts = path.split("/");
			const contentId = parts[5] || "";
			const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
			const decision = body?.decision === "approved" ? "approved" : body?.decision === "rejected" ? "rejected" : null;
			if (!contentId || !decision) {
				return new Response(JSON.stringify({ error: "INVALID_APPROVAL_DECISION" }), { status: 400, headers });
			}
			if (decision === "approved" && body?.visualQaConfirmed !== true) {
				return new Response(
					JSON.stringify({
						success: false,
						contentId,
						decision,
						error: "FOUNDER_VISUAL_QA_REQUIRED: Approval requires visualQaConfirmed === true.",
					}),
					{ status: 400, headers }
				);
			}
			const result = await decideContentItemApprovalInD1(env.DB as D1Database, {
				contentId,
				decision,
				actorId: auth.actorId || "founder",
				visualQaConfirmed: body?.visualQaConfirmed === true,
				notes: body?.notes ? String(body.notes) : undefined,
			});
			return new Response(JSON.stringify(result), { status: result.success ? 200 : 422, headers });
		}

		if (
			path.startsWith("/api/v1/g4/content-items/") &&
			path.endsWith("/verify-approval") &&
			method === "GET"
		) {
			if (!env.DB) return new Response(JSON.stringify({ error: "D1_REQUIRED" }), { status: 500, headers });
			const parts = path.split("/");
			const contentId = parts[5] || "";
			const result = await verifyContentApprovalIntegrityInD1(env.DB as D1Database, contentId);
			return new Response(JSON.stringify(result), { status: result.valid ? 200 : 422, headers });
		}

		if (path === "/api/v1/g4/jobs/enqueue" && method === "POST") {
			if (!env.DB) return new Response(JSON.stringify({ error: "D1_REQUIRED" }), { status: 500, headers });
			const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
			if (!body?.type || !body?.contentId) {
				return new Response(JSON.stringify({ error: "MISSING_G4_JOB_FIELDS" }), { status: 400, headers });
			}
			if (body.isPaidOperation || body.isPublishing) {
				return new Response(
					JSON.stringify({ error: "FORBIDDEN_OPERATION: Paid and publishing jobs are blocked in G4." }),
					{ status: 403, headers }
				);
			}
			const jobId = `JOB-G4-${Date.now()}-${Math.random().toString(36).substring(2, 6).toUpperCase()}`;
			const idempotencyKey = body.idempotencyKey ? String(body.idempotencyKey) : `IDEMP-${jobId}`;
			const queueMsg: QueueMessagePayload = {
				jobId,
				type: String(body.type),
				idempotencyKey,
				isPaidOperation: false,
				isPublishing: false,
				payload: {
					contentId: String(body.contentId),
					businessUnitId: String(body.businessUnitId || "MAYURIX"),
				},
				timestampUtc: new Date().toISOString(),
			};
			if (env.VELORYN_JOBS && typeof (env.VELORYN_JOBS as { send?: unknown }).send === "function") {
				await (env.VELORYN_JOBS as { send: (m: unknown) => Promise<void> }).send(queueMsg);
			}
			return new Response(JSON.stringify({ success: true, jobId, idempotencyKey, queued: true }), { status: 202, headers });
		}

		// Stage G5.1: Internal Integration Backbone (Platform-Agnostic, Internal-Only)
		if (path === "/api/v1/g5/distribution-packages" && method === "GET") {
			if (!env.DB) return new Response(JSON.stringify({ error: "D1_REQUIRED" }), { status: 500, headers });
			const packages = await getDistributionPackagesFromD1(env.DB as D1Database);
			return new Response(JSON.stringify({ distributionPackages: packages, publishingEnabled: false }), { headers });
		}

		if (path === "/api/v1/g5/distribution/prepare" && method === "POST") {
			if (!env.DB) return new Response(JSON.stringify({ error: "D1_REQUIRED" }), { status: 500, headers });
			const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
			if (!body?.contentId || !body?.businessUnitId) {
				return new Response(JSON.stringify({ error: "MISSING_DISTRIBUTION_PREP_FIELDS" }), { status: 400, headers });
			}
			if (body.isPaidOperation || body.isPublishing) {
				return new Response(
					JSON.stringify({ error: "FORBIDDEN_OPERATION: Paid operations and public publishing are blocked in G5.1." }),
					{ status: 403, headers }
				);
			}
			const result = await prepareDistributionPackageInD1(env.DB as D1Database, {
				contentId: String(body.contentId),
				businessUnitId: String(body.businessUnitId) as "MAYURIX" | "SKANDORA",
				targetChannelType: body.targetChannelType ? String(body.targetChannelType) : undefined,
				affiliateLinkId: body.affiliateLinkId ? String(body.affiliateLinkId) : undefined,
				taskId: body.taskId ? String(body.taskId) : undefined,
				idempotencyKey: body.idempotencyKey ? String(body.idempotencyKey) : undefined,
				actorId: auth.actorId || "AG-DIST-001",
			});
			const distHttpStatus = result.success
				? (result.idempotentReplay ? 200 : 201)
				: result.status === "blocked_kill_switch"
				? 423
				: String(result.error || "").startsWith("BUSINESS_UNIT_ISOLATION")
				? 403
				: String(result.error || "").startsWith("CONTENT_ITEM_NOT_FOUND")
				? 404
				: 422;
			return new Response(JSON.stringify(result), { status: distHttpStatus, headers });
		}

		if (path === "/api/v1/g5/affiliate-links" && method === "GET") {
			if (!env.DB) return new Response(JSON.stringify({ error: "D1_REQUIRED" }), { status: 500, headers });
			const links = await getAffiliateLinksFromD1(env.DB as D1Database);
			return new Response(JSON.stringify({ affiliateLinks: links }), { headers });
		}

		if (path === "/api/v1/g5/affiliate-links" && method === "POST") {
			if (!env.DB) return new Response(JSON.stringify({ error: "D1_REQUIRED" }), { status: 500, headers });
			const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
			if (!body?.productDossierId || !body?.destinationUrl || !body?.disclosureText) {
				return new Response(JSON.stringify({ error: "MISSING_AFFILIATE_LINK_FIELDS" }), { status: 400, headers });
			}
			const result = await prepareAffiliateLinkInD1(env.DB as D1Database, {
				businessUnitId: String(body.businessUnitId || "SKANDORA"),
				productDossierId: String(body.productDossierId),
				destinationUrl: String(body.destinationUrl),
				disclosureText: String(body.disclosureText),
				programType: body.programType ? String(body.programType) : undefined,
				actorId: auth.actorId || "AG-AFF-001",
			});
			return new Response(JSON.stringify(result), { status: result.success ? 201 : 422, headers });
		}

		if (path === "/api/v1/g5/notifications" && method === "GET") {
			if (!env.DB) return new Response(JSON.stringify({ error: "D1_REQUIRED" }), { status: 500, headers });
			const notifications = await getNotificationsFromD1(env.DB as D1Database);
			return new Response(JSON.stringify({ notifications }), { headers });
		}

		if (path === "/api/v1/g5/notifications/dispatch" && method === "POST") {
			if (!env.DB) return new Response(JSON.stringify({ error: "D1_REQUIRED" }), { status: 500, headers });
			const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
			if (!body?.notificationType || !body?.dedupKey) {
				return new Response(JSON.stringify({ error: "MISSING_NOTIFICATION_FIELDS" }), { status: 400, headers });
			}
			const res = await dispatchInternalNotificationInD1(env.DB as D1Database, {
				notificationType: String(body.notificationType),
				dedupKey: String(body.dedupKey),
				recipientRef: body.recipientRef ? String(body.recipientRef) : "founder",
				actorId: auth.actorId || "AG-DIST-001",
				businessUnitId: (body.businessUnitId as "HQ" | "MAYURIX" | "SKANDORA") || "HQ",
			});
			return new Response(JSON.stringify({ success: true, ...res }), { status: res.created ? 201 : 200, headers });
		}

		if (path === "/api/v1/g5/jobs/enqueue" && method === "POST") {
			if (!env.DB) return new Response(JSON.stringify({ error: "D1_REQUIRED" }), { status: 500, headers });
			const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
			if (!body?.type || !body?.contentId) {
				return new Response(JSON.stringify({ error: "MISSING_G5_JOB_FIELDS" }), { status: 400, headers });
			}
			if (body.isPaidOperation || body.isPublishing) {
				return new Response(
					JSON.stringify({ error: "FORBIDDEN_OPERATION: Paid operations and public publishing are blocked in G5.1." }),
					{ status: 403, headers }
				);
			}
			if (String(body.type) !== "G5_DISTRIBUTION_PREP") {
				return new Response(
					JSON.stringify({ error: `UNSUPPORTED_G5_1_JOB_TYPE: ${String(body.type)} (G5.1 supports G5_DISTRIBUTION_PREP only)` }),
					{ status: 400, headers }
				);
			}
			const jobId = `JOB-G5-${Date.now()}-${Math.random().toString(36).substring(2, 6).toUpperCase()}`;
			const idempotencyKey = body.idempotencyKey ? String(body.idempotencyKey) : `IDEMP-${jobId}`;
			const queueMsg: QueueMessagePayload = {
				jobId,
				type: "G5_DISTRIBUTION_PREP",
				idempotencyKey,
				isPaidOperation: false,
				isPublishing: false,
				payload: {
					contentId: String(body.contentId),
					businessUnitId: String(body.businessUnitId || "MAYURIX"),
					targetChannelType: body.targetChannelType ? String(body.targetChannelType) : "platform_agnostic_draft",
					affiliateLinkId: body.affiliateLinkId ? String(body.affiliateLinkId) : undefined,
				},
				timestampUtc: new Date().toISOString(),
			};
			if (env.VELORYN_JOBS && typeof (env.VELORYN_JOBS as { send?: unknown }).send === "function") {
				await (env.VELORYN_JOBS as { send: (m: unknown) => Promise<void> }).send(queueMsg);
			}
			return new Response(JSON.stringify({ success: true, jobId, idempotencyKey, queued: true }), { status: 202, headers });
		}

		// Stage G5.2: External Adapter, OAuth PKCE, Encrypted Token Vault & Untrusted Sanitization
		if (path === "/api/v1/g5/social-accounts" && method === "GET") {
			if (!env.DB) return new Response(JSON.stringify({ error: "D1_REQUIRED" }), { status: 500, headers });
			const accounts = await getSocialAccountsFromD1(env.DB as D1Database);
			return new Response(JSON.stringify({ socialAccounts: accounts }), { headers });
		}

		if (path === "/api/v1/g5/social-accounts" && method === "POST") {
			if (!env.DB) return new Response(JSON.stringify({ error: "D1_REQUIRED" }), { status: 500, headers });
			const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
			const bu = String(body?.businessUnitId || "");
			const platform = String(body?.platform || "");
			if (!["HQ", "MAYURIX", "SKANDORA"].includes(bu) || !["youtube", "tiktok", "affiliate", "email_notification"].includes(platform)) {
				return new Response(JSON.stringify({ error: "INVALID_SOCIAL_ACCOUNT_FIELDS" }), { status: 400, headers });
			}
			const account = await createSocialAccountInD1(env.DB as D1Database, {
				businessUnitId: bu as "HQ" | "MAYURIX" | "SKANDORA",
				platform: platform as SupportedPlatform,
				opaqueAccountRef: String(body?.opaqueAccountRef || `mock-${bu.toLowerCase()}-${platform}`),
				permissions: Array.isArray(body?.permissions) ? body.permissions.map(String) : [],
				actorId: auth.actorId || "founder",
			});
			return new Response(JSON.stringify({ success: true, account }), { status: 201, headers });
		}

		if (path.startsWith("/api/v1/g5/social-accounts/") && path.endsWith("/revoke") && method === "POST") {
			if (!env.DB) return new Response(JSON.stringify({ error: "D1_REQUIRED" }), { status: 500, headers });
			const parts = path.split("/");
			const accountId = parts[5] || "";
			const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
			const res = await revokeEncryptedTokenInD1(env.DB as D1Database, {
				socialAccountId: accountId,
				businessUnitId: body?.businessUnitId ? (String(body.businessUnitId) as "HQ" | "MAYURIX" | "SKANDORA") : undefined,
				actorId: auth.actorId || "founder",
				reason: body?.reason ? String(body.reason) : undefined,
			});
			return new Response(JSON.stringify(res), { status: res.success ? 200 : 403, headers });
		}

		if (path === "/api/v1/g5/youtube/status" && method === "GET") {
			return new Response(
				JSON.stringify({
					configured: Boolean(env.YOUTUBE_CLIENT_ID && env.YOUTUBE_CLIENT_SECRET && env.TOKEN_ENCRYPTION_KEY),
					hasClientId: Boolean(env.YOUTUBE_CLIENT_ID),
					hasClientSecret: Boolean(env.YOUTUBE_CLIENT_SECRET),
					hasEncryptionKey: Boolean(env.TOKEN_ENCRYPTION_KEY),
					publishingEnabled: false,
				}),
				{ headers },
			);
		}

		if (path === "/api/v1/g5/tiktok/status" && method === "GET") {
			return new Response(
				JSON.stringify({
					configured: Boolean(env.TIKTOK_CLIENT_KEY && env.TIKTOK_CLIENT_SECRET && env.TOKEN_ENCRYPTION_KEY),
					hasClientKey: Boolean(env.TIKTOK_CLIENT_KEY),
					hasClientSecret: Boolean(env.TIKTOK_CLIENT_SECRET),
					hasEncryptionKey: Boolean(env.TOKEN_ENCRYPTION_KEY),
					publishingEnabled: false,
					workflowMode: "inbox_draft",
				}),
				{ headers },
			);
		}

		if (path === "/api/v1/g5/oauth/pkce/start" && method === "POST") {
			if (!env.DB) return new Response(JSON.stringify({ error: "D1_REQUIRED" }), { status: 500, headers });
			const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
			const bu = String(body?.businessUnitId || "");
			const platform = String(body?.platform || "");
			if (!["HQ", "MAYURIX", "SKANDORA"].includes(bu) || !platform || !body?.redirectUri) {
				return new Response(JSON.stringify({ error: "MISSING_OAUTH_PKCE_FIELDS" }), { status: 400, headers });
			}
			try {
				const scopes = Array.isArray(body.scopes) && body.scopes.length > 0
					? body.scopes.map(String)
					: platform === "youtube"
					? [
						"https://www.googleapis.com/auth/youtube.upload",
						"https://www.googleapis.com/auth/youtube.readonly",
						"https://www.googleapis.com/auth/yt-analytics.readonly",
					]
					: platform === "tiktok"
					? ["user.info.basic", "video.upload"]
					: [];
				const session = await createOAuthPkceSessionInD1(env.DB as D1Database, env.TOKEN_ENCRYPTION_KEY, {
					businessUnitId: bu as "HQ" | "MAYURIX" | "SKANDORA",
					platform,
					redirectUri: String(body.redirectUri),
					scopes,
					accountId: body.accountId ? String(body.accountId) : undefined,
					ttlSeconds: typeof body.ttlSeconds === "number" ? body.ttlSeconds : 600,
					actorId: auth.actorId || "founder",
				});
				let authorizeUrl: string | undefined;
				if (platform === "youtube" && env.YOUTUBE_CLIENT_ID) {
					const authParams = new URLSearchParams({
						client_id: env.YOUTUBE_CLIENT_ID,
						redirect_uri: String(body.redirectUri),
						response_type: "code",
						scope: scopes.join(" "),
						state: session.state,
						code_challenge: session.codeChallenge,
						code_challenge_method: "S256",
						access_type: "offline",
						prompt: "consent",
						include_granted_scopes: "true",
					});
					authorizeUrl = `https://accounts.google.com/o/oauth2/v2/auth?${authParams.toString()}`;
				} else if (platform === "tiktok" && env.TIKTOK_CLIENT_KEY) {
					const authParams = new URLSearchParams({
						client_key: env.TIKTOK_CLIENT_KEY,
						redirect_uri: String(body.redirectUri),
						response_type: "code",
						scope: scopes.join(","),
						state: session.state,
					});
					authorizeUrl = `https://www.tiktok.com/v2/auth/authorize/?${authParams.toString()}`;
				}
				return new Response(JSON.stringify({ success: true, ...session, authorizeUrl }), { status: 201, headers });
			} catch (err) {
				const msg = (err as Error).message;
				const status = msg.includes("TOKEN_ENCRYPTION_KEY") ? 500 : 403;
				return new Response(JSON.stringify({ success: false, error: msg }), { status, headers });
			}
		}

		if (path === "/api/v1/g5/oauth/pkce/callback" && method === "POST") {
			if (!env.DB) return new Response(JSON.stringify({ error: "D1_REQUIRED" }), { status: 500, headers });
			const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
			if (!body?.state || !body?.businessUnitId || !body?.platform || !body?.socialAccountId) {
				return new Response(JSON.stringify({ error: "MISSING_OAUTH_CALLBACK_FIELDS" }), { status: 400, headers });
			}
			try {
				const verified = await verifyAndConsumeOAuthCallbackInD1(env.DB as D1Database, env.TOKEN_ENCRYPTION_KEY, {
					state: String(body.state),
					businessUnitId: String(body.businessUnitId) as "HQ" | "MAYURIX" | "SKANDORA",
					platform: String(body.platform),
					targetAccountId: String(body.socialAccountId),
					expectedNonce: body.nonce ? String(body.nonce) : undefined,
				});
				if (!verified.valid) {
					return new Response(JSON.stringify({ success: false, error: verified.error }), { status: 400, headers });
				}

				let tokenPayload = {
					accessToken: `mock_access_${verified.codeChallenge?.slice(0, 12)}`,
					refreshToken: `mock_refresh_${verified.codeChallenge?.slice(0, 12)}`,
					tokenType: "Bearer",
					scopes: verified.scopes || [],
					issuedAtUtc: new Date().toISOString(),
					expiresAtUtc: new Date(Date.now() + 3600 * 1000).toISOString(),
				};
				let resolvedChannelRef: string | null = null;

				if (body.code && String(body.platform) === "youtube") {
					if (!env.YOUTUBE_CLIENT_ID || !env.YOUTUBE_CLIENT_SECRET) {
						return new Response(
							JSON.stringify({ success: false, error: "YOUTUBE_OAUTH_CREDENTIALS_MISSING" }),
							{ status: 500, headers },
						);
					}
					const tokenRes = await fetch("https://oauth2.googleapis.com/token", {
						method: "POST",
						headers: { "Content-Type": "application/x-www-form-urlencoded" },
						body: new URLSearchParams({
							code: String(body.code),
							client_id: env.YOUTUBE_CLIENT_ID,
							client_secret: env.YOUTUBE_CLIENT_SECRET,
							redirect_uri: String(body.redirectUri || "https://veloryn-portal.pages.dev/oauth/callback"),
							grant_type: "authorization_code",
							code_verifier: verified.codeVerifier || "",
						}).toString(),
					});
					const tokenData = (await tokenRes.json().catch(() => null)) as Record<string, unknown> | null;
					if (!tokenRes.ok || !tokenData?.access_token) {
						return new Response(
							JSON.stringify({
								success: false,
								error: `YOUTUBE_TOKEN_EXCHANGE_FAILED: ${String(tokenData?.error_description || tokenData?.error || tokenRes.status)}`,
							}),
							{ status: 400, headers },
						);
					}
					const expiresInSec = typeof tokenData.expires_in === "number" ? tokenData.expires_in : 3600;
					tokenPayload = {
						accessToken: String(tokenData.access_token),
						refreshToken: tokenData.refresh_token ? String(tokenData.refresh_token) : "",
						tokenType: String(tokenData.token_type || "Bearer"),
						scopes: typeof tokenData.scope === "string" ? tokenData.scope.split(" ") : verified.scopes || [],
						issuedAtUtc: new Date().toISOString(),
						expiresAtUtc: new Date(Date.now() + expiresInSec * 1000).toISOString(),
					};

					// Fetch authenticated YouTube channel identity (read-only) to bind opaqueAccountRef
					const chRes = await fetch(
						"https://www.googleapis.com/youtube/v3/channels?part=snippet&mine=true",
						{ headers: { Authorization: `Bearer ${tokenPayload.accessToken}` } },
					);
					if (chRes.ok) {
						const chData = (await chRes.json().catch(() => null)) as {
							items?: Array<{ id?: string; snippet?: { title?: string; customUrl?: string } }>;
						} | null;
						const ch = chData?.items?.[0];
						if (ch?.id) {
							resolvedChannelRef = `${ch.id}${ch.snippet?.customUrl ? ` (${ch.snippet.customUrl})` : ch.snippet?.title ? ` (${ch.snippet.title})` : ""}`;
							await (env.DB as D1Database)
								.prepare("UPDATE social_accounts SET opaque_account_ref = ? WHERE id = ?")
								.bind(resolvedChannelRef, String(body.socialAccountId))
								.run();
						}
					}
				} else if (body.code && String(body.platform) === "tiktok") {
					if (!env.TIKTOK_CLIENT_KEY || !env.TIKTOK_CLIENT_SECRET) {
						return new Response(
							JSON.stringify({ success: false, error: "TIKTOK_OAUTH_CREDENTIALS_MISSING" }),
							{ status: 500, headers },
						);
					}
					const tokenRes = await fetch("https://open.tiktokapis.com/v2/oauth/token/", {
						method: "POST",
						headers: {
							"Content-Type": "application/x-www-form-urlencoded",
							"Cache-Control": "no-cache",
						},
						body: new URLSearchParams({
							client_key: env.TIKTOK_CLIENT_KEY,
							client_secret: env.TIKTOK_CLIENT_SECRET,
							code: String(body.code),
							grant_type: "authorization_code",
							redirect_uri: String(body.redirectUri || "https://veloryn-portal.pages.dev/oauth/callback"),
						}).toString(),
					});
					const tokenData = (await tokenRes.json().catch(() => null)) as Record<string, unknown> | null;
					if (!tokenRes.ok || !tokenData?.access_token) {
						return new Response(
							JSON.stringify({
								success: false,
								error: `TIKTOK_TOKEN_EXCHANGE_FAILED: ${String(tokenData?.error_description || tokenData?.error || tokenRes.status)}`,
							}),
							{ status: 400, headers },
						);
					}
					const expiresInSec = typeof tokenData.expires_in === "number" ? tokenData.expires_in : 86400;
					tokenPayload = {
						accessToken: String(tokenData.access_token),
						refreshToken: tokenData.refresh_token ? String(tokenData.refresh_token) : "",
						tokenType: String(tokenData.token_type || "Bearer"),
						scopes:
							typeof tokenData.scope === "string"
								? tokenData.scope.split(/[,\s]+/).filter(Boolean)
								: verified.scopes || [],
						issuedAtUtc: new Date().toISOString(),
						expiresAtUtc: new Date(Date.now() + expiresInSec * 1000).toISOString(),
					};

					// Fetch authenticated TikTok user identity (read-only) to bind opaqueAccountRef
					const openIdFromToken = tokenData.open_id ? String(tokenData.open_id) : "";
					const userRes = await fetch(
						"https://open.tiktokapis.com/v2/user/info/?fields=open_id,display_name",
						{ headers: { Authorization: `Bearer ${tokenPayload.accessToken}` } },
					);
					let openId = openIdFromToken;
					let displayName = "";
					if (userRes.ok) {
						const userData = (await userRes.json().catch(() => null)) as {
							data?: { user?: { open_id?: string; display_name?: string } };
						} | null;
						const u = userData?.data?.user;
						if (u?.open_id) openId = u.open_id;
						if (u?.display_name) displayName = u.display_name;
					}
					if (openId) {
						resolvedChannelRef = `${openId}${displayName ? ` (${displayName})` : ""}`;
						await (env.DB as D1Database)
							.prepare("UPDATE social_accounts SET opaque_account_ref = ? WHERE id = ?")
							.bind(resolvedChannelRef, String(body.socialAccountId))
							.run();
					}
				}

				const vault = await storeEncryptedTokenInD1(env.DB as D1Database, env.TOKEN_ENCRYPTION_KEY, {
					socialAccountId: String(body.socialAccountId),
					businessUnitId: String(body.businessUnitId) as "HQ" | "MAYURIX" | "SKANDORA",
					platform: String(body.platform),
					payload: tokenPayload,
					actorId: auth.actorId || "founder",
				});
				return new Response(
					JSON.stringify({
						success: true,
						vaultId: vault.vaultId,
						status: vault.status,
						opaqueAccountRef: resolvedChannelRef,
						publishingMode: "disabled",
					}),
					{ status: 200, headers },
				);
			} catch (err) {
				return new Response(JSON.stringify({ success: false, error: (err as Error).message }), { status: 403, headers });
			}
		}

		if (path === "/api/v1/g5/publications/mock-draft" && method === "POST") {
			if (!env.DB) return new Response(JSON.stringify({ error: "D1_REQUIRED" }), { status: 500, headers });
			const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
			if (!body?.distributionPackageId || !body?.socialAccountId || !body?.businessUnitId) {
				return new Response(JSON.stringify({ error: "MISSING_MOCK_PUBLICATION_FIELDS" }), { status: 400, headers });
			}
			const res = await executeSafeMockPublicationInD1(env.DB as D1Database, {
				distributionPackageId: String(body.distributionPackageId),
				socialAccountId: String(body.socialAccountId),
				businessUnitId: String(body.businessUnitId) as "MAYURIX" | "SKANDORA",
				idempotencyKey: body.idempotencyKey ? String(body.idempotencyKey) : undefined,
				isPublicPublish: Boolean(body.isPublicPublish),
				isPaidOperation: Boolean(body.isPaidOperation),
				actorId: auth.actorId || "AG-DIST-001",
			});
			return new Response(JSON.stringify(res), { status: res.httpStatus, headers });
		}

		// Stage G5.5: Normalized Analytics & Revenue Foundation
		if (path === "/api/v1/g5/analytics/summary" && method === "GET") {
			if (!env.DB) return new Response(JSON.stringify({ error: "D1_REQUIRED" }), { status: 500, headers });
			const summary = await getFounderAnalyticsSummaryFromD1(env.DB as D1Database);
			return new Response(JSON.stringify(summary), { headers });
		}

		if (path === "/api/v1/g5/analytics/channel-snapshot" && method === "POST") {
			if (!env.DB) return new Response(JSON.stringify({ error: "D1_REQUIRED" }), { status: 500, headers });
			const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
			const bu = String(body?.businessUnitId || "");
			if (!["MAYURIX", "SKANDORA"].includes(bu) || !body?.publicationId || !body?.rawMetrics) {
				return new Response(JSON.stringify({ error: "MISSING_CHANNEL_SNAPSHOT_FIELDS" }), { status: 400, headers });
			}
			const res = await ingestChannelMetricSnapshotInD1(env.DB as D1Database, {
				businessUnitId: bu as "MAYURIX" | "SKANDORA",
				publicationId: String(body.publicationId),
				windowStartUtc: String(body.windowStartUtc || new Date().toISOString()),
				windowEndUtc: String(body.windowEndUtc || new Date().toISOString()),
				rawMetrics: (body.rawMetrics as Record<string, unknown>) || {},
				sourceRef: body.sourceRef ? String(body.sourceRef) : undefined,
				actorId: auth.actorId || "founder",
			});
			return new Response(JSON.stringify(res), { status: res.httpStatus, headers });
		}

		if (path === "/api/v1/g5/analytics/affiliate-entry" && method === "POST") {
			if (!env.DB) return new Response(JSON.stringify({ error: "D1_REQUIRED" }), { status: 500, headers });
			const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
			const bu = String(body?.businessUnitId || "");
			const mp = String(body?.merchantPlatform || "");
			const sm = String(body?.sourceMode || "manual_entry");
			if (
				!["HQ", "MAYURIX", "SKANDORA"].includes(bu) ||
				!["shopee_my", "lazada_my", "involve_asia", "tiktok_shop"].includes(mp) ||
				!["official_api", "verified_csv_import", "manual_entry"].includes(sm)
			) {
				return new Response(JSON.stringify({ error: "INVALID_AFFILIATE_ANALYTICS_FIELDS" }), { status: 400, headers });
			}
			const res = await ingestAffiliateAnalyticsInD1(env.DB as D1Database, {
				businessUnitId: bu as "HQ" | "MAYURIX" | "SKANDORA",
				merchantPlatform: mp as MerchantPlatform,
				sourceMode: sm as AnalyticsSourceMode,
				socialAccountId: body?.socialAccountId ? String(body.socialAccountId) : undefined,
				affiliateLinkId: body?.affiliateLinkId ? String(body.affiliateLinkId) : undefined,
				contentId: body?.contentId ? String(body.contentId) : undefined,
				subId: body?.subId ? String(body.subId) : undefined,
				windowStartUtc: String(body?.windowStartUtc || new Date().toISOString()),
				windowEndUtc: String(body?.windowEndUtc || new Date().toISOString()),
				clicks: body?.clicks,
				conversions: body?.conversions,
				commissionMyrSen: body?.commissionMyrSen,
				commissionStatus:
					body?.commissionStatus === "confirmed" || body?.commissionStatus === "rejected"
						? body.commissionStatus
						: "pending",
				observedOrEstimated: body?.observedOrEstimated === "estimated" ? "estimated" : "observed",
				sourceRef: body?.sourceRef ? String(body.sourceRef) : undefined,
				actorId: auth.actorId || "founder",
			});
			return new Response(JSON.stringify(res), { status: res.httpStatus, headers });
		}

		if (path === "/api/v1/g5/analytics/affiliate-csv-import" && method === "POST") {
			if (!env.DB) return new Response(JSON.stringify({ error: "D1_REQUIRED" }), { status: 500, headers });
			const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
			const bu = String(body?.businessUnitId || "");
			const mp = String(body?.merchantPlatform || "");
			if (
				!["HQ", "MAYURIX", "SKANDORA"].includes(bu) ||
				!["shopee_my", "lazada_my", "involve_asia", "tiktok_shop"].includes(mp) ||
				typeof body?.csvText !== "string"
			) {
				return new Response(JSON.stringify({ error: "INVALID_AFFILIATE_CSV_FIELDS" }), { status: 400, headers });
			}
			const res = await importAffiliateCsvInD1(env.DB as D1Database, {
				businessUnitId: bu as "HQ" | "MAYURIX" | "SKANDORA",
				merchantPlatform: mp as MerchantPlatform,
				csvText: body.csvText,
				sourceRef: body.sourceRef ? String(body.sourceRef) : undefined,
				actorId: auth.actorId || "founder",
			});
			return new Response(JSON.stringify(res), { status: res.httpStatus, headers });
		}

		if (path === "/api/v1/g5/sanitize/external" && method === "POST") {
			const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
			const kind = String(body?.kind || "metadata");
			const payload = (body?.payload as Record<string, unknown>) || {};
			const result =
				kind === "comment"
					? sanitizeExternalComment(payload)
					: kind === "analytics"
					? sanitizeExternalAnalytics(payload)
					: kind === "affiliate"
					? sanitizeExternalAffiliatePayload(payload)
					: sanitizeExternalMetadata(payload);
			return new Response(JSON.stringify(result), { status: result.safe ? 200 : 422, headers });
		}

		if (path === "/api/v1/publications" && method === "POST") {
			if (emergency.pausePublishingActive || pausePublishingActive) {
				return new Response(
					JSON.stringify({ error: "PUBLISHING_OPERATIONS_PAUSED" }),
					{ status: 403, headers },
				);
			}
			return new Response(
				JSON.stringify({
					error: "PUBLISHING_NOT_AUTHORIZED_IN_G2",
					message:
						"Public publishing is disabled in G2. Scheduled for G4 after legal and rights review.",
				}),
				{ status: 403, headers },
			);
		}

		return new Response(JSON.stringify({ error: "NOT_FOUND" }), {
			status: 404,
			headers,
		});
	},

	/**
	 * Cloudflare Queue Consumer Handler
	 * Enforces atomic job claiming, persistent idempotency, retries, dead-letter handling,
	 * and never acknowledges if durable database updates fail.
	 */
	async queue(
		batch: {
			messages: Array<{
				id: string;
				body: QueueMessagePayload;
				ack: () => void;
				retry: () => void;
			}>;
		},
		env: Env,
	): Promise<void> {
		let d1KillSwitch = false;
		if (env.DB) {
			try {
				const emergency = await getEmergencyControlsFromD1(env.DB as D1Database);
				d1KillSwitch = Boolean(emergency.killSwitchActive);
			} catch {
				d1KillSwitch = true; // Fail closed if emergency control state cannot be read
			}
		}
		const effectiveKillSwitch = d1KillSwitch || killSwitchActive;

		for (const message of batch.messages) {
			try {
				const body = message.body as QueueMessagePayload & { kind?: string; businessUnitId?: "MAYURIX" | "SKANDORA" };

				// MVP-4 R2/R3: Asynchronous shot pilot generation & read-only poll recovery via FalImageToVideoProvider
				if (body && (body.kind === "shot_pilot_generation" || body.kind === "shot_pilot_poll")) {
					if (env.DB) {
						const payload = body as unknown as ShotPilotQueuePayload;
						const res = await processShotPilotQueueMessage(
							env.DB as D1Database,
							{
								FAL_KEY: env.FAL_KEY,
								VELORYN_JOBS: env.VELORYN_JOBS as { send(msg: unknown, options?: { delaySeconds?: number }): Promise<void> } | null,
								KILL_SWITCH_ACTIVE: effectiveKillSwitch,
								PUBLISHING_ENABLED: env.PUBLISHING_ENABLED,
							},
							payload,
						);
						if (!res.success && !res.deduplicated && res.status !== "FAILED" && res.status !== "PROVIDER_PROCESSING") {
							message.retry();
							continue;
						}
					}
					message.ack();
					continue;
				}

				// MVP-2C: Asynchronous cloud_production_job processing
				if (body && body.kind === "cloud_production_job" && body.jobId && body.businessUnitId) {
					if (env.DB) {
						const payload = body as unknown as {
							kind: string;
							jobId: string;
							businessUnitId: "MAYURIX" | "SKANDORA";
							episodeId?: string;
							correlationId?: string;
							episodeTitle?: string;
							narrationLines?: string[];
						};
						const res = await processCloudProductionQueueMessage(
							env.DB as D1Database,
							payload,
							{
								killSwitchActive: effectiveKillSwitch,
								githubToken: env.GITHUB_DISPATCH_TOKEN,
								githubRepo: env.GITHUB_REPO || "veloryngroup/veloryn-hq",
								callbackUrl: `${env.WORKER_PUBLIC_URL || "https://veloryn-api.veloryn-hq.workers.dev"}/api/v1/cloud/runner/callback`,
							},
						);
						if (!res.processed && res.retryable) {
							message.retry();
							continue;
						}
					}
					message.ack();
					continue;
				}

				// 1. Validate message payload schema
				if (
					!body ||
					typeof body !== "object" ||
					!body.jobId ||
					!body.idempotencyKey
				) {
					console.error(
						`[QUEUE_REJECT] Malformed message ${message.id}: missing jobId or idempotencyKey`,
					);
					message.ack(); // Drop unprocessable poisoned message
					continue;
				}

				// 2. Fail-Closed Guard against unauthorized paid or public operations
				if (body.isPaidOperation) {
					console.error(
						`[QUEUE_SECURITY_BLOCK] Blocked paid operation in G2 queue consumer: ${body.jobId}`,
					);
					message.ack();
					continue;
				}

				if (body.isPublishing) {
					console.error(
						`[QUEUE_SECURITY_BLOCK] Blocked public publishing in G2 queue consumer: ${body.jobId}`,
					);
					message.ack();
					continue;
				}

				// 3. Persistent D1 atomic claim & idempotency
				if (env?.DB) {
					const claim = await claimJobInD1(
						env.DB as D1Database,
						body.idempotencyKey,
						body.type || "background_job",
						(body.payload?.businessUnitId as "HQ" | "MAYURIX" | "SKANDORA") ||
						"HQ",
					);

					if (!claim.claimed) {
						if (claim.alreadyCompleted) {
							message.ack();
							continue;
						}
						message.retry();
						continue;
					}

					// 4. Safe non-paid background job processing (including G4 production jobs)
					try {
						if (body.type === "G4_APPROVAL_INTEGRITY_CHECK" && body.payload?.contentId) {
							const integrity = await verifyContentApprovalIntegrityInD1(
								env.DB as D1Database,
								String(body.payload.contentId),
							);
							if (!integrity.valid) {
								console.warn(`[QUEUE_G4_INTEGRITY_ALERT] ${body.payload.contentId}: ${integrity.reason}`);
							}
						} else if (body.type === "G4_RENDER_PREPARE" && body.payload?.contentId) {
							await validateBeforeRender(env.DB as D1Database, {
								contentId: String(body.payload.contentId),
								businessUnitId: (body.payload.businessUnitId as "MAYURIX" | "SKANDORA") || "MAYURIX",
							});
						} else if (body.type === "G5_DISTRIBUTION_PREP") {
							if (!body.payload?.contentId) {
								await blockJobPermanentlyInD1(
									env.DB as D1Database,
									body.idempotencyKey,
									"MISSING_CONTENT_ID",
								);
								message.ack();
								continue;
							}
							const businessUnitId = (body.payload.businessUnitId as "MAYURIX" | "SKANDORA") || "MAYURIX";
							const prep = await prepareDistributionPackageInD1(env.DB as D1Database, {
								contentId: String(body.payload.contentId),
								businessUnitId,
								targetChannelType: body.payload.targetChannelType ? String(body.payload.targetChannelType) : undefined,
								affiliateLinkId: body.payload.affiliateLinkId ? String(body.payload.affiliateLinkId) : undefined,
								idempotencyKey: body.idempotencyKey,
								actorId: "AG-DIST-001",
							});
							if (!prep.success) {
								const errMsg = String(prep.error || "G5_DISTRIBUTION_PREP_BLOCKED");
								const isRetryableOperationalPause =
									prep.status === "blocked_kill_switch" ||
									errMsg.includes("PUBLISHING_KILL_SWITCH_ACTIVE");

								if (isRetryableOperationalPause) {
									console.warn(`[QUEUE_G5_DIST_PAUSED] ${body.payload.contentId}: ${errMsg}`);
									await failJobInD1(
										env.DB as D1Database,
										body.idempotencyKey,
										"PUBLISHING_KILL_SWITCH_ACTIVE",
									);
									message.retry();
									continue;
								}

								// Permanent validation failure: mark job blocked, record audit trail, do NOT complete
								console.warn(`[QUEUE_G5_DIST_BLOCKED_PERMANENT] ${body.payload.contentId}: ${errMsg}`);
								await blockJobPermanentlyInD1(
									env.DB as D1Database,
									body.idempotencyKey,
									errMsg.slice(0, 120),
								);
								const lastEvt = await (env.DB as D1Database)
									.prepare("SELECT event_digest FROM event_log ORDER BY rowid DESC LIMIT 1")
									.first<{ event_digest: string }>();
								const { statement: auditStmt } = await prepareAuditEventStatement(
									env.DB as D1Database,
									{
										eventType: "media.g5.queue_distribution_blocked_permanent",
										actorType: "system",
										actorId: "AG-DIST-001",
										businessUnitId,
										correlationId: `CORR-Q-${body.idempotencyKey}`,
										payload: {
											contentId: String(body.payload.contentId),
											idempotencyKey: body.idempotencyKey,
											error: errMsg,
										},
										outcome: "blocked",
									},
									lastEvt?.event_digest || "GENESIS_DIGEST_VELORYN_G1_ACCEPTED",
								);
								await auditStmt.run();
								message.ack();
								continue;
							}
						}
						const completed = await completeJobInD1(
							env.DB as D1Database,
							body.idempotencyKey,
						);
						if (!completed) {
							console.error(
								`[QUEUE_DURABLE_FAIL] Database update failed for ${body.idempotencyKey}`,
							);
							message.retry();
							continue;
						}
						message.ack();
					} catch (jobErr) {
						console.error(
							`[QUEUE_EXEC_FAIL] Job failed for ${body.idempotencyKey}:`,
							jobErr,
						);
						await failJobInD1(
							env.DB as D1Database,
							body.idempotencyKey,
							(jobErr as Error)?.message || "EXECUTION_FAILED",
						);
						message.retry();
					}
				} else {
					// In-memory deduplication fallback for unit test harness without DB
					if (processedMessageKeys.has(body.idempotencyKey)) {
						message.ack();
						continue;
					}
					processedMessageKeys.add(body.idempotencyKey);
					message.ack();
				}
			} catch (err) {
				console.error(
					`[QUEUE_ERROR] Processing failed for message ${message.id}:`,
					err,
				);
				if (env.DB) {
					await recordSystemIncident(env.DB as D1Database, {
						severity: "ERROR",
						queueName: "veloryn-staging-jobs",
						friendlySummary: "Background production queue message failed and was scheduled for retry",
						errorCode: "QUEUE_PROCESSING_ERROR",
						errorMessage: err instanceof Error ? err.message : String(err),
						correlationId: message.id,
					});
				}
				message.retry();
			}
		}
	},

	/**
	 * Cloudflare Scheduled Cron Handler
	 * Enforces fail-closed emergency stops and performs stalled background job recovery.
	 */
	async scheduled(
		controller: { cron: string; scheduledTime: number },
		env: Env,
	): Promise<void> {
		const scheduledTimeUtc = new Date(controller.scheduledTime).toISOString();
		console.log(
			`[CRON_EXEC] Executing scheduled maintenance checkpoint: cron=${controller.cron} at ${scheduledTimeUtc}`,
		);

		let emergency = { killSwitchActive: false };
		if (env.DB) {
			try {
				emergency = await getEmergencyControlsFromD1(env.DB as D1Database);
				// Recover stalled background jobs and reschedule retries
				const recovery = await recoverStalledJobsInD1(env.DB as D1Database);
				if (recovery.recoveredCount > 0 || recovery.deadLetterCount > 0) {
					console.log(
						`[CRON_RECOVERY] Recovered ${recovery.recoveredCount} stalled jobs, dead-lettered ${recovery.deadLetterCount}`,
					);
				}
				if (recovery.requeuedKeys.length > 0 && env.VELORYN_JOBS) {
					const jobsQueue = env.VELORYN_JOBS as unknown as {
						send: (msg: unknown) => Promise<void>;
					};
					for (const key of recovery.requeuedKeys) {
						await jobsQueue.send({
							type: "JOB_RETRY",
							idempotencyKey: key,
							jobId: `RETRY-${key}`,
						});
					}
				}
				await recoverStaleShotPilotJobs(env.DB as D1Database, {
					FAL_KEY: env.FAL_KEY,
					VELORYN_JOBS: env.VELORYN_JOBS as { send(msg: unknown, options?: { delaySeconds?: number }): Promise<void> } | null,
					KILL_SWITCH_ACTIVE: emergency.killSwitchActive,
					PUBLISHING_ENABLED: env.PUBLISHING_ENABLED,
				});
				// Recover abandoned AI inference reservations
				const infRecovery = await recoverAbandonedInferenceReservationsInD1(env.DB as D1Database);
				if (infRecovery.recoveredCount > 0) {
					console.log(`[CRON_RECOVERY] Recovered ${infRecovery.recoveredCount} abandoned inference reservations`);
				}
				// Recover stalled MVP-2A render jobs and stale EPISODE_ASSEMBLE jobs
				const renderRecovery = await recoverStalledRenderJobsInD1(env.DB as D1Database);
				if (renderRecovery.retryableCount > 0 || renderRecovery.failedCount > 0) {
					console.log(
						`[CRON_RENDER_RECOVERY] Retryable: ${renderRecovery.retryableCount}, Terminal Failed: ${renderRecovery.failedCount}`,
					);
				}
				await recoverStaleEpisodeAssemblyJobsInD1(env.DB as D1Database, {
					queue: env.VELORYN_JOBS as { send(msg: unknown): Promise<void> } | null,
				});
				await runMayurixAutonomousLoopTick(env.DB as D1Database, {
					triggerSource: "CRON",
					killSwitchActive: emergency.killSwitchActive,
					ai: env.AI as WorkerAiBinding | undefined,
					queue: env.VELORYN_JOBS as { send(msg: unknown): Promise<void> } | null,
					falKey: env.FAL_KEY,
					searchApiKey: env.SEARCH_API_KEY,
					youtubeApiKey: env.YOUTUBE_API_KEY,
				});
				await runSkandoraDiscoveryTick(env.DB as D1Database, {
					searchApiKey: env.SEARCH_API_KEY,
					killSwitchActive: emergency.killSwitchActive,
				});
				await runRndModelAndTrendEvaluationInD1(env.DB as D1Database, {
					searchApiKey: env.SEARCH_API_KEY,
					killSwitchActive: emergency.killSwitchActive,
				});
				if (controller.cron === "0 0 * * 1") {
					await runWeeklyGovernanceAuditInD1(env.DB as D1Database);
				}
			} catch (err) {
				console.warn("[CRON_DB_WARN]", err);
			}
		}

		if (emergency.killSwitchActive || killSwitchActive) {
			console.warn(
				`[CRON_HALT] System kill switch active; scheduled background operations skipped.`,
			);
			return;
		}

		const health = await generateHealthReport(env);
		if (health.status === "unavailable" || health.status === "degraded") {
			console.warn(
				`[CRON_HEALTH_ALERT] Subsystem warning detected: ${JSON.stringify(health.subsystems)}`,
			);
		}
	},
};
