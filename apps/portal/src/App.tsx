import type React from "react";
import { Suspense, lazy, useCallback, useEffect, useRef, useState } from "react";
import {
	type OperatingPolicy,
	type PrimaryTab,
	formatMyr,
	humanizeStatus,
	resolvePortalApiConfig,
} from "./portalTypes";

const VirtualOffice3D = lazy(() => import("./VirtualOffice3D"));

const PORTAL_API_CONFIG = resolvePortalApiConfig();
const API_BASE = PORTAL_API_CONFIG.apiBase;

const EPISODE_JOURNEY_STEPS = [
	"Concept",
	"Story",
	"Script",
	"Direction",
	"Visuals",
	"Production",
	"Audio",
	"Editing",
	"Quality Review",
	"Founder Review",
	"Distribution",
];

function computeJourneyActiveIndex(canonicalStage: string): number {
	switch (canonicalStage) {
		case "CONCEPT_QUEUE":
			return 0;
		case "SCRIPT":
			return 2;
		case "PRODUCTION":
		case "WAITING_FOR_FOUNDER_RELEASE":
		case "QUEUED":
		case "PROVIDER_PROCESSING":
			return 5;
		case "READY_FOR_AUDIO_AND_EDITING":
		case "EDITING":
			return 7;
		case "FINAL_QA":
			return 8;
		case "EPISODE_READY_FOR_FOUNDER_REVIEW":
		case "FOUNDER_VISUAL_QA_REQUIRED":
			return 9;
		case "APPROVED_DISTRIBUTION_READY":
		case "APPROVED":
			return 10;
		default:
			return 5;
	}
}

export function App() {
	const [activeTab, setActiveTab] = useState<PrimaryTab>("home");
	const [settingsSubTab, setSettingsSubTab] = useState<"policy" | "providers" | "health">("policy");
	const [viewMode, setViewMode] = useState<"2d" | "3d">("2d");

	const [authToken, setAuthToken] = useState<string>(() => sessionStorage.getItem("veloryn_auth_token") || "");
	const [authState, setAuthState] = useState<{ authenticated: boolean; actorId: string | null; role: string | null }>({
		authenticated: false,
		actorId: null,
		role: null,
	});
	const [loginStatus, setLoginStatus] = useState<string | null>(null);
	const [gsiReady, setGsiReady] = useState(false);
	const googleBtnRef = useRef<HTMLDivElement | null>(null);
	const initGsiRef = useRef<(() => void) | null>(null);

	const [consoleData, setConsoleData] = useState<any>(null);
	const [diagnosticsData, setDiagnosticsData] = useState<any>(null);
	const [policyForm, setPolicyForm] = useState<OperatingPolicy | null>(null);
	const [actionFeedback, setActionFeedback] = useState<{ tone: "green" | "red" | "amber"; text: string } | null>(null);
	const [busyAction, setBusyAction] = useState<string | null>(null);

	const [episodeModalOpen, setEpisodeModalOpen] = useState(false);
	const [showProductionDetails, setShowProductionDetails] = useState(false);
	const [selectedAgent, setSelectedAgent] = useState<any>(null);
	const [teamDeptFilter, setTeamDeptFilter] = useState<string>("ALL");
	const [analyticsData, setAnalyticsData] = useState<any>(null);
	const [socialData, setSocialData] = useState<{ youtube: any; tiktok: any; accounts: any[] } | null>(null);
	const [expandedIncidentId, setExpandedIncidentId] = useState<string | null>(null);
	const [revisionNotes, setRevisionNotes] = useState("");
	const [diagFilter, setDiagFilter] = useState({ severity: "", episodeId: "", agentId: "" });

	// Skandora product form (kept ready for future Founder product input; never fabricated)
	const [skandoraUrl, setSkandoraUrl] = useState("");
	const [skandoraAffLink, setSkandoraAffLink] = useState("");
	const [skandoraPrice, setSkandoraPrice] = useState("");
	const [skandoraName, setSkandoraName] = useState("");
	const [verifyDossierId, setVerifyDossierId] = useState<string | null>(null);
	const [verifyForm, setVerifyForm] = useState({ sellerRef: "", commissionBps: "500", claims: "", affiliateUrl: "", priceMyr: "" });

	// Atomic reservation form (Finance tab)
	const [resBu, setResBu] = useState("HQ");
	const [resAllowance, setResAllowance] = useState("ALW-TEST-001");
	const [resAmount, setResAmount] = useState("200");

	const authHeaders = useCallback(
		(extra?: Record<string, string>): Record<string, string> => ({
			...(extra || {}),
			...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
		}),
		[authToken],
	);

	const refreshAll = useCallback(async () => {
		if (!API_BASE) return;
		try {
			const [sessRes, opRes] = await Promise.all([
				fetch(`${API_BASE}/api/v1/auth/session`, { credentials: "include", headers: authHeaders() }).catch(() => null),
				fetch(`${API_BASE}/api/v1/founder/operating-console`, { credentials: "include", headers: authHeaders() }).catch(() => null),
			]);
			if (sessRes?.ok) {
				const s = (await sessRes.json()) as { authenticated?: boolean; actorId?: string | null; role?: string | null };
				setAuthState({ authenticated: Boolean(s.authenticated), actorId: s.actorId || null, role: s.role || null });
			}
			if (opRes?.ok) {
				const op = await opRes.json();
				setConsoleData(op);
				if (op?.operatingPolicy) setPolicyForm(op.operatingPolicy);
			}
			if (authToken) {
				const q = new URLSearchParams();
				if (diagFilter.severity) q.set("severity", diagFilter.severity);
				if (diagFilter.episodeId) q.set("episodeId", diagFilter.episodeId);
				if (diagFilter.agentId) q.set("agentId", diagFilter.agentId);
				const diagRes = await fetch(`${API_BASE}/api/v1/founder/diagnostics?${q.toString()}`, {
					credentials: "include",
					headers: authHeaders(),
				}).catch(() => null);
				if (diagRes?.ok) {
					setDiagnosticsData(await diagRes.json());
				}
				const anRes = await fetch(`${API_BASE}/api/v1/g5/analytics/summary`, {
					credentials: "include",
					headers: authHeaders(),
				}).catch(() => null);
				if (anRes?.ok) {
					setAnalyticsData(await anRes.json());
				}
				const [ytRes, ttRes, accRes] = await Promise.all([
					fetch(`${API_BASE}/api/v1/g5/youtube/status`, { credentials: "include", headers: authHeaders() }).catch(() => null),
					fetch(`${API_BASE}/api/v1/g5/tiktok/status`, { credentials: "include", headers: authHeaders() }).catch(() => null),
					fetch(`${API_BASE}/api/v1/g5/social-accounts`, { credentials: "include", headers: authHeaders() }).catch(() => null),
				]);
				setSocialData({
					youtube: ytRes?.ok ? await ytRes.json() : null,
					tiktok: ttRes?.ok ? await ttRes.json() : null,
					accounts: accRes?.ok ? ((await accRes.json()) as { socialAccounts?: any[] }).socialAccounts || [] : [],
				});
			}
		} catch (e) {
			console.error("Refresh failed:", e);
		}
	}, [authHeaders, authToken, diagFilter]);

	useEffect(() => {
		refreshAll();
	}, [refreshAll]);

	// Google OIDC initialization
	const handleGoogleCredential = useCallback(async (response: { credential?: string }) => {
		if (!response?.credential) return;
		setLoginStatus("Verifying Google sign-in...");
		try {
			const verifyRes = await fetch(`${API_BASE}/api/v1/auth/verify`, {
				method: "POST",
				credentials: "include",
				headers: {
					"Content-Type": "application/json",
					Authorization: `Bearer ${response.credential}`,
				},
				body: JSON.stringify({ idToken: response.credential }),
			});
			const data = (await verifyRes.json()) as {
				success?: boolean;
				authenticated?: boolean;
				token?: string;
				sessionToken?: string;
				actorId?: string;
				identity?: string;
				role?: string;
				error?: string;
			};
			const resolvedToken = data.sessionToken || data.token;
			const resolvedActor = data.identity || data.actorId || null;
			if (verifyRes.ok && (data.authenticated || data.success) && resolvedToken) {
				sessionStorage.setItem("veloryn_auth_token", resolvedToken);
				setAuthToken(resolvedToken);
				setAuthState({ authenticated: true, actorId: resolvedActor, role: data.role || "founder" });
				setLoginStatus(null);
			} else {
				setLoginStatus(data.error || "Sign-in denied");
				if (data.error === "INVALID_OR_CONSUMED_NONCE") {
					initGsiRef.current?.();
				}
			}
		} catch (err) {
			setLoginStatus(err instanceof Error ? err.message : "Sign-in failed");
		}
	}, []);

	useEffect(() => {
		if (authState.authenticated || !API_BASE) return;
		let cancelled = false;
		const renderGsiButton = (gg: any, nonce: string) => {
			if (!gg?.accounts?.id || !googleBtnRef.current || cancelled) return;
			gg.accounts.id.initialize({
				client_id: "1018500179469-7ooii7hq3fu2lkhi6vnah87vp3vooho4.apps.googleusercontent.com",
				callback: handleGoogleCredential,
				nonce,
			});
			gg.accounts.id.renderButton(googleBtnRef.current, { theme: "outline", size: "large", text: "signin_with" });
			setGsiReady(true);
		};
		const initGsi = async () => {
			try {
				const nonceRes = await fetch(`${API_BASE}/api/v1/auth/nonce`, { credentials: "include" });
				if (!nonceRes.ok || cancelled) {
					if (!cancelled) setLoginStatus(`Auth service returned HTTP ${nonceRes.status}`);
					return;
				}
				const { nonce } = (await nonceRes.json()) as { nonce?: string };
				if (!nonce || cancelled) return;
				const g = (window as unknown as { google?: any }).google;
				if (!g?.accounts?.id) {
					const existingScript = document.querySelector('script[src="https://accounts.google.com/gsi/client"]') as HTMLScriptElement | null;
					const script = existingScript || document.createElement("script");
					if (!existingScript) {
						script.src = "https://accounts.google.com/gsi/client";
						script.async = true;
						document.head.appendChild(script);
					}
					script.onload = () => {
						const gg = (window as unknown as { google?: any }).google;
						renderGsiButton(gg, nonce);
					};
					script.onerror = () => {
						if (!cancelled) setLoginStatus("Google Sign-In script failed to load. Check network or browser blockers.");
					};
				} else {
					renderGsiButton(g, nonce);
				}
			} catch (err) {
				if (!cancelled) setLoginStatus(`Sign-in unavailable: ${err instanceof Error ? err.message : String(err)}`);
			}
		};
		initGsiRef.current = () => {
			setLoginStatus("Retrying Google Sign-In...");
			void initGsi();
		};
		void initGsi();
		const refreshTimer = window.setInterval(() => {
			if (!cancelled) void initGsi();
		}, 10 * 60 * 1000);
		return () => {
			cancelled = true;
			window.clearInterval(refreshTimer);
		};
	}, [authState.authenticated, handleGoogleCredential]);

	const handleLogout = async () => {
		await fetch(`${API_BASE}/api/v1/auth/logout`, { method: "POST", credentials: "include", headers: authHeaders() }).catch(() => null);
		sessionStorage.removeItem("veloryn_auth_token");
		setAuthToken("");
		setAuthState({ authenticated: false, actorId: null, role: null });
	};

	const handleEpisodeDecision = async (episodeId: string, decision: "APPROVE_EPISODE" | "REQUEST_REVISION" | "REJECT_EPISODE") => {
		setBusyAction(`ep-${decision}`);
		setActionFeedback(null);
		try {
			const res = await fetch(`${API_BASE}/api/v1/founder/episodes/${encodeURIComponent(episodeId)}/decision`, {
				method: "POST",
				credentials: "include",
				headers: authHeaders({ "Content-Type": "application/json" }),
				body: JSON.stringify({ decision, notes: revisionNotes || undefined }),
			});
			const data = (await res.json()) as {
				success?: boolean;
				error?: string;
				distributionPackageId?: string;
				assemblyJobId?: string;
				revisionSummary?: string;
			};
			if (res.ok && data.success) {
				setActionFeedback({
					tone: "green",
					text:
						decision === "APPROVE_EPISODE"
							? `${episodeId} approved. Distribution package ${data.distributionPackageId || ""} prepared for manual handoff.`
							: decision === "REQUEST_REVISION" && data.assemblyJobId
								? `${episodeId} revision scoped and off-laptop re-assembly dispatched (${data.assemblyJobId}).`
								: `${episodeId} updated (${decision.toLowerCase().replace("_", " ")}).`,
				});
				setRevisionNotes("");
				await refreshAll();
			} else {
				setActionFeedback({ tone: "red", text: data.error || "Episode decision failed" });
			}
		} finally {
			setBusyAction(null);
		}
	};

	const handleSavePolicy = async (e: React.FormEvent) => {
		e.preventDefault();
		if (!policyForm) return;
		setBusyAction("save-policy");
		setActionFeedback(null);
		try {
			const res = await fetch(`${API_BASE}/api/v1/founder/operating-policy`, {
				method: "POST",
				credentials: "include",
				headers: authHeaders({ "Content-Type": "application/json" }),
				body: JSON.stringify(policyForm),
			});
			const data = (await res.json()) as { success?: boolean; error?: string };
			if (res.ok && data.success) {
				setActionFeedback({ tone: "green", text: "Mayurix Operating Policy saved." });
				await refreshAll();
			} else {
				setActionFeedback({ tone: "red", text: data.error || "Failed to save Operating Policy" });
			}
		} finally {
			setBusyAction(null);
		}
	};

	const handleRequestAssembly = async (episodeId: string) => {
		setBusyAction("assemble");
		setActionFeedback(null);
		try {
			const res = await fetch(`${API_BASE}/api/v1/founder/episodes/${encodeURIComponent(episodeId)}/assemble`, {
				method: "POST",
				credentials: "include",
				headers: authHeaders({ "Content-Type": "application/json" }),
				body: JSON.stringify({}),
			});
			const data = (await res.json()) as { success?: boolean; jobId?: string; error?: string };
			if (res.ok && data.success) {
				setActionFeedback({ tone: "green", text: `Off-laptop episode assembly dispatched (${data.jobId || ""}).` });
				await refreshAll();
			} else {
				setActionFeedback({ tone: "red", text: data.error || "Assembly dispatch failed" });
			}
		} finally {
			setBusyAction(null);
		}
	};

	const handleRunLoopTick = async () => {
		setBusyAction("loop-tick");
		setActionFeedback(null);
		try {
			const res = await fetch(`${API_BASE}/api/v1/founder/mayurix/loop-tick`, {
				method: "POST",
				credentials: "include",
				headers: authHeaders({ "Content-Type": "application/json" }),
				body: JSON.stringify({}),
			});
			const data = (await res.json()) as { status?: string; message?: string; error?: string };
			if (res.ok) {
				setActionFeedback({ tone: "green", text: data.message || `Autonomous loop: ${data.status}` });
				await refreshAll();
			} else {
				setActionFeedback({ tone: "red", text: data.error || "Loop check failed" });
			}
		} finally {
			setBusyAction(null);
		}
	};

	const handleToggleKillSwitch = async (activate: boolean) => {
		setBusyAction("kill-switch");
		try {
			await fetch(`${API_BASE}/api/v1/system/${activate ? "kill-switch" : "emergency-reset"}`, {
				method: "POST",
				credentials: "include",
				headers: authHeaders({ "Content-Type": "application/json" }),
				body: JSON.stringify({ reason: activate ? "Founder emergency pause" : "Founder resumed operations" }),
			});
			await refreshAll();
		} finally {
			setBusyAction(null);
		}
	};

	const handleAtomicReservation = async (e: React.FormEvent) => {
		e.preventDefault();
		setBusyAction("reserve");
		try {
			const res = await fetch(`${API_BASE}/api/v1/finance/reservations`, {
				method: "POST",
				credentials: "include",
				headers: authHeaders({ "Content-Type": "application/json" }),
				body: JSON.stringify({
					businessUnitId: resBu,
					allowanceId: resAllowance,
					estimatedAmountSen: Number(resAmount || 0),
				}),
			});
			const d = (await res.json()) as { success?: boolean; error?: string };
			setActionFeedback({
				tone: res.ok && d.success ? "green" : "red",
				text: res.ok && d.success ? "Atomic reservation recorded." : d.error || "Reservation failed",
			});
			await refreshAll();
		} finally {
			setBusyAction(null);
		}
	};

	if (PORTAL_API_CONFIG.error) {
		return (
			<div className="vl-shell">
				<div className="vl-card" style={{ borderColor: "#FECACA", background: "#FEF2F2" }}>
					<h2 style={{ color: "#991B1B", marginBottom: 8 }}>Portal Configuration Required</h2>
					<p style={{ color: "#7F1D1D", fontSize: 14 }}>{PORTAL_API_CONFIG.error}</p>
				</div>
			</div>
		);
	}

	const finance = consoleData?.finance || {
		companyCapitalCeilingSen: 20000,
		committedPrepaidMyrSen: 4500,
		actualConsumedMyrSen: 0,
		remainingProviderMyrSen: 4500,
		activeReservationsSen: 0,
		unallocatedCompanyCapitalSen: 15500,
	};
	const pulse = consoleData?.companyPulse || {
		companyStatus: "Healthy",
		requiresAttentionCount: 0,
		whatVelorynIsDoing: authState.authenticated ? "Loading live Veloryn state..." : "Sign in as Founder to view live operations.",
		blockers: [],
		nextAction: "",
	};
	const mayurix = consoleData?.businessUnits?.mayurix || {};
	const epDetail = consoleData?.episodeDetail || null;
	const finalAsset = epDetail?.finalAsset || null;
	const approvals: any[] = consoleData?.approvalInbox || [];
	const workforce: any[] = consoleData?.workforceActivity || [];
	const backlog: any[] = consoleData?.backlog || [];
	const openIncidentsCount = consoleData?.diagnosticsSummary?.openIncidentCount || 0;

	const workingCount = workforce.filter((a) => ["RUNNING", "ASSIGNED"].includes(String(a.taskStatus || ""))).length;
	const failedAgentCount = workforce.filter((a) => String(a.taskStatus || "") === "FAILED").length;
	const blockedAgentCount = workforce.filter((a) => ["BLOCKED", "ESCALATED", "REVISION_REQUIRED"].includes(String(a.taskStatus || ""))).length;
	const standbyCount = Math.max(0, workforce.length - workingCount - failedAgentCount - blockedAgentCount);
	const skandoraState = consoleData?.skandora || { dossiers: [], affiliateLinks: [], verifiedCount: 0, pendingCount: 0, rejectedCount: 0 };

	const handleSaveSkandoraProduct = async () => {
		if (!skandoraUrl.trim() || !skandoraPrice.trim() || !skandoraAffLink.trim()) {
			setActionFeedback({ tone: "red", text: "Enter Product URL, Visible Price (MYR), and Affiliate Link before saving." });
			return;
		}
		setBusyAction("SKANDORA_SAVE");
		setActionFeedback(null);
		try {
			const res = await fetch(`${API_BASE}/api/v1/founder/skandora/product-input`, {
				method: "POST",
				credentials: "include",
				headers: authHeaders({ "Content-Type": "application/json" }),
				body: JSON.stringify({
					listingUrl: skandoraUrl.trim(),
					priceMyr: skandoraPrice.trim(),
					affiliateLink: skandoraAffLink.trim(),
					productName: skandoraName.trim() || undefined,
				}),
			});
			const data = (await res.json()) as { success?: boolean; dossierId?: string; verificationStatus?: string; error?: string };
			if (res.ok && data.success) {
				setActionFeedback({
					tone: "green",
					text: `Saved Skandora dossier ${data.dossierId} (${data.verificationStatus || "pending"} verification). Campaign remains blocked until verified.`,
				});
				setSkandoraUrl("");
				setSkandoraPrice("");
				setSkandoraAffLink("");
				setSkandoraName("");
				await refreshAll();
			} else {
				setActionFeedback({ tone: "red", text: data.error || "Failed to save Skandora product input." });
			}
		} catch (e) {
			setActionFeedback({ tone: "red", text: e instanceof Error ? e.message : "Network error saving Skandora input" });
		} finally {
			setBusyAction(null);
		}
	};

	const handleDiscoverSkandora = async () => {
		setBusyAction("SKANDORA_DISCOVER");
		setActionFeedback(null);
		try {
			const res = await fetch(`${API_BASE}/api/v1/founder/skandora/discover`, {
				method: "POST",
				credentials: "include",
				headers: authHeaders({ "Content-Type": "application/json" }),
				body: JSON.stringify({}),
			});
			const data = (await res.json()) as { status?: string; discoveredCount?: number; insertedCount?: number };
			if (res.ok && data.status === "DISCOVERY_COMPLETE") {
				setActionFeedback({
					tone: "green",
					text: `AG-AFF-001 discovered ${data.discoveredCount || 0} Shopee/Lazada MY candidate(s) (${data.insertedCount || 0} new saved as pending verification).`,
				});
				await refreshAll();
			} else {
				setActionFeedback({ tone: "amber", text: `Skandora discovery status: ${data.status || "unavailable"}` });
			}
		} finally {
			setBusyAction(null);
		}
	};

	const handleVerifySkandora = async (dossierId: string) => {
		if (!verifyForm.sellerRef.trim() || !verifyForm.claims.trim()) {
			setActionFeedback({ tone: "red", text: "Enter verified seller name and at least one verified product claim." });
			return;
		}
		setBusyAction(`SKANDORA_VERIFY_${dossierId}`);
		setActionFeedback(null);
		try {
			const linked = (skandoraState.affiliateLinks || []).find((l: any) => String(l.product_dossier_id) === dossierId);
			let affiliateLinkId = linked?.id ? String(linked.id) : "";
			if (!affiliateLinkId && verifyForm.affiliateUrl.trim()) {
				const linkRes = await fetch(`${API_BASE}/api/v1/g5/affiliate-links`, {
					method: "POST",
					credentials: "include",
					headers: authHeaders({ "Content-Type": "application/json" }),
					body: JSON.stringify({
						productDossierId: dossierId,
						programType: "shopee_my",
						destinationUrl: verifyForm.affiliateUrl.trim(),
					}),
				});
				const linkData = (await linkRes.json()) as { affiliateLinkId?: string; id?: string };
				affiliateLinkId = String(linkData.affiliateLinkId || linkData.id || "");
			}
			const res = await fetch(`${API_BASE}/api/v1/founder/skandora/dossiers/${encodeURIComponent(dossierId)}/verify`, {
				method: "POST",
				credentials: "include",
				headers: authHeaders({ "Content-Type": "application/json" }),
				body: JSON.stringify({
					sellerRef: verifyForm.sellerRef.trim(),
					stockAvailable: true,
					commissionRateBps: Number(verifyForm.commissionBps || 500),
					claims: verifyForm.claims.split(";").map((s) => s.trim()).filter(Boolean),
					affiliateLinkId,
				}),
			});
			const data = (await res.json()) as { success?: boolean; error?: string };
			if (res.ok && data.success) {
				setActionFeedback({ tone: "green", text: `Dossier ${dossierId} verified with evidence. Ready for Produce Campaign.` });
				setVerifyDossierId(null);
				await refreshAll();
			} else {
				setActionFeedback({ tone: "red", text: data.error || "Verification failed; dossier remains pending." });
			}
		} finally {
			setBusyAction(null);
		}
	};

	const handleProduceSkandora = async (dossierId: string) => {
		setBusyAction(`SKANDORA_PROD_${dossierId}`);
		setActionFeedback(null);
		try {
			const res = await fetch(`${API_BASE}/api/v1/founder/skandora/dossiers/${encodeURIComponent(dossierId)}/produce`, {
				method: "POST",
				credentials: "include",
				headers: authHeaders({ "Content-Type": "application/json" }),
			});
			const data = (await res.json()) as { success?: boolean; campaignId?: string; error?: string };
			if (res.ok && data.success) {
				setActionFeedback({ tone: "green", text: `Skandora campaign ${data.campaignId} prepared for media assembly.` });
				await refreshAll();
			} else {
				setActionFeedback({ tone: "red", text: data.error || "Cannot produce unverified Skandora dossier." });
			}
		} finally {
			setBusyAction(null);
		}
	};

	const handleDryRunPublishCheck = async (packageId: string) => {
		setBusyAction(`DRYRUN_${packageId}`);
		setActionFeedback(null);
		try {
			const res = await fetch(`${API_BASE}/api/v1/publications`, {
				method: "POST",
				credentials: "include",
				headers: authHeaders({ "Content-Type": "application/json" }),
				body: JSON.stringify({ distributionPackageId: packageId, dryRun: true }),
			});
			const data = (await res.json()) as { error?: string; status?: string };
			setActionFeedback({
				tone: "amber",
				text: `Safe Blocked-Publish Check (${packageId}): HTTP ${res.status} — ${data.error || data.status || "Public publishing remains disabled."}`,
			});
		} finally {
			setBusyAction(null);
		}
	};

	const companyStatusTone =
		pulse.companyStatus === "Paused" ? "red" : pulse.companyStatus === "Attention Required" ? "amber" : "green";

	const navItems: Array<{ id: PrimaryTab; label: string; badge?: number }> = [
		{ id: "home", label: "Home" },
		{ id: "mayurix", label: "Mayurix" },
		{ id: "skandora", label: "Skandora" },
		{ id: "team", label: "Team" },
		{ id: "approvals", label: "Approvals", badge: approvals.length > 0 ? approvals.length : undefined },
		{ id: "analytics", label: "Analytics" },
		{ id: "finance", label: "Finance" },
		{ id: "settings", label: "Settings", badge: openIncidentsCount > 0 ? openIncidentsCount : undefined },
	];

	return (
		<div className="vl-shell">
			{/* Top Executive Bar */}
			<header className="vl-topbar">
				<div className="vl-brand">
					<div className="vl-logo">V</div>
					<div>
						<div className="vl-brand-title">Veloryn Group</div>
						<div className="vl-brand-sub">Autonomous AI Media Operating System</div>
					</div>
				</div>

				<div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
					<span className={`vl-badge vl-badge-${companyStatusTone}`}>
						● {pulse.companyStatus || "Healthy"}
					</span>
					<span className="vl-badge vl-badge-slate">
						Publishing: {consoleData?.publishingEnabled ? "Enabled" : "Disabled"}
					</span>
					<button
						type="button"
						className="vl-btn vl-btn-secondary"
						onClick={() => setViewMode(viewMode === "2d" ? "3d" : "2d")}
					>
						{viewMode === "2d" ? "3D Virtual HQ" : "Executive Console"}
					</button>
					<button type="button" className="vl-btn vl-btn-secondary" onClick={refreshAll}>
						Refresh
					</button>
					{authState.authenticated ? (
						<div style={{ display: "flex", alignItems: "center", gap: 8 }}>
							<span className="vl-badge vl-badge-green">{authState.actorId || "Founder"}</span>
							<button type="button" className="vl-btn vl-btn-secondary" onClick={handleLogout}>
								Sign Out
							</button>
						</div>
					) : (
						<div style={{ display: "flex", alignItems: "center", gap: 8 }}>
							<span className="vl-badge vl-badge-amber">Founder Sign-In Required</span>
						</div>
					)}
				</div>
			</header>

			{viewMode === "3d" ? (
				<Suspense fallback={<div className="vl-card">Loading 3D Virtual HQ...</div>}>
					<VirtualOffice3D
						agents={workforce}
						selectedZone={null}
						onSelectZone={() => {}}
						onExit3D={() => setViewMode("2d")}
					/>
				</Suspense>
			) : (
				<>
					{/* Primary 8-Item Navigation */}
					<nav className="vl-nav" aria-label="Primary Navigation">
						{navItems.map((item) => (
							<button
								key={item.id}
								type="button"
								className={`vl-nav-btn ${activeTab === item.id ? "active" : ""}`}
								onClick={() => setActiveTab(item.id)}
							>
								<span>{item.label}</span>
								{item.badge !== undefined && <span className="vl-nav-pill">{item.badge}</span>}
							</button>
						))}
					</nav>

					{!authState.authenticated && (
						<div
							className="vl-card"
							style={{
								marginBottom: 16,
								borderColor: "#C7D2FE",
								background: "#EEF2FF",
								display: "flex",
								justifyContent: "space-between",
								alignItems: "center",
								flexWrap: "wrap",
								gap: 14,
							}}
						>
							<div>
								<div style={{ fontSize: 15, fontWeight: 700, color: "#1E1B4B" }}>Founder Sign-In Required</div>
								<div style={{ fontSize: 13, color: "#4338CA", marginTop: 2 }}>
									Sign in with your authorized Founder Google account to load Mayurix, Skandora, Approvals, Finance, and Controls.
								</div>
								{loginStatus && <div style={{ fontSize: 12.5, color: "#B91C1C", marginTop: 6 }}>{loginStatus}</div>}
							</div>
							<div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
								<div ref={googleBtnRef} />
								{!gsiReady && (
									<button
										type="button"
										className="vl-btn vl-btn-primary"
										onClick={() => {
											const gg = (window as unknown as { google?: any }).google;
											if (gg?.accounts?.id) gg.accounts.id.prompt();
											else initGsiRef.current?.();
										}}
									>
										Sign in with Google
									</button>
								)}
							</div>
						</div>
					)}

					{actionFeedback && (
						<div
							className="vl-card"
							style={{
								marginBottom: 16,
								padding: "12px 16px",
								borderColor: actionFeedback.tone === "green" ? "#A7F3D0" : actionFeedback.tone === "amber" ? "#FDE68A" : "#FECACA",
								background: actionFeedback.tone === "green" ? "#ECFDF5" : actionFeedback.tone === "amber" ? "#FFFBEB" : "#FEF2F2",
								color: actionFeedback.tone === "green" ? "#065F46" : actionFeedback.tone === "amber" ? "#92400E" : "#991B1B",
								display: "flex",
								justifyContent: "space-between",
								alignItems: "center",
							}}
						>
							<span style={{ fontSize: 13.5, fontWeight: 600 }}>{actionFeedback.text}</span>
							<button type="button" className="vl-btn vl-btn-secondary" style={{ minHeight: 30, padding: "4px 10px" }} onClick={() => setActionFeedback(null)}>
								Dismiss
							</button>
						</div>
					)}

					{/* 1. HOME — FOUNDER COMMAND CENTER */}
					{activeTab === "home" && (
						<div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
							<div className="vl-card" style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 16 }}>
								<div>
									<h1 style={{ fontSize: 22, fontWeight: 800, letterSpacing: "-0.4px" }}>Welcome back, Founder</h1>
									<p style={{ fontSize: 14, color: "var(--text-secondary)", marginTop: 2 }}>
										{pulse.whatVelorynIsDoing}
									</p>
								</div>
								<div style={{ display: "flex", alignItems: "center", gap: 10 }}>
									{approvals.length > 0 ? (
										<button type="button" className="vl-btn vl-btn-primary" onClick={() => setActiveTab("approvals")}>
											Review {approvals.length} {approvals.length === 1 ? "Item" : "Items"}
										</button>
									) : pulse.companyStatus === "Healthy" && openIncidentsCount === 0 && !consoleData?.killSwitchActive ? (
										<span className="vl-badge vl-badge-green">No action required — Veloryn is operating normally</span>
									) : (
										<span className={`vl-badge vl-badge-${companyStatusTone}`}>
											{consoleData?.killSwitchActive ? "Emergency Stop Active" : pulse.nextAction || "Attention Required"}
										</span>
									)}
								</div>
							</div>

							{/* Top KPI Strip */}
							<div className="vl-grid-4">
								<div className="vl-card">
									<div className="vl-kpi-label">Needs Your Attention</div>
									<div className="vl-kpi-val">{approvals.length}</div>
									<div style={{ fontSize: 12.5, color: "var(--text-muted)", marginTop: 4 }}>
										{approvals.length > 0 ? "Ready in Approval Center" : "All decisions up to date"}
									</div>
								</div>
								<div className="vl-card">
									<div className="vl-kpi-label">Provider Spend Used</div>
									<div className="vl-kpi-val">{formatMyr(finance.actualConsumedMyrSen)}</div>
									<div style={{ fontSize: 12.5, color: "var(--text-muted)", marginTop: 4 }}>
										of {formatMyr(finance.committedPrepaidMyrSen)} committed credit
									</div>
								</div>
								<div className="vl-card">
									<div className="vl-kpi-label">Remaining Balance</div>
									<div className="vl-kpi-val" style={{ color: "var(--green)" }}>{formatMyr(finance.remainingProviderMyrSen)}</div>
									<div style={{ fontSize: 12.5, color: "var(--text-muted)", marginTop: 4 }}>
										{formatMyr(finance.unallocatedCompanyCapitalSen)} unallocated of {formatMyr(finance.companyCapitalCeilingSen)} ceiling
									</div>
								</div>
								<div className="vl-card">
									<div className="vl-kpi-label">AI Team (15 Agents)</div>
									<div className="vl-kpi-val">{workforce.length || 15}</div>
									<div style={{ fontSize: 12.5, color: "var(--text-muted)", marginTop: 4 }}>
										{workingCount} working · {failedAgentCount} failed · {blockedAgentCount} blocked · {standbyCount} standby
									</div>
								</div>
							</div>

							{/* Business Units & This Month */}
							<div className="vl-grid-2">
								<div className="vl-card vl-card-hover">
									<div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 12 }}>
										<div>
											<div className="vl-kpi-label">
												Mayurix Worlds {mayurix.isTeaserCompilation ? "· Intro Teaser / Trailer" : ""}
											</div>
											<h2 style={{ fontSize: 17, fontWeight: 700, marginTop: 2 }}>
												{mayurix.title || "No Active Episode"}
											</h2>
										</div>
										<span className={`vl-badge vl-badge-${humanizeStatus(mayurix.currentStage).tone}`}>
											{mayurix.humanStage || humanizeStatus(mayurix.currentStage).label}
										</span>
									</div>
									<div className="vl-progress-track" style={{ marginBottom: 10 }}>
										<div className="vl-progress-fill" style={{ width: `${Math.min(100, Number(mayurix.progressPct || 0))}%` }} />
									</div>
									<p style={{ fontSize: 13.5, color: "var(--text-secondary)", marginBottom: 14 }}>
										{mayurix.nextActivity || "Configure Operating Policy to begin autonomous episodes."}
									</p>
									{backlog.slice(0, 2).map((b) => (
										<div key={b.backlog_id} style={{ display: "flex", justifyContent: "space-between", fontSize: 13, padding: "6px 0", borderTop: "1px solid var(--border)" }}>
											<span style={{ fontWeight: 600 }}>{b.episode_id} — {b.title}</span>
											<span style={{ color: "var(--text-muted)" }}>{humanizeStatus(b.status).label}</span>
										</div>
									))}
									<div style={{ marginTop: 12 }}>
										<button type="button" className="vl-btn vl-btn-secondary" onClick={() => setActiveTab("mayurix")}>
											Open Mayurix Studio
										</button>
									</div>
								</div>

								<div className="vl-card vl-card-hover" style={{ display: "flex", flexDirection: "column", justifyContent: "space-between" }}>
									<div>
										<div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 12 }}>
											<div>
												<div className="vl-kpi-label">Skandora Picks</div>
												<h2 style={{ fontSize: 17, fontWeight: 700, marginTop: 2 }}>Affiliate Commerce</h2>
											</div>
											<span className="vl-badge vl-badge-amber">Waiting for product</span>
										</div>
										<p style={{ fontSize: 13.5, color: "var(--text-secondary)", marginBottom: 14 }}>
											Skandora needs a real Shopee Malaysia or Lazada Malaysia product URL and your affiliate link to start its first campaign. Veloryn never fabricates product data.
										</p>
										<div style={{ background: "var(--surface-muted)", borderRadius: 8, padding: 12, fontSize: 13, color: "var(--text-secondary)" }}>
											<strong>This Month:</strong> {finalAsset ? 1 : 0} episode ready · 0 published · 0 views · RM 0.00 affiliate revenue
										</div>
									</div>
									<div style={{ marginTop: 14 }}>
										<button type="button" className="vl-btn vl-btn-secondary" onClick={() => setActiveTab("skandora")}>
											Open Skandora
										</button>
									</div>
								</div>
							</div>
						</div>
					)}

					{/* 2. MAYURIX PAGE */}
					{activeTab === "mayurix" && (
						<div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
							<div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 12 }}>
								<div>
									<h1 style={{ fontSize: 20, fontWeight: 800 }}>Mayurix Worlds</h1>
									<p style={{ fontSize: 13.5, color: "var(--text-secondary)" }}>
										AI cinematic entertainment studio · {policyForm?.autonomousEnabled ? "Autonomous Loop Active" : "Manual Governance"}
									</p>
								</div>
								<button type="button" className="vl-btn vl-btn-secondary" onClick={() => setActiveTab("settings")}>
									Operating Policy
								</button>
							</div>

							<div className="vl-grid-3">
								{/* Active / Featured Episode Card */}
								{epDetail && (
									<div className="vl-card vl-card-hover" style={{ display: "flex", flexDirection: "column", justifyContent: "space-between", gap: 12 }}>
										<div>
											<div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 8, gap: 6, flexWrap: "wrap" }}>
												<span className="vl-kpi-label">{epDetail.episodeId}</span>
												<div style={{ display: "flex", gap: 6, alignItems: "center" }}>
													<span className={`vl-badge vl-badge-${consoleData?.businessUnits?.mayurix?.isTeaserCompilation ? "amber" : "indigo"}`}>
														{consoleData?.businessUnits?.mayurix?.isTeaserCompilation ? "Intro Teaser" : "Full Episode"}
													</span>
													<span className={`vl-badge vl-badge-${humanizeStatus(epDetail.canonicalStage).tone}`}>
														{epDetail.humanStage}
													</span>
												</div>
											</div>
											<h2 style={{ fontSize: 18, fontWeight: 800, marginBottom: 6 }}>{epDetail.title}</h2>
											<p style={{ fontSize: 13, color: "var(--text-secondary)", marginBottom: 10 }}>
												{finalAsset ? `${Number(finalAsset.duration_sec).toFixed(0)} sec` : "24 sec"} · Sci-Fi Mystery · Cost {formatMyr(finalAsset ? finalAsset.total_cost_sen : finance.actualConsumedMyrSen)} · {finalAsset?.technical_qa_status === "PASS" ? "QA Passed" : "In Progress"}
											</p>
											{finalAsset && (
												<video
													controls
													preload="metadata"
													style={{ width: "100%", maxHeight: 240, borderRadius: 8, background: "#0F172A", marginBottom: 8 }}
													src={`${API_BASE}/api/v1/media/assets/${encodeURIComponent(finalAsset.final_asset_key)}`}
												>
													<track kind="captions" label="English" />
												</video>
											)}
										</div>
										<div style={{ display: "flex", gap: 8 }}>
											<button
												type="button"
												className="vl-btn vl-btn-primary"
												style={{ flex: 1 }}
												onClick={() => {
													setShowProductionDetails(false);
													setEpisodeModalOpen(true);
												}}
											>
												{finalAsset ? "Watch & Inspect Episode" : "View Episode Journey"}
											</button>
											{((!finalAsset && epDetail.canonicalStage === "READY_FOR_AUDIO_AND_EDITING") || epDetail.canonicalStage === "REVISION_REQUIRED") && (
												<button
													type="button"
													className="vl-btn vl-btn-success"
													disabled={Boolean(busyAction) || Boolean(consoleData?.businessUnits?.mayurix?.activeAssemblyJobId)}
													onClick={() => handleRequestAssembly(epDetail.episodeId)}
												>
													{consoleData?.businessUnits?.mayurix?.activeAssemblyJobId
														? "Assembling..."
														: epDetail.canonicalStage === "REVISION_REQUIRED"
															? "Re-Assemble with Piper TTS"
															: "Assemble Episode"}
												</button>
											)}
										</div>
									</div>
								)}

								{/* Forward Queue Cards */}
								{backlog.map((item) => (
									<div key={item.backlog_id} className="vl-card vl-card-hover" style={{ display: "flex", flexDirection: "column", justifyContent: "space-between", gap: 10 }}>
										<div>
											<div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 8 }}>
												<span className="vl-kpi-label">{item.episode_id}</span>
												<span className={`vl-badge vl-badge-${humanizeStatus(item.status).tone}`}>
													{humanizeStatus(item.status).label}
												</span>
											</div>
											<h3 style={{ fontSize: 16, fontWeight: 700, marginBottom: 6 }}>{item.title}</h3>
											<p style={{ fontSize: 13, color: "var(--text-secondary)" }}>{item.synopsis}</p>
											{item.selection_rationale && (
												<p style={{ fontSize: 12, color: "var(--text-muted)", marginTop: 6 }}>
													<strong>COO Rationale:</strong> {item.selection_rationale}
												</p>
											)}
										</div>
										<div style={{ fontSize: 12.5, color: "var(--text-muted)", borderTop: "1px solid var(--border)", paddingTop: 10 }}>
											{item.genre} · Est. {formatMyr(item.estimated_cost_sen)}
										</div>
									</div>
								))}
							</div>

							{(consoleData?.distributionPackages || []).length > 0 && (
								<div className="vl-card">
									<div className="vl-card-title" style={{ marginBottom: 10 }}>Prepared Distribution Packages (Manual Handoff)</div>
									<div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
										{(consoleData.distributionPackages || []).map((pkg: any) => (
											<div key={pkg.id} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 8, padding: "10px 12px", background: "var(--surface-muted)", borderRadius: 8 }}>
												<div style={{ fontSize: 13 }}>
													<strong>{pkg.content_id}</strong> · <code>{pkg.id}</code> · {pkg.target_channel_type} ({pkg.status})
												</div>
												<button
													type="button"
													className="vl-btn vl-btn-secondary"
													style={{ minHeight: 32, padding: "4px 10px", fontSize: 12 }}
													disabled={Boolean(busyAction)}
													onClick={() => handleDryRunPublishCheck(pkg.id)}
												>
													Test Blocked Publish (Dry-Run)
												</button>
											</div>
										))}
									</div>
								</div>
							)}
						</div>
					)}

					{/* 3. SKANDORA PAGE */}
					{activeTab === "skandora" && (
						<div className="vl-card" style={{ maxWidth: 760 }}>
							<div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 12 }}>
								<div>
									<h1 style={{ fontSize: 20, fontWeight: 800 }}>Skandora Picks</h1>
									<p style={{ fontSize: 13.5, color: "var(--text-secondary)" }}>Affiliate Commerce & Product Reviews</p>
								</div>
								<span className={`vl-badge vl-badge-${skandoraState.verifiedCount > 0 ? "green" : "amber"}`}>
									{skandoraState.verifiedCount > 0
										? `${skandoraState.verifiedCount} Verified Ready`
										: skandoraState.pendingCount > 0
											? `${skandoraState.pendingCount} Pending Verification`
											: "Waiting for product"}
								</span>
							</div>
							<p style={{ fontSize: 14, color: "var(--text-secondary)", marginBottom: 16 }}>
								Skandora needs a real product to get started. Provide a Shopee Malaysia or Lazada Malaysia product URL, visible price, and your affiliate link. Submissions are saved as pending verification and never auto-verified.
							</p>
							<div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
								<div className="vl-grid-2">
									<div>
										<label htmlFor="skandora-name" style={{ fontSize: 12.5, fontWeight: 600, display: "block", marginBottom: 4 }}>Product Name (Optional)</label>
										<input id="skandora-name" className="vl-input" placeholder="e.g. UGREEN Nexode 65W Charger" value={skandoraName} onChange={(e) => setSkandoraName(e.target.value)} />
									</div>
									<div>
										<label htmlFor="skandora-url" style={{ fontSize: 12.5, fontWeight: 600, display: "block", marginBottom: 4 }}>Product URL (Shopee MY / Lazada MY)</label>
										<input id="skandora-url" className="vl-input" placeholder="https://shopee.com.my/..." value={skandoraUrl} onChange={(e) => setSkandoraUrl(e.target.value)} />
									</div>
								</div>
								<div className="vl-grid-2">
									<div>
										<label htmlFor="skandora-price" style={{ fontSize: 12.5, fontWeight: 600, display: "block", marginBottom: 4 }}>Visible Price (MYR)</label>
										<input id="skandora-price" className="vl-input" placeholder="e.g. 59.90" value={skandoraPrice} onChange={(e) => setSkandoraPrice(e.target.value)} />
									</div>
									<div>
										<label htmlFor="skandora-aff" style={{ fontSize: 12.5, fontWeight: 600, display: "block", marginBottom: 4 }}>Your Affiliate Link / SubID</label>
										<input id="skandora-aff" className="vl-input" placeholder="https://s.shopee.com.my/..." value={skandoraAffLink} onChange={(e) => setSkandoraAffLink(e.target.value)} />
									</div>
								</div>
								<div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
									<button
										type="button"
										className="vl-btn vl-btn-primary"
										disabled={Boolean(busyAction)}
										onClick={handleSaveSkandoraProduct}
									>
										{busyAction === "SKANDORA_SAVE" ? "Saving..." : "Save Product Input"}
									</button>
									<button
										type="button"
										className="vl-btn vl-btn-secondary"
										disabled={Boolean(busyAction)}
										onClick={handleDiscoverSkandora}
									>
										{busyAction === "SKANDORA_DISCOVER" ? "Discovering..." : "Run Agent Discovery (Shopee & Lazada MY)"}
									</button>
								</div>
							</div>
							{skandoraState.dossiers && skandoraState.dossiers.length > 0 && (
								<div style={{ marginTop: 18, borderTop: "1px solid var(--border)", paddingTop: 14 }}>
									<div style={{ fontSize: 13, fontWeight: 700, marginBottom: 8 }}>Saved Skandora Product Dossiers</div>
									<div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
										{skandoraState.dossiers.map((d: any) => (
											<div key={d.id} style={{ display: "flex", flexDirection: "column", gap: 8, padding: "8px 10px", background: "var(--surface-muted)", borderRadius: 8, fontSize: 12.5 }}>
												<div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
													<div>
														<strong>{d.product_name}</strong> · {formatMyr(d.price_snapshot_myr_sen)} · Seller: {d.seller_ref}
														{d.listing_url && (
															<>
																{" · "}
																<a href={d.listing_url} target="_blank" rel="noreferrer" style={{ color: "var(--primary)", textDecoration: "underline" }}>
																	View Listing
																</a>
															</>
														)}
													</div>
													<div style={{ display: "flex", alignItems: "center", gap: 8 }}>
														<span className={`vl-badge vl-badge-${d.rights_status === "verified" ? "green" : d.rights_status === "rejected" ? "red" : "amber"}`}>
															{String(d.rights_status || "pending").toUpperCase()}
														</span>
														{d.rights_status === "pending" && (
															<button
																type="button"
																className="vl-btn vl-btn-secondary"
																style={{ minHeight: 28, padding: "4px 10px", fontSize: 12 }}
																onClick={() => setVerifyDossierId(verifyDossierId === d.id ? null : d.id)}
															>
																{verifyDossierId === d.id ? "Cancel" : "Verify Evidence"}
															</button>
														)}
														{d.rights_status === "verified" && (
															<button
																type="button"
																className="vl-btn vl-btn-primary"
																style={{ minHeight: 28, padding: "4px 10px", fontSize: 12 }}
																disabled={Boolean(busyAction)}
																onClick={() => handleProduceSkandora(d.id)}
															>
																Produce Campaign
															</button>
														)}
													</div>
												</div>
												{verifyDossierId === d.id && (
													<div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8, paddingTop: 6, borderTop: "1px solid var(--border)" }}>
														<input className="vl-input" placeholder="Verified Seller Name" value={verifyForm.sellerRef} onChange={(e) => setVerifyForm({ ...verifyForm, sellerRef: e.target.value })} />
														<input className="vl-input" placeholder="Commission (bps, e.g. 500 = 5%)" value={verifyForm.commissionBps} onChange={(e) => setVerifyForm({ ...verifyForm, commissionBps: e.target.value })} />
														<input className="vl-input" placeholder="Verified Claims (; separated)" value={verifyForm.claims} onChange={(e) => setVerifyForm({ ...verifyForm, claims: e.target.value })} />
														<input className="vl-input" placeholder="Your Affiliate Link (if not yet linked)" value={verifyForm.affiliateUrl} onChange={(e) => setVerifyForm({ ...verifyForm, affiliateUrl: e.target.value })} />
														<button type="button" className="vl-btn vl-btn-success" disabled={Boolean(busyAction)} onClick={() => handleVerifySkandora(d.id)}>
															Confirm Evidence &amp; Verify
														</button>
													</div>
												)}
											</div>
										))}
									</div>
								</div>
							)}
						</div>
					)}

					{/* 4. TEAM PAGE (15-Agent Company) */}
					{activeTab === "team" && (
						<div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
							<div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 10 }}>
								<div>
									<h1 style={{ fontSize: 20, fontWeight: 800 }}>AI Team ({workforce.length || 15} Agents)</h1>
									<p style={{ fontSize: 13.5, color: "var(--text-secondary)" }}>Click any team member to inspect role details and recent activity.</p>
								</div>
								<div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
									{["ALL", ...Array.from(new Set(workforce.map((a) => String(a.department))))].map((dept) => (
										<button
											key={dept}
											type="button"
											className={`vl-btn ${teamDeptFilter === dept ? "vl-btn-primary" : "vl-btn-secondary"}`}
											style={{ minHeight: 32, padding: "4px 10px", fontSize: 12 }}
											onClick={() => setTeamDeptFilter(dept)}
										>
											{dept === "ALL" ? "All (15)" : dept}
										</button>
									))}
								</div>
							</div>
							<div className="vl-grid-3">
								{workforce
									.filter((ag) => teamDeptFilter === "ALL" || String(ag.department) === teamDeptFilter)
									.map((ag) => {
									const isBusy = ag.currentAssignment && ag.currentAssignment !== "Standby";
									const isIndependentAssurance = ag.agent_id === "AG-QA-001" || ag.agent_id === "AG-AUD-001";
									return (
										<button
											key={ag.agent_id}
											type="button"
											onClick={() => setSelectedAgent(ag)}
											className="vl-card vl-card-hover"
											style={{ textAlign: "left", cursor: "pointer", display: "flex", flexDirection: "column", gap: 8 }}
										>
											<div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", width: "100%", gap: 6 }}>
												<span style={{ fontSize: 12, fontWeight: 700, color: "var(--primary)", textTransform: "uppercase" }}>{ag.department}</span>
												<div style={{ display: "flex", gap: 4 }}>
													{isIndependentAssurance && <span className="vl-badge vl-badge-amber">Independent</span>}
													<span className={`vl-badge vl-badge-${isBusy ? "indigo" : "slate"}`}>
														{isBusy ? "Active" : "Standby"}
													</span>
												</div>
											</div>
											<div style={{ fontSize: 16, fontWeight: 700, color: "var(--text)" }}>{ag.role_name}</div>
											<div style={{ fontSize: 13, color: "var(--text-secondary)" }}>
												{isBusy ? `Working on ${String(ag.currentAssignment).replace(/_/g, " ").toLowerCase()}` : "Ready for next assignment"}
											</div>
											<div style={{ fontSize: 12, color: "var(--text-muted)", marginTop: 4 }}>
												Recent: {ag.latestCompletedTask || "None yet"}
											</div>
										</button>
									);
								})}
							</div>
						</div>
					)}

					{/* 5. APPROVAL CENTER */}
					{activeTab === "approvals" && (
						<div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
							<div>
								<h1 style={{ fontSize: 20, fontWeight: 800 }}>Approval Center</h1>
								<p style={{ fontSize: 13.5, color: "var(--text-secondary)" }}>
									Review completed episodes and exception decisions requiring your authority.
								</p>
							</div>

							{approvals.length === 0 ? (
								<div className="vl-card">
									<div className="vl-card-title">Nothing awaiting your decision</div>
									<p style={{ fontSize: 13.5, color: "var(--text-secondary)" }}>
										Veloryn will notify you here when an episode is ready to watch or if a budget/exception decision is needed.
									</p>
								</div>
							) : (
								approvals.map((item) => (
									<div key={`${item.approvalType}-${item.episodeId}-${item.shotId}`} className="vl-card" style={{ display: "flex", flexDirection: "column", gap: 14 }}>
										<div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 8 }}>
											<div>
												<div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
													<span className="vl-badge vl-badge-amber">
														{item.approvalType === "EPISODE_FINAL_REVIEW" ? "Ready for Review" : "Decision Required"}
													</span>
													{item.assetClassification && (
														<span className={`vl-badge vl-badge-${item.assetClassification === "TEASER_COMPILATION" ? "amber" : "indigo"}`}>
															{item.assetClassification === "TEASER_COMPILATION" ? "Intro Teaser" : "Full Episode"}
														</span>
													)}
													{item.revisionVersion > 1 && (
														<span className="vl-badge vl-badge-indigo">Revision v{item.revisionVersion}</span>
													)}
												</div>
												<h2 style={{ fontSize: 18, fontWeight: 800, marginTop: 6 }}>
													{item.title || item.episodeId} {item.shotId && item.shotId !== "FINAL" ? `· ${item.shotId}` : "· Complete Review Package"}
												</h2>
											</div>
											<div style={{ textAlign: "right", fontSize: 13, color: "var(--text-secondary)" }}>
												<div>Total Cost: <strong>{formatMyr(item.estimatedCostMyrSen)}</strong></div>
												{item.technicalQaStatus && <div>Quality Check: <strong>{item.technicalQaStatus}</strong></div>}
											</div>
										</div>

										<div className="vl-grid-3" style={{ background: "var(--surface-muted)", borderRadius: 10, padding: 14, fontSize: 13 }}>
											<div>
												<div style={{ fontWeight: 700, marginBottom: 4 }}>What happened</div>
												<div style={{ color: "var(--text-secondary)" }}>{item.agentRecommendation}</div>
											</div>
											<div>
												<div style={{ fontWeight: 700, marginBottom: 4 }}>Why you need to decide</div>
												<div style={{ color: "var(--text-secondary)" }}>
													{item.approvalType === "EPISODE_FINAL_REVIEW"
														? "Final episode assembly and quality checks are complete; Founder sign-off is required before preparing distribution."
														: "Founder authorization is required before proceeding."}
												</div>
											</div>
											<div>
												<div style={{ fontWeight: 700, marginBottom: 4 }}>What happens if you approve</div>
												<div style={{ color: "var(--text-secondary)" }}>
													{item.approvalType === "EPISODE_FINAL_REVIEW"
														? "Distribution package is prepared for manual handoff (public auto-publishing remains disabled) and the next episode advances."
														: "The workflow proceeds within your approved budget."}
												</div>
											</div>
										</div>

										{item.revisionDiffSummary && (
											<div style={{ padding: "8px 12px", borderRadius: 8, background: "#FEF3C7", color: "#92400E", fontSize: 12.5 }}>
												<strong>Revision Changes:</strong> {item.revisionDiffSummary}
											</div>
										)}

										{item.finalQaDetails?.checks && (
											<div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
												{Object.entries(item.finalQaDetails.checks).map(([k, v]) => (
													<span key={k} className={`vl-badge vl-badge-${v ? "green" : "red"}`}>
														{k.replace(/([A-Z])/g, " $1")}: {v ? "PASS" : "FAIL"}
													</span>
												))}
											</div>
										)}

										<div style={{ display: "flex", gap: 16, flexWrap: "wrap", alignItems: "flex-start" }}>
											{item.videoAssetKey && (
												<video
													controls
													preload="metadata"
													style={{ width: "100%", maxWidth: 300, maxHeight: 420, borderRadius: 10, background: "#0F172A" }}
													src={`${API_BASE}/api/v1/media/assets/${encodeURIComponent(item.videoAssetKey)}`}
												>
													<track kind="captions" label="English" />
												</video>
											)}
											{Array.isArray(item.script) && item.script.length > 0 && (
												<div style={{ flex: 1, minWidth: 240, background: "var(--surface-muted)", borderRadius: 10, padding: 12, fontSize: 12.5 }}>
													<div style={{ fontWeight: 700, marginBottom: 6 }}>Script & Narration Lines</div>
													{item.script.map((sc: any, idx: number) => (
														<div key={String(sc.beatId || sc.scene || sc.narration || sc.dialogue || "line")} style={{ padding: "4px 0", borderBottom: "1px solid var(--border)" }}>
															<strong>Scene {sc.scene || idx + 1}:</strong> {sc.narration || sc.dialogue || JSON.stringify(sc)}
														</div>
													))}
												</div>
											)}
										</div>

										{item.approvalType === "EPISODE_FINAL_REVIEW" && (
											<div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
												<input
													className="vl-input"
													placeholder="Optional revision notes (only needed if requesting revision or rejecting)"
													value={revisionNotes}
													onChange={(e) => setRevisionNotes(e.target.value)}
												/>
												<div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
													<button
														type="button"
														className="vl-btn vl-btn-success"
														disabled={Boolean(busyAction)}
														onClick={() => handleEpisodeDecision(item.episodeId, "APPROVE_EPISODE")}
													>
														Approve Episode
													</button>
													<button
														type="button"
														className="vl-btn vl-btn-secondary"
														disabled={Boolean(busyAction)}
														onClick={() => handleEpisodeDecision(item.episodeId, "REQUEST_REVISION")}
													>
														Request Revision
													</button>
													<button
														type="button"
														className="vl-btn vl-btn-danger"
														disabled={Boolean(busyAction)}
														onClick={() => handleEpisodeDecision(item.episodeId, "REJECT_EPISODE")}
													>
														Reject Episode
													</button>
												</div>
											</div>
										)}
									</div>
								))
							)}
						</div>
					)}

					{/* 6. ANALYTICS PAGE */}
					{activeTab === "analytics" && (
						<div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
							<h1 style={{ fontSize: 20, fontWeight: 800 }}>Analytics & Strategy Feedback</h1>
							<div className="vl-grid-4">
								<div className="vl-card"><div className="vl-kpi-label">Published Snapshots</div><div className="vl-kpi-val">{analyticsData?.mayurix?.totalSnapshots ?? 0}</div></div>
								<div className="vl-card"><div className="vl-kpi-label">Total Views</div><div className="vl-kpi-val">{analyticsData?.mayurix?.totalViews ?? 0}</div></div>
								<div className="vl-card"><div className="vl-kpi-label">Avg Retention</div><div className="vl-kpi-val">{analyticsData?.mayurix?.avgRetentionPct ? `${Number(analyticsData.mayurix.avgRetentionPct).toFixed(1)}%` : "—"}</div></div>
								<div className="vl-card"><div className="vl-kpi-label">Affiliate Clicks</div><div className="vl-kpi-val">{analyticsData?.skandora?.totalClicks ?? 0}</div></div>
							</div>
							<div className="vl-card">
								<div className="vl-card-title">Analytics Feedback Loop Ready</div>
								<p style={{ fontSize: 13.5, color: "var(--text-secondary)" }}>
									No fabricated metrics are displayed. Once published content receives real performance data, Strategy & Trends and AI COO automatically adjust future episode topics and pacing.
								</p>
							</div>
						</div>
					)}

					{/* 7. FINANCE PAGE (Single Canonical Projection) */}
					{activeTab === "finance" && (
						<div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
							<h1 style={{ fontSize: 20, fontWeight: 800 }}>Finance & Provider Credit</h1>
							<div className="vl-grid-4">
								<div className="vl-card">
									<div className="vl-kpi-label">Capital Ceiling</div>
									<div className="vl-kpi-val">{formatMyr(finance.companyCapitalCeilingSen)}</div>
									<div style={{ fontSize: 12, color: "var(--text-muted)", marginTop: 4 }}>Unallocated: {formatMyr(finance.unallocatedCompanyCapitalSen)}</div>
								</div>
								<div className="vl-card">
									<div className="vl-kpi-label">Committed Provider Credit</div>
									<div className="vl-kpi-val">{formatMyr(finance.committedPrepaidMyrSen)}</div>
									<div style={{ fontSize: 12, color: "var(--text-muted)", marginTop: 4 }}>fal.ai Prepaid (No auto-renew)</div>
								</div>
								<div className="vl-card">
									<div className="vl-kpi-label">Used</div>
									<div className="vl-kpi-val">{formatMyr(finance.actualConsumedMyrSen)}</div>
									<div style={{ fontSize: 12, color: "var(--text-muted)", marginTop: 4 }}>Active holds: {formatMyr(finance.activeReservationsSen)}</div>
								</div>
								<div className="vl-card">
									<div className="vl-kpi-label">Provider Balance</div>
									<div className="vl-kpi-val" style={{ color: "var(--green)" }}>{formatMyr(finance.remainingProviderMyrSen)}</div>
									<div style={{ fontSize: 12, color: "var(--text-muted)", marginTop: 4 }}>Available for production</div>
								</div>
							</div>

							<div className="vl-card" style={{ maxWidth: 560 }}>
								<div className="vl-card-title" style={{ marginBottom: 10 }}>Budget Reservation Control</div>
								<form onSubmit={handleAtomicReservation} style={{ display: "flex", flexDirection: "column", gap: 10 }}>
									<select className="vl-select" value={resBu} onChange={(e) => setResBu(e.target.value)}>
										<option value="HQ">Veloryn Group HQ</option>
										<option value="MAYURIX">Mayurix Worlds</option>
										<option value="SKANDORA">Skandora Picks</option>
									</select>
									<input className="vl-input" value={resAllowance} onChange={(e) => setResAllowance(e.target.value)} placeholder="Allowance ID" />
									<input className="vl-input" type="number" value={resAmount} onChange={(e) => setResAmount(e.target.value)} placeholder="Amount in sen" />
									<button type="submit" className="vl-btn vl-btn-primary" disabled={Boolean(busyAction)}>
										Record Atomic Reservation
									</button>
								</form>
							</div>
						</div>
					)}

					{/* 8. SETTINGS PAGE (Operating Policy, Providers, System Health) */}
					{activeTab === "settings" && (
						<div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
							<div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
								<button type="button" className={`vl-btn ${settingsSubTab === "policy" ? "vl-btn-primary" : "vl-btn-secondary"}`} onClick={() => setSettingsSubTab("policy")}>
									Operating Policy
								</button>
								<button type="button" className={`vl-btn ${settingsSubTab === "providers" ? "vl-btn-primary" : "vl-btn-secondary"}`} onClick={() => setSettingsSubTab("providers")}>
									Providers & Safety
								</button>
								<button type="button" className={`vl-btn ${settingsSubTab === "health" ? "vl-btn-primary" : "vl-btn-secondary"}`} onClick={() => setSettingsSubTab("health")}>
									System Health {openIncidentsCount > 0 ? `(${openIncidentsCount})` : ""}
								</button>
							</div>

							{settingsSubTab === "policy" && policyForm && (
								<div className="vl-card" style={{ maxWidth: 820 }}>
									<div style={{ marginBottom: 14 }}>
										<h2 style={{ fontSize: 18, fontWeight: 800 }}>Mayurix Operating Policy</h2>
										<p style={{ fontSize: 13, color: "var(--text-secondary)" }}>
											Episodes within these RM limits run autonomously via scheduled cron without per-shot approvals.
										</p>
									</div>
									<form onSubmit={handleSavePolicy} style={{ display: "flex", flexDirection: "column", gap: 14 }}>
										<label style={{ display: "flex", alignItems: "center", gap: 10, fontWeight: 700, fontSize: 14 }}>
											<input
												type="checkbox"
												checked={policyForm.autonomousEnabled}
												onChange={(e) => setPolicyForm({ ...policyForm, autonomousEnabled: e.target.checked })}
												style={{ width: 18, height: 18 }}
											/>
											Enable Mayurix Autonomous Production
										</label>
										<div className="vl-grid-3">
											<div>
												<label htmlFor="pol-ep-rm" style={{ fontSize: 12, fontWeight: 600 }}>Max Spend / Episode (RM)</label>
												<input id="pol-ep-rm" className="vl-input" type="number" step="0.50" min="1" value={(policyForm.maxSpendPerEpisodeSen / 100).toFixed(2)} onChange={(e) => setPolicyForm({ ...policyForm, maxSpendPerEpisodeSen: Math.round(Number(e.target.value || 0) * 100) })} />
											</div>
											<div>
												<label htmlFor="pol-day-rm" style={{ fontSize: 12, fontWeight: 600 }}>Max Spend / Day (RM)</label>
												<input id="pol-day-rm" className="vl-input" type="number" step="0.50" min="1" value={(policyForm.maxSpendPerDaySen / 100).toFixed(2)} onChange={(e) => setPolicyForm({ ...policyForm, maxSpendPerDaySen: Math.round(Number(e.target.value || 0) * 100) })} />
											</div>
											<div>
												<label htmlFor="pol-month-rm" style={{ fontSize: 12, fontWeight: 600 }}>Max Spend / Month (RM)</label>
												<input id="pol-month-rm" className="vl-input" type="number" step="1.00" min="1" value={(policyForm.maxSpendPerMonthSen / 100).toFixed(2)} onChange={(e) => setPolicyForm({ ...policyForm, maxSpendPerMonthSen: Math.round(Number(e.target.value || 0) * 100) })} />
											</div>
											<div>
												<label htmlFor="pol-conc" style={{ fontSize: 12, fontWeight: 600 }}>Max Concurrent Episodes</label>
												<input id="pol-conc" className="vl-input" type="number" min={1} max={5} value={policyForm.maxConcurrentEpisodes} onChange={(e) => setPolicyForm({ ...policyForm, maxConcurrentEpisodes: Number(e.target.value) })} />
											</div>
											<div>
												<label htmlFor="pol-retries" style={{ fontSize: 12, fontWeight: 600 }}>Max Auto Retries</label>
												<input id="pol-retries" className="vl-input" type="number" min={0} max={5} value={policyForm.maxAutomaticRetries} onChange={(e) => setPolicyForm({ ...policyForm, maxAutomaticRetries: Number(e.target.value) })} />
											</div>
											<div>
												<label htmlFor="pol-qa" style={{ fontSize: 12, fontWeight: 600 }}>Min QA Threshold (0.5–1.0)</label>
												<input id="pol-qa" className="vl-input" type="number" step="0.05" min={0.5} max={1} value={policyForm.minQaThreshold} onChange={(e) => setPolicyForm({ ...policyForm, minQaThreshold: Number(e.target.value) })} />
											</div>
										</div>
										<div>
											<button type="submit" className="vl-btn vl-btn-primary" disabled={Boolean(busyAction)}>
												Save Operating Policy
											</button>
										</div>
									</form>
									<details style={{ marginTop: 18, paddingTop: 12, borderTop: "1px solid var(--border)" }}>
										<summary style={{ fontSize: 12.5, fontWeight: 600, color: "var(--text-muted)", cursor: "pointer" }}>
											Advanced / Diagnostic Controls
										</summary>
										<div style={{ marginTop: 10, display: "flex", alignItems: "center", gap: 12 }}>
											<button type="button" className="vl-btn vl-btn-secondary" onClick={handleRunLoopTick} disabled={Boolean(busyAction)}>
												Run Loop Check
											</button>
											<span style={{ fontSize: 12, color: "var(--text-muted)" }}>
												Normal autonomous operation runs automatically via scheduled cron &amp; queue events.
											</span>
										</div>
									</details>
								</div>
							)}

							{settingsSubTab === "providers" && (
								<div className="vl-grid-2">
									<div className="vl-card">
										<div className="vl-card-title">Video Generation Provider</div>
										<p style={{ fontSize: 13.5, color: "var(--text-secondary)", marginBottom: 10 }}>
											fal.ai · {consoleData?.providerStatus?.fal?.displayName || "MiniMax H3 Max Turbo"}
										</p>
										<span className={`vl-badge vl-badge-${consoleData?.providerStatus?.fal?.status === "CONNECTED" ? "green" : "red"}`}>
											{consoleData?.providerStatus?.fal?.status === "CONNECTED" ? "Connected" : "Credential Required"}
										</span>
									</div>
									<div className="vl-card">
										<div className="vl-card-title">Emergency Kill Switch</div>
										<p style={{ fontSize: 13.5, color: "var(--text-secondary)", marginBottom: 12 }}>
											Immediately halt all autonomous production and background jobs.
										</p>
										<button
											type="button"
											className={`vl-btn ${consoleData?.killSwitchActive ? "vl-btn-success" : "vl-btn-danger"}`}
											onClick={() => handleToggleKillSwitch(!consoleData?.killSwitchActive)}
											disabled={Boolean(busyAction)}
										>
											{consoleData?.killSwitchActive ? "Resume Operations" : "Activate Emergency Stop"}
										</button>
									</div>

									<div className="vl-card">
										<div className="vl-card-title">YouTube Shorts Channel (OAuth PKCE)</div>
										<p style={{ fontSize: 13.5, color: "var(--text-secondary)", marginBottom: 10 }}>
											Connect Mayurix Worlds or Skandora Picks YouTube channels. Public upload remains gated by Founder approval &amp; PUBLISHING_ENABLED.
										</p>
										<div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center", marginBottom: 10 }}>
											<span className={`vl-badge vl-badge-${socialData?.youtube?.configured ? "green" : "amber"}`}>
												{socialData?.youtube?.configured ? "OAuth App Configured" : "Needs YOUTUBE_CLIENT_ID / SECRET"}
											</span>
											<span className="vl-badge vl-badge-slate">
												Connected: {(socialData?.accounts || []).filter((a: any) => a.platform === "youtube" && a.status === "ACTIVE").length}
											</span>
										</div>
										<div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
											{(["MAYURIX", "SKANDORA"] as const).map((bu) => (
												<button
													key={`yt-${bu}`}
													type="button"
													className="vl-btn vl-btn-ghost"
													disabled={Boolean(busyAction) || !socialData?.youtube?.configured}
													onClick={async () => {
														setBusyAction(`oauth-yt-${bu}`);
														setActionFeedback(null);
														try {
															const r = await fetch(`${API_BASE}/api/v1/g5/oauth/pkce/start`, {
																method: "POST",
																credentials: "include",
																headers: authHeaders({ "Content-Type": "application/json" }),
																body: JSON.stringify({ businessUnitId: bu, platform: "youtube", redirectUri: window.location.origin }),
															});
															const d = (await r.json()) as { authorizeUrl?: string; error?: string };
															if (r.ok && d.authorizeUrl) {
																window.open(d.authorizeUrl, "_blank", "noopener,noreferrer");
															} else {
																setActionFeedback({ tone: "red", text: d.error || "Unable to start YouTube OAuth" });
															}
														} finally {
															setBusyAction(null);
														}
													}}
												>
													Connect {bu === "MAYURIX" ? "Mayurix" : "Skandora"} YouTube
												</button>
											))}
										</div>
									</div>

									<div className="vl-card">
										<div className="vl-card-title">TikTok Channel (OAuth PKCE)</div>
										<p style={{ fontSize: 13.5, color: "var(--text-secondary)", marginBottom: 10 }}>
											Connect Mayurix Worlds or Skandora Picks TikTok accounts (inbox draft / upload). Publishing stays disabled until Founder enables it.
										</p>
										<div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center", marginBottom: 10 }}>
											<span className={`vl-badge vl-badge-${socialData?.tiktok?.configured ? "green" : "amber"}`}>
												{socialData?.tiktok?.configured ? "OAuth App Configured" : "Needs TIKTOK_CLIENT_KEY / SECRET"}
											</span>
											<span className="vl-badge vl-badge-slate">
												Connected: {(socialData?.accounts || []).filter((a: any) => a.platform === "tiktok" && a.status === "ACTIVE").length}
											</span>
										</div>
										<div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
											{(["MAYURIX", "SKANDORA"] as const).map((bu) => (
												<button
													key={`tt-${bu}`}
													type="button"
													className="vl-btn vl-btn-ghost"
													disabled={Boolean(busyAction) || !socialData?.tiktok?.configured}
													onClick={async () => {
														setBusyAction(`oauth-tt-${bu}`);
														setActionFeedback(null);
														try {
															const r = await fetch(`${API_BASE}/api/v1/g5/oauth/pkce/start`, {
																method: "POST",
																credentials: "include",
																headers: authHeaders({ "Content-Type": "application/json" }),
																body: JSON.stringify({ businessUnitId: bu, platform: "tiktok", redirectUri: window.location.origin }),
															});
															const d = (await r.json()) as { authorizeUrl?: string; error?: string };
															if (r.ok && d.authorizeUrl) {
																window.open(d.authorizeUrl, "_blank", "noopener,noreferrer");
															} else {
																setActionFeedback({ tone: "red", text: d.error || "Unable to start TikTok OAuth" });
															}
														} finally {
															setBusyAction(null);
														}
													}}
												>
													Connect {bu === "MAYURIX" ? "Mayurix" : "Skandora"} TikTok
												</button>
											))}
										</div>
									</div>
								</div>
							)}

							{settingsSubTab === "health" && (
								<div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
									<div className="vl-card">
										<div className="vl-card-title" style={{ marginBottom: 12 }}>Overall System Health</div>
										<div className="vl-grid-4">
											{Object.entries(diagnosticsData?.overallHealth || consoleData?.diagnosticsSummary?.overallHealth || {}).map(([k, v]) => (
												<div key={k} style={{ padding: 10, borderRadius: 8, background: "var(--surface-muted)", display: "flex", justifyContent: "space-between", alignItems: "center" }}>
													<span style={{ fontSize: 13, fontWeight: 600, textTransform: "capitalize" }}>{k.replace(/([A-Z])/g, " $1")}</span>
													<span className={`vl-badge vl-badge-${v === "Healthy" ? "green" : v === "Warning" ? "amber" : "red"}`}>{String(v)}</span>
												</div>
											))}
										</div>
									</div>

									<div className="vl-card">
										<div className="vl-card-title" style={{ marginBottom: 10 }}>Recent Incidents</div>
										{(diagnosticsData?.incidents || []).length === 0 ? (
											<p style={{ fontSize: 13, color: "var(--text-muted)" }}>No recorded incidents.</p>
										) : (
											(diagnosticsData?.incidents || []).map((inc: any) => (
												<div key={inc.incident_id} style={{ borderBottom: "1px solid var(--border)", padding: "10px 0" }}>
													<div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
														<div>
															<span className={`vl-badge vl-badge-${inc.severity === "ERROR" || inc.severity === "CRITICAL" ? "red" : "amber"}`} style={{ marginRight: 8 }}>
																{inc.severity}
															</span>
															<strong style={{ fontSize: 13.5 }}>{inc.friendly_summary}</strong>
														</div>
														<button
															type="button"
															className="vl-btn vl-btn-secondary"
															style={{ minHeight: 32, padding: "4px 10px", fontSize: 12 }}
															onClick={() => setExpandedIncidentId(expandedIncidentId === inc.incident_id ? null : inc.incident_id)}
														>
															{expandedIncidentId === inc.incident_id ? "Hide Details" : "Technical Details"}
														</button>
													</div>
													{expandedIncidentId === inc.incident_id && (
														<div style={{ marginTop: 8, padding: 10, borderRadius: 8, background: "var(--surface-muted)", fontSize: 12, fontFamily: "monospace", color: "var(--text-secondary)" }}>
															Job: {inc.job_id || "—"} | Agent: {inc.agent_id || "—"} | Queue: {inc.queue_name || "—"} | Provider: {inc.provider || "—"} | State: {inc.canonical_state || "—"} | Code: {inc.error_code || "—"} | Correlation: {inc.correlation_id || "—"}
															{inc.sanitized_error_message && <div style={{ marginTop: 4 }}>Message: {inc.sanitized_error_message}</div>}
														</div>
													)}
												</div>
											))
										)}
									</div>

									<div className="vl-card">
										<div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 8, marginBottom: 10 }}>
											<div className="vl-card-title">Diagnostic Logs</div>
											<div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
												<select className="vl-select" style={{ width: 130 }} value={diagFilter.severity} onChange={(e) => setDiagFilter({ ...diagFilter, severity: e.target.value })}>
													<option value="">All Levels</option>
													<option value="INFO">INFO</option>
													<option value="WARNING">WARNING</option>
													<option value="ERROR">ERROR</option>
												</select>
												<input className="vl-input" style={{ width: 160 }} placeholder="Episode ID" value={diagFilter.episodeId} onChange={(e) => setDiagFilter({ ...diagFilter, episodeId: e.target.value })} />
												<input className="vl-input" style={{ width: 140 }} placeholder="Agent ID" value={diagFilter.agentId} onChange={(e) => setDiagFilter({ ...diagFilter, agentId: e.target.value })} />
											</div>
										</div>
										<div style={{ maxHeight: 260, overflowY: "auto" }}>
											{(diagnosticsData?.logs || []).map((log: any) => (
												<div key={log.log_id} style={{ padding: "6px 0", borderBottom: "1px solid var(--border)", fontSize: 12.5 }}>
													<span style={{ color: "var(--text-muted)", marginRight: 8 }}>{String(log.timestamp_utc).slice(11, 19)}</span>
													<span className={`vl-badge vl-badge-${log.severity === "ERROR" ? "red" : log.severity === "WARNING" ? "amber" : "slate"}`} style={{ marginRight: 8 }}>{log.severity}</span>
													<strong>{log.event_name}</strong>: {log.message}
												</div>
											))}
										</div>
									</div>
								</div>
							)}
						</div>
					)}
				</>
			)}

			{/* Episode Detail Modal */}
			{episodeModalOpen && epDetail && (
				<div className="vl-modal-backdrop" role="dialog" aria-modal="true" aria-label={epDetail.title}>
					<div className="vl-modal">
						<div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 16 }}>
							<div>
								<div className="vl-kpi-label">{epDetail.episodeId}</div>
								<h2 style={{ fontSize: 20, fontWeight: 800 }}>{epDetail.title}</h2>
							</div>
							<button type="button" className="vl-btn vl-btn-secondary" onClick={() => setEpisodeModalOpen(false)}>
								Close
							</button>
						</div>

						{/* 11-Step Production Journey */}
						<div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginBottom: 18 }}>
							{EPISODE_JOURNEY_STEPS.map((step, i) => {
								const activeIdx = computeJourneyActiveIndex(epDetail.canonicalStage);
								const done = i < activeIdx || (i === activeIdx && epDetail.canonicalStage === "APPROVED_DISTRIBUTION_READY");
								const current = i === activeIdx && !done;
								return (
									<span key={step} className={`vl-badge vl-badge-${done ? "green" : current ? "indigo" : "slate"}`}>
										{step} {done ? "✓" : current ? "●" : "○"}
									</span>
								);
							})}
						</div>

						{finalAsset && (
							<div style={{ marginBottom: 18 }}>
								<video
									controls
									preload="metadata"
									style={{ width: "100%", maxWidth: 320, maxHeight: 420, borderRadius: 10, background: "#0F172A" }}
									src={`${API_BASE}/api/v1/media/assets/${encodeURIComponent(finalAsset.final_asset_key)}`}
								>
									<track kind="captions" label="English" />
								</video>
							</div>
						)}

						{/* Optional Expandable Production Details */}
						<div style={{ borderTop: "1px solid var(--border)", paddingTop: 14 }}>
							<button
								type="button"
								className="vl-btn vl-btn-secondary"
								onClick={() => setShowProductionDetails(!showProductionDetails)}
							>
								{showProductionDetails ? "Hide Production Details" : "Production Details (Shots, Hashes & Costs)"}
							</button>

							{showProductionDetails && (
								<div style={{ marginTop: 12, overflowX: "auto" }}>
									<table className="vl-table">
										<thead>
											<tr>
												<th>Shot</th>
												<th>Status</th>
												<th>Provider / Model</th>
												<th>Request ID</th>
												<th>Cost</th>
											</tr>
										</thead>
										<tbody>
											{(epDetail.shots || []).map((sh: any) => (
												<tr key={sh.shot_id}>
													<td><strong>{sh.shot_id}</strong></td>
													<td><span className={`vl-badge vl-badge-${humanizeStatus(sh.status).tone}`}>{sh.humanStatus || humanizeStatus(sh.status).label}</span></td>
													<td style={{ fontSize: 12 }}>{sh.provider_gateway} / {sh.model_id}</td>
													<td style={{ fontSize: 11.5, fontFamily: "monospace" }}>{sh.provider_request_id || "—"}</td>
													<td>{formatMyr(sh.actual_cost_sen || sh.estimated_cost_sen)}</td>
												</tr>
											))}
										</tbody>
									</table>
								</div>
							)}
						</div>
					</div>
				</div>
			)}

			{/* Team Member Technical Detail Modal */}
			{selectedAgent && (
				<div className="vl-modal-backdrop" role="dialog" aria-modal="true" aria-label={selectedAgent.role_name}>
					<div className="vl-modal" style={{ maxWidth: 520 }}>
						<div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 12 }}>
							<div>
								<div className="vl-kpi-label">{selectedAgent.department}</div>
								<h2 style={{ fontSize: 18, fontWeight: 800 }}>{selectedAgent.role_name}</h2>
							</div>
							<button type="button" className="vl-btn vl-btn-secondary" onClick={() => setSelectedAgent(null)}>
								Close
							</button>
						</div>
						<div style={{ fontSize: 13.5, color: "var(--text-secondary)", display: "flex", flexDirection: "column", gap: 8 }}>
							<div><strong>Internal ID:</strong> <code>{selectedAgent.agent_id}</code></div>
							<div><strong>Current Assignment:</strong> {selectedAgent.currentAssignment || "Standby"}</div>
							<div><strong>Latest Completed Work:</strong> {selectedAgent.latestCompletedTask || "None yet"}</div>
							<div><strong>Handoff Target:</strong> {selectedAgent.handoffTarget || "—"}</div>
							<div><strong>Model:</strong> <code>{selectedAgent.modelUsed || "—"}</code></div>
						</div>
					</div>
				</div>
			)}
		</div>
	);
}

export default App;
