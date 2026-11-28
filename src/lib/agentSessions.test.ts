import test from "node:test";
import assert from "node:assert/strict";
import {
  AGENT_SESSIONS_STORAGE_KEY,
  MAX_SESSION_CONTEXT_CHARS,
  MAX_SESSION_TURNS,
  appendAgentSessionTurn,
  buildAgentSessionPrompt,
  getOrCreateAgentSession,
  loadAgentSessions,
  resetAgentSession,
  resetAllAgentSessions,
  summarizeAgentSessions,
  truncateTurnText,
} from "./agentSessions";

function installMemoryStorage() {
  const map = new Map<string, string>();
  (globalThis as unknown as { localStorage: Storage }).localStorage = {
    get length() {
      return map.size;
    },
    clear: () => map.clear(),
    getItem: (k: string) => (map.has(k) ? (map.get(k) as string) : null),
    key: (i: number) => Array.from(map.keys())[i] ?? null,
    removeItem: (k: string) => void map.delete(k),
    setItem: (k: string, v: string) => void map.set(k, String(v)),
  };
}

installMemoryStorage();

test("agent sessions create a stable per-agent record and append capped turns", () => {
  resetAllAgentSessions();
  const first = getOrCreateAgentSession("B08", "~", 1000);
  assert.equal(first.agentId, "B08");
  assert.equal(first.turns.length, 0);
  assert.equal(getOrCreateAgentSession("B08", "~", 2000).id, first.id);

  for (let i = 0; i < MAX_SESSION_TURNS + 4; i++) {
    appendAgentSessionTurn("B08", { role: i % 2 ? "agent" : "user", text: `turn ${i}` }, 1000 + i);
  }
  const stored = loadAgentSessions().B08;
  assert.equal(stored.turns.length, MAX_SESSION_TURNS);
  assert.equal(stored.turns.at(-1)?.text, `turn ${MAX_SESSION_TURNS + 3}`);
});

test("buildAgentSessionPrompt carries capped history without dropping the new request", () => {
  resetAllAgentSessions();
  appendAgentSessionTurn("B09", { role: "user", text: "první zadání" }, 1);
  appendAgentSessionTurn("B09", { role: "agent", text: "hotovo" }, 2);

  const built = buildAgentSessionPrompt("B09", "navazující úkol");
  assert.equal(built.carriedTurns, 2);
  assert.ok(built.prompt.includes("první zadání"));
  assert.ok(built.prompt.includes("navazující úkol"));
  assert.ok(built.prompt.indexOf("navazující úkol") > built.prompt.indexOf("první zadání"));

  for (let i = 0; i < 40; i++) {
    appendAgentSessionTurn("B09", { role: "agent", text: "x".repeat(1000) }, 10 + i);
  }
  const bounded = buildAgentSessionPrompt("B09", "poslední");
  const contextPart = bounded.prompt.split("[KONEC KONTEXTU]")[0];
  assert.ok(
    contextPart.length <= MAX_SESSION_CONTEXT_CHARS + 600,
    `context part too large: ${contextPart.length}`
  );
  assert.ok(bounded.prompt.endsWith("poslední"));
});

test("agent session reset removes only the requested agent", () => {
  resetAllAgentSessions();
  appendAgentSessionTurn("B08", { role: "user", text: "a" }, 1);
  appendAgentSessionTurn("B10", { role: "user", text: "b" }, 2);
  resetAgentSession("B08");
  const ids = summarizeAgentSessions().map((s) => s.agentId);
  assert.deepEqual(ids, ["B10"]);
  resetAllAgentSessions();
  assert.deepEqual(summarizeAgentSessions(), []);
});

test("turn text truncation is bounded and survives corrupt storage", () => {
  assert.equal(truncateTurnText("  hi  "), "hi");
  assert.ok(truncateTurnText("y".repeat(5000)).length <= 1200);
  localStorage.setItem(AGENT_SESSIONS_STORAGE_KEY, "{not-json");
  assert.deepEqual(loadAgentSessions(), {});
  localStorage.setItem(
    AGENT_SESSIONS_STORAGE_KEY,
    JSON.stringify({ B08: { turns: [{ role: "user", text: "ok" }, null] } })
  );
  const rec = getOrCreateAgentSession("B08");
  assert.equal(rec.turns.length, 1);
  assert.equal(rec.turns[0].text, "ok");
});
