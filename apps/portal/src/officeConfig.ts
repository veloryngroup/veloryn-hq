export type OfficeZoneId =
	| "overview"
	| "founder_office"
	| "meeting_room"
	| "command_centre"
	| "mayurix_studio"
	| "production_studio"
	| "operations_floor"
	| "skandora_studio"
	| "research_lab"
	| "finance_governance"
	| "it_operations"
	| "hr_lounge";

export type PortalTabId =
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
	| "emergency";

export interface OfficeZoneConfig {
	id: Exclude<OfficeZoneId, "overview">;
	name: string;
	shortName: string;
	subtitle: string;
	center: [number, number, number];
	size: [number, number];
	cameraPos: [number, number, number];
	cameraTarget: [number, number, number];
	accentHex: string;
	portalTab: PortalTabId;
	primaryAgents: string[];
	description: string;
}

export const OVERVIEW_CAMERA = {
	pos: [-2, 26, 30] as [number, number, number],
	target: [0, 0, 1] as [number, number, number],
};

export const OFFICE_ZONES: OfficeZoneConfig[] = [
	{
		id: "founder_office",
		name: "Founder / Executive Office",
		shortName: "Founder Office",
		subtitle: "Approvals, Capital & Kill-Switch",
		center: [-14, 0, -10],
		size: [11, 9],
		cameraPos: [-14, 7.5, -1.5],
		cameraTarget: [-14, 0.9, -10],
		accentHex: "#CA8A04",
		portalTab: "approvals",
		primaryAgents: ["FOUNDER", "AG-COO-001"],
		description: "Executive workspace with FounderAvatarSlot, pending approvals, capital governance, and emergency STOP authority.",
	},
	{
		id: "meeting_room",
		name: "Meetings / Collaboration Room",
		shortName: "Meeting Room",
		subtitle: "Executive & Multi-Agent Reviews",
		center: [0, 0, -10.5],
		size: [11, 8.5],
		cameraPos: [0, 8, -1.5],
		cameraTarget: [0, 0.8, -10.5],
		accentHex: "#6366F1",
		portalTab: "meetings",
		primaryAgents: ["AG-COO-001", "AG-STRAT-001"],
		description: "Glass-walled collaboration room synced with real Veloryn meetings, participant rosters, decisions, and action items.",
	},
	{
		id: "command_centre",
		name: "Analytics / Command Centre",
		shortName: "Command Centre",
		subtitle: "G5.5 Telemetry & Performance",
		center: [14, 0, -10],
		size: [11, 9],
		cameraPos: [14, 7.5, -1.5],
		cameraTarget: [14, 1.0, -10],
		accentHex: "#38BDF8",
		portalTab: "distribution",
		primaryAgents: ["AG-DIST-001", "AG-COMM-001"],
		description: "Curved multi-screen analytics hub displaying live Mayurix channel metrics, Skandora revenue, and distribution status.",
	},
	{
		id: "mayurix_studio",
		name: "Mayurix Worlds Studio",
		shortName: "Mayurix Studio",
		subtitle: "Micro-Drama & YouTube/TikTok",
		center: [-15.5, 0, 1.5],
		size: [9.5, 9],
		cameraPos: [-15.5, 7.5, 10],
		cameraTarget: [-15.5, 1.0, 1.5],
		accentHex: "#8B5CF6",
		portalTab: "media",
		primaryAgents: ["AG-CREAT-001", "AG-HIST-001"],
		description: "Creative direction studio for Mayurix Worlds series bibles, scripts, historical integrity, and social connections.",
	},
	{
		id: "production_studio",
		name: "Content / Production Studio",
		shortName: "Production",
		subtitle: "FFmpeg Render & QA Pipeline",
		center: [-5.2, 0, 1.5],
		size: [8.5, 9],
		cameraPos: [-5.2, 7.5, 10],
		cameraTarget: [-5.2, 0.9, 1.5],
		accentHex: "#A855F7",
		portalTab: "media",
		primaryAgents: ["AG-PROD-001", "AG-QA-001"],
		description: "Zero-cost Tier-1 media rendering bay, technical QA validation, and hash-bound visual QA readiness.",
	},
	{
		id: "operations_floor",
		name: "Main Operations Floor",
		shortName: "Operations",
		subtitle: "Tasks & Cross-Unit Execution",
		center: [5.2, 0, 1.5],
		size: [9.5, 9],
		cameraPos: [5.2, 8.0, 10.5],
		cameraTarget: [5.2, 0.8, 1.5],
		accentHex: "#0EA5E9",
		portalTab: "tasks",
		primaryAgents: ["AG-COO-001", "AG-BD-001"],
		description: "Central collaboration pods driving active tasks, agent deliverables, and cross-department coordination.",
	},
	{
		id: "skandora_studio",
		name: "Skandora Picks Commerce Studio",
		shortName: "Skandora Studio",
		subtitle: "Dossiers, Shopee & Lazada MY",
		center: [15.5, 0, 1.5],
		size: [9.5, 9],
		cameraPos: [15.5, 7.5, 10],
		cameraTarget: [15.5, 1.0, 1.5],
		accentHex: "#14B8A6",
		portalTab: "distribution",
		primaryAgents: ["AG-AFF-001"],
		description: "Commerce verification studio managing Skandora product dossiers, disclosure compliance, Shopee MY, and Lazada MY.",
	},
	{
		id: "research_lab",
		name: "Research & Models Lab",
		shortName: "Research Lab",
		subtitle: "AI Models & Quota Governance",
		center: [-14.5, 0, 12.5],
		size: [10, 8.5],
		cameraPos: [-14.5, 7.5, 20.5],
		cameraTarget: [-14.5, 0.9, 12.5],
		accentHex: "#22D3EE",
		portalTab: "models",
		primaryAgents: ["AG-RND-001", "AG-STRAT-001"],
		description: "Model intelligence bench tracking Workers AI routing, daily AI quotas, and durable inference reservations.",
	},
	{
		id: "finance_governance",
		name: "Finance / Governance",
		shortName: "Finance",
		subtitle: "RM200 Ceiling & Audit Ledger",
		center: [-4.5, 0, 12.5],
		size: [8.5, 8.5],
		cameraPos: [-4.5, 7.5, 20.5],
		cameraTarget: [-4.5, 0.9, 12.5],
		accentHex: "#22C55E",
		portalTab: "finance",
		primaryAgents: ["AG-FIN-001", "AG-AUD-001"],
		description: "Deterministic ledger suite enforcing the RM200.00 ceiling, RM0.00 external spend, and immutable SHA-256 audits.",
	},
	{
		id: "it_operations",
		name: "IT / Infrastructure / Incidents",
		shortName: "IT & Incidents",
		subtitle: "Cloudflare, D1 & Kill Switches",
		center: [5.5, 0, 12.5],
		size: [8.5, 8.5],
		cameraPos: [5.5, 7.5, 20.5],
		cameraTarget: [5.5, 0.9, 12.5],
		accentHex: "#F59E0B",
		portalTab: "emergency",
		primaryAgents: ["AG-IT-001"],
		description: "Infrastructure monitoring bay overseeing Cloudflare Workers, D1 integrity, job queues, and emergency controls.",
	},
	{
		id: "hr_lounge",
		name: "Agent HR / Workforce Lounge",
		shortName: "HR & Lounge",
		subtitle: "15-Agent Roster & Wellness",
		center: [15.5, 0, 12.5],
		size: [9.5, 8.5],
		cameraPos: [15.5, 7.5, 20.5],
		cameraTarget: [15.5, 0.9, 12.5],
		accentHex: "#F97316",
		portalTab: "workforce",
		primaryAgents: ["AG-HR-001"],
		description: "People & Culture coaching area plus warm café lounge where idle agents recharge between assignments.",
	},
];
