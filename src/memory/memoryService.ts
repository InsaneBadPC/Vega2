import { runBackgroundConsolidation } from "./consolidation.ts";
import { MarkdownMemoryStore } from "./markdownStore.ts";
import { ModelAdapter } from "./modelAdapter.ts";
import { assemblePreTurnContext } from "./retriever.ts";
import {
  approveSkill,
  curateSkillFromPattern,
  detectReusablePatterns,
  listSkillsWithStats,
  proposeSkillDraft,
  recordSkillUsageAndEvaluateLifecycle,
  setSkillStatus,
  verifySkillExecutionGate,
} from "./skillLifecycle.ts";
import { SqliteMemoryIndex } from "./sqliteIndex.ts";
import type {
  ConsolidationReport,
  DeviceConsolidationState,
  EpisodeRecord,
  MemoryItem,
  MemoryMetricsSnapshot,
  MemoryScope,
  MemoryType,
  ModelRole,
  ModelsConfig,
  RetrievedContextBundle,
  SkillPermissionManifest,
  SkillRecord,
  SkillWithStats,
  WorkingTurn,
} from "./types.ts";
import {
  commitMemoryCandidate,
  recordEpisodeDeterministic,
  runPostTurnExtraction,
  type ExtractionRunStats,
  type WriteCandidateOutcome,
} from "./writePipeline.ts";

/**
 * Unified Memory & Skills Service shared by BOTH:
 *  - Express HTTP server (`server.ts`) for the Vega GUI assistant
 *  - Shared MCP Server (`mcpServer.ts`) for Termux CLI agents (kilocode, antigravity, freebuff)
 */
export class MemoryService {
  readonly store: MarkdownMemoryStore;
  readonly index: SqliteMemoryIndex;
  readonly adapter: ModelAdapter;
  private memoryEnabled = true;

  // Live metrics
  private latencySamples: number[] = [];
  private lastLatencyMs = 0;
  private lastInjectedTokens = 0;
  private extractorAttempted = 0;
  private extractorAccepted = 0;
  private extractorRejectedSecret = 0;
  private extractorRejectedDuplicate = 0;

  constructor(opts?: {
    agentHome?: string;
    seedDefaults?: boolean;
    customGeminiRunner?: NonNullable<ConstructorParameters<typeof ModelAdapter>[1]>["customGeminiRunner"];
  }) {
    this.store = new MarkdownMemoryStore(opts?.agentHome);
    if (opts?.seedDefaults !== false) {
      this.store.seedDefaultsIfEmpty();
    }
    this.index = new SqliteMemoryIndex(this.store.agentHome);
    this.index.syncFromMarkdown(this.store);
    this.adapter = new ModelAdapter(this.store.agentHome, {
      customGeminiRunner: opts?.customGeminiRunner,
    });
  }

  close(): void {
    this.index.close();
  }

  isMemoryEnabled(): boolean {
    return this.memoryEnabled;
  }

  setMemoryEnabled(enabled: boolean): boolean {
    this.memoryEnabled = Boolean(enabled);
    return this.memoryEnabled;
  }

  assembleTurnContext(params: {
    userMessage: string;
    history?: WorkingTurn[];
    projectId?: string;
    agentId?: string;
  }): RetrievedContextBundle {
    const profile = this.adapter.getPrimaryProfile("chat");
    const bundle = assemblePreTurnContext(this.index, {
      userMessage: params.userMessage,
      history: params.history,
      projectId: params.projectId ?? "vega2",
      agentId: params.agentId ?? "vega",
      contextBudgetTokens: profile.context_budget,
      memoryEnabled: this.memoryEnabled,
    });

    this.lastLatencyMs = bundle.latencyMs;
    this.lastInjectedTokens = bundle.totalInjectedTokens;
    this.latencySamples.push(bundle.latencyMs);
    if (this.latencySamples.length > 50) this.latencySamples.shift();
    return bundle;
  }

  logEpisode(params: {
    sessionId: string;
    projectId?: string;
    agentId?: string;
    userPrompt: string;
    assistantReply: string;
    toolsUsed: string[];
    outcome?: "success" | "failure" | "partial";
  }): EpisodeRecord {
    const ep = recordEpisodeDeterministic(this.index, {
      sessionId: params.sessionId,
      projectId: params.projectId ?? "vega2",
      agentId: params.agentId ?? "vega",
      userPrompt: params.userPrompt,
      assistantReply: params.assistantReply,
      toolsUsed: params.toolsUsed,
      outcome: params.outcome ?? "success",
    });

    // Check if recurring tool pattern warrants a curated draft skill
    const recent = this.index.listEpisodes(30);
    const patterns = detectReusablePatterns(recent);
    const existingSkills = new Set(this.index.listSkills().map((s) => s.name));
    for (const p of patterns.slice(0, 1)) {
      const candidateName = `auto-${p.tools.slice(0, 3).join("-")}`.toLowerCase().replace(/[^a-z0-9-]+/g, "-");
      if (!existingSkills.has(candidateName)) {
        curateSkillFromPattern(this.store, this.index, p);
      }
    }

    return ep;
  }

  async extractFromTurn(params: {
    userPrompt: string;
    assistantReply: string;
    projectId?: string;
    agentId?: string;
    useLlm?: boolean;
  }): Promise<ExtractionRunStats> {
    if (!this.memoryEnabled) {
      return {
        attempted: 0,
        accepted: 0,
        rejectedSecret: 0,
        rejectedDuplicate: 0,
        rejectedOther: 0,
        writtenItems: [],
      };
    }

    const stats = await runPostTurnExtraction({
      store: this.store,
      index: this.index,
      adapter: this.adapter,
      userPrompt: params.userPrompt,
      assistantReply: params.assistantReply,
      projectId: params.projectId ?? "vega2",
      agentId: params.agentId ?? "vega",
      useLlm: params.useLlm,
    });

    this.extractorAttempted += stats.attempted;
    this.extractorAccepted += stats.accepted;
    this.extractorRejectedSecret += stats.rejectedSecret;
    this.extractorRejectedDuplicate += stats.rejectedDuplicate;
    return stats;
  }

  // --- CRUD & Search ---

  searchMemories(query: string, opts?: { projectId?: string; agentId?: string; limit?: number }) {
    return this.index.searchMemories(query, opts);
  }

  listMemories(filters?: { scope?: MemoryScope; scopeKey?: string }): MemoryItem[] {
    return this.index.listMemories(filters);
  }

  getMemory(id: string): MemoryItem | null {
    return this.index.getMemoryById(id);
  }

  writeMemoryCandidate(
    candidate: unknown,
    defaults?: { projectId?: string; agentId?: string }
  ): WriteCandidateOutcome {
    const res = commitMemoryCandidate(this.store, this.index, candidate, defaults);
    this.extractorAttempted += 1;
    if (res.accepted) this.extractorAccepted += 1;
    else if (res.reason?.startsWith("secret_detected")) this.extractorRejectedSecret += 1;
    else if (res.reason?.startsWith("duplicate")) this.extractorRejectedDuplicate += 1;
    return res;
  }

  updateMemory(
    id: string,
    patch: Partial<{ title: string; text: string; tags: string[]; pinned: boolean; type: MemoryType }>
  ): MemoryItem {
    const existing = this.index.getMemoryById(id);
    if (!existing) throw new Error(`Paměť '${id}' nenalezena.`);
    const updated = this.store.writeMemory({
      ...existing,
      title: patch.title !== undefined ? patch.title.trim() : existing.title,
      text: patch.text !== undefined ? patch.text.trim() : existing.text,
      tags: patch.tags !== undefined ? patch.tags : existing.tags,
      pinned: patch.pinned !== undefined ? patch.pinned : existing.pinned,
      type: patch.type !== undefined ? patch.type : existing.type,
      updatedAt: new Date().toISOString(),
    });
    this.index.upsertMemoryItem(updated);
    return updated;
  }

  deleteMemory(id: string): boolean {
    const existing = this.index.getMemoryById(id);
    if (!existing) return false;
    this.store.deleteMemoryByFile(existing.filePath);
    this.index.deleteMemoryItem(id);
    return true;
  }

  listEpisodes(limit = 30): EpisodeRecord[] {
    return this.index.listEpisodes(limit);
  }

  rebuildIndex(): { memoriesIndexed: number; skillsIndexed: number } {
    return this.index.rebuildFromMarkdown(this.store);
  }

  // --- Skills & Governance ---

  listSkills(): SkillWithStats[] {
    return listSkillsWithStats(this.store, this.index);
  }

  loadSkill(name: string): { allowed: boolean; skill: SkillRecord | null; reason?: string } {
    return verifySkillExecutionGate(this.store, this.index, name);
  }

  proposeSkill(params: {
    name: string;
    title: string;
    description: string;
    triggers: string[];
    body: string;
    permissions?: SkillPermissionManifest;
    scripts?: Record<string, string>;
    autoProbationIfTextOnly?: boolean;
  }): SkillRecord {
    return proposeSkillDraft(this.store, this.index, params);
  }

  approveSkill(name: string): SkillRecord {
    return approveSkill(this.store, this.index, name);
  }

  setSkillStatus(name: string, status: "draft" | "probation" | "active" | "disabled"): SkillRecord {
    return setSkillStatus(this.store, this.index, name, status);
  }

  recordSkillOutcome(name: string, modelId: string, success: boolean): SkillRecord | null {
    return recordSkillUsageAndEvaluateLifecycle(this.store, this.index, name, modelId, success);
  }

  // --- Consolidation & Models ---

  runConsolidation(device: DeviceConsolidationState, nowMs?: number): ConsolidationReport {
    return runBackgroundConsolidation(this.store, this.index, device, nowMs);
  }

  getModelsConfig(): ModelsConfig {
    return this.adapter.getConfig();
  }

  switchRoleModel(role: ModelRole, profileId: string): ModelsConfig {
    return this.adapter.setRolePrimary(role, profileId);
  }

  getMetrics(): MemoryMetricsSnapshot {
    const memories = this.index.listMemories();
    const episodes = this.index.listEpisodes(500);
    const skills = this.listSkills();
    const avgLatency =
      this.latencySamples.length > 0
        ? Math.round(
            (this.latencySamples.reduce((a, b) => a + b, 0) / this.latencySamples.length) * 100
          ) / 100
        : 0;

    const skillSuccessByModel: Record<string, { successes: number; failures: number; rate: number }> =
      {};
    for (const st of this.index.listAllSkillStats()) {
      const bucket = skillSuccessByModel[st.modelId] ?? { successes: 0, failures: 0, rate: 1 };
      bucket.successes += st.successCount;
      bucket.failures += st.failureCount;
      const tot = bucket.successes + bucket.failures;
      bucket.rate = tot > 0 ? Math.round((bucket.successes / tot) * 100) / 100 : 1;
      skillSuccessByModel[st.modelId] = bucket;
    }

    return {
      memoryEnabled: this.memoryEnabled,
      totalMemories: memories.length,
      totalEpisodes: episodes.length,
      totalSkills: skills.length,
      pendingApprovals: skills.filter((s) => s.requiresApproval).length,
      avgRetrievalLatencyMs: avgLatency,
      lastRetrievalLatencyMs: this.lastLatencyMs,
      lastInjectedTokens: this.lastInjectedTokens,
      extractorAttempted: this.extractorAttempted,
      extractorAccepted: this.extractorAccepted,
      extractorRejectedSecret: this.extractorRejectedSecret,
      extractorRejectedDuplicate: this.extractorRejectedDuplicate,
      extractorAcceptanceRate:
        this.extractorAttempted > 0
          ? Math.round((this.extractorAccepted / this.extractorAttempted) * 100) / 100
          : 1,
      skillSuccessByModel,
    };
  }
}
