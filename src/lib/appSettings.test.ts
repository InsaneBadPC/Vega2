import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  APP_THEME_PRESETS,
  DEFAULT_APP_SETTINGS,
  normalizeAppSettings,
} from "./appSettings";

describe("Comprehensive Application Settings Schema & Normalization", () => {
  it("provides Free Cloud LLM and full-screen fill mode by default", () => {
    assert.equal(DEFAULT_APP_SETTINGS.llmProvider, "free-cloud");
    assert.equal(DEFAULT_APP_SETTINGS.cloudModelId, "free-cloud-openai");
    assert.equal(DEFAULT_APP_SETTINGS.viewportFitMode, "fill");
    assert.equal(DEFAULT_APP_SETTINGS.themePreset, "cyan-cockpit");
  });

  it("clamps numeric bounds and sanitizes invalid enum options", () => {
    const normalized = normalizeAppSettings({
      uiFontScalePct: 200,
      llmTemperature: -0.5,
      contextBudgetTokens: 999999,
      terminalFontSizePx: 4,
      terminalMaxLines: 5000,
      commandTimeoutSec: 3,
      autoFixMaxAttempts: 99,
      ttsRate: 4.0,
      ttsPitch: 0.1,
      themePreset: "invalid-theme" as never,
      llmProvider: "invalid-provider" as never,
    });

    assert.equal(normalized.uiFontScalePct, 125);
    assert.equal(normalized.llmTemperature, 0);
    assert.equal(normalized.contextBudgetTokens, 64000);
    assert.equal(normalized.terminalFontSizePx, 10);
    assert.equal(normalized.terminalMaxLines, 1000);
    assert.equal(normalized.commandTimeoutSec, 10);
    assert.equal(normalized.autoFixMaxAttempts, 5);
    assert.equal(normalized.ttsRate, 1.5);
    assert.equal(normalized.ttsPitch, 0.8);
    assert.equal(normalized.themePreset, "cyan-cockpit");
    assert.equal(normalized.llmProvider, "free-cloud");
  });

  it("exposes all 5 cockpit color themes with accent and border glow tokens", () => {
    const themeKeys = Object.keys(APP_THEME_PRESETS);
    assert.equal(themeKeys.length, 5);
    assert.ok(APP_THEME_PRESETS["emerald-matrix"].accentColor.startsWith("#"));
    assert.ok(APP_THEME_PRESETS["oled-contrast"].bgTint === "#000000");
  });
});
