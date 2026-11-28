import { performance } from "node:perf_hooks";
import type { SqliteMemoryIndex } from "./sqliteIndex.ts";
import type { MemoryItem, RetrievedContextBundle, WorkingTurn } from "./types.ts";

export const MAX_STABLE_PREFIX_TOKENS = 300;
export const MAX_MEMORY_BLOCK_TOKENS = 600;
export const MAX_TOTAL_EXTRA_TOKENS = 900;

/**
 * Fast deterministic token estimator (~4 chars per token for Czech/English mixed text).
 */
export function estimateTokens(text: string): number {
  if (!text) return 0;
  return Math.ceil(text.trim().length / 4);
}

function truncateToTokens(text: string, maxTokens: number): string {
  const maxChars = Math.max(0, maxTokens * 4);
  if (text.length <= maxChars) return text;
  if (maxChars <= 12) return text.slice(0, maxChars);
  return `${text.slice(0, maxChars - 1).trimEnd()}…`;
}

/**
 * Compacts working conversation history when estimated tokens exceed ~70% of model context_budget.
 * Preserves the most recent turns intact and summarizes older turns deterministically without LLM.
 */
export function compactWorkingHistory(
  history: WorkingTurn[],
  contextBudgetTokens: number
): { turns: WorkingTurn[]; wasCompacted: boolean } {
  const threshold = Math.floor(contextBudgetTokens * 0.7);
  const totalTokens = history.reduce((acc, t) => acc + estimateTokens(t.text), 0);
  if (totalTokens <= threshold || history.length <= 4) {
    return { turns: history, wasCompacted: false };
  }

  const keepTailCount = Math.min(6, Math.max(2, Math.floor(history.length / 2)));
  const older = history.slice(0, history.length - keepTailCount);
  const recent = history.slice(history.length - keepTailCount);

  const summaryLines = older.map((t) => {
    const prefix = t.role === "user" ? "U" : "A";
    const snippet = t.text.replace(/\s+/g, " ").trim().slice(0, 90);
    return `${prefix}: ${snippet}`;
  });
  const compactNote = `[Komprimovaná pracovní historie (${older.length} zpráv)]\n${summaryLines.slice(-8).join("\n")}`;

  return {
    turns: [{ role: "assistant", text: truncateToTokens(compactNote, 220) }, ...recent],
    wasCompacted: true,
  };
}

/**
 * Deterministic Pre-Turn Context Assembly (ZERO LLM calls, target < 20 ms, <= 900 extra tokens):
 * 1. Stable prefix (pinned core memory <= 300 tokens) — prompt-cache friendly
 * 2. Top 3–5 scope-weighted BM25 memory items (agent > project > global, <= 600 tokens)
 * 3. At most 1 matched skill selected by FTS5 router (never dumps full skill catalog)
 */
export function assemblePreTurnContext(
  index: SqliteMemoryIndex,
  params: {
    userMessage: string;
    history?: WorkingTurn[];
    projectId?: string;
    agentId?: string;
    contextBudgetTokens?: number;
    memoryEnabled?: boolean;
  }
): RetrievedContextBundle {
  const started = performance.now();
  const history = params.history ?? [];
  const contextBudget = params.contextBudgetTokens ?? 32000;
  const { turns: compactedHistory, wasCompacted } = compactWorkingHistory(history, contextBudget);

  if (params.memoryEnabled === false) {
    return {
      enabled: false,
      stablePrefix: "",
      stablePrefixTokens: 0,
      memoryBlock: "",
      memoryTokens: 0,
      matchedSkill: null,
      skillBlock: "",
      skillTokens: 0,
      totalInjectedTokens: 0,
      retrievedMemories: [],
      latencyMs: Math.round((performance.now() - started) * 100) / 100,
      compactedHistory,
      wasCompacted,
    };
  }

  // 1. Stable prefix: pinned core memories (ordered deterministically for prompt caching)
  const pinnedAll = index.listMemories({ pinnedOnly: true }).filter((m) => {
    if (m.scope === "project" && params.projectId && m.scopeKey !== params.projectId) return false;
    if (m.scope === "agent" && params.agentId && m.scopeKey !== params.agentId) return false;
    return true;
  });
  pinnedAll.sort((a, b) => a.id.localeCompare(b.id));

  const prefixLines: string[] = [];
  let prefixTokens = 0;
  for (const item of pinnedAll) {
    const line = `- [${item.scope}/${item.type}] ${item.title}: ${item.text}`;
    const t = estimateTokens(line);
    if (prefixTokens + t > MAX_STABLE_PREFIX_TOKENS) break;
    prefixLines.push(line);
    prefixTokens += t;
  }
  const stablePrefix =
    prefixLines.length > 0 ? `[Jádrová paměť (pinned)]\n${prefixLines.join("\n")}` : "";
  const stablePrefixTokens = estimateTokens(stablePrefix);

  // 2. Dynamic retrieval: top 3–5 non-pinned relevant memories via FTS5 BM25 + scope precedence
  const retrieved = index.searchMemories(params.userMessage, {
    projectId: params.projectId,
    agentId: params.agentId,
    limit: 5,
    excludePinned: true,
  });

  // 3. Skill router: at most ONE matched skill via FTS5
  const matchedSkill = index.routeTopSkill(params.userMessage);

  // Enforce strict <= 900 total extra token budget across stablePrefix + memoryBlock + skillBlock
  const remainingAfterPrefix = Math.max(0, MAX_TOTAL_EXTRA_TOKENS - stablePrefixTokens);

  // Reserve a modest slice for the single matched skill if found (max 220 tokens)
  let skillBlock = "";
  let skillTokens = 0;
  if (matchedSkill && remainingAfterPrefix >= 80) {
    const skillBudget = Math.min(220, Math.floor(remainingAfterPrefix * 0.4));
    const rawSkill = `[Aktivní skill: ${matchedSkill.name} (${matchedSkill.status})]\n${matchedSkill.description}\n${matchedSkill.body}`;
    skillBlock = truncateToTokens(rawSkill, skillBudget);
    skillTokens = estimateTokens(skillBlock);
  }

  const memoryBudget = Math.min(
    MAX_MEMORY_BLOCK_TOKENS,
    Math.max(0, MAX_TOTAL_EXTRA_TOKENS - stablePrefixTokens - skillTokens)
  );

  const memLines: string[] = [];
  let memTokensUsed = 0;
  const acceptedMemories: Array<MemoryItem & { score: number }> = [];
  const headerCost = estimateTokens("[Relevantní dlouhodobá paměť]\n");

  for (const item of retrieved) {
    const line = `- (${item.scope}/${item.type}) ${item.title}: ${item.text}`;
    const t = estimateTokens(line);
    if (headerCost + memTokensUsed + t > memoryBudget) {
      const avail = memoryBudget - headerCost - memTokensUsed;
      if (avail >= 24) {
        memLines.push(truncateToTokens(line, avail));
        memTokensUsed += avail;
        acceptedMemories.push(item);
      }
      break;
    }
    memLines.push(line);
    memTokensUsed += t;
    acceptedMemories.push(item);
  }

  const memoryBlock =
    memLines.length > 0 ? `[Relevantní dlouhodobá paměť]\n${memLines.join("\n")}` : "";
  const memoryTokens = estimateTokens(memoryBlock);

  if (acceptedMemories.length > 0) {
    index.touchMemoryUsage(acceptedMemories.map((m) => m.id));
  }

  const totalInjectedTokens = stablePrefixTokens + memoryTokens + skillTokens;
  const latencyMs = Math.round((performance.now() - started) * 100) / 100;

  return {
    enabled: true,
    stablePrefix,
    stablePrefixTokens,
    memoryBlock,
    memoryTokens,
    matchedSkill,
    skillBlock,
    skillTokens,
    totalInjectedTokens,
    retrievedMemories: acceptedMemories,
    latencyMs,
    compactedHistory,
    wasCompacted,
  };
}
