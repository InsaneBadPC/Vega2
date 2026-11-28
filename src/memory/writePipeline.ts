import type { MarkdownMemoryStore } from "./markdownStore.ts";
import { sanitizeSlug } from "./markdownStore.ts";
import type { ModelAdapter } from "./modelAdapter.ts";
import {
  computeContentHash,
  redactSecrets,
  scanForSecrets,
  validateMemoryCandidate,
} from "./secretGuard.ts";
import type { SqliteMemoryIndex } from "./sqliteIndex.ts";
import type { EpisodeRecord, MemoryCandidate, MemoryItem } from "./types.ts";

export type WriteCandidateOutcome = {
  accepted: boolean;
  reason?: string;
  item?: MemoryItem;
};

export type ExtractionRunStats = {
  attempted: number;
  accepted: number;
  rejectedSecret: number;
  rejectedDuplicate: number;
  rejectedOther: number;
  writtenItems: MemoryItem[];
};

function jaccardTokenSimilarity(a: string, b: string): number {
  const toSet = (s: string) =>
    new Set(
      s
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .toLowerCase()
        .replace(/[^a-z0-9\s]+/g, " ")
        .split(/\s+/)
        .filter((w) => w.length >= 3)
    );
  const sa = toSet(a);
  const sb = toSet(b);
  if (sa.size === 0 || sb.size === 0) return 0;
  let inter = 0;
  for (const token of sa) {
    if (sb.has(token)) inter += 1;
  }
  const union = sa.size + sb.size - inter;
  return union === 0 ? 0 : inter / union;
}

/**
 * Deterministic write gate: validates schema, blocks secrets, rejects ephemeral text,
 * deduplicates by SHA-256 content hash AND FTS5 Jaccard similarity (>= 0.78),
 * writes Markdown source-of-truth, and updates derived SQLite index.
 * The model NEVER writes directly to Markdown files.
 */
export function commitMemoryCandidate(
  store: MarkdownMemoryStore,
  index: SqliteMemoryIndex,
  rawCandidate: unknown,
  defaults?: { projectId?: string; agentId?: string }
): WriteCandidateOutcome {
  const validated = validateMemoryCandidate(rawCandidate);
  if (!validated.ok) {
    return { accepted: false, reason: `${validated.reason}: ${validated.detail}` };
  }

  const cand: MemoryCandidate = validated.candidate;
  const scopeKey =
    cand.scope === "global"
      ? "global"
      : cand.scope === "project"
        ? cand.scopeKey || defaults?.projectId || "vega2"
        : cand.scopeKey || defaults?.agentId || "vega";

  const title = cand.title || cand.text.slice(0, 64);
  const contentHash = computeContentHash(`${title}\n${cand.text}`);

  // 1. Exact content-hash dedup
  if (index.hasMemoryHash(contentHash)) {
    return { accepted: false, reason: "duplicate_hash" };
  }

  // 2. Semantic/FTS near-duplicate check
  const similar = index.searchMemories(cand.text, {
    projectId: scopeKey,
    agentId: scopeKey,
    limit: 5,
  });
  for (const existing of similar) {
    if (existing.scope === cand.scope && existing.scopeKey === scopeKey) {
      const sim = jaccardTokenSimilarity(existing.text, cand.text);
      if (sim >= 0.78) {
        return { accepted: false, reason: `duplicate_similar (${existing.id}, sim=${sim.toFixed(2)})` };
      }
    }
  }

  const now = new Date().toISOString();
  const id = `${cand.type}-${sanitizeSlug(title, "item").slice(0, 28)}-${Date.now().toString(36).slice(-4)}`;

  const written = store.writeMemory({
    id,
    type: cand.type,
    scope: cand.scope,
    scopeKey,
    title,
    text: cand.text,
    tags: cand.tags ?? [],
    source: cand.source,
    confidence: cand.confidence,
    pinned: Boolean(cand.pinned),
    decayScore: 1.0,
    createdAt: now,
    updatedAt: now,
    lastUsedAt: now,
  });

  index.upsertMemoryItem(written);
  return { accepted: true, item: written };
}

/**
 * Automatic zero-LLM episode logging after every interaction or tool/agent dispatch.
 * Redacts any accidental secrets before inserting into SQLite FTS5.
 */
export function recordEpisodeDeterministic(
  index: SqliteMemoryIndex,
  params: {
    sessionId: string;
    projectId: string;
    agentId: string;
    userPrompt: string;
    assistantReply: string;
    toolsUsed: string[];
    outcome?: "success" | "failure" | "partial";
  }
): EpisodeRecord {
  const safePrompt = redactSecrets(params.userPrompt).trim().slice(0, 500);
  const safeReply = redactSecrets(params.assistantReply).trim().slice(0, 500);
  const toolsPart =
    params.toolsUsed.length > 0 ? ` [nástroje: ${params.toolsUsed.join(", ")}]` : "";
  const summary = `${safePrompt.slice(0, 120)}${toolsPart} → ${safeReply.slice(0, 120)}`;

  const ep: EpisodeRecord = {
    id: `ep-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
    sessionId: params.sessionId,
    projectId: params.projectId,
    agentId: params.agentId,
    summary,
    userPrompt: safePrompt,
    assistantReply: safeReply,
    toolsUsed: params.toolsUsed,
    outcome: params.outcome ?? "success",
    decayScore: 1.0,
    summarized: false,
    createdAt: new Date().toISOString(),
  };

  index.insertEpisode(ep);
  return ep;
}

/**
 * Lightweight deterministic heuristic fallback when extractor LLM is offline or local.
 * Captures explicit user preferences ("pamatuj si", "preferuji", "vždycky", "nikdy", "rozhodli jsme").
 */
export function extractHeuristicCandidates(userPrompt: string, source = "heuristic-extractor"): MemoryCandidate[] {
  const trimmed = userPrompt.trim();
  if (trimmed.length < 18) return [];
  if (scanForSecrets(trimmed).hasSecret) {
    // Still pass through candidate list so metrics explicitly count secret rejection!
    return [
      {
        type: "fact",
        scope: "global",
        title: "Detekované tajemství (bude odmítnuto)",
        text: trimmed,
        source,
        confidence: 0.9,
      },
    ];
  }

  const lower = trimmed
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();

  if (/\b(pamatuj si|zapamatuj si|preferuji|chci vzdy|vzdycky|nikdy ne)\b/.test(lower)) {
    return [
      {
        type: "preference",
        scope: "global",
        title: trimmed.slice(0, 56),
        text: trimmed,
        tags: ["preference", "explicitni"],
        source,
        confidence: 0.88,
      },
    ];
  }

  if (/\b(rozhodli jsme|architektura|pouzivame|pouzivej|konvence|stack je)\b/.test(lower)) {
    return [
      {
        type: "decision",
        scope: "project",
        title: trimmed.slice(0, 56),
        text: trimmed,
        tags: ["rozhodnuti", "projekt"],
        source,
        confidence: 0.84,
      },
    ];
  }

  return [];
}

function parseExtractorJson(rawText: string): unknown[] | null {
  const cleaned = rawText
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/i, "")
    .trim();
  if (!cleaned) return [];
  try {
    const parsed = JSON.parse(cleaned);
    if (Array.isArray(parsed)) return parsed;
    if (parsed && typeof parsed === "object" && Array.isArray((parsed as { candidates?: unknown[] }).candidates)) {
      return (parsed as { candidates: unknown[] }).candidates;
    }
    return null;
  } catch {
    return null;
  }
}

/**
 * Post-Turn Background Extractor Pipeline:
 * Calls the dedicated cheap `extractor` model role (with structured JSON + max 1 retry on invalid JSON),
 * then passes every candidate through the deterministic validation + secret + dedup gate.
 */
export async function runPostTurnExtraction(params: {
  store: MarkdownMemoryStore;
  index: SqliteMemoryIndex;
  adapter: ModelAdapter;
  userPrompt: string;
  assistantReply: string;
  projectId: string;
  agentId: string;
  useLlm?: boolean;
}): Promise<ExtractionRunStats> {
  const stats: ExtractionRunStats = {
    attempted: 0,
    accepted: 0,
    rejectedSecret: 0,
    rejectedDuplicate: 0,
    rejectedOther: 0,
    writtenItems: [],
  };

  let rawCandidates: unknown[] | null = null;

  if (params.useLlm !== false) {
    const systemInstruction = [
      "Jsi extraktor dlouhodobé paměti. Z následujícího tahu konverzace vytáhni POUZE trvalá fakta, uživatelské preference, architektonická rozhodnutí nebo omezení.",
      "NIKDY neextrahuj pozdravy, jednorázové příkazy UI, aktuální čas ani žádné tajné údaje (API klíče, tokeny, hesla).",
      'Vrať striktně JSON pole objektů ve tvaru: [{"type":"fact|preference|decision|architecture|constraint","scope":"global|project|agent","title":"krátký název","text":"jasný fakt","tags":["tag"],"source":"conversation","confidence":0.85}].',
      "Pokud není co uložit, vrať prázdné pole [].",
    ].join("\n");

    const promptText = `Uživatel: ${params.userPrompt}\nAsistent: ${params.assistantReply}`;

    for (let attempt = 1; attempt <= 2; attempt++) {
      try {
        const res = await params.adapter.generateForRole({
          role: "extractor",
          systemInstruction,
          contents: [
            {
              role: "user",
              parts: [
                {
                  text:
                    attempt === 1
                      ? promptText
                      : `${promptText}\n\nPředchozí odpověď nebyla validní JSON. Vrať POUZE čisté JSON pole [].`,
                },
              ],
            },
          ],
          responseMimeType: "application/json",
        });

        if (res.profile.provider === "local") {
          rawCandidates = extractHeuristicCandidates(params.userPrompt);
          break;
        }

        const parsed = parseExtractorJson(res.text);
        if (parsed !== null) {
          rawCandidates = parsed;
          break;
        }
      } catch {
        // Fallback to heuristic if LLM fails
        rawCandidates = extractHeuristicCandidates(params.userPrompt);
        break;
      }
    }
  } else {
    rawCandidates = extractHeuristicCandidates(params.userPrompt);
  }

  if (!rawCandidates) {
    // Dropped after 1 retry on malformed JSON per spec
    return stats;
  }

  for (const cand of rawCandidates.slice(0, 6)) {
    stats.attempted += 1;
    const outcome = commitMemoryCandidate(params.store, params.index, cand, {
      projectId: params.projectId,
      agentId: params.agentId,
    });
    if (outcome.accepted && outcome.item) {
      stats.accepted += 1;
      stats.writtenItems.push(outcome.item);
    } else if (outcome.reason?.startsWith("secret_detected")) {
      stats.rejectedSecret += 1;
    } else if (outcome.reason?.startsWith("duplicate")) {
      stats.rejectedDuplicate += 1;
    } else {
      stats.rejectedOther += 1;
    }
  }

  return stats;
}
