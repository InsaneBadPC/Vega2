export type VectorChunkScope = "global" | "project" | "agent" | "episode";

export type VectorChunkSortMode = "importance" | "timestamp" | "similarity";

export type LongTermVectorChunk = {
  id: string;
  memoryId: string;
  title: string;
  content: string;
  scope: VectorChunkScope;
  scopeKey: string;
  memoryType: string;
  tags: string[];
  pinned: boolean;
  timestamp: string;
  updatedAt: string;
  importanceScore: number; // 0.00 - 1.00
  vector: number[];
  vectorDimensions: number;
  vectorSignature: string;
  similarity?: number;
};

export type VectorMemorySourceItem = {
  id: string;
  type: string;
  scope: "global" | "project" | "agent";
  scopeKey: string;
  title: string;
  text: string;
  tags?: string[];
  pinned?: boolean;
  confidence?: number;
  decayScore?: number;
  createdAt?: string;
  updatedAt?: string;
};

export type VectorEpisodeSourceItem = {
  id: string;
  agentId?: string;
  summary: string;
  toolsUsed?: string[];
  outcome?: string;
  decayScore?: number;
  createdAt: string;
};

export const DEFAULT_VECTOR_DIMS = 16;

const TYPE_IMPORTANCE_WEIGHT: Record<string, number> = {
  constraint: 0.96,
  decision: 0.92,
  architecture: 0.9,
  preference: 0.84,
  workflow: 0.82,
  fact: 0.78,
  summary: 0.68,
  episode: 0.62,
};

function clamp01(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(1, value));
}

function normalizeTokens(text: string): string[] {
  return text
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9_./-]+/g, " ")
    .split(/\s+/)
    .filter((token) => token.length >= 2);
}

function fnv1a32(input: string, seed = 0x811c9dc5): number {
  let hash = seed >>> 0;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash >>> 0;
}

/**
 * Computes a deterministic, L2-normalized dense vector representation from text
 * using hashed word + character trigram feature projection (zero external calls).
 */
export function computeDeterministicEmbedding(
  text: string,
  dims = DEFAULT_VECTOR_DIMS
): number[] {
  const safeDims = Math.max(4, Math.min(64, Math.floor(dims)));
  const acc = new Float64Array(safeDims);
  const tokens = normalizeTokens(text);

  if (tokens.length === 0) {
    acc[0] = 1;
    return Array.from(acc);
  }

  for (const token of tokens) {
    const h1 = fnv1a32(token, 0x811c9dc5);
    const h2 = fnv1a32(token, 0x9e3779b1);
    const idx1 = h1 % safeDims;
    const sign1 = (h1 & 0x10000) === 0 ? 1 : -1;
    const idx2 = h2 % safeDims;
    const sign2 = (h2 & 0x20000) === 0 ? 1 : -1;
    acc[idx1] += sign1 * 1.4;
    acc[idx2] += sign2 * 0.7;

    // Character trigrams provide fuzzy Czech inflection matching (e.g. paměť / paměti)
    if (token.length >= 4) {
      const limit = Math.min(token.length - 2, 10);
      for (let i = 0; i < limit; i++) {
        const tri = token.slice(i, i + 3);
        const ht = fnv1a32(tri, 0x27d4eb2d);
        const idxT = ht % safeDims;
        const signT = (ht & 0x8000) === 0 ? 1 : -1;
        acc[idxT] += signT * 0.35;
      }
    }
  }

  let normSq = 0;
  for (let i = 0; i < safeDims; i++) {
    normSq += acc[i] * acc[i];
  }
  const norm = Math.sqrt(normSq) || 1;
  const result: number[] = [];
  for (let i = 0; i < safeDims; i++) {
    result.push(Math.round((acc[i] / norm) * 1000) / 1000);
  }
  return result;
}

export function cosineSimilarity(a: number[], b: number[]): number {
  const len = Math.min(a.length, b.length);
  if (len === 0) return 0;
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < len; i++) {
    dot += a[i] * b[i];
    normA += a[i] * a[i];
    normB += b[i] * b[i];
  }
  const denom = Math.sqrt(normA) * Math.sqrt(normB);
  if (!denom) return 0;
  return Math.round((dot / denom) * 1000) / 1000;
}

export function formatVectorSignature(vector: number[], previewCount = 4): string {
  const preview = vector
    .slice(0, previewCount)
    .map((v) => (v >= 0 ? `+${v.toFixed(2)}` : v.toFixed(2)))
    .join(", ");
  return `[${preview}${vector.length > previewCount ? ", …" : ""}]`;
}

/**
 * Computes a calibrated 0.00 - 1.00 importance score combining pinned priority,
 * confidence, decay score, semantic type weight, and temporal recency.
 */
export function computeImportanceScore(
  input: {
    confidence?: number;
    decayScore?: number;
    pinned?: boolean;
    type?: string;
    updatedAt?: string;
  },
  nowMs = Date.now()
): number {
  const confidence = clamp01(input.confidence ?? 0.85);
  const decay = clamp01(input.decayScore ?? 0.9);
  const typeWeight = TYPE_IMPORTANCE_WEIGHT[(input.type ?? "fact").toLowerCase()] ?? 0.75;

  let recencyFactor = 0.85;
  if (input.updatedAt) {
    const parsed = Date.parse(input.updatedAt);
    if (Number.isFinite(parsed)) {
      const ageHours = Math.max(0, (nowMs - parsed) / 3_600_000);
      // Gentle half-life ~14 days so durable long-term facts stay meaningful
      recencyFactor = clamp01(Math.exp(-ageHours / 336));
    }
  }

  const base =
    typeWeight * 0.34 +
    confidence * 0.28 +
    decay * 0.22 +
    recencyFactor * 0.16;

  const pinnedBoost = input.pinned ? 0.16 : 0;
  return Math.round(clamp01(base + pinnedBoost) * 100) / 100;
}

export function buildVectorChunksFromMemories(
  memories: VectorMemorySourceItem[],
  episodes: VectorEpisodeSourceItem[] = [],
  nowMs = Date.now()
): LongTermVectorChunk[] {
  const chunks: LongTermVectorChunk[] = [];

  for (const item of memories) {
    const timestamp = item.updatedAt || item.createdAt || new Date(nowMs).toISOString();
    const tags = Array.isArray(item.tags) ? item.tags : [];
    const embeddingSource = `${item.title} ${item.text} ${tags.join(" ")} ${item.scope} ${item.type}`;
    const vector = computeDeterministicEmbedding(embeddingSource, DEFAULT_VECTOR_DIMS);
    const importanceScore = computeImportanceScore(
      {
        confidence: item.confidence,
        decayScore: item.decayScore,
        pinned: item.pinned,
        type: item.type,
        updatedAt: timestamp,
      },
      nowMs
    );

    chunks.push({
      id: `vec-${item.id}`,
      memoryId: item.id,
      title: item.title,
      content: item.text,
      scope: item.scope,
      scopeKey: item.scopeKey || item.scope,
      memoryType: item.type || "fact",
      tags,
      pinned: Boolean(item.pinned),
      timestamp,
      updatedAt: timestamp,
      importanceScore,
      vector,
      vectorDimensions: vector.length,
      vectorSignature: formatVectorSignature(vector),
    });
  }

  for (const ep of episodes) {
    const timestamp = ep.createdAt || new Date(nowMs).toISOString();
    const tools = Array.isArray(ep.toolsUsed) ? ep.toolsUsed : [];
    const embeddingSource = `${ep.summary} ${tools.join(" ")} ${ep.agentId || "vega"} episode`;
    const vector = computeDeterministicEmbedding(embeddingSource, DEFAULT_VECTOR_DIMS);
    const importanceScore = computeImportanceScore(
      {
        confidence: ep.outcome === "failure" ? 0.82 : 0.76,
        decayScore: ep.decayScore ?? 0.85,
        pinned: false,
        type: "episode",
        updatedAt: timestamp,
      },
      nowMs
    );

    chunks.push({
      id: `vec-ep-${ep.id}`,
      memoryId: ep.id,
      title: `Epizoda · ${ep.agentId || "vega"}`,
      content: ep.summary,
      scope: "episode",
      scopeKey: ep.agentId || "vega",
      memoryType: "episode",
      tags: tools,
      pinned: false,
      timestamp,
      updatedAt: timestamp,
      importanceScore,
      vector,
      vectorDimensions: vector.length,
      vectorSignature: formatVectorSignature(vector),
    });
  }

  return chunks.sort((a, b) => {
    if (b.importanceScore !== a.importanceScore) {
      return b.importanceScore - a.importanceScore;
    }
    return Date.parse(b.timestamp) - Date.parse(a.timestamp);
  });
}

export function queryVectorChunks(
  chunks: LongTermVectorChunk[],
  query = "",
  sortBy: VectorChunkSortMode = "importance"
): LongTermVectorChunk[] {
  const trimmed = query.trim();
  let enriched = chunks.map((chunk) => ({ ...chunk }));

  if (trimmed) {
    const queryVec = computeDeterministicEmbedding(trimmed, DEFAULT_VECTOR_DIMS);
    const needle = trimmed
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase();

    enriched = enriched
      .map((chunk) => {
        const rawCos = cosineSimilarity(queryVec, chunk.vector);
        const hay = `${chunk.title} ${chunk.content} ${chunk.tags.join(" ")} ${chunk.scope}`
          .normalize("NFD")
          .replace(/[\u0300-\u036f]/g, "")
          .toLowerCase();
        const lexicalBoost = hay.includes(needle) ? 0.25 : 0;
        const sim = Math.round(clamp01((rawCos + 1) / 2 + lexicalBoost) * 100) / 100;
        return { ...chunk, similarity: sim };
      })
      .filter((chunk) => (chunk.similarity ?? 0) >= 0.45);
  }

  enriched.sort((a, b) => {
    if (trimmed && sortBy === "similarity") {
      const diff = (b.similarity ?? 0) - (a.similarity ?? 0);
      if (diff !== 0) return diff;
    }
    if (sortBy === "timestamp") {
      const timeDiff = Date.parse(b.timestamp) - Date.parse(a.timestamp);
      if (Number.isFinite(timeDiff) && timeDiff !== 0) return timeDiff;
    }
    if (b.importanceScore !== a.importanceScore) {
      return b.importanceScore - a.importanceScore;
    }
    return Date.parse(b.timestamp) - Date.parse(a.timestamp);
  });

  return enriched;
}

export function formatChunkTimestamp(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso.slice(0, 16);
  const dd = String(date.getDate()).padStart(2, "0");
  const mm = String(date.getMonth() + 1).padStart(2, "0");
  const hh = String(date.getHours()).padStart(2, "0");
  const min = String(date.getMinutes()).padStart(2, "0");
  return `${dd}.${mm}. ${hh}:${min}`;
}
