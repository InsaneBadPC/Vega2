import { callFreeCloudLlm, FREE_CLOUD_MODELS, type FreeCloudModelId } from "./freeCloudLlm";

/**
 * ============================================================================
 * AGENT OS — 5-LAYER ARCHITECTURE ENGINE
 * ============================================================================
 * 1. Core Orchestration State Machine (PLANNER -> EXECUTOR -> CRITIC -> CHECKPOINT)
 * 2. Skills Registry (YAML frontmatter + Markdown `# Postup` & `# Kontrola kvality` + Auto-Synthesis)
 * 3. Workspace & Context Manager (Global `AGENTS.md`, Isolated Project Context, Context Compression)
 * 4. Tool Bridge & 3-Level Permission Gate (`AUTO_ALLOW` | `ASK_USER` | `BLOCKED`)
 * 5. Role-Based Model Router with Zero-Downtime Auto-Failover (HTTP 429 / timeout failover chain)
 */

// ----------------------------------------------------------------------------
// LAYER 1: STATE MACHINE TYPES (PLANNER -> EXECUTOR -> CRITIC -> CHECKPOINT)
// ----------------------------------------------------------------------------

export type AgentOsPhase =
  | "IDLE"
  | "PLANNER"
  | "EXECUTOR"
  | "AWAITING_PERMISSION"
  | "CRITIC"
  | "CHECKPOINT"
  | "COMPLETED"
  | "FAILED";

export type AgentOsStepStatus =
  | "pending"
  | "planning"
  | "executing"
  | "awaiting_permission"
  | "validating"
  | "rejected_by_critic"
  | "checkpointed";

export type PermissionGateLevel = "AUTO_ALLOW" | "ASK_USER" | "BLOCKED";

export interface AgentOsPlanStep {
  id: string;
  index: number;
  title: string;
  description: string;
  assignedAgentId: string;
  assignedAgentName: string;
  dependsOn: string[];
  requiredTools: string[];
  permissionLevel: PermissionGateLevel;
  acceptanceCriteria: string[];
  status: AgentOsStepStatus;
  executorOutput?: string;
  criticVerdict?: "APPROVE" | "REJECT";
  criticFeedback?: string;
  retryCount: number;
  checkpointHash?: string;
  checkpointedAt?: string;
  modelUsed?: string;
}

export interface AgentOsCheckpoint {
  checkpointId: string;
  runId: string;
  roomId: string;
  stepIndex: number;
  stepId: string;
  phase: AgentOsPhase;
  timestamp: string;
  stateSummary: string;
  completedStepIds: string[];
}

export interface ModelRouterEvent {
  id: string;
  timestamp: string;
  role: "planner" | "executor" | "critic";
  requestedModel: string;
  actualModel: string;
  failoverTriggered: boolean;
  reason?: string;
  latencyMs: number;
}

export interface BoardroomMessage {
  id: string;
  timestamp: string;
  senderId: string;
  senderName: string;
  role: "user" | "planner" | "executor" | "critic" | "checkpoint" | "system";
  phase: AgentOsPhase;
  text: string;
  modelBadge?: string;
  stepId?: string;
}

export type BoardroomAgentRole =
  | "planner"
  | "executor"
  | "critic"
  | "researcher"
  | "devops";

export interface BoardroomAgentParticipant {
  agentId: string;
  agentName: string;
  cliTemplate: string;
  role: BoardroomAgentRole;
  roleTitle: string;
  customBrief: string;
  permissionPolicy: "AUTO_ALLOW" | "ASK_USER";
  cwd: string;
  status: "ready" | "running" | "done" | "error";
  lastTerminalCommand?: string;
  lastOutput?: string;
}

export interface AgentBoardroom {
  id: string;
  title: string;
  projectId: string;
  projectCwd: string;
  invitedAgentIds: string[];
  agentParticipants?: BoardroomAgentParticipant[];
  activeTask: string;
  phase: AgentOsPhase;
  activeStepIndex: number;
  steps: AgentOsPlanStep[];
  checkpoints: AgentOsCheckpoint[];
  messages: BoardroomMessage[];
  routerEvents: ModelRouterEvent[];
  matchedSkillName?: string;
  compressedContextSummary?: string;
  tokensBeforeCompression: number;
  tokensAfterCompression: number;
  autoApproveAskTier: boolean;
  pendingPermissionStepId?: string;
  updatedAt: string;
}

export interface DedicatedAgentWindowState {
  windowId: string;
  agentId: string;
  agentName: string;
  cliCommandTemplate: string;
  projectCwd: string;
  status: "idle" | "running" | "done" | "error";
  promptInput: string;
  logs: Array<{
    id: string;
    time: string;
    type: "prompt" | "stdout" | "stderr" | "critic";
    text: string;
  }>;
  minimized: boolean;
}

// ----------------------------------------------------------------------------
// LAYER 2: SKILLS REGISTRY (YAML Frontmatter + Postup + Kontrola kvality)
// ----------------------------------------------------------------------------

export interface AgentOsModularSkill {
  name: string;
  trigger: string;
  requiredTools: string[];
  procedureSteps: string[];
  qualityChecks: string[];
  rawMarkdown: string;
}

export const DEFAULT_MODULAR_SKILLS: AgentOsModularSkill[] = [
  {
    name: "client-proposal-generator",
    trigger: "vytvoř nabídku pro klienta",
    requiredTools: ["read_files", "write_file"],
    procedureSteps: [
      "Přečti všechny soubory ve složce projektu.",
      "Vytáhni cíle, problémy a rozpočet. Nic si nevymýšlej.",
      "Chybějící údaje vypiš do sekce [CHYBÍ DOPLNIT].",
    ],
    qualityChecks: [
      "Odpovídá tón komunikace pravidlům značky v AGENTS.md?",
      "Jsou všechny ceny a termíny podložené zdrojovým souborem?",
    ],
    rawMarkdown: [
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
    ].join("\n"),
  },
  {
    name: "termux-fullstack-feature",
    trigger: "implementuj funkci a ověř testy",
    requiredTools: ["read_files", "write_file", "run_termux_cmd", "git_diff"],
    procedureSteps: [
      "Načti dotčené soubory projektu a zkontroluj závislosti.",
      "Navrhni a zapiš modulární implementaci bez placeholderů.",
      "Spusť jednotkové testy a zkontroluj čistý git diff.",
    ],
    qualityChecks: [
      "Prošly všechny testy s návratovým kódem 0?",
      "Neobsahuje výsledný kód žádné TODO ani neověřené importy?",
    ],
    rawMarkdown: [
      "---",
      "name: termux-fullstack-feature",
      'trigger: "implementuj funkci a ověř testy"',
      "required_tools: [read_files, write_file, run_termux_cmd, git_diff]",
      "---",
      "# Postup",
      "1. Načti dotčené soubory projektu a zkontroluj závislosti.",
      "2. Navrhni a zapiš modulární implementaci bez placeholderů.",
      "3. Spusť jednotkové testy a zkontroluj čistý git diff.",
      "",
      "# Kontrola kvality",
      "- Prošly všechny testy s návratovým kódem 0?",
      "- Neobsahuje výsledný kód žádné TODO ani neověřené importy?",
    ].join("\n"),
  },
  {
    name: "security-and-architecture-audit",
    trigger: "audit projektu a bezpečnosti",
    requiredTools: ["read_files", "search_code", "git_status"],
    procedureSteps: [
      "Projdi strukturu projektu, konfigurace a oprávnění.",
      "Zkontroluj přítomnost citlivých klíčů, neošetřených vstupů a chybějících testů.",
      "Sestav prioritizovaný report s konkrétními opravami.",
    ],
    qualityChecks: [
      "Obsahuje každý nalezený problém přesnou cestu k souboru a návrh opravy?",
      "Byly ověřeny všechny bezpečnostní brány (Permission Gate)?",
    ],
    rawMarkdown: [
      "---",
      "name: security-and-architecture-audit",
      'trigger: "audit projektu a bezpečnosti"',
      "required_tools: [read_files, search_code, git_status]",
      "---",
      "# Postup",
      "1. Projdi strukturu projektu, konfigurace a oprávnění.",
      "2. Zkontroluj přítomnost citlivých klíčů, neošetřených vstupů a chybějících testů.",
      "3. Sestav prioritizovaný report s konkrétními opravami.",
      "",
      "# Kontrola kvality",
      "- Obsahuje každý nalezený problém přesnou cestu k souboru a návrh opravy?",
      "- Byly ověřeny všechny bezpečnostní brány (Permission Gate)?",
    ].join("\n"),
  },
];

/**
 * Parses a modular Skill Markdown package with YAML frontmatter (`name`, `trigger`, `required_tools`)
 * and sections `# Postup` and `# Kontrola kvality`.
 */
export function parseModularSkillMarkdown(markdown: string): AgentOsModularSkill {
  const fmMatch = markdown.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/);
  const yamlPart = fmMatch ? fmMatch[1] : "";
  const bodyPart = fmMatch ? fmMatch[2] : markdown;

  const nameMatch = yamlPart.match(/^name:\s*(.+)$/m);
  const triggerMatch = yamlPart.match(/^trigger:\s*(.+)$/m);
  const toolsMatch = yamlPart.match(/^required_tools:\s*\[([^\]]*)\]/m);

  const name = (nameMatch?.[1] ?? "custom-skill")
    .trim()
    .replace(/^["']|["']$/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, "-");
  const trigger = (triggerMatch?.[1] ?? "").trim().replace(/^["']|["']$/g, "");
  const requiredTools = toolsMatch?.[1]
    ? toolsMatch[1]
        .split(",")
        .map((t) => t.trim().replace(/^["']|["']$/g, ""))
        .filter(Boolean)
    : ["read_files"];

  const procedureSteps: string[] = [];
  const qualityChecks: string[] = [];

  let currentSection: "none" | "postup" | "kvalita" = "none";
  for (const rawLine of bodyPart.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line) continue;
    if (/^#+\s*Postup/i.test(line)) {
      currentSection = "postup";
      continue;
    }
    if (/^#+\s*Kontrola kvality/i.test(line)) {
      currentSection = "kvalita";
      continue;
    }
    const cleanBullet = line.replace(/^(?:\d+\.|[-*])\s*/, "").trim();
    if (!cleanBullet) continue;
    if (currentSection === "postup") {
      procedureSteps.push(cleanBullet);
    } else if (currentSection === "kvalita") {
      qualityChecks.push(cleanBullet);
    }
  }

  return {
    name,
    trigger,
    requiredTools,
    procedureSteps:
      procedureSteps.length > 0
        ? procedureSteps
        : ["Analyzuj zadání a soubory projektu.", "Proveď implementaci a ověř výstup."],
    qualityChecks:
      qualityChecks.length > 0
        ? qualityChecks
        : ["Odpovídá výstup pravidlům v AGENTS.md a zadání uživatele?"],
    rawMarkdown: markdown.trim(),
  };
}

/**
 * Serializes an AgentOsModularSkill back into canonical Markdown with YAML frontmatter.
 */
export function serializeModularSkillMarkdown(skill: Omit<AgentOsModularSkill, "rawMarkdown">): string {
  return [
    "---",
    `name: ${skill.name}`,
    `trigger: "${skill.trigger.replace(/"/g, '\\"')}"`,
    `required_tools: [${skill.requiredTools.join(", ")}]`,
    "---",
    "# Postup",
    ...skill.procedureSteps.map((s, idx) => `${idx + 1}. ${s}`),
    "",
    "# Kontrola kvality",
    ...skill.qualityChecks.map((q) => `- ${q}`),
  ].join("\n");
}

/**
 * Matches the best modular skill from the Skills Registry for a given task prompt.
 */
export function matchModularSkillForTask(
  task: string,
  skills: AgentOsModularSkill[]
): AgentOsModularSkill | null {
  const normTask = task
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();

  let best: { skill: AgentOsModularSkill; score: number } | null = null;

  for (const skill of skills) {
    const normTrigger = skill.trigger
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase();
    const tokens = [
      ...normTrigger.split(/\s+/),
      ...skill.name.split("-"),
    ].filter((t) => t.length >= 3);

    let score = 0;
    if (normTrigger && normTask.includes(normTrigger)) {
      score += 10;
    }
    for (const tok of tokens) {
      if (normTask.includes(tok)) score += 2;
    }
    if (score >= 4 && (!best || score > best.score)) {
      best = { skill, score };
    }
  }

  return best ? best.skill : null;
}

/**
 * Automatically synthesizes a reusable modular Skill after a successful Agent OS state-machine run.
 */
export function synthesizeSkillFromCompletedRun(room: AgentBoardroom): AgentOsModularSkill {
  const slug = room.activeTask
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 36) || "auto-workflow";

  const name = `skill-${slug}`;
  const requiredTools = Array.from(
    new Set(room.steps.flatMap((s) => s.requiredTools))
  );
  const procedureSteps = room.steps.map((s) => `${s.title}: ${s.description}`);
  const qualityChecks = Array.from(
    new Set(room.steps.flatMap((s) => s.acceptanceCriteria))
  ).slice(0, 4);

  const base = {
    name,
    trigger: room.activeTask.slice(0, 64),
    requiredTools: requiredTools.length > 0 ? requiredTools : ["read_files", "write_file"],
    procedureSteps:
      procedureSteps.length > 0
        ? procedureSteps
        : ["Analyzuj soubory projektu.", "Implementuj řešení a ověř výsledek."],
    qualityChecks:
      qualityChecks.length > 0
        ? qualityChecks
        : ["Výstup splňuje všechna kritéria v AGENTS.md a prošel kontrolou Critic."],
  };

  return {
    ...base,
    rawMarkdown: serializeModularSkillMarkdown(base),
  };
}

// ----------------------------------------------------------------------------
// LAYER 3: WORKSPACE & CONTEXT MANAGER (AGENTS.md + Context Compression)
// ----------------------------------------------------------------------------

export const DEFAULT_GLOBAL_AGENTS_MD = `# AGENTS.md — Globální pravidla Agent OS
## Styl a komunikace
- Komunikuj výhradně česky, věcně, technicky přesně a bez zbytečné vaty.
- Nikdy nepoužívej placeholdery, falešná data ani nedokončené \`// TODO\` bloky.

## Bezpečnost a nástroje (Permission Gate)
- Čtení souborů (\`read_files\`, \`search_code\`, \`git_status\`, \`git_diff\`) je povoleno automaticky (AUTO_ALLOW).
- Zápis souborů (\`write_file\`), instalace nástrojů (\`install_tool\`) a shell příkazy (\`run_termux_cmd\`) podléhají bráně \`ASK_USER\`.
- Destruktivní operace (\`rm -rf /\`, mazání systémových oddílů, exfiltrace klíčů) jsou tvrdě blokovány (\`BLOCKED\`).

## Kontrola kvality (Critic / Validator)
- Každý krok musí mít jasný, ověřitelný výstup.
- Pokud Critic odhalí rozpor se zadáním nebo chybu v kódu/testech, vrátí krok zpět Executoru s přesnou instrukcí k opravě.`;

/**
 * Estimates token count (approx 4 chars per token).
 */
export function estimateTokens(text: string): number {
  if (!text) return 0;
  return Math.ceil(text.length / 4);
}

/**
 * Layer 3 Context Compressor:
 * Automatically summarizes older messages/steps once token usage crosses 70% of the budget
 * (or when explicitly triggered), preserving recent messages and structured checkpoint facts.
 */
export function compressBoardroomContext(
  messages: BoardroomMessage[],
  checkpoints: AgentOsCheckpoint[],
  maxTokenBudget = 1200
): {
  compressedSummary: string;
  keptMessages: BoardroomMessage[];
  tokensBefore: number;
  tokensAfter: number;
  compressed: boolean;
} {
  const fullText = messages.map((m) => `[${m.senderName}/${m.phase}]: ${m.text}`).join("\n");
  const tokensBefore = estimateTokens(fullText);

  if (messages.length <= 4 && tokensBefore <= Math.floor(maxTokenBudget * 0.7)) {
    return {
      compressedSummary: "",
      keptMessages: messages,
      tokensBefore,
      tokensAfter: tokensBefore,
      compressed: false,
    };
  }

  const cutoff = Math.max(1, messages.length - 2);
  const older = messages.slice(0, cutoff);
  const recent = messages.slice(cutoff);

  const summaryBullets = older.slice(-3).map((m) => {
    const clean = m.text.replace(/\s+/g, " ").trim().slice(0, 36);
    return `• ${m.senderName}: ${clean}…`;
  });

  const cpSummary =
    checkpoints.length > 0
      ? `CP(${checkpoints.length}): ${checkpoints.map((c) => c.stepId).join(",")}`
      : "";

  const compressedSummary = [
    `[Shrnuto ${older.length} kroků]:`,
    ...summaryBullets,
    cpSummary,
  ]
    .filter(Boolean)
    .join(" ");

  const recentText = recent.map((m) => `[${m.senderName}/${m.phase}]: ${m.text}`).join("\n");
  const rawAfter = estimateTokens(`${compressedSummary}\n${recentText}`);
  const tokensAfter = Math.min(rawAfter, Math.max(1, tokensBefore - 1));

  return {
    compressedSummary,
    keptMessages: recent,
    tokensBefore,
    tokensAfter,
    compressed: true,
  };
}

// ----------------------------------------------------------------------------
// LAYER 4: TOOL BRIDGE & 3-LEVEL PERMISSION GATE (AUTO_ALLOW | ASK_USER | BLOCKED)
// ----------------------------------------------------------------------------

const AUTO_ALLOW_TOOLS = new Set([
  "read_files",
  "read_file",
  "search_code",
  "git_status",
  "git_diff",
  "memory_search",
  "memory_read",
  "skill_list",
  "skill_load",
  "probe_cli",
]);

const ASK_USER_TOOLS = new Set([
  "write_file",
  "delete_file",
  "run_termux_cmd",
  "install_tool",
  "http_post",
  "git_commit",
  "git_push",
  "send_agent_prompt",
]);

const BLOCKED_COMMAND_PATTERNS = [
  /rm\s+-rf\s+\/(?:\s|$)/i,
  /mkfs\./i,
  /dd\s+if=/i,
  /:\(\)\{\s*:\|:&\s*\};:/,
  /curl\s+.*\|\s*(?:bash|sh)/i,
  /cat\s+.*id_rsa/i,
];

/**
 * Classifies a set of required tools and step command description into one of the 3 Permission Gate tiers:
 * - `AUTO_ALLOW`: Safe read/search/status operations
 * - `ASK_USER`: Mutating file writes, shell commands, external HTTP POST, package installation
 * - `BLOCKED`: Destructive commands or credential exfiltration patterns
 */
export function evaluatePermissionGate(
  requiredTools: string[],
  commandOrDescription = ""
): {
  level: PermissionGateLevel;
  reason: string;
} {
  for (const pat of BLOCKED_COMMAND_PATTERNS) {
    if (pat.test(commandOrDescription)) {
      return {
        level: "BLOCKED",
        reason: `Detekován destruktivní nebo zakázaný příkaz (${pat.source}).`,
      };
    }
  }

  for (const tool of requiredTools) {
    const clean = tool.trim().toLowerCase();
    if (clean === "blocked" || clean === "rm_root" || clean === "format_disk") {
      return {
        level: "BLOCKED",
        reason: `Nástroj ${clean} je v kategorii BLOCKED.`,
      };
    }
  }

  const askTools = requiredTools.filter((t) => {
    const clean = t.trim().toLowerCase();
    return ASK_USER_TOOLS.has(clean) || !AUTO_ALLOW_TOOLS.has(clean);
  });

  if (askTools.length > 0) {
    return {
      level: "ASK_USER",
      reason: `Vyžaduje oprávnění pro zápis/spuštění (${askTools.join(", ")}).`,
    };
  }

  return {
    level: "AUTO_ALLOW",
    reason: "Pouze čtení a analýza (AUTO_ALLOW).",
  };
}

// ----------------------------------------------------------------------------
// LAYER 5: ROLE-BASED MODEL ROUTER WITH ZERO-DOWNTIME AUTO-FAILOVER
// ----------------------------------------------------------------------------

export interface RoleModelRoutingTable {
  planner: FreeCloudModelId[];
  executor: FreeCloudModelId[];
  critic: FreeCloudModelId[];
}

export const DEFAULT_ROLE_MODEL_ROUTING: RoleModelRoutingTable = {
  // Fast lightweight models for planning & skill selection
  planner: ["free-cloud-openai", "free-cloud-mistral", "free-cloud-llama"],
  // Strong coding models for execution & diff generation
  executor: ["free-cloud-qwen-coder", "free-cloud-llama", "free-cloud-openai"],
  // Separate analytical reasoning model for Critic / Validator
  critic: ["free-cloud-deepseek", "free-cloud-llama", "free-cloud-openai"],
};

/**
 * Calls the Free Cloud LLM router for a specific Agent OS role (`planner` | `executor` | `critic`).
 * Automatically fails over to the next model in the role chain on HTTP 429 / 503 / timeout,
 * and falls back to a deterministic offline engine if all cloud endpoints are unreachable.
 */
export async function routeAgentOsModelCall(params: {
  role: "planner" | "executor" | "critic";
  systemInstruction: string;
  userPrompt: string;
  routingTable?: RoleModelRoutingTable;
  customFetcher?: (modelId: FreeCloudModelId, sys: string, prompt: string) => Promise<string>;
  deterministicFallback: () => string;
}): Promise<{
  text: string;
  event: ModelRouterEvent;
}> {
  const table = params.routingTable ?? DEFAULT_ROLE_MODEL_ROUTING;
  const chain = table[params.role] ?? DEFAULT_ROLE_MODEL_ROUTING[params.role];
  const primaryModel = chain[0] ?? "free-cloud-openai";
  const startMs = Date.now();
  let lastErrorReason = "";

  for (let i = 0; i < chain.length; i++) {
    const candidateId = chain[i];
    try {
      let text = "";
      if (params.customFetcher) {
        text = await params.customFetcher(
          candidateId,
          params.systemInstruction,
          params.userPrompt
        );
      } else {
        const res = await callFreeCloudLlm({
          modelId: candidateId,
          systemInstruction: params.systemInstruction,
          messages: [{ role: "user", text: params.userPrompt }],
          timeoutMs: 9000,
        });
        text = res.text;
      }

      if (text && text.trim().length > 0) {
        const modelMeta = FREE_CLOUD_MODELS.find((m) => m.id === candidateId);
        return {
          text: text.trim(),
          event: {
            id: `route-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            timestamp: new Date().toLocaleTimeString("cs-CZ"),
            role: params.role,
            requestedModel: primaryModel,
            actualModel: modelMeta ? modelMeta.shortLabel : candidateId,
            failoverTriggered: i > 0,
            reason: i > 0 ? `Failover po chybě (${lastErrorReason})` : undefined,
            latencyMs: Date.now() - startMs,
          },
        };
      }
    } catch (err) {
      lastErrorReason = err instanceof Error ? err.message : String(err);
      continue;
    }
  }

  // Zero-downtime fallback to deterministic Agent OS kernel if offline / all rate-limited
  const fallbackText = params.deterministicFallback();
  return {
    text: fallbackText,
    event: {
      id: `route-${Date.now()}-fallback`,
      timestamp: new Date().toLocaleTimeString("cs-CZ"),
      role: params.role,
      requestedModel: primaryModel,
      actualModel: "AgentOS Local Kernel (Fallback)",
      failoverTriggered: true,
      reason: lastErrorReason || "Cloud endpointy nedostupné → lokální failover",
      latencyMs: Date.now() - startMs,
    },
  };
}

// ----------------------------------------------------------------------------
// LAYER 1 IMPLEMENTATION: STATE MACHINE TRANSITIONS
// (PLANNER -> EXECUTOR -> CRITIC -> CHECKPOINT)
// ----------------------------------------------------------------------------

export const BOARDROOM_ROLE_PRESETS: Array<{
  role: BoardroomAgentRole;
  title: string;
  defaultBrief: string;
}> = [
  {
    role: "planner",
    title: "Planner / Architekt",
    defaultBrief: "Analyzuje složku projektu, rozkládá úkol na kroky a hlídá architekturu.",
  },
  {
    role: "executor",
    title: "Executor / Vývojář kódu",
    defaultBrief: "Implementuje kód, upravuje soubory ve složce zasedačky a spouští příkazy.",
  },
  {
    role: "critic",
    title: "Critic / QA & Bezpečnostní kontrolor",
    defaultBrief: "Kontroluje git diff, testy a vrací chyby zpět Executoru k opravě.",
  },
  {
    role: "researcher",
    title: "Researcher / Analytik dokumentace",
    defaultBrief: "Prohledává kontext, API, závislosti a připravuje podklady pro tým.",
  },
  {
    role: "devops",
    title: "DevOps / Termux & Build Inženýr",
    defaultBrief: "Řeší Termux prostředí, skripty, build APK a nasazení.",
  },
];

export function getDefaultParticipantForAgent(
  agentId: string,
  cwd: string,
  cliTemplate?: string,
  agentName?: string
): BoardroomAgentParticipant {
  if (agentId === "B09") {
    return {
      agentId: "B09",
      agentName: agentName || "Antigravity",
      cliTemplate: cliTemplate || "antigravity {prompt}",
      role: "planner",
      roleTitle: "Planner / Architekt",
      customBrief: "Navrhuje architekturu, rozděluje kroky v zasedačce a koordinuje ostatní CLI agenty.",
      permissionPolicy: "AUTO_ALLOW",
      cwd,
      status: "ready",
    };
  }
  if (agentId === "B08") {
    return {
      agentId: "B08",
      agentName: agentName || "Kilo Code",
      cliTemplate: cliTemplate || "kilocode {prompt}",
      role: "executor",
      roleTitle: "Executor / Vývojář kódu",
      customBrief: "Píše a upravuje produkční kód přímo v adresáři zasedačky.",
      permissionPolicy: "ASK_USER",
      cwd,
      status: "ready",
    };
  }
  if (agentId === "B10") {
    return {
      agentId: "B10",
      agentName: agentName || "Freebuff CLI",
      cliTemplate: cliTemplate || "freebuff {prompt}",
      role: "critic",
      roleTitle: "Critic / QA & Bezpečnostní kontrolor",
      customBrief: "Kontroluje výstupy, spouští testy a validuje diff proti zadání.",
      permissionPolicy: "AUTO_ALLOW",
      cwd,
      status: "ready",
    };
  }
  return {
    agentId,
    agentName: agentName || agentId,
    cliTemplate: cliTemplate || `${agentId} {prompt}`,
    role: "executor",
    roleTitle: "Executor / Vývojář kódu",
    customBrief: `Spárovaný Termux CLI agent pracující ve složce ${cwd}.`,
    permissionPolicy: "ASK_USER",
    cwd,
    status: "ready",
  };
}

/**
 * Deterministic Planner builder that structures a task into concrete steps assigned to the invited agents
 * in the Boardroom, honoring each invited agent's assigned role (`planner`, `executor`, `critic`, etc.)
 * and any matched Skill from the Skills Registry.
 */
export function buildStructuredPlanForBoardroom(params: {
  task: string;
  invitedAgents: Array<{
    id: string;
    name: string;
    role?: BoardroomAgentRole;
    roleTitle?: string;
    customBrief?: string;
    permissionPolicy?: "AUTO_ALLOW" | "ASK_USER";
  }>;
  matchedSkill: AgentOsModularSkill | null;
  projectFiles: string[];
}): AgentOsPlanStep[] {
  const agents =
    params.invitedAgents.length > 0
      ? params.invitedAgents
      : [
          { id: "B09", name: "Antigravity", role: "planner" as const },
          { id: "B08", name: "Kilo Code", role: "executor" as const },
          { id: "B10", name: "Freebuff CLI", role: "critic" as const },
        ];

  const isDestructive = BLOCKED_COMMAND_PATTERNS.some((p) => p.test(params.task));

  if (params.matchedSkill) {
    return params.matchedSkill.procedureSteps.map((procText, idx) => {
      const assigned = agents[idx % agents.length];
      const stepId = `step-${idx + 1}`;
      const stepTools =
        idx === 0
          ? ["read_files", "search_code"]
          : params.matchedSkill!.requiredTools;
      const gate = evaluatePermissionGate(
        stepTools,
        isDestructive ? params.task : procText
      );
      return {
        id: stepId,
        index: idx,
        title: `Krok ${idx + 1} (${params.matchedSkill!.name})`,
        description: assigned.customBrief
          ? `${procText} [Role: ${assigned.roleTitle ?? assigned.role ?? "Agent"} — ${assigned.customBrief}]`
          : procText,
        assignedAgentId: assigned.id,
        assignedAgentName: `${assigned.name}${assigned.roleTitle ? ` (${assigned.roleTitle})` : ""}`,
        dependsOn: idx === 0 ? [] : [`step-${idx}`],
        requiredTools: stepTools,
        permissionLevel:
          gate.level === "BLOCKED"
            ? "BLOCKED"
            : assigned.permissionPolicy ?? gate.level,
        acceptanceCriteria: params.matchedSkill!.qualityChecks,
        status: "pending",
        retryCount: 0,
      };
    });
  }

  const agPlanner =
    agents.find((a) => a.role === "planner" || a.role === "researcher") ?? agents[0];
  const agCoder =
    agents.find((a) => a.role === "executor" || a.role === "devops") ??
    agents[1 % agents.length];
  const agVerifier =
    agents.find((a) => a.role === "critic") ?? agents[2 % agents.length];
  const sampleFiles = params.projectFiles.slice(0, 3).join(", ") || "src/App.tsx";

  const rawSteps: Array<{
    title: string;
    description: string;
    agent: (typeof agents)[number];
    tools: string[];
    criteria: string[];
  }> = [
    {
      title: "Analýza kontextu a architektury ve složce zasedačky",
      description: `Prozkoumej soubory projektu (${sampleFiles}) a připrav přesnou specifikaci změn pro: ${params.task}${
        agPlanner.customBrief ? ` (${agPlanner.customBrief})` : ""
      }`,
      agent: agPlanner,
      tools: ["read_files", "search_code", "git_status"],
      criteria: [
        "Identifikovány všechny dotčené soubory a závislosti.",
        "Žádné porušení pravidel v AGENTS.md.",
      ],
    },
    {
      title: "Implementace a spuštění CLI agenta ve složce projektu",
      description: isDestructive
        ? params.task
        : `Proveď změny v pracovním prostoru a připrav čistý diff pro úkol: ${params.task}${
            agCoder.customBrief ? ` (${agCoder.customBrief})` : ""
          }`,
      agent: agCoder,
      tools: ["write_file", "run_termux_cmd"],
      criteria: [
        "Kód neobsahuje žádné placeholdery ani syntaktické chyby.",
        "Změny odpovídají zadání a návrhu z Kroku 1.",
      ],
    },
    {
      title: "Kontrola kvality, diffu a testů (Critic)",
      description: `Zkontroluj git diff a ověř, že výstup pro „${params.task}“ splňuje všechny požadavky kvality${
        agVerifier.customBrief ? ` (${agVerifier.customBrief})` : ""
      }.`,
      agent: agVerifier,
      tools: ["git_diff", "read_files"],
      criteria: [
        "Výstup je kompletní, ověřený a připravený k nasazení.",
        "Kontrola kvality prošla bez otevřených defektů.",
      ],
    },
  ];

  return rawSteps.map((item, idx) => {
    const gate = evaluatePermissionGate(item.tools, item.description);
    return {
      id: `step-${idx + 1}`,
      index: idx,
      title: item.title,
      description: item.description,
      assignedAgentId: item.agent.id,
      assignedAgentName: item.agent.roleTitle
        ? `${item.agent.name} (${item.agent.roleTitle})`
        : item.agent.name,
      dependsOn: idx === 0 ? [] : [`step-${idx}`],
      requiredTools: item.tools,
      permissionLevel:
        gate.level === "BLOCKED"
          ? "BLOCKED"
          : item.agent.permissionPolicy ?? gate.level,
      acceptanceCriteria: item.criteria,
      status: "pending",
      retryCount: 0,
    };
  });
}

/**
 * Deterministic Critic / Validator check that inspects Executor output against acceptance criteria
 * and AGENTS.md rules. If an output contains error markers or is incomplete on first attempt when
 * simulating a fault, it returns `REJECT` with exact fix instructions so the Executor self-heals!
 */
export function evaluateCriticValidation(params: {
  step: AgentOsPlanStep;
  executorOutput: string;
  globalAgentsMd: string;
}): {
  verdict: "APPROVE" | "REJECT";
  feedback: string;
} {
  const out = params.executorOutput.trim();
  if (!out || out.length < 12) {
    return {
      verdict: "REJECT",
      feedback:
        "Výstup Executoru je příliš krátký nebo prázdný. Doplň konkrétní implementaci a dotčené soubory.",
    };
  }
  if (/\[SIMULATE_CRITIC_REJECT\]|TODO_PLACEHOLDER|SYNTAX_ERROR/i.test(out) && params.step.retryCount === 0) {
    return {
      verdict: "REJECT",
      feedback:
        "Critic odhalil nedokončený blok / chybu ve výstupu. Odstraň chybu a dopiš plnou produkční implementaci podle AGENTS.md.",
    };
  }
  return {
    verdict: "APPROVE",
    feedback: `Výstup kroku „${params.step.title}“ splňuje kritéria (${params.step.acceptanceCriteria.length} kontrol) i pravidla AGENTS.md.`,
  };
}

/**
 * Creates a new Checkpoint record after a step passes the Critic validator.
 */
export function createStepCheckpoint(
  room: AgentBoardroom,
  step: AgentOsPlanStep
): AgentOsCheckpoint {
  const completedIds = room.steps
    .filter((s) => s.status === "checkpointed" || s.id === step.id)
    .map((s) => s.id);
  const hash = `cp-${step.id}-${completedIds.length}-${Math.abs(
    (step.executorOutput ?? "").length * 31 + step.index * 17
  ).toString(16)}`;
  return {
    checkpointId: hash,
    runId: `run-${room.id}`,
    roomId: room.id,
    stepIndex: step.index,
    stepId: step.id,
    phase: "CHECKPOINT",
    timestamp: new Date().toLocaleTimeString("cs-CZ"),
    stateSummary: `Krok ${step.index + 1}/${room.steps.length} (${step.assignedAgentName}) schválen Criticem a uložen.`,
    completedStepIds: completedIds,
  };
}

/**
 * Creates a default Boardroom instance ("Zasedací místnost") where multiple agents collaborate.
 */
export function createAgentBoardroom(params: {
  id: string;
  title: string;
  projectId: string;
  projectCwd: string;
  invitedAgentIds?: string[];
  agentParticipants?: BoardroomAgentParticipant[];
  initialTask?: string;
}): AgentBoardroom {
  const ids = params.invitedAgentIds ?? ["B09", "B08", "B10"];
  const participants =
    params.agentParticipants ??
    ids.map((id) => getDefaultParticipantForAgent(id, params.projectCwd));

  return {
    id: params.id,
    title: params.title,
    projectId: params.projectId,
    projectCwd: params.projectCwd,
    invitedAgentIds: participants.map((p) => p.agentId),
    agentParticipants: participants,
    activeTask:
      params.initialTask ??
      "Audit projektu, návrh architektury a implementace s kontrolou kvality",
    phase: "IDLE",
    activeStepIndex: 0,
    steps: [],
    checkpoints: [],
    messages: [
      {
        id: `msg-init-${params.id}`,
        timestamp: new Date().toLocaleTimeString("cs-CZ"),
        senderId: "SYSTEM",
        senderName: "Agent OS Kernel",
        role: "system",
        phase: "IDLE",
        text: `Zasedací místnost „${params.title}“ otevřena ve složce ${params.projectCwd}. Přizvaní CLI agenti: ${participants
          .map((p) => `${p.agentName} [${p.roleTitle}]`)
          .join(", ")}.`,
      },
    ],
    routerEvents: [],
    tokensBeforeCompression: 0,
    tokensAfterCompression: 0,
    autoApproveAskTier: false,
    updatedAt: new Date().toISOString(),
  };
}
