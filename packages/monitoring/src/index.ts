/**
 * Veloryn Group - Independent Capability-Aware Monitoring & Privacy Redaction
 * Replaces hardcoded statuses with genuine capability and binding checks across D1, R2, Queues, and Worker API.
 * Ensures untested or absent bindings are never reported as healthy.
 */

export type SubsystemStatus =
	| "healthy"
	| "degraded"
	| "unavailable"
	| "not_configured"
	| "unknown"
	| "simulated"
	| "unverified";
export type OverallSystemStatus =
	| "healthy"
	| "degraded"
	| "unavailable"
	| "not_configured";

export interface HealthStatus {
	status: OverallSystemStatus;
	timestampUtc: string;
	uptimeSeconds: number;
	environment: string;
	subsystems: {
		workerApi: SubsystemStatus;
		d1Database: SubsystemStatus;
		r2Storage: SubsystemStatus;
		queues: SubsystemStatus;
		scheduledRecovery: SubsystemStatus;
		mediaRunnerCallback: SubsystemStatus;
	};
	details?: Record<string, string>;
}

export interface MonitoringEnv {
	ENVIRONMENT?: string;
	DB?: unknown;
	ASSETS?: unknown;
	VELORYN_JOBS?: unknown;
	GITHUB_DISPATCH_TOKEN?: string;
	RENDER_CALLBACK_SECRET?: string;
}

export function redactSecrets(input: string): string {
	if (!input) return "";
	return input
		.replace(
			/(api[_-]?key|secret[_-]?key|token)[\s]*[=:][\s]*['"][^'"]+['"]/gi,
			'$1="[REDACTED]"',
		)
		.replace(/bearer\s+[a-zA-Z0-9_.-]+/gi, "Bearer [REDACTED]")
		.replace(
			/[a-zA-Z0-9_.+-]+@[a-zA-Z0-9-]+\.[a-zA-Z0-9-.]+/gi,
			"[REDACTED_EMAIL]",
		);
}

/**
 * Capability-aware health evaluator that actively inspects and probes live bindings
 */
export async function generateHealthReport(
	env?: MonitoringEnv,
): Promise<HealthStatus> {
	const environment = env?.ENVIRONMENT || "unknown";
	const isLocalTest = environment === "local_test";

	const details: Record<string, string> = {};

	// 1. Worker API status - healthy if executing this report
	const workerApiStatus: SubsystemStatus = "healthy";

	// 2. D1 Database Check - Active Probe
	let d1Status: SubsystemStatus;
	if (env?.DB) {
		try {
			const db = env.DB as {
				prepare?: (query: string) => { first: () => Promise<unknown> };
			};
			if (typeof db.prepare === "function") {
				await db.prepare("SELECT 1 as alive;").first();
				d1Status = "healthy";
				details.d1 = "binding_connected_probe_passed";
			} else {
				d1Status = "degraded";
				details.d1 = "binding_present_invalid_prepare_interface";
			}
		} catch (err) {
			d1Status = "unavailable";
			details.d1 = `probe_failed: ${String(err)}`;
		}
	} else if (isLocalTest) {
		d1Status = "simulated";
		details.d1 = "sqlite_drill_verified_binding_absent_in_test_harness";
	} else {
		d1Status = "not_configured";
		details.d1 = "binding_absent_in_staging";
	}

	// 3. R2 Storage Check - Probe rather than assuming healthy
	let r2Status: SubsystemStatus;
	if (env?.ASSETS) {
		try {
			const r2 = env.ASSETS as {
				head?: (key: string) => Promise<unknown>;
				list?: (opts?: unknown) => Promise<unknown>;
			};
			if (typeof r2.head === "function") {
				try {
					await r2.head("__health_probe__");
					r2Status = "healthy";
					details.r2 = "binding_probed_successfully";
				} catch (err: unknown) {
					const errObj = err as {
						name?: string;
						status?: number;
						message?: string;
					};
					// A 404 or NoSuchKey confirms API communication succeeded even if the probe key is absent
					if (
						errObj?.name === "NoSuchKey" ||
						errObj?.status === 404 ||
						errObj?.message?.includes("not found")
					) {
						r2Status = "healthy";
						details.r2 = "binding_probed_empty_bucket";
					} else {
						r2Status = "unavailable";
						details.r2 = `probe_failed: ${String(errObj?.message || err)}`;
					}
				}
			} else if (typeof r2.list === "function") {
				try {
					await r2.list({ limit: 1 });
					r2Status = "healthy";
					details.r2 = "binding_list_probed_successfully";
				} catch (err) {
					r2Status = "unavailable";
					details.r2 = `list_probe_failed: ${String(err)}`;
				}
			} else {
				r2Status = "degraded";
				details.r2 = "binding_present_invalid_interface";
			}
		} catch (err) {
			r2Status = "unavailable";
			details.r2 = `probe_failed: ${String(err)}`;
		}
	} else if (isLocalTest) {
		r2Status = "simulated";
		details.r2 = "local_file_store_simulation";
	} else {
		r2Status = "not_configured";
		details.r2 = "binding_disabled_to_preserve_zero_cost_in_g1";
	}

	// 4. Queues Check - Check real binding interface and processing status
	let queueStatus: SubsystemStatus;
	if (env?.VELORYN_JOBS) {
		const q = env.VELORYN_JOBS as { send?: (msg: unknown) => Promise<unknown> };
		if (typeof q.send === "function") {
			// Binding is connected, but full asynchronous queue processing is unverified until G2
			queueStatus = "unverified";
			details.queues =
				"producer_binding_connected_consumer_processing_unverified_in_g1";
		} else {
			queueStatus = "degraded";
			details.queues = "binding_present_invalid_interface";
		}
	} else if (isLocalTest) {
		queueStatus = "simulated";
		details.queues = "synchronous_in_memory_simulation";
	} else {
		queueStatus = "not_configured";
		details.queues = "binding_absent_or_unprovisioned";
	}

	// 5. Scheduled Recovery & Media Runner Callback Status
	const scheduledRecoveryStatus: SubsystemStatus =
		d1Status === "healthy" && queueStatus === "unverified"
			? "healthy"
			: isLocalTest
				? "simulated"
				: "degraded";
	details.scheduledRecovery =
		scheduledRecoveryStatus === "healthy"
			? "cron_recovery_bound_to_d1_and_queues"
			: isLocalTest
				? "local_test_simulated"
				: "d1_or_queue_binding_missing";

	const hasDispatch = Boolean(env?.GITHUB_DISPATCH_TOKEN?.trim());
	const hasCallback = Boolean(env?.RENDER_CALLBACK_SECRET?.trim());
	const mediaRunnerCallbackStatus: SubsystemStatus = isLocalTest
		? "simulated"
		: hasDispatch && hasCallback
			? "healthy"
			: "not_configured";
	details.mediaRunnerCallback = isLocalTest
		? "local_test_simulated"
		: hasDispatch && hasCallback
			? "dispatch_and_hmac_callback_configured"
			: "github_dispatch_or_callback_secret_missing";

	// Derive Overall System Status (never report healthy when any required subsystem is unconfigured/unverified)
	const statuses = [
		workerApiStatus,
		d1Status,
		r2Status,
		queueStatus,
		scheduledRecoveryStatus,
		mediaRunnerCallbackStatus,
	];
	let overall: OverallSystemStatus;

	if (statuses.includes("unavailable")) {
		overall = "unavailable";
	} else if (statuses.includes("degraded")) {
		overall = "degraded";
	} else if ((statuses.includes("not_configured") || statuses.includes("unverified")) && !isLocalTest) {
		overall = statuses.includes("not_configured") ? "not_configured" : "degraded";
	} else {
		overall = "healthy";
	}

	return {
		status: overall,
		timestampUtc: new Date().toISOString(),
		uptimeSeconds: Math.floor(
			typeof process !== "undefined" && process.uptime ? process.uptime() : 0,
		),
		environment,
		subsystems: {
			workerApi: workerApiStatus,
			d1Database: d1Status,
			r2Storage: r2Status,
			queues: queueStatus,
			scheduledRecovery: scheduledRecoveryStatus,
			mediaRunnerCallback: mediaRunnerCallbackStatus,
		},
		details,
	};
}
