import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from "react";
import * as THREE from "three";
import { getLensOptics, StereoLensRenderer } from "../vr/stereo";
import type { VrLensProfileId } from "@/lib/powerFeatures";
import { VrSpatialKeyboard } from "@/vr/VrSpatialKeyboard";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { XRHandModelFactory } from "three/examples/jsm/webxr/XRHandModelFactory.js";

import {
  computeRelativeHeadPose,
  getScreenOrientationAngle,
  type GyroCalibration,
  type HeadPose,
} from "@/lib/vrGyro";

export type HandControlState = {
  active: boolean;
  x: number; // normalized 0..1 screen coords
  y: number; // normalized 0..1 screen coords
  pinch: boolean;
  gesture: "none" | "point" | "pinch" | "tap" | "palm" | "fist" | "swipe-left" | "swipe-right";
};

export type XrStatus = {
  supported: boolean;
  active: boolean;
  message?: string;
};

export type ModelStatus = {
  state: "loading" | "ready" | "fallback";
  progress: number;
  meshCount?: number;
};

export type VrCockpitCanvasHandle = {
  enterWebXr: () => Promise<void>;
  exitWebXr: () => Promise<void>;
  resetView: () => void;
  recenterGyro: () => void;
};

export type VrCockpitCanvasProps = {
  agentColor: string;
  agentsActive: boolean;
  spatialMode: boolean;
  vrFov: number;
  gyroEnabled: boolean;
  gazeDwellEnabled?: boolean;
  zenMode: boolean;
  vrStereo: boolean;
  ipdMm: number;
  lensProfile?: VrLensProfileId;
  /** Prostorova klavesnice ve scene (stereo VR). */
  spatialKeyboard?: boolean;
  onSpatialKey?: (key: string) => void;
  holoDepthFactor?: number;
  interactive3d: boolean;
  show3dPanels: boolean;
  handControl?: HandControlState | null;
  onXrStatusChange?: (status: XrStatus) => void;
  onModelStatusChange?: (status: ModelStatus) => void;
  onHover3dPanel?: (panelId: string | null) => void;
  onSelect3dPanel?: (panelId: string) => void;
  onGyroPoseChange?: (pose: HeadPose) => void;
  onGazeProgressChange?: (progress: number) => void;
};

const MODEL_URL = "/models/vr_cockpit.glb";

const _targetLook = new THREE.Vector3();
const _handWorldTarget = new THREE.Vector3();
const _rayNdc = new THREE.Vector2();

function detectSoftwareWebGL(): boolean {
  try {
    const probeCanvas = document.createElement("canvas");
    const gl = probeCanvas.getContext("webgl2") ?? probeCanvas.getContext("webgl");
    if (!gl) return true;
    const ext = gl.getExtension("WEBGL_debug_renderer_info");
    const rendererStr = String(
      ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER)
    );
    gl.getExtension("WEBGL_lose_context")?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(rendererStr);
  } catch {
    return true;
  }
}

function findPanelIdFromObject(obj: THREE.Object3D | null): string | null {
  let curr: THREE.Object3D | null = obj;
  while (curr) {
    if (curr.name) {
      const m = curr.name.match(/^part_(W\d{2})$/);
      if (m) return m[1];
      if (curr.name === "part_navigace_horní") return "NAV_TOP";
      if (curr.name === "part_navigace_spodní") return "NAV_BOTTOM";
      if (curr.name === "part_značka") return "BRAND";
    }
    curr = curr.parent;
  }
  return null;
}

function hasAncestorMatching(obj: THREE.Object3D | null, pattern: RegExp): boolean {
  let curr: THREE.Object3D | null = obj;
  while (curr) {
    if (curr.name && pattern.test(curr.name)) return true;
    curr = curr.parent;
  }
  return false;
}

function createCyberpunkSkyTexture(maxAniso = 4): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 2048;
  canvas.height = 1024;
  const ctx = canvas.getContext("2d");
  if (ctx) {
    // Deep cosmic midnight sky gradient with rich atmospheric horizon
    const sky = ctx.createLinearGradient(0, 0, 0, 1024);
    sky.addColorStop(0, "#010510");
    sky.addColorStop(0.32, "#04122b");
    sky.addColorStop(0.62, "#082d5e");
    sky.addColorStop(0.79, "#1170b8");
    sky.addColorStop(0.86, "#2ad4ff");
    sky.addColorStop(0.92, "#0b284d");
    sky.addColorStop(1, "#020816");
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, 2048, 1024);

    // Volumetric deep-space cyan & violet nebula clouds
    const nebula1 = ctx.createRadialGradient(540, 260, 30, 540, 260, 520);
    nebula1.addColorStop(0, "rgba(76, 208, 255, 0.24)");
    nebula1.addColorStop(0.5, "rgba(88, 72, 214, 0.12)");
    nebula1.addColorStop(1, "rgba(2, 8, 22, 0)");
    ctx.fillStyle = nebula1;
    ctx.fillRect(0, 0, 2048, 1024);

    // Glowing cyan-blue planetary horizon arc on right-center
    const planetGlow = ctx.createRadialGradient(1580, 510, 70, 1580, 510, 580);
    planetGlow.addColorStop(0, "rgba(145, 244, 255, 0.78)");
    planetGlow.addColorStop(0.38, "rgba(42, 178, 255, 0.42)");
    planetGlow.addColorStop(0.72, "rgba(14, 72, 168, 0.15)");
    planetGlow.addColorStop(1, "rgba(2, 10, 28, 0)");
    ctx.fillStyle = planetGlow;
    ctx.fillRect(0, 0, 2048, 1024);

    // Concentric planetary ring bands & limb highlight
    ctx.save();
    ctx.translate(1660, 680);
    ctx.rotate(-0.24);
    for (let r = 0; r < 3; r++) {
      ctx.beginPath();
      ctx.ellipse(0, 0, 520 + r * 34, 105 + r * 10, 0, Math.PI * 1.04, Math.PI * 1.92);
      ctx.strokeStyle =
        r === 1 ? "rgba(255, 168, 76, 0.36)" : `rgba(116, 236, 255, ${0.42 - r * 0.1})`;
      ctx.lineWidth = r === 0 ? 5 : 2.5;
      ctx.stroke();
    }
    ctx.restore();

    ctx.save();
    ctx.beginPath();
    ctx.arc(1660, 680, 420, Math.PI * 1.05, Math.PI * 1.84);
    ctx.strokeStyle = "rgba(162, 246, 255, 0.86)";
    ctx.lineWidth = 7;
    ctx.shadowColor = "#38dfff";
    ctx.shadowBlur = 28;
    ctx.stroke();
    ctx.restore();

    // Horizon atmospheric bloom band with warm amber under-glow
    const horizon = ctx.createRadialGradient(1024, 790, 50, 1024, 790, 920);
    horizon.addColorStop(0, "rgba(86, 232, 255, 0.62)");
    horizon.addColorStop(0.38, "rgba(28, 142, 240, 0.32)");
    horizon.addColorStop(0.7, "rgba(255, 128, 36, 0.12)");
    horizon.addColorStop(1, "rgba(3, 12, 28, 0)");
    ctx.fillStyle = horizon;
    ctx.fillRect(0, 420, 2048, 604);

    // Crisp multi-magnitude starfield & orbital telemetry beacons
    for (let i = 0; i < 240; i++) {
      const sx = (i * 251 + 43) % 2048;
      const sy = (i * 113 + 19) % 560;
      const r = i % 7 === 0 ? 2.1 : i % 3 === 0 ? 1.4 : 0.85;
      ctx.fillStyle =
        i % 19 === 0
          ? "rgba(255, 194, 112, 0.9)"
          : `rgba(190, 244, 255, ${0.28 + (i % 5) * 0.14})`;
      ctx.beginPath();
      ctx.arc(sx, sy, r, 0, Math.PI * 2);
      ctx.fill();
    }

    // Distant background skyscraper layer for atmospheric depth parallax
    for (let b = 0; b < 28; b++) {
      const bx = (b * 74 + 12) % 2020;
      const bw = 36 + (b % 4) * 14;
      const bh = 160 + ((b * 47) % 220);
      const by = 960 - bh;
      ctx.fillStyle = "rgba(6, 24, 52, 0.72)";
      ctx.fillRect(bx, by, bw, bh);
    }

    // Foreground neon cyberpunk skyscraper silhouettes
    const towers = [
      { x: 24, w: 86, h: 540 },
      { x: 122, w: 68, h: 450 },
      { x: 204, w: 58, h: 590 },
      { x: 280, w: 92, h: 400 },
      { x: 392, w: 72, h: 320 },
      { x: 540, w: 54, h: 255 },
      { x: 810, w: 48, h: 215 },
      { x: 1160, w: 58, h: 240 },
      { x: 1420, w: 74, h: 315 },
      { x: 1540, w: 80, h: 435 },
      { x: 1640, w: 94, h: 575 },
      { x: 1754, w: 72, h: 485 },
      { x: 1846, w: 82, h: 600 },
      { x: 1944, w: 78, h: 460 },
    ];

    for (let t = 0; t < towers.length; t++) {
      const { x, w, h } = towers[t];
      const y = 965 - h;
      const grad = ctx.createLinearGradient(x, y, x + w, 965);
      grad.addColorStop(0, "#0e2f63");
      grad.addColorStop(0.5, "#071a3a");
      grad.addColorStop(1, "#020a1a");
      ctx.fillStyle = grad;
      ctx.fillRect(x, y, w, h);

      // Spire antenna & beacon
      ctx.fillStyle = "#66ecff";
      ctx.fillRect(x + w / 2 - 1.5, y - 44, 3, 44);
      ctx.fillStyle = t % 2 === 0 ? "#ff9436" : "#56f5ab";
      ctx.beginPath();
      ctx.arc(x + w / 2, y - 46, 3.5, 0, Math.PI * 2);
      ctx.fill();

      // Vertical neon architectural trim
      ctx.fillStyle = t % 3 === 0 ? "rgba(255, 146, 44, 0.82)" : "rgba(64, 228, 255, 0.82)";
      ctx.fillRect(x + 3, y + 8, 2.5, h - 22);
      ctx.fillStyle = "rgba(86, 224, 255, 0.35)";
      ctx.fillRect(x + w - 5, y + 14, 1.5, h - 28);

      // Glowing lit skyscraper window strips
      for (let wy = y + 22; wy < 940; wy += 16) {
        for (let wx = x + 11; wx < x + w - 11; wx += 13) {
          const seed = (wx * 13 + wy * 7 + t * 31) % 11;
          if (seed < 4) continue;
          ctx.fillStyle =
            seed === 10
              ? "rgba(255, 174, 72, 0.9)"
              : seed >= 8
                ? "rgba(182, 120, 255, 0.76)"
                : "rgba(96, 236, 255, 0.8)";
          ctx.fillRect(wx, wy, 6, 4.5);
        }
      }
    }

    // Horizontal aerial traffic light trails across the skyline
    for (let tr = 0; tr < 6; tr++) {
      const ty = 640 + tr * 42;
      const tx = (tr * 330 + 140) % 1700;
      const trailGrad = ctx.createLinearGradient(tx, ty, tx + 180, ty);
      trailGrad.addColorStop(0, "rgba(56, 223, 255, 0)");
      trailGrad.addColorStop(0.5, tr % 2 === 0 ? "rgba(86, 238, 255, 0.65)" : "rgba(255, 152, 56, 0.65)");
      trailGrad.addColorStop(1, "rgba(56, 223, 255, 0)");
      ctx.fillStyle = trailGrad;
      ctx.fillRect(tx, ty, 180, 2.5);
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAniso;
  return tex;
}

function createCarbonHexDeckTextures(maxAniso = 4): {
  albedo: THREE.CanvasTexture;
  bump: THREE.CanvasTexture;
} {
  const size = 256;
  const albedoCanvas = document.createElement("canvas");
  albedoCanvas.width = size;
  albedoCanvas.height = size;
  const aCtx = albedoCanvas.getContext("2d");

  const bumpCanvas = document.createElement("canvas");
  bumpCanvas.width = size;
  bumpCanvas.height = size;
  const bCtx = bumpCanvas.getContext("2d");

  if (aCtx && bCtx) {
    aCtx.fillStyle = "#040b18";
    aCtx.fillRect(0, 0, size, size);
    bCtx.fillStyle = "#808080";
    bCtx.fillRect(0, 0, size, size);

    const drawHex = (ctx: CanvasRenderingContext2D, cx: number, cy: number, r: number) => {
      ctx.beginPath();
      for (let i = 0; i < 6; i++) {
        const angle = (Math.PI / 3) * i + Math.PI / 6;
        const hx = cx + r * Math.cos(angle);
        const hy = cy + r * Math.sin(angle);
        if (i === 0) ctx.moveTo(hx, hy);
        else ctx.lineTo(hx, hy);
      }
      ctx.closePath();
    };

    const stepX = 32;
    const stepY = 28;
    for (let row = -1; row < size / stepY + 2; row++) {
      for (let col = -1; col < size / stepX + 2; col++) {
        const cx = col * stepX + (row % 2 === 0 ? 0 : stepX / 2);
        const cy = row * stepY;

        drawHex(aCtx, cx, cy, 13.5);
        aCtx.fillStyle = (row + col) % 3 === 0 ? "#07142a" : "#050e1f";
        aCtx.fill();
        aCtx.strokeStyle = "rgba(48, 198, 255, 0.22)";
        aCtx.lineWidth = 1.1;
        aCtx.stroke();

        drawHex(bCtx, cx, cy, 13.5);
        bCtx.fillStyle = "#9e9e9e";
        bCtx.fill();
        bCtx.strokeStyle = "#454545";
        bCtx.lineWidth = 2;
        bCtx.stroke();
      }
    }
  }

  const albedo = new THREE.CanvasTexture(albedoCanvas);
  albedo.colorSpace = THREE.SRGBColorSpace;
  albedo.wrapS = THREE.RepeatWrapping;
  albedo.wrapT = THREE.RepeatWrapping;
  albedo.repeat.set(10, 10);
  albedo.anisotropy = maxAniso;

  const bump = new THREE.CanvasTexture(bumpCanvas);
  bump.wrapS = THREE.RepeatWrapping;
  bump.wrapT = THREE.RepeatWrapping;
  bump.repeat.set(10, 10);
  bump.anisotropy = maxAniso;

  return { albedo, bump };
}

function createHologramFloorDialTexture(maxAniso = 4): THREE.CanvasTexture {
  const size = 512;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");
  if (ctx) {
    const cx = size / 2;
    const cy = size / 2;
    ctx.clearRect(0, 0, size, size);

    const radial = ctx.createRadialGradient(cx, cy, 18, cx, cy, 245);
    radial.addColorStop(0, "rgba(56, 228, 255, 0.25)");
    radial.addColorStop(0.55, "rgba(22, 148, 224, 0.11)");
    radial.addColorStop(0.88, "rgba(255, 138, 36, 0.08)");
    radial.addColorStop(1, "rgba(0, 0, 0, 0)");
    ctx.fillStyle = radial;
    ctx.beginPath();
    ctx.arc(cx, cy, 245, 0, Math.PI * 2);
    ctx.fill();

    const radii = [56, 108, 162, 212, 238];
    radii.forEach((r, idx) => {
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.strokeStyle =
        idx === 3 ? "rgba(255, 156, 56, 0.52)" : `rgba(74, 230, 255, ${0.55 - idx * 0.07})`;
      ctx.lineWidth = idx === 1 || idx === 4 ? 2.2 : 1.2;
      if (idx % 2 === 1) ctx.setLineDash([10, 7]);
      else ctx.setLineDash([]);
      ctx.stroke();
    });
    ctx.setLineDash([]);

    // Degree ticks around outer compass ring
    for (let deg = 0; deg < 360; deg += 5) {
      const rad = (deg * Math.PI) / 180;
      const inner = deg % 30 === 0 ? 194 : deg % 15 === 0 ? 202 : 207;
      const outer = 214;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(rad) * inner, cy + Math.sin(rad) * inner);
      ctx.lineTo(cx + Math.cos(rad) * outer, cy + Math.sin(rad) * outer);
      ctx.strokeStyle =
        deg % 90 === 0
          ? "rgba(105, 240, 174, 0.9)"
          : deg % 30 === 0
            ? "rgba(116, 238, 255, 0.78)"
            : "rgba(68, 204, 255, 0.36)";
      ctx.lineWidth = deg % 30 === 0 ? 2 : 1;
      ctx.stroke();
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAniso;
  return tex;
}

const VrCockpitCanvas = forwardRef<VrCockpitCanvasHandle, VrCockpitCanvasProps>(
  function VrCockpitCanvas(
    {
      agentColor,
      agentsActive,
      spatialMode,
      vrFov,
      gyroEnabled,
      gazeDwellEnabled = true,
      zenMode,
      vrStereo,
      ipdMm,
      lensProfile,
      spatialKeyboard = false,
      onSpatialKey,
      holoDepthFactor = 1,
      interactive3d,
      show3dPanels,
      handControl,
      onXrStatusChange,
      onModelStatusChange,
      onHover3dPanel,
      onSelect3dPanel,
      onGyroPoseChange,
      onGazeProgressChange,
    },
    ref
  ) {
    const mountRef = useRef<HTMLDivElement | null>(null);
    const [contextLost, setContextLost] = useState(false);

    const rendererRef = useRef<THREE.WebGLRenderer | null>(null);
    const stereoEffectRef = useRef<StereoLensRenderer | null>(null);
    const xrSessionRef = useRef<XRSession | null>(null);

    const callbacksRef = useRef({
      onXrStatusChange,
      onModelStatusChange,
      onHover3dPanel,
      onSelect3dPanel,
      onGyroPoseChange,
      onGazeProgressChange,
      onSpatialKey,
    });
    callbacksRef.current = {
      onXrStatusChange,
      onModelStatusChange,
      onHover3dPanel,
      onSelect3dPanel,
      onGyroPoseChange,
      onGazeProgressChange,
      onSpatialKey,
    };

    const livePropsRef = useRef({
      agentColor,
      agentsActive,
      spatialMode,
      vrFov,
      gyroEnabled,
      gazeDwellEnabled,
      zenMode,
      vrStereo,
      ipdMm,
      lensProfile,
      spatialKeyboard,
      holoDepthFactor,
      interactive3d,
      show3dPanels,
      handControl,
    });
    livePropsRef.current = {
      agentColor,
      agentsActive,
      spatialMode,
      vrFov,
      gyroEnabled,
      gazeDwellEnabled,
      zenMode,
      vrStereo,
      ipdMm,
      lensProfile,
      spatialKeyboard,
      holoDepthFactor,
      interactive3d,
      show3dPanels,
      handControl,
    };

    const pointerTargetRef = useRef({ yaw: 0, pitch: 0, roll: 0, zoom: 0 });
    const gyroCalRef = useRef<GyroCalibration>({ zeroYaw: 0, zeroPitch: 0, calibrated: false });
    const coreColorRef = useRef(new THREE.Color(agentColor));
    coreColorRef.current.set(agentColor);

    useImperativeHandle(
      ref,
      () => ({
        resetView() {
          pointerTargetRef.current = { yaw: 0, pitch: 0, roll: 0, zoom: 0 };
          gyroCalRef.current = { zeroYaw: 0, zeroPitch: 0, calibrated: false };
          callbacksRef.current.onGyroPoseChange?.({ yaw: 0, pitch: 0, roll: 0 });
        },
        recenterGyro() {
          gyroCalRef.current = { zeroYaw: 0, zeroPitch: 0, calibrated: false };
          pointerTargetRef.current.yaw = 0;
          pointerTargetRef.current.pitch = 0;
          pointerTargetRef.current.roll = 0;
          callbacksRef.current.onGyroPoseChange?.({ yaw: 0, pitch: 0, roll: 0 });
        },
        async enterWebXr() {
          const renderer = rendererRef.current;
          const navXr = (navigator as Navigator & { xr?: XRSystem }).xr;
          if (!renderer || !navXr) {
            callbacksRef.current.onXrStatusChange?.({
              supported: false,
              active: false,
              message: "Prohlížeč nemá WebXR API — aktivní je Stereo Split-Screen VR (L | R).",
            });
            return;
          }
          try {
            const supported = await navXr.isSessionSupported("immersive-vr");
            if (!supported) {
              callbacksRef.current.onXrStatusChange?.({
                supported: false,
                active: false,
                message: "Zařízení nemá WebXR headset — použij 16:9 Stereo VR (L | R).",
              });
              return;
            }
            if (xrSessionRef.current) return;
            const session = await navXr.requestSession("immersive-vr", {
              optionalFeatures: ["local-floor", "bounded-floor", "hand-tracking"],
            });
            xrSessionRef.current = session;
            renderer.xr.enabled = true;
            session.addEventListener("end", () => {
              xrSessionRef.current = null;
              renderer.xr.enabled = false;
              callbacksRef.current.onXrStatusChange?.({ supported: true, active: false });
            });
            await renderer.xr.setSession(session);
            callbacksRef.current.onXrStatusChange?.({
              supported: true,
              active: true,
              message: "WebXR immersive-vr aktivní",
            });
          } catch (error) {
            callbacksRef.current.onXrStatusChange?.({
              supported: false,
              active: false,
              message:
                error instanceof Error
                  ? `WebXR nelze spustit: ${error.message}`
                  : "WebXR relace odmítnuta.",
            });
          }
        },
        async exitWebXr() {
          if (xrSessionRef.current) {
            await xrSessionRef.current.end();
            xrSessionRef.current = null;
          }
        },
      }),
      []
    );

    useEffect(() => {
      const navXr = (navigator as Navigator & { xr?: XRSystem }).xr;
      if (!navXr) {
        callbacksRef.current.onXrStatusChange?.({ supported: false, active: false });
        return;
      }
      navXr
        .isSessionSupported("immersive-vr")
        .then((supported) =>
          callbacksRef.current.onXrStatusChange?.({ supported, active: false })
        )
        .catch(() =>
          callbacksRef.current.onXrStatusChange?.({ supported: false, active: false })
        );
    }, []);

    useEffect(() => {
      const container = mountRef.current;
      if (!container) return;

      THREE.Cache.enabled = true;

      const isSoftwareGl = detectSoftwareWebGL();
      const getContainerSize = () => ({
        width: Math.max(container.clientWidth, 320),
        height: Math.max(container.clientHeight, 180),
      });
      const { width: initW, height: initH } = getContainerSize();

      let renderer: THREE.WebGLRenderer;
      try {
        renderer = new THREE.WebGLRenderer({
          antialias: !isSoftwareGl,
          powerPreference: "high-performance",
          alpha: false,
        });
      } catch {
        setContextLost(true);
        return;
      }

      renderer.outputColorSpace = THREE.SRGBColorSpace;
      renderer.toneMapping = THREE.ACESFilmicToneMapping;
      renderer.toneMappingExposure = 1.18;
      // Mobil: 2,75x DPR na 6" displeji je zbytecna zatez — 1,75 staci a drzi 60 fps.
      const isPhone = window.innerWidth < 900 && window.innerHeight < 900;
      const dprCap = isSoftwareGl ? 1 : isPhone ? 1.75 : 2;
      renderer.setPixelRatio(Math.min(window.devicePixelRatio, dprCap));
      renderer.setSize(initW, initH);
      renderer.shadowMap.enabled = !isSoftwareGl;
      renderer.shadowMap.type = THREE.PCFSoftShadowMap;
      renderer.xr.enabled = false;
      rendererRef.current = renderer;
      container.appendChild(renderer.domElement);

      // Vlastni stereo renderer: per-eye render targety + opticka korekce cocky
      const stereoEffect = new StereoLensRenderer(renderer);
      stereoEffect.setEyeSeparation(livePropsRef.current.ipdMm / 1000);
      stereoEffect.setSize(initW, initH, renderer.getPixelRatio());
      stereoEffectRef.current = stereoEffect;

      const scene = new THREE.Scene();

      // Prostorova klavesnice: skutecny objekt ve scene, ne DOM overlay.
      const spatialKeyboard = new VrSpatialKeyboard(1.35);
      scene.add(spatialKeyboard.mesh);
      // Debug (jen pro overeni v prohlizeci, nic nemeni):
      (globalThis as unknown as Record<string, unknown>).__vega2Vr = {
        keyboard: () => ({
          visible: spatialKeyboard.visible,
          pos: spatialKeyboard.mesh.position.toArray().map((n) => Number(n.toFixed(2))),
        }),
        pixelRatio: () => renderer.getPixelRatio(),
      };
      scene.background = new THREE.Color(0x020714);
      scene.fog = new THREE.FogExp2(0x030c1f, 0.022);

      const camera = new THREE.PerspectiveCamera(
        livePropsRef.current.vrFov,
        initW / initH,
        0.05,
        180
      );
      camera.position.set(0, 1.54, 1.15);

      const pmremGenerator = new THREE.PMREMGenerator(renderer);
      const roomEnv = new RoomEnvironment();
      const envTexture = pmremGenerator.fromScene(roomEnv, 0.04).texture;
      scene.environment = envTexture;
      roomEnv.dispose();
      pmremGenerator.dispose();

      // WebXR native hand rigs (active in immersive-vr headsets)
      const handModelFactory = new XRHandModelFactory();
      const xrHand0 = renderer.xr.getHand(0);
      xrHand0.add(handModelFactory.createHandModel(xrHand0, "mesh"));
      scene.add(xrHand0);
      const xrHand1 = renderer.xr.getHand(1);
      xrHand1.add(handModelFactory.createHandModel(xrHand1, "mesh"));
      scene.add(xrHand1);

      // Moody Cyberpunk Observatory Lighting (deep dark floor + cyan & amber neon accents)
      const hemiLight = new THREE.HemisphereLight(0x2fa4f0, 0x06101f, 0.72);
      scene.add(hemiLight);

      const keyLight = new THREE.DirectionalLight(0x78e2ff, 0.72);
      keyLight.position.set(0, 6, 3);
      scene.add(keyLight);

      const warmLeftLight = new THREE.PointLight(0xff7b1c, 3.8, 9.5);
      warmLeftLight.position.set(-2.9, 0.75, -0.6);
      scene.add(warmLeftLight);

      const warmRightLight = new THREE.PointLight(0xff7b1c, 3.8, 9.5);
      warmRightLight.position.set(2.9, 0.75, -0.6);
      scene.add(warmRightLight);

      const cockpitFillLight = new THREE.PointLight(0x26d8ff, 2.8, 10.5);
      // Rim svetlo zezadu: zvedne siluetu kokpitu, aby na telefonu necenilo do cerne.
      const rimLight = new THREE.DirectionalLight(0xbfeaff, 0.55);
      rimLight.position.set(-2.4, 3.2, -3.6);
      scene.add(rimLight);
      cockpitFillLight.position.set(0, 1.55, -1.35);
      scene.add(cockpitFillLight);

      const maxAniso = renderer.capabilities.getMaxAnisotropy();
      const disposables: { dispose: () => void }[] = [envTexture];
      disposables.push({ dispose: () => spatialKeyboard.dispose() });

      // Procedural carbon-hex floor textures for cockpit slabs
      const hexDeckTextures = createCarbonHexDeckTextures(maxAniso);
      disposables.push(hexDeckTextures.albedo, hexDeckTextures.bump);

      // Panoramic curved cyberpunk skyline & planet backdrop behind the cockpit window
      const skyTex = createCyberpunkSkyTexture(maxAniso);
      const skyCylGeo = new THREE.CylinderGeometry(9.2, 9.2, 6.8, 56, 1, true, Math.PI * 0.65, Math.PI * 0.7);
      const skyCylMat = new THREE.MeshBasicMaterial({
        map: skyTex,
        side: THREE.BackSide,
        fog: false,
      });
      const skyCyl = new THREE.Mesh(skyCylGeo, skyCylMat);
      skyCyl.position.set(0, 2.25, -0.5);
      scene.add(skyCyl);
      disposables.push(skyTex, skyCylGeo, skyCylMat);

      // Glowing amber-orange & electric-cyan metallic floor accent rails + 3D Holographic Floor Radar Core
      const deckAccents = new THREE.Group();
      scene.add(deckAccents);

      const holoDialTex = createHologramFloorDialTexture(maxAniso);
      const holoDialGeo = new THREE.CircleGeometry(1.92, 64);
      const holoDialMat = new THREE.MeshBasicMaterial({
        map: holoDialTex,
        transparent: true,
        opacity: 0.76,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -1,
        polygonOffsetUnits: -1,
      });
      const holoDialMesh = new THREE.Mesh(holoDialGeo, holoDialMat);
      holoDialMesh.rotation.x = -Math.PI / 2;
      holoDialMesh.position.set(0, 0.028, -0.85);
      deckAccents.add(holoDialMesh);

      const outerGyroRingGeo = new THREE.TorusGeometry(1.68, 0.014, 10, 72, Math.PI * 1.45);
      const outerGyroRingMat = new THREE.MeshStandardMaterial({
        color: 0x52e8ff,
        emissive: 0x22ccff,
        emissiveIntensity: 2.4,
        roughness: 0.18,
        metalness: 0.8,
      });
      const outerGyroRing = new THREE.Mesh(outerGyroRingGeo, outerGyroRingMat);
      outerGyroRing.rotation.x = Math.PI / 2;
      outerGyroRing.position.set(0, 0.042, -0.85);
      deckAccents.add(outerGyroRing);

      const innerGyroRingGeo = new THREE.TorusGeometry(1.12, 0.012, 10, 64, Math.PI * 1.3);
      const innerGyroRingMat = new THREE.MeshStandardMaterial({
        color: 0xffa446,
        emissive: 0xff7b1c,
        emissiveIntensity: 2.5,
        roughness: 0.2,
        metalness: 0.75,
      });
      const innerGyroRing = new THREE.Mesh(innerGyroRingGeo, innerGyroRingMat);
      innerGyroRing.rotation.x = Math.PI / 2;
      innerGyroRing.position.set(0, 0.082, -0.85);
      deckAccents.add(innerGyroRing);

      // 3D Floating Orbital Hologram Core above the center of the cockpit floor
      const orbitalCoreGroup = new THREE.Group();
      orbitalCoreGroup.position.set(0, 0.56, -0.92);
      deckAccents.add(orbitalCoreGroup);

      const coreIcoGeo = new THREE.IcosahedronGeometry(0.22, 1);
      const coreIcoMat = new THREE.MeshStandardMaterial({
        color: 0x56eeff,
        emissive: 0x22ccff,
        emissiveIntensity: 2.2,
        wireframe: true,
      });
      const coreIcoMesh = new THREE.Mesh(coreIcoGeo, coreIcoMat);
      orbitalCoreGroup.add(coreIcoMesh);

      const coreOrbit1Geo = new THREE.TorusGeometry(0.36, 0.008, 10, 56);
      const coreOrbit1Mat = new THREE.MeshBasicMaterial({
        color: 0x62f2ff,
        transparent: true,
        opacity: 0.85,
      });
      const coreOrbit1 = new THREE.Mesh(coreOrbit1Geo, coreOrbit1Mat);
      coreOrbit1.rotation.x = Math.PI * 0.32;
      orbitalCoreGroup.add(coreOrbit1);

      const coreOrbit2Geo = new THREE.TorusGeometry(0.46, 0.006, 10, 56);
      const coreOrbit2Mat = new THREE.MeshBasicMaterial({
        color: 0xff9d3b,
        transparent: true,
        opacity: 0.72,
      });
      const coreOrbit2 = new THREE.Mesh(coreOrbit2Geo, coreOrbit2Mat);
      coreOrbit2.rotation.y = Math.PI * 0.28;
      coreOrbit2.rotation.x = -Math.PI * 0.22;
      orbitalCoreGroup.add(coreOrbit2);

      const beamCylGeo = new THREE.CylinderGeometry(0.34, 0.88, 0.55, 32, 1, true);
      const beamCylMat = new THREE.MeshBasicMaterial({
        color: 0x22d4ff,
        transparent: true,
        opacity: 0.08,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
        depthWrite: false,
      });
      const beamCylMesh = new THREE.Mesh(beamCylGeo, beamCylMat);
      beamCylMesh.position.set(0, -0.24, 0);
      orbitalCoreGroup.add(beamCylMesh);
      disposables.push(
        coreIcoGeo,
        coreIcoMat,
        coreOrbit1Geo,
        coreOrbit1Mat,
        coreOrbit2Geo,
        coreOrbit2Mat,
        beamCylGeo,
        beamCylMat
      );

      const cyanArcGeo = new THREE.TorusGeometry(2.15, 0.022, 12, 72, Math.PI * 1.15);
      const cyanArcMat = new THREE.MeshStandardMaterial({
        color: 0x38e4ff,
        emissive: 0x19c8ff,
        emissiveIntensity: 2.6,
        roughness: 0.2,
      });
      const cyanArc = new THREE.Mesh(cyanArcGeo, cyanArcMat);
      cyanArc.rotation.x = Math.PI / 2;
      cyanArc.rotation.z = Math.PI * 0.42;
      cyanArc.position.set(0, 0.035, -0.85);
      deckAccents.add(cyanArc);

      const amberRailGeo = new THREE.BoxGeometry(0.035, 0.02, 4.4);
      const amberRailMat = new THREE.MeshStandardMaterial({
        color: 0xff9d3b,
        emissive: 0xff6e0a,
        emissiveIntensity: 3.1,
        roughness: 0.2,
      });
      for (const side of [-1, 1]) {
        const rail = new THREE.Mesh(amberRailGeo, amberRailMat);
        rail.position.set(side * 2.15, 0.035, -1.2);
        rail.rotation.y = side * 0.28;
        deckAccents.add(rail);

        const outerRail = new THREE.Mesh(amberRailGeo, amberRailMat);
        outerRail.position.set(side * 2.75, 0.035, -1.0);
        outerRail.rotation.y = side * 0.45;
        deckAccents.add(outerRail);
      }

      // Dark metallic curved cockpit side window pillars
      const pillarGeo = new THREE.TorusGeometry(3.25, 0.09, 12, 36, Math.PI * 0.72);
      const pillarMat = new THREE.MeshStandardMaterial({
        color: 0x0a162b,
        metalness: 0.9,
        roughness: 0.18,
        emissive: 0x062042,
        emissiveIntensity: 0.5,
      });
      for (const side of [-1, 1]) {
        const pillar = new THREE.Mesh(pillarGeo, pillarMat);
        pillar.position.set(side * 1.15, 1.5, -2.15);
        pillar.rotation.y = side * 0.58;
        pillar.rotation.z = side > 0 ? -Math.PI * 0.36 : Math.PI * 0.64;
        deckAccents.add(pillar);
      }
      disposables.push(
        holoDialTex,
        holoDialGeo,
        holoDialMat,
        outerGyroRingGeo,
        outerGyroRingMat,
        innerGyroRingGeo,
        innerGyroRingMat,
        cyanArcGeo,
        cyanArcMat,
        amberRailGeo,
        amberRailMat,
        pillarGeo,
        pillarMat
      );

      // Subtle procedural placeholder shown ONLY while vr_cockpit.glb streams in
      const fallbackGroup = new THREE.Group();
      scene.add(fallbackGroup);
      const fallbackGrid = new THREE.GridHelper(18, 24, 0x26b7f0, 0x0a2542);
      fallbackGrid.position.y = 0;
      fallbackGroup.add(fallbackGrid);
      disposables.push(fallbackGrid.geometry, fallbackGrid.material as THREE.Material);

      // Dual-layer floating holographic ambient particles inside the cockpit (cyan + amber data motes)
      const particleCount = 96;
      const pPositions = new Float32Array(particleCount * 3);
      for (let i = 0; i < particleCount; i++) {
        pPositions[i * 3] = (Math.random() - 0.5) * 8.4;
        pPositions[i * 3 + 1] = 0.35 + Math.random() * 2.9;
        pPositions[i * 3 + 2] = -5.2 + Math.random() * 5.4;
      }
      const pGeo = new THREE.BufferGeometry();
      pGeo.setAttribute("position", new THREE.BufferAttribute(pPositions, 3));
      const pMat = new THREE.PointsMaterial({
        color: 0x6ce8ff,
        size: 0.022,
        transparent: true,
        opacity: 0.42,
      });
      const particles = new THREE.Points(pGeo, pMat);
      scene.add(particles);

      const amberCount = 42;
      const aPositions = new Float32Array(amberCount * 3);
      for (let i = 0; i < amberCount; i++) {
        aPositions[i * 3] = (Math.random() - 0.5) * 7.2;
        aPositions[i * 3 + 1] = 0.25 + Math.random() * 2.4;
        aPositions[i * 3 + 2] = -4.5 + Math.random() * 4.2;
      }
      const aGeo = new THREE.BufferGeometry();
      aGeo.setAttribute("position", new THREE.BufferAttribute(aPositions, 3));
      const aMat = new THREE.PointsMaterial({
        color: 0xffa64d,
        size: 0.019,
        transparent: true,
        opacity: 0.34,
      });
      const amberParticles = new THREE.Points(aGeo, aMat);
      scene.add(amberParticles);
      disposables.push(pGeo, pMat, aGeo, aMat);

      // 3D Hand Pointer Reticle inside the cockpit space
      const handOrbGroup = new THREE.Group();
      handOrbGroup.visible = false;
      const handOrbGeo = new THREE.SphereGeometry(0.045, 16, 16);
      const handOrbMat = new THREE.MeshStandardMaterial({
        color: 0x56f5ab,
        emissive: 0x2de898,
        emissiveIntensity: 1.8,
        roughness: 0.15,
      });
      const handOrbMesh = new THREE.Mesh(handOrbGeo, handOrbMat);
      const handRingGeo = new THREE.TorusGeometry(0.085, 0.008, 10, 32);
      const handRingMat = new THREE.MeshBasicMaterial({ color: 0x56f5ab });
      const handRingMesh = new THREE.Mesh(handRingGeo, handRingMat);
      handOrbGroup.add(handOrbMesh, handRingMesh);
      scene.add(handOrbGroup);
      disposables.push(handOrbGeo, handOrbMat, handRingGeo, handRingMat);

      // Load the user's real 3D VR cockpit GLB model
      const interactiveMeshes: THREE.Mesh[] = [];
      const panelMeshMap = new Map<string, THREE.Mesh[]>();
      const baseEmissiveIntensity = new WeakMap<THREE.Material, number>();
      let gltfRoot: THREE.Group | null = null;
      let consoleHudGroup: THREE.Object3D | null = null;
      let hoveredPanelId: string | null = null;
      let disposed = false;

      const setPanelHoverHighlight = (nextId: string | null) => {
        if (nextId === hoveredPanelId) return;
        if (hoveredPanelId) {
          const prevMeshes = panelMeshMap.get(hoveredPanelId) ?? [];
          for (const mesh of prevMeshes) {
            const mat = mesh.material as THREE.MeshStandardMaterial;
            if (mat && "emissiveIntensity" in mat) {
              mat.emissiveIntensity = baseEmissiveIntensity.get(mat) ?? 0.5;
            }
          }
        }
        hoveredPanelId = nextId;
        if (hoveredPanelId) {
          const nextMeshes = panelMeshMap.get(hoveredPanelId) ?? [];
          for (const mesh of nextMeshes) {
            const mat = mesh.material as THREE.MeshStandardMaterial;
            if (mat && "emissiveIntensity" in mat) {
              if (!baseEmissiveIntensity.has(mat)) {
                baseEmissiveIntensity.set(mat, mat.emissiveIntensity ?? 0.5);
              }
              mat.emissiveIntensity = Math.max(1.8, (baseEmissiveIntensity.get(mat) ?? 0.5) * 1.9);
            }
          }
        }
        callbacksRef.current.onHover3dPanel?.(hoveredPanelId);
      };

      callbacksRef.current.onModelStatusChange?.({ state: "loading", progress: 0 });
      const gltfLoader = new GLTFLoader();
      gltfLoader.load(
        MODEL_URL,
        (gltf) => {
          if (disposed) return;
          gltfRoot = gltf.scene;
          const maxAniso = renderer.capabilities.getMaxAnisotropy();
          let meshCount = 0;

          gltfRoot.traverse((child) => {
            if (child.name === "item_1th1fogta65qrot6") {
              consoleHudGroup = child;
            }
            if (!(child instanceof THREE.Mesh)) return;
            meshCount++;
            child.castShadow = false;
            child.receiveShadow = false;

            const isFloorSlab = hasAncestorMatching(child, /^slab_/i);
            const isFloorLed = hasAncestorMatching(child, /part_diody|part_lišty|item_qc10j7mzxlcfjoj0/i);
            const isSkyBackdrop = hasAncestorMatching(child, /part_obloha/i);
            const isCityPanorama = hasAncestorMatching(child, /part_panorama/i);
            const isVisorFrame = hasAncestorMatching(child, /part_průzor/i);

            // Let our glowing procedural cyberpunk sky/planet cylinder shine cleanly behind the GLB city
            if (isSkyBackdrop) {
              child.visible = false;
              return;
            }

            const panelId = findPanelIdFromObject(child);
            if (Array.isArray(child.material)) {
              child.material = child.material.map((m) => m.clone());
            } else if (child.material) {
              child.material = child.material.clone();
            }

            if (panelId) {
              child.userData.panelId = panelId;
              interactiveMeshes.push(child);
              const list = panelMeshMap.get(panelId) ?? [];
              list.push(child);
              panelMeshMap.set(panelId, list);
            }

            const mats = Array.isArray(child.material) ? child.material : [child.material];
            for (const mat of mats) {
              if (!mat) continue;
              if (mat instanceof THREE.MeshStandardMaterial || mat instanceof THREE.MeshPhysicalMaterial) {
                const rgbSum = mat.color.r + mat.color.g + mat.color.b;
                const isBrightUntextured = !panelId && !mat.map && !isFloorLed && rgbSum > 0.95;

                if (isFloorSlab || isBrightUntextured) {
                  // Deep carbon-obsidian textured cockpit deck with subtle blue-cyan hex sheen
                  mat.color.setHex(0x132b4d);
                  mat.map = hexDeckTextures.albedo;
                  mat.bumpMap = hexDeckTextures.bump;
                  mat.bumpScale = 0.022;
                  mat.metalness = 0.62;
                  mat.roughness = 0.36;
                  mat.envMapIntensity = 0.38;
                  mat.emissive.setHex(0x041226);
                  mat.emissiveIntensity = 0.45;
                  mat.needsUpdate = true;
                } else if (isFloorLed) {
                  // Precision anodized cyan & amber cockpit deck rings (no blown-out white)
                  mat.color.setHex(0x0a2540);
                  mat.metalness = 0.75;
                  mat.roughness = 0.22;
                  mat.envMapIntensity = 0.55;
                  mat.emissive.setHex(0x16b8f5);
                  mat.emissiveIntensity = 1.15;
                } else if (isCityPanorama) {
                  // Midnight cyberpunk towers instead of washed-out grey blocks
                  mat.color.setHex(0x071734);
                  mat.metalness = 0.72;
                  mat.roughness = 0.28;
                  mat.envMapIntensity = 0.52;
                } else if (isVisorFrame) {
                  mat.color.setHex(0x071429);
                  mat.metalness = 0.9;
                  mat.roughness = 0.18;
                  mat.envMapIntensity = 0.78;
                } else {
                  mat.envMapIntensity = 0.62;
                }

                if (mat.map) {
                  mat.map.colorSpace = THREE.SRGBColorSpace;
                  mat.map.anisotropy = maxAniso;
                  mat.map.minFilter = THREE.LinearMipmapLinearFilter;
                  mat.map.magFilter = THREE.LinearFilter;
                }
                if (mat.emissiveMap) {
                  mat.emissiveMap.colorSpace = THREE.SRGBColorSpace;
                  mat.emissiveMap.anisotropy = maxAniso;
                }
                baseEmissiveIntensity.set(mat, mat.emissiveIntensity ?? 1);
              }
            }
          });

          if (consoleHudGroup) {
            (consoleHudGroup as THREE.Object3D).visible = livePropsRef.current.show3dPanels;
          }
          scene.add(gltfRoot);
          fallbackGroup.visible = false;
          if (!isSoftwareGl) {
            renderer.compile(scene, camera);
          }
          callbacksRef.current.onModelStatusChange?.({
            state: "ready",
            progress: 100,
            meshCount,
          });
        },
        (xhr) => {
          if (disposed) return;
          const pct = xhr.total ? Math.min(99, Math.round((xhr.loaded / xhr.total) * 100)) : 50;
          callbacksRef.current.onModelStatusChange?.({ state: "loading", progress: pct });
        },
        () => {
          if (disposed) return;
          callbacksRef.current.onModelStatusChange?.({ state: "fallback", progress: 100 });
        }
      );

      // Raycaster for 3D panel interaction (works in both Mono & Stereo Split-Screen!)
      const raycaster = new THREE.Raycaster();
      let lastRaycastAt = 0;

      const rectToNdc = (clientX: number, clientY: number): THREE.Vector2 | null => {
        const rect = renderer.domElement.getBoundingClientRect();
        if (rect.width <= 0 || rect.height <= 0) return null;
        const relX = (clientX - rect.left) / rect.width;
        const relY = (clientY - rect.top) / rect.height;
        if (relX < 0 || relX > 1 || relY < 0 || relY > 1) return null;
        const eyeX = livePropsRef.current.vrStereo ? (relX >= 0.5 ? (relX - 0.5) * 2 : relX * 2) : relX;
        return new THREE.Vector2(eyeX * 2 - 1, -(relY * 2 - 1));
      };

      /** Vrati true, kdyz dotyk/klik zpracovala prostorova klavesnice. */
      const trySpatialKeyAt = (clientX: number, clientY: number): boolean => {
        if (!spatialKeyboard.visible) return false;
        const ndc = rectToNdc(clientX, clientY);
        if (!ndc) return false;
        const key = spatialKeyboard.hit(camera, ndc);
        if (!key) return false;
        spatialKeyboard.press(key);
        window.setTimeout(() => spatialKeyboard.press(null), 140);
        callbacksRef.current.onSpatialKey?.(key);
        return true;
      };

      void rectToNdc;

      const pick3dPanelAt = (clientX: number, clientY: number): string | null => {
        if (interactiveMeshes.length === 0) return null;
        const rect = renderer.domElement.getBoundingClientRect();
        if (rect.width <= 0 || rect.height <= 0) return null;
        const relX = (clientX - rect.left) / rect.width;
        const relY = (clientY - rect.top) / rect.height;
        if (relX < 0 || relX > 1 || relY < 0 || relY > 1) return null;

        // In Side-by-Side Stereo VR, map either left or right eye half back into -1..1 NDC
        const eyeX = livePropsRef.current.vrStereo ? (relX >= 0.5 ? (relX - 0.5) * 2 : relX * 2) : relX;
        _rayNdc.set(eyeX * 2 - 1, -(relY * 2 - 1));
        raycaster.setFromCamera(_rayNdc, camera);
        const hits = raycaster.intersectObjects(interactiveMeshes, false);
        if (hits.length > 0) {
          return (hits[0].object.userData.panelId as string | undefined) ?? null;
        }
        return null;
      };

      // Pointer drag + look + 3D panel click
      let isDragging = false;
      let dragMoved = false;
      let lastDragX = 0;
      let lastDragY = 0;

      const onCanvasPointerDown = (e: PointerEvent) => {
        // Prostorova klavesnice ma prednost pred dragem i pred 3D panely.
        if (trySpatialKeyAt(e.clientX, e.clientY)) return;
        if (!livePropsRef.current.interactive3d) return;
        isDragging = true;
        dragMoved = false;
        lastDragX = e.clientX;
        lastDragY = e.clientY;
      };

      const onWindowPointerMove = (e: PointerEvent) => {
        const props = livePropsRef.current;
        if (isDragging && props.interactive3d) {
          const dx = e.clientX - lastDragX;
          const dy = e.clientY - lastDragY;
          if (Math.hypot(dx, dy) > 3) dragMoved = true;
          lastDragX = e.clientX;
          lastDragY = e.clientY;
          pointerTargetRef.current.yaw = THREE.MathUtils.clamp(
            pointerTargetRef.current.yaw - dx * 0.0038,
            -0.95,
            0.95
          );
          pointerTargetRef.current.pitch = THREE.MathUtils.clamp(
            pointerTargetRef.current.pitch - dy * 0.0028,
            -0.48,
            0.48
          );
        } else if (props.spatialMode || props.zenMode) {
          const rect = renderer.domElement.getBoundingClientRect();
          if (rect.width > 0 && rect.height > 0) {
            const nx = THREE.MathUtils.clamp((e.clientX - rect.left) / rect.width - 0.5, -0.5, 0.5);
            const ny = THREE.MathUtils.clamp((e.clientY - rect.top) / rect.height - 0.5, -0.5, 0.5);
            pointerTargetRef.current.yaw = nx * 0.85;
            pointerTargetRef.current.pitch = -ny * 0.42;
          }
        }

        if (props.interactive3d) {
          const now = performance.now();
          if (now - lastRaycastAt > 48) {
            lastRaycastAt = now;
            const hitId = pick3dPanelAt(e.clientX, e.clientY);
            setPanelHoverHighlight(hitId);
            renderer.domElement.style.cursor = hitId ? "pointer" : isDragging ? "grabbing" : "grab";
          }
        }
      };

      const onWindowPointerUp = (e: PointerEvent) => {
        if (isDragging && !dragMoved && livePropsRef.current.interactive3d) {
          const hitId = pick3dPanelAt(e.clientX, e.clientY);
          if (hitId) {
            callbacksRef.current.onSelect3dPanel?.(hitId);
          }
        }
        isDragging = false;
      };

      const onCanvasWheel = (e: WheelEvent) => {
        if (!livePropsRef.current.interactive3d) return;
        e.preventDefault();
        pointerTargetRef.current.zoom = THREE.MathUtils.clamp(
          pointerTargetRef.current.zoom + e.deltaY * 0.0012,
          -0.65,
          1.15
        );
      };

      let lastGyroEmitMs = 0;
      const onDeviceOrientation = (e: DeviceOrientationEvent) => {
        if (!livePropsRef.current.gyroEnabled) return;
        if (e.alpha == null && e.beta == null && e.gamma == null) return;
        const screenAngle = getScreenOrientationAngle();
        const { pose, calibration } = computeRelativeHeadPose(
          e.alpha ?? 0,
          e.beta ?? 0,
          e.gamma ?? 0,
          screenAngle,
          gyroCalRef.current
        );
        gyroCalRef.current = calibration;
        pointerTargetRef.current.yaw = pose.yaw;
        pointerTargetRef.current.pitch = pose.pitch;
        pointerTargetRef.current.roll = pose.roll;

        const now = performance.now();
        if (now - lastGyroEmitMs >= 36) {
          lastGyroEmitMs = now;
          callbacksRef.current.onGyroPoseChange?.(pose);
        }
      };

      const applyResize = () => {
        if (!container || disposed) return;
        const { width, height } = getContainerSize();
        camera.aspect = width / height;
        camera.updateProjectionMatrix();
        renderer.setSize(width, height);
        stereoEffect.setSize(width, height, renderer.getPixelRatio());
      };

      const resizeObserver = new ResizeObserver(applyResize);
      resizeObserver.observe(container);

      const onContextLost = (event: Event) => {
        event.preventDefault();
        setContextLost(true);
      };
      const onContextRestored = () => setContextLost(false);

      renderer.domElement.addEventListener("pointerdown", onCanvasPointerDown);
      renderer.domElement.addEventListener("wheel", onCanvasWheel, { passive: false });
      window.addEventListener("pointermove", onWindowPointerMove);
      window.addEventListener("pointerup", onWindowPointerUp);
      window.addEventListener("deviceorientation", onDeviceOrientation);
      window.addEventListener("resize", applyResize);
      renderer.domElement.addEventListener("webglcontextlost", onContextLost);
      renderer.domElement.addEventListener("webglcontextrestored", onContextRestored);

      let lastFrameMs = performance.now();
      const startMs = lastFrameMs;
      let frameId = 0;

      let lastGazeRaycastMs = 0;
      let gazePanelId: string | null = null;
      let gazeStartMs = 0;
      let lastGazeProgress = 0;

      function updateScene(delta: number, elapsed: number) {
        const props = livePropsRef.current;

        if (consoleHudGroup) {
          consoleHudGroup.visible = props.show3dPanels || renderer.xr.isPresenting;
        }

        stereoEffect.setEyeSeparation(props.ipdMm / 1000);

        spatialKeyboard.setVisible(Boolean(props.spatialKeyboard));
        if (spatialKeyboard.visible) {
          spatialKeyboard.placeInFrontOf(camera, 0.62, -0.16);
          spatialKeyboard.update();
        }
        stereoEffect.setOptics(getLensOptics(props.lensProfile));
        stereoEffect.setZoom(1);

        const targetFov = props.vrStereo ? Math.min(88, props.vrFov + 14) : props.vrFov;
        if (!renderer.xr.isPresenting && Math.abs(camera.fov - targetFov) > 0.05) {
          camera.fov = THREE.MathUtils.damp(camera.fov, targetFov, 7, delta);
          camera.updateProjectionMatrix();
        }

        const hc = props.handControl;
        if (hc?.active) {
          pointerTargetRef.current.yaw = THREE.MathUtils.damp(
            pointerTargetRef.current.yaw,
            (hc.x - 0.5) * 1.15,
            5.5,
            delta
          );
          pointerTargetRef.current.pitch = THREE.MathUtils.damp(
            pointerTargetRef.current.pitch,
            -(hc.y - 0.5) * 0.55,
            5.5,
            delta
          );

          handOrbGroup.visible = true;
          _handWorldTarget.set((hc.x - 0.5) * 2.7, 1.55 - (hc.y - 0.5) * 1.85, -1.75);
          handOrbGroup.position.lerp(_handWorldTarget, Math.min(1, delta * 14));
          handRingMesh.rotation.z += delta * 2.5;
          const handHex = hc.pinch ? 0xf59e0b : 0x56f5ab;
          handOrbMat.color.setHex(handHex);
          handOrbMat.emissive.setHex(handHex);
          handRingMat.color.setHex(handHex);
          handOrbGroup.scale.setScalar(hc.pinch ? 1.35 : 1.0);
        } else {
          handOrbGroup.visible = false;
        }

        if (!renderer.xr.isPresenting) {
          const lookActive =
            props.gyroEnabled ||
            props.spatialMode ||
            props.zenMode ||
            props.interactive3d ||
            Boolean(hc?.active);
          const targetYaw = lookActive
            ? pointerTargetRef.current.yaw
            : Math.sin(elapsed * 0.22) * 0.12;
          const targetPitch = lookActive
            ? pointerTargetRef.current.pitch
            : Math.cos(elapsed * 0.18) * 0.04;
          const targetRoll = props.gyroEnabled ? pointerTargetRef.current.roll : 0;
          const targetZoom = pointerTargetRef.current.zoom;
          // Pull Stereo VR camera back so the entire 3D curved console fits cleanly inside both L and R eyes
          const baseZ = props.vrStereo ? 2.28 : props.show3dPanels ? 1.22 : 1.18;
          const lookY = props.show3dPanels ? 1.46 : 1.24;

          camera.position.x = THREE.MathUtils.damp(camera.position.x, targetYaw * 0.68, 6.5, delta);
          camera.position.y = THREE.MathUtils.damp(
            camera.position.y,
            1.52 + targetPitch * 0.4,
            6.5,
            delta
          );
          camera.position.z = THREE.MathUtils.damp(camera.position.z, baseZ + targetZoom, 6.5, delta);
          // Smoothly rotate camera look target along the curved cockpit arc + head roll in VR Box
          const lookRadius = 2.65;
          _targetLook.set(
            camera.position.x + Math.sin(targetYaw) * lookRadius,
            lookY + Math.sin(targetPitch) * lookRadius * 0.72,
            camera.position.z - Math.cos(targetYaw) * lookRadius
          );
          camera.up.set(Math.sin(targetRoll * 0.55), Math.cos(targetRoll * 0.55), 0);
          camera.lookAt(_targetLook);

          // VR Box Center-Gaze Reticle Raycasting + 1.2s Dwell-Click
          if (props.vrStereo && props.show3dPanels && interactiveMeshes.length > 0) {
            const nowMs = performance.now();
            if (nowMs - lastGazeRaycastMs >= 65) {
              lastGazeRaycastMs = nowMs;
              _rayNdc.set(0, 0);
              raycaster.setFromCamera(_rayNdc, camera);
              const hits = raycaster.intersectObjects(interactiveMeshes, false);
              const hitId =
                hits.length > 0
                  ? ((hits[0].object.userData.panelId as string | undefined) ?? null)
                  : null;
              setPanelHoverHighlight(hitId);
              if (hitId && props.gazeDwellEnabled) {
                if (hitId !== gazePanelId) {
                  gazePanelId = hitId;
                  gazeStartMs = nowMs;
                }
                const prog = THREE.MathUtils.clamp((nowMs - gazeStartMs) / 1200, 0, 1);
                if (Math.abs(prog - lastGazeProgress) > 0.04) {
                  lastGazeProgress = prog;
                  callbacksRef.current.onGazeProgressChange?.(prog);
                }
                if (prog >= 1) {
                  gazePanelId = null;
                  gazeStartMs = 0;
                  lastGazeProgress = 0;
                  callbacksRef.current.onGazeProgressChange?.(0);
                  callbacksRef.current.onSelect3dPanel?.(hitId);
                }
              } else if (lastGazeProgress > 0) {
                gazePanelId = null;
                gazeStartMs = 0;
                lastGazeProgress = 0;
                callbacksRef.current.onGazeProgressChange?.(0);
              }
            }
          } else if (lastGazeProgress > 0) {
            gazePanelId = null;
            gazeStartMs = 0;
            lastGazeProgress = 0;
            callbacksRef.current.onGazeProgressChange?.(0);
          }
        }

        const depthBoost = Math.max(0.25, props.holoDepthFactor ?? 1);
        cockpitFillLight.color.lerp(coreColorRef.current, Math.min(1, delta * 4));
        cockpitFillLight.intensity =
          (props.agentsActive ? 2.6 + Math.sin(elapsed * 2.4) * 0.38 : 1.55) * depthBoost;

        // Counter-rotating 3D holographic floor telemetry rings & radar dial
        holoDialMesh.rotation.z = elapsed * 0.08;
        holoDialMat.opacity = Math.min(0.96, (0.72 + Math.sin(elapsed * 1.8) * 0.14) * depthBoost);
        outerGyroRing.rotation.z = -elapsed * 0.22;
        outerGyroRingMat.emissiveIntensity = (2.1 + Math.sin(elapsed * 2.5) * 0.45) * depthBoost;
        innerGyroRing.rotation.z = elapsed * 0.36;
        innerGyroRingMat.emissiveIntensity = (2.2 + Math.cos(elapsed * 2.1) * 0.45) * depthBoost;

        // 3D Floating Orbital Hologram Core
        orbitalCoreGroup.position.y = 0.56 + Math.sin(elapsed * 1.45) * 0.045;
        coreIcoMesh.rotation.y = elapsed * 0.65;
        coreIcoMesh.rotation.x = elapsed * 0.32;
        coreIcoMat.emissive.lerp(coreColorRef.current, Math.min(1, delta * 4));
        coreOrbit1.rotation.z = elapsed * 0.9;
        coreOrbit2.rotation.z = -elapsed * 0.72;
        beamCylMat.opacity = Math.min(0.22, (0.07 + Math.sin(elapsed * 2.2) * 0.025) * depthBoost);

        // Dual-layer floating data motes
        particles.rotation.y += delta * 0.018;
        particles.position.y = Math.sin(elapsed * 0.65) * 0.04;
        amberParticles.rotation.y -= delta * 0.024;
        amberParticles.position.y = Math.cos(elapsed * 0.55) * 0.035;
      }

      function afterDraw(cb: () => void) {
        const gl = renderer.getContext() as WebGL2RenderingContext;
        if (!gl || typeof gl.fenceSync !== "function") {
          frameId = window.setTimeout(cb, 80);
          return;
        }
        const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
        gl.flush();
        const poll = () => {
          if (disposed) return;
          const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
          if (state === gl.UNSIGNALED) {
            frameId = window.setTimeout(poll, 5);
          } else {
            if (sync) gl.deleteSync(sync);
            frameId = window.setTimeout(cb, 80);
          }
        };
        frameId = window.setTimeout(poll, 5);
      }

      function renderFrame() {
        const props = livePropsRef.current;
        if (renderer.xr.isPresenting) {
          renderer.render(scene, camera);
        } else if (props.vrStereo) {
          stereoEffect.render(scene, camera);
        } else {
          const { width, height } = getContainerSize();
          renderer.setScissorTest(false);
          renderer.setViewport(0, 0, width, height);
          renderer.render(scene, camera);
        }
      }

      function tick() {
        if (disposed) return;
        const now = performance.now();
        const delta = Math.min((now - lastFrameMs) / 1000, 0.1);
        lastFrameMs = now;
        const elapsed = (now - startMs) / 1000;
        updateScene(delta, elapsed);
        renderFrame();

        if (renderer.xr.isPresenting) return;
        if (isSoftwareGl) {
          afterDraw(tick);
        } else {
          frameId = requestAnimationFrame(tick);
        }
      }

      renderer.xr.addEventListener("sessionstart", () => {
        cancelAnimationFrame(frameId);
        clearTimeout(frameId);
        renderer.setAnimationLoop(() => {
          const now = performance.now();
          const delta = Math.min((now - lastFrameMs) / 1000, 0.1);
          lastFrameMs = now;
          const elapsed = (now - startMs) / 1000;
          updateScene(delta, elapsed);
          renderer.render(scene, camera);
        });
      });
      renderer.xr.addEventListener("sessionend", () => {
        renderer.setAnimationLoop(null);
        tick();
      });

      tick();

      return () => {
        disposed = true;
        cancelAnimationFrame(frameId);
        clearTimeout(frameId);
        resizeObserver.disconnect();
        renderer.setAnimationLoop(null);
        if (xrSessionRef.current) {
          xrSessionRef.current.end().catch(() => undefined);
          xrSessionRef.current = null;
        }
        rendererRef.current = null;
        stereoEffect.dispose();
        stereoEffectRef.current = null;
        renderer.domElement.removeEventListener("pointerdown", onCanvasPointerDown);
        renderer.domElement.removeEventListener("wheel", onCanvasWheel);
        window.removeEventListener("pointermove", onWindowPointerMove);
        window.removeEventListener("pointerup", onWindowPointerUp);
        window.removeEventListener("deviceorientation", onDeviceOrientation);
        window.removeEventListener("resize", applyResize);
        renderer.domElement.removeEventListener("webglcontextlost", onContextLost);
        renderer.domElement.removeEventListener("webglcontextrestored", onContextRestored);

        if (gltfRoot) {
          gltfRoot.traverse((child) => {
            if (child instanceof THREE.Mesh) {
              child.geometry?.dispose();
              const mats = Array.isArray(child.material) ? child.material : [child.material];
              mats.forEach((m) => m?.dispose());
            }
          });
        }
        for (const item of disposables) {
          item.dispose();
        }
        renderer.dispose();
        if (renderer.domElement.parentNode === container) {
          container.removeChild(renderer.domElement);
        }
      };
    }, []);

    return (
      <div
        className={`vr-canvas-backdrop ${interactive3d ? "interactive" : ""}`}
        aria-hidden="false"
      >
        <div ref={mountRef} className="vr-canvas-mount" />
        {contextLost && <div className="vr-canvas-fallback" />}
      </div>
    );
  }
);

export default VrCockpitCanvas;
