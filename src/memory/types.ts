export type MemoryScope = "global" | "project" | "agent";

export type MemoryType =
  | "fact"
  | "preference"
  | "decision"
  | "architecture"
  | "constraint"
  | "summary";

export type MemoryItem = {
  id: string;
  type: MemoryType;
  scope: MemoryScope;
  scopeKey: string; // "global" | projectId | agentId
  title: string;
  text: string;
  tags: string[];
  source: string;
  confidence: number; // 0..1
  pinned: boolean;
  decayScore: number; // 0..1 (decays when unused)
  createdAt: string;
  updatedAt: string;
  lastUsedAt: string;
  filePath: string;
  contentHash: string;
};

export type MemoryCandidate = {
  type: MemoryType;
  scope: MemoryScope;
  scopeKey?: string;
  title?: string;
  text: string;
  tags?: string[];
  source: string;
  confidence: number;
  pinned?: boolean;
};

export type EpisodeRecord = {
  id: string;
  sessionId: string;
  projectId: string;
  agentId: string;
  summary: string;
  userPrompt: string;
  assistantReply: string;
  toolsUsed: string[];
  outcome: "success" | "failure" | "partial";
  decayScore: number;
  summarized: boolean;
  createdAt: string;
};

export type SkillStatus = "draft" | "probation" | "active" | "disabled";

export type SkillPermissionManifest = {
  fsRead?: string[];
  fsWrite?: string[];
  network?: string[];
  exec?: string[];
  env?: string[];
};

export type SkillRecord = {
  name: string;
  title: string;
  description: string;
  triggers: string[];
  status: SkillStatus;
  hasScripts: boolean;
  scriptPaths: string[];
  scriptHash: string | null; // combined SHA-256 of all files under scripts/
  approvedScriptHash: string | null;
  approvedAt: string | null;
  permissions: SkillPermissionManifest;
  body: string;
  filePath: string;
  contentHash: string;
  createdAt: string;
  updatedAt: string;
};

export type SkillStats = {
  skillName: string;
  modelId: string;
  successCount: number;
  failureCount: number;
  lastUsedAt: string | null;
};

export type SkillWithStats = SkillRecord & {
  totalSuccesses: number;
  totalFailures: number;
  successRate: number;
  requiresApproval: boolean;
  approvalReason?: string;
  byModel: SkillStats[];
};

export type ModelRole = "chat" | "extractor" | "curator";

export type ModelProfile = {
  id: string;
  provider: "gemini" | "free-cloud" | "local";
  model_id: string;
  label: string;
  context_budget: number;
  skill_cap: number;
  max_tools: number;
  caching: boolean;
  structured_output: boolean;
  thinking_level: "NONE" | "MINIMAL" | "LOW" | "MEDIUM" | "HIGH";
};

export type RoleMapping = {
  primary: string;
  fallbacks: string[];
};

export type ModelsConfig = {
  version: number;
  roles: Record<ModelRole, RoleMapping>;
  profiles: Record<string, ModelProfile>;
};

export type WorkingTurn = {
  role: "user" | "assistant";
  text: string;
};

export type RetrievedContextBundle = {
  enabled: boolean;
  stablePrefix: string;
  stablePrefixTokens: number;
  memoryBlock: string;
  memoryTokens: number;
  matchedSkill: SkillRecord | null;
  skillBlock: string;
  skillTokens: number;
  totalInjectedTokens: number;
  retrievedMemories: Array<MemoryItem & { score: number }>;
  latencyMs: number;
  compactedHistory: WorkingTurn[];
  wasCompacted: boolean;
};

export type MemoryMetricsSnapshot = {
  memoryEnabled: boolean;
  totalMemories: number;
  totalEpisodes: number;
  totalSkills: number;
  pendingApprovals: number;
  avgRetrievalLatencyMs: number;
  lastRetrievalLatencyMs: number;
  lastInjectedTokens: number;
  extractorAttempted: number;
  extractorAccepted: number;
  extractorRejectedSecret: number;
  extractorRejectedDuplicate: number;
  extractorAcceptanceRate: number;
  skillSuccessByModel: Record<string, { successes: number; failures: number; rate: number }>;
};

export type DeviceConsolidationState = {
  isCharging: boolean;
  isIdle: boolean;
  idleMinutes?: number;
  maxBatchSize?: number;
  timeBudgetMs?: number;
};

export type ConsolidationReport = {
  ran: boolean;
  skippedReason?: string;
  mergedDuplicates: number;
  decayedMemories: number;
  promotedEpisodes: number;
  summarizedOldEpisodes: number;
  prunedEpisodes: number;
  indexIntegrityOk: boolean;
  durationMs: number;
};
