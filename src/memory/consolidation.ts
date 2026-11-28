import { performance } from "node:perf_hooks";
import type { MarkdownMemoryStore } from "./markdownStore.ts";
import type { SqliteMemoryIndex } from "./sqliteIndex.ts";
import type { ConsolidationReport, DeviceConsolidationState } from "./types.ts";
import { commitMemoryCandidate } from "./writePipeline.ts";

const DAY_MS = 24 * 60 * 60 * 1000;
const OLD_EPISODE_DAYS = 30;

/**
 * Background Consolidation Job — STRICTLY gated by `isCharging && isIdle`.
 * Respects batch size & time budget so mobile battery and responsiveness are never impacted.
 * Tasks:
 *  1. Merge exact/near-duplicate semantic memories
 *  2. Decay unused memories older than 14 days
 *  3. Promote recurring episodic patterns (>= 3 occurrences) to semantic memory
 *  4. Summarize & prune episodes older than 30 days
 *  5. Verify SQLite index integrity (and auto-rebuild from Markdown if corrupted)
 */
export function runBackgroundConsolidation(
  store: MarkdownMemoryStore,
  index: SqliteMemoryIndex,
  device: DeviceConsolidationState,
  nowMs = Date.now()
): ConsolidationReport {
  const started = performance.now();

  if (!device.isCharging || !device.isIdle) {
    const reasons: string[] = [];
    if (!device.isCharging) reasons.push("zařízení se nenabíjí");
    if (!device.isIdle) reasons.push("zařízení není v nečinnosti (idle)");
    return {
      ran: false,
      skippedReason: `Konsolidace přeskočena (${reasons.join(" a ")})`,
      mergedDuplicates: 0,
      decayedMemories: 0,
      promotedEpisodes: 0,
      summarizedOldEpisodes: 0,
      prunedEpisodes: 0,
      indexIntegrityOk: true,
      durationMs: Math.round((performance.now() - started) * 100) / 100,
    };
  }

  const maxBatch = device.maxBatchSize ?? 40;
  const timeBudgetMs = device.timeBudgetMs ?? 1500;
  const withinBudget = () => performance.now() - started < timeBudgetMs;

  let mergedDuplicates = 0;
  let decayedMemories = 0;
  let promotedEpisodes = 0;
  let summarizedOldEpisodes = 0;
  let prunedEpisodes = 0;

  // 1. Deduplicate memories with identical normalized contentHash
  const memories = store.readAllMemories();
  const seenByHash = new Map<string, string>();
  for (const item of memories.slice(0, maxBatch)) {
    if (!withinBudget()) break;
    const key = `${item.scope}:${item.scopeKey}:${item.contentHash}`;
    if (seenByHash.has(key)) {
      store.deleteMemoryByFile(item.filePath);
      index.deleteMemoryItem(item.id);
      mergedDuplicates += 1;
      continue;
    }
    seenByHash.set(key, item.id);

    // 2. Decay non-pinned memories unused for > 14 days
    if (!item.pinned) {
      const lastUsedMs = Date.parse(item.lastUsedAt || item.updatedAt);
      if (Number.isFinite(lastUsedMs) && nowMs - lastUsedMs > 14 * DAY_MS) {
        const nextDecay = Math.max(0.2, Math.round((item.decayScore * 0.9) * 100) / 100);
        if (nextDecay !== item.decayScore) {
          const updated = store.writeMemory({
            ...item,
            decayScore: nextDecay,
            updatedAt: new Date(nowMs).toISOString(),
          });
          index.upsertMemoryItem(updated);
          decayedMemories += 1;
        }
      }
    }
  }

  // 3. Promote recurring episodic patterns (>= 3 occurrences of same prompt/tool intent)
  const episodes = index.listEpisodes(maxBatch * 3);
  const patternBuckets = new Map<string, { count: number; sample: string; projectId: string }>();
  for (const ep of episodes) {
    if (!withinBudget()) break;
    const key = ep.toolsUsed.length > 0 ? ep.toolsUsed.join("+") : ep.userPrompt.slice(0, 48).toLowerCase();
    const bucket = patternBuckets.get(key) ?? {
      count: 0,
      sample: ep.summary,
      projectId: ep.projectId,
    };
    bucket.count += 1;
    patternBuckets.set(key, bucket);
  }

  for (const [key, bucket] of patternBuckets.entries()) {
    if (!withinBudget()) break;
    if (bucket.count >= 3) {
      const res = commitMemoryCandidate(
        store,
        index,
        {
          type: "summary",
          scope: "project",
          scopeKey: bucket.projectId,
          title: `Opakovaný pracovní vzor (${key.slice(0, 32)})`,
          text: `Uživatel opakovaně (${bucket.count}×) prováděl úlohu: ${bucket.sample}`,
          tags: ["konsolidace", "vzor"],
          source: "consolidation-job",
          confidence: 0.86,
        },
        { projectId: bucket.projectId }
      );
      if (res.accepted) promotedEpisodes += 1;
    }
  }

  // 4. Summarize & prune episodes older than 30 days
  const oldEpisodes = episodes.filter((ep) => {
    const ts = Date.parse(ep.createdAt);
    return Number.isFinite(ts) && nowMs - ts > OLD_EPISODE_DAYS * DAY_MS;
  });

  if (oldEpisodes.length > 0 && withinBudget()) {
    const batchOld = oldEpisodes.slice(0, maxBatch);
    const groupedSummary = batchOld
      .slice(0, 8)
      .map((ep) => `• ${ep.summary.slice(0, 80)}`)
      .join(" ");

    const summaryResult = commitMemoryCandidate(
      store,
      index,
      {
        type: "summary",
        scope: "project",
        scopeKey: batchOld[0].projectId || "vega2",
        title: `Souhrn starších epizod (${batchOld.length}×)`,
        text: `Archivovaný souhrn ${batchOld.length} epizod starších 30 dnů: ${groupedSummary.slice(0, 650)}`,
        tags: ["archiv", "epizody", "souhrn"],
        source: "consolidation-30d-rollup",
        confidence: 0.9,
      },
      { projectId: batchOld[0].projectId }
    );
    if (summaryResult.accepted) {
      summarizedOldEpisodes += 1;
    }

    for (const ep of batchOld) {
      if (!withinBudget()) break;
      index.deleteEpisode(ep.id);
      prunedEpisodes += 1;
    }
  }

  // 5. Verify SQLite integrity (rebuild from Markdown if needed)
  let indexIntegrityOk = index.checkIntegrity();
  if (!indexIntegrityOk) {
    index.rebuildFromMarkdown(store);
    indexIntegrityOk = index.checkIntegrity();
  }

  return {
    ran: true,
    mergedDuplicates,
    decayedMemories,
    promotedEpisodes,
    summarizedOldEpisodes,
    prunedEpisodes,
    indexIntegrityOk,
    durationMs: Math.round((performance.now() - started) * 100) / 100,
  };
}
