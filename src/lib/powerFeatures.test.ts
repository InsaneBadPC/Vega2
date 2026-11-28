import test from "node:test";
import assert from "node:assert/strict";
import {
  APP_BRAND_NAME,
  DEFAULT_STEREO_CALIBRATION,
  VR_LENS_PROFILES,
  buildCodebaseRagChunks,
  buildWorkspaceBackup,
  clampStereoCalibration,
  computeStereoEyeCalibrationTransform,
  filterCommandPaletteItems,
  parseWorkspaceBackup,
  shouldRunPluginForTrigger,
  type CommandPaletteItem,
} from "./powerFeatures";
import { INITIAL_FILES, INITIAL_TASKS } from "./workspaceStore";

test("APP_BRAND_NAME uses Vega as main application name and VR lens profiles are valid", () => {
  assert.equal(APP_BRAND_NAME, "Vega2");
  assert.ok(VR_LENS_PROFILES["vr-box-2"].barrelScale < 1);
  assert.equal(VR_LENS_PROFILES.none.barrelScale, 1);
});

test("computeStereoEyeCalibrationTransform and clampStereoCalibration compute symmetric L/R IPD, VR UI scale, 3D depth, and lens alignment shifts", () => {
  const clamped = clampStereoCalibration({
    lensOffsetXPx: 95,
    lensOffsetYPx: -80,
    leftEyeDeltaYPx: 4,
    barrelZoomPct: 95,
    vrUiScalePct: 160,
    holoDepthIntensityPct: 180,
    showCalibrationGrid: true,
  });
  assert.equal(clamped.lensOffsetXPx, 40);
  assert.equal(clamped.lensOffsetYPx, -30);
  assert.equal(clamped.leftEyeDeltaYPx, 4);
  assert.equal(clamped.barrelZoomPct, 95);
  assert.equal(clamped.vrUiScalePct, 135);
  assert.equal(clamped.holoDepthIntensityPct, 150);
  assert.equal(clamped.showCalibrationGrid, true);

  const left = computeStereoEyeCalibrationTransform("L", 68, "vr-box-2", {
    ...DEFAULT_STEREO_CALIBRATION,
    lensOffsetXPx: 6,
    lensOffsetYPx: -4,
    leftEyeDeltaYPx: 2,
    barrelZoomPct: 95,
    vrUiScalePct: 115,
    holoDepthIntensityPct: 125,
  });
  const right = computeStereoEyeCalibrationTransform("R", 68, "vr-box-2", {
    ...DEFAULT_STEREO_CALIBRATION,
    lensOffsetXPx: 6,
    lensOffsetYPx: -4,
    leftEyeDeltaYPx: 2,
    barrelZoomPct: 95,
    vrUiScalePct: 115,
    holoDepthIntensityPct: 125,
  });
  // IPD 68 (>64) shifts left eye left (-5.4) and right eye right (+5.4), plus lensOffsetX (6) -> -11.4 and +11.4
  assert.equal(left.totalOffsetX, -11.4);
  assert.equal(right.totalOffsetX, 11.4);
  // Vertical offset -4 + leftEyeDeltaY (+2 for L, -2 for R) -> -2 and -6
  assert.equal(left.totalOffsetY, -2);
  assert.equal(right.totalOffsetY, -6);
  // Effective scale combines vr-box-2 barrelScale (0.94) * 0.95 = 0.893
  assert.equal(left.effectiveScale, 0.893);
  assert.equal(right.effectiveScale, 0.893);
  assert.equal(left.uiScaleFactor, 1.15);
  assert.equal(left.holoDepthFactor, 1.25);
});

test("buildCodebaseRagChunks indexes project files into deterministic 24D vector chunks", () => {
  const chunks = buildCodebaseRagChunks(INITIAL_FILES, "VegaCore");
  assert.equal(chunks.length, INITIAL_FILES.length);
  assert.equal(chunks[0].scope, "project");
  assert.equal(chunks[0].scopeKey, "VegaCore");
  assert.equal(chunks[0].dimensions, 24);
  assert.ok(chunks[0].tags.includes("rag"));
});

test("filterCommandPaletteItems ranks title prefix and multi-token matches accurately", () => {
  const items: CommandPaletteItem[] = [
    {
      id: "1",
      category: "vr",
      title: "Stereo VR (L|R)",
      subtitle: "Přepnout do VR brýlí",
      keywords: "stereo brýle cardboard",
      actionId: "view:stereo",
    },
    {
      id: "2",
      category: "file",
      title: "src/agent/worker.ts",
      subtitle: "Otevřít soubor v editoru",
      keywords: "worker typescript",
      actionId: "file:src/agent/worker.ts",
    },
  ];
  const res = filterCommandPaletteItems(items, "stereo");
  assert.equal(res.length, 1);
  assert.equal(res[0].id, "1");
});

test("shouldRunPluginForTrigger matches configured plugin event triggers", () => {
  const map = { audit_sh: "on-commit" as const, backup_sh: "on-charge" as const };
  assert.equal(shouldRunPluginForTrigger("audit_sh", map, "on-commit"), true);
  assert.equal(shouldRunPluginForTrigger("audit_sh", map, "on-file-save"), false);
  assert.equal(shouldRunPluginForTrigger("backup_sh", map, "on-charge"), true);
});

test("buildWorkspaceBackup and parseWorkspaceBackup round-trip full workspace state", () => {
  const backup = buildWorkspaceBackup({
    activeProjectCwd: "~/VegaCore",
    files: INITIAL_FILES,
    tasks: INITIAL_TASKS,
    sessions: [],
    installedTools: [],
    pluginTriggers: { test_plugin: "on-commit" },
    gitBranch: "main",
    gitCommits: [],
  });
  const serialized = JSON.stringify(backup);
  const parsed = parseWorkspaceBackup(serialized);
  assert.ok(parsed);
  assert.equal(parsed.appName, "Vega2");
  assert.equal(parsed.activeProjectCwd, "~/VegaCore");
  assert.equal(parsed.files.length, INITIAL_FILES.length);
  assert.equal(parsed.pluginTriggers.test_plugin, "on-commit");
  assert.equal(parseWorkspaceBackup("invalid json"), null);
});
