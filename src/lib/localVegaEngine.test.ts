import test from "node:test";
import assert from "node:assert/strict";
import { runLocalVegaEngine } from "./localVegaEngine.ts";

test("runLocalVegaEngine executes multi-action Czech commands (view mode + gyro + curve)", () => {
  const res = runLocalVegaEngine(
    "Přepni do VR stolu, zapni gyroskop a nastav zakřivení na 90 procent"
  );
  assert.equal(res.mode, "local-on-device");
  assert.deepEqual(res.actions, [
    { type: "switch_view_mode", mode: "desk" },
    { type: "control_vr_settings", gyroEnabled: true, hudCurve: 90 },
  ]);
  assert.match(res.reply, /Hotovo/i);
});

test("runLocalVegaEngine handles task creation + terminal command in one sentence", () => {
  const res = runLocalVegaEngine(
    "Přidej úkol Otestovat hlasového asistenta a spusť git status v terminálu"
  );
  assert.deepEqual(res.actions, [
    { type: "add_task", label: "Otestovat hlasového asistenta" },
    { type: "run_terminal_command", command: "git status" },
  ]);
});

test("runLocalVegaEngine handles stereo VR, 3x agent team, keyboard, and APK update check", () => {
  const stereo = runLocalVegaEngine("Přepni do stereoskopického VR Boxu na živé karty");
  assert.deepEqual(stereo.actions, [
    { type: "switch_view_mode", mode: "stereo", stereoContent: "live-hud" },
  ]);

  const team = runLocalVegaEngine("Spusť tým 3x na refaktorování worker.ts");
  assert.deepEqual(team.actions, [
    { type: "run_multi_agent_team", goal: "refaktorování worker.ts" },
  ]);

  const kb = runLocalVegaEngine("Otevři klávesnici pro terminál");
  assert.deepEqual(kb.actions, [
    { type: "toggle_keyboard", open: true, target: "terminal" },
  ]);

  const upd = runLocalVegaEngine("Zkontroluj novou verzi APK");
  assert.deepEqual(upd.actions, [{ type: "check_apk_update" }]);
});

test("runLocalVegaEngine answers live telemetry and identity questions in Czech", () => {
  const tel = runLocalVegaEngine("Jaký je teď stav CPU, RAM a baterie?", {
    telemetry: { cpu: 38, ram: 61, gpu: 24, batteryPercent: 87, downlinkMbps: 14.2 },
  });
  assert.equal(tel.actions.length, 0);
  assert.match(tel.reply, /CPU 38 %/);
  assert.match(tel.reply, /RAM 61 %/);
  assert.match(tel.reply, /baterie 87 %/);

  const who = runLocalVegaEngine("Jak se jmenuješ?");
  assert.match(who.reply, /Vega/);
});

test("runLocalVegaEngine dispatches direct agent prompts, registers script plugins, and opens memory drawer", () => {
  const promptKilo = runLocalVegaEngine("Pošli agentovi Kilo prompt Zkontroluj worker.ts");
  assert.deepEqual(promptKilo.actions, [
    { type: "send_agent_prompt", agent: "kilo", prompt: "Zkontroluj worker.ts", runInTermux: true },
  ]);

  const scriptInstall = runLocalVegaEngine("Přidej plugin deploy_apk ze skriptu ~/scripts/deploy.sh");
  assert.equal(scriptInstall.actions.length, 1);
  assert.equal(scriptInstall.actions[0].type, "install_tool");
  if (scriptInstall.actions[0].type === "install_tool") {
    assert.equal(scriptInstall.actions[0].runner, "script");
    assert.equal(scriptInstall.actions[0].name, "deploy_apk");
    assert.equal(scriptInstall.actions[0].scriptPath, "~/scripts/deploy.sh");
  }

  const openMem = runLocalVegaEngine("Otevři správu paměti a skillů");
  assert.deepEqual(openMem.actions, [{ type: "open_section", section: "memory" }]);
});

