import test from "node:test";
import assert from "node:assert/strict";
import {
  buildVectorChunksFromMemories,
  computeDeterministicEmbedding,
  computeImportanceScore,
  cosineSimilarity,
  formatChunkTimestamp,
  formatVectorSignature,
  queryVectorChunks,
} from "./vectorMemory";

test("computeDeterministicEmbedding produces deterministic L2-normalized vectors with semantic similarity", () => {
  const v1 = computeDeterministicEmbedding("Termux Android APK build gradle", 16);
  const v2 = computeDeterministicEmbedding("Termux Android APK build gradle", 16);
  const vSimilar = computeDeterministicEmbedding("Termux Android APK release", 16);
  const vOther = computeDeterministicEmbedding("kuchyně recept polévka mrkev", 16);

  assert.equal(v1.length, 16);
  assert.deepEqual(v1, v2);

  const norm = Math.sqrt(v1.reduce((acc, n) => acc + n * n, 0));
  assert.ok(Math.abs(norm - 1) < 0.02, `Expected unit norm, got ${norm}`);

  const simClose = cosineSimilarity(v1, vSimilar);
  const simFar = cosineSimilarity(v1, vOther);
  assert.ok(simClose > simFar, `Expected ${simClose} > ${simFar}`);

  const sig = formatVectorSignature(v1, 3);
  assert.match(sig, /^\[[+-]\d\.\d{2}, [+-]\d\.\d{2}, [+-]\d\.\d{2}, …\]$/);
});

test("computeImportanceScore ranks pinned constraints higher than unpinned old summaries", () => {
  const now = Date.parse("2026-11-20T10:00:00.000Z");
  const pinnedConstraint = computeImportanceScore(
    {
      type: "constraint",
      confidence: 0.98,
      decayScore: 1,
      pinned: true,
      updatedAt: "2026-11-20T09:30:00.000Z",
    },
    now
  );
  const oldSummary = computeImportanceScore(
    {
      type: "summary",
      confidence: 0.6,
      decayScore: 0.5,
      pinned: false,
      updatedAt: "2026-09-01T00:00:00.000Z",
    },
    now
  );

  assert.ok(pinnedConstraint >= 0.95 && pinnedConstraint <= 1);
  assert.ok(oldSummary >= 0.3 && oldSummary < 0.7);
  assert.ok(pinnedConstraint > oldSummary);
});

test("buildVectorChunksFromMemories and queryVectorChunks attach timestamps, scores, and support sorting/search", () => {
  const now = Date.parse("2026-11-20T12:00:00.000Z");
  const chunks = buildVectorChunksFromMemories(
    [
      {
        id: "m1",
        type: "constraint",
        scope: "global",
        scopeKey: "global",
        title: "Bezpečnostní pravidlo",
        text: "Nikdy nespouštět destruktivní příkazy bez potvrzení.",
        tags: ["security", "risk"],
        pinned: true,
        confidence: 0.99,
        decayScore: 1,
        updatedAt: "2026-11-19T08:00:00.000Z",
      },
      {
        id: "m2",
        type: "fact",
        scope: "project",
        scopeKey: "vega2",
        title: "Termux plugin skripty",
        text: "Skripty pro Termux se ukládají do ~/scripts a ověřují pomocí which.",
        tags: ["termux", "plugins"],
        pinned: false,
        confidence: 0.85,
        decayScore: 0.9,
        updatedAt: "2026-11-20T11:30:00.000Z",
      },
    ],
    [
      {
        id: "ep1",
        agentId: "vega",
        summary: "Spuštěn smoke test pluginu backup.sh",
        toolsUsed: ["tool_test"],
        outcome: "success",
        createdAt: "2026-11-20T11:55:00.000Z",
      },
    ],
    now
  );

  assert.equal(chunks.length, 3);
  assert.equal(chunks[0].memoryId, "m1"); // highest importance first
  assert.equal(chunks[0].vectorDimensions, 16);
  assert.ok(chunks[0].timestamp.startsWith("2026-11-19"));

  const byTime = queryVectorChunks(chunks, "", "timestamp");
  assert.equal(byTime[0].memoryId, "ep1"); // newest timestamp first

  const searched = queryVectorChunks(chunks, "Termux which skripty", "similarity");
  assert.ok(searched.length >= 1);
  assert.equal(searched[0].memoryId, "m2");
  assert.ok((searched[0].similarity ?? 0) > 0.6);

  assert.match(formatChunkTimestamp("2026-11-20T11:30:00.000Z"), /^\d{2}\.\d{2}\. \d{2}:\d{2}$/);
});
