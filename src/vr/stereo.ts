/**
 * Vega2 — stereoskopické VR zobrazení pro telefon vložený do VR boxu.
 *
 * Modul řeší dvě věci odděleně:
 *  1. `stereoMath` — čisté fyzikální funkce (FOV půlky, px/°, disparita, IPD).
 *     Bez three.js, plně testovatelné.
 *  2. `StereoLensRenderer` — WebGL renderer, který pro každé oko vykreslí scénu
 *     do vlastního render targetu a výsledek složí na půlku obrazovky přes
 *     optickou korekci (Brownowský model barel + chromatická aberace + vignette).
 *
 * Proč vlastní renderer: `three/examples/jsm/effects/StereoEffect` umí jen dva
 * scissor viewporty. Čočky VR boxu mají pincushion zkreslení, takže bez
 * předzkreslení se rovné hrany prohnou a barvy se u okrajů rozjedou.
 */
import * as THREE from "three";

import type { VrLensProfileId } from "../lib/powerFeatures";

// ---------------------------------------------------------------------------
// Optické profily čoček
// ---------------------------------------------------------------------------

export type LensOptics = {
  /** Horizontální FOV jedné čočky ve stupních (parametr boxu). */
  lensFovDeg: number;
  /** Brownův koeficient prvního řádu (barel). */
  k1: number;
  /** Brownův koeficient druhého řádu. */
  k2: number;
  /** Radiální rozestup barevných kanálů (podíl). */
  chroma: number;
  /** Síla okrajového ztmavení 0..1. */
  vignette: number;
  /** O kolik se musí rozšířit FOV renderu, aby warp měl odkud čerpat. */
  fovBoost: number;
  /** Vzdálenost, ve které má UI plavat (metry) — konvergenční komfort. */
  uiDistanceM: number;
};

export const LENS_OPTICS: Record<VrLensProfileId, LensOptics> = {
  none: {
    lensFovDeg: 90,
    k1: 0,
    k2: 0,
    chroma: 0,
    vignette: 0,
    fovBoost: 1,
    uiDistanceM: 2.4,
  },
  "vr-box-2": {
    lensFovDeg: 92,
    k1: 0.3,
    k2: 0.07,
    chroma: 0.004,
    vignette: 0.42,
    fovBoost: 1.1,
    uiDistanceM: 2.4,
  },
  "cardboard-v2": {
    lensFovDeg: 88,
    k1: 0.36,
    k2: 0.1,
    chroma: 0.006,
    vignette: 0.55,
    fovBoost: 1.15,
    uiDistanceM: 2.2,
  },
  "destek-v5": {
    lensFovDeg: 96,
    k1: 0.24,
    k2: 0.05,
    chroma: 0.003,
    vignette: 0.34,
    fovBoost: 1.06,
    uiDistanceM: 2.6,
  },
};

export function getLensOptics(profile: VrLensProfileId | undefined): LensOptics {
  return (profile && LENS_OPTICS[profile]) || LENS_OPTICS["vr-box-2"];
}

// ---------------------------------------------------------------------------
// Čistá matematika
// ---------------------------------------------------------------------------

export const IPD_MIN_MM = 54;
export const IPD_MAX_MM = 74;
export const FOV_MIN_DEG = 50;
export const FOV_MAX_DEG = 110;

export function clampNumber(value: unknown, min: number, max: number, fallback: number): number {
  const n = typeof value === "number" && Number.isFinite(value) ? value : fallback;
  return Math.min(max, Math.max(min, n));
}

/** Vertikální FOV, které při daném poměru půlky odpovídá horizontálnímu FOV čočky. */
export function verticalFovForHalfAspect(lensFovDeg: number, halfAspect: number): number {
  const safeLens = clampNumber(lensFovDeg, 40, 140, 90);
  const safeAspect = Math.max(0.1, Number.isFinite(halfAspect) ? halfAspect : 1);
  const vFov = (2 * Math.atan(Math.tan((safeLens * Math.PI) / 360) / safeAspect) * 180) / Math.PI;
  return clampNumber(vFov, 35, 145, 90);
}

/** Horizontální FOV z vertikálního a poměru stran. */
export function horizontalFov(vFovDeg: number, aspect: number): number {
  const safeAspect = Math.max(0.1, Number.isFinite(aspect) ? aspect : 1);
  const h = (2 * Math.atan(Math.tan((vFovDeg * Math.PI) / 360) * safeAspect) * 180) / Math.PI;
  return Math.min(179, Math.max(1, h));
}

/** Ohnisková vzdálenost v pixelech pro půlku displeje. */
export function focalPx(halfWidthPx: number, hFovDeg: number): number {
  const halfRad = (Math.max(1, Math.min(179, hFovDeg)) * Math.PI) / 360;
  return (Math.max(1, halfWidthPx) / 2) / Math.tan(halfRad);
}

/**
 * Horizontální posun, kterým se má prvek v HUD posunout pro dané oko, aby jeho
 * disparita odpovídala skutečné hloubce `distanceM`. Vrací kladné číslo.
 */
export function parallaxPxForEye(
  ipdMm: number,
  halfWidthPx: number,
  hFovDeg: number,
  distanceM: number
): number {
  const ipd = clampNumber(ipdMm, IPD_MIN_MM, IPD_MAX_MM, 64) / 1000;
  const z = Math.max(0.25, distanceM);
  return (focalPx(halfWidthPx, hFovDeg) * (ipd / 2)) / z;
}

/** Poměr mezi optickým zvětšením čočky a geometrií renderu (pro korekci IPD). */
export function lensDepthGain(lensFovDeg: number, hFovDeg: number): number {
  const a = Math.tan((lensFovDeg * Math.PI) / 360);
  const b = Math.tan((Math.max(1, hFovDeg) * Math.PI) / 360);
  return b <= 0 ? 1 : a / b;
}

/** Úhel pohledu na pixel — pro výpočet čitelnosti textu ve VR. */
export function pxPerDegree(halfWidthPx: number, hFovDeg: number): number {
  return Math.max(1, halfWidthPx) / Math.max(1, hFovDeg);
}

/** Minimální čitelná velikost písma (px) pro daný úhel. */
export function fontSizeForAngle(halfWidthPx: number, hFovDeg: number, angleDeg: number): number {
  return Math.max(9, Math.round(pxPerDegree(halfWidthPx, hFovDeg) * angleDeg * 10) / 10);
}

// ---------------------------------------------------------------------------
// WebGL stereo renderer s optickou korekcí
// ---------------------------------------------------------------------------

const QUAD_VERTEX = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}
`;

const QUAD_FRAGMENT = /* glsl */ `
precision highp float;
uniform sampler2D uTex;
uniform float uK1;
uniform float uK2;
uniform float uChroma;
uniform float uVignette;
uniform float uAspect;
uniform float uZoom;
varying vec2 vUv;

void main() {
  vec2 p = vUv * 2.0 - 1.0;
  // normalizace na kruhovou vzdálenost, aby warp nebyl eliptický
  vec2 q = vec2(p.x * uAspect, p.y);
  float norm = uAspect * uAspect + 1.0;
  float r2 = dot(q, q) / norm;
  float scale = 1.0 + uK1 * r2 + uK2 * r2 * r2;

  vec2 base = p * scale / uZoom;
  vec2 uvG = 0.5 + 0.5 * base;
  vec2 uvR = 0.5 + 0.5 * (p * scale * (1.0 + uChroma) / uZoom);
  vec2 uvB = 0.5 + 0.5 * (p * scale * (1.0 - uChroma) / uZoom);

  vec3 col = vec3(
    texture2D(uTex, clamp(uvR, 0.0, 1.0)).r,
    texture2D(uTex, clamp(uvG, 0.0, 1.0)).g,
    texture2D(uTex, clamp(uvB, 0.0, 1.0)).b
  );

  float radial = sqrt(r2);
  float vig = smoothstep(0.62, 1.02, radial) * uVignette;
  col *= 1.0 - vig;

  gl_FragColor = vec4(col, 1.0);
}
`;

export type StereoLensRendererOptions = {
  /** Pevné rozlišení render targetu; 0 = z canvasu. */
  eyeSeparation?: number;
};

/**
 * Vykresluje scénu dvakrát (per oko) do oddělených render targetů a výsledek
 * skládá na půlky displeje s optickou korekcí.
 */
export class StereoLensRenderer {
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly quadCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private readonly material: THREE.ShaderMaterial;
  private readonly quad: THREE.Mesh;
  private targetLeft: THREE.WebGLRenderTarget | null = null;
  private targetRight: THREE.WebGLRenderTarget | null = null;
  private width = 1;
  private height = 1;
  private pixelRatio = 1;
  private eyeSeparation = 0.064;
  private optics: LensOptics = LENS_OPTICS["vr-box-2"];
  private zoom = 1;
  private cameraLeft = new THREE.PerspectiveCamera();
  private cameraRight = new THREE.PerspectiveCamera();
  private failed = false;

  constructor(renderer: THREE.WebGLRenderer, options: StereoLensRendererOptions = {}) {
    this.renderer = renderer;
    if (typeof options.eyeSeparation === "number") {
      this.eyeSeparation = options.eyeSeparation;
    }

    this.material = new THREE.ShaderMaterial({
      vertexShader: QUAD_VERTEX,
      fragmentShader: QUAD_FRAGMENT,
      uniforms: {
        uTex: { value: null },
        uK1: { value: this.optics.k1 },
        uK2: { value: this.optics.k2 },
        uChroma: { value: this.optics.chroma },
        uVignette: { value: this.optics.vignette },
        uAspect: { value: 1 },
        uZoom: { value: 1 },
      },
      depthTest: false,
      depthWrite: false,
      toneMapped: false,
    });
    this.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.material);
    this.quad.frustumCulled = false;
    this.scene.add(this.quad);
  }

  /** Velikost v CSS pixelech (stejná jednotka, jakou používá renderer.setSize). */
  setSize(width: number, height: number, pixelRatio = this.renderer.getPixelRatio()): void {
    const w = Math.max(2, Math.floor(width));
    const h = Math.max(2, Math.floor(height));
    const dpr = Math.max(0.5, Math.min(pixelRatio, 3));
    if (w === this.width && h === this.height && dpr === this.pixelRatio && this.targetLeft) {
      return;
    }
    this.width = w;
    this.height = h;
    this.pixelRatio = dpr;
    const bw = Math.max(2, Math.round((w / 2) * dpr));
    const bh = Math.max(2, Math.round(h * dpr));
    this.disposeTargets();
    this.targetLeft = this.createTarget(bw, bh);
    this.targetRight = this.createTarget(bw, bh);
  }

  setEyeSeparation(meters: number): void {
    this.eyeSeparation = Math.min(0.09, Math.max(0.045, Number.isFinite(meters) ? meters : 0.064));
  }

  setOptics(optics: LensOptics): void {
    this.optics = optics;
    this.material.uniforms.uK1.value = optics.k1;
    this.material.uniforms.uK2.value = optics.k2;
    this.material.uniforms.uChroma.value = optics.chroma;
    this.material.uniforms.uVignette.value = optics.vignette;
  }

  /** Celkové měřítko obrazu (1 = bez změny); uživatelská kalibrace. */
  setZoom(zoom: number): void {
    this.zoom = Math.min(1.2, Math.max(0.8, Number.isFinite(zoom) ? zoom : 1));
    this.material.uniforms.uZoom.value = this.zoom;
  }

  /** Vertikální FOV kamery pro jedno oko vzhledem k poměru půlky. */
  eyeVerticalFov(): number {
    const halfAspect = this.width / 2 / Math.max(1, this.height);
    // Strop 118°: vyssi FOV zpusobi, ze je obrazek "daleko" a vse je male.
    const raw = verticalFovForHalfAspect(this.optics.lensFovDeg, halfAspect) * this.optics.fovBoost;
    return Math.min(118, raw);
  }

  render(scene: THREE.Scene, camera: THREE.PerspectiveCamera): void {
    if (this.failed) {
      this.renderer.render(scene, camera);
      return;
    }
    try {
      this.renderStereo(scene, camera);
    } catch (err) {
      // Kdyby ovladač warp shader nezkompiloval, nesmí zůstat černá obrazovka.
      this.failed = true;
      console.warn("[Vega2] Stereo warp selhal, přepínám na mono render:", err);
      this.renderer.setScissorTest(false);
      this.renderer.setRenderTarget(null);
      this.renderer.render(scene, camera);
    }
  }

  private renderStereo(scene: THREE.Scene, camera: THREE.PerspectiveCamera): void {
    if (!this.targetLeft || !this.targetRight) {
      this.setSize(this.width, this.height);
      if (!this.targetLeft || !this.targetRight) return;
    }

    const halfAspect = this.width / 2 / Math.max(1, this.height);
    const vFov = this.eyeVerticalFov();
    const worldQuat = camera.getWorldQuaternion(new THREE.Quaternion());

    this.updateEyeCamera(this.cameraLeft, camera, worldQuat, vFov, halfAspect, -1);
    this.updateEyeCamera(this.cameraRight, camera, worldQuat, vFov, halfAspect, 1);

    const renderer = this.renderer;
    const previousTarget = renderer.getRenderTarget();
    const autoClear = renderer.autoClear;
    renderer.autoClear = true;

    renderer.setRenderTarget(this.targetLeft);
    renderer.clear();
    renderer.render(scene, this.cameraLeft);

    renderer.setRenderTarget(this.targetRight);
    renderer.clear();
    renderer.render(scene, this.cameraRight);

    renderer.setRenderTarget(previousTarget);

    // Složení na půlky displeje.
    // POZOR: s autoClear = true by druhy render vycistil cely framebuffer
    // a leve oko by zustalo cerne. Canvas se cisti jednou, pak se uz neclearuje.
    renderer.autoClear = false;
    renderer.setScissorTest(false);
    renderer.setViewport(0, 0, this.width, this.height);
    renderer.clear();

    const halfW = this.width / 2;
    this.material.uniforms.uAspect.value = halfAspect;

    renderer.setViewport(0, 0, halfW, this.height);
    this.material.uniforms.uTex.value = this.targetLeft.texture;
    renderer.render(this.scene, this.quadCamera);

    renderer.setViewport(halfW, 0, halfW, this.height);
    this.material.uniforms.uTex.value = this.targetRight.texture;
    renderer.render(this.scene, this.quadCamera);

    renderer.setViewport(0, 0, this.width, this.height);
    renderer.autoClear = autoClear;
  }

  dispose(): void {
    this.disposeTargets();
    this.material.dispose();
    this.quad.geometry.dispose();
    this.scene.remove(this.quad);
  }

  private createTarget(width: number, height: number): THREE.WebGLRenderTarget {
    const target = new THREE.WebGLRenderTarget(width, height, {
      depthBuffer: true,
      stencilBuffer: false,
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      generateMipmaps: false,
    });
    target.texture.wrapS = THREE.ClampToEdgeWrapping;
    target.texture.wrapT = THREE.ClampToEdgeWrapping;
    return target;
  }

  private disposeTargets(): void {
    this.targetLeft?.dispose();
    this.targetRight?.dispose();
    this.targetLeft = null;
    this.targetRight = null;
  }

  private updateEyeCamera(
    eyeCamera: THREE.PerspectiveCamera,
    source: THREE.PerspectiveCamera,
    quat: THREE.Quaternion,
    vFov: number,
    halfAspect: number,
    sign: number
  ): void {
    const offset = new THREE.Vector3((sign * this.eyeSeparation) / 2, 0, 0).applyQuaternion(quat);
    eyeCamera.position.copy(source.position).add(offset);
    eyeCamera.quaternion.copy(quat);
    eyeCamera.near = source.near;
    eyeCamera.far = source.far;
    eyeCamera.fov = vFov;
    eyeCamera.aspect = halfAspect;
    eyeCamera.updateProjectionMatrix();
    eyeCamera.updateMatrixWorld(true);
  }
}
