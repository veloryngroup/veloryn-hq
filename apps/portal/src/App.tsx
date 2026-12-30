import type React from "react";
import {
	lazy,
	Suspense,
	useCallback,
	useEffect,
	useRef,
	useState,
} from "react";
import {
	formatMyr,
	humanizeStatus,
	type OperatingPolicy,
	resolvePortalApiConfig,
} from "./portalTypes";

const VirtualOffice3D = lazy(() => import("./VirtualOffice3D"));

const PORTAL_API_CONFIG = resolvePortalApiConfig();
const API_BASE = PORTAL_API_CONFIG.apiBase;

type DrawerId = "workforce" | "finance" | "channels" | "logs" | null;

const STUDIO_STAGE_STEPS = [
	"Researching",
	"Writing Dialogue",
	"Creating Visuals",
	"Filming Video",
	"Voices & Subtitles",
	"Ready for Founder",
];

function computeStudioStepIndex(canonicalStage: string): number {
	switch (canonicalStage) {
		case "CONCEPT_QUEUE":
			return 0;
		case "SCRIPT":
			return 1;
		case "PRODUCTION":
		case "WAITING_FOR_FOUNDER_RELEASE":
			return 2;
		case "QUEUED":
		case "PROVIDER_PROCESSING":
			return 3;
		case "READY_FOR_AUDIO_AND_EDITING":
		case "EDITING":
		case "FINAL_QA":
			return 4;
		case "EPISODE_READY_FOR_FOUNDER_REVIEW":
		case "FOUNDER_VISUAL_QA_REQUIRED":
		case "APPROVED_DISTRIBUTION_READY":
		case "APPROVED":
			return 5;
		default:
			return 2;
	}
}

const AGENT_FRIENDLY_NAMES: Record<string, string> = {
	"AG-COO-001": "AI COO (Operations)",
	"AG-STRAT-001": "Strategy & Trends",
	"AG-CREAT-001": "Creative Director",
	"AG-RES-001": "Story & Continuity",
	"AG-PROD-001": "Media Production",
	"AG-DIST-001": "Distribution & Growth",
	"AG-COMM-001": "Community & Audience",
	"AG-AFF-001": "Skandora Affiliate",
	"AG-FIN-001": "Finance & Risk",
	"AG-HR-001": "People & Culture",
	"AG-IT-001": "IT & Infrastructure",
	"AG-RND-001": "AI R&D Specialist",
	"AG-QA-001": "Quality & Compliance",
	"AG-BD-001": "Business Development",
	"AG-AUD-001": "Internal Audit",
};

function friendlyAgentName(agentId: unknown): string {
	const id = String(agentId || "").trim();
	return AGENT_FRIENDLY_NAMES[id] || (id ? id : "System");
}

function friendlyLogSummary(log: any): string {
	const event = String(log.event_name || log.canonical_state || "");
	const msg = String(log.message || log.friendly_summary || "").trim();
	if (event === "RND_MODEL_AND_FORMAT_REVIEW") {
		return "Scanned latest AI video/voice models and viral short-drama formats (RM0 spent).";
	}
	if (event === "SKANDORA_CANDIDATES_DISCOVERED") {
		return msg
			.replace("AG-AFF-001", "Skandora Affiliate")
			.replace("dossier(s)", "product(s)");
	}
	if (event === "WEEKLY_INTERNAL_AUDIT_PASS") {
		return "Weekly financial reconciliation passed within your RM200 capital ceiling.";
	}
	if (msg) return msg;
	return event
		.replace(/_/g, " ")
		.toLowerCase()
		.replace(/^\w/, (c) => c.toUpperCase());
}

function formatShortTime(ts: unknown): string {
	if (!ts) return "Just now";
	const d = new Date(String(ts));
	if (Number.isNaN(d.getTime())) return String(ts);
	return d.toLocaleString([], {
		month: "short",
		day: "numeric",
		hour: "2-digit",
		minute: "2-digit",
	});
}

export function App() {
	const [activeDrawer, setActiveDrawer] = useState<DrawerId>(null);
	const [viewMode, setViewMode] = useState<"2d" | "3d">("2d");

	const [authToken, setAuthToken] = useState<string>(
		() => sessionStorage.getItem("veloryn_auth_token") || "",
	);
	const [authState, setAuthState] = useState<{
		authenticated: boolean;
		actorId: string | null;
		role: string | null;
	}>({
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
	const [actionFeedback, setActionFeedback] = useState<{
		tone: "green" | "red" | "amber";
		text: string;
	} | null>(null);
	const [busyAction, setBusyAction] = useState<string | null>(null);

	const [episodeModalOpen, setEpisodeModalOpen] = useState(false);
	const [showProductionDetails, setShowProductionDetails] = useState(false);
	const [selectedAgent, setSelectedAgent] = useState<any>(null);
	const [teamDeptFilter, setTeamDeptFilter] = useState<string>("ALL");
	const [analyticsData, setAnalyticsData] = useState<any>(null);
	const [socialData, setSocialData] = useState<{
		youtube: any;
		tiktok: any;
		accounts: any[];
	} | null>(null);
	const [expandedIncidentId, setExpandedIncidentId] = useState<string | null>(
		null,
	);
	const [revisionNotes, setRevisionNotes] = useState("");
	const [diagFilter, setDiagFilter] = useState({
		severity: "",
		episodeId: "",
		agentId: "",
		search: "",
	});

	// Skandora product form
	const [skandoraUrl, setSkandoraUrl] = useState("");
	const [skandoraAffLink, setSkandoraAffLink] = useState("");
	const [skandoraPrice, setSkandoraPrice] = useState("");
	const [skandoraName, setSkandoraName] = useState("");
	const [verifyDossierId, setVerifyDossierId] = useState<string | null>(null);
	const [verifyForm, setVerifyForm] = useState({
		sellerRef: "",
		commissionBps: "500",
		claims: "",
		affiliateUrl: "",
	});

	// Atomic reservation form (Finance drawer)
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
				fetch(`${API_BASE}/api/v1/auth/session`, {
					credentials: "include",
					headers: authHeaders(),
				}).catch(() => null),
				fetch(`${API_BASE}/api/v1/founder/operating-console`, {
					credentials: "include",
					headers: authHeaders(),
				}).catch(() => null),
			]);
			if (sessRes?.ok) {
				const s = (await sessRes.json()) as {
					authenticated?: boolean;
					actorId?: string | null;
					role?: string | null;
				};
				setAuthState({
					authenticated: Boolean(s.authenticated),
					actorId: s.actorId || null,
					role: s.role || null,
				});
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
				const [diagRes, anRes, ytRes, ttRes, accRes] = await Promise.all([
					fetch(`${API_BASE}/api/v1/founder/diagnostics?${q.toString()}`, {
						credentials: "include",
						headers: authHeaders(),
					}).catch(() => null),
					fetch(`${API_BASE}/api/v1/g5/analytics/summary`, {
						credentials: "include",
						headers: authHeaders(),
					}).catch(() => null),
					fetch(`${API_BASE}/api/v1/g5/youtube/status`, {
						credentials: "include",
						headers: authHeaders(),
					}).catch(() => null),
					fetch(`${API_BASE}/api/v1/g5/tiktok/status`, {
						credentials: "include",
						headers: authHeaders(),
					}).catch(() => null),
					fetch(`${API_BASE}/api/v1/g5/social-accounts`, {
						credentials: "include",
						headers: authHeaders(),
					}).catch(() => null),
				]);
				if (diagRes?.ok) setDiagnosticsData(await diagRes.json());
				if (anRes?.ok) setAnalyticsData(await anRes.json());
				setSocialData({
					youtube: ytRes?.ok ? await ytRes.json() : null,
					tiktok: ttRes?.ok ? await ttRes.json() : null,
					accounts: accRes?.ok
						? ((await accRes.json()) as { socialAccounts?: any[] })
								.socialAccounts || []
						: [],
				});
			}
		} catch (e) {
			console.error("Refresh failed:", e);
		}
	}, [
		authHeaders,
		authToken,
		diagFilter.agentId,
		diagFilter.episodeId,
		diagFilter.severity,
	]);

	useEffect(() => {
		refreshAll();
	}, [refreshAll]);

	// Google OIDC initialization
	const handleGoogleCredential = useCallback(
		async (response: { credential?: string }) => {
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
				if (
					verifyRes.ok &&
					(data.authenticated || data.success) &&
					resolvedToken
				) {
					sessionStorage.setItem("veloryn_auth_token", resolvedToken);
					setAuthToken(resolvedToken);
					setAuthState({
						authenticated: true,
						actorId: resolvedActor,
						role: data.role || "founder",
					});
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
		},
		[],
	);

	useEffect(() => {
		if (authState.authenticated || !API_BASE) return;
		let cancelled = false;
		const renderGsiButton = (gg: any, nonce: string) => {
			if (!gg?.accounts?.id || !googleBtnRef.current || cancelled) return;
			gg.accounts.id.initialize({
				client_id:
					"1018500179469-7ooii7hq3fu2lkhi6vnah87vp3vooho4.apps.googleusercontent.com",
				callback: handleGoogleCredential,
				nonce,
			});
			googleBtnRef.current.innerHTML = "";
			gg.accounts.id.renderButton(googleBtnRef.current, {
				theme: "outline",
				size: "large",
				width: 260,
			});
			setGsiReady(true);
		};
		const initGsi = async () => {
			try {
				const nonceRes = await fetch(`${API_BASE}/api/v1/auth/nonce`, {
					credentials: "include",
				});
				const { nonce } = (await nonceRes.json()) as { nonce: string };
				if (cancelled || !nonce) return;
				const g = (window as any).google;
				if (!g?.accounts?.id) {
					if (
						!document.querySelector(
							'script[src*="accounts.google.com/gsi/client"]',
						)
					) {
						const s = document.createElement("script");
						s.src = "https://accounts.google.com/gsi/client";
						s.async = true;
						s.defer = true;
						s.onload = () => renderGsiButton((window as any).google, nonce);
						document.head.appendChild(s);
					}
				} else {
					renderGsiButton(g, nonce);
				}
			} catch (err) {
				if (!cancelled)
					setLoginStatus(
						`Sign-in unavailable: ${err instanceof Error ? err.message : String(err)}`,
					);
			}
		};
		initGsiRef.current = () => {
			setLoginStatus("Retrying Google Sign-In...");
			void initGsi();
		};
		void initGsi();
		const refreshTimer = window.setInterval(
			() => {
				if (!cancelled) void initGsi();
			},
			10 * 60 * 1000,
		);
		return () => {
			cancelled = true;
			window.clearInterval(refreshTimer);
		};
	}, [authState.authenticated, handleGoogleCredential]);

	const handleLogout = async () => {
		await fetch(`${API_BASE}/api/v1/auth/logout`, {
			method: "POST",
			credentials: "include",
			headers: authHeaders(),
		}).catch(() => null);
		sessionStorage.removeItem("veloryn_auth_token");
		setAuthToken("");
		setAuthState({ authenticated: false, actorId: null, role: null });
	};

	const handleEpisodeDecision = async (
		episodeId: string,
		decision: "APPROVE_EPISODE" | "REQUEST_REVISION" | "REJECT_EPISODE",
	) => {
		setBusyAction(`ep-${decision}`);
		setActionFeedback(null);
		try {
			const res = await fetch(
				`${API_BASE}/api/v1/founder/episodes/${encodeURIComponent(episodeId)}/decision`,
				{
					method: "POST",
					credentials: "include",
					headers: authHeaders({ "Content-Type": "application/json" }),
					body: JSON.stringify({ decision, notes: revisionNotes || undefined }),
				},
			);
			const data = (await res.json()) as {
				success?: boolean;
				error?: string;
				distributionPackageId?: string;
				assemblyJobId?: string;
			};
			if (res.ok && data.success) {
				setActionFeedback({
					tone: "green",
					text:
						decision === "APPROVE_EPISODE"
							? `${episodeId} approved. Distribution package ${data.distributionPackageId || ""} prepared.`
							: decision === "REQUEST_REVISION" && data.assemblyJobId
								? `${episodeId} revision started and sent back to the studio (${data.assemblyJobId}).`
								: `${episodeId} updated (${decision.toLowerCase().replace("_", " ")}).`,
				});
				setRevisionNotes("");
				await refreshAll();
			} else {
				setActionFeedback({
					tone: "red",
					text: data.error || "Episode decision failed",
				});
			}
		} finally {
			setBusyAction(null);
		}
	};

	const handleEscalationDecision = async (
		escalationId: string,
		decision: "APPROVE" | "REJECT",
	) => {
		setBusyAction(`esc-${escalationId}`);
		setActionFeedback(null);
		try {
			const res = await fetch(
				`${API_BASE}/api/v1/founder/escalations/${encodeURIComponent(escalationId)}/decision`,
				{
					method: "POST",
					credentials: "include",
					headers: authHeaders({ "Content-Type": "application/json" }),
					body: JSON.stringify({ decision }),
				},
			);
			const data = (await res.json()) as { success?: boolean; error?: string };
			if (res.ok && data.success) {
				setActionFeedback({
					tone: "green",
					text: `Proposal ${decision === "APPROVE" ? "approved" : "dismissed"}.`,
				});
				await refreshAll();
			} else {
				setActionFeedback({
					tone: "red",
					text: data.error || "Decision failed",
				});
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
				setActionFeedback({ tone: "green", text: "Operating Policy saved." });
				await refreshAll();
			} else {
				setActionFeedback({
					tone: "red",
					text: data.error || "Failed to save Operating Policy",
				});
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
			const data = (await res.json()) as {
				status?: string;
				message?: string;
				error?: string;
			};
			if (res.ok) {
				setActionFeedback({
					tone: "green",
					text: data.message || `Autonomous cycle: ${data.status}`,
				});
				await refreshAll();
			} else {
				setActionFeedback({
					tone: "red",
					text: data.error || "Autonomous cycle failed",
				});
			}
		} finally {
			setBusyAction(null);
		}
	};

	const handleToggleKillSwitch = async (activate: boolean) => {
		setBusyAction("kill-switch");
		try {
			await fetch(
				`${API_BASE}/api/v1/system/${activate ? "kill-switch" : "emergency-reset"}`,
				{
					method: "POST",
					credentials: "include",
					headers: authHeaders({ "Content-Type": "application/json" }),
					body: JSON.stringify({
						reason: activate
							? "Founder emergency pause"
							: "Founder resumed operations",
					}),
				},
			);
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
				text:
					res.ok && d.success
						? "Atomic reservation recorded."
						: d.error || "Reservation failed",
			});
			await refreshAll();
		} finally {
			setBusyAction(null);
		}
	};

	const handleSaveSkandoraProduct = async () => {
		if (
			!skandoraUrl.trim() ||
			!skandoraPrice.trim() ||
			!skandoraAffLink.trim()
		) {
			setActionFeedback({
				tone: "red",
				text: "Enter Product URL, Visible Price (MYR), and Affiliate Link before saving.",
			});
			return;
		}
		setBusyAction("SKANDORA_SAVE");
		setActionFeedback(null);
		try {
			const res = await fetch(
				`${API_BASE}/api/v1/founder/skandora/product-input`,
				{
					method: "POST",
					credentials: "include",
					headers: authHeaders({ "Content-Type": "application/json" }),
					body: JSON.stringify({
						listingUrl: skandoraUrl.trim(),
						priceMyr: skandoraPrice.trim(),
						affiliateLink: skandoraAffLink.trim(),
						productName: skandoraName.trim() || undefined,
					}),
				},
			);
			const data = (await res.json()) as {
				success?: boolean;
				dossierId?: string;
				error?: string;
			};
			if (res.ok && data.success) {
				setActionFeedback({
					tone: "green",
					text: `Saved Skandora product ${data.dossierId}. Verify seller & claims to start micro-drama production.`,
				});
				setSkandoraUrl("");
				setSkandoraPrice("");
				setSkandoraAffLink("");
				setSkandoraName("");
				await refreshAll();
			} else {
				setActionFeedback({
					tone: "red",
					text: data.error || "Failed to save Skandora product input.",
				});
			}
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
			const data = (await res.json()) as {
				status?: string;
				discoveredCount?: number;
				insertedCount?: number;
			};
			if (res.ok && data.status === "DISCOVERY_COMPLETE") {
				setActionFeedback({
					tone: "green",
					text: `Found ${data.discoveredCount || 0} Shopee/Lazada MY product listing(s) (${data.insertedCount || 0} new awaiting your affiliate link).`,
				});
				await refreshAll();
			} else {
				setActionFeedback({
					tone: "amber",
					text: `Skandora discovery status: ${data.status || "unavailable"}`,
				});
			}
		} finally {
			setBusyAction(null);
		}
	};

	const handleVerifySkandora = async (dossierId: string) => {
		if (!verifyForm.sellerRef.trim() || !verifyForm.claims.trim()) {
			setActionFeedback({
				tone: "red",
				text: "Enter verified seller name and at least one verified product claim.",
			});
			return;
		}
		setBusyAction(`SKANDORA_VERIFY_${dossierId}`);
		setActionFeedback(null);
		try {
			const linked = (skandoraState.affiliateLinks || []).find(
				(l: any) => String(l.product_dossier_id) === dossierId,
			);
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
				const linkData = (await linkRes.json()) as {
					affiliateLinkId?: string;
					id?: string;
				};
				affiliateLinkId = String(linkData.affiliateLinkId || linkData.id || "");
			}
			const res = await fetch(
				`${API_BASE}/api/v1/founder/skandora/dossiers/${encodeURIComponent(dossierId)}/verify`,
				{
					method: "POST",
					credentials: "include",
					headers: authHeaders({ "Content-Type": "application/json" }),
					body: JSON.stringify({
						sellerRef: verifyForm.sellerRef.trim(),
						stockAvailable: true,
						commissionRateBps: Number(verifyForm.commissionBps || 500),
						claims: verifyForm.claims
							.split(";")
							.map((s) => s.trim())
							.filter(Boolean),
						affiliateLinkId,
					}),
				},
			);
			const data = (await res.json()) as { success?: boolean; error?: string };
			if (res.ok && data.success) {
				setActionFeedback({
					tone: "green",
					text: `Product ${dossierId} verified! Click Produce Video to create its micro-drama.`,
				});
				setVerifyDossierId(null);
				await refreshAll();
			} else {
				setActionFeedback({
					tone: "red",
					text: data.error || "Verification failed; product remains pending.",
				});
			}
		} finally {
			setBusyAction(null);
		}
	};

	const handleProduceSkandora = async (dossierId: string) => {
		setBusyAction(`SKANDORA_PROD_${dossierId}`);
		setActionFeedback(null);
		try {
			const res = await fetch(
				`${API_BASE}/api/v1/founder/skandora/dossiers/${encodeURIComponent(dossierId)}/produce`,
				{
					method: "POST",
					credentials: "include",
					headers: authHeaders({ "Content-Type": "application/json" }),
				},
			);
			const data = (await res.json()) as {
				success?: boolean;
				campaignId?: string;
				error?: string;
			};
			if (res.ok && data.success) {
				setActionFeedback({
					tone: "green",
					text: `Shoppable micro-drama ${data.campaignId} queued for voice & video production.`,
				});
				await refreshAll();
			} else {
				setActionFeedback({
					tone: "red",
					text: data.error || "Cannot produce unverified product.",
				});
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
				body: JSON.stringify({
					distributionPackageId: packageId,
					dryRun: true,
				}),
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

	if (PORTAL_API_CONFIG.error) {
		return (
			<div className="vl-shell">
				<div
					className="vl-card"
					style={{ borderColor: "#FECACA", background: "#FEF2F2" }}
				>
					<h2 style={{ color: "#991B1B", marginBottom: 8 }}>
						Portal Configuration Required
					</h2>
					<p style={{ color: "#7F1D1D", fontSize: 14 }}>
						{PORTAL_API_CONFIG.error}
					</p>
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
		whatVelorynIsDoing: authState.authenticated
			? "Loading live Veloryn state..."
			: "Sign in as Founder to view live operations.",
		blockers: [],
		nextAction: "",
	};
	const mayurix = consoleData?.businessUnits?.mayurix || {};
	const epDetail = consoleData?.episodeDetail || null;
	const finalAsset = epDetail?.finalAsset || null;
	const approvals: any[] = consoleData?.approvalInbox || [];
	const workforce: any[] = consoleData?.workforceActivity || [];
	const backlog: any[] = consoleData?.backlog || [];
	const skandoraState = consoleData?.skandora || {
		dossiers: [],
		affiliateLinks: [],
		verifiedCount: 0,
		pendingCount: 0,
		rejectedCount: 0,
	};
	const openIncidentsCount =
		consoleData?.diagnosticsSummary?.openIncidentCount || 0;

	const workingCount = workforce.filter((a) =>
		["RUNNING", "ASSIGNED"].includes(String(a.taskStatus || "")),
	).length;
	const standbyCount = Math.max(0, workforce.length - workingCount);

	const companyStatusTone =
		pulse.companyStatus === "Paused"
			? "red"
			: pulse.companyStatus === "Attention Required"
				? "amber"
				: "green";

	const videoReviewItems = approvals.filter(
		(a) =>
			a.approvalType === "EPISODE_FINAL_REVIEW" || a.type === "EPISODE_REVIEW",
	);
	const proposalItems = approvals.filter(
		(a) =>
			a.approvalType !== "EPISODE_FINAL_REVIEW" && a.type !== "EPISODE_REVIEW",
	);
	const pendingDossiers = (skandoraState.dossiers || []).filter(
		(d: any) => String(d.rights_status) === "pending",
	);
	const verifiedDossiers = (skandoraState.dossiers || []).filter(
		(d: any) => String(d.rights_status) === "verified",
	);
	const totalActionItems =
		videoReviewItems.length + proposalItems.length + pendingDossiers.length;

	const rawLogs: any[] = diagnosticsData?.logs || [];
	const rawIncidents: any[] = diagnosticsData?.incidents || [];
	const filteredLogs = rawLogs.filter((l) => {
		const q = diagFilter.search.trim().toLowerCase();
		if (!q) return true;
		return (
			String(l.message || "")
				.toLowerCase()
				.includes(q) ||
			String(l.event_name || "")
				.toLowerCase()
				.includes(q) ||
			String(l.agent_id || "")
				.toLowerCase()
				.includes(q) ||
			String(l.episode_id || "")
				.toLowerCase()
				.includes(q)
		);
	});

	const dailyActivityFeed = [
		...rawLogs.slice(0, 12).map((l) => ({
			id: `log-${l.log_id}`,
			time: formatShortTime(l.timestamp_utc),
			agent: friendlyAgentName(l.agent_id),
			text: friendlyLogSummary(l),
			tone:
				l.severity === "ERROR" || l.severity === "CRITICAL"
					? "red"
					: l.severity === "WARN"
						? "amber"
						: "green",
		})),
	];

	if (viewMode === "3d") {
		return (
			<div style={{ minHeight: "100vh", background: "#0F172A" }}>
				<div
					style={{
						padding: "12px 20px",
						display: "flex",
						justifyContent: "space-between",
						alignItems: "center",
						background: "#FFFFFF",
						borderBottom: "1px solid #E2E8F0",
					}}
				>
					<div className="vl-brand">
						<div className="vl-logo">V</div>
						<div>
							<div className="vl-brand-title">
								Veloryn Group — 3D Virtual HQ
							</div>
							<div className="vl-brand-sub">
								Visual office view (frozen enhancement)
							</div>
						</div>
					</div>
					<button
						type="button"
						className="vl-btn vl-btn-primary"
						onClick={() => setViewMode("2d")}
					>
						Return to Executive Command Center
					</button>
				</div>
				<Suspense
					fallback={
						<div style={{ padding: 40, color: "#FFFFFF" }}>
							Loading 3D Office...
						</div>
					}
				>
					<VirtualOffice3D onExit3D={() => setViewMode("2d")} />
				</Suspense>
			</div>
		);
	}

	return (
		<div className="vl-shell">
			{/* Top Executive Strip */}
			<header className="vl-topbar">
				<div className="vl-brand">
					<div className="vl-logo">V</div>
					<div>
						<div className="vl-brand-title">Veloryn Group</div>
						<div className="vl-brand-sub">
							Executive Command Center · Human-led, AI-operated
						</div>
					</div>
				</div>

				<div
					style={{
						display: "flex",
						gap: 8,
						alignItems: "center",
						flexWrap: "wrap",
					}}
				>
					<span className={`vl-badge vl-badge-${companyStatusTone}`}>
						● {pulse.companyStatus || "Healthy"}
					</span>
					<span className="vl-badge vl-badge-slate">
						{consoleData?.publishingEnabled
							? "Publishing: Live"
							: "Publishing: Safe Mode"}
					</span>
					<span className="vl-badge vl-badge-indigo">
						Capital Left:{" "}
						{formatMyr(
							finance.unallocatedCompanyCapitalSen +
								finance.remainingProviderMyrSen,
						)}{" "}
						/ RM 200
					</span>
					{authState.authenticated && (
						<>
							<button
								type="button"
								className="vl-btn vl-btn-secondary"
								onClick={() => setActiveDrawer("workforce")}
							>
								Workforce ({workforce.length || 15})
							</button>
							<button
								type="button"
								className="vl-btn vl-btn-secondary"
								onClick={() => setActiveDrawer("finance")}
							>
								Finance &amp; Limits
							</button>
							<button
								type="button"
								className="vl-btn vl-btn-secondary"
								onClick={() => setActiveDrawer("channels")}
							>
								Channels &amp; Skandora
							</button>
							<button
								type="button"
								className="vl-btn vl-btn-secondary"
								onClick={() => setActiveDrawer("logs")}
							>
								Logs{" "}
								{openIncidentsCount > 0 && (
									<span className="vl-nav-pill">{openIncidentsCount}</span>
								)}
							</button>
							<button
								type="button"
								className={`vl-btn ${consoleData?.killSwitchActive ? "vl-btn-success" : "vl-btn-danger"}`}
								onClick={() =>
									handleToggleKillSwitch(!consoleData?.killSwitchActive)
								}
								disabled={Boolean(busyAction)}
							>
								{consoleData?.killSwitchActive ? "Resume" : "Emergency Stop"}
							</button>
						</>
					)}
					<button
						type="button"
						className="vl-btn vl-btn-secondary"
						onClick={() => setViewMode("3d")}
					>
						3D HQ
					</button>
					<button
						type="button"
						className="vl-btn vl-btn-secondary"
						onClick={refreshAll}
					>
						Refresh
					</button>
					{authState.authenticated && (
						<button
							type="button"
							className="vl-btn vl-btn-secondary"
							onClick={handleLogout}
						>
							Sign Out
						</button>
					)}
				</div>
			</header>

			{actionFeedback && (
				<div
					className="vl-card"
					style={{
						marginBottom: 16,
						borderColor:
							actionFeedback.tone === "green"
								? "#A7F3D0"
								: actionFeedback.tone === "red"
									? "#FECACA"
									: "#FDE68A",
						background:
							actionFeedback.tone === "green"
								? "#ECFDF5"
								: actionFeedback.tone === "red"
									? "#FEF2F2"
									: "#FFFBEB",
						display: "flex",
						justifyContent: "space-between",
						alignItems: "center",
						gap: 12,
					}}
				>
					<span style={{ fontSize: 13.5, fontWeight: 600 }}>
						{actionFeedback.text}
					</span>
					<button
						type="button"
						className="vl-btn vl-btn-secondary"
						style={{ minHeight: 32, padding: "4px 10px" }}
						onClick={() => setActionFeedback(null)}
					>
						Dismiss
					</button>
				</div>
			)}

			{!authState.authenticated ? (
				<div
					className="vl-card"
					style={{
						maxWidth: 460,
						margin: "48px auto",
						textAlign: "center",
						padding: 32,
					}}
				>
					<div
						className="vl-logo"
						style={{
							margin: "0 auto 14px",
							width: 48,
							height: 48,
							fontSize: 20,
						}}
					>
						V
					</div>
					<h2 style={{ fontSize: 20, fontWeight: 800, marginBottom: 8 }}>
						Founder Sign-In Required
					</h2>
					<p
						style={{
							fontSize: 14,
							color: "var(--text-secondary)",
							marginBottom: 20,
						}}
					>
						Sign in with your authorized Founder Google account to run Mayurix
						Worlds, Skandora Picks, and executive approvals.
					</p>
					<div
						style={{
							display: "flex",
							justifyContent: "center",
							marginBottom: 12,
						}}
					>
						<div ref={googleBtnRef} />
					</div>
					{!gsiReady && !loginStatus && (
						<p style={{ fontSize: 12.5, color: "var(--text-muted)" }}>
							Loading Google Sign-In...
						</p>
					)}
					{loginStatus && (
						<div style={{ marginTop: 8 }}>
							<p style={{ fontSize: 13, color: "var(--red)" }}>{loginStatus}</p>
							<button
								type="button"
								className="vl-btn vl-btn-secondary"
								style={{ marginTop: 8 }}
								onClick={() => initGsiRef.current?.()}
							>
								Retry Sign-In
							</button>
						</div>
					)}
				</div>
			) : (
				<>
					{/* Executive KPI Strip */}
					<div className="vl-grid-4" style={{ marginBottom: 18 }}>
						<div className="vl-card">
							<div className="vl-kpi-label">Needs Your Decision</div>
							<div
								className="vl-kpi-val"
								style={{
									color: totalActionItems > 0 ? "var(--amber)" : "var(--green)",
								}}
							>
								{totalActionItems}
							</div>
							<div
								style={{
									fontSize: 12,
									color: "var(--text-muted)",
									marginTop: 4,
								}}
							>
								{videoReviewItems.length} video(s) · {pendingDossiers.length}{" "}
								product(s) · {proposalItems.length} proposal(s)
							</div>
						</div>
						<div className="vl-card">
							<div className="vl-kpi-label">Today's Studio Pulse</div>
							<div
								className="vl-kpi-val"
								style={{ fontSize: 18, marginTop: 8 }}
							>
								{epDetail ? epDetail.title : "Ready for Next Story"}
							</div>
							<div
								style={{
									fontSize: 12,
									color: "var(--text-muted)",
									marginTop: 4,
								}}
							>
								{epDetail
									? humanizeStatus(epDetail.currentStage).label
									: "Cron runs every 15 mins"}
							</div>
						</div>
						<div className="vl-card">
							<div className="vl-kpi-label">AI Workforce</div>
							<div className="vl-kpi-val">
								{workingCount > 0
									? `${workingCount} Active`
									: `${standbyCount || 15} Ready`}
							</div>
							<div
								style={{
									fontSize: 12,
									color: "var(--text-muted)",
									marginTop: 4,
								}}
							>
								15 specialized agents on 15-min heartbeat
							</div>
						</div>
						<div className="vl-card">
							<div className="vl-kpi-label">Provider Spend Used</div>
							<div className="vl-kpi-val">
								{formatMyr(finance.actualConsumedMyrSen)}
							</div>
							<div
								style={{
									fontSize: 12,
									color: "var(--text-muted)",
									marginTop: 4,
								}}
							>
								Remaining fal credit:{" "}
								{formatMyr(finance.remainingProviderMyrSen)}
							</div>
						</div>
					</div>

					{/* Single-Screen 3-Column Command Center */}
					<div className="vl-cmd-grid">
						{/* COLUMN 1: NEEDS YOUR DECISION */}
						<section
							style={{ display: "flex", flexDirection: "column", gap: 14 }}
						>
							<div
								style={{
									display: "flex",
									justifyContent: "space-between",
									alignItems: "center",
								}}
							>
								<h2 style={{ fontSize: 16, fontWeight: 800 }}>
									1. Needs Your Decision
								</h2>
								<span className="vl-badge vl-badge-amber">
									{totalActionItems} pending
								</span>
							</div>

							{totalActionItems === 0 && verifiedDossiers.length === 0 && (
								<div className="vl-card">
									<div className="vl-card-title">All caught up</div>
									<p style={{ fontSize: 13.5, color: "var(--text-secondary)" }}>
										No videos or proposals are waiting on you right now. Your
										agents will notify you here as soon as a new episode or
										Skandora pick is ready to watch.
									</p>
								</div>
							)}

							{/* Videos Ready to Watch & Approve */}
							{videoReviewItems.map((item) => {
								const epId = String(item.episodeId || item.id || "");
								const scriptRows: any[] = Array.isArray(item.script)
									? item.script
									: Array.isArray(epDetail?.script)
										? epDetail.script
										: [];
								const cacheBust = item.videoSha256
									? `?v=${encodeURIComponent(String(item.videoSha256).slice(0, 12))}`
									: "";
								const videoSrc = item.videoAssetKey
									? `${API_BASE}/api/v1/media/assets/${encodeURIComponent(String(item.videoAssetKey))}${cacheBust}`
									: finalAsset?.streamUrl
										? `${API_BASE}${finalAsset.streamUrl}${cacheBust}`
										: "";
								const posterSrc = item.thumbnailAssetKey
									? `${API_BASE}/api/v1/media/assets/${encodeURIComponent(String(item.thumbnailAssetKey))}${cacheBust}`
									: undefined;
								return (
									<div
										key={epId}
										className="vl-card"
										style={{ borderColor: "#FDE68A" }}
									>
										<div
											style={{
												display: "flex",
												justifyContent: "space-between",
												gap: 8,
												marginBottom: 8,
											}}
										>
											<div>
												<div
													style={{
														fontSize: 11.5,
														fontWeight: 700,
														color: "var(--primary)",
													}}
												>
													{epId} · READY TO WATCH
												</div>
												<div style={{ fontSize: 16, fontWeight: 800 }}>
													{item.title}
												</div>
											</div>
											<span className="vl-badge vl-badge-green">QA Passed</span>
										</div>

										{videoSrc && (
											<video
												key={videoSrc}
												controls
												poster={posterSrc}
												src={videoSrc}
												style={{
													width: "100%",
													maxHeight: 340,
													borderRadius: 10,
													background: "#0F172A",
													marginBottom: 8,
												}}
											>
												<track kind="captions" label="English" />
											</video>
										)}
										{posterSrc && (
											<div style={{ marginBottom: 10 }}>
												<a
													href={posterSrc}
													target="_blank"
													rel="noopener noreferrer"
													style={{ fontSize: 12, fontWeight: 600, color: "var(--primary)", textDecoration: "none" }}
												>
													Open Episode Poster Thumbnail ↗
												</a>
											</div>
										)}

										{scriptRows.length > 0 && (
											<div
												style={{
													background: "var(--surface-muted)",
													padding: 10,
													borderRadius: 8,
													marginBottom: 10,
													fontSize: 12.5,
												}}
											>
												<div style={{ fontWeight: 700, marginBottom: 4 }}>
													Dialogue &amp; Subtitles Preview
												</div>
												{scriptRows.slice(0, 4).map((s: any, idx: number) => (
													<div
														key={String(s.scene || s.beatId || s.spokenLine || s.narration || idx)}
														style={{
															color: "var(--text-secondary)",
															marginBottom: 2,
														}}
													>
														<strong>{s.speaker || `Scene ${idx + 1}`}:</strong>{" "}
														{s.spokenLine || s.narration}
													</div>
												))}
											</div>
										)}

										<div
											style={{
												fontSize: 12.5,
												color: "var(--text-muted)",
												marginBottom: 10,
											}}
										>
											{item.agentRecommendation || item.summary} · Cost:{" "}
											{formatMyr(item.estimatedCostMyrSen || item.costSen || 0)}
										</div>

										<textarea
											className="vl-input"
											rows={2}
											placeholder="Optional feedback in plain English (e.g., Make scene 2 more dramatic, change ending line...)"
											value={revisionNotes}
											onChange={(e) => setRevisionNotes(e.target.value)}
											style={{ marginBottom: 10, resize: "vertical" }}
										/>

										<div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
											<button
												type="button"
												className="vl-btn vl-btn-success"
												disabled={Boolean(busyAction)}
												onClick={() =>
													handleEpisodeDecision(epId, "APPROVE_EPISODE")
												}
											>
												Approve &amp; Prepare Publish
											</button>
											<button
												type="button"
												className="vl-btn vl-btn-secondary"
												disabled={Boolean(busyAction)}
												onClick={() =>
													handleEpisodeDecision(epId, "REQUEST_REVISION")
												}
											>
												Request Revision
											</button>
											<button
												type="button"
												className="vl-btn vl-btn-danger"
												disabled={Boolean(busyAction)}
												onClick={() =>
													handleEpisodeDecision(epId, "REJECT_EPISODE")
												}
											>
												Reject
											</button>
										</div>
									</div>
								);
							})}

							{/* Budget & R&D Proposals */}
							{proposalItems.map((item) => (
								<div key={item.id} className="vl-card">
									<div
										style={{
											display: "flex",
											justifyContent: "space-between",
											alignItems: "center",
											marginBottom: 6,
										}}
									>
										<span className="vl-badge vl-badge-indigo">
											{item.type === "RND_MODEL_EXPERIMENT"
												? "R&D Proposal"
												: "Escalation"}
										</span>
										<span style={{ fontSize: 12, color: "var(--text-muted)" }}>
											{item.id}
										</span>
									</div>
									<div className="vl-card-title">{item.title}</div>
									<p
										style={{
											fontSize: 13,
											color: "var(--text-secondary)",
											marginBottom: 10,
										}}
									>
										{item.summary}
									</p>
									<div style={{ display: "flex", gap: 8 }}>
										<button
											type="button"
											className="vl-btn vl-btn-primary"
											disabled={Boolean(busyAction)}
											onClick={() =>
												handleEscalationDecision(item.id, "APPROVE")
											}
										>
											Approve
										</button>
										<button
											type="button"
											className="vl-btn vl-btn-secondary"
											disabled={Boolean(busyAction)}
											onClick={() =>
												handleEscalationDecision(item.id, "REJECT")
											}
										>
											Dismiss
										</button>
									</div>
								</div>
							))}

							{/* Skandora Products Ready or Awaiting Affiliate Link */}
							{verifiedDossiers.map((d: any) => (
								<div
									key={d.id}
									className="vl-card"
									style={{ borderColor: "#A7F3D0" }}
								>
									<div
										style={{
											display: "flex",
											justifyContent: "space-between",
											alignItems: "center",
											marginBottom: 6,
										}}
									>
										<span className="vl-badge vl-badge-green">
											Skandora Verified
										</span>
										<span style={{ fontSize: 12, color: "var(--text-muted)" }}>
											{formatMyr(d.price_snapshot_myr_sen)}
										</span>
									</div>
									<div className="vl-card-title">{d.product_name}</div>
									<p
										style={{
											fontSize: 12.5,
											color: "var(--text-secondary)",
											marginBottom: 10,
										}}
									>
										Seller: {d.seller_ref} · Ready to turn into a 4-scene
										shoppable micro-drama.
									</p>
									<button
										type="button"
										className="vl-btn vl-btn-primary"
										disabled={Boolean(busyAction)}
										onClick={() => handleProduceSkandora(d.id)}
									>
										Produce Shoppable Video
									</button>
								</div>
							))}

							{pendingDossiers.map((d: any) => (
								<div key={d.id} className="vl-card">
									<div
										style={{
											display: "flex",
											justifyContent: "space-between",
											alignItems: "center",
											marginBottom: 6,
										}}
									>
										<span className="vl-badge vl-badge-amber">
											Skandora · Needs Affiliate Link
										</span>
										<a
											href={d.listing_url}
											target="_blank"
											rel="noopener noreferrer"
											style={{
												fontSize: 12.5,
												fontWeight: 600,
												color: "var(--primary)",
												textDecoration: "none",
											}}
										>
											Open Listing ↗
										</a>
									</div>
									<div className="vl-card-title">{d.product_name}</div>
									<p
										style={{
											fontSize: 12.5,
											color: "var(--text-muted)",
											marginBottom: 10,
										}}
									>
										How to verify: (1) Open listing &amp; copy link into
										Shopee/Lazada Affiliate Portal to confirm commission, (2)
										paste your short affiliate link &amp; 1–2 real product
										features below.
									</p>

									{verifyDossierId === d.id ? (
										<div style={{ display: "grid", gap: 8 }}>
											<input
												className="vl-input"
												placeholder="Verified Seller / Mall Name"
												value={verifyForm.sellerRef}
												onChange={(e) =>
													setVerifyForm({
														...verifyForm,
														sellerRef: e.target.value,
													})
												}
											/>
											<div className="vl-grid-2">
												<input
													className="vl-input"
													placeholder="Commission bps (e.g. 500 = 5%)"
													value={verifyForm.commissionBps}
													onChange={(e) =>
														setVerifyForm({
															...verifyForm,
															commissionBps: e.target.value,
														})
													}
												/>
												<input
													className="vl-input"
													placeholder="Affiliate Link (s.shopee.com.my/...)"
													value={verifyForm.affiliateUrl}
													onChange={(e) =>
														setVerifyForm({
															...verifyForm,
															affiliateUrl: e.target.value,
														})
													}
												/>
											</div>
											<input
												className="vl-input"
												placeholder="Real features separated by ; (e.g. 65W GaN; 3 ports)"
												value={verifyForm.claims}
												onChange={(e) =>
													setVerifyForm({
														...verifyForm,
														claims: e.target.value,
													})
												}
											/>
											<div style={{ display: "flex", gap: 8 }}>
												<button
													type="button"
													className="vl-btn vl-btn-success"
													disabled={Boolean(busyAction)}
													onClick={() => handleVerifySkandora(d.id)}
												>
													Confirm &amp; Verify
												</button>
												<button
													type="button"
													className="vl-btn vl-btn-secondary"
													onClick={() => setVerifyDossierId(null)}
												>
													Cancel
												</button>
											</div>
										</div>
									) : (
										<button
											type="button"
											className="vl-btn vl-btn-secondary"
											onClick={() => {
												setVerifyDossierId(d.id);
												setVerifyForm({
													sellerRef: "",
													commissionBps: "500",
													claims: "",
													affiliateUrl: "",
												});
											}}
										>
											Add Affiliate Link &amp; Verify
										</button>
									)}
								</div>
							))}
						</section>

						{/* COLUMN 2: LIVE PRODUCTION STUDIO */}
						<section
							style={{ display: "flex", flexDirection: "column", gap: 14 }}
						>
							<div
								style={{
									display: "flex",
									justifyContent: "space-between",
									alignItems: "center",
								}}
							>
								<h2 style={{ fontSize: 16, fontWeight: 800 }}>
									2. Live Production Studio
								</h2>
								<span className="vl-badge vl-badge-indigo">
									15-min Auto Cycle
								</span>
							</div>

							<div className="vl-card">
								<div
									style={{
										display: "flex",
										justifyContent: "space-between",
										alignItems: "center",
										gap: 8,
										marginBottom: 10,
									}}
								>
									<div>
										<div
											style={{
												fontSize: 12,
												color: "var(--text-muted)",
												fontWeight: 600,
											}}
										>
											COMPANY AUTONOMOUS LOOP
										</div>
										<div style={{ fontSize: 14, fontWeight: 700 }}>
											{pulse.whatVelorynIsDoing}
										</div>
									</div>
								</div>
								<div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
									<button
										type="button"
										className="vl-btn vl-btn-primary"
										disabled={Boolean(busyAction)}
										onClick={handleRunLoopTick}
									>
										{busyAction === "loop-tick"
											? "Running Cycle..."
											: "Run Autonomous Cycle Now"}
									</button>
									<button
										type="button"
										className="vl-btn vl-btn-secondary"
										disabled={Boolean(busyAction)}
										onClick={handleDiscoverSkandora}
									>
										{busyAction === "SKANDORA_DISCOVER"
											? "Searching..."
											: "Find Shopee/Lazada Products"}
									</button>
								</div>
							</div>

							{epDetail ? (
								<div className="vl-card">
									<div
										style={{
											display: "flex",
											justifyContent: "space-between",
											alignItems: "flex-start",
											gap: 8,
											marginBottom: 10,
										}}
									>
										<div>
											<div
												style={{
													fontSize: 11.5,
													fontWeight: 700,
													color: "var(--text-muted)",
												}}
											>
												{epDetail.episodeId}
											</div>
											<div style={{ fontSize: 16, fontWeight: 800 }}>
												{epDetail.title}
											</div>
										</div>
										<span
											className={`vl-badge vl-badge-${humanizeStatus(epDetail.canonicalStage || epDetail.currentStage).tone}`}
										>
											{humanizeStatus(epDetail.canonicalStage || epDetail.currentStage).label}
										</span>
									</div>

									{/* 6-Step Visual Progress */}
									{(() => {
										const stepIdx = computeStudioStepIndex(
											epDetail.canonicalStage || epDetail.currentStage,
										);
										const pct = Math.round(
											((stepIdx + 1) / STUDIO_STAGE_STEPS.length) * 100,
										);
										return (
											<div style={{ marginBottom: 12 }}>
												<div
													className="vl-progress-track"
													style={{ marginBottom: 8 }}
												>
													<div
														className="vl-progress-fill"
														style={{ width: `${pct}%` }}
													/>
												</div>
												<div
													style={{
														display: "flex",
														justifyContent: "space-between",
														flexWrap: "wrap",
														gap: 4,
													}}
												>
													{STUDIO_STAGE_STEPS.map((label, idx) => (
														<span
															key={label}
															style={{
																fontSize: 11,
																fontWeight: idx === stepIdx ? 700 : 500,
																color:
																	idx <= stepIdx
																		? "var(--primary)"
																		: "var(--text-muted)",
															}}
														>
															{idx < stepIdx
																? "✓ "
																: idx === stepIdx
																	? "● "
																	: ""}
															{label}
														</span>
													))}
												</div>
											</div>
										);
									})()}

									<div
										style={{
											fontSize: 13,
											color: "var(--text-secondary)",
											marginBottom: 12,
										}}
									>
										<strong>Latest step:</strong>{" "}
										{epDetail.lastCompletedActivity ||
											"Starting production pipeline"}
									</div>

									<button
										type="button"
										className="vl-btn vl-btn-secondary"
										onClick={() => setEpisodeModalOpen(true)}
									>
										Inspect Scenes &amp; Shots ({(epDetail.shots || []).length})
									</button>
								</div>
							) : (
								<div className="vl-card">
									<div className="vl-card-title">
										Mayurix Studio Standing By
									</div>
									<p style={{ fontSize: 13, color: "var(--text-secondary)" }}>
										Click <strong>Run Autonomous Cycle Now</strong> above (or
										wait for the next 15-minute cron) to generate a fresh
										multi-speaker, subtitled episode.
									</p>
								</div>
							)}

							{/* Story Backlog */}
							{backlog.length > 0 && (
								<div className="vl-card">
									<div className="vl-card-title" style={{ marginBottom: 8 }}>
										Upcoming Story Backlog ({backlog.length})
									</div>
									{backlog.slice(0, 4).map((b: any) => (
										<div
											key={b.episode_id}
											style={{
												display: "flex",
												justifyContent: "space-between",
												padding: "7px 0",
												borderBottom: "1px solid var(--border)",
												fontSize: 13,
											}}
										>
											<span style={{ fontWeight: 600 }}>{b.title}</span>
											<span className="vl-badge vl-badge-slate">
												{humanizeStatus(b.status).label}
											</span>
										</div>
									))}
								</div>
							)}

							{/* Distribution Packages Ready */}
							{(mayurix.distributionPackages || []).length > 0 && (
								<div className="vl-card">
									<div className="vl-card-title" style={{ marginBottom: 8 }}>
										Approved Publish Packages
									</div>
									{(mayurix.distributionPackages || []).map((pkg: any) => (
										<div
											key={pkg.id}
											style={{
												display: "flex",
												justifyContent: "space-between",
												alignItems: "center",
												gap: 8,
												padding: "8px 0",
												borderBottom: "1px solid var(--border)",
											}}
										>
											<div>
												<div style={{ fontSize: 13, fontWeight: 700 }}>
													{pkg.title || pkg.id}
												</div>
												<div
													style={{ fontSize: 12, color: "var(--text-muted)" }}
												>
													{pkg.content_id} · {pkg.status}
												</div>
											</div>
											<button
												type="button"
												className="vl-btn vl-btn-secondary"
												style={{ minHeight: 32, padding: "4px 10px" }}
												onClick={() => handleDryRunPublishCheck(pkg.id)}
											>
												Test Safe Publish
											</button>
										</div>
									))}
								</div>
							)}
						</section>

						{/* COLUMN 3: PLAIN-ENGLISH DAILY COMPANY LOG */}
						<section
							style={{ display: "flex", flexDirection: "column", gap: 14 }}
						>
							<div
								style={{
									display: "flex",
									justifyContent: "space-between",
									alignItems: "center",
								}}
							>
								<h2 style={{ fontSize: 16, fontWeight: 800 }}>
									3. What Your Agents Did Today
								</h2>
								<button
									type="button"
									className="vl-btn vl-btn-secondary"
									style={{ minHeight: 32, padding: "4px 10px", fontSize: 12 }}
									onClick={() => setActiveDrawer("logs")}
								>
									Full Technical Logs ↗
								</button>
							</div>

							<div className="vl-card">
								{dailyActivityFeed.length === 0 ? (
									<p style={{ fontSize: 13, color: "var(--text-muted)" }}>
										No activity logged yet today. Trigger an autonomous cycle or
										wait for the 15-minute heartbeat.
									</p>
								) : (
									<div>
										{dailyActivityFeed.map((ev) => (
											<div
												key={ev.id}
												className={`vl-timeline-item tone-${ev.tone}`}
											>
												<div
													style={{
														display: "flex",
														justifyContent: "space-between",
														gap: 8,
														fontSize: 12,
														marginBottom: 2,
													}}
												>
													<strong style={{ color: "var(--text)" }}>
														{ev.agent}
													</strong>
													<span style={{ color: "var(--text-muted)" }}>
														{ev.time}
													</span>
												</div>
												<p
													style={{
														fontSize: 13,
														color: "var(--text-secondary)",
													}}
												>
													{ev.text}
												</p>
											</div>
										))}
									</div>
								)}
							</div>
						</section>
					</div>
				</>
			)}

			{/* SLIDE-OVER DRAWERS */}
			{activeDrawer && (
				<div className="vl-drawer-backdrop">
					<div className="vl-drawer" role="dialog" aria-modal="true">
						<div
							style={{
								display: "flex",
								justifyContent: "space-between",
								alignItems: "center",
								paddingBottom: 14,
								borderBottom: "1px solid var(--border)",
								marginBottom: 18,
							}}
						>
							<h2 style={{ fontSize: 18, fontWeight: 800 }}>
								{activeDrawer === "workforce" &&
									"AI Workforce (15 Specialized Agents)"}
								{activeDrawer === "finance" && "Finance & Operating Limits"}
								{activeDrawer === "channels" &&
									"Channels, Skandora Setup & Analytics"}
								{activeDrawer === "logs" &&
									"Full Engineering & Troubleshooting Logs"}
							</h2>
							<button
								type="button"
								className="vl-btn vl-btn-secondary"
								onClick={() => setActiveDrawer(null)}
							>
								Close
							</button>
						</div>

						{activeDrawer === "workforce" && (
							<div
								style={{ display: "flex", flexDirection: "column", gap: 14 }}
							>
								<div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
									{[
										"ALL",
										"Executive",
										"Creative & Production",
										"Commerce & Growth",
										"Governance & Tech",
									].map((dept) => (
										<button
											key={dept}
											type="button"
											className={`vl-btn ${teamDeptFilter === dept ? "vl-btn-primary" : "vl-btn-secondary"}`}
											style={{
												minHeight: 34,
												padding: "4px 12px",
												fontSize: 12.5,
											}}
											onClick={() => setTeamDeptFilter(dept)}
										>
											{dept}
										</button>
									))}
								</div>
								{workforce
									.filter(
										(a) =>
											teamDeptFilter === "ALL" ||
											String(a.department || "").includes(teamDeptFilter) ||
											String(a.role || "").includes(teamDeptFilter),
									)
									.map((a) => (
										<div
											key={a.agentId}
											className="vl-card"
											style={{ padding: 14 }}
										>
											<div
												style={{
													display: "flex",
													justifyContent: "space-between",
													alignItems: "center",
													marginBottom: 4,
												}}
											>
												<div style={{ fontWeight: 700, fontSize: 14 }}>
													{a.name} ({a.agentId})
												</div>
												<span
													className={`vl-badge vl-badge-${humanizeStatus(a.taskStatus || "STANDBY").tone}`}
												>
													{humanizeStatus(a.taskStatus || "STANDBY").label}
												</span>
											</div>
											<div
												style={{
													fontSize: 12.5,
													color: "var(--text-muted)",
													marginBottom: 6,
												}}
											>
												{a.role}
											</div>
											<div
												style={{ fontSize: 13, color: "var(--text-secondary)" }}
											>
												{a.latestDeliverable ||
													"Standing by for next scheduled cycle."}
											</div>
											<button
												type="button"
												className="vl-btn vl-btn-secondary"
												style={{
													minHeight: 30,
													padding: "2px 10px",
													fontSize: 12,
													marginTop: 8,
												}}
												onClick={() =>
													setSelectedAgent(
														selectedAgent?.agentId === a.agentId ? null : a,
													)
												}
											>
												{selectedAgent?.agentId === a.agentId
													? "Hide Details"
													: "Inspect Agent"}
											</button>
											{selectedAgent?.agentId === a.agentId && (
												<pre
													style={{
														marginTop: 8,
														padding: 10,
														borderRadius: 8,
														background: "var(--surface-muted)",
														fontSize: 11.5,
														overflowX: "auto",
													}}
												>
													{JSON.stringify(a, null, 2)}
												</pre>
											)}
										</div>
									))}
							</div>
						)}

						{activeDrawer === "finance" && (
							<div
								style={{ display: "flex", flexDirection: "column", gap: 16 }}
							>
								<div className="vl-card">
									<div className="vl-card-title" style={{ marginBottom: 8 }}>
										RM200 Cumulative Capital Guardrail
									</div>
									<div className="vl-grid-2" style={{ marginBottom: 10 }}>
										<div>
											<div className="vl-kpi-label">
												Committed Prepaid (Fal)
											</div>
											<div style={{ fontSize: 18, fontWeight: 800 }}>
												{formatMyr(finance.committedPrepaidMyrSen)}
											</div>
										</div>
										<div>
											<div className="vl-kpi-label">Consumed to Date</div>
											<div style={{ fontSize: 18, fontWeight: 800 }}>
												{formatMyr(finance.actualConsumedMyrSen)}
											</div>
										</div>
									</div>
									<div className="vl-progress-track">
										<div
											className="vl-progress-fill"
											style={{
												width: `${Math.min(100, Math.round((finance.committedPrepaidMyrSen / finance.companyCapitalCeilingSen) * 100))}%`,
											}}
										/>
									</div>
								</div>

								{policyForm && (
									<form className="vl-card" onSubmit={handleSavePolicy}>
										<div className="vl-card-title" style={{ marginBottom: 12 }}>
											Autonomous Operating Policy
										</div>
										<label
											style={{
												display: "flex",
												alignItems: "center",
												gap: 8,
												fontSize: 13.5,
												fontWeight: 600,
												marginBottom: 12,
											}}
										>
											<input
												type="checkbox"
												checked={policyForm.autonomousEnabled}
												onChange={(e) =>
													setPolicyForm({
														...policyForm,
														autonomousEnabled: e.target.checked,
													})
												}
											/>
											Enable Autonomous Production
										</label>
										<div className="vl-grid-2" style={{ marginBottom: 12 }}>
											<label className="vl-kpi-label">
												Max / Episode (sen)
												<input
													className="vl-input"
													type="number"
													value={policyForm.maxSpendPerEpisodeSen}
													onChange={(e) =>
														setPolicyForm({
															...policyForm,
															maxSpendPerEpisodeSen: Number(e.target.value),
														})
													}
												/>
											</label>
											<label className="vl-kpi-label">
												Max / Day (sen)
												<input
													className="vl-input"
													type="number"
													value={policyForm.maxSpendPerDaySen}
													onChange={(e) =>
														setPolicyForm({
															...policyForm,
															maxSpendPerDaySen: Number(e.target.value),
														})
													}
												/>
											</label>
											<label className="vl-kpi-label">
												Max / Month (sen)
												<input
													className="vl-input"
													type="number"
													value={policyForm.maxSpendPerMonthSen}
													onChange={(e) =>
														setPolicyForm({
															...policyForm,
															maxSpendPerMonthSen: Number(e.target.value),
														})
													}
												/>
											</label>
											<label className="vl-kpi-label">
												Target Duration (sec)
												<input
													className="vl-input"
													type="number"
													value={policyForm.targetEpisodeDurationSec}
													onChange={(e) =>
														setPolicyForm({
															...policyForm,
															targetEpisodeDurationSec: Number(e.target.value),
														})
													}
												/>
											</label>
										</div>
										<button
											type="submit"
											className="vl-btn vl-btn-primary"
											disabled={Boolean(busyAction)}
										>
											Save Operating Policy
										</button>
									</form>
								)}

								<form className="vl-card" onSubmit={handleAtomicReservation}>
									<div className="vl-card-title" style={{ marginBottom: 10 }}>
										Manual Spend Reservation
									</div>
									<div className="vl-grid-3" style={{ marginBottom: 10 }}>
										<select
											className="vl-select"
											value={resBu}
											onChange={(e) => setResBu(e.target.value)}
										>
											<option value="HQ">HQ</option>
											<option value="MAYURIX">MAYURIX</option>
											<option value="SKANDORA">SKANDORA</option>
										</select>
										<input
											className="vl-input"
											value={resAllowance}
											onChange={(e) => setResAllowance(e.target.value)}
											placeholder="Allowance ID"
										/>
										<input
											className="vl-input"
											type="number"
											value={resAmount}
											onChange={(e) => setResAmount(e.target.value)}
											placeholder="Amount (sen)"
										/>
									</div>
									<button
										type="submit"
										className="vl-btn vl-btn-secondary"
										disabled={Boolean(busyAction)}
									>
										Record Reservation
									</button>
								</form>
							</div>
						)}

						{activeDrawer === "channels" && (
							<div
								style={{ display: "flex", flexDirection: "column", gap: 16 }}
							>
								{/* Social OAuth PKCE */}
								<div className="vl-grid-2">
									<div className="vl-card">
										<div className="vl-card-title">
											YouTube Shorts (OAuth PKCE)
										</div>
										<p
											style={{
												fontSize: 12.5,
												color: "var(--text-secondary)",
												marginBottom: 8,
											}}
										>
											{socialData?.youtube?.configured
												? "OAuth App Configured"
												: "Needs YOUTUBE_CLIENT_ID / SECRET in Worker secrets"}
										</p>
										<div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
											{(["MAYURIX", "SKANDORA"] as const).map((bu) => (
												<button
													key={`yt-${bu}`}
													type="button"
													className="vl-btn vl-btn-secondary"
													style={{
														minHeight: 34,
														padding: "4px 10px",
														fontSize: 12,
													}}
													disabled={
														Boolean(busyAction) ||
														!socialData?.youtube?.configured
													}
													onClick={async () => {
														const r = await fetch(
															`${API_BASE}/api/v1/g5/oauth/pkce/start`,
															{
																method: "POST",
																credentials: "include",
																headers: authHeaders({
																	"Content-Type": "application/json",
																}),
																body: JSON.stringify({
																	businessUnitId: bu,
																	platform: "youtube",
																	redirectUri: window.location.origin,
																}),
															},
														);
														const d = (await r.json()) as {
															authorizeUrl?: string;
															error?: string;
														};
														if (r.ok && d.authorizeUrl)
															window.open(
																d.authorizeUrl,
																"_blank",
																"noopener,noreferrer",
															);
														else
															setActionFeedback({
																tone: "red",
																text:
																	d.error || "Unable to start YouTube OAuth",
															});
													}}
												>
													Connect {bu}
												</button>
											))}
										</div>
									</div>

									<div className="vl-card">
										<div className="vl-card-title">
											TikTok Channel (OAuth PKCE)
										</div>
										<p
											style={{
												fontSize: 12.5,
												color: "var(--text-secondary)",
												marginBottom: 8,
											}}
										>
											{socialData?.tiktok?.configured
												? "OAuth App Configured"
												: "Needs TIKTOK_CLIENT_KEY / SECRET in Worker secrets"}
										</p>
										<div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
											{(["MAYURIX", "SKANDORA"] as const).map((bu) => (
												<button
													key={`tt-${bu}`}
													type="button"
													className="vl-btn vl-btn-secondary"
													style={{
														minHeight: 34,
														padding: "4px 10px",
														fontSize: 12,
													}}
													disabled={
														Boolean(busyAction) ||
														!socialData?.tiktok?.configured
													}
													onClick={async () => {
														const r = await fetch(
															`${API_BASE}/api/v1/g5/oauth/pkce/start`,
															{
																method: "POST",
																credentials: "include",
																headers: authHeaders({
																	"Content-Type": "application/json",
																}),
																body: JSON.stringify({
																	businessUnitId: bu,
																	platform: "tiktok",
																	redirectUri: window.location.origin,
																}),
															},
														);
														const d = (await r.json()) as {
															authorizeUrl?: string;
															error?: string;
														};
														if (r.ok && d.authorizeUrl)
															window.open(
																d.authorizeUrl,
																"_blank",
																"noopener,noreferrer",
															);
														else
															setActionFeedback({
																tone: "red",
																text: d.error || "Unable to start TikTok OAuth",
															});
													}}
												>
													Connect {bu}
												</button>
											))}
										</div>
									</div>
								</div>

								{/* Manual Skandora Product Input + Guide */}
								<div className="vl-card">
									<div className="vl-card-title" style={{ marginBottom: 6 }}>
										Add Skandora Product Manually
									</div>
									<p
										style={{
											fontSize: 12.5,
											color: "var(--text-muted)",
											marginBottom: 10,
										}}
									>
										Tip: Pick items from Shopee Mall / Lazada LazMall in your
										Affiliate Portal so commission is guaranteed.
									</p>
									<div className="vl-grid-2" style={{ marginBottom: 10 }}>
										<input
											className="vl-input"
											placeholder="Product Name"
											value={skandoraName}
											onChange={(e) => setSkandoraName(e.target.value)}
										/>
										<input
											className="vl-input"
											placeholder="Visible Price MYR (e.g. 59.90)"
											value={skandoraPrice}
											onChange={(e) => setSkandoraPrice(e.target.value)}
										/>
										<input
											className="vl-input"
											placeholder="Shopee/Lazada Product URL"
											value={skandoraUrl}
											onChange={(e) => setSkandoraUrl(e.target.value)}
										/>
										<input
											className="vl-input"
											placeholder="Your Affiliate Link (s.shopee.com.my/...)"
											value={skandoraAffLink}
											onChange={(e) => setSkandoraAffLink(e.target.value)}
										/>
									</div>
									<button
										type="button"
										className="vl-btn vl-btn-primary"
										disabled={Boolean(busyAction)}
										onClick={handleSaveSkandoraProduct}
									>
										Save Product Input
									</button>
								</div>

								{/* Analytics */}
								<div className="vl-card">
									<div className="vl-card-title" style={{ marginBottom: 8 }}>
										Channel &amp; Affiliate Analytics
									</div>
									<div className="vl-grid-4">
										<div>
											<div className="vl-kpi-label">Views</div>
											<div style={{ fontSize: 18, fontWeight: 800 }}>
												{analyticsData?.totalViews || 0}
											</div>
										</div>
										<div>
											<div className="vl-kpi-label">Clicks</div>
											<div style={{ fontSize: 18, fontWeight: 800 }}>
												{analyticsData?.totalClicks || 0}
											</div>
										</div>
										<div>
											<div className="vl-kpi-label">Orders</div>
											<div style={{ fontSize: 18, fontWeight: 800 }}>
												{analyticsData?.totalConversions || 0}
											</div>
										</div>
										<div>
											<div className="vl-kpi-label">Commission</div>
											<div style={{ fontSize: 18, fontWeight: 800 }}>
												{formatMyr(analyticsData?.totalCommissionMyrSen || 0)}
											</div>
										</div>
									</div>
								</div>
							</div>
						)}

						{activeDrawer === "logs" && (
							<div
								style={{ display: "flex", flexDirection: "column", gap: 16 }}
							>
								{/* Overall Health */}
								<div className="vl-card">
									<div className="vl-card-title" style={{ marginBottom: 10 }}>
										System Health
									</div>
									<div className="vl-grid-4">
										{Object.entries(
											diagnosticsData?.overallHealth ||
												consoleData?.diagnosticsSummary?.overallHealth ||
												{},
										).map(([k, v]) => (
											<div
												key={k}
												style={{
													padding: 8,
													borderRadius: 8,
													background: "var(--surface-muted)",
													display: "flex",
													justifyContent: "space-between",
													alignItems: "center",
												}}
											>
												<span
													style={{
														fontSize: 12,
														fontWeight: 600,
														textTransform: "capitalize",
													}}
												>
													{k.replace(/([A-Z])/g, " $1")}
												</span>
												<span
													className={`vl-badge vl-badge-${v === "Healthy" ? "green" : v === "Warning" ? "amber" : "red"}`}
												>
													{String(v)}
												</span>
											</div>
										))}
									</div>
								</div>

								{/* Incidents */}
								<div className="vl-card">
									<div
										style={{
											display: "flex",
											justifyContent: "space-between",
											alignItems: "center",
											marginBottom: 10,
										}}
									>
										<div className="vl-card-title">
											Detailed Incidents ({rawIncidents.length})
										</div>
										<button
											type="button"
											className="vl-btn vl-btn-secondary"
											style={{
												minHeight: 32,
												padding: "4px 10px",
												fontSize: 12,
											}}
											onClick={() => {
												navigator.clipboard?.writeText(
													JSON.stringify(
														{ incidents: rawIncidents, logs: filteredLogs },
														null,
														2,
													),
												);
												setActionFeedback({
													tone: "green",
													text: "Copied full troubleshooting logs (JSON) to clipboard.",
												});
											}}
										>
											Copy Full Logs (JSON)
										</button>
									</div>
									{rawIncidents.length === 0 ? (
										<p style={{ fontSize: 13, color: "var(--text-muted)" }}>
											No recorded incidents.
										</p>
									) : (
										rawIncidents.map((inc: any) => (
											<div
												key={inc.incident_id}
												style={{
													borderBottom: "1px solid var(--border)",
													padding: "10px 0",
												}}
											>
												<div
													style={{
														display: "flex",
														justifyContent: "space-between",
														alignItems: "center",
														gap: 8,
													}}
												>
													<div style={{ fontSize: 13 }}>
														<span
															className={`vl-badge vl-badge-${inc.severity === "ERROR" || inc.severity === "CRITICAL" ? "red" : "amber"}`}
															style={{ marginRight: 8 }}
														>
															{inc.severity}
														</span>
														<strong>
															{inc.friendly_summary || inc.error_code}
														</strong>
													</div>
													<button
														type="button"
														className="vl-btn vl-btn-secondary"
														style={{
															minHeight: 28,
															padding: "2px 8px",
															fontSize: 11.5,
														}}
														onClick={() =>
															setExpandedIncidentId(
																expandedIncidentId === inc.incident_id
																	? null
																	: inc.incident_id,
															)
														}
													>
														{expandedIncidentId === inc.incident_id
															? "Hide"
															: "Trace"}
													</button>
												</div>
												{expandedIncidentId === inc.incident_id && (
													<pre
														style={{
															marginTop: 8,
															padding: 10,
															borderRadius: 8,
															background: "var(--surface-muted)",
															fontSize: 11.5,
															overflowX: "auto",
														}}
													>
														{JSON.stringify(inc, null, 2)}
													</pre>
												)}
											</div>
										))
									)}
								</div>

								{/* All Detailed Logs */}
								<div className="vl-card">
									<div className="vl-card-title" style={{ marginBottom: 10 }}>
										All Diagnostic Logs ({filteredLogs.length})
									</div>
									<div className="vl-grid-4" style={{ marginBottom: 10 }}>
										<select
											className="vl-select"
											value={diagFilter.severity}
											onChange={(e) =>
												setDiagFilter({
													...diagFilter,
													severity: e.target.value,
												})
											}
										>
											<option value="">All Severities</option>
											<option value="INFO">INFO</option>
											<option value="WARN">WARN</option>
											<option value="ERROR">ERROR</option>
										</select>
										<input
											className="vl-input"
											placeholder="Agent ID (e.g. AG-RND-001)"
											value={diagFilter.agentId}
											onChange={(e) =>
												setDiagFilter({
													...diagFilter,
													agentId: e.target.value,
												})
											}
										/>
										<input
											className="vl-input"
											placeholder="Episode ID"
											value={diagFilter.episodeId}
											onChange={(e) =>
												setDiagFilter({
													...diagFilter,
													episodeId: e.target.value,
												})
											}
										/>
										<input
											className="vl-input"
											placeholder="Search text..."
											value={diagFilter.search}
											onChange={(e) =>
												setDiagFilter({ ...diagFilter, search: e.target.value })
											}
										/>
									</div>
									<div
										style={{ maxHeight: 420, overflowY: "auto", fontSize: 12 }}
									>
										{filteredLogs.map((l: any) => (
											<div
												key={l.log_id}
												style={{
													borderBottom: "1px solid var(--border)",
													padding: "8px 0",
												}}
											>
												<div
													style={{
														display: "flex",
														justifyContent: "space-between",
														gap: 8,
														color: "var(--text-muted)",
														marginBottom: 2,
													}}
												>
													<span>
														<strong>{l.severity}</strong> ·{" "}
														{l.agent_id || "SYS"} · {l.event_name}
													</span>
													<span>{l.timestamp_utc}</span>
												</div>
												<div
													style={{
														color: "var(--text)",
														wordBreak: "break-word",
													}}
												>
													{l.message}
												</div>
											</div>
										))}
									</div>
								</div>
							</div>
						)}
					</div>
				</div>
			)}

			{/* EPISODE SHOT INSPECTION MODAL */}
			{episodeModalOpen && epDetail && (
				<div className="vl-modal-backdrop">
					<div className="vl-modal" role="dialog" aria-modal="true">
						<div
							style={{
								display: "flex",
								justifyContent: "space-between",
								alignItems: "center",
								marginBottom: 16,
							}}
						>
							<div>
								<div
									style={{
										fontSize: 12,
										color: "var(--text-muted)",
										fontWeight: 600,
									}}
								>
									{epDetail.episodeId}
								</div>
								<h2 style={{ fontSize: 20, fontWeight: 800 }}>
									{epDetail.title}
								</h2>
							</div>
							<button
								type="button"
								className="vl-btn vl-btn-secondary"
								onClick={() => setEpisodeModalOpen(false)}
							>
								Close
							</button>
						</div>

						{finalAsset?.streamUrl && (
							<video
								controls
								src={`${API_BASE}${finalAsset.streamUrl}`}
								style={{
									width: "100%",
									maxHeight: 380,
									borderRadius: 10,
									background: "#0F172A",
									marginBottom: 16,
								}}
							>
								<track kind="captions" label="English" />
							</video>
						)}

						<div className="vl-grid-2" style={{ marginBottom: 16 }}>
							{(epDetail.shots || []).map((sh: any) => (
								<div
									key={sh.shotId}
									className="vl-card"
									style={{ padding: 14 }}
								>
									<div
										style={{
											display: "flex",
											justifyContent: "space-between",
											marginBottom: 6,
										}}
									>
										<strong>{sh.shotId}</strong>
										<span
											className={`vl-badge vl-badge-${humanizeStatus(sh.status).tone}`}
										>
											{humanizeStatus(sh.status).label}
										</span>
									</div>
									{sh.videoStreamUrl && (
										<video
											controls
											src={`${API_BASE}${sh.videoStreamUrl}`}
											style={{
												width: "100%",
												maxHeight: 180,
												borderRadius: 8,
												marginBottom: 8,
											}}
										>
											<track kind="captions" label="English" />
										</video>
									)}
									{sh.keyframeStreamUrl && !sh.videoStreamUrl && (
										<img
											src={`${API_BASE}${sh.keyframeStreamUrl}`}
											alt={sh.shotId}
											style={{
												width: "100%",
												maxHeight: 180,
												objectFit: "cover",
												borderRadius: 8,
												marginBottom: 8,
											}}
										/>
									)}
									<div style={{ fontSize: 12, color: "var(--text-secondary)" }}>
										{sh.promptSummary || sh.narration || "Shot asset"}
									</div>
								</div>
							))}
						</div>

						<button
							type="button"
							className="vl-btn vl-btn-secondary"
							onClick={() => setShowProductionDetails(!showProductionDetails)}
						>
							{showProductionDetails
								? "Hide Raw Production JSON"
								: "Show Raw Production JSON"}
						</button>
						{showProductionDetails && (
							<pre
								style={{
									marginTop: 10,
									padding: 12,
									borderRadius: 8,
									background: "var(--surface-muted)",
									fontSize: 11.5,
									overflowX: "auto",
								}}
							>
								{JSON.stringify(epDetail, null, 2)}
							</pre>
						)}
					</div>
				</div>
			)}
		</div>
	);
}

export default App;
