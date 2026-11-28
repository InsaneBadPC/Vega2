import type { MarkdownMemoryStore } from "./markdownStore.ts";
import { sanitizeSlug } from "./markdownStore.ts";
import type { SqliteMemoryIndex } from "./sqliteIndex.ts";
import type {
  EpisodeRecord,
  SkillPermissionManifest,
  SkillRecord,
  SkillWithStats,
} from "./types.ts";

export const PROBATION_TO_ACTIVE_SUCCESSES = 3;
export const AUTO_DISABLE_FAILURE_THRESHOLD = 3;
export const PATTERN_MIN_STEPS = 4;
export const PATTERN_MIN_REPEATS = 3;

export type DetectedSkillPattern = {
  reason: "long_successful_session" | "repeated_tool_sequence";
  sequenceKey: string;
  tools: string[];
  occurrences: number;
  samplePrompts: string[];
};

/**
 * Deterministic pattern detector scanning recent episodes for:
 *  - a session with >= N successful tool steps, OR
 *  - a repeated tool sequence occurring >= 3 times.
 */
export function detectReusablePatterns(
  episodes: EpisodeRecord[],
  opts?: { minSteps?: number; minRepeats?: number }
): DetectedSkillPattern[] {
  const minSteps = opts?.minSteps ?? PATTERN_MIN_STEPS;
  const minRepeats = opts?.minRepeats ?? PATTERN_MIN_REPEATS;
  const patterns: DetectedSkillPattern[] = [];

  const seqCounts = new Map<string, { tools: string[]; prompts: string[] }>();
  const sessionSteps = new Map<string, { tools: string[]; prompts: string[] }>();

  for (const ep of episodes) {
    if (ep.outcome !== "success") continue;
    const tools = ep.toolsUsed.filter(Boolean);
    if (tools.length === 0) continue;

    // Track repeated tool sequences across episodes
    const seqKey = tools.join(" -> ");
    const entry = seqCounts.get(seqKey) ?? { tools, prompts: [] };
    entry.prompts.push(ep.userPrompt);
    seqCounts.set(seqKey, entry);

    // Track cumulative successful steps per session
    const sess = sessionSteps.get(ep.sessionId) ?? { tools: [], prompts: [] };
    sess.tools.push(...tools);
    sess.prompts.push(ep.userPrompt);
    sessionSteps.set(ep.sessionId, sess);
  }

  for (const [sequenceKey, data] of seqCounts.entries()) {
    if (data.prompts.length >= minRepeats) {
      patterns.push({
        reason: "repeated_tool_sequence",
        sequenceKey,
        tools: data.tools,
        occurrences: data.prompts.length,
        samplePrompts: data.prompts.slice(0, 4),
      });
    }
  }

  for (const [sessionId, data] of sessionSteps.entries()) {
    if (data.tools.length >= minSteps) {
      const uniqueTools = Array.from(new Set(data.tools));
      patterns.push({
        reason: "long_successful_session",
        sequenceKey: `${sessionId}:${uniqueTools.join("->")}`,
        tools: uniqueTools,
        occurrences: data.tools.length,
        samplePrompts: data.prompts.slice(0, 4),
      });
    }
  }

  return patterns;
}

/**
 * Proposes a new draft skill (or text-only probation skill).
 * Scripted skills are STRICTLY forced into 'draft' and require explicit user approval.
 */
export function proposeSkillDraft(
  store: MarkdownMemoryStore,
  index: SqliteMemoryIndex,
  params: {
    name: string;
    title: string;
    description: string;
    triggers: string[];
    body: string;
    permissions?: SkillPermissionManifest;
    scripts?: Record<string, string>;
    autoProbationIfTextOnly?: boolean;
  }
): SkillRecord {
  const hasScripts = Boolean(params.scripts && Object.keys(params.scripts).length > 0);
  const now = new Date().toISOString();
  const safeName = sanitizeSlug(params.name, `skill-${Date.now().toString(36)}`);
  const initialStatus = hasScripts
    ? "draft"
    : params.autoProbationIfTextOnly
      ? "probation"
      : "draft";

  const written = store.writeSkill(
    {
      name: safeName,
      title: params.title.trim(),
      description: params.description.trim(),
      triggers: params.triggers.map((t) => t.trim().toLowerCase()).filter(Boolean),
      status: initialStatus,
      hasScripts,
      scriptPaths: [],
      scriptHash: null,
      approvedScriptHash: null,
      approvedAt: null,
      permissions: params.permissions ?? {},
      body: params.body.trim(),
      createdAt: now,
      updatedAt: now,
    },
    params.scripts
  );

  index.upsertSkill(written);
  return written;
}

/**
 * Generates a draft SKILL.md directly from a detected episode pattern.
 */
export function curateSkillFromPattern(
  store: MarkdownMemoryStore,
  index: SqliteMemoryIndex,
  pattern: DetectedSkillPattern
): SkillRecord {
  const baseName = sanitizeSlug(`auto-${pattern.tools.slice(0, 3).join("-")}`, "auto-workflow");
  const title = `Automatický postup: ${pattern.tools.slice(0, 3).join(" → ")}`;
  const description =
    pattern.reason === "repeated_tool_sequence"
      ? `Opakovaná úspěšná sekvence nástrojů (${pattern.occurrences}×): ${pattern.tools.join(", ")}.`
      : `Vícekrokový úspěšný postup (${pattern.occurrences} kroků): ${pattern.tools.join(", ")}.`;

  const body = [
    `# ${title}`,
    "",
    "## Kdy použít",
    ...pattern.samplePrompts.map((p) => `- ${p}`),
    "",
    "## Doporučený sled nástrojů",
    ...pattern.tools.map((t, idx) => `${idx + 1}. Zavolej \`${t}\``),
  ].join("\n");

  return proposeSkillDraft(store, index, {
    name: baseName,
    title,
    description,
    triggers: [...pattern.tools, "workflow", "postup"],
    body,
    permissions: { exec: pattern.tools },
    autoProbationIfTextOnly: true,
  });
}

/**
 * Explicit Security Gate for scripted skills:
 * - Blocks execution if hasScripts && (!approvedScriptHash || approvedScriptHash !== liveDiskHash)
 * - Changing ANY script byte on disk immediately invalidates prior approval and requires re-approval!
 */
export function verifySkillExecutionGate(
  store: MarkdownMemoryStore,
  index: SqliteMemoryIndex,
  skillName: string
): {
  allowed: boolean;
  skill: SkillRecord | null;
  reason?: string;
  currentScriptHash?: string | null;
} {
  // Always re-read live disk hash to detect tampering / script edits!
  const diskSkills = store.readAllSkills();
  const live = diskSkills.find((s) => s.name === skillName) ?? null;
  if (!live) {
    return { allowed: false, skill: null, reason: `Skill '${skillName}' neexistuje.` };
  }

  // Sync live status & hash back into SQLite index
  index.upsertSkill(live);

  if (live.status === "disabled") {
    return { allowed: false, skill: live, reason: "Skill je zakázán (disabled)." };
  }

  if (live.hasScripts) {
    if (!live.approvedScriptHash) {
      return {
        allowed: false,
        skill: live,
        currentScriptHash: live.scriptHash,
        reason: "Skriptovaný skill vyžaduje explicitní schválení uživatele (manifest oprávnění + SHA-256 hash).",
      };
    }
    if (live.approvedScriptHash !== live.scriptHash) {
      // Invalidate active status on hash mismatch
      const downgraded = store.writeSkill({
        ...live,
        status: "draft",
        updatedAt: new Date().toISOString(),
      });
      index.upsertSkill(downgraded);
      return {
        allowed: false,
        skill: downgraded,
        currentScriptHash: live.scriptHash,
        reason: "Obsah skriptu se změnil (nesouhlasí SHA-256 hash) — je nutné znovu schválit!",
      };
    }
  }

  if (live.status === "draft") {
    return {
      allowed: false,
      skill: live,
      currentScriptHash: live.scriptHash,
      reason: "Skill je ve stavu 'draft' a čeká na schválení.",
    };
  }

  return { allowed: true, skill: live, currentScriptHash: live.scriptHash };
}

/**
 * Approves a skill (including pinning the current live SHA-256 script hash for scripted skills).
 */
export function approveSkill(
  store: MarkdownMemoryStore,
  index: SqliteMemoryIndex,
  skillName: string
): SkillRecord {
  const live = store.readAllSkills().find((s) => s.name === skillName);
  if (!live) {
    throw new Error(`Skill '${skillName}' nenalezen.`);
  }
  const now = new Date().toISOString();
  const updated = store.writeSkill({
    ...live,
    status: "active",
    approvedScriptHash: live.hasScripts ? live.scriptHash : null,
    approvedAt: now,
    updatedAt: now,
  });
  index.upsertSkill(updated);
  return updated;
}

export function setSkillStatus(
  store: MarkdownMemoryStore,
  index: SqliteMemoryIndex,
  skillName: string,
  status: "draft" | "probation" | "active" | "disabled"
): SkillRecord {
  const live = store.readAllSkills().find((s) => s.name === skillName);
  if (!live) {
    throw new Error(`Skill '${skillName}' nenalezen.`);
  }
  if (
    live.hasScripts &&
    (status === "active" || status === "probation") &&
    live.approvedScriptHash !== live.scriptHash
  ) {
    throw new Error(
      "Skriptovaný skill nelze aktivovat bez explicitního schválení aktuálního SHA-256 hashe."
    );
  }
  const updated = store.writeSkill({
    ...live,
    status,
    updatedAt: new Date().toISOString(),
  });
  index.upsertSkill(updated);
  return updated;
}

/**
 * Records skill execution outcome per model and automatically manages text-only lifecycle:
 *  - probation -> active after PROBATION_TO_ACTIVE_SUCCESSES successes
 *  - probation/active -> disabled after AUTO_DISABLE_FAILURE_THRESHOLD consecutive/net failures
 */
export function recordSkillUsageAndEvaluateLifecycle(
  store: MarkdownMemoryStore,
  index: SqliteMemoryIndex,
  skillName: string,
  modelId: string,
  success: boolean
): SkillRecord | null {
  index.recordSkillOutcome(skillName, modelId, success);
  const live = store.readAllSkills().find((s) => s.name === skillName);
  if (!live) return null;

  const stats = index.listAllSkillStats().filter((s) => s.skillName === skillName);
  const totalSuccess = stats.reduce((sum, s) => sum + s.successCount, 0);
  const totalFailure = stats.reduce((sum, s) => sum + s.failureCount, 0);

  // Text-only automatic promotion from probation -> active
  if (!live.hasScripts && live.status === "probation" && totalSuccess >= PROBATION_TO_ACTIVE_SUCCESSES) {
    const promoted = store.writeSkill({
      ...live,
      status: "active",
      updatedAt: new Date().toISOString(),
    });
    index.upsertSkill(promoted);
    return promoted;
  }

  // Automatic disable on repeated failures
  if (
    (live.status === "probation" || live.status === "active") &&
    totalFailure >= AUTO_DISABLE_FAILURE_THRESHOLD &&
    totalFailure > totalSuccess
  ) {
    const disabled = store.writeSkill({
      ...live,
      status: "disabled",
      updatedAt: new Date().toISOString(),
    });
    index.upsertSkill(disabled);
    return disabled;
  }

  return live;
}

export function listSkillsWithStats(
  store: MarkdownMemoryStore,
  index: SqliteMemoryIndex
): SkillWithStats[] {
  const skills = store.readAllSkills();
  for (const s of skills) index.upsertSkill(s);
  const allStats = index.listAllSkillStats();

  return skills.map((skill) => {
    const byModel = allStats.filter((st) => st.skillName === skill.name);
    const totalSuccesses = byModel.reduce((a, b) => a + b.successCount, 0);
    const totalFailures = byModel.reduce((a, b) => a + b.failureCount, 0);
    const total = totalSuccesses + totalFailures;
    const successRate = total > 0 ? Math.round((totalSuccesses / total) * 100) / 100 : 1;

    let requiresApproval = false;
    let approvalReason: string | undefined;
    if (skill.hasScripts && skill.approvedScriptHash !== skill.scriptHash) {
      requiresApproval = true;
      approvalReason = skill.approvedScriptHash
        ? "Skript byl upraven (změněn SHA-256 hash) — vyžaduje nové schválení"
        : "Skriptovaný skill čeká na první schválení uživatele";
    } else if (skill.status === "draft") {
      requiresApproval = true;
      approvalReason = "Návrh skillu (draft) čeká na schválení";
    }

    return {
      ...skill,
      totalSuccesses,
      totalFailures,
      successRate,
      requiresApproval,
      approvalReason,
      byModel,
    };
  });
}
