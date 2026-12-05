import { useEffect, useRef, useState } from "react";
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import {
	OFFICE_ZONES,
	OVERVIEW_CAMERA,
	type OfficeZoneConfig,
	type OfficeZoneId,
} from "./officeConfig";

export interface OfficeLiveMetrics {
	totalCapitalMyr: string;
	activeReservationsMyr: string;
	pendingApprovals: number;
	activeTasks: number;
	activeMeetings: number;
	agentCount: number;
	publishingEnabled: boolean;
	killSwitchActive: boolean;
	mayurixViews: number;
	skandoraClicks: number;
}

interface VirtualOffice3DProps {
	selectedZone: OfficeZoneId;
	onSelectZone: (zoneId: OfficeZoneId) => void;
	onWebGLUnavailable: (reason: string) => void;
	metrics: OfficeLiveMetrics;
}

interface ProjectedLabel {
	id: Exclude<OfficeZoneId, "overview">;
	name: string;
	x: number;
	y: number;
	visible: boolean;
	accentHex: string;
	badge: string;
}

function createFloorGridTexture(): THREE.CanvasTexture {
	const canvas = document.createElement("canvas");
	canvas.width = 512;
	canvas.height = 512;
	const ctx = canvas.getContext("2d");
	if (ctx) {
		ctx.fillStyle = "#12192b";
		ctx.fillRect(0, 0, 512, 512);
		ctx.strokeStyle = "rgba(148, 163, 184, 0.08)";
		ctx.lineWidth = 2;
		for (let i = 0; i <= 512; i += 64) {
			ctx.beginPath();
			ctx.moveTo(i, 0);
			ctx.lineTo(i, 512);
			ctx.stroke();
			ctx.beginPath();
			ctx.moveTo(0, i);
			ctx.lineTo(512, i);
			ctx.stroke();
		}
	}
	const tex = new THREE.CanvasTexture(canvas);
	tex.wrapS = THREE.RepeatWrapping;
	tex.wrapT = THREE.RepeatWrapping;
	tex.repeat.set(10, 8);
	tex.colorSpace = THREE.SRGBColorSpace;
	return tex;
}

function createScreenTexture(title: string, accent: string, subtitle: string): THREE.CanvasTexture {
	const canvas = document.createElement("canvas");
	canvas.width = 512;
	canvas.height = 256;
	const ctx = canvas.getContext("2d");
	if (ctx) {
		ctx.fillStyle = "#090f1f";
		ctx.fillRect(0, 0, 512, 256);
		ctx.fillStyle = accent;
		ctx.fillRect(0, 0, 512, 8);
		ctx.fillStyle = "#f8fafc";
		ctx.font = "bold 28px system-ui, sans-serif";
		ctx.fillText(title, 28, 62);
		ctx.fillStyle = "#94a3b8";
		ctx.font = "20px system-ui, sans-serif";
		ctx.fillText(subtitle, 28, 100);
		// Subtle telemetry bars
		const heights = [48, 76, 62, 102, 88, 118, 94];
		heights.forEach((h, idx) => {
			ctx.fillStyle = idx % 2 === 0 ? accent : "rgba(148, 163, 184, 0.45)";
			ctx.fillRect(28 + idx * 64, 224 - h, 42, h);
		});
	}
	const tex = new THREE.CanvasTexture(canvas);
	tex.colorSpace = THREE.SRGBColorSpace;
	return tex;
}

function getZoneBadge(zoneId: Exclude<OfficeZoneId, "overview">, m: OfficeLiveMetrics): string {
	switch (zoneId) {
		case "founder_office":
			return m.pendingApprovals > 0 ? `${m.pendingApprovals} Pending` : "Founder";
		case "meeting_room":
			return `${m.activeMeetings} Meetings`;
		case "command_centre":
			return `${m.mayurixViews} Views`;
		case "skandora_studio":
			return `${m.skandoraClicks} Clicks`;
		case "operations_floor":
			return `${m.activeTasks} Tasks`;
		case "finance_governance":
			return m.totalCapitalMyr;
		case "it_operations":
			return m.killSwitchActive ? "HALTED" : "NOMINAL";
		case "hr_lounge":
			return `${m.agentCount} Agents`;
		default:
			return "ACTIVE";
	}
}

export default function VirtualOffice3D({
	selectedZone,
	onSelectZone,
	onWebGLUnavailable,
	metrics,
}: VirtualOffice3DProps) {
	const containerRef = useRef<HTMLDivElement | null>(null);
	const [hoveredZone, setHoveredZone] = useState<Exclude<OfficeZoneId, "overview"> | null>(null);
	const [labels, setLabels] = useState<ProjectedLabel[]>([]);
	const cameraTweenRef = useRef<{
		active: boolean;
		startPos: THREE.Vector3;
		endPos: THREE.Vector3;
		startTarget: THREE.Vector3;
		endTarget: THREE.Vector3;
		progress: number;
	} | null>(null);
	const controlsRef = useRef<OrbitControls | null>(null);
	const cameraRef = useRef<THREE.PerspectiveCamera | null>(null);
	const metricsRef = useRef<OfficeLiveMetrics>(metrics);
	metricsRef.current = metrics;
	const selectedZoneRef = useRef<OfficeZoneId>(selectedZone);
	selectedZoneRef.current = selectedZone;

	const prefersReducedMotion =
		typeof window !== "undefined" &&
		window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

	// Trigger smooth camera tween whenever selectedZone changes
	useEffect(() => {
		const cam = cameraRef.current;
		const controls = controlsRef.current;
		if (!cam || !controls) return;

		const targetCfg =
			selectedZone === "overview"
				? OVERVIEW_CAMERA
				: (() => {
						const z = OFFICE_ZONES.find((item) => item.id === selectedZone);
						return z ? { pos: z.cameraPos, target: z.cameraTarget } : OVERVIEW_CAMERA;
					})();

		const nextPos = new THREE.Vector3(...targetCfg.pos);
		const nextTarget = new THREE.Vector3(...targetCfg.target);

		if (prefersReducedMotion) {
			cam.position.copy(nextPos);
			controls.target.copy(nextTarget);
			controls.update();
			cameraTweenRef.current = null;
			return;
		}

		cameraTweenRef.current = {
			active: true,
			startPos: cam.position.clone(),
			endPos: nextPos,
			startTarget: controls.target.clone(),
			endTarget: nextTarget,
			progress: 0,
		};
	}, [selectedZone, prefersReducedMotion]);

	useEffect(() => {
		const container = containerRef.current;
		if (!container) return;

		// Graceful WebGL availability check
		const probeCanvas = document.createElement("canvas");
		const gl =
			probeCanvas.getContext("webgl2") ||
			probeCanvas.getContext("webgl") ||
			probeCanvas.getContext("experimental-webgl");
		if (!gl) {
			onWebGLUnavailable("WebGL is unavailable in this browser/device; switched to 2D Management Console.");
			return;
		}

		const disposables: Array<{ dispose: () => void }> = [];
		const track = <T extends { dispose: () => void }>(obj: T): T => {
			disposables.push(obj);
			return obj;
		};

		let renderer: THREE.WebGLRenderer;
		try {
			renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: "high-performance" });
		} catch (err) {
			onWebGLUnavailable(`WebGL initialization failed: ${(err as Error).message}`);
			return;
		}

		const isLowPower = (navigator.hardwareConcurrency || 4) <= 4 || window.innerWidth < 768;
		renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, isLowPower ? 1.5 : 2));
		renderer.setSize(container.clientWidth, container.clientHeight);
		renderer.shadowMap.enabled = !isLowPower;
		renderer.shadowMap.type = THREE.PCFSoftShadowMap;
		renderer.toneMapping = THREE.ACESFilmicToneMapping;
		renderer.toneMappingExposure = 1.1;
		container.appendChild(renderer.domElement);

		const handleContextLost = (e: Event) => {
			e.preventDefault();
			onWebGLUnavailable("WebGL context lost; falling back to 2D Management Console.");
		};
		renderer.domElement.addEventListener("webglcontextlost", handleContextLost);

		const scene = new THREE.Scene();
		scene.background = new THREE.Color("#0b1020");
		scene.fog = new THREE.FogExp2("#0b1020", 0.011);

		const camera = new THREE.PerspectiveCamera(
			44,
			container.clientWidth / Math.max(1, container.clientHeight),
			0.5,
			160
		);
		camera.position.set(...OVERVIEW_CAMERA.pos);
		cameraRef.current = camera;

		const controls = new OrbitControls(camera, renderer.domElement);
		controls.enableDamping = !prefersReducedMotion;
		controls.dampingFactor = 0.07;
		controls.maxPolarAngle = Math.PI / 2.25;
		controls.minPolarAngle = 0.25;
		controls.minDistance = 7;
		controls.maxDistance = 54;
		controls.target.set(...OVERVIEW_CAMERA.target);
		controls.update();
		controlsRef.current = controls;

		// Architectural Warm + Tech Lighting
		const hemi = new THREE.HemisphereLight("#e2e8f0", "#1e293b", 0.95);
		scene.add(hemi);

		const keyLight = new THREE.DirectionalLight("#fff7ed", 1.35);
		keyLight.position.set(18, 28, 16);
		if (!isLowPower) {
			keyLight.castShadow = true;
			keyLight.shadow.mapSize.set(2048, 2048);
			keyLight.shadow.camera.near = 4;
			keyLight.shadow.camera.far = 85;
			keyLight.shadow.camera.left = -28;
			keyLight.shadow.camera.right = 28;
			keyLight.shadow.camera.top = 24;
			keyLight.shadow.camera.bottom = -24;
			keyLight.shadow.bias = -0.0005;
		}
		scene.add(keyLight);

		const fillLight = new THREE.DirectionalLight("#7dd3fc", 0.45);
		fillLight.position.set(-20, 14, -14);
		scene.add(fillLight);

		// Warm interior focal lights
		const founderWarmLight = new THREE.PointLight("#fbbf24", 1.4, 16);
		founderWarmLight.position.set(-14, 4.2, -10);
		scene.add(founderWarmLight);

		const loungeWarmLight = new THREE.PointLight("#fb923c", 1.2, 15);
		loungeWarmLight.position.set(15.5, 4.0, 12.5);
		scene.add(loungeWarmLight);

		const commandCoolLight = new THREE.PointLight("#38bdf8", 1.3, 16);
		commandCoolLight.position.set(14, 4.2, -10);
		scene.add(commandCoolLight);

		// Main HQ Floor
		const floorTex = track(createFloorGridTexture());
		const floorGeo = track(new THREE.PlaneGeometry(52, 40));
		const floorMat = track(
			new THREE.MeshStandardMaterial({
				map: floorTex,
				roughness: 0.72,
				metalness: 0.12,
			})
		);
		const floorMesh = new THREE.Mesh(floorGeo, floorMat);
		floorMesh.rotation.x = -Math.PI / 2;
		floorMesh.receiveShadow = true;
		scene.add(floorMesh);

		// Outer Architectural Glass & Slate Perimeter
		const wallMat = track(
			new THREE.MeshStandardMaterial({
				color: "#1e293b",
				roughness: 0.45,
				metalness: 0.35,
			})
		);
		const glassMat = track(
			new THREE.MeshPhysicalMaterial({
				color: "#93c5fd",
				transparent: true,
				opacity: 0.16,
				roughness: 0.1,
				metalness: 0.1,
			})
		);
		const walnutMat = track(new THREE.MeshStandardMaterial({ color: "#5c4033", roughness: 0.55, metalness: 0.08 }));
		const slateDeskMat = track(new THREE.MeshStandardMaterial({ color: "#273449", roughness: 0.5, metalness: 0.25 }));
		const darkSteelMat = track(new THREE.MeshStandardMaterial({ color: "#0f172a", roughness: 0.35, metalness: 0.65 }));
		const creamChairMat = track(new THREE.MeshStandardMaterial({ color: "#cbd5e1", roughness: 0.65 }));
		const plantPotMat = track(new THREE.MeshStandardMaterial({ color: "#334155", roughness: 0.6 }));
		const foliageMat = track(new THREE.MeshStandardMaterial({ color: "#228b5b", roughness: 0.7 }));
		const goldMat = track(
			new THREE.MeshStandardMaterial({
				color: "#eab308",
				emissive: "#854d0e",
				emissiveIntensity: 0.35,
				roughness: 0.25,
				metalness: 0.75,
			})
		);

		// Perimeter back & side architectural mullions
		const backWall = new THREE.Mesh(track(new THREE.BoxGeometry(46, 3.6, 0.35)), wallMat);
		backWall.position.set(0, 1.8, -16.8);
		backWall.receiveShadow = true;
		scene.add(backWall);

		const leftGlass = new THREE.Mesh(track(new THREE.BoxGeometry(0.18, 3.4, 35)), glassMat);
		leftGlass.position.set(-22.8, 1.7, 0.7);
		scene.add(leftGlass);

		const rightGlass = new THREE.Mesh(track(new THREE.BoxGeometry(0.18, 3.4, 35)), glassMat);
		rightGlass.position.set(22.8, 1.7, 0.7);
		scene.add(rightGlass);

		// Shared reusable furniture geometries
		const deskTopGeo = track(new THREE.BoxGeometry(2.2, 0.08, 1.05));
		const deskLegGeo = track(new THREE.BoxGeometry(0.08, 0.74, 0.9));
		const monitorGeo = track(new THREE.BoxGeometry(0.95, 0.52, 0.05));
		const chairSeatGeo = track(new THREE.BoxGeometry(0.55, 0.08, 0.55));
		const chairBackGeo = track(new THREE.BoxGeometry(0.52, 0.55, 0.08));
		const potGeo = track(new THREE.CylinderGeometry(0.32, 0.24, 0.45, 12));
		const leafGeo = track(new THREE.DodecahedronGeometry(0.42, 0));

		const addWorkstation = (x: number, z: number, rotY: number, accent: string, label: string, useWalnut = false) => {
			const grp = new THREE.Group();
			grp.position.set(x, 0, z);
			grp.rotation.y = rotY;

			const top = new THREE.Mesh(deskTopGeo, useWalnut ? walnutMat : slateDeskMat);
			top.position.y = 0.76;
			top.castShadow = true;
			top.receiveShadow = true;
			grp.add(top);

			const legL = new THREE.Mesh(deskLegGeo, darkSteelMat);
			legL.position.set(-0.98, 0.37, 0);
			grp.add(legL);

			const legR = new THREE.Mesh(deskLegGeo, darkSteelMat);
			legR.position.set(0.98, 0.37, 0);
			grp.add(legR);

			const scrTex = track(createScreenTexture(label, accent, "LIVE TELEMETRY"));
			const scrMat = track(
				new THREE.MeshStandardMaterial({
					map: scrTex,
					emissive: accent,
					emissiveIntensity: 0.22,
					roughness: 0.2,
				})
			);
			const mon = new THREE.Mesh(monitorGeo, scrMat);
			mon.position.set(0, 1.12, -0.25);
			grp.add(mon);

			const seat = new THREE.Mesh(chairSeatGeo, creamChairMat);
			seat.position.set(0, 0.46, 0.72);
			grp.add(seat);

			const back = new THREE.Mesh(chairBackGeo, darkSteelMat);
			back.position.set(0, 0.76, 0.96);
			grp.add(back);

			scene.add(grp);
		};

		const addPlanter = (x: number, z: number) => {
			const pot = new THREE.Mesh(potGeo, plantPotMat);
			pot.position.set(x, 0.225, z);
			pot.castShadow = true;
			scene.add(pot);
			const foliage = new THREE.Mesh(leafGeo, foliageMat);
			foliage.position.set(x, 0.72, z);
			foliage.castShadow = true;
			scene.add(foliage);
		};

		// Interactive Zone Platforms & Borders
		const interactiveMeshes: THREE.Mesh[] = [];
		const zoneBorderMats = new Map<Exclude<OfficeZoneId, "overview">, THREE.MeshBasicMaterial>();

		for (const zone of OFFICE_ZONES) {
			const [cx, , cz] = zone.center;
			const [zw, zd] = zone.size;

			// Zone floor pad
			const padGeo = track(new THREE.BoxGeometry(zw, 0.06, zd));
			const padMat = track(
				new THREE.MeshStandardMaterial({
					color: zone.id === "founder_office" || zone.id === "hr_lounge" ? "#1d2438" : "#172033",
					roughness: 0.65,
					metalness: 0.15,
				})
			);
			const pad = new THREE.Mesh(padGeo, padMat);
			pad.position.set(cx, 0.03, cz);
			pad.receiveShadow = true;
			pad.userData = { zoneId: zone.id };
			scene.add(pad);
			interactiveMeshes.push(pad);

			// Subtle architectural accent trim around zone perimeter
			const borderGeo = track(new THREE.EdgesGeometry(new THREE.BoxGeometry(zw - 0.1, 0.08, zd - 0.1)));
			const lineMat = track(
				new THREE.LineBasicMaterial({
					color: zone.accentHex,
					transparent: true,
					opacity: 0.55,
				})
			);
			const border = new THREE.LineSegments(borderGeo, lineMat);
			border.position.set(cx, 0.07, cz);
			scene.add(border);

			// Highlight ring mesh for hover/selection feedback
			const ringGeo = track(new THREE.PlaneGeometry(zw, zd));
			const ringMat = track(
				new THREE.MeshBasicMaterial({
					color: zone.accentHex,
					transparent: true,
					opacity: 0.0,
					side: THREE.DoubleSide,
				})
			);
			const ring = new THREE.Mesh(ringGeo, ringMat);
			ring.rotation.x = -Math.PI / 2;
			ring.position.set(cx, 0.075, cz);
			scene.add(ring);
			zoneBorderMats.set(zone.id, ringMat);
		}

		// --- Zone-Specific Architectural Furnishings ---

		// 1. Founder Office: Glass partition, walnut executive desk, FounderAvatarSlot podium, lounge chairs
		const founderGlass = new THREE.Mesh(track(new THREE.BoxGeometry(10.8, 2.8, 0.14)), glassMat);
		founderGlass.position.set(-14, 1.4, -5.6);
		scene.add(founderGlass);
		addWorkstation(-14, -10.8, 0, "#eab308", "FOUNDER CONSOLE", true);
		// Temporary FounderAvatarSlot marker (swappable in G6.3)
		const founderSlotBase = new THREE.Mesh(track(new THREE.CylinderGeometry(0.58, 0.64, 0.1, 24)), goldMat);
		founderSlotBase.position.set(-14, 0.11, -9.6);
		scene.add(founderSlotBase);
		const founderPlaceholderBody = new THREE.Mesh(
			track(new THREE.CapsuleGeometry(0.28, 0.72, 6, 12)),
			track(new THREE.MeshStandardMaterial({ color: "#3f5e45", roughness: 0.45 }))
		);
		founderPlaceholderBody.position.set(-14, 0.92, -9.6);
		founderPlaceholderBody.castShadow = true;
		scene.add(founderPlaceholderBody);
		addPlanter(-18.6, -13.6);
		addPlanter(-9.4, -13.6);

		// 2. Meeting Room: Glass box + executive conference table + wall screen
		const meetGlassFront = new THREE.Mesh(track(new THREE.BoxGeometry(10.8, 2.8, 0.14)), glassMat);
		meetGlassFront.position.set(0, 1.4, -6.3);
		scene.add(meetGlassFront);
		const confTable = new THREE.Mesh(track(new THREE.CylinderGeometry(2.3, 2.3, 0.1, 28)), walnutMat);
		confTable.scale.set(1.55, 1, 0.85);
		confTable.position.set(0, 0.76, -10.5);
		confTable.castShadow = true;
		scene.add(confTable);
		for (let i = 0; i < 6; i++) {
			const angle = (i / 6) * Math.PI * 2;
			const ch = new THREE.Mesh(chairSeatGeo, creamChairMat);
			ch.position.set(Math.cos(angle) * 3.8, 0.46, -10.5 + Math.sin(angle) * 2.2);
			scene.add(ch);
		}
		const meetScreenTex = track(createScreenTexture("MEETING ROOM", "#6366f1", "DECISIONS & ACTION ITEMS"));
		const meetScreen = new THREE.Mesh(
			track(new THREE.BoxGeometry(4.4, 2.0, 0.1)),
			track(new THREE.MeshStandardMaterial({ map: meetScreenTex, emissive: "#6366f1", emissiveIntensity: 0.2 }))
		);
		meetScreen.position.set(0, 2.0, -14.5);
		scene.add(meetScreen);

		// 3. Command Centre: Curved 3-screen telemetry wall + 2 operator desks
		const cmdScreens = [
			{ x: 11.4, z: -13.2, ry: 0.35, title: "MAYURIX KPI" },
			{ x: 14, z: -13.8, ry: 0, title: "COMMAND CENTRE" },
			{ x: 16.6, z: -13.2, ry: -0.35, title: "SKANDORA REV" },
		];
		for (const sc of cmdScreens) {
			const tex = track(createScreenTexture(sc.title, "#38bdf8", "G5.5 ANALYTICS"));
			const panel = new THREE.Mesh(
				track(new THREE.BoxGeometry(2.5, 1.6, 0.1)),
				track(new THREE.MeshStandardMaterial({ map: tex, emissive: "#38bdf8", emissiveIntensity: 0.25 }))
			);
			panel.position.set(sc.x, 1.9, sc.z);
			panel.rotation.y = sc.ry;
			scene.add(panel);
		}
		addWorkstation(12.5, -9.2, 0, "#38bdf8", "ANALYTICS");
		addWorkstation(15.6, -9.2, 0, "#38bdf8", "ATTRIBUTION");

		// 4. Mayurix Studio: Lighting rigs + creative stations
		addWorkstation(-17.2, 0.5, 0.25, "#8b5cf6", "MAYURIX SCRIPT");
		addWorkstation(-13.8, 2.8, -0.25, "#8b5cf6", "STORY BIBLE");
		const studioRig = new THREE.Mesh(track(new THREE.CylinderGeometry(0.12, 0.45, 2.3, 12)), darkSteelMat);
		studioRig.position.set(-18.2, 1.15, 4.2);
		scene.add(studioRig);
		addPlanter(-11.8, -1.8);

		// 5. Production Studio: Render & QA bays
		addWorkstation(-6.5, 0.8, 0, "#a855f7", "FFMPEG RENDER");
		addWorkstation(-3.8, 2.6, Math.PI, "#a855f7", "VISUAL QA");

		// 6. Main Operations Floor: 4 collaborative workstations
		addWorkstation(3.4, 0.3, 0, "#0ea5e9", "OPS COO");
		addWorkstation(7.0, 0.3, 0, "#0ea5e9", "PARTNERSHIPS");
		addWorkstation(3.4, 3.3, Math.PI, "#0ea5e9", "TASK QUEUE");
		addWorkstation(7.0, 3.3, Math.PI, "#0ea5e9", "DELIVERABLES");

		// 7. Skandora Studio: Product showcase plinth + affiliate workstations
		const plinth = new THREE.Mesh(track(new THREE.BoxGeometry(2.0, 0.9, 1.4)), walnutMat);
		plinth.position.set(15.5, 0.45, 0.2);
		plinth.castShadow = true;
		scene.add(plinth);
		addWorkstation(13.8, 3.2, Math.PI, "#14b8a6", "SHOPEE MY");
		addWorkstation(17.2, 3.2, Math.PI, "#14b8a6", "LAZADA MY");
		addPlanter(19.2, -1.8);

		// 8. Research Lab
		addWorkstation(-16.4, 11.8, 0, "#22d3ee", "AI R&D LAB");
		addWorkstation(-12.6, 11.8, 0, "#22d3ee", "TREND SIGNALS");

		// 9. Finance / Governance
		addWorkstation(-6.0, 12.2, 0, "#22c55e", "FINANCE RM200", true);
		addWorkstation(-2.8, 12.2, 0, "#22c55e", "AUDIT CHAIN", true);

		// 10. IT / Infrastructure / Incidents (Server racks + ops desk)
		for (let r = 0; r < 3; r++) {
			const rack = new THREE.Mesh(track(new THREE.BoxGeometry(0.95, 2.2, 0.95)), darkSteelMat);
			rack.position.set(3.2 + r * 1.4, 1.1, 10.2);
			rack.castShadow = true;
			scene.add(rack);
			const led = new THREE.Mesh(
				track(new THREE.BoxGeometry(0.55, 0.08, 0.04)),
				track(new THREE.MeshBasicMaterial({ color: "#22c55e" }))
			);
			led.position.set(3.2 + r * 1.4, 1.85, 10.7);
			scene.add(led);
		}
		addWorkstation(6.5, 13.8, Math.PI, "#f59e0b", "D1 & QUEUES");

		// 11. HR & Lounge: Sofa, coffee bar, planters
		const sofa = new THREE.Mesh(track(new THREE.BoxGeometry(3.2, 0.72, 1.1)), creamChairMat);
		sofa.position.set(15.5, 0.36, 14.5);
		sofa.castShadow = true;
		scene.add(sofa);
		const coffeeTable = new THREE.Mesh(track(new THREE.BoxGeometry(1.8, 0.42, 0.9)), walnutMat);
		coffeeTable.position.set(15.5, 0.21, 12.8);
		scene.add(coffeeTable);
		addWorkstation(14.5, 10.4, 0, "#f97316", "PEOPLE & HR");
		addPlanter(19.0, 15.2);
		addPlanter(12.2, 15.2);

		// Raycasting for hover & click
		const raycaster = new THREE.Raycaster();
		const pointer = new THREE.Vector2();
		let currentHover: Exclude<OfficeZoneId, "overview"> | null = null;
		let pointerDownPos = { x: 0, y: 0 };

		const updatePointer = (ev: PointerEvent) => {
			const rect = renderer.domElement.getBoundingClientRect();
			pointer.x = ((ev.clientX - rect.left) / rect.width) * 2 - 1;
			pointer.y = -((ev.clientY - rect.top) / rect.height) * 2 + 1;
		};

		const onPointerMove = (ev: PointerEvent) => {
			updatePointer(ev);
			raycaster.setFromCamera(pointer, camera);
			const hits = raycaster.intersectObjects(interactiveMeshes, false);
			const hitId = (hits[0]?.object.userData?.zoneId as Exclude<OfficeZoneId, "overview">) || null;
			if (hitId !== currentHover) {
				currentHover = hitId;
				setHoveredZone(hitId);
				renderer.domElement.style.cursor = hitId ? "pointer" : "grab";
			}
		};

		const onPointerDown = (ev: PointerEvent) => {
			pointerDownPos = { x: ev.clientX, y: ev.clientY };
		};

		const onPointerUp = (ev: PointerEvent) => {
			const dx = ev.clientX - pointerDownPos.x;
			const dy = ev.clientY - pointerDownPos.y;
			if (Math.hypot(dx, dy) > 6) return; // Ignore orbit drags
			updatePointer(ev);
			raycaster.setFromCamera(pointer, camera);
			const hits = raycaster.intersectObjects(interactiveMeshes, false);
			const hitId = hits[0]?.object.userData?.zoneId as Exclude<OfficeZoneId, "overview"> | undefined;
			if (hitId) onSelectZone(hitId);
		};

		renderer.domElement.addEventListener("pointermove", onPointerMove);
		renderer.domElement.addEventListener("pointerdown", onPointerDown);
		renderer.domElement.addEventListener("pointerup", onPointerUp);

		const onResize = () => {
			if (!container) return;
			const w = container.clientWidth;
			const h = Math.max(1, container.clientHeight);
			camera.aspect = w / h;
			camera.updateProjectionMatrix();
			renderer.setSize(w, h);
		};
		window.addEventListener("resize", onResize);

		// Render loop + label projection
		let animId = 0;
		let lastTime = performance.now();
		let labelTick = 0;
		const projVec = new THREE.Vector3();

		const animate = (now: number) => {
			animId = requestAnimationFrame(animate);
			const dt = Math.min(0.05, (now - lastTime) / 1000);
			lastTime = now;

			const tween = cameraTweenRef.current;
			if (tween?.active) {
				tween.progress = Math.min(1, tween.progress + dt * 1.85);
				const ease = 1 - Math.pow(1 - tween.progress, 3);
				camera.position.lerpVectors(tween.startPos, tween.endPos, ease);
				controls.target.lerpVectors(tween.startTarget, tween.endTarget, ease);
				if (tween.progress >= 1) tween.active = false;
			}

			controls.update();

			// Update subtle highlight opacity
			for (const [zId, mat] of zoneBorderMats.entries()) {
				const isSel = selectedZoneRef.current === zId;
				const isHov = currentHover === zId;
				mat.opacity = isSel ? 0.16 : isHov ? 0.09 : 0.0;
			}

			renderer.render(scene, camera);

			// Project zone nameplates at ~15 Hz to keep React reconciliation light
			labelTick++;
			if (labelTick % 4 === 0 && container) {
				const cw = container.clientWidth;
				const ch = container.clientHeight;
				const nextLabels: ProjectedLabel[] = OFFICE_ZONES.map((z: OfficeZoneConfig) => {
					projVec.set(z.center[0], 2.1, z.center[2]);
					projVec.project(camera);
					const inFront = projVec.z < 1 && projVec.z > -1;
					const x = (projVec.x * 0.5 + 0.5) * cw;
					const y = (-projVec.y * 0.5 + 0.5) * ch;
					const visible = inFront && x > 40 && x < cw - 40 && y > 40 && y < ch - 40;
					return {
						id: z.id,
						name: z.shortName,
						x,
						y,
						visible,
						accentHex: z.accentHex,
						badge: getZoneBadge(z.id, metricsRef.current),
					};
				});
				setLabels(nextLabels);
			}
		};

		animId = requestAnimationFrame(animate);

		return () => {
			cancelAnimationFrame(animId);
			window.removeEventListener("resize", onResize);
			renderer.domElement.removeEventListener("webglcontextlost", handleContextLost);
			renderer.domElement.removeEventListener("pointermove", onPointerMove);
			renderer.domElement.removeEventListener("pointerdown", onPointerDown);
			renderer.domElement.removeEventListener("pointerup", onPointerUp);
			controls.dispose();
			for (const d of disposables) d.dispose();
			renderer.dispose();
			if (renderer.domElement.parentNode === container) {
				container.removeChild(renderer.domElement);
			}
		};
	}, [onSelectZone, onWebGLUnavailable, prefersReducedMotion]);

	return (
		<div
			ref={containerRef}
			style={{
				position: "relative",
				width: "100%",
				height: "100%",
				minHeight: 560,
				borderRadius: 12,
				overflow: "hidden",
				background: "#0b1020",
			}}
		>
			{labels.map(
				(lbl) =>
					lbl.visible && (
						<button
							key={lbl.id}
							type="button"
							onClick={() => onSelectZone(lbl.id)}
							style={{
								position: "absolute",
								left: lbl.x,
								top: lbl.y,
								transform: "translate(-50%, -50%)",
								display: "flex",
								alignItems: "center",
								gap: 6,
								padding: "4px 10px",
								borderRadius: 999,
								background:
									selectedZone === lbl.id || hoveredZone === lbl.id
										? "rgba(15, 23, 42, 0.96)"
										: "rgba(15, 23, 42, 0.78)",
								border: `1px solid ${selectedZone === lbl.id ? lbl.accentHex : "rgba(148, 163, 184, 0.3)"}`,
								color: "#f8fafc",
								fontSize: 11,
								fontWeight: 600,
								cursor: "pointer",
								backdropFilter: "blur(6px)",
								boxShadow: "0 4px 14px rgba(0,0,0,0.4)",
								whiteSpace: "nowrap",
							}}
						>
							<span
								style={{
									width: 7,
									height: 7,
									borderRadius: "50%",
									background: lbl.accentHex,
									display: "inline-block",
								}}
							/>
							<span>{lbl.name}</span>
							<span style={{ color: "#94a3b8", fontWeight: 500 }}>· {lbl.badge}</span>
						</button>
					)
			)}
		</div>
	);
}
