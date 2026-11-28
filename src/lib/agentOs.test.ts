import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  DEFAULT_GLOBAL_AGENTS_MD,
  DEFAULT_MODULAR_SKILLS,
  buildStructuredPlanForBoardroom,
  compressBoardroomContext,
  createAgentBoardroom,
  createStepCheckpoint,
  evaluateCriticValidation,
  evaluatePermissionGate,
  matchModularSkillForTask,
  parseModularSkillMarkdown,
  routeAgentOsModelCall,
  serializeModularSkillMarkdown,
  synthesizeSkillFromCompletedRun,
  type BoardroomMessage,
} from "./agentOs";

describe("Agent OS — 5-Layer Architecture Engine", () => {
  it("Layer 1: State Machine builds structured DAG plan, Critic rejects faulty output and approves fixed output, and Checkpoint persists state", () => {
    const room = createAgentBoardroom({
      id: "room-1",
      title: "Zasedačka #1 · InsaneServis",
      projectId: "proj-1",
      projectCwd: "~/InsaneServis",
      invitedAgentIds: ["B09", "B08", "B10"],
      initialTask: "vytvoř nabídku pro klienta",
    });

    const matchedSkill = matchModularSkillForTask(
      room.activeTask,
      DEFAULT_MODULAR_SKILLS
    );
    assert.ok(matchedSkill);
    assert.equal(matchedSkill.name, "client-proposal-generator");

    const steps = buildStructuredPlanForBoardroom({
      task: room.activeTask,
      invitedAgents: [
        { id: "B09", name: "Antigravity" },
        { id: "B08", name: "Kilo Code" },
        { id: "B10", name: "Freebuff CLI" },
      ],
      matchedSkill,
      projectFiles: ["src/App.tsx", "docs/README.md"],
    });

    assert.equal(steps.length, 3);
    assert.deepEqual(steps[0].dependsOn, []);
    assert.deepEqual(steps[1].dependsOn, ["step-1"]);
    assert.equal(steps[0].permissionLevel, "AUTO_ALLOW");
    assert.equal(steps[1].permissionLevel, "ASK_USER");

    // Critic rejects output containing TODO_PLACEHOLDER on retryCount=0
    const rejectRes = evaluateCriticValidation({
      step: steps[0],
      executorOutput: "Návrh obsahující TODO_PLACEHOLDER bez detailů",
      globalAgentsMd: DEFAULT_GLOBAL_AGENTS_MD,
    });
    assert.equal(rejectRes.verdict, "REJECT");

    // Executor fixes output -> Critic approves
    const approveRes = evaluateCriticValidation({
      step: { ...steps[0], retryCount: 1 },
      executorOutput:
        "Kompletní analýza složky projektu: cíle, rozpočet a sekce [CHYBÍ DOPLNIT] dle zdrojových souborů.",
      globalAgentsMd: DEFAULT_GLOBAL_AGENTS_MD,
    });
    assert.equal(approveRes.verdict, "APPROVE");

    // Checkpoint is created after Critic approval
    const cp = createStepCheckpoint(
      { ...room, steps },
      { ...steps[0], executorOutput: "Hotovo", status: "checkpointed" }
    );
    assert.ok(cp.checkpointId.startsWith("cp-step-1"));
    assert.deepEqual(cp.completedStepIds, ["step-1"]);
  });

  it("Layer 2: Skills Registry parses YAML frontmatter (# Postup & # Kontrola kvality) and auto-synthesizes a new skill from a completed run", () => {
    const raw = [
      "---",
      "name: client-proposal-generator",
      'trigger: "vytvoř nabídku pro klienta"',
      "required_tools: [read_files, write_file]",
      "---",
      "# Postup",
      "1. Přečti všechny soubory ve složce projektu.",
      "2. Vytáhni cíle, problémy a rozpočet. Nic si nevymýšlej.",
      "3. Chybějící údaje vypiš do sekce [CHYBÍ DOPLNIT].",
      "",
      "# Kontrola kvality",
      "- Odpovídá tón komunikace pravidlům značky?",
      "- Jsou všechny ceny podložené zdrojovým souborem?",
    ].join("\n");

    const parsed = parseModularSkillMarkdown(raw);
    assert.equal(parsed.name, "client-proposal-generator");
    assert.equal(parsed.trigger, "vytvoř nabídku pro klienta");
    assert.deepEqual(parsed.requiredTools, ["read_files", "write_file"]);
    assert.equal(parsed.procedureSteps.length, 3);
    assert.equal(parsed.qualityChecks.length, 2);

    const roundtrip = parseModularSkillMarkdown(serializeModularSkillMarkdown(parsed));
    assert.equal(roundtrip.name, "client-proposal-generator");
    assert.equal(roundtrip.procedureSteps.length, 3);

    // Auto-synthesize skill after completed boardroom run
    const room = createAgentBoardroom({
      id: "room-synth",
      title: "Zasedačka · REST API",
      projectId: "proj-api",
      projectCwd: "~/api",
      initialTask: "Nasazení a audit REST endpointů",
    });
    room.steps = buildStructuredPlanForBoardroom({
      task: room.activeTask,
      invitedAgents: [{ id: "B08", name: "Kilo Code" }],
      matchedSkill: null,
      projectFiles: ["server.ts"],
    });
    const synthesized = synthesizeSkillFromCompletedRun(room);
    assert.ok(synthesized.name.startsWith("skill-"));
    assert.ok(synthesized.rawMarkdown.includes("# Postup"));
    assert.ok(synthesized.rawMarkdown.includes("# Kontrola kvality"));
  });

  it("Layer 3: Context Manager compresses older step history and reduces token count while keeping recent messages and checkpoints", () => {
    const messages: BoardroomMessage[] = Array.from({ length: 8 }, (_, idx) => ({
      id: `m-${idx}`,
      timestamp: "12:00:00",
      senderId: "B08",
      senderName: "Kilo Code",
      role: "executor",
      phase: "EXECUTOR",
      text: `Detailní výstup kroku číslo ${idx + 1} s kompletní analýzou souborů, diffem a výpisem testovacích sad v projektu.`,
    }));

    const res = compressBoardroomContext(messages, [], 120);
    assert.equal(res.compressed, true);
    assert.ok(res.compressedSummary.includes("Shrnuto"));
    assert.equal(res.keptMessages.length, 2);
    assert.ok(res.tokensAfter < res.tokensBefore);
  });

  it("Layer 4: Permission Gate accurately classifies AUTO_ALLOW, ASK_USER, and BLOCKED tool actions", () => {
    const auto = evaluatePermissionGate(["read_files", "search_code", "git_status"]);
    assert.equal(auto.level, "AUTO_ALLOW");

    const ask = evaluatePermissionGate(["read_files", "write_file", "run_termux_cmd"]);
    assert.equal(ask.level, "ASK_USER");

    const blocked = evaluatePermissionGate(
      ["run_termux_cmd"],
      "sudo rm -rf / --no-preserve-root"
    );
    assert.equal(blocked.level, "BLOCKED");
  });

  it("Layer 5: Role-Based Model Router routes by role and automatically fails over on HTTP 429 rate-limit without interrupting the task", async () => {
    const attemptedModels: string[] = [];
    const result = await routeAgentOsModelCall({
      role: "critic",
      systemInstruction: "[ROLE: CRITIC] Zkontroluj výstup.",
      userPrompt: "Výstup kroku 1",
      customFetcher: async (modelId) => {
        attemptedModels.push(modelId);
        if (modelId === "free-cloud-deepseek") {
          throw new Error("HTTP 429 Too Many Requests (rate limit)");
        }
        return "APPROVE: Výstup je v pořádku.";
      },
      deterministicFallback: () => "FALLBACK",
    });

    assert.equal(result.text, "APPROVE: Výstup je v pořádku.");
    assert.equal(result.event.failoverTriggered, true);
    assert.equal(attemptedModels[0], "free-cloud-deepseek");
    assert.equal(attemptedModels[1], "free-cloud-llama");
    assert.ok(result.event.reason?.includes("429"));
  });
});
