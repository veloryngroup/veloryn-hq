import type React from "react";
import { Suspense, lazy, useCallback, useEffect, useRef, useState } from "react";
import { OFFICE_ZONES, type OfficeZoneId } from "./officeConfig";

const VirtualOffice3D = lazy(() => import("./VirtualOffice3D"));

// Environment-aware Worker API Base URL (zero secrets; fails safely in production if misconfigured)
const STAGING_API_BASE = "https://veloryn-api.veloryn-hq.workers.dev";

function resolvePortalApiConfig(): {
	apiBase: string;
	environment: "staging" | "production";
	error: string | null;
} {
	const configured = (import.meta.env.VITE_API_BASE_URL || "").trim().replace(/\/+$/, "");
	const mode = import.meta.env.MODE;
	const isDevOrStaging = import.meta.env.DEV || mode === "staging";
	const hostname = typeof window !== "undefined" ? window.location.hostname : "";
	const isLocalOrStagingHost =
		hostname === "localhost" ||
		hostname === "127.0.0.1" ||
		hostname === "staging.veloryn.pages.dev";

	if (isDevOrStaging || isLocalOrStagingHost) {
		return {
			apiBase: configured || STAGING_API_BASE,
			environment: "staging",
			error: null,
		};
	}

	if (!configured || !configured.startsWith("https://") || configured === STAGING_API_BASE) {
		return {
			apiBase: "",
			environment: "production",
			error:
				"PRODUCTION_API_CONFIG_MISSING: VITE_API_BASE_URL must be configured to the production Worker HTTPS URL.",
		};
	}

	return {
		apiBase: configured,
		environment: "production",
		error: null,
	};
}

const PORTAL_API_CONFIG = resolvePortalApiConfig();
const API_BASE = PORTAL_API_CONFIG.apiBase;

function formatMyrAmount(sen: unknown, fallbackSen = 0, decimals = 2): string {
	const num = Number(sen);
	const valid = Number.isFinite(num) ? num : fallbackSen;
	return (valid / 100).toFixed(decimals);
}

interface FinancialSummary {
	totalCapitalMyrSen: number;
	spentMyrSen: number;
	reservedMyrSen: number;
	availableCashMyrSen: number;
	formatted: { total: string; spent: string; reserved: string; available: string };
	storageMode: string;
}

interface Agent {
	id: string;
	department: string;
	roleName: string;
	reportsTo: string | null;
	promptVersion: string;
	lifecycle: 'active' | 'paused' | 'retired';
}

interface AgentMetric {
	agentId: string;
	tasksCompleted: number;
	collaborativeTurns: number;
	promptTokens: number;
	completionTokens: number;
	totalCostMyrSen: number;
	lastExecutionUtc: string | null;
}

interface AgentMemory {
	id: string;
	agentId: string;
	memoryType: "episodic" | "semantic" | "fact" | "sop";
	contextTopic: string;
	content: string;
	importanceScore: number;
	createdAtUtc: string;
}

interface TaskDeliverable {
	id: string;
	taskId: string;
	agentId: string;
	deliverableType: string;
	title: string;
	summary: string;
	dataJson: Record<string, unknown>;
	evidenceSources?: string[];
	evidenceSourcesJson?: string[];
	sha256Digest: string;
	modelUsed: string;
	tokensUsedJson?: { prompt: number; completion: number; total: number };
	neuronsConsumed?: number;
	isMeasured?: boolean;
	costMyrSen?: number;
	requiresFounderApproval?: boolean;
	createdAtUtc: string;
}

interface Task {
	id: string;
	businessUnitId: 'HQ' | 'MAYURIX' | 'SKANDORA';
	ownerAgentId: string | null;
	title: string;
	priority: number;
	status: 'draft' | 'queued' | 'running' | 'in_review' | 'awaiting_review' | 'blocked' | 'failed' | 'done';
	dependenciesJson: string[];
	createdAtUtc?: string;
	updatedAtUtc?: string;
}

function formatMyrFromSen(sen?: number | null): string {
	const numericSen = typeof sen === "number" && Number.isFinite(sen) ? sen : 0;
	return `RM${(numericSen / 100).toFixed(2)}`;
}

function isMeetingFollowUpTask(t: Task): boolean {
	return (
		t.id.startsWith("TASK-MTG-") ||
		t.id.startsWith("TASK-DELEGATED-") ||
		t.title.startsWith("Follow-up:")
	);
}

function formatTaskTimestamp(iso?: string): string {
	if (!iso) return "—";
	const d = new Date(iso);
	if (Number.isNaN(d.getTime())) return iso;
	return d.toLocaleString([], {
		month: "short",
		day: "2-digit",
		hour: "2-digit",
		minute: "2-digit",
		second: "2-digit",
	});
}

interface Meeting {
	id: string;
	title: string;
	businessUnitId: 'HQ' | 'MAYURIX' | 'SKANDORA';
	participantsJson: string[];
	agendaJson: string[];
	status: 'scheduled' | 'running' | 'completed';
	startedAtUtc?: string | null;
	completedAtUtc?: string | null;
}

interface MeetingTranscriptTurn {
	id: string;
	meetingId: string;
	turnNumber: number;
	speakerAgentId: string;
	speechText: string;
	structuredActionJson: Record<string, unknown> | null;
	createdAtUtc: string;
}

interface ModelCatalogItem {
	id: string;
	name: string;
	tier: "free";
	provider: string;
	contextWindowTokens: number;
	costSnapshot: { cost_per_million_sen: number; currency: string };
	description: string;
}

interface Approval {
	id: string;
	kind: string;
	businessUnitId: string | null;
	subjectId: string;
	subjectDigest: string;
	status: 'pending' | 'approved' | 'rejected' | 'deferred' | 'revoked' | 'expired';
}

interface AuditEvent {
	id: string;
	eventType: string;
	occurredAtUtc: string;
	actorId: string;
	businessUnitId: string | null;
	eventDigest: string;
	previousDigest: string | null;
	isMock?: boolean;
}

interface EmergencyState {
	killSwitchActive: boolean;
	pausePaidActive: boolean;
	pausePublishingActive: boolean;
}

interface G4ContentItem {
	id: string;
	businessUnitId: "MAYURIX" | "SKANDORA";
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

interface G4SeriesBible {
	id: string;
	businessUnitId: "MAYURIX";
	title: string;
	category: string;
	logline: string;
	worldRules: Record<string, unknown>;
	characterBible: Array<{ name: string; role: string; visualTraits: string; voiceTone?: string }>;
	episodeTimeline: Array<{ episodeNumber: number; title: string; summary: string }>;
	inventedVsFactual: { creativeElements?: string[]; factualReferences?: string[] };
	status: string;
}

interface G4ProductDossier {
	id: string;
	businessUnitId: "SKANDORA";
	category: string;
	productName: string;
	listingId: string;
	listingUrl: string;
	sellerRef: string;
	priceSnapshotMyrSen: number;
	commissionRateBps: number;
	claimsManifest: Array<{ claimText: string; claimType: string; evidenceRef: string }>;
	rightsStatus: string;
}

interface G4RightsManifest {
	id: string;
	businessUnitId: string;
	subjectType: string;
	licenseType: string;
	sourceUrl: string;
	authorOrLicensor: string;
	commercialUseAllowed: boolean;
	sha256Digest: string;
	verificationStatus: string;
}

interface G5DistributionPackage {
	id: string;
	businessUnitId: "MAYURIX" | "SKANDORA";
	contentId: string;
	approvalId: string;
	packageDigest: string;
	renditionSha256: string;
	captionSha256: string;
	preparedByAgentId: string;
	targetChannelType: string;
	affiliateLinkRef: string | null;
	disclosureText: string | null;
	idempotencyKey: string;
	status: string;
	createdAtUtc: string;
}

interface G5AffiliateLink {
	id: string;
	businessUnitId: "SKANDORA";
	productDossierId: string;
	programType: string;
	destinationUrl: string;
	disclosureRequired: boolean;
	disclosureText: string;
	status: string;
	createdByAgentId: string;
	createdAtUtc: string;
}

interface G5Notification {
	id: string;
	notificationType: string;
	dedupKey: string;
	recipientRef: string;
	status: string;
	createdAtUtc: string;
}

interface G5SocialAccount {
	id: string;
	businessUnitId: "HQ" | "MAYURIX" | "SKANDORA";
	platform: string;
	opaqueAccountRef: string | null;
	hasEncryptedToken: boolean;
	permissions: string[];
	publishingMode: "disabled" | "manual" | "official";
	verifiedAtUtc: string | null;
	status: string;
}

interface G4MediaAsset {
	id: string;
	businessUnitId: string;
	contentId: string | null;
	assetType: string;
	storageBackend: string;
	storageRef: string;
	sha256Digest: string;
	mimeType: string;
	byteSize: number;
	durationMs: number;
	widthPx: number | null;
	heightPx: number | null;
	technicalMetadata: {
		codecVideo?: string;
		codecAudio?: string;
		fps?: number;
		captionPlacementMode?: string;
		structuralValidationPassed?: boolean;
		visualQaStatus?: string;
	};
	rightsManifestId: string;
	sourceProvider: string;
	costMyrSen: number;
}

export const App: React.FC = () => {
	const [activeTab, setActiveTab] = useState<
		| "command"
		| "finance"
		| "workforce"
		| "units"
		| "tasks"
		| "meetings"
		| "media"
		| "distribution"
		| "models"
		| "approvals"
		| "events"
		| "emergency"
	>("command");
	const [authToken, setAuthToken] = useState<string>(
		() => sessionStorage.getItem("veloryn_auth_token") || "",
	);
	const [authState, setAuthState] = useState<
		"unauthenticated" | "verifying" | "verified" | "failed"
	>("unauthenticated");
	const [founderIdentity, setFounderIdentity] = useState<string>("");

	// Data states
	const [finance, setFinance] = useState<FinancialSummary | null>(null);
	const [agents, setAgents] = useState<Agent[]>([]);
	const [metrics, setMetrics] = useState<AgentMetric[]>([]);
	const [models, setModels] = useState<ModelCatalogItem[]>([]);
	const [deliverables, setDeliverables] = useState<TaskDeliverable[]>([]);
	const [g4ContentItems, setG4ContentItems] = useState<G4ContentItem[]>([]);
	const [g4SeriesBibles, setG4SeriesBibles] = useState<G4SeriesBible[]>([]);
	const [g4ProductDossiers, setG4ProductDossiers] = useState<G4ProductDossier[]>([]);
	const [g4RightsManifests, setG4RightsManifests] = useState<G4RightsManifest[]>([]);
	const [g4MediaAssets, setG4MediaAssets] = useState<G4MediaAsset[]>([]);
	const [g5DistributionPackages, setG5DistributionPackages] = useState<G5DistributionPackage[]>([]);
	const [g5AffiliateLinks, setG5AffiliateLinks] = useState<G5AffiliateLink[]>([]);
	const [g5Notifications, setG5Notifications] = useState<G5Notification[]>([]);
	const [g5SocialAccounts, setG5SocialAccounts] = useState<G5SocialAccount[]>([]);
	const [g5YoutubeStatus, setG5YoutubeStatus] = useState<{
		configured: boolean;
		hasClientId?: boolean;
		hasClientSecret?: boolean;
		hasEncryptionKey?: boolean;
		publishingEnabled: boolean;
	} | null>(null);
	const [g5TiktokStatus, setG5TiktokStatus] = useState<{
		configured: boolean;
		hasClientKey?: boolean;
		hasClientSecret?: boolean;
		hasEncryptionKey?: boolean;
		publishingEnabled: boolean;
		workflowMode?: string;
	} | null>(null);
	const [g5AnalyticsSummary, setG5AnalyticsSummary] = useState<{
		mayurix: {
			totalSnapshots: number;
			totalViews: number;
			totalWatchTimeSec: number;
			avgRetentionPct: number;
			distributionCounts: Record<string, number>;
		};
		skandora: {
			totalEntries: number;
			totalClicks: number;
			totalConversions: number;
			pendingCommissionMyrSen: number;
			confirmedCommissionMyrSen: number;
			byMerchantPlatform: Record<string, { clicks: number; conversions: number; commissionMyrSen: number }>;
		};
		integrationCheckpoints: Array<{
			id: string;
			stage: string;
			business_unit_id: string;
			integration_key: string;
			status: string;
			notes: string;
		}>;
	} | null>(null);
	const [connectingKey, setConnectingKey] = useState<string | null>(null);
	const [revokingAccountId, setRevokingAccountId] = useState<string | null>(null);
	const [youtubeInlineMsg, setYoutubeInlineMsg] = useState<string | null>(null);
	const [mediaUnitFilter, setMediaUnitFilter] = useState<"ALL" | "MAYURIX" | "SKANDORA">("ALL");
	const [selectedMediaContentId, setSelectedMediaContentId] = useState<string | null>(null);
	const [visualQaChecked, setVisualQaChecked] = useState<boolean>(false);
	const [deptFilter, setDeptFilter] = useState<string>("ALL");
	const [tasks, setTasks] = useState<Task[]>([]);
	const [taskFilter, setTaskFilter] = useState<"founder" | "followups" | "all">("founder");
	const [highlightedTaskId, setHighlightedTaskId] = useState<string | null>(null);
	const [meetings, setMeetings] = useState<Meeting[]>([]);
	const [approvals, setApprovals] = useState<Approval[]>([]);
	const [events, setEvents] = useState<AuditEvent[]>([]);
	const [emergency, setEmergency] = useState<EmergencyState>({
		killSwitchActive: false,
		pausePaidActive: false,
		pausePublishingActive: false,
	});
	const [viewMode, setViewMode] = useState<"3d" | "2d">(() => {
		try {
			const saved = localStorage.getItem("veloryn_portal_view_mode");
			return saved === "3d" ? "3d" : "2d";
		} catch {
			return "2d";
		}
	});
	const [selectedOfficeZone, setSelectedOfficeZone] = useState<OfficeZoneId>("overview");
	const [webglFallbackReason, setWebglFallbackReason] = useState<string | null>(null);

	const handleSwitchViewMode = useCallback((mode: "3d" | "2d") => {
		setViewMode(mode);
		try {
			localStorage.setItem("veloryn_portal_view_mode", mode);
		} catch {
			// Ignore storage errors in restricted environments
		}
	}, []);

	const handleWebGLUnavailable = useCallback((reason: string) => {
		setWebglFallbackReason(reason);
		setViewMode("2d");
	}, []);
	const [chainStatus, setChainStatus] = useState<string>(
		"Chain Verified Intact",
	);
	const [isChainValid, setIsChainValid] = useState<boolean>(true);
	const [feedback, setFeedback] = useState<{
		message: string;
		type: "success" | "error" | "info";
	} | null>(null);

	// Inspection Modals / Drawers
	const [selectedAgentMemories, setSelectedAgentMemories] = useState<{
		agentId: string;
		memories: AgentMemory[];
	} | null>(null);
	const [selectedDeliverable, setSelectedDeliverable] =
		useState<TaskDeliverable | null>(null);
	const [selectedTranscript, setSelectedTranscript] = useState<{
		meetingId: string;
		title: string;
		turns: MeetingTranscriptTurn[];
	} | null>(null);
	const [executingTaskId, setExecutingTaskId] = useState<string | null>(null);
	const [runningMeeting, setRunningMeeting] = useState<boolean>(false);

	// Forms states
	const [resUnit, setResUnit] = useState<'HQ' | 'MAYURIX' | 'SKANDORA'>('HQ');
	const [resAllowance, setResAllowance] = useState('ALW-TEST-001');
	const [resAmount, setResAmount] = useState('200');
	const [taskUnit, setTaskUnit] = useState<'HQ' | 'MAYURIX' | 'SKANDORA'>('MAYURIX');
	const [taskTitle, setTaskTitle] = useState('');
	const [taskPriority, setTaskPriority] = useState(3);
	const [taskOwner, setTaskOwner] = useState('');
	const [newMeetingTitle, setNewMeetingTitle] = useState(
		"Mayurix Worlds Q4 Folklore Production Review",
	);
	const [newMeetingUnit, setNewMeetingUnit] = useState<
		"HQ" | "MAYURIX" | "SKANDORA"
	>("MAYURIX");
	const [newMeetingAgenda, setNewMeetingAgenda] = useState(
		"Lore authenticity, shot budgeting, zero-cost pipeline",
	);
	const [commandCenter, setCommandCenter] = useState<{
		agentCount?: number;
		objectives?: Array<Record<string, unknown>>;
		tasks?: Array<Record<string, unknown>>;
		handoffs?: Array<Record<string, unknown>>;
		executions?: Array<{
			execution_id: string;
			agent_id: string;
			action_type: string;
			model: string;
			quota_used: number;
			handoff_from?: string;
			handoff_to?: string;
			decision: string;
		}>;
		escalations?: Array<{
			escalation_id: string;
			business_unit_id: string;
			requested_by_agent_id: string;
			issue: string;
			status: string;
		}>;
		incidentsAndQueueAlerts?: Array<Record<string, unknown>>;
	} | null>(null);
	// eslint-disable-next-line @typescript-eslint/no-explicit-any
	const [operatingConsole, setOperatingConsole] = useState<any>(null);
	const [actingShot, setActingShot] = useState(false);
	const [objectiveInstruction, setObjectiveInstruction] = useState("");
	const [objectiveBu, setObjectiveBu] = useState<"MAYURIX" | "SKANDORA" | "HQ">("MAYURIX");
	const [submittingObjective, setSubmittingObjective] = useState(false);

	const authenticatedFetch = useCallback(async (path: string, options: RequestInit = {}) => {
		const headers = new Headers(options.headers || {});
		headers.set('Content-Type', 'application/json');
		if (authToken) {
			headers.set('Authorization', `Bearer ${authToken}`);
		}
		const nonce = sessionStorage.getItem('veloryn_auth_nonce');
		if (nonce) {
			headers.set('X-Session-Nonce', nonce);
		}
		if (PORTAL_API_CONFIG.error || !API_BASE) {
			return Promise.reject(new Error(PORTAL_API_CONFIG.error || "API_BASE_UNCONFIGURED"));
		}
		return fetch(`${API_BASE}${path}`, { ...options, headers });
	}, [authToken]);

	const handleSubmitFounderObjective = async () => {
		if (!objectiveInstruction.trim()) return;
		setSubmittingObjective(true);
		try {
			const res = await authenticatedFetch("/api/v1/workforce/objectives", {
				method: "POST",
				body: JSON.stringify({
					businessUnitId: objectiveBu,
					founderInstruction: objectiveInstruction.trim(),
					autoRun: true,
				}),
			});
			const data = await res.json();
			if (res.ok) {
				setObjectiveInstruction("");
				setFeedback({
					message: `Objective ${data.objective?.objectiveId} executed by Veloryn workforce (${data.executionSummary?.objectiveStatus}).`,
					type: "success",
				});
				const snapRes = await authenticatedFetch("/api/v1/workforce/command-center");
				if (snapRes.ok) setCommandCenter(await snapRes.json());
			} else {
				setFeedback({ message: `Objective failed: ${data.error || res.status}`, type: "error" });
			}
		} catch (e) {
			setFeedback({ message: `Error: ${e instanceof Error ? e.message : "unknown"}`, type: "error" });
		} finally {
			setSubmittingObjective(false);
		}
	};

	const handleDecideEscalation = async (
		escalationId: string,
		decision: "APPROVED" | "REJECTED" | "REVISION_REQUESTED",
	) => {
		const res = await authenticatedFetch(`/api/v1/workforce/escalations/${encodeURIComponent(escalationId)}/decide`, {
			method: "POST",
			body: JSON.stringify({ decision }),
		});
		if (res.ok) {
			setFeedback({ message: `Escalation ${escalationId} marked ${decision}.`, type: "success" });
			const [snapRes, opRes] = await Promise.all([
				authenticatedFetch("/api/v1/workforce/command-center"),
				authenticatedFetch("/api/v1/founder/operating-console"),
			]);
			if (snapRes.ok) setCommandCenter(await snapRes.json());
			if (opRes.ok) setOperatingConsole(await opRes.json());
		}
	};

	const handleContinueProduction = async (episodeId: string) => {
		setActingShot(true);
		try {
			const res = await authenticatedFetch(`/api/v1/founder/episodes/${encodeURIComponent(episodeId)}/continue`, {
				method: "POST",
			});
			const data = await res.json();
			if (res.ok) {
				setFeedback({ message: data.message || `Updated ${episodeId}`, type: "success" });
				const opRes = await authenticatedFetch("/api/v1/founder/operating-console");
				if (opRes.ok) setOperatingConsole(await opRes.json());
			} else {
				setFeedback({ message: `Action failed: ${data.error || res.status}`, type: "error" });
			}
		} finally {
			setActingShot(false);
		}
	};

	const handleShotAction = async (
		episodeId: string,
		shotId: string,
		action: "APPROVE_SPEND_AND_CONTINUE" | "HOLD" | "CHANGE_PROVIDER" | "APPROVE" | "REGENERATE" | "REJECT",
	) => {
		setActingShot(true);
		try {
			const res = await authenticatedFetch(
				`/api/v1/founder/episodes/${encodeURIComponent(episodeId)}/shots/${encodeURIComponent(shotId)}/action`,
				{ method: "POST", body: JSON.stringify({ action }) },
			);
			const data = await res.json();
			if (res.ok) {
				setFeedback({ message: data.message || `${shotId} -> ${data.nextStatus}`, type: "success" });
				const opRes = await authenticatedFetch("/api/v1/founder/operating-console");
				if (opRes.ok) setOperatingConsole(await opRes.json());
			} else {
				setFeedback({ message: `Shot action failed: ${data.error || res.status}`, type: "error" });
			}
		} finally {
			setActingShot(false);
		}
	};

	const loadDashboardData = useCallback(async () => {
		try {
			const [
				finRes,
				agentRes,
				taskRes,
				meetRes,
				appRes,
				evtRes,
				emRes,
				metRes,
				modRes,
				delRes,
				g4ContentRes,
				g4BibleRes,
				g4DossierRes,
				g4RightsRes,
				g4AssetRes,
				g5DistRes,
				g5AffRes,
				g5NotifRes,
				g5AccRes,
				g5YtRes,
				g5TtRes,
				g5AnalyticsRes,
				cmdCenterRes,
				opConsoleRes,
			] = await Promise.all([
				authenticatedFetch("/api/v1/finance/summary"),
				authenticatedFetch("/api/v1/workforce/agents"),
				authenticatedFetch("/api/v1/tasks"),
				authenticatedFetch("/api/v1/meetings"),
				authenticatedFetch("/api/v1/approvals"),
				authenticatedFetch("/api/v1/events"),
				authenticatedFetch("/api/v1/system/emergency-status"),
				authenticatedFetch("/api/v1/workforce/metrics"),
				authenticatedFetch("/api/v1/workforce/models"),
				authenticatedFetch("/api/v1/workforce/deliverables"),
				authenticatedFetch("/api/v1/g4/content-items"),
				authenticatedFetch("/api/v1/g4/series-bibles"),
				authenticatedFetch("/api/v1/g4/product-dossiers"),
				authenticatedFetch("/api/v1/g4/rights-manifests"),
				authenticatedFetch("/api/v1/g4/media-assets"),
				authenticatedFetch("/api/v1/g5/distribution-packages"),
				authenticatedFetch("/api/v1/g5/affiliate-links"),
				authenticatedFetch("/api/v1/g5/notifications"),
				authenticatedFetch("/api/v1/g5/social-accounts"),
				authenticatedFetch("/api/v1/g5/youtube/status"),
				authenticatedFetch("/api/v1/g5/tiktok/status"),
				authenticatedFetch("/api/v1/g5/analytics/summary"),
				authenticatedFetch("/api/v1/workforce/command-center"),
				authenticatedFetch("/api/v1/founder/operating-console"),
			]);

			if (finRes.ok) {
				const finData = await finRes.json().catch(() => null);
				if (finData && typeof finData.totalCapitalMyrSen === "number") {
					setFinance(finData);
				}
			}
			if (agentRes.ok) {
				const d = await agentRes.json();
				setAgents(d.agents || []);
			}
			if (taskRes.ok) {
				const d = await taskRes.json();
				const fetchedTasks: Task[] = Array.isArray(d.tasks) ? d.tasks : [];
				fetchedTasks.sort((a, b) => {
					const ta = a.createdAtUtc ? Date.parse(a.createdAtUtc) : 0;
					const tb = b.createdAtUtc ? Date.parse(b.createdAtUtc) : 0;
					return tb - ta;
				});
				setTasks(fetchedTasks);
			}
			if (meetRes.ok) {
				const d = await meetRes.json();
				setMeetings(d.meetings || []);
			}
			if (appRes.ok) {
				const d = await appRes.json();
				setApprovals(d.approvals || []);
			}
			if (evtRes.ok) {
				const d = await evtRes.json();
				setEvents(d.events || []);
			}
			if (emRes.ok) {
				const d = await emRes.json();
				setEmergency({
					killSwitchActive: d.killSwitchActive,
					pausePaidActive: d.pausePaidActive,
					pausePublishingActive: d.pausePublishingActive,
				});
			}
			if (metRes.ok) {
				const d = await metRes.json();
				setMetrics(d.metrics || []);
			}
			if (modRes.ok) {
				const d = await modRes.json();
				setModels(d.models || []);
			}
			if (delRes.ok) {
				const d = await delRes.json();
				setDeliverables(d.deliverables || []);
			}
			if (g4ContentRes.ok) {
				const d = await g4ContentRes.json();
				setG4ContentItems(d.contentItems || []);
			}
			if (g4BibleRes.ok) {
				const d = await g4BibleRes.json();
				setG4SeriesBibles(d.seriesBibles || []);
			}
			if (g4DossierRes.ok) {
				const d = await g4DossierRes.json();
				setG4ProductDossiers(d.productDossiers || []);
			}
			if (g4RightsRes.ok) {
				const d = await g4RightsRes.json();
				setG4RightsManifests(d.rightsManifests || []);
			}
			if (g4AssetRes.ok) {
				const d = await g4AssetRes.json();
				setG4MediaAssets(d.mediaAssets || []);
			}
			if (g5DistRes.ok) {
				const d = await g5DistRes.json();
				setG5DistributionPackages(d.distributionPackages || []);
			}
			if (g5AffRes.ok) {
				const d = await g5AffRes.json();
				setG5AffiliateLinks(d.affiliateLinks || []);
			}
			if (g5NotifRes.ok) {
				const d = await g5NotifRes.json();
				setG5Notifications(d.notifications || []);
			}
			if (cmdCenterRes?.ok) {
				const d = await cmdCenterRes.json();
				setCommandCenter(d);
			}
			if (opConsoleRes?.ok) {
				const d = await opConsoleRes.json();
				setOperatingConsole(d);
			}
			if (g5AccRes.ok) {
				const d = await g5AccRes.json();
				setG5SocialAccounts(d.socialAccounts || []);
			}
			if (g5YtRes.ok) {
				const d = await g5YtRes.json();
				setG5YoutubeStatus({
					configured: Boolean(d.configured),
					hasClientId: Boolean(d.hasClientId),
					hasClientSecret: Boolean(d.hasClientSecret),
					hasEncryptionKey: Boolean(d.hasEncryptionKey),
					publishingEnabled: Boolean(d.publishingEnabled),
				});
			}
			if (g5TtRes.ok) {
				const d = await g5TtRes.json();
				setG5TiktokStatus({
					configured: Boolean(d.configured),
					hasClientKey: Boolean(d.hasClientKey),
					hasClientSecret: Boolean(d.hasClientSecret),
					hasEncryptionKey: Boolean(d.hasEncryptionKey),
					publishingEnabled: Boolean(d.publishingEnabled),
					workflowMode: d.workflowMode ? String(d.workflowMode) : "inbox_draft",
				});
			}
			if (g5AnalyticsRes.ok) {
				setG5AnalyticsSummary(await g5AnalyticsRes.json());
			}
		} catch (err) {
			console.warn("Dashboard background fetch error:", err);
		}
	}, [authenticatedFetch]);

	// Server-controlled nonce and GIS initialization
	const exchangeGoogleTokenRef = useRef<(credential: string) => Promise<void>>(
		() => Promise.resolve(),
	);
	const fetchNonceAndInitGoogleRef = useRef<() => void>(() => { });

	const initGoogleSignIn = useCallback((nonceVal: string, retries = 5) => {
		const google = (
			window as unknown as {
				google?: {
					accounts?: {
						id?: {
							initialize: (cfg: {
								client_id: string;
								nonce: string;
								callback: (r: { credential: string }) => void;
								auto_select?: boolean;
							}) => void;
							renderButton: (
								el: HTMLElement,
								opts: Record<string, unknown>,
							) => void;
						};
					};
				};
			}
		).google;

		if (google?.accounts?.id) {
			google.accounts.id.initialize({
				client_id:
					"1018500179469-7ooii7hq3fu2lkhi6vnah87vp3vooho4.apps.googleusercontent.com",
				nonce: nonceVal,
				callback: (response: { credential: string }) => {
					if (response?.credential) {
						exchangeGoogleTokenRef.current(response.credential);
					}
				},
				auto_select: false,
			});
			const btnEl = document.getElementById("google-signin-btn");
			if (btnEl) {
				btnEl.innerHTML = "";
				google.accounts.id.renderButton(btnEl, {
					theme: "filled_blue",
					size: "medium",
					type: "standard",
				});
			}
		} else if (retries > 0) {
			setTimeout(() => initGoogleSignIn(nonceVal, retries - 1), 300);
		}
	}, []);

	const fetchNonceAndInitGoogle = useCallback(() => {
		fetch(`${API_BASE}/api/v1/auth/nonce`)
			.then((r) => r.json())
			.then((d) => {
				if (d.nonce) {
					sessionStorage.setItem("veloryn_auth_nonce", d.nonce);
					initGoogleSignIn(d.nonce);
				}
			})
			.catch((err) => {
				console.warn("Nonce retrieval error:", err);
			});
	}, [initGoogleSignIn]);

	fetchNonceAndInitGoogleRef.current = fetchNonceAndInitGoogle;

	// Complete G5.3A OAuth PKCE callback if returning from Google consent screen
	useEffect(() => {
		if (authState !== "verified") return;
		if (window.location.pathname !== "/oauth/callback") return;
		const params = new URLSearchParams(window.location.search);
		const code = params.get("code");
		const state = params.get("state");
		const oauthError = params.get("error");
		const pendingRaw = sessionStorage.getItem("veloryn_g5_oauth_pending");
		if (oauthError) {
			sessionStorage.removeItem("veloryn_g5_oauth_pending");
			window.history.replaceState({}, "", "/");
			setActiveTab("distribution");
			setFeedback({ message: `OAuth cancelled/failed: ${oauthError}`, type: "error" });
			return;
		}
		if (!code || !state || !pendingRaw) return;
		sessionStorage.removeItem("veloryn_g5_oauth_pending");
		const pending = JSON.parse(pendingRaw) as {
			state: string;
			nonce: string;
			socialAccountId: string;
			businessUnitId: string;
			platform: string;
			redirectUri: string;
		};
		(async () => {
			try {
				const res = await authenticatedFetch("/api/v1/g5/oauth/pkce/callback", {
					method: "POST",
					body: JSON.stringify({
						code,
						state,
						nonce: pending.nonce,
						socialAccountId: pending.socialAccountId,
						businessUnitId: pending.businessUnitId,
						platform: pending.platform,
						redirectUri: pending.redirectUri,
					}),
				});
				const data = await res.json();
				window.history.replaceState({}, "", "/");
				setActiveTab("distribution");
				if (res.ok && data.success) {
					const unitLabel = pending.businessUnitId === "SKANDORA" ? "Skandora" : "Mayurix";
					const platLabel = pending.platform === "tiktok" ? "TikTok" : "YouTube";
					const label = `${unitLabel} ${platLabel}`;
					setFeedback({
						message: `${label} connected (${data.opaqueAccountRef || pending.socialAccountId}) in disabled mode (Vault: ${data.vaultId})`,
						type: "success",
					});
					await loadDashboardData();
				} else {
					setFeedback({
						message: `OAuth token vault storage failed: ${data.error || "Unknown error"}`,
						type: "error",
					});
				}
			} catch (err: unknown) {
				window.history.replaceState({}, "", "/");
				setActiveTab("distribution");
				setFeedback({ message: `OAuth callback error: ${(err as Error).message}`, type: "error" });
			}
		})();
	}, [authState, authenticatedFetch, loadDashboardData]);

	const exchangeGoogleToken = useCallback(
		async (googleCredential: string) => {
			setAuthState("verifying");
			try {
				const loginRes = await fetch(`${API_BASE}/api/v1/auth/login`, {
					method: "POST",
					headers: {
						"Content-Type": "application/json",
						Authorization: `Bearer ${googleCredential}`,
					},
				});

				const loginData = await loginRes.json().catch(() => ({}));
				if (loginRes.status === 200 && loginData.sessionToken) {
					const token = loginData.sessionToken;
					setAuthToken(token);
					sessionStorage.setItem("veloryn_auth_token", token);
					setFounderIdentity(loginData.identity || "veloryngroup@gmail.com");
					setAuthState("verified");
					setFeedback({
						message: "Authenticated: Application session active (8h lifetime)",
						type: "success",
					});
					await loadDashboardData();
				} else {
					setAuthToken("");
					sessionStorage.removeItem("veloryn_auth_token");
					setAuthState("failed");
					setFeedback({
						message: `Authentication rejected: ${loginData.error || "Token exchange failed"}`,
						type: "error",
					});
					fetchNonceAndInitGoogleRef.current();
				}
			} catch (err: unknown) {
				setAuthToken("");
				sessionStorage.removeItem("veloryn_auth_token");
				setAuthState("failed");
				setFeedback({
					message: `Network error during authentication: ${(err as Error).message}`,
					type: "error",
				});
				fetchNonceAndInitGoogleRef.current();
			}
		},
		[loadDashboardData],
	);

	exchangeGoogleTokenRef.current = exchangeGoogleToken;

	const verifyStoredSession = useCallback(
		async (token: string) => {
			setAuthState("verifying");
			try {
				const res = await fetch(`${API_BASE}/api/v1/auth/session`, {
					headers: {
						"Content-Type": "application/json",
						Authorization: `Bearer ${token}`,
					},
				});
				const data = await res.json().catch(() => ({}));
				if (res.status === 200 && data.authenticated === true) {
					setFounderIdentity(data.identity || "veloryngroup@gmail.com");
					setAuthState("verified");
					await loadDashboardData();
				} else {
					setAuthToken("");
					sessionStorage.removeItem("veloryn_auth_token");
					setAuthState("unauthenticated");
					fetchNonceAndInitGoogle();
				}
			} catch {
				setAuthToken("");
				sessionStorage.removeItem("veloryn_auth_token");
				setAuthState("unauthenticated");
				fetchNonceAndInitGoogle();
			}
		},
		[loadDashboardData, fetchNonceAndInitGoogle],
	);

	useEffect(() => {
		const storedToken = sessionStorage.getItem("veloryn_auth_token");
		if (storedToken) {
			verifyStoredSession(storedToken);
		} else {
			setAuthState("unauthenticated");
			fetchNonceAndInitGoogle();
			fetch(`${API_BASE}/api/v1/finance/summary`)
				.then((r) => r.json())
				.then((d) => setFinance(d))
				.catch(() => { });
		}
	}, [verifyStoredSession, fetchNonceAndInitGoogle]);

	useEffect(() => {
		(
			window as unknown as {
				handleGoogleCredentialResponse: (r: { credential: string }) => void;
			}
		).handleGoogleCredentialResponse = (response) => {
			if (response?.credential) {
				exchangeGoogleToken(response.credential);
			}
		};
	}, [exchangeGoogleToken]);

	const handleSignOut = async () => {
		if (authToken) {
			try {
				await fetch(`${API_BASE}/api/v1/auth/logout`, {
					method: "POST",
					headers: {
						"Content-Type": "application/json",
						Authorization: `Bearer ${authToken}`,
					},
				});
			} catch { }
		}
		setAuthToken("");
		sessionStorage.removeItem("veloryn_auth_token");
		setAuthState("unauthenticated");
		setFounderIdentity("");
		setFeedback({
			message: "Signed out. Session revoked.",
			type: "info",
		});
		fetchNonceAndInitGoogle();
	};

	const handleReserveBudget = async (e: React.FormEvent) => {
		e.preventDefault();
		const amountSen = parseInt(resAmount, 10);
		const idempotencyKey = `IDEMP-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`;
		setFeedback({ message: 'Submitting atomic reservation to D1...', type: 'info' });
		try {
			const res = await authenticatedFetch('/api/v1/finance/reservations', {
				method: 'POST',
				body: JSON.stringify({
					businessUnitId: resUnit,
					allowanceId: resAllowance,
					estimatedCostMyrSen: amountSen,
					idempotencyKey
				})
			});
			const d = await res.json();
			if (res.ok) {
				setFeedback({ message: `Reservation Confirmed: Buffered RM${(d.reservedAmountSen / 100).toFixed(2)} reserved in D1`, type: 'success' });
				await loadDashboardData();
			} else {
				setFeedback({ message: `Reservation Failed: ${d.error || 'Check ceiling or approval limits'}`, type: 'error' });
			}
		} catch (err: unknown) {
			setFeedback({ message: `Network error: ${(err as Error).message}`, type: 'error' });
		}
	};

	const handleToggleAgent = async (agentId: string, currentLifecycle: string) => {
		const next = currentLifecycle === 'active' ? 'paused' : 'active';
		try {
			const res = await authenticatedFetch(`/api/v1/workforce/agents/${agentId}`, {
				method: 'PATCH',
				body: JSON.stringify({ lifecycle: next })
			});
			if (res.ok) {
				await loadDashboardData();
			}
		} catch (err: unknown) {
			alert(`Agent toggle failed: ${(err as Error).message}`);
		}
	};

	const handleViewMemories = async (agentId: string) => {
		try {
			const res = await authenticatedFetch(
				`/api/v1/workforce/agents/${agentId}/memories`,
			);
			if (res.ok) {
				const d = await res.json();
				setSelectedAgentMemories({
					agentId,
					memories: d.memories || [],
				});
			} else {
				alert("Failed to retrieve agent memories.");
			}
		} catch (err: unknown) {
			alert(`Memory lookup error: ${(err as Error).message}`);
		}
	};

	const handleCreateTask = async (e: React.FormEvent) => {
		e.preventDefault();
		try {
			const res = await authenticatedFetch('/api/v1/tasks', {
				method: 'POST',
				body: JSON.stringify({
					businessUnitId: taskUnit,
					title: taskTitle,
					priority: taskPriority,
					ownerAgentId: taskOwner || null
				})
			});
			const d = await res.json().catch(() => ({}));
			if (res.ok) {
				const createdTask: Task | undefined = d.task;
				setTaskTitle('');
				setTaskFilter('founder');
				if (createdTask?.id) {
					setTasks((prev) => [createdTask, ...prev.filter((t) => t.id !== createdTask.id)]);
					setHighlightedTaskId(createdTask.id);
					setFeedback({ message: `FOUNDER DISPATCHED — Task ${createdTask.id} added to top of pipeline.`, type: 'success' });
					requestAnimationFrame(() => {
						document.getElementById(`task-row-${createdTask.id}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
					});
				} else {
					setFeedback({ message: 'Task dispatched to pipeline in D1', type: 'success' });
				}
				await loadDashboardData();
			} else {
				setFeedback({ message: `Task creation failed: ${d.error || res.status}`, type: 'error' });
			}
		} catch (err: unknown) {
			setFeedback({ message: `Task creation failed: ${(err as Error).message}`, type: 'error' });
		}
	};

	const handleUpdateTaskStatus = async (taskId: string, status: string) => {
		try {
			const res = await authenticatedFetch(`/api/v1/tasks/${taskId}`, {
				method: 'PATCH',
				body: JSON.stringify({ status })
			});
			if (res.ok) {
				await loadDashboardData();
			} else {
				const d = await res.json();
				alert(`Status update failed: ${d.error || 'Blocked'}`);
			}
		} catch (err: unknown) {
			alert(`Update failed: ${(err as Error).message}`);
		}
	};

	const handleExecuteTask = async (taskId: string) => {
		setExecutingTaskId(taskId);
		setFeedback({
			message: `AI Workforce agent executing task ${taskId} with source grounding...`,
			type: "info",
		});
		try {
			const res = await authenticatedFetch(
				`/api/v1/workforce/tasks/${taskId}/execute`,
				{
					method: "POST",
					body: JSON.stringify({}),
				},
			);
			const data = await res.json();
			if (res.ok && data.success) {
				setFeedback({
					message: `Task Completed! Deliverable generated: ${data.title} (SHA-256: ${String(data.sha256Digest).substring(0, 16)}...)`,
					type: "success",
				});
				await loadDashboardData();
				if (data.deliverableId) {
					setSelectedDeliverable({
						id: data.deliverableId,
						taskId,
						agentId: data.agentId,
						deliverableType: data.deliverableType,
						title: data.title,
						summary: data.summary,
						dataJson: data.dataJson,
						evidenceSourcesJson: data.evidenceSources || [],
						sha256Digest: data.sha256Digest,
						modelUsed: data.modelUsed,
						tokensUsedJson: data.tokensUsed,
						costMyrSen: data.costMyrSen,
						requiresFounderApproval: data.requiresFounderApproval,
						createdAtUtc: new Date().toISOString(),
					});
				}
			} else {
				setFeedback({
					message: `Execution Halted: ${data.error || "Execution failed"}`,
					type: "error",
				});
				await loadDashboardData();
			}
		} catch (err: unknown) {
			setFeedback({
				message: `Task execution error: ${(err as Error).message}`,
				type: "error",
			});
		} finally {
			setExecutingTaskId(null);
		}
	};

	const handleRunMeeting = async (e: React.FormEvent) => {
		e.preventDefault();
		setRunningMeeting(true);
		setFeedback({
			message:
				"Convening multi-agent strategic meeting (COO, Strategy, Creative, History, Finance, QA)...",
			type: "info",
		});
		try {
			const agendaArr = newMeetingAgenda
				.split(",")
				.map((s) => s.trim())
				.filter(Boolean);
			const res = await authenticatedFetch("/api/v1/workforce/meetings/run", {
				method: "POST",
				body: JSON.stringify({
					businessUnitId: newMeetingUnit,
					title: newMeetingTitle,
					agenda:
						agendaArr.length > 0 ? agendaArr : ["Strategic roadmap alignment"],
				}),
			});
			const data = await res.json();
			if (res.ok && data.success) {
				setFeedback({
					message: `Strategic Meeting Concluded (${data.totalTurns} turns). Minutes and action items recorded to D1.`,
					type: "success",
				});
				await loadDashboardData();
				if (data.meetingId) {
					handleViewMeetingTranscript(data.meetingId, newMeetingTitle);
				}
			} else {
				setFeedback({
					message: `Meeting failed: ${data.error || "Execution halted"}`,
					type: "error",
				});
			}
		} catch (err: unknown) {
			setFeedback({
				message: `Meeting error: ${(err as Error).message}`,
				type: "error",
			});
		} finally {
			setRunningMeeting(false);
		}
	};

	const handleViewMeetingTranscript = async (
		meetingId: string,
		title = "Strategic Meeting",
	) => {
		try {
			const res = await authenticatedFetch(
				`/api/v1/workforce/meetings/${meetingId}/transcript`,
			);
			if (res.ok) {
				const data = await res.json();
				setSelectedTranscript({
					meetingId,
					title,
					turns: data.transcripts || [],
				});
			} else {
				alert("Failed to load meeting transcript.");
			}
		} catch (err: unknown) {
			alert(`Error loading transcript: ${(err as Error).message}`);
		}
	};

	const handleDecideApproval = async (approvalId: string, decision: 'approved' | 'rejected') => {
		try {
			const res = await authenticatedFetch(`/api/v1/approvals/${approvalId}/decide`, {
				method: 'POST',
				body: JSON.stringify({ decision })
			});
			if (res.ok) {
				await loadDashboardData();
			}
		} catch (err: unknown) {
			alert(`Approval decision failed: ${(err as Error).message}`);
		}
	};

	const handleVerifyChain = async () => {
		setChainStatus('Verifying cryptographic SHA-256 links in D1...');
		try {
			const res = await authenticatedFetch('/api/v1/events/verify');
			const d = await res.json();
			if (d.valid) {
				setIsChainValid(true);
				setChainStatus(`Chain Verified: ${d.eventCount} events sequentially validated without forks`);
			} else {
				setIsChainValid(false);
				setChainStatus(`Chain Broken: Fork at event #${d.brokenSequence} (${d.brokenEventId})`);
			}
		} catch (err: unknown) {
			setIsChainValid(false);
			setChainStatus(`Verification error: ${(err as Error).message}`);
		}
	};

	const handleEmergencyAction = async (action: 'kill-switch' | 'pause-paid' | 'pause-publishing' | 'reset') => {
		if (action === 'kill-switch' && !confirm('CONFIRM EMERGENCY KILL SWITCH: This will immediately halt all operations across all business units.')) {
			return;
		}
		const endpoint = action === 'reset' ? '/api/v1/system/emergency-reset' : `/api/v1/system/${action}`;
		try {
			const res = await authenticatedFetch(endpoint, { method: 'POST' });
			const d = await res.json();
			setFeedback({ message: `Emergency control applied: ${d.message || action}`, type: 'info' });
			await loadDashboardData();
		} catch (err: unknown) {
			setFeedback({ message: `Emergency control failed: ${(err as Error).message}`, type: 'error' });
		}
	};

	const filteredAgents = deptFilter === 'ALL' ? agents : agents.filter(a => a.department === deptFilter);

	return (
		<div style={{ maxWidth: 1200, margin: "0 auto" }}>
			{/* Header Bar */}
			<header className="header">
				<div>
					<div className="brand-title">
						VELORYN GROUP{" "}
						<span className="badge badge-amber">RM200 CEILING</span>{" "}
						<span className="badge badge-purple">{operatingConsole?.roadmapStage || "MVP-4 CONTROLLED ACCEPTANCE"}</span>
					</div>
					<div className="notice">
						Autonomous AI Media Conglomerate (Parent: Veloryn Group | Business
						Units: Mayurix Worlds, Skandora Picks)
					</div>
				</div>
				<div className="auth-bar">
					{authState === "verified" ? (
						<>
							<span className="badge badge-green">
								Authenticated: {founderIdentity}
							</span>
							<button
								type="button"
								className="btn btn-secondary btn-sm"
								onClick={handleSignOut}
							>
								Sign Out
							</button>
						</>
					) : authState === "verifying" ? (
						<span className="badge badge-cyan">Verifying Session...</span>
					) : (
						<div style={{ display: "flex", alignItems: "center", gap: 8 }}>
							<span className="badge badge-gray">Unauthenticated</span>
							<div id="google-signin-btn" />
						</div>
					)}
					<div style={{ display: "inline-flex", background: "rgba(15, 23, 42, 0.9)", border: "1px solid rgba(148, 163, 184, 0.25)", borderRadius: 8, padding: 2 }}>
						<button
							type="button"
							className={`btn btn-sm ${viewMode === "3d" ? "btn-primary" : "btn-secondary"}`}
							style={{ border: "none", padding: "4px 10px" }}
							onClick={() => handleSwitchViewMode("3d")}
						>
							3D Virtual HQ
						</button>
						<button
							type="button"
							className={`btn btn-sm ${viewMode === "2d" ? "btn-primary" : "btn-secondary"}`}
							style={{ border: "none", padding: "4px 10px" }}
							onClick={() => handleSwitchViewMode("2d")}
						>
							2D Console
						</button>
					</div>
					<button
						type="button"
						className="btn btn-primary btn-sm"
						onClick={loadDashboardData}
					>
						Refresh D1 State
					</button>
				</div>
			</header>

			{/* Global Quick Metrics */}
			<section className="metrics-bar">
				<div className="metric-card">
					<div className="metric-label">Capital Hard Ceiling</div>
					<div className="metric-value">
						RM {formatMyrAmount(finance?.totalCapitalMyrSen, 20000)}
					</div>
					<div className="metric-sub">
						Unallocated: RM {formatMyrAmount(operatingConsole?.finance?.unallocatedCompanyCapitalSen ?? 15500, 15500)}
					</div>
				</div>
				<div className="metric-card">
					<div className="metric-label">fal Prepaid Committed</div>
					<div className="metric-value">
						RM {formatMyrAmount(operatingConsole?.finance?.committedPrepaidMyrSen ?? 4500, 4500)}
					</div>
					<div className="metric-sub">USD 10.00 Prepaid Credit (4.50 FX)</div>
				</div>
				<div className="metric-card">
					<div className="metric-label">Actual Provider Consumption</div>
					<div className="metric-value">
						RM {formatMyrAmount(operatingConsole?.finance?.actualConsumedMyrSen ?? 108, 108)}
					</div>
					<div className="metric-sub">USD 0.24 Realized (SH-01 Pilot)</div>
				</div>
				<div className="metric-card">
					<div className="metric-label">Remaining Provider Balance</div>
					<div className="metric-value" style={{ color: "#4ADE80" }}>
						RM {formatMyrAmount(operatingConsole?.finance?.remainingProviderMyrSen ?? 4392, 4392)}
					</div>
					<div className="metric-sub">USD 9.76 (~{operatingConsole?.providerStatus?.fal?.estimatedRemaining6sClips ?? 40} x 6s clips)</div>
				</div>
				<div className="metric-card">
					<div className="metric-label">System State</div>
					<div className="metric-value" style={{ fontSize: 16, marginTop: 8 }}>
						{emergency.killSwitchActive ? (
							<span className="badge badge-red">HALTED</span>
						) : emergency.pausePaidActive ? (
							<span className="badge badge-amber">PAID PAUSED</span>
						) : (
							<span className="badge badge-green">Operational (MVP-4)</span>
						)}
					</div>
					<div className="metric-sub">Publishing: DISABLED | G6: FROZEN</div>
				</div>
			</section>

			{/* Global Feedback Banner */}
			{PORTAL_API_CONFIG.error && (
				<div style={{
					padding: "10px 16px",
					borderRadius: 6,
					marginBottom: 12,
					fontSize: 13,
					background: "rgba(239,68,68,0.18)",
					border: "1px solid #EF4444",
					color: "#FCA5A5",
				}}>
					{PORTAL_API_CONFIG.error}
				</div>
			)}
			{webglFallbackReason && (
				<div style={{
					padding: "10px 16px",
					borderRadius: 6,
					marginBottom: 12,
					fontSize: 13,
					background: "rgba(245,158,11,0.14)",
					border: "1px solid rgba(245,158,11,0.45)",
					color: "#FCD34D",
				}}>
					{webglFallbackReason}
				</div>
			)}
			{feedback && (
				<div style={{
					padding: '10px 16px',
					borderRadius: 6,
					marginBottom: 16,
					fontSize: 13,
					background: feedback.type === 'success' ? 'rgba(34,197,94,0.15)' : feedback.type === 'error' ? 'rgba(239,68,68,0.15)' : 'rgba(56,189,248,0.15)',
					border: `1px solid ${feedback.type === 'success' ? '#22C55E' : feedback.type === 'error' ? '#EF4444' : '#38BDF8'}`,
					color: feedback.type === 'success' ? '#4ADE80' : feedback.type === 'error' ? '#F87171' : '#38BDF8'
				}}>
					{feedback.message}
				</div>
			)}

			{viewMode === "3d" && (
				<section style={{ marginBottom: 20 }}>
					<div style={{ display: "grid", gridTemplateColumns: selectedOfficeZone !== "overview" ? "minmax(0, 1fr) 360px" : "1fr", gap: 14, alignItems: "stretch" }}>
						<div style={{ height: 600, borderRadius: 14, border: "1px solid rgba(56, 189, 248, 0.22)", overflow: "hidden" }}>
							<Suspense
								fallback={
									<div style={{ height: "100%", display: "flex", alignItems: "center", justifyContent: "center", background: "#0B1020", color: "#94A3B8" }}>
										Loading Veloryn 3D Virtual HQ...
									</div>
								}
							>
								<VirtualOffice3D
									selectedZone={selectedOfficeZone}
									onSelectZone={setSelectedOfficeZone}
									onWebGLUnavailable={handleWebGLUnavailable}
									metrics={{
										totalCapitalMyr: `RM ${formatMyrAmount(finance?.totalCapitalMyrSen, 20000, 0)}`,
										activeReservationsMyr: `RM ${formatMyrAmount(finance?.reservedMyrSen, 0)}`,
										pendingApprovals: approvals.filter((a) => a.status === "pending").length,
										activeTasks: tasks.filter((t) => t.status !== "completed" && t.status !== "cancelled").length,
										activeMeetings: meetings.length,
										agentCount: agents.length || 15,
										publishingEnabled: false,
										killSwitchActive: emergency.killSwitchActive || emergency.pausePublishingActive,
										mayurixViews: g5AnalyticsSummary?.mayurix.totalViews ?? 0,
										skandoraClicks: g5AnalyticsSummary?.skandora.totalClicks ?? 0,
									}}
								/>
							</Suspense>
						</div>

						{selectedOfficeZone !== "overview" && (() => {
							const zone = OFFICE_ZONES.find((z) => z.id === selectedOfficeZone);
							if (!zone) return null;
							return (
								<aside
									className="card"
									style={{
										margin: 0,
										display: "flex",
										flexDirection: "column",
										justifyContent: "space-between",
										gap: 12,
										borderColor: zone.accentHex,
									}}
								>
									<div>
										<div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 8 }}>
											<div>
												<span className="badge badge-cyan" style={{ marginBottom: 6 }}>{zone.subtitle}</span>
												<h3 className="card-title" style={{ margin: 0 }}>{zone.name}</h3>
											</div>
											<button
												type="button"
												className="btn btn-secondary btn-sm"
												onClick={() => setSelectedOfficeZone("overview")}
											>
												×
											</button>
										</div>
										<p style={{ fontSize: 13, color: "var(--text-muted)", marginTop: 10 }}>{zone.description}</p>
										<div style={{ marginTop: 12 }}>
											<div style={{ fontSize: 11, textTransform: "uppercase", color: "var(--text-muted)", marginBottom: 6 }}>
												Assigned Roles
											</div>
											<div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
												{zone.primaryAgents.map((ag) => (
													<span key={ag} className="badge badge-purple">{ag}</span>
												))}
											</div>
										</div>
										<div style={{ marginTop: 14, padding: 10, borderRadius: 8, background: "rgba(15, 23, 42, 0.7)", fontSize: 12 }}>
											<div><strong>Capital Ceiling:</strong> RM {formatMyrAmount(finance?.totalCapitalMyrSen, 20000)}</div>
											<div><strong>Pending Approvals:</strong> {approvals.filter((a) => a.status === "pending").length}</div>
											<div><strong>Active Tasks:</strong> {tasks.filter((t) => t.status !== "completed" && t.status !== "cancelled").length}</div>
											<div><strong>Publishing:</strong> DISABLED (G5 Baseline)</div>
										</div>
									</div>
									<div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
										<button
											type="button"
											className="btn btn-primary"
											onClick={() => {
												setActiveTab(zone.portalTab);
												handleSwitchViewMode("2d");
											}}
										>
											Open Full 2D View →
										</button>
										<button
											type="button"
											className="btn btn-secondary btn-sm"
											onClick={() => setSelectedOfficeZone("overview")}
										>
											Return to HQ Overview
										</button>
									</div>
								</aside>
							);
						})()}
					</div>

					{/* Compact Zone Quick-Jump Bar */}
					<div
						style={{
							display: "flex",
							gap: 6,
							flexWrap: "wrap",
							alignItems: "center",
							marginTop: 10,
							padding: "8px 10px",
							borderRadius: 10,
							background: "rgba(15, 23, 42, 0.85)",
							border: "1px solid rgba(148, 163, 184, 0.2)",
						}}
					>
						<button
							type="button"
							className={`btn btn-sm ${selectedOfficeZone === "overview" ? "btn-primary" : "btn-secondary"}`}
							onClick={() => setSelectedOfficeZone("overview")}
						>
							HQ Overview
						</button>
						{OFFICE_ZONES.map((z) => (
							<button
								key={z.id}
								type="button"
								className={`btn btn-sm ${selectedOfficeZone === z.id ? "btn-primary" : "btn-secondary"}`}
								onClick={() => setSelectedOfficeZone(z.id)}
							>
								{z.shortName}
							</button>
						))}
					</div>
				</section>
			)}

			{viewMode === "2d" && (
			<>
			{/* Navigation Tabs */}
			<nav className="tabs-nav">
				<button
					type="button"
					className={`tab-btn ${activeTab === "command" ? "active" : ""}`}
					onClick={() => setActiveTab("command")}
				>
					Command Center
				</button>
				<button
					type="button"
					className={`tab-btn ${activeTab === "finance" ? "active" : ""}`}
					onClick={() => setActiveTab("finance")}
				>
					Finance & Ledger
				</button>
				<button
					type="button"
					className={`tab-btn ${activeTab === "workforce" ? "active" : ""}`}
					onClick={() => setActiveTab("workforce")}
				>
					AI Workforce (15)
				</button>
				<button
					type="button"
					className={`tab-btn ${activeTab === "units" ? "active" : ""}`}
					onClick={() => setActiveTab("units")}
				>
					Business Units
				</button>
				<button
					type="button"
					className={`tab-btn ${activeTab === "tasks" ? "active" : ""}`}
					onClick={() => setActiveTab("tasks")}
				>
					Task Pipeline
				</button>
				<button
					type="button"
					className={`tab-btn ${activeTab === "meetings" ? "active" : ""}`}
					onClick={() => setActiveTab("meetings")}
				>
					Meetings & Board
				</button>
				<button
					type="button"
					className={`tab-btn ${activeTab === "media" ? "active" : ""}`}
					onClick={() => setActiveTab("media")}
				>
					Media Studio (G4)
				</button>
				<button
					type="button"
					className={`tab-btn ${activeTab === "distribution" ? "active" : ""}`}
					onClick={() => setActiveTab("distribution")}
				>
					Distribution (G5.1)
				</button>
				<button
					type="button"
					className={`tab-btn ${activeTab === "models" ? "active" : ""}`}
					onClick={() => setActiveTab("models")}
				>
					Models & Quotas
				</button>
				<button
					type="button"
					className={`tab-btn ${activeTab === "approvals" ? "active" : ""}`}
					onClick={() => setActiveTab("approvals")}
				>
					Approvals
				</button>
				<button
					type="button"
					className={`tab-btn ${activeTab === "events" ? "active" : ""}`}
					onClick={() => setActiveTab("events")}
				>
					Audit Log (SHA-256)
				</button>
				<button
					type="button"
					className={`tab-btn ${activeTab === "emergency" ? "active" : ""}`}
					onClick={() => setActiveTab("emergency")}
				>
					Emergency Controls
				</button>
			</nav>

			{/* Tab 0: Founder Command Center */}
			{activeTab === "command" && (
				<div className="dashboard-grid" style={{ display: "grid", gap: 16 }}>
					<div className="card">
						<div className="card-header">
							<h3 className="card-title">Founder Operating Command Center ({operatingConsole?.roadmapStage || "MVP-4 CONTROLLED ACCEPTANCE"})</h3>
							<div style={{ display: "flex", gap: 8, alignItems: "center" }}>
								<span className="badge badge-purple">fal: {operatingConsole?.providerStatus?.fal?.status || "CONFIGURED"}</span>
								<span className="badge badge-amber">Publishing: DISABLED</span>
							</div>
						</div>

						{operatingConsole?.companyPulse && (
							<div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: 12, marginBottom: 16, padding: 12, background: "#0f172a", borderRadius: 8, border: "1px solid #1e293b" }}>
								<div>
									<div style={{ fontSize: 11, color: "#94a3b8", textTransform: "uppercase" }}>What Veloryn Is Doing</div>
									<div style={{ fontSize: 13, marginTop: 4 }}>{operatingConsole.companyPulse.whatVelorynIsDoing}</div>
								</div>
								<div>
									<div style={{ fontSize: 11, color: "#94a3b8", textTransform: "uppercase" }}>Requires Your Attention</div>
									<div style={{ fontSize: 13, marginTop: 4, color: "#FBBF24", fontWeight: 600 }}>
										{operatingConsole.companyPulse.requiresAttentionCount} item(s) — {operatingConsole.companyPulse.nextAction}
									</div>
								</div>
								<div>
									<div style={{ fontSize: 11, color: "#94a3b8", textTransform: "uppercase" }}>Current Blockers</div>
									<ul style={{ margin: "4px 0 0 16px", padding: 0, fontSize: 12, color: "#FCA5A5" }}>
										{(operatingConsole.companyPulse.blockers || []).map((b: string) => (
											<li key={b}>{b}</li>
										))}
									</ul>
								</div>
								<div style={{ display: "flex", flexDirection: "column", justifyContent: "space-between", alignItems: "flex-start", gap: 8 }}>
									<div style={{ fontSize: 12 }}>
										<strong>Prepaid Credit:</strong> USD 10.00 (RM45.00)<br />
										<strong>Consumed:</strong> USD 0.24 (RM1.08) | <strong>Remaining:</strong> USD 9.76
									</div>
									{operatingConsole?.businessUnits?.mayurix?.activeEpisodeId && (
										<button
											type="button"
											className="btn btn-primary"
											disabled={actingShot}
											onClick={() => handleContinueProduction(operatingConsole.businessUnits.mayurix.activeEpisodeId)}
										>
											{actingShot ? "Processing..." : "Continue Production"}
										</button>
									)}
								</div>
							</div>
						)}

						<div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(160px, 1fr))", gap: 12, marginBottom: 16 }}>
							<div><strong>Active Agents:</strong> {commandCenter?.agentCount ?? agents.length} / 15</div>
							<div><strong>Objectives:</strong> {commandCenter?.objectives?.length ?? 0}</div>
							<div><strong>Tasks:</strong> {commandCenter?.tasks?.length ?? 0}</div>
							<div><strong>Handoffs:</strong> {commandCenter?.handoffs?.length ?? 0}</div>
							<div><strong>Awaiting Founder:</strong> {operatingConsole?.companyPulse?.requiresAttentionCount ?? 0}</div>
							<div><strong>Queue / Incident Alerts:</strong> {commandCenter?.incidentsAndQueueAlerts?.length ?? 0}</div>
						</div>
						<div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
							<select
								value={objectiveBu}
								onChange={(e) => setObjectiveBu(e.target.value as "MAYURIX" | "SKANDORA" | "HQ")}
								style={{ padding: "8px 10px", borderRadius: 6, background: "#0f172a", color: "#f8fafc", border: "1px solid #334155" }}
							>
								<option value="MAYURIX">MAYURIX WORLDS</option>
								<option value="SKANDORA">SKANDORA PICKS</option>
								<option value="HQ">VELORYN HQ</option>
							</select>
							<input
								type="text"
								value={objectiveInstruction}
								onChange={(e) => setObjectiveInstruction(e.target.value)}
								placeholder="Enter Founder objective (e.g., Develop 3 Mayurix sci-fi concepts and prepare review package)..."
								style={{ flex: 1, minWidth: 260, padding: "8px 12px", borderRadius: 6, background: "#0f172a", color: "#f8fafc", border: "1px solid #334155" }}
							/>
							<button
								type="button"
								className="btn btn-primary"
								disabled={submittingObjective || !objectiveInstruction.trim()}
								onClick={handleSubmitFounderObjective}
							>
								{submittingObjective ? "Dispatching Workforce..." : "Submit & Run Workforce"}
							</button>
						</div>
					</div>

					{/* Business Unit Operating Cards */}
					{operatingConsole?.businessUnits && (
						<div className="grid-2">
							<div className="card">
								<div className="card-header">
									<h3 className="card-title">Mayurix Worlds — {operatingConsole.businessUnits.mayurix?.activeEpisodeId || "No Active Episode"}</h3>
									<span className="badge badge-cyan">{operatingConsole.businessUnits.mayurix?.progressPct ?? 0}% Complete</span>
								</div>
								<div style={{ fontSize: 13, display: "grid", gap: 6 }}>
									<div><strong>Title:</strong> {operatingConsole.businessUnits.mayurix?.title || "-"}</div>
									<div><strong>Current Stage:</strong> {operatingConsole.businessUnits.mayurix?.currentStage}</div>
									<div><strong>Responsible Agent:</strong> {operatingConsole.businessUnits.mayurix?.responsibleAgent}</div>
									<div><strong>Last Completed:</strong> {operatingConsole.businessUnits.mayurix?.lastCompletedActivity || "-"}</div>
									<div><strong>Next Activity:</strong> {operatingConsole.businessUnits.mayurix?.nextActivity || "-"}</div>
									<div><strong>Provider / Model:</strong> {operatingConsole.businessUnits.mayurix?.provider} / {operatingConsole.businessUnits.mayurix?.model}</div>
									<div><strong>Production Cost:</strong> ${Number(operatingConsole.businessUnits.mayurix?.productionCostUsd || 0).toFixed(2)} USD (RM {formatMyrAmount(operatingConsole.businessUnits.mayurix?.productionCostMyrSen, 0)})</div>
									<div><strong>Distribution Readiness:</strong> <span className="badge badge-amber">{operatingConsole.businessUnits.mayurix?.distributionReadiness}</span></div>
								</div>
							</div>

							<div className="card">
								<div className="card-header">
									<h3 className="card-title">Skandora Picks</h3>
									<span className="badge badge-amber">{operatingConsole.businessUnits.skandora?.status}</span>
								</div>
								<p style={{ fontSize: 13, color: "#CBD5E1", lineHeight: 1.5 }}>
									{operatingConsole.businessUnits.skandora?.founderInputRequired}
								</p>
								<p style={{ fontSize: 12, color: "#94A3B8" }}>
									Anti-fabrication invariant active: zero dummy or invented product specs are permitted.
								</p>
							</div>
						</div>
					)}

					{/* Approval Inbox: Shot Production Authorization */}
					{(operatingConsole?.approvalInbox || []).length > 0 && (
						<div className="card">
							<div className="card-header">
								<h3 className="card-title">Approval Inbox — Next Production Authorization</h3>
								<span className="badge badge-amber">Founder Spend Decision Required</span>
							</div>
							{operatingConsole.approvalInbox.map((item: { approvalType?: string; episodeId: string; shotId: string; agentRecommendation: string; provider: string; modelId: string; videoAssetKey?: string | null; videoSha256?: string | null; technicalQaStatus?: string; estimatedCostUsd: number; estimatedCostMyrSen: number }) => (
								<div key={`${item.approvalType || "AUTH"}-${item.episodeId}-${item.shotId}`} style={{ display: "flex", flexWrap: "wrap", justifyContent: "space-between", alignItems: "center", gap: 12, padding: 12, background: "#0f172a", borderRadius: 8, marginBottom: 8 }}>
									<div style={{ fontSize: 13 }}>
										<div><strong>{item.episodeId} / {item.shotId} {item.approvalType === "SHOT_VISUAL_REVIEW" ? "Visual Review" : "Production Authorization"}</strong></div>
										<div style={{ color: "#94A3B8", marginTop: 4 }}>{item.agentRecommendation}</div>
										<div style={{ marginTop: 4 }}>
											<strong>Provider:</strong> {item.provider} (<code>{item.modelId}</code>) | <strong>Cost:</strong> ${item.estimatedCostUsd.toFixed(2)} USD (RM {formatMyrAmount(item.estimatedCostMyrSen, 108)})
											{item.technicalQaStatus ? <> | <strong>Technical QA:</strong> <span className="badge badge-green">{item.technicalQaStatus}</span></> : null}
										</div>
										{item.videoAssetKey ? (
											<div style={{ marginTop: 8 }}>
												<video
													controls
													preload="metadata"
													style={{ width: 140, maxHeight: 220, borderRadius: 6, background: "#000" }}
													src={`${PORTAL_API_CONFIG.apiBase}/api/v1/media/assets/${encodeURIComponent(item.videoAssetKey)}`}
												>
													<track kind="captions" label="English" />
												</video>
											</div>
										) : null}
									</div>
									<div style={{ display: "flex", gap: 8 }}>
										{item.approvalType === "SHOT_VISUAL_REVIEW" ? (
											<>
												<button type="button" className="btn btn-primary" disabled={actingShot} onClick={() => handleShotAction(item.episodeId, item.shotId, "APPROVE")}>
													Approve
												</button>
												<button type="button" className="btn btn-secondary" disabled={actingShot} onClick={() => handleShotAction(item.episodeId, item.shotId, "REGENERATE")}>
													Regenerate
												</button>
												<button type="button" className="btn btn-secondary" disabled={actingShot} onClick={() => handleShotAction(item.episodeId, item.shotId, "REJECT")}>
													Reject
												</button>
											</>
										) : (
											<>
												<button type="button" className="btn btn-primary" disabled={actingShot} onClick={() => handleShotAction(item.episodeId, item.shotId, "APPROVE_SPEND_AND_CONTINUE")}>
													Approve Spend &amp; Continue
												</button>
												<button type="button" className="btn btn-secondary" disabled={actingShot} onClick={() => handleShotAction(item.episodeId, item.shotId, "HOLD")}>
													Hold
												</button>
												<button type="button" className="btn btn-secondary" disabled={actingShot} onClick={() => handleShotAction(item.episodeId, item.shotId, "CHANGE_PROVIDER")}>
													Change Provider
												</button>
											</>
										)}
									</div>
								</div>
							))}
						</div>
					)}

					{/* MAYURIX-EP001 Complete Workflow Timeline & Shot Pipeline */}
					{operatingConsole?.episodeDetail && (
						<div className="card">
							<div className="card-header">
								<h3 className="card-title">{operatingConsole.episodeDetail.episodeId} — Production Timeline &amp; Shots</h3>
								<span className="badge badge-cyan">{operatingConsole.episodeDetail.title}</span>
							</div>
							<div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginBottom: 16 }}>
								{(operatingConsole.episodeDetail.workflowStages || []).map((st: { stage: string; status: string; owner: string }) => (
									<div key={st.stage} style={{ padding: "6px 10px", borderRadius: 6, background: "#0f172a", border: "1px solid #334155", fontSize: 11 }}>
										<div style={{ fontWeight: 600 }}>{st.stage}</div>
										<div style={{ color: st.status === "COMPLETED" ? "#4ADE80" : st.status === "BLOCKED" ? "#F87171" : st.status === "FOUNDER_REVIEW_REQUIRED" ? "#FBBF24" : "#94A3B8" }}>
											{st.status} ({st.owner})
										</div>
									</div>
								))}
							</div>

							<div className="table-container">
								<table>
									<thead>
										<tr>
											<th>Shot</th>
											<th>Status</th>
											<th>Provider / Model</th>
											<th>Spec</th>
											<th>QA</th>
											<th>Cost</th>
											<th>Media / Preview</th>
										</tr>
									</thead>
									<tbody>
										{(operatingConsole.episodeDetail.shots || []).map((sh: { shot_id: string; status: string; provider_gateway: string; model_id: string; resolution: string; duration_sec: number; technical_qa_status: string; founder_qa_status: string; actual_cost_usd: number; actual_cost_sen: number; estimated_cost_usd: number; estimated_cost_sen: number; video_asset_key?: string; video_sha256?: string; provider_request_id?: string }) => (
											<tr key={sh.shot_id}>
												<td><strong>{sh.shot_id}</strong></td>
												<td>
													<span className={`badge ${sh.status === "FOUNDER_APPROVED" ? "badge-green" : "badge-amber"}`}>
														{sh.status}
													</span>
												</td>
												<td style={{ fontSize: 12 }}>{sh.provider_gateway} / <code>{sh.model_id}</code></td>
												<td style={{ fontSize: 12 }}>{sh.resolution} | {Number(sh.duration_sec).toFixed(2)}s</td>
												<td style={{ fontSize: 12 }}>Tech: {sh.technical_qa_status} | Founder: {sh.founder_qa_status}</td>
												<td style={{ fontSize: 12 }}>
													{Number(sh.actual_cost_sen) > 0
														? `$${Number(sh.actual_cost_usd).toFixed(2)} (RM${formatMyrAmount(sh.actual_cost_sen, 0)})`
														: `Est. $${Number(sh.estimated_cost_usd).toFixed(2)} (RM${formatMyrAmount(sh.estimated_cost_sen, 108)})`}
												</td>
												<td>
													{sh.video_asset_key ? (
														<div style={{ display: "grid", gap: 4 }}>
															<video
																controls
																preload="metadata"
																style={{ width: 140, maxHeight: 220, borderRadius: 6, background: "#000" }}
																src={`${PORTAL_API_CONFIG.apiBase}/api/v1/media/assets/${encodeURIComponent(sh.video_asset_key)}`}
															>
																<track kind="captions" label="English" />
															</video>
															<span style={{ fontSize: 10, fontFamily: "monospace", color: "#94A3B8" }}>
																SHA: {String(sh.video_sha256 || "").slice(0, 12)}... | Req: {String(sh.provider_request_id || "").slice(0, 10)}...
															</span>
														</div>
													) : sh.status === "FAILED" ? (
														<span style={{ fontSize: 12, color: "#FCA5A5" }}>
															{String(sh.error_code || "FAILED")}
															{sh.error_message ? `: ${String(sh.error_message)}` : ""}
														</span>
													) : (
														<span style={{ fontSize: 12, color: "#94A3B8" }}>Locked pending Founder release</span>
													)}
												</td>
											</tr>
										))}
									</tbody>
								</table>
							</div>
						</div>
					)}

					<div className="card">
						<div className="card-header">
							<h3 className="card-title">Founder Escalations & Approvals Inbox</h3>
						</div>
						{(commandCenter?.escalations || []).length === 0 ? (
							<p style={{ color: "var(--text-muted)" }}>No pending Founder escalations.</p>
						) : (
							<div className="table-container">
								<table>
									<thead>
										<tr>
											<th>Escalation</th>
											<th>Unit</th>
											<th>Agent</th>
											<th>Issue</th>
											<th>Status</th>
											<th>Decision</th>
										</tr>
									</thead>
									<tbody>
										{(commandCenter?.escalations || []).map((esc) => (
											<tr key={esc.escalation_id}>
												<td>{esc.escalation_id}</td>
												<td>{esc.business_unit_id}</td>
												<td>{esc.requested_by_agent_id}</td>
												<td>{esc.issue}</td>
												<td>{esc.status}</td>
												<td style={{ display: "flex", gap: 6 }}>
													{esc.status === "FOUNDER_DECISION_REQUIRED" && (
														<>
															<button type="button" className="btn btn-sm btn-primary" onClick={() => handleDecideEscalation(esc.escalation_id, "APPROVED")}>Approve</button>
															<button type="button" className="btn btn-sm btn-secondary" onClick={() => handleDecideEscalation(esc.escalation_id, "REVISION_REQUESTED")}>Revise</button>
															<button type="button" className="btn btn-sm btn-danger" onClick={() => handleDecideEscalation(esc.escalation_id, "REJECTED")}>Reject</button>
														</>
													)}
												</td>
											</tr>
										))}
									</tbody>
								</table>
							</div>
						)}
					</div>

					<div className="card">
						<div className="card-header">
							<h3 className="card-title">COO Planning Mode &amp; QA Revision Status</h3>
						</div>
						{(commandCenter?.objectives || []).length === 0 ? (
							<p style={{ color: "var(--text-muted)" }}>No objectives submitted yet.</p>
						) : (
							<div className="table-container">
								<table>
									<thead>
										<tr>
											<th>Objective</th>
											<th>Unit</th>
											<th>Planning Mode</th>
											<th>Plan Hash</th>
											<th>Status</th>
										</tr>
									</thead>
									<tbody>
										{(commandCenter?.objectives || []).slice(0, 10).map((obj) => (
											<tr key={String(obj.objective_id)}>
												<td>{String(obj.objective_id)}</td>
												<td>{String(obj.business_unit_id)}</td>
												<td>
													<span className={`badge ${String(obj.planning_mode) === "AI_GENERATED" ? "badge-green" : "badge-amber"}`}>
														{String(obj.planning_mode || "SAFE_FALLBACK")}
													</span>
												</td>
												<td style={{ fontFamily: "monospace", fontSize: 12 }}>{String(obj.plan_hash || "-").slice(0, 12)}</td>
												<td>{String(obj.status)}</td>
											</tr>
										))}
									</tbody>
								</table>
							</div>
						)}
					</div>

					<div className="card">
						<div className="card-header">
							<h3 className="card-title">Agent Execution Attribution &amp; Handoffs</h3>
						</div>
						<div className="table-container">
							<table>
								<thead>
									<tr>
										<th>Agent</th>
										<th>Action</th>
										<th>Model</th>
										<th>Quota</th>
										<th>Handoff</th>
										<th>Decision</th>
									</tr>
								</thead>
								<tbody>
									{(commandCenter?.executions || []).slice(0, 15).map((ex) => (
										<tr key={ex.execution_id}>
											<td>{ex.agent_id}</td>
											<td>{ex.action_type}</td>
											<td>{ex.model}</td>
											<td>{ex.quota_used}</td>
											<td>{ex.handoff_from || "-"} → {ex.handoff_to || "-"}</td>
											<td>{ex.decision}</td>
										</tr>
									))}
								</tbody>
							</table>
						</div>
					</div>
				</div>
			)}

			{activeTab === 'finance' && (
				<div className="grid-2">
					<div className="card">
						<div className="card-header">
							<h3 className="card-title">Provider Prepaid &amp; Realized Consumption</h3>
							<span className="badge badge-green">FX: 4.50 MYR/USD</span>
						</div>
						<div className="table-container">
							<table>
								<thead>
									<tr>
										<th>Metric</th>
										<th>USD</th>
										<th>MYR</th>
									</tr>
								</thead>
								<tbody>
									<tr>
										<td>Company Hard Capital Ceiling</td>
										<td>-</td>
										<td>RM {formatMyrAmount(operatingConsole?.finance?.companyCapitalCeilingSen ?? 20000, 20000)}</td>
									</tr>
									<tr>
										<td>fal Prepaid Capital Committed</td>
										<td>$10.00</td>
										<td>RM {formatMyrAmount(operatingConsole?.finance?.committedPrepaidMyrSen ?? 4500, 4500)}</td>
									</tr>
									<tr>
										<td>Actual Provider Consumption (SH-01)</td>
										<td>${((operatingConsole?.finance?.actualConsumedMyrSen ?? 108) / 450).toFixed(2)}</td>
										<td>RM {formatMyrAmount(operatingConsole?.finance?.actualConsumedMyrSen ?? 108, 108)}</td>
									</tr>
									<tr>
										<td>Remaining fal Prepaid Balance</td>
										<td>${((operatingConsole?.finance?.remainingProviderMyrSen ?? 4392) / 450).toFixed(2)}</td>
										<td>RM {formatMyrAmount(operatingConsole?.finance?.remainingProviderMyrSen ?? 4392, 4392)}</td>
									</tr>
									<tr>
										<td>Unallocated Company Capital</td>
										<td>-</td>
										<td>RM {formatMyrAmount(operatingConsole?.finance?.unallocatedCompanyCapitalSen ?? 15500, 15500)}</td>
									</tr>
								</tbody>
							</table>
						</div>
						<p style={{ fontSize: 12, color: "#94A3B8", marginTop: 10 }}>
							Provider consumption reduces the prepaid provider balance; it does not create a second capital commitment.
						</p>
					</div>

					<div className="card">
						<div className="card-header">
							<h3 className="card-title">D1 Allowances &amp; Cost Centers</h3>
							<span className="badge badge-cyan">Zero-Race SQL</span>
						</div>
						<div className="table-container">
							<table>
								<thead>
									<tr>
										<th>Allowance ID</th>
										<th>Unit</th>
										<th>Ceiling</th>
										<th>Status</th>
									</tr>
								</thead>
								<tbody>
									<tr>
										<td><code>ALW-TEST-001</code></td>
										<td><span className="badge badge-amber">HQ (Simulated Seed)</span></td>
										<td>RM 10.00</td>
										<td><span className="badge badge-green">active</span></td>
									</tr>
									<tr>
										<td><code>ALW-MAYURIX-01</code></td>
										<td><span className="badge badge-cyan">Mayurix Worlds</span></td>
										<td>RM 0.00</td>
										<td><span className="badge badge-gray">standby</span></td>
									</tr>
									<tr>
										<td><code>ALW-SKANDORA-01</code></td>
										<td><span className="badge badge-green">Skandora Picks</span></td>
										<td>RM 0.00</td>
										<td><span className="badge badge-gray">standby</span></td>
									</tr>
								</tbody>
							</table>
						</div>
						<p className="notice">Seeded allowances are strictly simulated. Real production expenditure requires explicit Founder approval and remains RM0.00.</p>
					</div>

					<div className="card">
						<div className="card-header">
							<h3 className="card-title">Execute Atomic Budget Reservation</h3>
							<span className="badge badge-green">Transactional Batch</span>
						</div>
						<form onSubmit={handleReserveBudget}>
							<div className="form-group">
								<label className="form-label" htmlFor="res-unit">Target Business Unit</label>
								<select id="res-unit" value={resUnit} onChange={e => setResUnit(e.target.value as 'HQ' | 'MAYURIX' | 'SKANDORA')}>
									<option value="HQ">Veloryn Group HQ (Governance)</option>
									<option value="MAYURIX">Mayurix Worlds (AI Drama/Shorts)</option>
									<option value="SKANDORA">Skandora Picks (Affiliate Curation)</option>
								</select>
							</div>
							<div className="form-group">
								<label className="form-label" htmlFor="res-allowance">Allowance ID</label>
								<input id="res-allowance" type="text" value={resAllowance} onChange={e => setResAllowance(e.target.value)} required />
							</div>
							<div className="form-group">
								<label className="form-label" htmlFor="res-amount">Estimated Amount (MYR Sen, e.g. 200 = RM2.00)</label>
								<input id="res-amount" type="number" min="1" max="20000" value={resAmount} onChange={e => setResAmount(e.target.value)} required />
							</div>
							<button type="submit" className="btn btn-primary" style={{ width: '100%' }}>Execute Atomic Reservation (10% Buffer)</button>
						</form>
					</div>
				</div>
			)}

			{/* Tab 2: AI Workforce */}
			{activeTab === "workforce" && (
				<div className="card">
					<div className="card-header">
						<div>
							<h3 className="card-title">15 Canonical AI Workforce Agents</h3>
							<div className="notice">
								Autonomous reasoning, persistent D1 memory, domain artifacts,
								and zero-cost model routing.
							</div>
						</div>
						<select
							value={deptFilter}
							onChange={(e) => setDeptFilter(e.target.value)}
							style={{ width: "auto" }}
						>
							<option value="ALL">All Departments (15)</option>
							<option value="Executive">Executive</option>
							<option value="Strategy">Strategy</option>
							<option value="Creative">Creative Studio</option>
							<option value="Production">Production Bay</option>
							<option value="Distribution">Distribution</option>
							<option value="Affiliate">Affiliate</option>
							<option value="Finance">Finance</option>
							<option value="HR">HR</option>
							<option value="IT">IT & Reliability</option>
							<option value="AI R&D">AI R&D</option>
							<option value="Quality">Quality & Compliance</option>
							<option value="BD">Business Development</option>
							<option value="Audit">Internal Audit</option>
						</select>
					</div>
					<div className="grid-3">
						{filteredAgents.map((a) => {
							const m = metrics.find((x) => x.agentId === a.id);
							return (
								<div key={a.id} className="card" style={{ marginBottom: 0 }}>
									<div className="card-header">
										<div>
											<strong>{a.roleName}</strong>
											<div
												style={{
													fontSize: 11,
													color: "var(--text-muted)",
													fontFamily: "monospace",
												}}
											>
												{a.id}
											</div>
										</div>
										<span
											className={`badge ${a.lifecycle === "active" ? "badge-green" : "badge-amber"}`}
										>
											{a.lifecycle}
										</span>
									</div>
									<p style={{ fontSize: 12, marginBottom: 4 }}>
										<strong>Department:</strong> {a.department}
									</p>
									<p style={{ fontSize: 12, marginBottom: 4 }}>
										<strong>Reports To:</strong> {a.reportsTo || "Founder"}
									</p>
									<p
										style={{
											fontSize: 11,
											color: "var(--text-muted)",
											marginBottom: 8,
										}}
									>
										<strong>Prompt:</strong> {a.promptVersion}
									</p>

									{/* Telemetry from agent_metrics */}
									<div
										style={{
											background: "rgba(11, 19, 34, 0.6)",
											borderRadius: 6,
											padding: "8px 10px",
											marginBottom: 10,
											fontSize: 11,
										}}
									>
										<div
											style={{
												display: "flex",
												justifyContent: "space-between",
												marginBottom: 2,
											}}
										>
											<span style={{ color: "var(--text-muted)" }}>Tasks:</span>
											<span>{m?.tasksCompleted ?? 0} done</span>
										</div>
										<div
											style={{
												display: "flex",
												justifyContent: "space-between",
												marginBottom: 2,
											}}
										>
											<span style={{ color: "var(--text-muted)" }}>
												Tokens:
											</span>
											<span>
												{((m?.promptTokens ?? 0) + (m?.completionTokens ?? 0)).toLocaleString()}
											</span>
										</div>
										<div
											style={{
												display: "flex",
												justifyContent: "space-between",
											}}
										>
											<span style={{ color: "var(--text-muted)" }}>Spend:</span>
											<span style={{ color: "#4ADE80", fontWeight: 700 }}>
												RM 0.00 (Free Tier)
											</span>
										</div>
									</div>

									<div style={{ display: "flex", gap: 6 }}>
										<button
											type="button"
											className="btn btn-secondary btn-sm"
											style={{ flex: 1 }}
											onClick={() => handleViewMemories(a.id)}
										>
											View SOPs
										</button>
										<button
											type="button"
											className="btn btn-secondary btn-sm"
											style={{ flex: 1 }}
											onClick={() => handleToggleAgent(a.id, a.lifecycle)}
										>
											{a.lifecycle === "active" ? "Pause" : "Activate"}
										</button>
									</div>
								</div>
							);
						})}
					</div>
				</div>
			)}

			{/* Tab 3: Business Units */}
			{activeTab === 'units' && (
				<div className="grid-3">
					<div className="card">
						<div className="card-header">
							<h3 className="card-title">Veloryn Group HQ</h3>
							<span className="badge badge-cyan">Parent / Governance</span>
						</div>
						<p><strong>Legal Status:</strong> <code>working_unverified</code></p>
						<p><strong>Primary Function:</strong> Executive coordination, financial accounting, legal clearance, safety guardrails.</p>
						<p><strong>Capital Holding:</strong> Manages cumulative RM200.00 ceiling.</p>
					</div>
					<div className="card">
						<div className="card-header">
							<h3 className="card-title">Mayurix Worlds</h3>
							<span className="badge badge-amber">Business Unit A</span>
						</div>
						<p><strong>Legal Status:</strong> <code>working_unverified</code></p>
						<p><strong>Domain:</strong> AI Drama, Lore-Rich Web Shorts, Digital Cinema.</p>
						<p><strong>Operational Rule:</strong> Paid API ops and public publishing strictly paused until G4.</p>
					</div>
					<div className="card">
						<div className="card-header">
							<h3 className="card-title">Skandora Picks</h3>
							<span className="badge badge-green">Business Unit B</span>
						</div>
						<p><strong>Legal Status:</strong> <code>working_unverified</code></p>
						<p><strong>Domain:</strong> Automated High-Value Product & Deal Curation.</p>
						<p><strong>Operational Rule:</strong> Zero sponsored ad spend; strictly organic syndication.</p>
					</div>
				</div>
			)}

			{/* Tab 4: Tasks Pipeline */}
			{activeTab === "tasks" && (() => {
				const founderTasksCount = tasks.filter((t) => !isMeetingFollowUpTask(t)).length;
				const followUpTasksCount = tasks.filter((t) => isMeetingFollowUpTask(t)).length;
				const visibleTasks = tasks.filter((t) => {
					if (taskFilter === "founder") return !isMeetingFollowUpTask(t);
					if (taskFilter === "followups") return isMeetingFollowUpTask(t);
					return true;
				});

				return (
					<div className="grid-2">
						<div className="card">
							<div className="card-header">
								<div>
									<h3 className="card-title">Operational Task Board</h3>
									<div className="notice">
										D1 task queue sorted newest-first with genuine AI execution & cryptographic
										deliverables.
									</div>
								</div>
								<span className="badge badge-cyan">D1 Synced</span>
							</div>
							<div
								style={{
									display: "flex",
									gap: 8,
									marginBottom: 14,
									flexWrap: "wrap",
								}}
							>
								<button
									type="button"
									className={`btn btn-sm ${taskFilter === "founder" ? "btn-primary" : "btn-secondary"}`}
									onClick={() => setTaskFilter("founder")}
								>
									Founder Tasks ({founderTasksCount})
								</button>
								<button
									type="button"
									className={`btn btn-sm ${taskFilter === "followups" ? "btn-primary" : "btn-secondary"}`}
									onClick={() => setTaskFilter("followups")}
								>
									Meeting Follow-ups ({followUpTasksCount})
								</button>
								<button
									type="button"
									className={`btn btn-sm ${taskFilter === "all" ? "btn-primary" : "btn-secondary"}`}
									onClick={() => setTaskFilter("all")}
								>
									All Tasks ({tasks.length})
								</button>
							</div>
							<div className="table-container">
								<table>
									<thead>
										<tr>
											<th>Task ID</th>
											<th>Title &amp; Assigned Agent</th>
											<th>Created</th>
											<th>Unit</th>
											<th>Status</th>
											<th>Actions</th>
										</tr>
									</thead>
									<tbody>
										{visibleTasks.length === 0 ? (
											<tr>
												<td
													colSpan={6}
													style={{
														textAlign: "center",
														color: "var(--text-muted)",
													}}
												>
													{taskFilter === "founder"
														? "No Founder-dispatched tasks yet. Use the form on the right to dispatch one."
														: taskFilter === "followups"
															? "No meeting or delegated follow-up tasks in pipeline."
															: "No tasks in pipeline."}
												</td>
											</tr>
										) : (
											visibleTasks.map((t) => {
												const dlv = deliverables.find((d) => d.taskId === t.id);
												const isFollowUp = isMeetingFollowUpTask(t);
												const isHighlighted = highlightedTaskId === t.id;
												return (
													<tr
														key={t.id}
														id={`task-row-${t.id}`}
														style={
															isHighlighted
																? {
																	background: "rgba(56, 189, 248, 0.14)",
																	outline: "1px solid rgba(56, 189, 248, 0.55)",
																}
																: undefined
														}
													>
														<td>
															<div>
																<code>{t.id}</code>
															</div>
															<span
																className={`badge ${isFollowUp ? "badge-purple" : "badge-cyan"}`}
																style={{ marginTop: 4, fontSize: 10 }}
															>
																{isFollowUp ? "MEETING FOLLOW-UP" : "FOUNDER DISPATCHED"}
															</span>
														</td>
														<td>
															<strong>{t.title}</strong>
															<div
																style={{
																	fontSize: 11,
																	color: "var(--text-muted)",
																	marginTop: 2,
																}}
															>
																Assigned Agent: <strong>{t.ownerAgentId || "Unassigned"}</strong>
															</div>
														</td>
														<td style={{ fontSize: 11, color: "var(--text-muted)", whiteSpace: "nowrap" }}>
															{formatTaskTimestamp(t.createdAtUtc)}
														</td>
														<td>
															<span className="badge badge-cyan">
																{t.businessUnitId}
															</span>
														</td>
														<td>
															<span
																className={`badge ${t.status === "done" ? "badge-green" : t.status === "failed" ? "badge-red" : t.status === "blocked" ? "badge-red" : "badge-amber"}`}
															>
																{t.status}
															</span>
														</td>
														<td>
															<div
																style={{
																	display: "flex",
																	gap: 4,
																	flexWrap: "wrap",
																}}
															>
																{(t.status === "draft" ||
																	t.status === "queued") && (
																		<button
																			type="button"
																			className="btn btn-primary btn-sm"
																			disabled={executingTaskId === t.id}
																			onClick={() => handleExecuteTask(t.id)}
																		>
																			{executingTaskId === t.id
																				? "Executing..."
																				: "Execute with AI"}
																		</button>
																	)}
																{dlv && (
																	<button
																		type="button"
																		className="btn btn-secondary btn-sm"
																		onClick={() => setSelectedDeliverable(dlv)}
																	>
																		Deliverable
																	</button>
																)}
																{t.status === "draft" && (
																	<button
																		type="button"
																		className="btn btn-secondary btn-sm"
																		onClick={() =>
																			handleUpdateTaskStatus(t.id, "queued")
																		}
																	>
																		Queue
																	</button>
																)}
															</div>
														</td>
													</tr>
												);
											})
										)}
									</tbody>
								</table>
							</div>
						</div>

						<div className="card">
							<div className="card-header">
								<div>
									<h3 className="card-title">G5.5 Analytics &amp; Revenue Foundation + G5.3 Closure Checkpoints</h3>
									<div className="notice">
										Normalized MAYURIX channel telemetry &amp; SKANDORA affiliate attribution (official APIs or verified CSV/manual imports only; zero scraping or fabricated metrics).
									</div>
								</div>
								<div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
									<span className="badge badge-cyan">MAYURIX Views: {g5AnalyticsSummary?.mayurix.totalViews ?? 0}</span>
									<span className="badge badge-purple">SKANDORA Clicks: {g5AnalyticsSummary?.skandora.totalClicks ?? 0}</span>
									<span className="badge badge-green">
										Confirmed Comm: RM {(((g5AnalyticsSummary?.skandora.confirmedCommissionMyrSen ?? 0) / 100)).toFixed(2)}
									</span>
									<span className="badge badge-amber">
										Pending Comm: RM {(((g5AnalyticsSummary?.skandora.pendingCommissionMyrSen ?? 0) / 100)).toFixed(2)}
									</span>
								</div>
							</div>
							{g5AnalyticsSummary && g5AnalyticsSummary.integrationCheckpoints.length > 0 && (
								<div className="table-container">
									<table>
										<thead>
											<tr>
												<th>Stage</th>
												<th>Unit</th>
												<th>Integration</th>
												<th>Status</th>
												<th>Governance Notes</th>
											</tr>
										</thead>
										<tbody>
											{g5AnalyticsSummary.integrationCheckpoints.map((chk) => (
												<tr key={chk.id}>
													<td><code>{chk.stage}</code></td>
													<td><span className="badge badge-purple">{chk.business_unit_id}</span></td>
													<td><code>{chk.integration_key}</code></td>
													<td><span className="badge badge-amber">{chk.status}</span></td>
													<td style={{ fontSize: 12, color: "var(--text-muted)" }}>{chk.notes}</td>
												</tr>
											))}
										</tbody>
									</table>
								</div>
							)}
						</div>

						<div className="card">
							<div className="card-header">
								<h3 className="card-title">Dispatch New Task</h3>
								<span className="badge badge-cyan">D1 Record</span>
							</div>
							<form onSubmit={handleCreateTask}>
								<div className="form-group">
									<label className="form-label" htmlFor="task-unit">
										Business Unit
									</label>
									<select
										id="task-unit"
										value={taskUnit}
										onChange={(e) =>
											setTaskUnit(e.target.value as "HQ" | "MAYURIX" | "SKANDORA")
										}
									>
										<option value="HQ">Veloryn Group HQ</option>
										<option value="MAYURIX">Mayurix Worlds</option>
										<option value="SKANDORA">Skandora Picks</option>
									</select>
								</div>
								<div className="form-group">
									<label className="form-label" htmlFor="task-title">
										Task Title
									</label>
									<input
										id="task-title"
										type="text"
										value={taskTitle}
										onChange={(e) => setTaskTitle(e.target.value)}
										required
									/>
								</div>
								<div className="form-group">
									<label className="form-label" htmlFor="task-owner">
										Owner Agent
									</label>
									<select
										id="task-owner"
										value={taskOwner}
										onChange={(e) => setTaskOwner(e.target.value)}
									>
										<option value="">Unassigned</option>
										{agents.map((a) => (
											<option key={a.id} value={a.id}>
												{a.id} - {a.roleName}
											</option>
										))}
									</select>
								</div>
								<div className="form-group">
									<label className="form-label" htmlFor="task-prio">
										Priority (1=High, 5=Low)
									</label>
									<input
										id="task-prio"
										type="number"
										min="1"
										max="5"
										value={taskPriority}
										onChange={(e) =>
											setTaskPriority(parseInt(e.target.value, 10))
										}
									/>
								</div>
								<button
									type="submit"
									className="btn btn-primary"
									style={{ width: "100%" }}
								>
									Dispatch Task to AI Pipeline
								</button>
							</form>
						</div>
					</div>
				);
			})()}

			{/* Tab 5: Meetings & Strategic Board */}
			{activeTab === "meetings" && (
				<div className="grid-2">
					<div className="card">
						<div className="card-header">
							<div>
								<h3 className="card-title">
									Board Meetings & Strategic Transcripts
								</h3>
								<div className="notice">
									Collaborative discussions between COO, Strategy, Creative,
									History, Finance & QA (Max 8 Turns).
								</div>
							</div>
							<span className="badge badge-purple">Multi-Agent</span>
						</div>
						<div className="table-container">
							<table>
								<thead>
									<tr>
										<th>Meeting ID</th>
										<th>Title</th>
										<th>Unit</th>
										<th>Status</th>
										<th>Actions</th>
									</tr>
								</thead>
								<tbody>
									{meetings.length === 0 ? (
										<tr>
											<td
												colSpan={5}
												style={{
													textAlign: "center",
													color: "var(--text-muted)",
												}}
											>
												No meetings recorded yet. Convene a strategic meeting
												below.
											</td>
										</tr>
									) : (
										meetings.map((m) => (
											<tr key={m.id}>
												<td>
													<code>{m.id}</code>
												</td>
												<td>
													<strong>{m.title}</strong>
												</td>
												<td>
													<span className="badge badge-cyan">
														{m.businessUnitId}
													</span>
												</td>
												<td>
													<span className="badge badge-green">{m.status}</span>
												</td>
												<td>
													<button
														type="button"
														className="btn btn-secondary btn-sm"
														onClick={() =>
															handleViewMeetingTranscript(m.id, m.title)
														}
													>
														Transcript
													</button>
												</td>
											</tr>
										))
									)}
								</tbody>
							</table>
						</div>
					</div>

					<div className="card">
						<div className="card-header">
							<h3 className="card-title">
								Convene Multi-Agent Strategic Meeting
							</h3>
							<span className="badge badge-green">Bounded Discussion</span>
						</div>
						<form onSubmit={handleRunMeeting}>
							<div className="form-group">
								<label className="form-label" htmlFor="meet-unit">
									Business Unit
								</label>
								<select
									id="meet-unit"
									value={newMeetingUnit}
									onChange={(e) =>
										setNewMeetingUnit(
											e.target.value as "HQ" | "MAYURIX" | "SKANDORA",
										)
									}
								>
									<option value="HQ">Veloryn Group HQ</option>
									<option value="MAYURIX">Mayurix Worlds</option>
									<option value="SKANDORA">Skandora Picks</option>
								</select>
							</div>
							<div className="form-group">
								<label className="form-label" htmlFor="meet-title">
									Meeting Title
								</label>
								<input
									id="meet-title"
									type="text"
									value={newMeetingTitle}
									onChange={(e) => setNewMeetingTitle(e.target.value)}
									required
								/>
							</div>
							<div className="form-group">
								<label className="form-label" htmlFor="meet-agenda">
									Agenda Topics (comma-separated)
								</label>
								<input
									id="meet-agenda"
									type="text"
									value={newMeetingAgenda}
									onChange={(e) => setNewMeetingAgenda(e.target.value)}
									required
								/>
							</div>
							<button
								type="submit"
								className="btn btn-primary"
								disabled={runningMeeting}
								style={{ width: "100%" }}
							>
								{runningMeeting
									? "Executing Multi-Agent Meeting..."
									: "Convene Meeting (7 Collaborative Turns)"}
							</button>
						</form>
					</div>
				</div>
			)}

			{/* Tab 5b: Media Studio (Stage G4.4) */}
			{activeTab === "media" && (() => {
				const filteredItems = g4ContentItems.filter((item) =>
					mediaUnitFilter === "ALL" ? true : item.businessUnitId === mediaUnitFilter
				);
				const activeContent =
					filteredItems.find((c) => c.id === selectedMediaContentId) ||
					filteredItems[0] ||
					null;
				const activeAsset = activeContent
					? g4MediaAssets.find((a) => a.contentId === activeContent.id) || null
					: g4MediaAssets[0] || null;
				const activeRights = activeContent?.rightsManifestRef
					? g4RightsManifests.find((r) => r.id === activeContent.rightsManifestRef) || null
					: null;
				const activeBible = activeContent?.seriesId
					? g4SeriesBibles.find((b) => b.id === activeContent.seriesId) || null
					: g4SeriesBibles[0] || null;
				const activeDossier = activeContent?.claimsManifestRef
					? g4ProductDossiers.find((d) => d.id === activeContent.claimsManifestRef) || null
					: g4ProductDossiers[0] || null;

				const stageSteps = [
					{ key: "script", label: "Script" },
					{ key: "shot_plan", label: "Shot Plan" },
					{ key: "rights_qa", label: "Rights/Claims QA" },
					{ key: "render", label: "Render (1080x1920)" },
					{ key: "approval", label: "Founder Approval" },
					{ key: "ready_to_publish", label: "Ready to Publish" },
				];
				const stageIndex = !activeContent
					? 0
					: activeContent.status === "ready_to_publish"
						? 5
						: activeContent.status === "awaiting_founder_approval"
							? 4
							: activeContent.status === "shot_plan_ready"
								? 2
								: activeContent.status === "in_review"
									? 2
									: 1;

				const handleMediaDecision = async (decision: "approved" | "rejected") => {
					if (!activeContent) return;
					try {
						const res = await authenticatedFetch(
							`/api/v1/g4/content-items/${activeContent.id}/decide`,
							{
								method: "POST",
								body: JSON.stringify({
									decision,
									visualQaConfirmed: visualQaChecked,
								}),
							}
						);
						const data = await res.json();
						if (res.ok && data.success) {
							setVisualQaChecked(false);
							setFeedback({
								message: `Media ${activeContent.id} -> ${data.status} (Approval: ${data.approvalId})`,
								type: "success",
							});
							await loadDashboardData();
						} else {
							setFeedback({
								message: `Approval blocked: ${data.error || "Precondition failed"}`,
								type: "error",
							});
						}
					} catch (err: unknown) {
						setFeedback({
							message: `Decision failed: ${(err as Error).message}`,
							type: "error",
						});
					}
				};

				const handleVerifyIntegrity = async () => {
					if (!activeContent) return;
					const res = await authenticatedFetch(
						`/api/v1/g4/content-items/${activeContent.id}/verify-approval`
					);
					const data = await res.json();
					setFeedback({
						message: data.valid
							? `Hash integrity VERIFIED for ${activeContent.id}`
							: `Integrity check: ${data.reason || data.status}`,
						type: data.valid ? "success" : "error",
					});
					await loadDashboardData();
				};

				const handleEnqueueG4Job = async (jobType: string) => {
					if (!activeContent) return;
					const res = await authenticatedFetch("/api/v1/g4/jobs/enqueue", {
						method: "POST",
						body: JSON.stringify({
							type: jobType,
							contentId: activeContent.id,
							businessUnitId: activeContent.businessUnitId,
						}),
					});
					const data = await res.json();
					setFeedback({
						message: res.ok
							? `Queued ${jobType} (${data.jobId})`
							: `Queue rejected: ${data.error}`,
						type: res.ok ? "success" : "error",
					});
				};

				return (
					<div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
						{/* Media Studio Header Banner */}
						<div className="card" style={{ background: "linear-gradient(135deg, #0F172A 0%, #111C35 100%)", borderColor: "rgba(56, 189, 248, 0.3)" }}>
							<div className="card-header" style={{ marginBottom: 8 }}>
								<div>
									<h3 className="card-title">Veloryn Media Studio — G4 Production Workspace</h3>
									<div className="notice">
										Asset-bound production DAG, series continuity, product claim verification, technical QA, and hash-bound Founder release gate.
									</div>
								</div>
								<div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
									<span className="badge badge-green">RM0.00 Zero-Cost Tier-1</span>
									<span className="badge badge-red">PUBLIC PUBLISHING DISABLED</span>
								</div>
							</div>
							<div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center", justifyContent: "space-between" }}>
								<div style={{ display: "flex", gap: 8 }}>
									{(["ALL", "MAYURIX", "SKANDORA"] as const).map((unit) => (
										<button
											key={unit}
											type="button"
											className={`btn btn-sm ${mediaUnitFilter === unit ? "btn-primary" : "btn-secondary"}`}
											onClick={() => setMediaUnitFilter(unit)}
										>
											{unit === "ALL" ? `All Units (${g4ContentItems.length})` : unit === "MAYURIX" ? "Mayurix Worlds" : "Skandora Picks"}
										</button>
									))}
								</div>
								<div style={{ fontSize: 12, color: "var(--text-muted)" }}>
									Series Bibles: <strong>{g4SeriesBibles.length}</strong> | Product Dossiers: <strong>{g4ProductDossiers.length}</strong> | Master Assets: <strong>{g4MediaAssets.length}</strong>
								</div>
							</div>
						</div>

						{/* Production Pipeline Board */}
						<div className="card">
							<div className="card-header">
								<h3 className="card-title">Production Pipeline Board</h3>
								<span className="badge badge-cyan">{filteredItems.length} Content Items</span>
							</div>
							<div className="table-container">
								<table>
									<thead>
										<tr>
											<th>Content ID</th>
											<th>Title &amp; Format</th>
											<th>Unit</th>
											<th>QA State</th>
											<th>Stage</th>
											<th>Action</th>
										</tr>
									</thead>
									<tbody>
										{filteredItems.length === 0 ? (
											<tr>
												<td colSpan={6} style={{ textAlign: "center", color: "var(--text-muted)" }}>
													No G4 content items staged yet. Use Mayurix/Skandora pipelines or inspect the staged 1080x1920 sample preview below.
												</td>
											</tr>
										) : (
											filteredItems.map((item) => (
												<tr
													key={item.id}
													style={
														activeContent?.id === item.id
															? { background: "rgba(56, 189, 248, 0.1)" }
															: undefined
													}
												>
													<td><code>{item.id}</code></td>
													<td>
														<strong>{item.title}</strong>
														<div style={{ fontSize: 11, color: "var(--text-muted)" }}>{item.format}</div>
													</td>
													<td>
														<span className={`badge ${item.businessUnitId === "MAYURIX" ? "badge-purple" : "badge-cyan"}`}>
															{item.businessUnitId}
														</span>
													</td>
													<td>
														<span className={`badge ${item.qaState === "passed" ? "badge-green" : item.qaState === "failed" ? "badge-red" : "badge-amber"}`}>
															{item.qaState}
														</span>
													</td>
													<td>
														<span className={`badge ${item.status === "ready_to_publish" ? "badge-green" : item.status === "in_review" ? "badge-red" : "badge-amber"}`}>
															{item.status}
														</span>
													</td>
													<td>
														<button
															type="button"
															className="btn btn-secondary btn-sm"
															onClick={() => setSelectedMediaContentId(item.id)}
														>
															Inspect
														</button>
													</td>
												</tr>
											))
										)}
									</tbody>
								</table>
							</div>
						</div>

						<div className="card">
							<div className="card-header">
								<div>
									<h3 className="card-title">G5.5 Analytics &amp; Revenue Foundation + G5.3 Closure Checkpoints</h3>
									<div className="notice">
										Normalized MAYURIX channel telemetry &amp; SKANDORA affiliate attribution (official APIs or verified CSV/manual imports only; zero scraping or fabricated metrics).
									</div>
								</div>
								<div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
									<span className="badge badge-cyan">MAYURIX Views: {g5AnalyticsSummary?.mayurix.totalViews ?? 0}</span>
									<span className="badge badge-purple">SKANDORA Clicks: {g5AnalyticsSummary?.skandora.totalClicks ?? 0}</span>
									<span className="badge badge-green">
										Confirmed Comm: RM {(((g5AnalyticsSummary?.skandora.confirmedCommissionMyrSen ?? 0) / 100)).toFixed(2)}
									</span>
									<span className="badge badge-amber">
										Pending Comm: RM {(((g5AnalyticsSummary?.skandora.pendingCommissionMyrSen ?? 0) / 100)).toFixed(2)}
									</span>
								</div>
							</div>
							{g5AnalyticsSummary && g5AnalyticsSummary.integrationCheckpoints.length > 0 && (
								<div className="table-container">
									<table>
										<thead>
											<tr>
												<th>Stage</th>
												<th>Unit</th>
												<th>Integration</th>
												<th>Status</th>
												<th>Governance Notes</th>
											</tr>
										</thead>
										<tbody>
											{g5AnalyticsSummary.integrationCheckpoints.map((chk) => (
												<tr key={chk.id}>
													<td><code>{chk.stage}</code></td>
													<td><span className="badge badge-purple">{chk.business_unit_id}</span></td>
													<td><code>{chk.integration_key}</code></td>
													<td><span className="badge badge-amber">{chk.status}</span></td>
													<td style={{ fontSize: 12, color: "var(--text-muted)" }}>{chk.notes}</td>
												</tr>
											))}
										</tbody>
									</table>
								</div>
							)}
						</div>

						{/* Split Creative Workspace: Left Inspector + Right 9:16 Video Preview */}
						<div className="grid-2">
							<div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
								{/* Stage Progression Rail */}
								<div className="card">
									<div className="card-header">
										<h3 className="card-title">Stage Progression</h3>
										<span className="badge badge-cyan">{activeContent ? activeContent.status : "sample_preview"}</span>
									</div>
									<div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
										{stageSteps.map((s, idx) => (
											<span
												key={s.key}
												className={`badge ${activeContent?.status === "in_review" && idx === stageIndex
														? "badge-red"
														: idx <= stageIndex
															? "badge-green"
															: "badge-gray"
													}`}
											>
												{idx + 1}. {s.label}
											</span>
										))}
									</div>
								</div>

								{/* Mayurix Studio / Skandora Studio Context */}
								{(!activeContent || activeContent.businessUnitId === "MAYURIX") && (
									<div className="card">
										<div className="card-header">
											<h3 className="card-title">Mayurix Studio — Series Continuity &amp; Cultural QA</h3>
											<span className="badge badge-purple">MAYURIX</span>
										</div>
										{activeBible ? (
											<div style={{ fontSize: 12, display: "flex", flexDirection: "column", gap: 8 }}>
												<div><strong>Series:</strong> {activeBible.title} ({activeBible.category})</div>
												<div style={{ color: "var(--text-muted)" }}>{activeBible.logline}</div>
												<div>
													<strong>Character Bible:</strong>
													<ul style={{ paddingLeft: 18, marginTop: 4 }}>
														{activeBible.characterBible.map((ch) => (
															<li key={ch.name}><strong>{ch.name}</strong> ({ch.role}) — {ch.visualTraits}</li>
														))}
													</ul>
												</div>
												<div>
													<span className="badge badge-cyan">Creative Fiction vs. Factual Check Active</span>
												</div>
											</div>
										) : (
											<div style={{ fontSize: 12, color: "var(--text-muted)" }}>
												No series bible selected. Mayurix pipelines enforce series bible character/world continuity and cultural source grounding.
											</div>
										)}
									</div>
								)}

								{(!activeContent || activeContent.businessUnitId === "SKANDORA") && (
									<div className="card">
										<div className="card-header">
											<h3 className="card-title">Skandora Studio — Product Dossier &amp; Claims Gate</h3>
											<span className="badge badge-cyan">SKANDORA</span>
										</div>
										{activeDossier ? (
											<div style={{ fontSize: 12, display: "flex", flexDirection: "column", gap: 8 }}>
												<div><strong>Product:</strong> {activeDossier.productName} (SKU: <code>{activeDossier.listingId}</code>)</div>
												<div><strong>Seller:</strong> {activeDossier.sellerRef} | <strong>Price:</strong> {formatMyrFromSen(activeDossier.priceSnapshotMyrSen)}</div>
												<div>
													<strong>Traceable Claims Table:</strong>
													<ul style={{ paddingLeft: 18, marginTop: 4 }}>
														{activeDossier.claimsManifest.map((cl) => (
															<li key={cl.claimText}>{cl.claimText} — <code>{cl.evidenceRef}</code></li>
														))}
													</ul>
												</div>
												<div>
													<span className={`badge ${activeDossier.rightsStatus === "verified" ? "badge-green" : "badge-amber"}`}>
														Rights: {activeDossier.rightsStatus} | Affiliate Disclosure Required
													</span>
												</div>
											</div>
										) : (
											<div style={{ fontSize: 12, color: "var(--text-muted)" }}>
												No product dossier selected. Skandora pipelines block fabricated demos and require traceable listing evidence + affiliate disclosure.
											</div>
										)}
									</div>
								)}

								{/* Founder Hash-Bound Approval & Queue Actions */}
								<div className="card">
									<div className="card-header">
										<h3 className="card-title">Founder Hash-Bound Release Gate</h3>
										<span className="badge badge-amber">Immutable Digest Lock</span>
									</div>
									<div style={{ fontSize: 12, color: "var(--text-muted)", marginBottom: 10 }}>
										<div><strong>Master SHA-256:</strong> <code>{activeContent?.masterSha256 || activeAsset?.sha256Digest || "Pending Render"}</code></div>
										<div><strong>Caption SHA-256:</strong> <code>{activeContent?.captionSha256 || "Pending"}</code></div>
										<div><strong>Rights Ref:</strong> <code>{activeContent?.rightsManifestRef || activeAsset?.rightsManifestId || "None"}</code></div>
									</div>
									<label style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 12, marginBottom: 12, cursor: "pointer" }}>
										<input
											type="checkbox"
											checked={visualQaChecked}
											onChange={(e) => setVisualQaChecked(e.target.checked)}
										/>
										Confirm human visual &amp; caption safe-area inspection passed
									</label>
									<div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
										<button
											type="button"
											className="btn btn-success btn-sm"
											disabled={!activeContent || !visualQaChecked}
											title={!visualQaChecked ? "Confirm human visual & caption safe-area inspection passed to enable approval" : undefined}
											onClick={() => handleMediaDecision("approved")}
										>
											Approve &rarr; ready_to_publish
										</button>
										<button
											type="button"
											className="btn btn-danger btn-sm"
											disabled={!activeContent}
											onClick={() => handleMediaDecision("rejected")}
										>
											Reject &rarr; in_review
										</button>
										<button
											type="button"
											className="btn btn-secondary btn-sm"
											disabled={!activeContent}
											onClick={handleVerifyIntegrity}
										>
											Verify Hash Integrity
										</button>
										<button
											type="button"
											className="btn btn-secondary btn-sm"
											disabled={!activeContent}
											onClick={() => handleEnqueueG4Job("G4_APPROVAL_INTEGRITY_CHECK")}
										>
											Enqueue QA Job
										</button>
									</div>
								</div>
							</div>

							{/* Right Column: 9:16 Vertical Video Preview + Honest Technical QA */}
							<div className="card">
								<div className="card-header">
									<h3 className="card-title">Media Preview &amp; Technical QA</h3>
									<span className="badge badge-purple">1080&times;1920 Vertical</span>
								</div>
								<div style={{ display: "flex", justifyContent: "center", background: "#060A14", borderRadius: 10, padding: 12, marginBottom: 14 }}>
									<video
										controls
										playsInline
										style={{ width: "100%", maxWidth: 270, aspectRatio: "9 / 16", borderRadius: 8, border: "1px solid rgba(56, 189, 248, 0.35)" }}
										src="/samples/mayurix_sample_1080x1920.mp4"
									>
										<track kind="captions" label="English Captions" />
									</video>
								</div>
								<div style={{ fontSize: 12, display: "flex", flexDirection: "column", gap: 6 }}>
									<div>
										<strong>Resolution &amp; Codecs:</strong>{" "}
										{activeAsset?.widthPx || 1080}&times;{activeAsset?.heightPx || 1920} |{" "}
										{activeAsset?.technicalMetadata?.codecVideo || "h264"} / {activeAsset?.technicalMetadata?.codecAudio || "aac"} |{" "}
										{activeAsset?.technicalMetadata?.fps || 24} FPS
									</div>
									<div>
										<strong>Duration &amp; Size:</strong>{" "}
										{((activeAsset?.durationMs || 4000) / 1000).toFixed(1)}s |{" "}
										{activeAsset?.byteSize ? `${(activeAsset.byteSize / 1024).toFixed(1)} KB` : "111.8 KB"} |{" "}
										Cost: <strong>{formatMyrFromSen(activeAsset?.costMyrSen ?? 0)}</strong>
									</div>
									<div>
										<strong>Asset SHA-256:</strong>{" "}
										<code style={{ wordBreak: "break-all" }}>
											{activeAsset?.sha256Digest || "46afcd50e05027bf49a3d37c6ef8428a9e676416d37e25a09edd4e65e4269813"}
										</code>
									</div>
									<div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginTop: 6 }}>
										<span className={`badge ${activeAsset?.technicalMetadata?.structuralValidationPassed !== false ? "badge-green" : "badge-red"}`}>
											Structural QA (ffprobe): {activeAsset?.technicalMetadata?.structuralValidationPassed !== false ? "Passed" : "Failed"}
										</span>
										<span className="badge badge-cyan">
											Captions: {activeAsset?.technicalMetadata?.captionPlacementMode || "renderer_safe_area_generated"}
										</span>
										<span className={`badge ${activeAsset?.technicalMetadata?.visualQaStatus === "visually_verified" ? "badge-green" : "badge-amber"}`}>
											Visual QA: {activeAsset?.technicalMetadata?.visualQaStatus || "pending_human_visual_review"}
										</span>
										<span className={`badge ${activeRights?.verificationStatus === "verified" ? "badge-green" : "badge-amber"}`}>
											Rights: {activeRights ? `${activeRights.verificationStatus} (${activeRights.licenseType})` : "Pending Selection"}
										</span>
									</div>
								</div>
							</div>
						</div>
					</div>
				);
			})()}

			{/* Tab 5c: Distribution Queue & Internal Backbone (Stage G5.1) */}
			{activeTab === "distribution" && (() => {
				const readyContent = g4ContentItems.filter((c) => c.status === "ready_to_publish");
				const handlePrepareDistribution = async (item: G4ContentItem) => {
					const res = await authenticatedFetch("/api/v1/g5/distribution/prepare", {
						method: "POST",
						body: JSON.stringify({
							contentId: item.id,
							businessUnitId: item.businessUnitId,
							targetChannelType: "platform_agnostic_draft",
						}),
					});
					const data = await res.json();
					if (res.ok && data.success) {
						setFeedback({
							message: `Distribution package ${data.distributionPackage.id} prepared by AG-DIST-001 (${data.idempotentReplay ? "idempotent replay" : "new"})`,
							type: "success",
						});
						await loadDashboardData();
					} else {
						setFeedback({
							message: `Distribution prep blocked: ${data.error || "Precondition failed"}`,
							type: "error",
						});
					}
				};

				const handlePausePublishing = async () => {
					const res = await authenticatedFetch("/api/v1/system/pause-publishing", { method: "POST" });
					if (res.ok) {
						setFeedback({ message: "Publishing Kill Switch ENGAGED (pause_publishing_active = 1)", type: "info" });
						await loadDashboardData();
					}
				};

				const handleConnectPlatform = async (businessUnitId: "MAYURIX" | "SKANDORA", platform: "youtube" | "tiktok") => {
					setYoutubeInlineMsg(null);
					const key = `${businessUnitId}:${platform}`;
					setConnectingKey(key);
					const isTikTok = platform === "tiktok";
					const unitLabel = businessUnitId === "SKANDORA" ? "Skandora" : "Mayurix";
					const defaultHandle =
						businessUnitId === "SKANDORA"
							? "@skandorapicks"
							: isTikTok
							? "@mayurixworlds"
							: "@MayurixWorlds";
					try {
						let targetAcc = g5SocialAccounts.find(
							(a) => a.businessUnitId === businessUnitId && a.platform === platform && a.status !== "revoked"
						);
						if (!targetAcc) {
							const accRes = await authenticatedFetch("/api/v1/g5/social-accounts", {
								method: "POST",
								body: JSON.stringify({
									businessUnitId,
									platform,
									opaqueAccountRef: defaultHandle,
									permissions: isTikTok
										? ["user.info.basic", "video.upload"]
										: ["youtube.upload", "youtube.readonly", "yt-analytics.readonly"],
								}),
							});
							const accData = await accRes.json().catch(() => ({}));
							if (!accRes.ok || !accData.account) {
								const msg = `Failed to register ${unitLabel} ${isTikTok ? "TikTok" : "YouTube"} account (${accRes.status}): ${accData.error || "Unknown error"}`;
								setYoutubeInlineMsg(msg);
								setFeedback({ message: msg, type: "error" });
								return;
							}
							targetAcc = accData.account;
						}
						const redirectUri = `${window.location.origin}/oauth/callback`;
						const startRes = await authenticatedFetch("/api/v1/g5/oauth/pkce/start", {
							method: "POST",
							body: JSON.stringify({
								businessUnitId,
								platform,
								accountId: targetAcc?.id,
								redirectUri,
							}),
						});
						const startData = await startRes.json().catch(() => ({}));
						if (!startRes.ok || !startData.authorizeUrl) {
							const msg = `${unitLabel} ${isTikTok ? "TikTok" : "YouTube"} OAuth start failed (${startRes.status}): ${startData.error || `Missing authorizeUrl (check ${isTikTok ? "TIKTOK_CLIENT_KEY" : "YOUTUBE_CLIENT_ID"} / TOKEN_ENCRYPTION_KEY on veloryn-api)`}`;
							setYoutubeInlineMsg(msg);
							setFeedback({ message: msg, type: "error" });
							return;
						}
						sessionStorage.setItem(
							"veloryn_g5_oauth_pending",
							JSON.stringify({
								state: startData.state,
								nonce: startData.nonce,
								socialAccountId: targetAcc?.id,
								businessUnitId,
								platform,
								redirectUri,
							})
						);
						window.location.href = startData.authorizeUrl;
					} catch (err: unknown) {
						const msg = `OAuth start error: ${(err as Error).message}`;
						setYoutubeInlineMsg(msg);
						setFeedback({ message: msg, type: "error" });
					} finally {
						setConnectingKey(null);
					}
				};

				const handleRegisterManualAffiliate = async (network: "shopee_my" | "lazada_my") => {
					setYoutubeInlineMsg(null);
					const isLazada = network === "lazada_my";
					const label = isLazada ? "Lazada Affiliate MY" : "Shopee Affiliate MY";
					const prefix = isLazada ? "Lazada Affiliate MY" : "Shopee Affiliate MY";
					setConnectingKey(`SKANDORA:${network}`);
					try {
						const existing = g5SocialAccounts.find(
							(a) =>
								a.businessUnitId === "SKANDORA" &&
								a.platform === "affiliate" &&
								a.status !== "revoked" &&
								(a.opaqueAccountRef || "").includes(prefix)
						);
						if (existing) {
							setFeedback({
								message: `${label} already registered under SKANDORA (${existing.id}) in ManualHandoffAdapter mode`,
								type: "info",
							});
							return;
						}
						const accRes = await authenticatedFetch("/api/v1/g5/social-accounts", {
							method: "POST",
							body: JSON.stringify({
								businessUnitId: "SKANDORA",
								platform: "affiliate",
								opaqueAccountRef: isLazada
									? "Lazada Affiliate MY (Member 237620573) [ManualHandoffAdapter]"
									: "Shopee Affiliate MY (skandorapicks@gmail.com) [ManualHandoffAdapter]",
								permissions: isLazada
									? ["lazada.my.link_convertor", "lazada.my.postback_deferred", "ag-aff-001"]
									: ["shopee.my.custom_link", "shopee.my.product_feed", "ag-aff-001"],
							}),
						});
						const accData = await accRes.json().catch(() => ({}));
						if (!accRes.ok || !accData.account) {
							const msg = `Failed to register ${label} (${accRes.status}): ${accData.error || "Unknown error"}`;
							setYoutubeInlineMsg(msg);
							setFeedback({ message: msg, type: "error" });
							return;
						}
						setFeedback({
							message: `Registered ${label} (${accData.account.id}) under SKANDORA in ManualHandoffAdapter / disabled mode`,
							type: "success",
						});
						await loadDashboardData();
					} catch (err: unknown) {
						const msg = `${label} registration error: ${(err as Error).message}`;
						setYoutubeInlineMsg(msg);
						setFeedback({ message: msg, type: "error" });
					} finally {
						setConnectingKey(null);
					}
				};

				const handleRevokeSocialAccount = async (acc: G5SocialAccount) => {
					setYoutubeInlineMsg(null);
					setRevokingAccountId(acc.id);
					try {
						const res = await authenticatedFetch(`/api/v1/g5/social-accounts/${acc.id}/revoke`, {
							method: "POST",
							body: JSON.stringify({ businessUnitId: acc.businessUnitId, reason: "Founder revoked in Portal" }),
						});
						const data = await res.json().catch(() => ({}));
						if (res.ok && data.success) {
							setFeedback({ message: `Revoked & disconnected ${acc.id} (publishing_mode = disabled)`, type: "info" });
							await loadDashboardData();
						} else {
							const msg = `Revoke failed (${res.status}): ${data.error || "Unknown error"}`;
							setYoutubeInlineMsg(msg);
							setFeedback({ message: msg, type: "error" });
						}
					} catch (err: unknown) {
						const msg = `Revoke error: ${(err as Error).message}`;
						setYoutubeInlineMsg(msg);
						setFeedback({ message: msg, type: "error" });
					} finally {
						setRevokingAccountId(null);
					}
				};

				return (
					<div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
						<div className="card" style={{ background: "linear-gradient(135deg, #0F172A 0%, #111C35 100%)", borderColor: "rgba(56, 189, 248, 0.3)" }}>
							<div className="card-header" style={{ marginBottom: 8 }}>
								<div>
									<h3 className="card-title">Veloryn Distribution Queue — G5.1 Internal Backbone</h3>
									<div className="notice">
										Platform-agnostic internal distribution prep (AG-DIST-001), affiliate link prep (AG-AFF-001), deduplicated notifications, and hash-verified gating.
									</div>
								</div>
								<div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
									<span className="badge badge-cyan">INTERNAL ONLY (NO EXTERNAL ACCOUNTS)</span>
									<span className="badge badge-red">PUBLIC PUBLISHING DISABLED</span>
									<span className={`badge ${emergency.pausePublishingActive || emergency.killSwitchActive ? "badge-red" : "badge-green"}`}>
										Kill Switch: {emergency.pausePublishingActive || emergency.killSwitchActive ? "HALTED" : "PERMITS PREP"}
									</span>
									<button type="button" className="btn btn-danger btn-sm" onClick={handlePausePublishing}>
										Halt Publishing Prep
									</button>
								</div>
							</div>
						</div>

						<div className="card">
							<div className="card-header">
								<div>
									<h3 className="card-title">Connected Platform Accounts (G5.3A–G5.3D-2)</h3>
									<div className="notice">
										OAuth 2.0 PKCE + AES-256-GCM encrypted vault &amp; ManualHandoffAdapter records. All newly connected accounts default to <code>publishing_mode = disabled</code>.
									</div>
								</div>
								<div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
									<span className={`badge ${g5YoutubeStatus?.configured ? "badge-green" : "badge-amber"}`}>
										YouTube Secrets: {g5YoutubeStatus?.configured ? "Configured" : `Pending (ID:${g5YoutubeStatus?.hasClientId ? "Y" : "N"} SEC:${g5YoutubeStatus?.hasClientSecret ? "Y" : "N"} KEY:${g5YoutubeStatus?.hasEncryptionKey ? "Y" : "N"})`}
									</span>
									<span className={`badge ${g5TiktokStatus?.configured ? "badge-green" : "badge-amber"}`}>
										TikTok Secrets: {g5TiktokStatus?.configured ? "Configured (Inbox/Draft)" : `Pending (KEY:${g5TiktokStatus?.hasClientKey ? "Y" : "N"} SEC:${g5TiktokStatus?.hasClientSecret ? "Y" : "N"} ENC:${g5TiktokStatus?.hasEncryptionKey ? "Y" : "N"})`}
									</span>
									<button
										type="button"
										className="btn btn-primary btn-sm"
										disabled={connectingKey !== null}
										onClick={() => handleConnectPlatform("MAYURIX", "youtube")}
									>
										{connectingKey === "MAYURIX:youtube" ? "Connecting to Google..." : "Connect Mayurix YouTube (@MayurixWorlds)"}
									</button>
									<button
										type="button"
										className="btn btn-primary btn-sm"
										disabled={connectingKey !== null}
										onClick={() => handleConnectPlatform("MAYURIX", "tiktok")}
									>
										{connectingKey === "MAYURIX:tiktok" ? "Connecting to TikTok..." : "Connect Mayurix TikTok (@mayurixworlds)"}
									</button>
									<button
										type="button"
										className="btn btn-primary btn-sm"
										disabled={connectingKey !== null}
										onClick={() => handleConnectPlatform("SKANDORA", "tiktok")}
									>
										{connectingKey === "SKANDORA:tiktok" ? "Connecting to TikTok..." : "Connect Skandora TikTok (@skandorapicks)"}
									</button>
									<button
										type="button"
										className="btn btn-primary btn-sm"
										disabled={connectingKey !== null}
										onClick={() => handleRegisterManualAffiliate("shopee_my")}
									>
										{connectingKey === "SKANDORA:shopee_my" ? "Registering Shopee MY..." : "Register Shopee Affiliate MY (Manual Handoff)"}
									</button>
									<button
										type="button"
										className="btn btn-primary btn-sm"
										disabled={connectingKey !== null}
										onClick={() => handleRegisterManualAffiliate("lazada_my")}
									>
										{connectingKey === "SKANDORA:lazada_my" ? "Registering Lazada MY..." : "Register Lazada Affiliate MY (Manual Handoff)"}
									</button>
								</div>
							</div>
							{youtubeInlineMsg && (
								<div style={{ padding: "8px 12px", marginBottom: 10, borderRadius: 6, background: "rgba(239, 68, 68, 0.14)", border: "1px solid rgba(239, 68, 68, 0.4)", color: "#FCA5A5", fontSize: 12 }}>
									{youtubeInlineMsg}
								</div>
							)}
							<div className="table-container">
								<table>
									<thead>
										<tr>
											<th>Account ID</th>
											<th>Unit</th>
											<th>Platform</th>
											<th>Channel Ref</th>
											<th>Token Vault</th>
											<th>Mode</th>
											<th>Status</th>
											<th>Action</th>
										</tr>
									</thead>
									<tbody>
										{g5SocialAccounts.length === 0 ? (
											<tr>
												<td colSpan={8} style={{ textAlign: "center", color: "var(--text-muted)" }}>
													No external accounts connected yet. Click &ldquo;Connect Mayurix YouTube (@MayurixWorlds)&rdquo; to run OAuth PKCE.
												</td>
											</tr>
										) : (
											g5SocialAccounts.map((acc) => (
												<tr key={acc.id}>
													<td><code>{acc.id}</code></td>
													<td><span className="badge badge-purple">{acc.businessUnitId}</span></td>
													<td><code>{acc.platform}</code></td>
													<td>{acc.opaqueAccountRef || "Pending OAuth"}</td>
													<td><span className={`badge ${acc.hasEncryptedToken ? "badge-green" : "badge-amber"}`}>{acc.hasEncryptedToken ? "AES-GCM Encrypted" : "No Token"}</span></td>
													<td><span className="badge badge-red">{acc.publishingMode}</span></td>
													<td><span className={`badge ${acc.status === "active" ? "badge-green" : "badge-red"}`}>{acc.status}</span></td>
													<td>
														{acc.status !== "revoked" && (
															<button
																type="button"
																className="btn btn-danger btn-sm"
																disabled={revokingAccountId === acc.id}
																onClick={() => handleRevokeSocialAccount(acc)}
															>
																{revokingAccountId === acc.id ? "Revoking..." : "Revoke"}
															</button>
														)}
													</td>
												</tr>
											))
										)}
									</tbody>
								</table>
							</div>
						</div>

						<div className="card">
							<div className="card-header">
								<div>
									<h3 className="card-title">G5.5 Analytics &amp; Revenue Foundation + G5.3 Closure Checkpoints</h3>
									<div className="notice">
										Normalized MAYURIX channel telemetry &amp; SKANDORA affiliate attribution (official APIs or verified CSV/manual imports only; zero scraping or fabricated metrics).
									</div>
								</div>
								<div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
									<span className="badge badge-cyan">MAYURIX Views: {g5AnalyticsSummary?.mayurix.totalViews ?? 0}</span>
									<span className="badge badge-purple">SKANDORA Clicks: {g5AnalyticsSummary?.skandora.totalClicks ?? 0}</span>
									<span className="badge badge-green">
										Confirmed Comm: RM {(((g5AnalyticsSummary?.skandora.confirmedCommissionMyrSen ?? 0) / 100)).toFixed(2)}
									</span>
									<span className="badge badge-amber">
										Pending Comm: RM {(((g5AnalyticsSummary?.skandora.pendingCommissionMyrSen ?? 0) / 100)).toFixed(2)}
									</span>
								</div>
							</div>
							{g5AnalyticsSummary && g5AnalyticsSummary.integrationCheckpoints.length > 0 && (
								<div className="table-container">
									<table>
										<thead>
											<tr>
												<th>Stage</th>
												<th>Unit</th>
												<th>Integration</th>
												<th>Status</th>
												<th>Governance Notes</th>
											</tr>
										</thead>
										<tbody>
											{g5AnalyticsSummary.integrationCheckpoints.map((chk) => (
												<tr key={chk.id}>
													<td><code>{chk.stage}</code></td>
													<td><span className="badge badge-purple">{chk.business_unit_id}</span></td>
													<td><code>{chk.integration_key}</code></td>
													<td><span className="badge badge-amber">{chk.status}</span></td>
													<td style={{ fontSize: 12, color: "var(--text-muted)" }}>{chk.notes}</td>
												</tr>
											))}
										</tbody>
									</table>
								</div>
							)}
						</div>

						<div className="card">
							<div className="card-header">
								<h3 className="card-title">Approved Content Eligible for Distribution Prep</h3>
								<span className="badge badge-green">{readyContent.length} Ready</span>
							</div>
							<div className="table-container">
								<table>
									<thead>
										<tr>
											<th>Content ID</th>
											<th>Title</th>
											<th>Unit</th>
											<th>QA &amp; Status</th>
											<th>Action</th>
										</tr>
									</thead>
									<tbody>
										{readyContent.length === 0 ? (
											<tr>
												<td colSpan={5} style={{ textAlign: "center", color: "var(--text-muted)" }}>
													No ready_to_publish items available. Approve an item in Media Studio (G4) first.
												</td>
											</tr>
										) : (
											readyContent.map((item) => (
												<tr key={item.id}>
													<td><code>{item.id}</code></td>
													<td><strong>{item.title}</strong></td>
													<td><span className={`badge ${item.businessUnitId === "MAYURIX" ? "badge-purple" : "badge-cyan"}`}>{item.businessUnitId}</span></td>
													<td><span className="badge badge-green">{item.status}</span></td>
													<td>
														<button
															type="button"
															className="btn btn-primary btn-sm"
															disabled={emergency.pausePublishingActive || emergency.killSwitchActive}
															onClick={() => handlePrepareDistribution(item)}
														>
															Prepare Distribution (AG-DIST-001)
														</button>
													</td>
												</tr>
											))
										)}
									</tbody>
								</table>
							</div>
						</div>

						<div className="card">
							<div className="card-header">
								<div>
									<h3 className="card-title">G5.5 Analytics &amp; Revenue Foundation + G5.3 Closure Checkpoints</h3>
									<div className="notice">
										Normalized MAYURIX channel telemetry &amp; SKANDORA affiliate attribution (official APIs or verified CSV/manual imports only; zero scraping or fabricated metrics).
									</div>
								</div>
								<div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
									<span className="badge badge-cyan">MAYURIX Views: {g5AnalyticsSummary?.mayurix.totalViews ?? 0}</span>
									<span className="badge badge-purple">SKANDORA Clicks: {g5AnalyticsSummary?.skandora.totalClicks ?? 0}</span>
									<span className="badge badge-green">
										Confirmed Comm: RM {(((g5AnalyticsSummary?.skandora.confirmedCommissionMyrSen ?? 0) / 100)).toFixed(2)}
									</span>
									<span className="badge badge-amber">
										Pending Comm: RM {(((g5AnalyticsSummary?.skandora.pendingCommissionMyrSen ?? 0) / 100)).toFixed(2)}
									</span>
								</div>
							</div>
							{g5AnalyticsSummary && g5AnalyticsSummary.integrationCheckpoints.length > 0 && (
								<div className="table-container">
									<table>
										<thead>
											<tr>
												<th>Stage</th>
												<th>Unit</th>
												<th>Integration</th>
												<th>Status</th>
												<th>Governance Notes</th>
											</tr>
										</thead>
										<tbody>
											{g5AnalyticsSummary.integrationCheckpoints.map((chk) => (
												<tr key={chk.id}>
													<td><code>{chk.stage}</code></td>
													<td><span className="badge badge-purple">{chk.business_unit_id}</span></td>
													<td><code>{chk.integration_key}</code></td>
													<td><span className="badge badge-amber">{chk.status}</span></td>
													<td style={{ fontSize: 12, color: "var(--text-muted)" }}>{chk.notes}</td>
												</tr>
											))}
										</tbody>
									</table>
								</div>
							)}
						</div>

						<div className="card">
							<div className="card-header">
								<h3 className="card-title">Prepared Distribution Packages Queue</h3>
								<span className="badge badge-cyan">{g5DistributionPackages.length} Packages</span>
							</div>
							<div className="table-container">
								<table>
									<thead>
										<tr>
											<th>Package ID</th>
											<th>Content ID</th>
											<th>Unit</th>
											<th>Channel Type</th>
											<th>Package Digest</th>
											<th>Status</th>
										</tr>
									</thead>
									<tbody>
										{g5DistributionPackages.length === 0 ? (
											<tr>
												<td colSpan={6} style={{ textAlign: "center", color: "var(--text-muted)" }}>
													No distribution packages prepared yet.
												</td>
											</tr>
										) : (
											g5DistributionPackages.map((pkg) => (
												<tr key={pkg.id}>
													<td><code>{pkg.id}</code></td>
													<td><code>{pkg.contentId}</code></td>
													<td><span className="badge badge-purple">{pkg.businessUnitId}</span></td>
													<td><code>{pkg.targetChannelType}</code></td>
													<td><code style={{ fontSize: 11 }}>{pkg.packageDigest.slice(0, 16)}...</code></td>
													<td><span className="badge badge-green">{pkg.status}</span></td>
												</tr>
											))
										)}
									</tbody>
								</table>
							</div>
						</div>

						<div className="card">
							<div className="card-header">
								<div>
									<h3 className="card-title">G5.5 Analytics &amp; Revenue Foundation + G5.3 Closure Checkpoints</h3>
									<div className="notice">
										Normalized MAYURIX channel telemetry &amp; SKANDORA affiliate attribution (official APIs or verified CSV/manual imports only; zero scraping or fabricated metrics).
									</div>
								</div>
								<div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
									<span className="badge badge-cyan">MAYURIX Views: {g5AnalyticsSummary?.mayurix.totalViews ?? 0}</span>
									<span className="badge badge-purple">SKANDORA Clicks: {g5AnalyticsSummary?.skandora.totalClicks ?? 0}</span>
									<span className="badge badge-green">
										Confirmed Comm: RM {(((g5AnalyticsSummary?.skandora.confirmedCommissionMyrSen ?? 0) / 100)).toFixed(2)}
									</span>
									<span className="badge badge-amber">
										Pending Comm: RM {(((g5AnalyticsSummary?.skandora.pendingCommissionMyrSen ?? 0) / 100)).toFixed(2)}
									</span>
								</div>
							</div>
							{g5AnalyticsSummary && g5AnalyticsSummary.integrationCheckpoints.length > 0 && (
								<div className="table-container">
									<table>
										<thead>
											<tr>
												<th>Stage</th>
												<th>Unit</th>
												<th>Integration</th>
												<th>Status</th>
												<th>Governance Notes</th>
											</tr>
										</thead>
										<tbody>
											{g5AnalyticsSummary.integrationCheckpoints.map((chk) => (
												<tr key={chk.id}>
													<td><code>{chk.stage}</code></td>
													<td><span className="badge badge-purple">{chk.business_unit_id}</span></td>
													<td><code>{chk.integration_key}</code></td>
													<td><span className="badge badge-amber">{chk.status}</span></td>
													<td style={{ fontSize: 12, color: "var(--text-muted)" }}>{chk.notes}</td>
												</tr>
											))}
										</tbody>
									</table>
								</div>
							)}
						</div>

						<div className="grid-2">
							<div className="card">
								<div className="card-header">
									<h3 className="card-title">Skandora Affiliate Link Prep (AG-AFF-001)</h3>
									<span className="badge badge-cyan">{g5AffiliateLinks.length} Links</span>
								</div>
								<div className="table-container">
									<table>
										<thead>
											<tr>
												<th>Link ID</th>
												<th>Dossier</th>
												<th>Disclosure</th>
												<th>Status</th>
											</tr>
										</thead>
										<tbody>
											{g5AffiliateLinks.length === 0 ? (
												<tr>
													<td colSpan={4} style={{ textAlign: "center", color: "var(--text-muted)" }}>No affiliate links prepared yet.</td>
												</tr>
											) : (
												g5AffiliateLinks.map((lnk) => (
													<tr key={lnk.id}>
														<td><code>{lnk.id}</code></td>
														<td><code>{lnk.productDossierId}</code></td>
														<td style={{ fontSize: 11 }}>{lnk.disclosureRequired ? "Mandatory" : "Missing"}</td>
														<td><span className="badge badge-green">{lnk.status}</span></td>
													</tr>
												))
											)}
										</tbody>
									</table>
								</div>
							</div>

							<div className="card">
								<div className="card-header">
									<h3 className="card-title">Internal Notifications (Deduplicated)</h3>
									<span className="badge badge-amber">{g5Notifications.length} Queued</span>
								</div>
								<div className="table-container">
									<table>
										<thead>
											<tr>
												<th>Notification ID</th>
												<th>Type</th>
												<th>Recipient</th>
												<th>Status</th>
											</tr>
										</thead>
										<tbody>
											{g5Notifications.length === 0 ? (
												<tr>
													<td colSpan={4} style={{ textAlign: "center", color: "var(--text-muted)" }}>No internal notifications queued yet.</td>
												</tr>
											) : (
												g5Notifications.map((ntf) => (
													<tr key={ntf.id}>
														<td><code>{ntf.id}</code></td>
														<td><code>{ntf.notificationType}</code></td>
														<td>{ntf.recipientRef}</td>
														<td><span className="badge badge-cyan">{ntf.status}</span></td>
													</tr>
												))
											)}
										</tbody>
									</table>
								</div>
							</div>
						</div>
					</div>
				);
			})()}

			{/* Tab 6: Models & Quotas */}
			{activeTab === "models" && (
				<div className="card">
					<div className="card-header">
						<div>
							<h3 className="card-title">Free-Tier AI Models & Cost Guarantees</h3>
							<div className="notice">
								All workforce reasoning is routed exclusively through free-tier
								APIs. RM0.00 external spend strictly enforced.
							</div>
						</div>
						<span className="badge badge-green">RM0 Spend Guard</span>
					</div>
					<div className="grid-3" style={{ marginBottom: 20 }}>
						{models.map((mod) => (
							<div key={mod.id} className="card" style={{ marginBottom: 0 }}>
								<div className="card-header">
									<strong>{mod.name}</strong>
									<span className="badge badge-green">{mod.tier}</span>
								</div>
								<p style={{ fontSize: 12, marginBottom: 4 }}>
									<strong>Provider:</strong> {mod.provider}
								</p>
								<p style={{ fontSize: 12, marginBottom: 4 }}>
									<strong>Context Window:</strong>{" "}
									{mod.contextWindowTokens.toLocaleString()} tokens
								</p>
								<p style={{ fontSize: 12, marginBottom: 6 }}>
									<strong>Cost Snapshot:</strong>{" "}
									<span style={{ color: "#4ADE80", fontWeight: 700 }}>
										RM 0.00 / 1M tokens
									</span>
								</p>
								<p
									style={{
										fontSize: 11,
										color: "var(--text-muted)",
										lineHeight: 1.4,
									}}
								>
									{mod.description}
								</p>
							</div>
						))}
					</div>

					<div className="card" style={{ marginBottom: 0 }}>
						<div className="card-header">
							<h3 className="card-title">Workforce Security & Guardrails</h3>
							<span className="badge badge-cyan">Active Defense</span>
						</div>
						<div className="grid-3">
							<div>
								<strong>Prompt Injection Defense</strong>
								<p
									style={{
										fontSize: 12,
										color: "var(--text-muted)",
										marginTop: 4,
									}}
								>
									Scans task instructions and agent chats for system override,
									DAN jailbreak, secret extraction, and privilege escalation.
								</p>
							</div>
							<div>
								<strong>Zero External Spend Guard</strong>
								<p
									style={{
										fontSize: 12,
										color: "var(--text-muted)",
										marginTop: 4,
									}}
								>
									Paid inference routes fail closed. Hard financial lock rejects
									any cost over RM0.00.
								</p>
							</div>
							<div>
								<strong>Tamper-Evident SHA-256</strong>
								<p
									style={{
										fontSize: 12,
										color: "var(--text-muted)",
										marginTop: 4,
									}}
								>
									Every deliverable and meeting transcript is cryptographically
									hashed and immutably recorded to D1.
								</p>
							</div>
						</div>
					</div>
				</div>
			)}

			{/* Tab 7: Approvals */}
			{activeTab === "approvals" && (
				<div className="card">
					<div className="card-header">
						<h3 className="card-title">
							Pending Governance Approvals (Founder Sign-Off)
						</h3>
						<span className="badge badge-amber">
							1-Click Cryptographic Authorization
						</span>
					</div>
					<div className="table-container">
						<table>
							<thead>
								<tr>
									<th>Approval ID</th>
									<th>Kind</th>
									<th>Unit</th>
									<th>Subject</th>
									<th>Status</th>
									<th>Actions</th>
								</tr>
							</thead>
							<tbody>
								{approvals.length === 0 ? (
									<tr>
										<td
											colSpan={6}
											style={{
												textAlign: "center",
												color: "var(--text-muted)",
											}}
										>
											No pending approvals awaiting sign-off.
										</td>
									</tr>
								) : (
									approvals.map((app) => (
										<tr key={app.id}>
											<td>
												<code>{app.id}</code>
											</td>
											<td>
												<span className="badge badge-amber">{app.kind}</span>
											</td>
											<td>{app.businessUnitId || "HQ"}</td>
											<td>{app.subjectId}</td>
											<td>
												<span
													className={`badge ${app.status === "approved" ? "badge-green" : app.status === "rejected" ? "badge-red" : "badge-cyan"}`}
												>
													{app.status}
												</span>
											</td>
											<td>
												{app.status === "pending" ? (
													<>
														<button
															type="button"
															className="btn btn-success btn-sm"
															onClick={() =>
																handleDecideApproval(app.id, "approved")
															}
														>
															Approve
														</button>
														<button
															type="button"
															className="btn btn-danger btn-sm"
															style={{ marginLeft: 6 }}
															onClick={() =>
																handleDecideApproval(app.id, "rejected")
															}
														>
															Reject
														</button>
													</>
												) : (
													<span>Decided</span>
												)}
											</td>
										</tr>
									))
								)}
							</tbody>
						</table>
					</div>
				</div>
			)}

			{/* Tab 8: Audit Event Log (SHA-256) */}
			{activeTab === "events" && (
				<div className="card">
					<div className="card-header">
						<div>
							<h3 className="card-title">
								Tamper-Evident Event Log Chain (SHA-256)
							</h3>
							<div
								style={{
									fontSize: 12,
									color: isChainValid ? "#4ADE80" : "#F87171",
									marginTop: 4,
								}}
							>
								{chainStatus}
							</div>
						</div>
						<button
							type="button"
							className="btn btn-secondary btn-sm"
							onClick={handleVerifyChain}
						>
							Run Full Chain Audit
						</button>
					</div>
					<div className="table-container">
						<table>
							<thead>
								<tr>
									<th>Event ID</th>
									<th>Classification</th>
									<th>Event Type</th>
									<th>Actor</th>
									<th>SHA-256 Digest</th>
									<th>Timestamp</th>
								</tr>
							</thead>
							<tbody>
								{events.map((e) => (
									<tr key={e.id}>
										<td>
											<code>{e.id}</code>
										</td>
										<td>
											{e.isMock ? (
												<span className="badge badge-gray">[MOCK / SEED]</span>
											) : (
												<span className="badge badge-green">
													[REAL / OPERATIONAL]
												</span>
											)}
										</td>
										<td>
											<span className="badge badge-cyan">{e.eventType}</span>
										</td>
										<td>
											<code>{e.actorId}</code>
										</td>
										<td style={{ fontFamily: "monospace", fontSize: 11 }}>
											{e.eventDigest.substring(0, 16)}...
										</td>
										<td style={{ fontSize: 11, color: "var(--text-muted)" }}>
											{new Date(e.occurredAtUtc).toLocaleTimeString()}
										</td>
									</tr>
								))}
							</tbody>
						</table>
					</div>
					<p className="notice">
						SHA-256 hash chaining guarantees sequential immutability and tamper
						detection across all business transactions.
					</p>
				</div>
			)}

			{/* Tab 9: Emergency Controls */}
			{activeTab === "emergency" && (
				<div className="grid-2">
					<div className="card">
						<div className="card-header">
							<h3 className="card-title">D1 Persistent Emergency Controls</h3>
							<span className="badge badge-red">Founder Protected</span>
						</div>
						<p className="notice" style={{ marginBottom: 16 }}>
							Controls are persisted in Cloudflare D1 across edge Worker
							restarts and multi-instance concurrency.
						</p>
						<div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
							<button
								type="button"
								className="btn btn-danger"
								onClick={() => handleEmergencyAction("kill-switch")}
							>
								Emergency Kill Switch (Halt All)
							</button>
							<button
								type="button"
								className="btn btn-secondary"
								onClick={() => handleEmergencyAction("pause-paid")}
							>
								Pause Paid Operations
							</button>
							<button
								type="button"
								className="btn btn-secondary"
								onClick={() => handleEmergencyAction("pause-publishing")}
							>
								Pause Public Publishing
							</button>
							<button
								type="button"
								className="btn btn-success"
								onClick={() => handleEmergencyAction("reset")}
							>
								Reset Emergency Controls (Operational)
							</button>
						</div>
					</div>

					<div className="card">
						<div className="card-header">
							<h3 className="card-title">
								Authentication & Identity Safeguards
							</h3>
							<span className="badge badge-cyan">Google OIDC / Zero-Cost</span>
						</div>
						<p style={{ fontSize: 13, marginBottom: 8 }}>
							<strong>Authorized Identity:</strong>{" "}
							<code>veloryngroup@gmail.com</code>
						</p>
						<p style={{ fontSize: 13, marginBottom: 8 }}>
							<strong>Subject Pinning:</strong> Enabled (rejects non-founder
							Google subject IDs)
						</p>
						<p style={{ fontSize: 13, marginBottom: 8 }}>
							<strong>Server Nonce Protection:</strong> Active (server-generated
							single-use nonces)
						</p>
						<p style={{ fontSize: 12, color: "var(--text-muted)" }}>
							<strong>MFA Status:</strong> IDP-delegated assertion verified. In
							accordance with zero-deception transparency, the application
							verifies token signatures and does not falsely claim
							hardware-enforced MFA at the application tier.
						</p>
					</div>
				</div>
			)}

			{/* Modal 1: Agent Memories & SOP Drawer */}
			{selectedAgentMemories && (
				<div className="modal-backdrop">
					<div className="modal-content">
						<div className="card-header">
							<div>
								<h3 className="card-title">
									Agent SOPs & Memories: {selectedAgentMemories.agentId}
								</h3>
								<div className="notice">
									Retrieved from D1 relational database (Type: SOP, Episodic,
									Fact).
								</div>
							</div>
							<button
								type="button"
								className="btn btn-secondary btn-sm"
								onClick={() => setSelectedAgentMemories(null)}
							>
								Close
							</button>
						</div>
						{selectedAgentMemories.memories.length === 0 ? (
							<p style={{ color: "var(--text-muted)", fontSize: 13 }}>
								No persistent memories found for this agent.
							</p>
						) : (
							<div
								style={{ display: "flex", flexDirection: "column", gap: 12 }}
							>
								{selectedAgentMemories.memories.map((m) => (
									<div
										key={m.id}
										style={{
											background: "rgba(11, 19, 34, 0.6)",
											borderRadius: 8,
											padding: "12px 16px",
											border: "1px solid var(--card-border)",
										}}
									>
										<div
											style={{
												display: "flex",
												justifyContent: "space-between",
												marginBottom: 6,
											}}
										>
											<span className="badge badge-purple">{m.memoryType}</span>
											<span style={{ fontSize: 11, color: "var(--text-muted)" }}>
												Topic: {m.contextTopic}
											</span>
										</div>
										<p
											style={{
												fontSize: 13,
												lineHeight: 1.5,
												whiteSpace: "pre-wrap",
											}}
										>
											{m.content}
										</p>
									</div>
								))}
							</div>
						)}
					</div>
				</div>
			)}

			{/* Modal 2: Task Deliverable Viewer */}
			{selectedDeliverable && (
				<div className="modal-backdrop">
					<div className="modal-content">
						<div className="card-header">
							<div>
								<h3 className="card-title">{selectedDeliverable.title}</h3>
								<div className="notice">
									Deliverable ID: {selectedDeliverable.id} | Agent:{" "}
									{selectedDeliverable.agentId}
								</div>
							</div>
							<button
								type="button"
								className="btn btn-secondary btn-sm"
								onClick={() => setSelectedDeliverable(null)}
							>
								Close
							</button>
						</div>

						<div style={{ marginBottom: 16 }}>
							<p style={{ fontSize: 13, marginBottom: 8 }}>
								<strong>Executive Summary:</strong>{" "}
								{selectedDeliverable.summary}
							</p>
							<div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
								<span className="badge badge-cyan">
									Type:{" "}
									{selectedDeliverable.deliverableType ||
										(typeof selectedDeliverable.dataJson?.deliverableType ===
											"string"
											? selectedDeliverable.dataJson.deliverableType
											: "unclassified")}
								</span>
								{typeof selectedDeliverable.dataJson?._verificationStatus ===
									"string" && (
										<span
											className={`badge ${selectedDeliverable.dataJson._verificationStatus === "verified_grounded" ? "badge-green" : "badge-amber"}`}
										>
											Verification:{" "}
											{selectedDeliverable.dataJson._verificationStatus}
										</span>
									)}
								<span className="badge badge-green">
									Cost: {formatMyrFromSen(selectedDeliverable.costMyrSen)}
								</span>
								<span className="badge badge-purple">
									Model: {selectedDeliverable.modelUsed}
								</span>
								{typeof selectedDeliverable.neuronsConsumed === "number" && (
									<span className="badge badge-amber">
										Neurons: {selectedDeliverable.neuronsConsumed} (
										{selectedDeliverable.isMeasured ? "Measured" : "Estimated"})
									</span>
								)}
							</div>
						</div>

						{/* Evidence sources */}
						{(selectedDeliverable.evidenceSourcesJson ||
							selectedDeliverable.evidenceSources ||
							[]).length > 0 && (
								<div style={{ marginBottom: 16 }}>
									<strong style={{ fontSize: 12, color: "var(--text-muted)" }}>
										Grounding Evidence & Sources:
									</strong>
									<ul
										style={{
											fontSize: 12,
											paddingLeft: 20,
											marginTop: 4,
											color: "#94A3B8",
										}}
									>
										{(
											selectedDeliverable.evidenceSourcesJson ||
											selectedDeliverable.evidenceSources ||
											[]
										).map((src) => (
											<li key={src}>{src}</li>
										))}
									</ul>
								</div>
							)}

						{/* Structured Data JSON */}
						<div style={{ marginBottom: 16 }}>
							<strong style={{ fontSize: 12, color: "var(--text-muted)" }}>
								Structured Domain Data (Artifact):
							</strong>
							<pre
								style={{
									background: "#0B1120",
									padding: 12,
									borderRadius: 6,
									fontSize: 11,
									overflowX: "auto",
									marginTop: 4,
									border: "1px solid var(--card-border)",
									color: "#38BDF8",
								}}
							>
								{JSON.stringify(selectedDeliverable.dataJson, null, 2)}
							</pre>
						</div>

						<div
							style={{
								fontSize: 11,
								fontFamily: "monospace",
								color: "var(--text-muted)",
								borderTop: "1px solid var(--card-border)",
								paddingTop: 10,
							}}
						>
							SHA-256 Digest: {selectedDeliverable.sha256Digest}
						</div>
					</div>
				</div>
			)}

			{/* Modal 3: Meeting Dialogue Transcript Viewer */}
			{selectedTranscript && (
				<div className="modal-backdrop">
					<div className="modal-content">
						<div className="card-header">
							<div>
								<h3 className="card-title">
									Meeting Dialogue: {selectedTranscript.title}
								</h3>
								<div className="notice">
									Meeting ID: {selectedTranscript.meetingId} (Immutable D1
									Transcript)
								</div>
							</div>
							<button
								type="button"
								className="btn btn-secondary btn-sm"
								onClick={() => setSelectedTranscript(null)}
							>
								Close
							</button>
						</div>

						<div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
							{selectedTranscript.turns.map((turn) => (
								<div key={turn.id} className="transcript-bubble">
									<div
										style={{
											display: "flex",
											justifyContent: "space-between",
											marginBottom: 4,
										}}
									>
										<span className="badge badge-purple">
											Turn {turn.turnNumber}: {turn.speakerAgentId}
										</span>
										<span style={{ fontSize: 11, color: "var(--text-muted)" }}>
											{new Date(turn.createdAtUtc).toLocaleTimeString()}
										</span>
									</div>
									<p style={{ fontSize: 13, lineHeight: 1.5 }}>
										{turn.speechText}
									</p>
									{turn.structuredActionJson && (
										<div
											style={{
												marginTop: 8,
												padding: 8,
												background: "rgba(11, 17, 32, 0.7)",
												borderRadius: 6,
												fontSize: 11,
												color: "#38BDF8",
												fontFamily: "monospace",
											}}
										>
											<strong>Action Item:</strong>{" "}
											{JSON.stringify(turn.structuredActionJson)}
										</div>
									)}
								</div>
							))}
						</div>
					</div>
				</div>
			)}
			</>
			)}
		</div>
	);
};

export default App;

