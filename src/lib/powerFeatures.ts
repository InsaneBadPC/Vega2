import type { ProjectFile, SessionRecord, TaskItem } from "./workspaceStore";
import {
  computeDeterministicEmbedding,
  computeImportanceScore,
  type LongTermVectorChunk,
} from "./vectorMemory";
import type { VegaInstalledTool } from "./vegaDynamicTools";

export const APP_BRAND_NAME = "Vega2";
export const APP_SHORT_NAME = "Vega2";

export type VrLensProfileId = "none" | "vr-box-2" | "cardboard-v2" | "destek-v5";

export type VrLensProfile = {
  id: VrLensProfileId;
  label: string;
  barrelScale: number;
  borderRadiusPct: number;
  chromaticPx: number;
  vignetteStrength: number;
};

export const VR_LENS_PROFILES: Record<VrLensProfileId, VrLensProfile> = {
  none: {
    id: "none",
    label: "Bez zkreslení",
    barrelScale: 1,
    borderRadiusPct: 0,
    chromaticPx: 0,
    vignetteStrength: 0,
  },
  "vr-box-2": {
    id: "vr-box-2",
    label: "VR Box 2.0",
    barrelScale: 0.94,
    borderRadiusPct: 18,
    chromaticPx: 1.2,
    vignetteStrength: 0.45,
  },
  "cardboard-v2": {
    id: "cardboard-v2",
    label: "Cardboard v2",
    barrelScale: 0.9,
    borderRadiusPct: 24,
    chromaticPx: 1.8,
    vignetteStrength: 0.58,
  },
  "destek-v5": {
    id: "destek-v5",
    label: "Destek V5",
    barrelScale: 0.95,
    borderRadiusPct: 14,
    chromaticPx: 0.9,
    vignetteStrength: 0.35,
  },
};

export type VrBackgroundMode = "cockpit-3d" | "oled-black" | "ar-passthrough";

export type StereoCalibrationConfig = {
  lensOffsetXPx: number;
  lensOffsetYPx: number;
  leftEyeDeltaYPx: number;
  barrelZoomPct: number;
  vrUiScalePct: number;
  holoDepthIntensityPct: number;
  showCalibrationGrid: boolean;
};

export const DEFAULT_STEREO_CALIBRATION: StereoCalibrationConfig = {
  lensOffsetXPx: 0,
  lensOffsetYPx: 0,
  leftEyeDeltaYPx: 0,
  barrelZoomPct: 100,
  vrUiScalePct: 100,
  holoDepthIntensityPct: 100,
  showCalibrationGrid: false,
};

export function clampStereoCalibration(
  input: Partial<StereoCalibrationConfig>,
  fallback: StereoCalibrationConfig = DEFAULT_STEREO_CALIBRATION
): StereoCalibrationConfig {
  const clamp = (val: unknown, min: number, max: number, def: number) => {
    const n = typeof val === "number" && Number.isFinite(val) ? val : def;
    return Math.min(max, Math.max(min, Number(n.toFixed(1))));
  };
  return {
    lensOffsetXPx: clamp(input.lensOffsetXPx, -40, 40, fallback.lensOffsetXPx),
    lensOffsetYPx: clamp(input.lensOffsetYPx, -30, 30, fallback.lensOffsetYPx),
    leftEyeDeltaYPx: clamp(input.leftEyeDeltaYPx, -15, 15, fallback.leftEyeDeltaYPx),
    barrelZoomPct: clamp(input.barrelZoomPct, 82, 108, fallback.barrelZoomPct),
    vrUiScalePct: clamp(input.vrUiScalePct, 75, 135, fallback.vrUiScalePct ?? 100),
    holoDepthIntensityPct: clamp(
      input.holoDepthIntensityPct,
      0,
      150,
      fallback.holoDepthIntensityPct ?? 100
    ),
    showCalibrationGrid:
      typeof input.showCalibrationGrid === "boolean"
        ? input.showCalibrationGrid
        : fallback.showCalibrationGrid,
  };
}

export type StereoEyeTransformResult = {
  eye: "L" | "R";
  ipdShiftPx: number;
  totalOffsetX: number;
  totalOffsetY: number;
  effectiveScale: number;
  uiScaleFactor: number;
  holoDepthFactor: number;
  borderRadiusPct: number;
  vignetteStrength: number;
  chromaticPx: number;
};

export function computeStereoEyeCalibrationTransform(
  eye: "L" | "R",
  ipdMm: number,
  lensProfile: VrLensProfileId,
  calibration: Partial<StereoCalibrationConfig> = DEFAULT_STEREO_CALIBRATION
): StereoEyeTransformResult {
  const clampedIpd = Math.min(74, Math.max(54, Number.isFinite(ipdMm) ? ipdMm : 64));
  const safeCalib = clampStereoCalibration(calibration);
  const profile = VR_LENS_PROFILES[lensProfile] ?? VR_LENS_PROFILES.none;
  // Left eye shifts left (-1) when IPD increases; right eye shifts right (+1)
  const eyeSign = eye === "L" ? -1 : 1;
  const ipdShiftPx = Number(((clampedIpd - 64) * 1.35 * eyeSign).toFixed(2));
  const totalOffsetX = Number((ipdShiftPx + safeCalib.lensOffsetXPx * eyeSign).toFixed(2));
  const deltaY = eye === "L" ? safeCalib.leftEyeDeltaYPx : -safeCalib.leftEyeDeltaYPx;
  const totalOffsetY = Number((safeCalib.lensOffsetYPx + deltaY).toFixed(2));
  const effectiveScale = Number(
    (profile.barrelScale * (safeCalib.barrelZoomPct / 100)).toFixed(3)
  );
  const uiScaleFactor = Number((safeCalib.vrUiScalePct / 100).toFixed(3));
  const holoDepthFactor = Number((safeCalib.holoDepthIntensityPct / 100).toFixed(3));
  return {
    eye,
    ipdShiftPx,
    totalOffsetX,
    totalOffsetY,
    effectiveScale,
    uiScaleFactor,
    holoDepthFactor,
    borderRadiusPct: profile.borderRadiusPct,
    vignetteStrength: profile.vignetteStrength,
    chromaticPx: profile.chromaticPx,
  };
}

export type WorkspaceProjectProfile = {
  id: string;
  name: string;
  cwd: string;
  description: string;
  previewUrl: string;
  branch: string;
};

export const DEFAULT_WORKSPACE_PROJECTS: WorkspaceProjectProfile[] = [
  {
    id: "proj-vega-core",
    name: "VegaCore",
    cwd: "~/VegaCore",
    description: "Hlavní 3D VR kokpit & Termux AI orchestrátor",
    previewUrl: "local-sandbox",
    branch: "main",
  },
  {
    id: "proj-insane-servis",
    name: "InsaneServis",
    cwd: "~/InsaneServis",
    description: "Servisní automatizace a Android APK moduly",
    previewUrl: "http://localhost:5173",
    branch: "main",
  },
  {
    id: "proj-termux-scripts",
    name: "TermuxScripts",
    cwd: "~/scripts",
    description: "CLI skripty, cron automatizace a systémové nástroje",
    previewUrl: "local-sandbox",
    branch: "develop",
  },
];

export type GitCommitEntry = {
  hash: string;
  message: string;
  author: string;
  time: string;
  branch: string;
  filesChanged: number;
};

export type GitStashEntry = {
  id: string;
  label: string;
  createdAt: string;
  files: ProjectFile[];
};

export const INITIAL_GIT_COMMITS: GitCommitEntry[] = [
  {
    hash: "a94f2c1",
    message: "feat(vega): přejmenování aplikace na Vega2 & rozšíření VR kokpitu",
    author: "Vega AI",
    time: "před chvílí",
    branch: "main",
    filesChanged: 6,
  },
  {
    hash: "7e31b08",
    message: "fix(apk): oprava GitHub Actions Capacitor 8 Java 21 & SDK 36 buildu",
    author: "Kilo Code",
    time: "dnes",
    branch: "main",
    filesChanged: 3,
  },
  {
    hash: "4c19d72",
    message: "feat(memory): víceúrovňová vektorová paměť a which kontrola skriptů",
    author: "Antigravity",
    time: "včera",
    branch: "main",
    filesChanged: 5,
  },
];

export type PluginTriggerType =
  | "manual"
  | "on-commit"
  | "on-file-save"
  | "on-error"
  | "on-charge"
  | "interval-5m";

export const PLUGIN_TRIGGER_LABELS: Record<PluginTriggerType, string> = {
  manual: "Ručně",
  "on-commit": "Po Git commitu",
  "on-file-save": "Při uložení souboru",
  "on-error": "Při chybě v terminálu",
  "on-charge": "Při nabíjení baterie",
  "interval-5m": "Každých 5 min (Cron)",
};

export function shouldRunPluginForTrigger(
  pluginName: string,
  triggerMap: Record<string, PluginTriggerType>,
  firedTrigger: Exclude<PluginTriggerType, "manual">
): boolean {
  return triggerMap[pluginName] === firedTrigger;
}

/**
 * Indexes project source files into semantic LongTermVectorChunk objects for Codebase RAG.
 */
export function buildCodebaseRagChunks(
  files: ProjectFile[],
  projectName = "VegaCore"
): Array<LongTermVectorChunk & { text: string; dimensions: number }> {
  const nowIso = new Date().toISOString();
  const nowMs = Date.now();
  return files.map((file, index) => {
    const snippet = file.content.replace(/\s+/g, " ").trim().slice(0, 220);
    const title = `[RAG · ${projectName}] ${file.path}`;
    const text = `Soubor ${file.path} (${file.language}) v projektu ${projectName}: ${snippet}`;
    const vector = computeDeterministicEmbedding(`${title} ${text}`, 24);
    const importanceScore = computeImportanceScore(
      {
        confidence: 0.9,
        decayScore: 0.95,
        pinned: index === 0,
        type: "fact",
        updatedAt: nowIso,
      },
      nowMs
    );
    const chunkId = `rag-${projectName.toLowerCase()}-${file.path.replace(/[^a-zA-Z0-9]+/g, "-")}`;
    return {
      id: chunkId,
      memoryId: chunkId,
      title,
      content: text,
      text,
      scope: "project",
      scopeKey: projectName,
      memoryType: "fact",
      tags: ["rag", "codebase", file.language, projectName.toLowerCase()],
      pinned: index === 0,
      importanceScore,
      timestamp: nowIso,
      updatedAt: nowIso,
      vector,
      vectorDimensions: vector.length,
      vectorSignature: vector
        .slice(0, 4)
        .map((v) => v.toFixed(2))
        .join(","),
      dimensions: vector.length,
    };
  });
}

export type CommandPaletteItem = {
  id: string;
  category: "panel" | "file" | "vr" | "project" | "agent" | "tool" | "memory" | "git";
  title: string;
  subtitle: string;
  keywords: string;
  actionId?: string;
  payload?: string;
};

export function filterCommandPaletteItems(
  items: CommandPaletteItem[],
  query: string
): CommandPaletteItem[] {
  const q = query.trim().toLowerCase();
  if (!q) return items.slice(0, 24);
  const tokens = q.split(/\s+/).filter(Boolean);
  return items
    .map((item) => {
      const hay = `${item.title} ${item.subtitle} ${item.keywords} ${item.category}`.toLowerCase();
      let score = 0;
      for (const tok of tokens) {
        if (item.title.toLowerCase().startsWith(tok)) score += 5;
        else if (item.title.toLowerCase().includes(tok)) score += 3;
        else if (hay.includes(tok)) score += 1;
        else return { item, score: -1 };
      }
      return { item, score };
    })
    .filter((entry) => entry.score > 0)
    .sort((a, b) => b.score - a.score)
    .map((entry) => entry.item);
}

export type VegaWorkspaceBackup = {
  schemaVersion: "vega-backup-v1";
  appName: string;
  exportedAt: string;
  activeProjectCwd: string;
  files: ProjectFile[];
  tasks: TaskItem[];
  sessions: SessionRecord[];
  installedTools: VegaInstalledTool[];
  pluginTriggers: Record<string, PluginTriggerType>;
  gitBranch: string;
  gitCommits: GitCommitEntry[];
};

export function buildWorkspaceBackup(input: Omit<VegaWorkspaceBackup, "schemaVersion" | "appName" | "exportedAt">): VegaWorkspaceBackup {
  return {
    schemaVersion: "vega-backup-v1",
    appName: APP_BRAND_NAME,
    exportedAt: new Date().toISOString(),
    ...input,
  };
}

export function parseWorkspaceBackup(rawJson: string): VegaWorkspaceBackup | null {
  try {
    const parsed = JSON.parse(rawJson) as Partial<VegaWorkspaceBackup>;
    if (
      parsed &&
      parsed.schemaVersion === "vega-backup-v1" &&
      Array.isArray(parsed.files) &&
      Array.isArray(parsed.tasks)
    ) {
      return {
        schemaVersion: "vega-backup-v1",
        appName: parsed.appName || APP_BRAND_NAME,
        exportedAt: parsed.exportedAt || new Date().toISOString(),
        activeProjectCwd: parsed.activeProjectCwd || "~/VegaCore",
        files: parsed.files,
        tasks: parsed.tasks,
        sessions: Array.isArray(parsed.sessions) ? parsed.sessions : [],
        installedTools: Array.isArray(parsed.installedTools) ? parsed.installedTools : [],
        pluginTriggers:
          parsed.pluginTriggers && typeof parsed.pluginTriggers === "object"
            ? parsed.pluginTriggers
            : {},
        gitBranch: parsed.gitBranch || "main",
        gitCommits: Array.isArray(parsed.gitCommits) ? parsed.gitCommits : INITIAL_GIT_COMMITS,
      };
    }
    return null;
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------
// Feature flagy — ovládají volitelné moduly (VR, Workspace API, Capacitor, cloud fallback).
// Čtou se z env (server) nebo z import.meta.env / localStorage (klient).
// Výchozí: zapnuto, pokud není explicitně vypnuto ("0", "false", "off").
// ---------------------------------------------------------------------------

function envFlagEnabled(key: string, defaultValue: boolean): boolean {
  // Server (Node.js)
  if (typeof process !== "undefined" && process.env) {
    const v = process.env[key];
    if (v !== undefined) return v !== "0" && v !== "false" && v !== "off" && v !== "";
  }
  // Klient (Vite / browser)
  if (typeof import.meta !== "undefined" && (import.meta as { env?: Record<string, string> }).env) {
    const v = (import.meta as { env?: Record<string, string> }).env![key];
    if (v !== undefined) return v !== "0" && v !== "false" && v !== "off" && v !== "";
  }
  // localStorage (klient, přepsání uživatele)
  if (typeof localStorage !== "undefined") {
    try {
      const v = localStorage.getItem(`vega2_feature_${key}`);
      if (v !== null) return v !== "0" && v !== "false" && v !== "off" && v !== "";
    } catch {
      /* ignore */
    }
  }
  return defaultValue;
}

export const ENABLE_VR_STEREO = envFlagEnabled("VEGA_VR_STEREO", true);
export const ENABLE_WORKSPACE_API = envFlagEnabled("VEGA_WORKSPACE_API", true);
export const ENABLE_CAPACITOR = envFlagEnabled("VEGA_CAPACITOR", true);
export const ENABLE_CLOUD_TERMUX_FALLBACK = envFlagEnabled("VEGA_CLOUD_TERMUX_FALLBACK", false);
