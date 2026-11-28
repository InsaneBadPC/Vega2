import test from "node:test";
import assert from "node:assert/strict";
import {
  advanceMultiAgentRun,
  buildCollaborationPrompt,
  createMultiAgentRun,
  triggerAutoFixIteration,
} from "./multiAgent";

test("createMultiAgentRun initializes 3 collaborating agents with Antigravity running first", () => {
  const run = createMultiAgentRun("Přidat autentizaci", 1000);
  assert.equal(run.status, "running");
  assert.equal(run.steps.length, 3);
  assert.equal(run.steps[0].agentId, "B09");
  assert.equal(run.steps[0].status, "running");
  assert.equal(run.steps[1].agentId, "B08");
  assert.equal(run.steps[1].status, "idle");
  assert.equal(run.steps[2].agentId, "B10");
  assert.equal(run.steps[2].status, "idle");
  assert.equal(run.activeEdge, "plan-to-orch");
});

test("buildCollaborationPrompt forwards previous agent output into downstream handoffs", () => {
  const p1 = buildCollaborationPrompt("architect", "Opravit API", []);
  assert.match(p1, /ARCHITECT/);
  assert.match(p1, /Opravit API/);

  const p2 = buildCollaborationPrompt("coder", "Opravit API", ["Krok 1: upravit worker.ts"]);
  assert.match(p2, /CODER/);
  assert.match(p2, /worker\.ts/);

  const p3 = buildCollaborationPrompt("reviewer", "Opravit API", [
    "Plán",
    "Patch aplikován v worker.ts",
  ]);
  assert.match(p3, /REVIEWER/);
  assert.match(p3, /Patch aplikován/);
});

test("advanceMultiAgentRun steps through all 3 agents cleanly until done", () => {
  const r0 = createMultiAgentRun("Refaktor modulu", 1000);
  const r1 = advanceMultiAgentRun(r0, 0, "Plán připraven (3 kroky)", true, 1200);
  assert.equal(r1.status, "running");
  assert.equal(r1.activeStepIndex, 1);
  assert.equal(r1.activeEdge, "orch-to-code");
  assert.equal(r1.steps[0].status, "done");
  assert.equal(r1.steps[1].status, "running");

  const r2 = advanceMultiAgentRun(r1, 1, "Diff aplikován (+4 -1)", true, 1500);
  assert.equal(r2.activeStepIndex, 2);
  assert.equal(r2.activeEdge, "code-to-review");
  assert.equal(r2.steps[1].status, "done");
  assert.equal(r2.steps[2].status, "running");

  const r3 = advanceMultiAgentRun(r2, 2, "Build i testy OK", true, 1900);
  assert.equal(r3.status, "done");
  assert.equal(r3.activeEdge, "review-to-diff");
  assert.equal(r3.steps[2].status, "done");
  assert.equal(r3.finishedAt, 1900);
});

test("advanceMultiAgentRun marks run as error if any collaborating agent fails and triggerAutoFixIteration loops back to Kilo Code", () => {
  const r0 = createMultiAgentRun("Nasazení", 1000);
  const rErr = advanceMultiAgentRun(r0, 0, "CLI binary missing", false, 1100);
  assert.equal(rErr.status, "error");
  assert.equal(rErr.steps[0].status, "error");
  assert.equal(rErr.steps[1].status, "idle");
  assert.equal(rErr.activeEdge, "none");

  const rFixed = triggerAutoFixIteration(rErr, "TS2304: Cannot find name vrMode", 1250);
  assert.equal(rFixed.status, "running");
  assert.equal(rFixed.activeStepIndex, 1);
  assert.equal(rFixed.autoFixAttempt, 1);
  assert.equal(rFixed.steps[1].status, "running");
  assert.match(rFixed.steps[1].summary, /Auto-Fix #1/);
});

