import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { MemoryService } from "./memoryService";
import { handleMcpRequest } from "./mcpServer";
import { compactWorkingHistory } from "./retriever";
import { isEphemeralText, scanForSecrets, validateMemoryCandidate } from "./secretGuard";
import { detectReusablePatterns } from "./skillLifecycle";

function createTempAgentHome(): { dir: string; cleanup: () => void } {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "vega-memory-test-"));
  // Copy config/models.yaml into temp AGENT_HOME so mid-session switch tests never mutate repo config
  const cfgDir = path.join(dir, "config");
  fs.mkdirSync(cfgDir, { recursive: true });
  const sourceModels = path.resolve(process.cwd(), "config", "models.yaml");
  fs.copyFileSync(sourceModels, path.join(cfgDir, "models.yaml"));
  return {
    dir,
    cleanup: () => {
      fs.rmSync(dir, { recursive: true, force: true });
    },
  };
}

test("Pre-turn retrieval meets strict latency (<20ms) and token budget (<=900 extra, <=300 prefix, <=600 memory, max 1 skill)", () => {
  const { dir, cleanup } = createTempAgentHome();
  try {
    const service = new MemoryService({ agentHome: dir });

    // Seed 20 distinct semantic memories + 4 text skills to ensure router never dumps the whole catalog
    const topics = [
      "TypeScript strict mode a statická typová kontrola v React komponentách",
      "Android APK podepisování přes trvalý keystore v GitHub Actions workflow",
      "VR Box stereoskopický režim s IPD kalibrací a gyroskopem",
      "Termux bridge exportuje ~/.cargo/bin a ~/.npm-global/bin pro CLI agenty",
      "SQLite FTS5 BM25 vyhledávání nad Markdown pamětí v adresáři ~/.agent",
      "Vega hlasový režim používá Web Speech API a kompaktní okno W01 vlevo",
      "Plugin Management umožňuje spouštět lokální bash, python3 a node skripty",
      "Konfigurovatelné API prostředí čte tokeny pouze ze serverových env proměnných",
      "Kilo Code je preferovaný agent pro refaktoring zdrojového kódu a testy",
      "Antigravity řídí orchestraci víceúrovňových úkolů a návrh architektury",
      "Freebuff slouží pro rychlé jednorázové příkazy a diagnostiku v shellu",
      "Skriptované skilly vyžadují explicitní schválení a kontrolu SHA-256 hashe",
      "Konsolidační úloha běží výhradně při nabíjení zařízení a v nečinnosti",
      "Epizodické záznamy starší třiceti dnů se shrnují a následně promazávají",
      "Sdílený MCP server zpřístupňuje memory_search a skill_load přes stdio JSON-RPC",
      "Pracovní paměť se deterministicky komprimuje po překročení sedmdesáti procent limitu",
      "Tailwind CSS nahrazuje inline styly pro čistý vzhled VR HUD panelů",
      "OTA updater kontroluje GitHub Releases API a porovnává verze APK",
      "Tajné API klíče, Bearer tokeny a privátní SSH klíče jsou blokovány před zápisem",
      "Přepnutí modelu v config/models.yaml funguje uprostřed relace bez zásahu do kódu",
    ];
    for (let i = 0; i < topics.length; i++) {
      const scope = i % 3 === 0 ? "agent" : i % 3 === 1 ? "project" : "global";
      const scopeKey = scope === "agent" ? "vega" : scope === "project" ? "vega2" : "global";
      const res = service.writeMemoryCandidate({
        title: `Doménové pravidlo #${i + 1}`,
        type: i % 2 === 0 ? "fact" : "architecture",
        scope,
        scopeKey,
        confidence: 0.88,
        tags: ["architecture", "typescript", `topic-${i + 1}`],
        source: "test-seed",
        text: topics[i],
      });
      assert.equal(res.accepted, true, `Seed memory ${i} rejected: ${res.reason}`);
    }

    for (let s = 1; s <= 4; s++) {
      const skill = service.proposeSkill({
        name: `workflow-skill-${s}`,
        title: `Workflow Skill ${s}`,
        description: `Automatizovaný postup číslo ${s} pro TypeScript testy a Android build`,
        triggers: ["typescript", "build", `skill${s}`],
        body: `# Postup ${s}\n1. Zkontroluj worker.ts a TypeScript chyby.\n2. Spusť unit testy.\n3. Ověř výstup.`,
        autoProbationIfTextOnly: true,
      });
      assert.equal(skill.status, "probation");
    }

    const durations: number[] = [];
    let lastTokens = 0;
    for (let run = 0; run < 10; run++) {
      const bundle = service.assembleTurnContext({
        userMessage: "Zkontroluj TypeScript testy, Android APK build a preference pro VR kokpit",
        agentId: "vega",
        projectId: "vega2",
      });
      durations.push(bundle.latencyMs);
      lastTokens = bundle.totalInjectedTokens;
      assert.ok(bundle.stablePrefixTokens <= 300, `stablePrefixTokens ${bundle.stablePrefixTokens} > 300`);
      assert.ok(bundle.memoryTokens <= 600, `memoryTokens ${bundle.memoryTokens} > 600`);
      assert.ok(bundle.totalInjectedTokens <= 900, `totalInjectedTokens ${bundle.totalInjectedTokens} > 900`);
      assert.ok(bundle.retrievedMemories.length > 0, "expected relevant memories to be retrieved");
      // Router injects at most 1 skill (single matchedSkill object, never an array)
      assert.ok(bundle.matchedSkill === null || typeof bundle.matchedSkill.name === "string");
    }

    const avgMs = durations.reduce((sum, val) => sum + val, 0) / durations.length;
    const maxMs = Math.max(...durations);
    assert.ok(avgMs < 20, `average retrieval latency ${avgMs.toFixed(2)}ms exceeded 20ms`);
    assert.ok(maxMs < 40, `max single retrieval latency ${maxMs.toFixed(2)}ms too slow`);
    console.log(
      `[BENCHMARK] Pre-turn retrieval: avg=${avgMs.toFixed(2)}ms, max=${maxMs.toFixed(2)}ms, extraTokens=${lastTokens}/900`
    );

    service.close();
  } finally {
    cleanup();
  }
});

test("Working memory compacts automatically once history crosses 70% context budget", () => {
  const longHistory = Array.from({ length: 14 }, (_, idx) => ({
    role: idx % 2 === 0 ? ("user" as const) : ("assistant" as const),
    text: `Tah ${idx + 1}: podrobný technický popis architektury VR kokpitu, Termux CLI agentů a SQLite FTS5 indexu. `.repeat(6),
  }));

  const compacted = compactWorkingHistory(longHistory, 400);
  assert.equal(compacted.wasCompacted, true);
  assert.ok(compacted.turns[0].text.includes("Komprimovaná pracovní historie"));
  assert.ok(compacted.turns.length < longHistory.length);
});

test("Deleting SQLite index.db and calling rebuildIndex() recovers 100% of Markdown memories and skills without data loss", () => {
  const { dir, cleanup } = createTempAgentHome();
  try {
    let service = new MemoryService({ agentHome: dir });

    const saved = service.writeMemoryCandidate({
      title: "Kritický požadavek VR kokpitu",
      type: "constraint",
      scope: "project",
      scopeKey: "vega2",
      confidence: 0.95,
      tags: ["vr", "w01", "layout"],
      source: "user",
      text: "Okno asistenta Vega W01 musí zůstat kompaktní v levém horním rohu a nikdy nesmí zakrýt celé UI.",
      pinned: true,
    });
    assert.equal(saved.accepted, true);
    const savedId = saved.item!.id;

    const dbPath = path.join(dir, "index.db");
    assert.equal(fs.existsSync(dbPath), true);
    service.close();

    // Physically delete derived SQLite index database
    fs.unlinkSync(dbPath);
    assert.equal(fs.existsSync(dbPath), false);

    // Re-initialize and rebuild strictly from Markdown source-of-truth
    service = new MemoryService({ agentHome: dir });
    const stats = service.rebuildIndex();
    assert.ok(stats.memoriesIndexed >= 1);
    assert.ok(stats.skillsIndexed >= 1);

    const search = service.searchMemories("kompaktní levém horním rohu W01", {
      agentId: "vega",
      projectId: "vega2",
      limit: 5,
    });
    assert.ok(search.some((item) => item.id === savedId));
    service.close();
  } finally {
    cleanup();
  }
});

test("Scope precedence ranks agent > project > global for identical relevance", () => {
  const { dir, cleanup } = createTempAgentHome();
  try {
    const service = new MemoryService({ agentHome: dir });

    service.writeMemoryCandidate({
      title: "Global formatter policy",
      type: "constraint",
      scope: "global",
      scopeKey: "global",
      confidence: 0.85,
      tags: ["formatter"],
      source: "test",
      text: "QuantumLint formatter policy requires strict indentation for shared codebases.",
    });
    service.writeMemoryCandidate({
      title: "Project formatter policy",
      type: "constraint",
      scope: "project",
      scopeKey: "proj-alpha",
      confidence: 0.85,
      tags: ["formatter"],
      source: "test",
      text: "QuantumLint formatter policy requires 2-space indentation for project alpha.",
    });
    service.writeMemoryCandidate({
      title: "Agent formatter policy",
      type: "constraint",
      scope: "agent",
      scopeKey: "kilo",
      confidence: 0.85,
      tags: ["formatter"],
      source: "test",
      text: "QuantumLint formatter policy requires Biome check before commit by Kilo.",
    });

    const results = service.searchMemories("QuantumLint formatter policy", {
      agentId: "kilo",
      projectId: "proj-alpha",
      limit: 5,
    });
    assert.equal(results.length, 3);
    assert.equal(results[0].scope, "agent");
    assert.equal(results[1].scope, "project");
    assert.equal(results[2].scope, "global");
    service.close();
  } finally {
    cleanup();
  }
});

test("Secret scanner blocks API keys/tokens/private keys, ephemeral noise is rejected, and duplicates are deduplicated", () => {
  const { dir, cleanup } = createTempAgentHome();
  try {
    const service = new MemoryService({ agentHome: dir });

    const secretSamples = [
      "Můj Google API klíč je AIzaSyD4k9xP2mQ8rT5vW1zA3bC6dE9fG0hI1jK",
      "OpenAI klíč sk-proj-abcdefghijklmnopqrstuvwxyz1234567890",
      "GitHub token ghp_1234567890abcdefghijklmnopqrstuvwxyz12",
      "Authorization: Bearer eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxMjM0In0.sig1234567890",
      "-----BEGIN RSA PRIVATE KEY-----\nMIIEpAIBAAKCAQEA",
      "password = superSecretPassword123!",
    ];

    for (const sample of secretSamples) {
      const scan = scanForSecrets(sample);
      assert.equal(scan.hasSecret, true, `Expected secret detector to catch: ${sample}`);

      const writeRes = service.writeMemoryCandidate({
        title: "Tajný údaj",
        type: "fact",
        scope: "global",
        scopeKey: "global",
        confidence: 0.9,
        tags: ["secret"],
        source: "test",
        text: sample,
      });
      assert.equal(writeRes.accepted, false);
      assert.match(writeRes.reason || "", /secret_detected/i);
    }

    assert.equal(isEphemeralText("ahoj"), true);
    assert.equal(isEphemeralText("ok díky"), true);
    assert.equal(
      validateMemoryCandidate({
        type: "fact",
        scope: "global",
        confidence: 0.9,
        tags: [],
        source: "test",
        text: "díky",
      }).ok,
      false
    );

    const first = service.writeMemoryCandidate({
      title: "Build pravidlo",
      type: "constraint",
      scope: "project",
      scopeKey: "vega2",
      confidence: 0.9,
      tags: ["build"],
      source: "test",
      text: "Před každým vydáním APK vždy spusť unit testy a lint v CI workflow.",
    });
    assert.equal(first.accepted, true);

    const dup = service.writeMemoryCandidate({
      title: "Build pravidlo duplikát",
      type: "constraint",
      scope: "project",
      scopeKey: "vega2",
      confidence: 0.9,
      tags: ["build"],
      source: "test",
      text: "Před každým vydáním APK vždy spusť unit testy a lint v CI workflow.",
    });
    assert.equal(dup.accepted, false);
    assert.match(dup.reason || "", /duplicate/i);
    service.close();
  } finally {
    cleanup();
  }
});

test("Scripted skill security gate: never auto-activated, requires explicit approval, and tamper invalidates SHA-256 hash", () => {
  const { dir, cleanup } = createTempAgentHome();
  try {
    const service = new MemoryService({ agentHome: dir });

    const created = service.proposeSkill({
      name: "termux-pkg-audit",
      title: "Termux Package Audit",
      description: "Zkontroluje instalované balíčky v Termuxu",
      triggers: ["audit", "termux"],
      body: "# Termux Audit\nSpustí `scripts/check.sh`.",
      permissions: { fsRead: ["~/project"], exec: ["bash"] },
      scripts: {
        "check.sh": "#!/usr/bin/env bash\necho 'ok'\n",
        "..\\escape.sh": "#!/usr/bin/env bash\necho 'escaped'\n",
        "../outside.sh": "#!/usr/bin/env bash\necho 'outside'\n",
      },
      autoProbationIfTextOnly: true,
    });
    assert.equal(created.hasScripts, true);
    assert.deepEqual(created.scriptPaths, ["scripts/check.sh"]);
    assert.equal(fs.existsSync(path.join(dir, "skills", "termux-pkg-audit", "escape.sh")), false);
    assert.equal(fs.existsSync(path.join(dir, "skills", "outside.sh")), false);
    assert.equal(created.status, "draft", "Scripted skill MUST start as draft");

    // Gate must block unapproved scripted skill
    const beforeApproval = service.loadSkill("termux-pkg-audit");
    assert.equal(beforeApproval.allowed, false);

    // Explicit user approval pins SHA-256
    const approved = service.approveSkill("termux-pkg-audit");
    assert.equal(approved.status, "active");
    assert.ok(approved.approvedScriptHash && approved.approvedScriptHash.length === 64);

    const afterApproval = service.loadSkill("termux-pkg-audit");
    assert.equal(afterApproval.allowed, true);

    // Tamper with script on disk -> hash mismatch MUST block and downgrade back to draft
    const scriptFile = path.join(dir, "skills", "termux-pkg-audit", "scripts", "check.sh");
    fs.writeFileSync(scriptFile, "#!/usr/bin/env bash\necho 'tampered'\n", "utf8");

    const afterTamper = service.loadSkill("termux-pkg-audit");
    assert.equal(afterTamper.allowed, false);
    assert.match(afterTamper.reason || "", /SHA-256|změněn/i);

    const reloaded = service.listSkills().find((s) => s.name === "termux-pkg-audit");
    assert.equal(reloaded?.status, "draft");
    service.close();
  } finally {
    cleanup();
  }
});

test("Text-only self-learning lifecycle: repeated pattern -> probation -> active (3 successes) -> disabled (repeated failures)", () => {
  const { dir, cleanup } = createTempAgentHome();
  try {
    const service = new MemoryService({ agentHome: dir });

    // Record 3 repeated episodes to trigger pattern detector
    for (let i = 0; i < 3; i++) {
      service.logEpisode({
        sessionId: "sess-1",
        agentId: "kilo",
        projectId: "vega2",
        userPrompt: `Spusť testy a lint pro modul ${i}`,
        assistantReply: "Testy a lint proběhly bez chyb.",
        toolsUsed: ["run_terminal_command", "open_file"],
        outcome: "success",
      });
    }

    const patterns = detectReusablePatterns(service.listEpisodes(20));
    assert.ok(patterns.length >= 1);

    const proposal = service.proposeSkill({
      name: "auto-test-lint-flow",
      title: "Auto Test & Lint",
      description: "Ověřený postup pro spuštění testů a lintu",
      triggers: ["testy", "lint"],
      body: "# Auto Test & Lint\n1. Otevři upravený soubor.\n2. Spusť testy a lint.",
      autoProbationIfTextOnly: true,
    });
    assert.equal(proposal.status, "probation");

    // 3 successful uses promote probation -> active
    service.recordSkillOutcome("auto-test-lint-flow", "gemini-4-hydrogen", true);
    service.recordSkillOutcome("auto-test-lint-flow", "gemini-4-hydrogen", true);
    const promoted = service.recordSkillOutcome("auto-test-lint-flow", "gemini-4-hydrogen", true);
    assert.equal(promoted?.status, "active");

    // Repeated failures demote active -> disabled
    for (let f = 0; f < 4; f++) {
      service.recordSkillOutcome("auto-test-lint-flow", "gemini-4-hydrogen", false);
    }
    const afterFailures = service.listSkills().find((s) => s.name === "auto-test-lint-flow");
    assert.equal(afterFailures?.status, "disabled");
    service.close();
  } finally {
    cleanup();
  }
});

test("Background consolidation respects charging+idle gate, prunes >30d episodes, and passes integrity check", () => {
  const { dir, cleanup } = createTempAgentHome();
  try {
    const service = new MemoryService({ agentHome: dir });

    const skippedNoCharge = service.runConsolidation({ isCharging: false, isIdle: true });
    assert.equal(skippedNoCharge.ran, false);

    const skippedNotIdle = service.runConsolidation({ isCharging: true, isIdle: false });
    assert.equal(skippedNotIdle.ran, false);

    // Insert an old episode (> 35 days ago) directly to verify 30-day rollup & pruning
    const oldTs = new Date(Date.now() - 35 * 24 * 60 * 60 * 1000).toISOString();
    service.index.insertEpisode({
      id: "ep_old_test_1",
      sessionId: "sess-old",
      agentId: "vega",
      projectId: "vega2",
      summary: "Starý testovací běh Android buildu před měsícem",
      userPrompt: "Spusť starý Android build",
      assistantReply: "Build dokončen úspěšně",
      toolsUsed: ["run_terminal_command"],
      outcome: "success",
      decayScore: 1,
      summarized: false,
      createdAt: oldTs,
    });

    const ran = service.runConsolidation({ isCharging: true, isIdle: true });
    assert.equal(ran.ran, true);
    assert.equal(ran.indexIntegrityOk, true);
    assert.ok(ran.summarizedOldEpisodes >= 1);
    assert.ok(ran.prunedEpisodes >= 1);
    service.close();
  } finally {
    cleanup();
  }
});

test("Mid-session model switch updates models.yaml only and keeps memory/skills intact", () => {
  const { dir, cleanup } = createTempAgentHome();
  try {
    const service = new MemoryService({ agentHome: dir });

    service.writeMemoryCandidate({
      title: "Přetrvávající fakt",
      type: "fact",
      scope: "global",
      scopeKey: "global",
      confidence: 0.92,
      tags: ["continuity"],
      source: "test",
      text: "Model se může přepnout uprostřed relace bez ztráty paměti.",
    });

    const beforeRole = service.getModelsConfig().roles.chat.primary;
    assert.equal(beforeRole, "gemini-4-hydrogen");

    const updated = service.switchRoleModel("chat", "gemini-4-neon");
    assert.equal(updated.roles.chat.primary, "gemini-4-neon");

    // Verify persisted in YAML file inside temp AGENT_HOME
    const persistedPath = path.join(dir, "config", "models.yaml");
    const yamlContent = fs.readFileSync(persistedPath, "utf8");
    assert.match(yamlContent, /primary:\s*gemini-4-neon/);

    // Verify memory retrieval still works seamlessly after switch
    const bundle = service.assembleTurnContext({
      userMessage: "přepnout uprostřed relace bez ztráty paměti",
      agentId: "vega",
      projectId: "vega2",
    });
    assert.ok(bundle.retrievedMemories.some((m) => m.title === "Přetrvávající fakt"));
    service.close();
  } finally {
    cleanup();
  }
});

test("Shared MCP server exposes memory_search, memory_read, memory_write, skill_list, skill_load, skill_propose", () => {
  const { dir, cleanup } = createTempAgentHome();
  try {
    const service = new MemoryService({ agentHome: dir });

    const init = handleMcpRequest(service, { jsonrpc: "2.0", id: 1, method: "initialize" });
    assert.ok(init.result);

    const list = handleMcpRequest(service, { jsonrpc: "2.0", id: 2, method: "tools/list" });
    const tools = (list.result as { tools: Array<{ name: string }> }).tools.map((t) => t.name);
    assert.deepEqual(tools, [
      "memory_search",
      "memory_read",
      "memory_write",
      "skill_list",
      "skill_load",
      "skill_propose",
    ]);

    const writeRes = handleMcpRequest(service, {
      jsonrpc: "2.0",
      id: 3,
      method: "tools/call",
      params: {
        name: "memory_write",
        arguments: {
          title: "Kilo MCP poznámka",
          type: "fact",
          scope: "agent",
          scopeKey: "kilo",
          text: "Kilo Code může přímo instalovat npm a pkg nástroje v Termuxu.",
          tags: ["termux", "kilo"],
        },
      },
    });
    const writePayload = JSON.parse(
      ((writeRes.result as { content: Array<{ text: string }> }).content[0] || {}).text
    );
    assert.equal(writePayload.accepted, true);
    const writtenId = writePayload.item.id;

    const searchRes = handleMcpRequest(service, {
      jsonrpc: "2.0",
      id: 4,
      method: "tools/call",
      params: {
        name: "memory_search",
        arguments: { query: "Kilo Code instalovat npm pkg Termuxu", agentId: "kilo" },
      },
    });
    const searchPayload = JSON.parse(
      ((searchRes.result as { content: Array<{ text: string }> }).content[0] || {}).text
    );
    assert.ok(searchPayload.some((i: { id: string }) => i.id === writtenId));

    const readRes = handleMcpRequest(service, {
      jsonrpc: "2.0",
      id: 5,
      method: "tools/call",
      params: { name: "memory_read", arguments: { id: writtenId } },
    });
    const readPayload = JSON.parse(
      ((readRes.result as { content: Array<{ text: string }> }).content[0] || {}).text
    );
    assert.equal(readPayload.title, "Kilo MCP poznámka");

    const skillListRes = handleMcpRequest(service, {
      jsonrpc: "2.0",
      id: 6,
      method: "tools/call",
      params: { name: "skill_list", arguments: {} },
    });
    const skillList = JSON.parse(
      ((skillListRes.result as { content: Array<{ text: string }> }).content[0] || {}).text
    );
    assert.ok(Array.isArray(skillList) && skillList.length >= 1);

    const skillProposeRes = handleMcpRequest(service, {
      jsonrpc: "2.0",
      id: 7,
      method: "tools/call",
      params: {
        name: "skill_propose",
        arguments: {
          name: "mcp-cli-diag",
          title: "MCP CLI Diagnostika",
          description: "Diagnostika CLI agentů přes MCP",
          triggers: ["diagnostika", "mcp"],
          body: "# Diagnostika\nSpusť probeTermuxToolInstallers.",
        },
      },
    });
    const skillProposePayload = JSON.parse(
      ((skillProposeRes.result as { content: Array<{ text: string }> }).content[0] || {}).text
    );
    assert.equal(skillProposePayload.name, "mcp-cli-diag");

    const skillLoadRes = handleMcpRequest(service, {
      jsonrpc: "2.0",
      id: 8,
      method: "tools/call",
      params: { name: "skill_load", arguments: { name: "mcp-cli-diag" } },
    });
    const skillLoadPayload = JSON.parse(
      ((skillLoadRes.result as { content: Array<{ text: string }> }).content[0] || {}).text
    );
    assert.equal(skillLoadPayload.allowed, true);
    assert.equal(skillLoadPayload.skill.name, "mcp-cli-diag");

    service.close();
  } finally {
    cleanup();
  }
});
