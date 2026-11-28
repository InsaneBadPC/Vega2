import test from "node:test";
import assert from "node:assert/strict";
import {
  buildAssistantSystemPrompt,
  describeAssistantAction,
  normalizeAssistantAction,
} from "./assistantTools";

test("normalizeAssistantAction validates view modes and stereo content", () => {
  assert.deepEqual(
    normalizeAssistantAction({
      name: "switch_view_mode",
      args: { mode: "stereo", stereoContent: "live-hud" },
    }),
    { type: "switch_view_mode", mode: "stereo", stereoContent: "live-hud" }
  );
  assert.equal(
    normalizeAssistantAction({ name: "switch_view_mode", args: { mode: "invalid" } }),
    null
  );
});

test("normalizeAssistantAction clamps VR settings safely and rejects empty calls", () => {
  assert.deepEqual(
    normalizeAssistantAction({
      name: "control_vr_settings",
      args: { gyroEnabled: true, hudCurve: 150, ipdMm: 40, vrFov: 120 },
    }),
    {
      type: "control_vr_settings",
      gyroEnabled: true,
      hudCurve: 100,
      ipdMm: 54,
      vrFov: 95,
    }
  );
  assert.equal(
    normalizeAssistantAction({ name: "control_vr_settings", args: {} }),
    null
  );
});

test("normalizeAssistantAction handles tasks, files, panels, and multi-agent team", () => {
  assert.deepEqual(
    normalizeAssistantAction({
      name: "add_task",
      args: { label: "Otestovat hlasového asistenta" },
    }),
    { type: "add_task", label: "Otestovat hlasového asistenta" }
  );
  assert.deepEqual(
    normalizeAssistantAction({
      name: "create_or_edit_file",
      args: { path: "/src/demo.ts", content: "export const ok = true;\n" },
    }),
    { type: "create_or_edit_file", path: "src/demo.ts", content: "export const ok = true;\n" }
  );
  assert.deepEqual(
    normalizeAssistantAction({ name: "focus_panel", args: { panelId: "w08" } }),
    { type: "focus_panel", panelId: "W08" }
  );
  assert.deepEqual(
    normalizeAssistantAction({ name: "focus_panel", args: { panelId: "reset" } }),
    { type: "focus_panel", panelId: null }
  );
  assert.deepEqual(
    normalizeAssistantAction({
      name: "run_multi_agent_team",
      args: { goal: "Přidej dark mode" },
    }),
    { type: "run_multi_agent_team", goal: "Přidej dark mode" }
  );
});

test("describeAssistantAction produces readable Czech summaries and system prompt includes live state", () => {
  assert.equal(
    describeAssistantAction({ type: "switch_view_mode", mode: "desk" }),
    "Režim: VR Stůl"
  );
  assert.equal(
    describeAssistantAction({ type: "control_vr_settings", gyroEnabled: true, hudCurve: 85 }),
    "VR: Gyro ZAP · Oblouk 85%"
  );
  const prompt = buildAssistantSystemPrompt({
    viewMode: "hud",
    activeAgent: "kilo",
    telemetry: { cpu: 41, ram: 58, gpu: 25, batteryPercent: 92, downlinkMbps: 12.5 },
  });
  assert.match(prompt, /Vega2/);
  assert.match(prompt, /"batteryPercent": 92/);
});

test("normalizeAssistantAction supports dynamic install_tool, run_installed_tool, remove_installed_tool and blocks W01 zoom", () => {
  assert.equal(
    normalizeAssistantAction({ name: "focus_panel", args: { panelId: "W01" } }),
    null
  );

  const installJs = normalizeAssistantAction({
    name: "install_tool",
    args: {
      name: "vypocet_dph",
      title: "Výpočet DPH",
      description: "Spočítá DPH z částky",
      runner: "js",
      jsCode: "return Number(args.amount || 0) * 1.21;",
      runArgs: '{"amount":"1000"}',
    },
  });
  assert.deepEqual(installJs, {
    type: "install_tool",
    name: "vypocet_dph",
    title: "Výpočet DPH",
    description: "Spočítá DPH z částky",
    runner: "js",
    packageManager: "pkg",
    packageName: undefined,
    commandTemplate: undefined,
    scriptPath: undefined,
    interpreter: "auto",
    argsTemplate: undefined,
    urlTemplate: undefined,
    httpMethod: "GET",
    jsCode: "return Number(args.amount || 0) * 1.21;",
    runArgs: { amount: "1000" },
  });

  assert.deepEqual(
    normalizeAssistantAction({
      name: "send_agent_prompt",
      args: { agent: "kilo", prompt: "Zkontroluj worker.ts" },
    }),
    { type: "send_agent_prompt", agent: "kilo", prompt: "Zkontroluj worker.ts", runInTermux: true }
  );

  assert.deepEqual(
    normalizeAssistantAction({
      name: "call_api_tool",
      args: { name: "github_releases", args: '{"repo":"acme/vr"}' },
    }),
    { type: "call_api_tool", name: "github_releases", args: { repo: "acme/vr" }, body: undefined }
  );

  assert.deepEqual(
    normalizeAssistantAction({
      name: "open_section",
      args: { section: "memory" },
    }),
    { type: "open_section", section: "memory" }
  );

  assert.deepEqual(
    normalizeAssistantAction({
      name: "run_installed_tool",
      args: { name: "vypocet_dph", args: '{"amount":"2500"}' },
    }),
    { type: "run_installed_tool", name: "vypocet_dph", args: { amount: "2500" } }
  );

  assert.deepEqual(
    normalizeAssistantAction({ name: "remove_installed_tool", args: { name: "vypocet_dph" } }),
    { type: "remove_installed_tool", name: "vypocet_dph" }
  );
});

