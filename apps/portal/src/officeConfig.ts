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
	pos: [-3, 19, 31] as [number, number, number],
	target: [0, 0.5, 1] as [number, number, number],
};

export const OFFICE_ZONES: OfficeZoneConfig[] = [
	{
		id: "founder_office",
		name: "Founder / Executive Office",
		shortName: "Founder Office",
		subtitle: "Approvals, Capital & Kill-Switch",
		center: [-14.5, 0, -9.5],
		size: [10.5, 8.5],
		cameraPos: [-10.5, 4.8, -1.8],
		cameraTarget: [-14.5, 1.3, -10.5],
		accentHex: "#CA8A04",
		portalTab: "approvals",
		primaryAgents: ["FOUNDER", "AG-COO-001"],
		description:
			"Herringbone-oak executive suite with illuminated slate bookshelves, lounge seating, FounderAvatarSlot, pending approvals, and emergency STOP authority.",
	},
	{
		id: "command_centre",
		name: "Analytics / Command Centre",
		shortName: "Command Centre",
		subtitle: "Circular Glass Hub & G5.5 KPIs",
		center: [0, 0, -2.0],
		size: [9.4, 9.4],
		cameraPos: [0, 7.2, 8.8],
		cameraTarget: [0, 1.4, -2.0],
		accentHex: "#38BDF8",
		portalTab: "distribution",
		primaryAgents: ["AG-DIST-001", "AG-COMM-001"],
		description:
			"Circular glass rotunda ringed in warm amber floor light with curved telemetry screens and subtle cyan holographic KPI rings.",
	},
	{
		id: "mayurix_studio",
		name: "Mayurix Worlds Studio",
		shortName: "Mayurix Studio",
		subtitle: "Micro-Drama & YouTube/TikTok",
		center: [14.5, 0, -8.0],
		size: [10.5, 8.5],
		cameraPos: [9.5, 5.0, -0.5],
		cameraTarget: [14.5, 1.2, -8.5],
		accentHex: "#8B5CF6",
		portalTab: "media",
		primaryAgents: ["AG-CREAT-001", "AG-HIST-001"],
		description:
			"Sculptural violet-and-cream creative cove with curved studio desk, storyboards, cinema preview wall, and social draft readiness.",
	},
	{
		id: "meeting_room",
		name: "Meetings / Collaboration Room",
		shortName: "Meeting Room",
		subtitle: "Executive & Multi-Agent Reviews",
		center: [-11.5, 0, 1.5],
		size: [8.5, 7.5],
		cameraPos: [-6.0, 5.2, 8.5],
		cameraTarget: [-11.5, 1.0, 1.5],
		accentHex: "#6366F1",
		portalTab: "meetings",
		primaryAgents: ["AG-COO-001", "AG-STRAT-001"],
		description:
			"Curved glass boardroom with oval walnut table, Founder head seat, and agenda display synced with real D1 meetings.",
	},
	{
		id: "production_studio",
		name: "Content / Production Studio",
		shortName: "Production",
		subtitle: "FFmpeg Render & QA Pipeline",
		center: [14.5, 0, 1.5],
		size: [8.5, 7.5],
		cameraPos: [8.5, 5.2, 8.5],
		cameraTarget: [14.5, 1.0, 1.5],
		accentHex: "#A855F7",
		portalTab: "media",
		primaryAgents: ["AG-PROD-001", "AG-QA-001"],
		description:
			"Dual-bay media editing & render station with Technical QA and hash-bound Visual QA review consoles.",
	},
	{
		id: "operations_floor",
		name: "Main Operations Floor",
		shortName: "Operations",
		subtitle: "Tasks & Cross-Unit Execution",
		center: [0, 0, 7.5],
		size: [10.5, 6.5],
		cameraPos: [0, 6.2, 16.5],
		cameraTarget: [0, 0.9, 7.5],
		accentHex: "#0EA5E9",
		portalTab: "tasks",
		primaryAgents: ["AG-COO-001", "AG-BD-001"],
		description:
			"Central radial workstation pods driving active tasks, deliverables, and cross-department coordination.",
	},
	{
		id: "skandora_studio",
		name: "Skandora Picks Commerce Studio",
		shortName: "Skandora Studio",
		subtitle: "Dossiers, Shopee & Lazada MY",
		center: [12.5, 0, 9.5],
		size: [9.0, 7.0],
		cameraPos: [7.5, 5.0, 17.5],
		cameraTarget: [12.5, 1.0, 9.5],
		accentHex: "#14B8A6",
		portalTab: "distribution",
		primaryAgents: ["AG-AFF-001"],
		description:
			"Commerce studio with illuminated product display plinths, Shopee MY / Lazada MY tracking boards, and buyer-guide filming corner.",
	},
	{
		id: "hr_lounge",
		name: "Agent HR / Workforce Lounge",
		shortName: "HR & Lounge",
		subtitle: "Curved Lounge, Espresso & Roster",
		center: [-18.5, 0, 7.5],
		size: [8.0, 9.0],
		cameraPos: [-12.0, 5.5, 15.5],
		cameraTarget: [-18.5, 0.9, 7.5],
		accentHex: "#F97316",
		portalTab: "workforce",
		primaryAgents: ["AG-HR-001"],
		description:
			"Curved sectional lounge, coffee bar, indoor greenery, and People & Culture coaching area.",
	},
	{
		id: "finance_governance",
		name: "Finance / Governance",
		shortName: "Finance",
		subtitle: "RM200 Ceiling & Audit Ledger",
		center: [-11.0, 0, 10.5],
		size: [7.5, 6.5],
		cameraPos: [-11.0, 5.0, 18.0],
		cameraTarget: [-11.0, 0.9, 10.5],
		accentHex: "#22C55E",
		portalTab: "finance",
		primaryAgents: ["AG-FIN-001", "AG-AUD-001"],
		description:
			"Structured oak-and-emerald governance suite enforcing the RM200.00 ceiling, RM0.00 spend, and SHA-256 audit verification.",
	},
	{
		id: "research_lab",
		name: "Research & Models Lab",
		shortName: "Research Lab",
		subtitle: "Lower Tech Terrace · AI Models",
		center: [-7.5, -2.0, 18.5],
		size: [9.0, 7.0],
		cameraPos: [-7.5, 3.2, 27.5],
		cameraTarget: [-7.5, -1.0, 18.5],
		accentHex: "#22D3EE",
		portalTab: "models",
		primaryAgents: ["AG-RND-001", "AG-STRAT-001"],
		description:
			"Split-level lower tech terrace lab housing model comparison walls, daily AI quotas, and trend research benches.",
	},
	{
		id: "it_operations",
		name: "IT / Infrastructure / Incidents",
		shortName: "IT & Incidents",
		subtitle: "Lower Tech Terrace · Servers & D1",
		center: [7.5, -2.0, 18.5],
		size: [9.0, 7.0],
		cameraPos: [7.5, 3.2, 27.5],
		cameraTarget: [7.5, -1.0, 18.5],
		accentHex: "#F59E0B",
		portalTab: "emergency",
		primaryAgents: ["AG-IT-001"],
		description:
			"Split-level lower tech terrace with glass server racks, edge telemetry, D1 health, and Kill-Switch controls.",
	},
];
