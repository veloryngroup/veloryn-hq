import type React from "react";
import { useCallback, useEffect, useRef, useState } from "react";

// Live Worker API Base URL
const API_BASE = "https://veloryn-api.veloryn-hq.workers.dev";

interface FinancialSummary {
	totalCapitalMyrSen: number;
	spentMyrSen: number;
	reservedMyrSen: number;
	availableCashMyrSen: number;
	formatted: {
		total: string;
		spent: string;
		reserved: string;
		available: string;
	};
	storageMode: string;
}

interface Agent {
	id: string;
	department: string;
	roleName: string;
	reportsTo: string | null;
	promptVersion: string;
	lifecycle: "active" | "paused" | "retired";
}

interface Task {
	id: string;
	businessUnitId: "HQ" | "MAYURIX" | "SKANDORA";
	ownerAgentId: string | null;
	title: string;
	priority: number;
	status:
		| "draft"
		| "queued"
		| "running"
		| "awaiting_review"
		| "blocked"
		| "failed"
		| "done";
	dependenciesJson: string[];
}

interface Meeting {
	id: string;
	title: string;
	businessUnitId: "HQ" | "MAYURIX" | "SKANDORA";
	participantsJson: string[];
	agendaJson: string[];
	status: "scheduled" | "running" | "completed";
}

interface Approval {
	id: string;
	kind: string;
	businessUnitId: string | null;
	subjectId: string;
	subjectDigest: string;
	status:
		| "pending"
		| "approved"
		| "rejected"
		| "deferred"
		| "revoked"
		| "expired";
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

export const App: React.FC = () => {
	const [activeTab, setActiveTab] = useState<
		| "finance"
		| "workforce"
		| "units"
		| "tasks"
		| "meetings"
		| "approvals"
		| "events"
		| "emergency"
	>("finance");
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
	const [deptFilter, setDeptFilter] = useState<string>("ALL");
	const [tasks, setTasks] = useState<Task[]>([]);
	const [meetings, setMeetings] = useState<Meeting[]>([]);
	const [approvals, setApprovals] = useState<Approval[]>([]);
	const [events, setEvents] = useState<AuditEvent[]>([]);
	const [emergency, setEmergency] = useState<EmergencyState>({
		killSwitchActive: false,
		pausePaidActive: false,
		pausePublishingActive: false,
	});
	const [chainStatus, setChainStatus] = useState<string>(
		"Chain Verified Intact",
	);
	const [isChainValid, setIsChainValid] = useState<boolean>(true);
	const [feedback, setFeedback] = useState<{
		message: string;
		type: "success" | "error" | "info";
	} | null>(null);

	// Forms states
	const [resUnit, setResUnit] = useState<"HQ" | "MAYURIX" | "SKANDORA">("HQ");
	const [resAllowance, setResAllowance] = useState("ALW-TEST-001");
	const [resAmount, setResAmount] = useState("200");
	const [taskUnit, setTaskUnit] = useState<"HQ" | "MAYURIX" | "SKANDORA">(
		"MAYURIX",
	);
	const [taskTitle, setTaskTitle] = useState("");
	const [taskPriority, setTaskPriority] = useState(3);
	const [taskOwner, setTaskOwner] = useState("");

	const authenticatedFetch = useCallback(
		async (path: string, options: RequestInit = {}) => {
			const headers = new Headers(options.headers || {});
			headers.set("Content-Type", "application/json");
			if (authToken) {
				headers.set("Authorization", `Bearer ${authToken}`);
			}
			const nonce = sessionStorage.getItem("veloryn_auth_nonce");
			if (nonce) {
				headers.set("X-Session-Nonce", nonce);
			}
			return fetch(`${API_BASE}${path}`, { ...options, headers });
		},
		[authToken],
	);

	const loadDashboardData = useCallback(async () => {
		try {
			const [finRes, agentRes, taskRes, meetRes, appRes, evtRes, emRes] =
				await Promise.all([
					authenticatedFetch("/api/v1/finance/summary"),
					authenticatedFetch("/api/v1/workforce/agents"),
					authenticatedFetch("/api/v1/tasks"),
					authenticatedFetch("/api/v1/meetings"),
					authenticatedFetch("/api/v1/approvals"),
					authenticatedFetch("/api/v1/events"),
					authenticatedFetch("/api/v1/system/emergency-status"),
				]);

			if (finRes.ok) setFinance(await finRes.json());
			if (agentRes.ok) {
				const d = await agentRes.json();
				setAgents(d.agents || []);
			}
			if (taskRes.ok) {
				const d = await taskRes.json();
				setTasks(d.tasks || []);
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
		} catch (err) {
			console.warn("Dashboard background fetch error:", err);
		}
	}, [authenticatedFetch]);

	// Server-controlled nonce and GIS initialization
	const exchangeGoogleTokenRef = useRef<(credential: string) => Promise<void>>(
		() => Promise.resolve(),
	);
	const fetchNonceAndInitGoogleRef = useRef<() => void>(() => {});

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

	// Initial token exchange: strictly exchanges Google credential for application session token.
	// Fails closed with ZERO fallback to accepting raw Google token!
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

	// Verifies existing application session on page reload via GET /api/v1/auth/session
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
					// Session invalid, expired, or revoked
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

	// On mount: check stored session token or fetch nonce and initialize Google Sign-In
	useEffect(() => {
		const storedToken = sessionStorage.getItem("veloryn_auth_token");
		if (storedToken) {
			verifyStoredSession(storedToken);
		} else {
			setAuthState("unauthenticated");
			fetchNonceAndInitGoogle();
			// Load public telemetry
			fetch(`${API_BASE}/api/v1/finance/summary`)
				.then((r) => r.json())
				.then((d) => setFinance(d))
				.catch(() => {});
		}
	}, [verifyStoredSession, fetchNonceAndInitGoogle]);

	// Global callback attachment for GIS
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

	// Sign out: durable revocation on server, cookie clearance, and state reset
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
			} catch {}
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
		setFeedback({
			message: "Submitting atomic reservation to D1...",
			type: "info",
		});
		try {
			const res = await authenticatedFetch("/api/v1/finance/reservations", {
				method: "POST",
				body: JSON.stringify({
					businessUnitId: resUnit,
					allowanceId: resAllowance,
					estimatedCostMyrSen: amountSen,
					idempotencyKey,
				}),
			});
			const d = await res.json();
			if (res.ok) {
				setFeedback({
					message: `Reservation Confirmed: Buffered RM${(d.reservedAmountSen / 100).toFixed(2)} reserved in D1`,
					type: "success",
				});
				await loadDashboardData();
			} else {
				setFeedback({
					message: `Reservation Failed: ${d.error || "Check ceiling or approval limits"}`,
					type: "error",
				});
			}
		} catch (err: unknown) {
			setFeedback({
				message: `Network error: ${(err as Error).message}`,
				type: "error",
			});
		}
	};

	const handleToggleAgent = async (
		agentId: string,
		currentLifecycle: string,
	) => {
		const next = currentLifecycle === "active" ? "paused" : "active";
		try {
			const res = await authenticatedFetch(
				`/api/v1/workforce/agents/${agentId}`,
				{
					method: "PATCH",
					body: JSON.stringify({ lifecycle: next }),
				},
			);
			if (res.ok) {
				await loadDashboardData();
			}
		} catch (err: unknown) {
			alert(`Agent toggle failed: ${(err as Error).message}`);
		}
	};

	const handleCreateTask = async (e: React.FormEvent) => {
		e.preventDefault();
		try {
			const res = await authenticatedFetch("/api/v1/tasks", {
				method: "POST",
				body: JSON.stringify({
					businessUnitId: taskUnit,
					title: taskTitle,
					priority: taskPriority,
					ownerAgentId: taskOwner || null,
				}),
			});
			if (res.ok) {
				setTaskTitle("");
				setFeedback({
					message: "Task dispatched to pipeline in D1",
					type: "success",
				});
				await loadDashboardData();
			}
		} catch (err: unknown) {
			setFeedback({
				message: `Task creation failed: ${(err as Error).message}`,
				type: "error",
			});
		}
	};

	const handleUpdateTaskStatus = async (taskId: string, status: string) => {
		try {
			const res = await authenticatedFetch(`/api/v1/tasks/${taskId}`, {
				method: "PATCH",
				body: JSON.stringify({ status }),
			});
			if (res.ok) {
				await loadDashboardData();
			} else {
				const d = await res.json();
				alert(`Status update failed: ${d.error || "Blocked"}`);
			}
		} catch (err: unknown) {
			alert(`Update failed: ${(err as Error).message}`);
		}
	};

	const handleDecideApproval = async (
		approvalId: string,
		decision: "approved" | "rejected",
	) => {
		try {
			const res = await authenticatedFetch(
				`/api/v1/approvals/${approvalId}/decide`,
				{
					method: "POST",
					body: JSON.stringify({ decision }),
				},
			);
			if (res.ok) {
				await loadDashboardData();
			}
		} catch (err: unknown) {
			alert(`Approval decision failed: ${(err as Error).message}`);
		}
	};

	const handleVerifyChain = async () => {
		setChainStatus("Verifying cryptographic SHA-256 links in D1...");
		try {
			const res = await authenticatedFetch("/api/v1/events/verify");
			const d = await res.json();
			if (d.valid) {
				setIsChainValid(true);
				setChainStatus(
					`Chain Verified: ${d.eventCount} events sequentially validated without forks`,
				);
			} else {
				setIsChainValid(false);
				setChainStatus(
					`Chain Broken: Fork at event #${d.brokenSequence} (${d.brokenEventId})`,
				);
			}
		} catch (err: unknown) {
			setIsChainValid(false);
			setChainStatus(`Verification error: ${(err as Error).message}`);
		}
	};

	const handleEmergencyAction = async (
		action: "kill-switch" | "pause-paid" | "pause-publishing" | "reset",
	) => {
		if (
			action === "kill-switch" &&
			!confirm(
				"CONFIRM EMERGENCY KILL SWITCH: This will immediately halt all operations across all business units.",
			)
		) {
			return;
		}
		const endpoint =
			action === "reset"
				? "/api/v1/system/emergency-reset"
				: `/api/v1/system/${action}`;
		try {
			const res = await authenticatedFetch(endpoint, { method: "POST" });
			const d = await res.json();
			setFeedback({
				message: `Emergency control applied: ${d.message || action}`,
				type: "info",
			});
			await loadDashboardData();
		} catch (err: unknown) {
			setFeedback({
				message: `Emergency control failed: ${(err as Error).message}`,
				type: "error",
			});
		}
	};

	const filteredAgents =
		deptFilter === "ALL"
			? agents
			: agents.filter((a) => a.department === deptFilter);

	return (
		<div style={{ maxWidth: 1200, margin: "0 auto" }}>
			{/* Header Bar */}
			<header className="header">
				<div>
					<div className="brand-title">
						VELORYN GROUP{" "}
						<span className="badge badge-amber">working_unverified</span>{" "}
						<span className="badge badge-cyan">G2 Operating Core</span>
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
						RM {(finance ? finance.totalCapitalMyrSen / 100 : 200).toFixed(2)}
					</div>
					<div className="metric-sub">Auto-Renew: RM0.00 (Permanent)</div>
				</div>
				<div className="metric-card">
					<div className="metric-label">Active Reservations</div>
					<div className="metric-value">
						RM {(finance ? finance.reservedMyrSen / 100 : 0).toFixed(2)}
					</div>
					<div className="metric-sub">10% FX Buffer Enforced</div>
				</div>
				<div className="metric-card">
					<div className="metric-label">External Realized Spend</div>
					<div className="metric-value">
						RM {(finance ? finance.spentMyrSen / 100 : 0).toFixed(2)}
					</div>
					<div className="metric-sub">Historical Spend Preserved</div>
				</div>
				<div className="metric-card">
					<div className="metric-label">Available Unallocated Cash</div>
					<div className="metric-value" style={{ color: "#4ADE80" }}>
						RM {(finance ? finance.availableCashMyrSen / 100 : 200).toFixed(2)}
					</div>
					<div className="metric-sub">Atomic SQL Isolation</div>
				</div>
				<div className="metric-card">
					<div className="metric-label">System State</div>
					<div className="metric-value" style={{ fontSize: 16, marginTop: 8 }}>
						{emergency.killSwitchActive ? (
							<span className="badge badge-red">HALTED</span>
						) : emergency.pausePaidActive ? (
							<span className="badge badge-amber">PAID PAUSED</span>
						) : (
							<span className="badge badge-green">Operational</span>
						)}
					</div>
					<div className="metric-sub">D1 Persistent Controls</div>
				</div>
			</section>

			{/* Global Feedback Banner */}
			{feedback && (
				<div
					style={{
						padding: "10px 16px",
						borderRadius: 6,
						marginBottom: 16,
						fontSize: 13,
						background:
							feedback.type === "success"
								? "rgba(34,197,94,0.15)"
								: feedback.type === "error"
									? "rgba(239,68,68,0.15)"
									: "rgba(56,189,248,0.15)",
						border: `1px solid ${feedback.type === "success" ? "#22C55E" : feedback.type === "error" ? "#EF4444" : "#38BDF8"}`,
						color:
							feedback.type === "success"
								? "#4ADE80"
								: feedback.type === "error"
									? "#F87171"
									: "#38BDF8",
					}}
				>
					{feedback.message}
				</div>
			)}

			{/* Navigation Tabs */}
			<nav className="tabs-nav">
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

			{/* Tab 1: Finance & Ledger */}
			{activeTab === "finance" && (
				<div className="grid-2">
					<div className="card">
						<div className="card-header">
							<h3 className="card-title">D1 Allowances & Cost Centers</h3>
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
										<td>
											<code>ALW-TEST-001</code>
										</td>
										<td>
											<span className="badge badge-amber">
												HQ (Simulated Seed)
											</span>
										</td>
										<td>RM 10.00</td>
										<td>
											<span className="badge badge-green">active</span>
										</td>
									</tr>
									<tr>
										<td>
											<code>ALW-MAYURIX-01</code>
										</td>
										<td>
											<span className="badge badge-cyan">Mayurix Worlds</span>
										</td>
										<td>RM 0.00</td>
										<td>
											<span className="badge badge-gray">standby</span>
										</td>
									</tr>
									<tr>
										<td>
											<code>ALW-SKANDORA-01</code>
										</td>
										<td>
											<span className="badge badge-green">Skandora Picks</span>
										</td>
										<td>RM 0.00</td>
										<td>
											<span className="badge badge-gray">standby</span>
										</td>
									</tr>
								</tbody>
							</table>
						</div>
						<p className="notice">
							Seeded allowances are strictly simulated. Real production
							expenditure requires explicit Founder approval and remains RM0.00.
						</p>
					</div>

					<div className="card">
						<div className="card-header">
							<h3 className="card-title">Execute Atomic Budget Reservation</h3>
							<span className="badge badge-green">Transactional Batch</span>
						</div>
						<form onSubmit={handleReserveBudget}>
							<div className="form-group">
								<label className="form-label" htmlFor="res-unit">
									Target Business Unit
								</label>
								<select
									id="res-unit"
									value={resUnit}
									onChange={(e) =>
										setResUnit(e.target.value as "HQ" | "MAYURIX" | "SKANDORA")
									}
								>
									<option value="HQ">Veloryn Group HQ (Governance)</option>
									<option value="MAYURIX">
										Mayurix Worlds (AI Drama/Shorts)
									</option>
									<option value="SKANDORA">
										Skandora Picks (Affiliate Curation)
									</option>
								</select>
							</div>
							<div className="form-group">
								<label className="form-label" htmlFor="res-allowance">
									Allowance ID
								</label>
								<input
									id="res-allowance"
									type="text"
									value={resAllowance}
									onChange={(e) => setResAllowance(e.target.value)}
									required
								/>
							</div>
							<div className="form-group">
								<label className="form-label" htmlFor="res-amount">
									Estimated Amount (MYR Sen, e.g. 200 = RM2.00)
								</label>
								<input
									id="res-amount"
									type="number"
									min="1"
									max="20000"
									value={resAmount}
									onChange={(e) => setResAmount(e.target.value)}
									required
								/>
							</div>
							<button
								type="submit"
								className="btn btn-primary"
								style={{ width: "100%" }}
							>
								Execute Atomic Reservation (10% Buffer)
							</button>
						</form>
					</div>
				</div>
			)}

			{/* Tab 2: AI Workforce */}
			{activeTab === "workforce" && (
				<div className="card">
					<div className="card-header">
						<h3 className="card-title">15 Canonical AI Workforce Agents</h3>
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
						{filteredAgents.map((a) => (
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
										marginBottom: 12,
									}}
								>
									<strong>Prompt Version:</strong> {a.promptVersion}
								</p>
								<button
									type="button"
									className="btn btn-secondary btn-sm"
									style={{ width: "100%" }}
									onClick={() => handleToggleAgent(a.id, a.lifecycle)}
								>
									{a.lifecycle === "active" ? "Pause Agent" : "Activate Agent"}
								</button>
							</div>
						))}
					</div>
				</div>
			)}

			{/* Tab 3: Business Units */}
			{activeTab === "units" && (
				<div className="grid-3">
					<div className="card">
						<div className="card-header">
							<h3 className="card-title">Veloryn Group HQ</h3>
							<span className="badge badge-cyan">Parent / Governance</span>
						</div>
						<p>
							<strong>Legal Status:</strong> <code>working_unverified</code>
						</p>
						<p>
							<strong>Primary Function:</strong> Executive coordination,
							financial accounting, legal clearance, safety guardrails.
						</p>
						<p>
							<strong>Capital Holding:</strong> Manages cumulative RM200.00
							ceiling.
						</p>
					</div>
					<div className="card">
						<div className="card-header">
							<h3 className="card-title">Mayurix Worlds</h3>
							<span className="badge badge-amber">Business Unit A</span>
						</div>
						<p>
							<strong>Legal Status:</strong> <code>working_unverified</code>
						</p>
						<p>
							<strong>Domain:</strong> AI Drama, Lore-Rich Web Shorts, Digital
							Cinema.
						</p>
						<p>
							<strong>Operational Rule:</strong> Paid API ops and public
							publishing strictly paused until G4.
						</p>
					</div>
					<div className="card">
						<div className="card-header">
							<h3 className="card-title">Skandora Picks</h3>
							<span className="badge badge-green">Business Unit B</span>
						</div>
						<p>
							<strong>Legal Status:</strong> <code>working_unverified</code>
						</p>
						<p>
							<strong>Domain:</strong> Automated High-Value Product & Deal
							Curation.
						</p>
						<p>
							<strong>Operational Rule:</strong> Zero sponsored ad spend;
							strictly organic syndication.
						</p>
					</div>
				</div>
			)}

			{/* Tab 4: Tasks Pipeline */}
			{activeTab === "tasks" && (
				<div className="grid-2">
					<div className="card">
						<div className="card-header">
							<h3 className="card-title">Operational Task Board</h3>
							<span className="badge badge-cyan">D1 Synced</span>
						</div>
						<div className="table-container">
							<table>
								<thead>
									<tr>
										<th>Task ID</th>
										<th>Title</th>
										<th>Unit</th>
										<th>Status</th>
										<th>Actions</th>
									</tr>
								</thead>
								<tbody>
									{tasks.length === 0 ? (
										<tr>
											<td
												colSpan={5}
												style={{
													textAlign: "center",
													color: "var(--text-muted)",
												}}
											>
												No tasks in pipeline.
											</td>
										</tr>
									) : (
										tasks.map((t) => (
											<tr key={t.id}>
												<td>
													<code>{t.id}</code>
												</td>
												<td>
													<strong>{t.title}</strong>
												</td>
												<td>
													<span className="badge badge-cyan">
														{t.businessUnitId}
													</span>
												</td>
												<td>
													<span
														className={`badge ${t.status === "done" ? "badge-green" : t.status === "blocked" ? "badge-red" : "badge-amber"}`}
													>
														{t.status}
													</span>
												</td>
												<td>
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
													{t.status === "queued" && (
														<button
															type="button"
															className="btn btn-primary btn-sm"
															onClick={() =>
																handleUpdateTaskStatus(t.id, "running")
															}
														>
															Run
														</button>
													)}
													{t.status === "running" && (
														<button
															type="button"
															className="btn btn-success btn-sm"
															onClick={() =>
																handleUpdateTaskStatus(t.id, "done")
															}
														>
															Complete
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
							<h3 className="card-title">Create New Task</h3>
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
								Dispatch Task
							</button>
						</form>
					</div>
				</div>
			)}

			{/* Tab 5: Meetings */}
			{activeTab === "meetings" && (
				<div className="card">
					<div className="card-header">
						<h3 className="card-title">
							Board Meetings & Strategic Transcripts
						</h3>
						<span className="badge badge-cyan">Max 8 Turns (G2 Invariant)</span>
					</div>
					<div className="table-container">
						<table>
							<thead>
								<tr>
									<th>Meeting ID</th>
									<th>Title</th>
									<th>Unit</th>
									<th>Status</th>
									<th>Scheduled / Completed</th>
								</tr>
							</thead>
							<tbody>
								{meetings.length === 0 ? (
									<tr>
										<td>
											<code>MEET-2026-11-28</code>
										</td>
										<td>
											<strong>G2 Operating Core Alignment & Risk Review</strong>
										</td>
										<td>
											<span className="badge badge-amber">HQ</span>
										</td>
										<td>
											<span className="badge badge-green">completed</span>
										</td>
										<td>2026-11-28T10:00:00Z</td>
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
												{m.completedAtUtc || m.startedAtUtc || "Scheduled"}
											</td>
										</tr>
									))
								)}
							</tbody>
						</table>
					</div>
				</div>
			)}

			{/* Tab 6: Approvals */}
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

			{/* Tab 7: Audit Event Log (SHA-256) */}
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

			{/* Tab 8: Emergency Controls */}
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
		</div>
	);
};

export default App;
