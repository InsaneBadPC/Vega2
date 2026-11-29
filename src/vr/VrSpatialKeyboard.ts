/**
 * Vega2 — prostorová VR klávesnice.
 *
 * Klávesnice není DOM vrstva přes obrazovku: je to skutečný objekt ve scéně
 * (plocha s CanvasTexture), takže ji stereoskopický renderer kreslí pro každé
 * oko zvlášť s korektní perspektivou — je součástí prostředí, ne overlay.
 *
 * Ovládání: paprsek z kamery (gaze / dotyk / myš) trefí klávesu, ta se rozsvítí
 * a vrátí znak přes callback.
 */
import * as THREE from "three";

export type SpatialKey = { label: string; value: string; width: number };

const ROWS: SpatialKey[][] = [
  ["1", "2", "3", "4", "5", "6", "7", "8", "9", "0"].map((l) => ({ label: l, value: l, width: 1 })),
  ["Q", "W", "E", "R", "T", "Z", "U", "I", "O", "P"].map((l) => ({ label: l, value: l.toLowerCase(), width: 1 })),
  ["A", "S", "D", "F", "G", "H", "J", "K", "L"].map((l) => ({ label: l, value: l.toLowerCase(), width: 1 })),
  [
    { label: "⌫", value: "Backspace", width: 1.5 },
    ...["Y", "X", "C", "V", "B", "N", "M"].map((l) => ({ label: l, value: l.toLowerCase(), width: 1 })),
    { label: "⏎", value: "Enter", width: 1.5 },
  ],
  [
    { label: "mezerník", value: " ", width: 6 },
    { label: "zavřít", value: "__close__", width: 2 },
  ],
];

const COLS = 10;
const TEX_W = 1600;
const TEX_H = 720;

export class VrSpatialKeyboard {
  readonly mesh: THREE.Mesh;
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private texture: THREE.CanvasTexture;
  private pressed: string | null = null;
  private hovered: string | null = null;
  private raycaster = new THREE.Raycaster();
  private dirty = true;

  constructor(width = 1.35) {
    this.canvas = document.createElement("canvas");
    this.canvas.width = TEX_W;
    this.canvas.height = TEX_H;
    this.ctx = this.canvas.getContext("2d") as CanvasRenderingContext2D;
    this.texture = new THREE.CanvasTexture(this.canvas);
    this.texture.colorSpace = THREE.SRGBColorSpace;
    this.texture.anisotropy = 4;

    const height = (width * TEX_H) / TEX_W;
    const material = new THREE.MeshBasicMaterial({
      map: this.texture,
      transparent: true,
      depthWrite: false,
      toneMapped: false,
    });
    this.mesh = new THREE.Mesh(new THREE.PlaneGeometry(width, height), material);
    this.mesh.name = "part_WKB";
    this.mesh.renderOrder = 30;
    this.mesh.visible = false;
    this.draw();
  }

  setVisible(visible: boolean): void {
    this.mesh.visible = visible;
  }

  get visible(): boolean {
    return this.mesh.visible;
  }

  /** Uloží plochu doprostřed před kameru (2D souřadnice ve world space). */
  placeInFrontOf(camera: THREE.Camera, distance = 0.62, dropY = -0.16): void {
    const dir = new THREE.Vector3(0, 0, -1).applyQuaternion(camera.quaternion);
    this.mesh.position.copy(camera.position).addScaledVector(dir, distance);
    this.mesh.position.y += dropY;
    this.mesh.quaternion.copy(camera.quaternion);
    this.mesh.updateMatrixWorld(true);
  }

  /** Vrací znak, nebo null když paprsek nic netrefil. */
  hit(camera: THREE.Camera, ndc: THREE.Vector2): string | null {
    if (!this.mesh.visible) return null;
    this.raycaster.setFromCamera(ndc, camera);
    const hit = this.raycaster.intersectObject(this.mesh, false)[0];
    if (!hit || !hit.uv) return null;
    return this.keyAtUv(hit.uv.x, hit.uv.y);
  }

  keyAtUv(u: number, v: number): string | null {
    const layout = this.layout();
    const px = u * TEX_W;
    const py = (1 - v) * TEX_H;
    for (const k of layout) {
      if (px >= k.x && px <= k.x + k.w && py >= k.y && py <= k.y + k.h) return k.value;
    }
    return null;
  }

  press(value: string | null): void {
    this.pressed = value;
    this.dirty = true;
  }

  setHover(value: string | null): void {
    if (this.hovered === value) return;
    this.hovered = value;
    this.dirty = true;
  }

  /** Překreslí texturu, jen když se změnil stav. */
  update(): void {
    if (!this.dirty) return;
    this.dirty = false;
    this.draw();
    this.texture.needsUpdate = true;
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
    this.texture.dispose();
  }

  private layout() {
    const pad = 34;
    const gap = 14;
    const rows = ROWS.length;
    const cellW = (TEX_W - pad * 2 - gap * (COLS - 1)) / COLS;
    const cellH = (TEX_H - pad * 2 - gap * (rows - 1)) / rows;
    const out: { value: string; label: string; x: number; y: number; w: number; h: number }[] = [];
    let y = pad;
    for (const row of ROWS) {
      let x = pad;
      const units = row.reduce((s, k) => s + k.width, 0);
      const rowScale = (TEX_W - pad * 2 - gap * (row.length - 1)) / (COLS * cellW);
      void rowScale;
      for (const key of row) {
        const w = key.width * cellW + (key.width - 1) * gap;
        out.push({ value: key.value, label: key.label, x, y, w, h: cellH });
        x += w + gap;
      }
      // vycentrovat krátké řádky
      const rowWidth = x - gap - pad;
      const shift = ((TEX_W - pad * 2) - rowWidth) / 2;
      if (shift > 0) {
        for (const k of out.filter((k) => k.y === y)) k.x += shift;
      }
      void units;
      y += cellH + gap;
    }
    return out;
  }

  private draw(): void {
    const ctx = this.ctx;
    ctx.clearRect(0, 0, TEX_W, TEX_H);

    // panel
    const r = 28;
    ctx.fillStyle = "rgba(4, 18, 38, 0.94)";
    ctx.strokeStyle = "rgba(110, 226, 255, 0.65)";
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(r, 0);
    ctx.arcTo(TEX_W, 0, TEX_W, TEX_H, r);
    ctx.arcTo(TEX_W, TEX_H, 0, TEX_H, r);
    ctx.arcTo(0, TEX_H, 0, 0, r);
    ctx.arcTo(0, 0, TEX_W, 0, r);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    for (const k of this.layout()) {
      const active = this.pressed === k.value || this.hovered === k.value;
      ctx.fillStyle = active ? "rgba(88, 230, 255, 0.92)" : "rgba(10, 34, 62, 0.92)";
      ctx.strokeStyle = active ? "rgba(210, 250, 255, 0.95)" : "rgba(80, 190, 235, 0.5)";
      ctx.lineWidth = 3;
      this.roundRect(k.x, k.y, k.w, k.h, 14);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = active ? "#03202f" : "#dff7ff";
      const isWord = k.label.length > 2;
      ctx.font = `${isWord ? 700 : 700} ${isWord ? 34 : 52}px "JetBrains Mono", monospace`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(k.label, k.x + k.w / 2, k.y + k.h / 2);
    }
  }

  private roundRect(x: number, y: number, w: number, h: number, radius: number): void {
    const ctx = this.ctx;
    ctx.beginPath();
    ctx.moveTo(x + radius, y);
    ctx.arcTo(x + w, y, x + w, y + h, radius);
    ctx.arcTo(x + w, y + h, x, y + h, radius);
    ctx.arcTo(x, y + h, x, y, radius);
    ctx.arcTo(x, y, x + w, y, radius);
    ctx.closePath();
  }
}
