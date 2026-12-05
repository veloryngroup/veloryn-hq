import { useEffect, useRef, useState } from "react";
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { DRACOLoader } from "three/examples/jsm/loaders/DRACOLoader.js";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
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
	subtitle: string;
	x: number;
	y: number;
	visible: boolean;
	accentHex: string;
	badge: string;
}

function createTwilightSkyTexture(): THREE.CanvasTexture {
	const canvas = document.createElement("canvas");
	canvas.width = 512;
	canvas.height = 512;
	const ctx = canvas.getContext("2d");
	if (ctx) {
		const grad = ctx.createLinearGradient(0, 0, 0, 512);
		grad.addColorStop(0.0, "#070b1a");
		grad.addColorStop(0.35, "#151c3b");
		grad.addColorStop(0.56, "#2c224e");
		grad.addColorStop(0.72, "#9a4a24");
		grad.addColorStop(0.84, "#eab308");
		grad.addColorStop(1.0, "#0b1020");
		ctx.fillStyle = grad;
		ctx.fillRect(0, 0, 512, 512);
	}
	const tex = new THREE.CanvasTexture(canvas);
	tex.colorSpace = THREE.SRGBColorSpace;
	return tex;
}

function createCityTowerTexture(accent: string): THREE.CanvasTexture {
	const canvas = document.createElement("canvas");
	canvas.width = 128;
	canvas.height = 256;
	const ctx = canvas.getContext("2d");
	if (ctx) {
		ctx.fillStyle = "#0b1224";
		ctx.fillRect(0, 0, 128, 256);
		for (let y = 12; y < 244; y += 14) {
			for (let x = 10; x < 118; x += 16) {
				const lit = ((x * 7 + y * 13) % 11) < 5;
				if (lit) {
					ctx.fillStyle = (x + y) % 5 === 0 ? accent : "rgba(253, 230, 138, 0.65)";
					ctx.fillRect(x, y, 8, 7);
				}
			}
		}
	}
	const tex = new THREE.CanvasTexture(canvas);
	tex.colorSpace = THREE.SRGBColorSpace;
	return tex;
}

function createTerrazzoFloorTexture(): THREE.CanvasTexture {
	const canvas = document.createElement("canvas");
	canvas.width = 512;
	canvas.height = 512;
	const ctx = canvas.getContext("2d");
	if (ctx) {
		ctx.fillStyle = "#161e32";
		ctx.fillRect(0, 0, 512, 512);
		ctx.strokeStyle = "rgba(203, 213, 225, 0.05)";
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
	tex.repeat.set(9, 8);
	tex.colorSpace = THREE.SRGBColorSpace;
	return tex;
}

function createHerringboneOakTexture(): THREE.CanvasTexture {
	const canvas = document.createElement("canvas");
	canvas.width = 256;
	canvas.height = 256;
	const ctx = canvas.getContext("2d");
	if (ctx) {
		ctx.fillStyle = "#b88c63";
		ctx.fillRect(0, 0, 256, 256);
		ctx.strokeStyle = "rgba(92, 58, 33, 0.28)";
		ctx.lineWidth = 2;
		for (let y = 0; y < 256; y += 32) {
			for (let x = 0; x < 256; x += 32) {
				ctx.fillStyle = (x + y) % 64 === 0 ? "#c49a71" : "#ac8058";
				ctx.fillRect(x + 1, y + 1, 30, 14);
				ctx.fillRect(x + 1, y + 17, 14, 14);
				ctx.strokeRect(x, y, 32, 32);
			}
		}
	}
	const tex = new THREE.CanvasTexture(canvas);
	tex.wrapS = THREE.RepeatWrapping;
	tex.wrapT = THREE.RepeatWrapping;
	tex.repeat.set(4, 3);
	tex.colorSpace = THREE.SRGBColorSpace;
	return tex;
}

function createScreenTexture(title: string, accent: string, subtitle: string): THREE.CanvasTexture {
	const canvas = document.createElement("canvas");
	canvas.width = 512;
	canvas.height = 256;
	const ctx = canvas.getContext("2d");
	if (ctx) {
		ctx.fillStyle = "#080f20";
		ctx.fillRect(0, 0, 512, 256);
		ctx.fillStyle = accent;
		ctx.fillRect(0, 0, 512, 8);
		ctx.fillStyle = "#f8fafc";
		ctx.font = "bold 30px system-ui, sans-serif";
		ctx.fillText(title, 28, 62);
		ctx.fillStyle = "#94a3b8";
		ctx.font = "20px system-ui, sans-serif";
		ctx.fillText(subtitle, 28, 100);
		const heights = [48, 86, 64, 112, 92, 128, 98];
		heights.forEach((h, idx) => {
			ctx.fillStyle = idx % 2 === 0 ? accent : "rgba(148, 163, 184, 0.4)";
			ctx.fillRect(28 + idx * 64, 228 - h, 42, h);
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
	const [activeLabel, setActiveLabel] = useState<ProjectedLabel | null>(null);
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

	// Smooth camera preset transition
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
		renderer.toneMappingExposure = 1.15;
		container.appendChild(renderer.domElement);

		const handleContextLost = (e: Event) => {
			e.preventDefault();
			onWebGLUnavailable("WebGL context lost; falling back to 2D Management Console.");
		};
		renderer.domElement.addEventListener("webglcontextlost", handleContextLost);

		const scene = new THREE.Scene();
		scene.background = new THREE.Color("#0b1020");
		scene.fog = new THREE.FogExp2("#13172e", 0.0075);

		const camera = new THREE.PerspectiveCamera(
			45,
			container.clientWidth / Math.max(1, container.clientHeight),
			0.5,
			220
		);
		camera.position.set(...OVERVIEW_CAMERA.pos);
		cameraRef.current = camera;

		const controls = new OrbitControls(camera, renderer.domElement);
		controls.enableDamping = !prefersReducedMotion;
		controls.dampingFactor = 0.065;
		controls.maxPolarAngle = Math.PI / 2.22;
		controls.minPolarAngle = 0.22;
		controls.minDistance = 6.5;
		controls.maxDistance = 54;
		controls.target.set(...OVERVIEW_CAMERA.target);
		controls.update();
		controlsRef.current = controls;

		// --- 1. Twilight Sky Dome & Panoramic City Skyline ---
		const skyTex = track(createTwilightSkyTexture());
		const skyDome = new THREE.Mesh(
			track(new THREE.SphereGeometry(120, 32, 20)),
			track(new THREE.MeshBasicMaterial({ map: skyTex, side: THREE.BackSide, fog: false }))
		);
		scene.add(skyDome);

		const towerTexCyan = track(createCityTowerTexture("#38bdf8"));
		const towerTexAmber = track(createCityTowerTexture("#fbbf24"));
		const towerMatCyan = track(new THREE.MeshBasicMaterial({ map: towerTexCyan, fog: true }));
		const towerMatAmber = track(new THREE.MeshBasicMaterial({ map: towerTexAmber, fog: true }));
		for (let i = 0; i < 28; i++) {
			const angle = -Math.PI * 0.92 + (i / 27) * Math.PI * 1.15;
			const dist = 48 + (i % 3) * 9;
			const h = 16 + ((i * 7) % 24);
			const w = 3.2 + (i % 3) * 1.3;
			const tower = new THREE.Mesh(
				track(new THREE.BoxGeometry(w, h, w)),
				i % 2 === 0 ? towerMatCyan : towerMatAmber
			);
			tower.position.set(Math.cos(angle) * dist, h / 2 - 12, Math.sin(angle) * dist - 4);
			scene.add(tower);
		}

		// --- 2. Warm Twilight + Studio Lighting ---
		scene.add(new THREE.HemisphereLight("#e0e7ff", "#1e293b", 1.05));

		const sunKey = new THREE.DirectionalLight("#fde68a", 1.45);
		sunKey.position.set(16, 26, -18);
		if (!isLowPower) {
			sunKey.castShadow = true;
			sunKey.shadow.mapSize.set(2048, 2048);
			sunKey.shadow.camera.near = 4;
			sunKey.shadow.camera.far = 90;
			sunKey.shadow.camera.left = -28;
			sunKey.shadow.camera.right = 28;
			sunKey.shadow.camera.top = 24;
			sunKey.shadow.camera.bottom = -24;
			sunKey.shadow.bias = -0.0005;
		}
		scene.add(sunKey);

		const fillCool = new THREE.DirectionalLight("#93c5fd", 0.55);
		fillCool.position.set(-18, 14, 18);
		scene.add(fillCool);

		const cmdAmberLight = new THREE.PointLight("#f59e0b", 2.0, 14);
		cmdAmberLight.position.set(0, 1.8, -2.0);
		scene.add(cmdAmberLight);

		const founderWarmLight = new THREE.PointLight("#fef08a", 1.6, 15);
		founderWarmLight.position.set(-14.5, 3.6, -9.5);
		scene.add(founderWarmLight);

		const mayurixVioletLight = new THREE.PointLight("#c084fc", 1.7, 15);
		mayurixVioletLight.position.set(14.5, 3.5, -8.0);
		scene.add(mayurixVioletLight);

		// --- 3. Architectural Materials ---
		const floorTex = track(createTerrazzoFloorTexture());
		const oakTex = track(createHerringboneOakTexture());
		const mainDeckMat = track(new THREE.MeshStandardMaterial({ map: floorTex, roughness: 0.55, metalness: 0.14 }));
		const lowerDeckMat = track(new THREE.MeshStandardMaterial({ color: "#11182c", roughness: 0.65, metalness: 0.18 }));
		const oakMat = track(new THREE.MeshStandardMaterial({ map: oakTex, roughness: 0.48, metalness: 0.05 }));
		const glassMat = track(
			new THREE.MeshPhysicalMaterial({
				color: "#bae6fd",
				transparent: true,
				opacity: 0.2,
				roughness: 0.08,
				metalness: 0.1,
			})
		);
		const darkSteelMat = track(new THREE.MeshStandardMaterial({ color: "#0f172a", roughness: 0.35, metalness: 0.65 }));
		const slateWoodMat = track(new THREE.MeshStandardMaterial({ color: "#334155", roughness: 0.55, metalness: 0.15 }));
		const walnutMat = track(new THREE.MeshStandardMaterial({ color: "#6b4c35", roughness: 0.5, metalness: 0.08 }));
		const creamFabricMat = track(new THREE.MeshStandardMaterial({ color: "#e2e8f0", roughness: 0.78 }));
		const violetCoveMat = track(new THREE.MeshStandardMaterial({ color: "#4c1d95", roughness: 0.5 }));
		const lilacWallMat = track(new THREE.MeshStandardMaterial({ color: "#d8cce8", roughness: 0.55 }));
		const brassMat = track(new THREE.MeshStandardMaterial({ color: "#d4af37", roughness: 0.25, metalness: 0.8 }));
		const plantPotMat = track(new THREE.MeshStandardMaterial({ color: "#334155", roughness: 0.6 }));
		const foliageMat = track(new THREE.MeshStandardMaterial({ color: "#1f7a4c", roughness: 0.68 }));

		// --- 4. Curved Penthouse Campus Deck & Split-Level Lower Tech Terrace ---
		// Upper curved main penthouse floor (semi-elliptical/curved north arc + clean south promenade)
		const upperDeck = new THREE.Mesh(track(new THREE.CylinderGeometry(24.5, 24.5, 0.35, 64)), mainDeckMat);
		upperDeck.scale.set(1.04, 1, 0.74);
		upperDeck.position.set(0, -0.175, -1.5);
		upperDeck.receiveShadow = true;
		scene.add(upperDeck);

		// Panoramic Curved Curtain Wall Mullions along the north skyline arc
		for (let i = 0; i <= 22; i++) {
			const ang = -Math.PI + (i / 22) * Math.PI;
			const mx = Math.cos(ang) * 25.4;
			const mz = Math.sin(ang) * 18.0 - 1.5;
			const mullion = new THREE.Mesh(track(new THREE.BoxGeometry(0.18, 4.6, 0.24)), darkSteelMat);
			mullion.position.set(mx, 2.3, mz);
			mullion.rotation.y = -ang;
			scene.add(mullion);
		}
		// Curved panoramic glass ribbon
		const curtainGlass = new THREE.Mesh(
			track(new THREE.CylinderGeometry(25.3, 25.3, 4.4, 48, 1, true, Math.PI * 0.5, Math.PI)),
			glassMat
		);
		curtainGlass.scale.set(1.0, 1, 0.71);
		curtainGlass.position.set(0, 2.2, -1.5);
		scene.add(curtainGlass);

		// Lower Split-Level Tech Terrace (y = -2.0) + Two Broad Architectural Staircases
		const lowerTerrace = new THREE.Mesh(track(new THREE.BoxGeometry(28, 0.4, 11.5)), lowerDeckMat);
		lowerTerrace.position.set(0, -2.2, 18.5);
		lowerTerrace.receiveShadow = true;
		scene.add(lowerTerrace);

		const buildStaircase = (sx: number) => {
			for (let s = 0; s < 8; s++) {
				const step = new THREE.Mesh(track(new THREE.BoxGeometry(4.2, 0.25, 0.55)), slateWoodMat);
				step.position.set(sx, -0.125 - s * 0.25, 11.8 + s * 0.52);
				step.receiveShadow = true;
				scene.add(step);
			}
		};
		buildStaircase(-11.5);
		buildStaircase(11.5);

		// --- 5. Interactive Zone Pads (Hover/Selected feedback only — clean world) ---
		const interactiveMeshes: THREE.Mesh[] = [];
		const zoneHighlightMats = new Map<Exclude<OfficeZoneId, "overview">, THREE.MeshBasicMaterial>();

		for (const zone of OFFICE_ZONES) {
			const [cx, cy, cz] = zone.center;
			const [zw, zd] = zone.size;
			const isCircular = zone.id === "command_centre";
			const padGeo = isCircular
				? track(new THREE.CylinderGeometry(4.6, 4.6, 0.08, 48))
				: track(new THREE.BoxGeometry(zw, 0.06, zd));

			const padMat =
				zone.id === "founder_office" || zone.id === "finance_governance"
					? oakMat
					: track(
							new THREE.MeshStandardMaterial({
								color: zone.id === "mayurix_studio" ? "#271b45" : "#182238",
								roughness: 0.62,
								metalness: 0.14,
							})
						);

			const pad = new THREE.Mesh(padGeo, padMat);
			pad.position.set(cx, cy + 0.03, cz);
			pad.receiveShadow = true;
			pad.userData = { zoneId: zone.id };
			scene.add(pad);
			interactiveMeshes.push(pad);

			const hlGeo = isCircular
				? track(new THREE.RingGeometry(4.35, 4.75, 48))
				: track(new THREE.PlaneGeometry(zw, zd));
			const hlMat = track(
				new THREE.MeshBasicMaterial({
					color: zone.accentHex,
					transparent: true,
					opacity: 0.0,
					side: THREE.DoubleSide,
				})
			);
			const hl = new THREE.Mesh(hlGeo, hlMat);
			hl.rotation.x = -Math.PI / 2;
			hl.position.set(cx, cy + 0.08, cz);
			scene.add(hl);
			zoneHighlightMats.set(zone.id, hlMat);
		}

		// --- 6. Shared Furniture & Vegetation Builders ---
		const deskTopGeo = track(new THREE.BoxGeometry(2.1, 0.08, 1.0));
		const monitorGeo = track(new THREE.BoxGeometry(0.95, 0.52, 0.05));
		const chairSeatGeo = track(new THREE.BoxGeometry(0.55, 0.08, 0.55));
		const potGeo = track(new THREE.CylinderGeometry(0.32, 0.24, 0.48, 12));
		const leafGeo = track(new THREE.DodecahedronGeometry(0.45, 0));

		const addDesk = (x: number, y: number, z: number, ry: number, accent: string, label: string, walnut = false) => {
			const grp = new THREE.Group();
			grp.position.set(x, y, z);
			grp.rotation.y = ry;
			const top = new THREE.Mesh(deskTopGeo, walnut ? walnutMat : slateWoodMat);
			top.position.y = 0.76;
			top.castShadow = true;
			grp.add(top);

			const scrTex = track(createScreenTexture(label, accent, "LIVE G0-G5 STATE"));
			const mon = new THREE.Mesh(
				monitorGeo,
				track(new THREE.MeshStandardMaterial({ map: scrTex, emissive: accent, emissiveIntensity: 0.24 }))
			);
			mon.position.set(0, 1.12, -0.24);
			grp.add(mon);

			const seat = new THREE.Mesh(chairSeatGeo, creamFabricMat);
			seat.position.set(0, 0.46, 0.72);
			grp.add(seat);
			scene.add(grp);
		};

		const addPlant = (x: number, y: number, z: number) => {
			const pot = new THREE.Mesh(potGeo, plantPotMat);
			pot.position.set(x, y + 0.24, z);
			pot.castShadow = true;
			scene.add(pot);
			const leaf = new THREE.Mesh(leafGeo, foliageMat);
			leaf.position.set(x, y + 0.78, z);
			leaf.castShadow = true;
			scene.add(leaf);
		};

		// --- 7. Hero Zone Builds (Matching Reference Screenshots) ---

		// A. CENTRAL CIRCULAR GLASS COMMAND CENTRE (media_1796455557272_ce403760.jpg)
		const amberFloorRing = new THREE.Mesh(
			track(new THREE.TorusGeometry(4.58, 0.08, 12, 64)),
			track(new THREE.MeshBasicMaterial({ color: "#f59e0b" }))
		);
		amberFloorRing.rotation.x = Math.PI / 2;
		amberFloorRing.position.set(0, 0.09, -2.0);
		scene.add(amberFloorRing);

		const rotundaGlass = new THREE.Mesh(
			track(new THREE.CylinderGeometry(4.55, 4.55, 2.7, 48, 1, true, Math.PI * 0.22, Math.PI * 1.56)),
			glassMat
		);
		rotundaGlass.position.set(0, 1.35, -2.0);
		scene.add(rotundaGlass);

		for (let i = 0; i < 3; i++) {
			const ang = -Math.PI * 0.65 + i * 0.65;
			addDesk(Math.sin(ang) * 2.3, 0, -2.0 - Math.cos(ang) * 2.1, -ang, "#38bdf8", ["MAYURIX KPI", "COMMAND HUB", "SKANDORA REV"][i] || "KPI");
		}

		// Subtle animated cyan holographic orbital ring above Command Centre
		const holoGroup = new THREE.Group();
		holoGroup.position.set(0, 3.35, -2.0);
		const holoRing1 = new THREE.Mesh(
			track(new THREE.TorusGeometry(1.75, 0.03, 10, 48)),
			track(new THREE.MeshBasicMaterial({ color: "#38bdf8", transparent: true, opacity: 0.7 }))
		);
		holoRing1.rotation.x = Math.PI / 2;
		holoGroup.add(holoRing1);
		const holoRing2 = new THREE.Mesh(
			track(new THREE.TorusGeometry(1.05, 0.025, 10, 36)),
			track(new THREE.MeshBasicMaterial({ color: "#7dd3fc", transparent: true, opacity: 0.6 }))
		);
		holoRing2.rotation.x = Math.PI / 2.6;
		holoGroup.add(holoRing2);
		scene.add(holoGroup);

		// B. FOUNDER EXECUTIVE OFFICE (Blender 5.3.0 + Curated CC0 PBR GLB Pilot)
		const founderFallbackGroup = new THREE.Group();
		scene.add(founderFallbackGroup);

		// Swappable FounderAvatarSlot marker (canonical green-jacket silhouette until G6.3)
		const founderSlotGroup = new THREE.Group();
		founderSlotGroup.position.set(-14.5, 0.08, -12.05);
		const founderBase = new THREE.Mesh(track(new THREE.CylinderGeometry(0.5, 0.56, 0.06, 24)), brassMat);
		founderSlotGroup.add(founderBase);
		const founderBody = new THREE.Mesh(
			track(new THREE.CapsuleGeometry(0.24, 0.65, 6, 12)),
			track(new THREE.MeshStandardMaterial({ color: "#43533d", roughness: 0.48 }))
		);
		founderBody.position.y = 0.78;
		founderBody.castShadow = !isLowPower;
		founderSlotGroup.add(founderBody);
		scene.add(founderSlotGroup);

		// Warm executive key light for the Founder Office PBR materials
		const founderInteriorLight = new THREE.PointLight("#ffe6bf", 18, 15, 1.5);
		founderInteriorLight.position.set(-14.5, 2.95, -9.5);
		scene.add(founderInteriorLight);

		let disposed = false;
		const dracoLoader = track(new DRACOLoader());
		dracoLoader.setDecoderPath("/draco/");
		const gltfLoader = new GLTFLoader();
		gltfLoader.setDRACOLoader(dracoLoader);

		gltfLoader.load(
			"/assets/rooms/founder_office.glb",
			(gltf) => {
				if (disposed) return;
				const roomRoot = gltf.scene;
				roomRoot.position.set(-14.5, 0.08, -9.5);

				roomRoot.traverse((child) => {
					if (child.name === "FOUNDER_AVATAR_SLOT") {
						const wp = new THREE.Vector3();
						child.getWorldPosition(wp);
						founderSlotGroup.position.set(wp.x, 0.08, wp.z);
					}
					if (child.name === "Ceiling_Slab" || child.name === "Skyline_Backdrop") {
						child.visible = false;
					}
					if ((child as THREE.Mesh).isMesh) {
						const mesh = child as THREE.Mesh;
						mesh.userData = { ...mesh.userData, zoneId: "founder_office" as const };
						const isGlass = mesh.name.includes("Glass");
						mesh.castShadow = !isLowPower && !isGlass;
						mesh.receiveShadow = true;
						interactiveMeshes.push(mesh);

						if (mesh.geometry) track(mesh.geometry);
						const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
						for (const m of mats) {
							if (!m) continue;
							track(m);
							const std = m as THREE.MeshStandardMaterial;
							if (std.map) track(std.map);
							if (std.roughnessMap) track(std.roughnessMap);
							if (std.normalMap) track(std.normalMap);
						}
					}
				});

				scene.add(roomRoot);
			},
			undefined,
			(err) => {
				console.warn("Founder Office GLB load failed; using minimal fallback:", err);
				const fbBookcase = new THREE.Mesh(track(new THREE.BoxGeometry(6.8, 3.2, 0.5)), slateWoodMat);
				fbBookcase.position.set(-14.5, 1.6, -13.1);
				founderFallbackGroup.add(fbBookcase);
				addDesk(-14.5, 0, -10.4, 0, "#ca8a04", "FOUNDER CONSOLE", true);
			}
		);

		// C. MAYURIX WORLDS CREATIVE STUDIO (media_1796455557269_7765a4fe.png)
		const mayCoveWall = new THREE.Mesh(
			track(new THREE.CylinderGeometry(5.1, 5.1, 2.8, 28, 1, true, -Math.PI * 0.45, Math.PI * 0.9)),
			lilacWallMat
		);
		mayCoveWall.position.set(14.5, 1.4, -8.0);
		scene.add(mayCoveWall);
		const mayCoveRing = new THREE.Mesh(
			track(new THREE.TorusGeometry(4.95, 0.07, 10, 48, Math.PI * 0.9)),
			track(new THREE.MeshBasicMaterial({ color: "#fde68a" }))
		);
		mayCoveRing.rotation.x = Math.PI / 2;
		mayCoveRing.rotation.z = -Math.PI * 0.45;
		mayCoveRing.position.set(14.5, 2.78, -8.0);
		scene.add(mayCoveRing);
		const mayLounge = new THREE.Mesh(track(new THREE.CylinderGeometry(1.4, 1.4, 0.55, 20)), violetCoveMat);
		mayLounge.position.set(11.8, 0.275, -6.4);
		scene.add(mayLounge);
		addDesk(15.2, 0, -8.5, -0.35, "#8b5cf6", "MAYURIX DRAMA");

		// D. MEETING ROOM
		const meetGlass = new THREE.Mesh(track(new THREE.BoxGeometry(8.2, 2.5, 0.12)), glassMat);
		meetGlass.position.set(-11.5, 1.25, 5.1);
		scene.add(meetGlass);
		const ovalTbl = new THREE.Mesh(track(new THREE.CylinderGeometry(1.9, 1.9, 0.1, 28)), walnutMat);
		ovalTbl.scale.set(1.5, 1, 0.8);
		ovalTbl.position.set(-11.5, 0.76, 1.5);
		ovalTbl.castShadow = true;
		scene.add(ovalTbl);
		const meetScreen = new THREE.Mesh(
			track(new THREE.BoxGeometry(3.6, 1.7, 0.1)),
			track(new THREE.MeshStandardMaterial({ map: track(createScreenTexture("MEETING ROOM", "#6366f1", "DECISIONS & ACTIONS")) }))
		);
		meetScreen.position.set(-11.5, 1.85, -1.9);
		scene.add(meetScreen);

		// E. PRODUCTION STUDIO
		addDesk(13.2, 0, 1.2, 0, "#a855f7", "FFMPEG RENDER");
		addDesk(16.0, 0, 2.2, Math.PI, "#a855f7", "VISUAL QA");

		// F. MAIN OPERATIONS FLOOR
		addDesk(-2.4, 0, 6.8, 0.18, "#0ea5e9", "AG-COO-001");
		addDesk(2.4, 0, 6.8, -0.18, "#0ea5e9", "TASK QUEUE");

		// G. SKANDORA PICKS COMMERCE STUDIO (Illuminated Product Plinths)
		for (let p = 0; p < 3; p++) {
			const plinth = new THREE.Mesh(track(new THREE.BoxGeometry(1.05, 0.95, 1.05)), slateWoodMat);
			plinth.position.set(10.5 + p * 1.9, 0.475, 8.2);
			plinth.castShadow = true;
			scene.add(plinth);
			const itemProp = new THREE.Mesh(
				track(new THREE.CylinderGeometry(0.18, 0.18, 0.36, 14)),
				track(new THREE.MeshStandardMaterial({ color: "#14b8a6", emissive: "#0d9488", emissiveIntensity: 0.35 }))
			);
			itemProp.position.set(10.5 + p * 1.9, 1.13, 8.2);
			scene.add(itemProp);
		}
		addDesk(12.5, 0, 11.2, Math.PI, "#14b8a6", "SHOPEE + LAZADA MY");

		// H. HR LOUNGE (Curved white sectional sofa matching media_1796455557272_ce403760.jpg left)
		const curvedSofa = new THREE.Mesh(
			track(new THREE.TorusGeometry(2.6, 0.48, 12, 24, Math.PI * 0.95)),
			creamFabricMat
		);
		curvedSofa.rotation.x = Math.PI / 2;
		curvedSofa.rotation.z = Math.PI * 0.25;
		curvedSofa.position.set(-18.5, 0.45, 7.6);
		curvedSofa.castShadow = true;
		scene.add(curvedSofa);
		addPlant(-21.2, 0, 10.6);
		addPlant(-15.8, 0, 4.4);

		// I. FINANCE & GOVERNANCE
		addDesk(-11.0, 0, 10.2, 0, "#22c55e", "LEDGER RM200", true);

		// J. LOWER TECH TERRACE: RESEARCH LAB & IT/INCIDENT SERVER RACKS (y = -2.0)
		addDesk(-9.0, -2.0, 18.2, 0, "#22d3ee", "WORKERS AI");
		addDesk(-6.0, -2.0, 18.2, 0, "#22d3ee", "MODEL QUOTAS");

		for (let r = 0; r < 5; r++) {
			const rack = new THREE.Mesh(track(new THREE.BoxGeometry(0.95, 2.3, 0.95)), darkSteelMat);
			rack.position.set(4.8 + r * 1.35, -0.85, 16.5);
			rack.castShadow = true;
			scene.add(rack);
			const led = new THREE.Mesh(
				track(new THREE.BoxGeometry(0.6, 0.08, 0.05)),
				track(new THREE.MeshBasicMaterial({ color: "#38bdf8" }))
			);
			led.position.set(4.8 + r * 1.35, -0.1, 17.0);
			scene.add(led);
		}
		addDesk(7.5, -2.0, 20.0, Math.PI, "#f59e0b", "D1 & KILL SWITCH");

		// --- 8. Raycasting (Hover & Click) ---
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
			if (Math.hypot(dx, dy) > 6) return;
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

		// --- 9. Render Loop (Clean Hover/Selected Label Only) ---
		let animId = 0;
		let lastTime = performance.now();
		let labelTick = 0;
		const projVec = new THREE.Vector3();

		const animate = (now: number) => {
			animId = requestAnimationFrame(animate);
			const dt = Math.min(0.05, (now - lastTime) / 1000);
			lastTime = now;

			if (!prefersReducedMotion) {
				holoGroup.rotation.y += dt * 0.28;
			}

			const tween = cameraTweenRef.current;
			if (tween?.active) {
				tween.progress = Math.min(1, tween.progress + dt * 1.85);
				const ease = 1 - (1 - tween.progress) ** 3;
				camera.position.lerpVectors(tween.startPos, tween.endPos, ease);
				controls.target.lerpVectors(tween.startTarget, tween.endTarget, ease);
				if (tween.progress >= 1) tween.active = false;
			}

			controls.update();

			for (const [zId, mat] of zoneHighlightMats.entries()) {
				const isSel = selectedZoneRef.current === zId;
				const isHov = currentHover === zId;
				mat.opacity = isSel ? 0.16 : isHov ? 0.1 : 0.0;
			}

			renderer.render(scene, camera);

			// Clean UI: project ONLY hovered or selected zone label
			labelTick++;
			if (labelTick % 3 === 0 && container) {
				const focusId =
					currentHover ||
					(selectedZoneRef.current !== "overview" ? selectedZoneRef.current : null);
				if (!focusId) {
					setActiveLabel(null);
				} else {
					const z: OfficeZoneConfig | undefined = OFFICE_ZONES.find((item) => item.id === focusId);
					if (z) {
						projVec.set(z.center[0], z.center[1] + 2.4, z.center[2]);
						projVec.project(camera);
						const cw = container.clientWidth;
						const ch = container.clientHeight;
						const x = (projVec.x * 0.5 + 0.5) * cw;
						const y = (-projVec.y * 0.5 + 0.5) * ch;
						const visible = projVec.z < 1 && projVec.z > -1;
						setActiveLabel({
							id: z.id,
							name: z.name,
							subtitle: z.subtitle,
							x,
							y,
							visible,
							accentHex: z.accentHex,
							badge: getZoneBadge(z.id, metricsRef.current),
						});
					}
				}
			}
		};

		animId = requestAnimationFrame(animate);

		return () => {
			disposed = true;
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
				minHeight: 600,
				borderRadius: 14,
				overflow: "hidden",
				background: "#0b1020",
			}}
		>
			{activeLabel?.visible && (
				<div
					style={{
						position: "absolute",
						left: activeLabel.x,
						top: activeLabel.y,
						transform: "translate(-50%, -100%)",
						pointerEvents: "none",
						display: "flex",
						alignItems: "center",
						gap: 8,
						padding: "6px 12px",
						borderRadius: 10,
						background: "rgba(9, 14, 30, 0.88)",
						border: `1px solid ${activeLabel.accentHex}`,
						color: "#f8fafc",
						fontSize: 12,
						backdropFilter: "blur(8px)",
						boxShadow: "0 8px 24px rgba(0,0,0,0.45)",
						whiteSpace: "nowrap",
					}}
				>
					<span
						style={{
							width: 8,
							height: 8,
							borderRadius: "50%",
							background: activeLabel.accentHex,
							display: "inline-block",
						}}
					/>
					<strong>{activeLabel.name}</strong>
					<span style={{ color: "#94a3b8" }}>· {activeLabel.badge}</span>
				</div>
			)}
			{hoveredZone === null && selectedZone === "overview" && (
				<div
					style={{
						position: "absolute",
						left: 16,
						bottom: 16,
						padding: "6px 12px",
						borderRadius: 8,
						background: "rgba(9, 14, 30, 0.72)",
						border: "1px solid rgba(148, 163, 184, 0.2)",
						color: "#cbd5e1",
						fontSize: 11,
						pointerEvents: "none",
						backdropFilter: "blur(6px)",
					}}
				>
					Drag to orbit · Scroll to zoom · Click any room or use the quick-jump bar below
				</div>
			)}
		</div>
	);
}
