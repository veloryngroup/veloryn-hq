/// <reference types="vite/client" />
export const STAGING_API_BASE = "https://veloryn-api.veloryn-hq.workers.dev";

export function resolvePortalApiConfig(): {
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

	if (!configured?.startsWith("https://") || configured === STAGING_API_BASE) {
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

export function formatMyr(sen: unknown, fallbackSen = 0): string {
	const num = Number(sen);
	const valid = Number.isFinite(num) ? num : fallbackSen;
	return `RM ${(valid / 100).toFixed(2)}`;
}

const STATUS_MAP: Record<string, { label: string; tone: "green" | "amber" | "red" | "indigo" | "slate" }> = {
	WAITING_FOR_FOUNDER_RELEASE: { label: "Waiting for your approval", tone: "amber" },
	AUTHORIZED_FOR_GENERATION: { label: "Scheduled", tone: "indigo" },
	QUEUED: { label: "Scheduled", tone: "indigo" },
	IN_PROGRESS: { label: "In progress", tone: "indigo" },
	PROVIDER_PROCESSING: { label: "Generating video", tone: "indigo" },
	ASSET_RETRIEVED: { label: "Processing media", tone: "indigo" },
	TECHNICAL_QA: { label: "Quality check", tone: "indigo" },
	FOUNDER_VISUAL_QA_REQUIRED: { label: "Ready for your review", tone: "amber" },
	EPISODE_READY_FOR_FOUNDER_REVIEW: { label: "Ready for your review", tone: "amber" },
	READY_FOR_REVIEW: { label: "Ready for your review", tone: "amber" },
	FOUNDER_APPROVED: { label: "Approved", tone: "green" },
	APPROVED: { label: "Approved", tone: "green" },
	APPROVED_DISTRIBUTION_READY: { label: "Approved · Ready to distribute", tone: "green" },
	FAILED: { label: "Needs attention", tone: "red" },
	HOLD: { label: "On hold", tone: "slate" },
	REVISION_REQUIRED: { label: "Revision in progress", tone: "amber" },
	SKANDORA_REAL_PRODUCT_INPUT_REQUIRED: { label: "Skandora needs a product to get started", tone: "amber" },
	CONCEPT_QUEUE: { label: "Concept Queue", tone: "slate" },
	SCRIPT: { label: "Script Development", tone: "indigo" },
	PRODUCTION: { label: "Video Production", tone: "indigo" },
	EDITING: { label: "Editing & Audio", tone: "indigo" },
	FOUNDER_REVIEW: { label: "Ready for your review", tone: "amber" },
	DISTRIBUTION_READY: { label: "Ready to distribute", tone: "green" },
	PAUSED: { label: "Paused", tone: "slate" },
};

export function humanizeStatus(status: unknown): { label: string; tone: "green" | "amber" | "red" | "indigo" | "slate" } {
	const raw = String(status || "").trim();
	const mapped = STATUS_MAP[raw];
	if (mapped) return mapped;
	return {
		label: raw ? raw.replace(/_/g, " ").toLowerCase().replace(/^\w/, (c) => c.toUpperCase()) : "Idle",
		tone: "slate",
	};
}

export type PrimaryTab =
	| "home"
	| "mayurix"
	| "skandora"
	| "team"
	| "approvals"
	| "analytics"
	| "finance"
	| "settings";

export interface OperatingPolicy {
	businessUnitId: string;
	autonomousEnabled: boolean;
	maxSpendPerEpisodeSen: number;
	maxSpendPerDaySen: number;
	maxSpendPerWeekSen: number;
	maxSpendPerMonthSen: number;
	maxConcurrentEpisodes: number;
	preferredProvider: string;
	preferredModel: string;
	maxAutomaticRetries: number;
	targetEpisodeDurationSec: number;
	targetPublishingFrequency: string;
	minQaThreshold: number;
	updatedByActorId: string;
	updatedAtUtc: string;
}
