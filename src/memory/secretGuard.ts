import crypto from "node:crypto";
import type { MemoryCandidate, MemoryScope, MemoryType } from "./types.ts";

export type SecretScanResult = {
  hasSecret: boolean;
  reasons: string[];
};

const SECRET_PATTERNS: Array<{ label: string; regex: RegExp }> = [
  { label: "Google/Gemini API key", regex: /\bAIza[0-9A-Za-z\-_]{24,}\b/ },
  { label: "OpenAI/Anthropic secret key", regex: /\bsk-(?:proj-|ant-)?[0-9A-Za-z\-_]{20,}\b/ },
  { label: "GitHub token", regex: /\b(?:ghp|gho|ghu|ghs|ghr)_[0-9A-Za-z]{20,}\b/ },
  { label: "GitHub fine-grained PAT", regex: /\bgithub_pat_[0-9A-Za-z_]{25,}\b/ },
  { label: "AWS access key", regex: /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/ },
  { label: "Slack token", regex: /\bxox[baprs]-[0-9A-Za-z-]{16,}\b/ },
  { label: "Stripe live/test key", regex: /\b(?:sk|rk)_(?:live|test)_[0-9A-Za-z]{16,}\b/ },
  { label: "Bearer/JWT token", regex: /\bBearer\s+[A-Za-z0-9\-._~+/]{16,}=*/i },
  {
    label: "JWT compact token",
    regex: /\beyJ[A-Za-z0-9_-]{8,}\.eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b/,
  },
  { label: "Private cryptographic key", regex: /-----BEGIN (?:RSA |EC |OPENSSH |DSA |PGP )?PRIVATE KEY-----/ },
  {
    label: "Hardcoded credential assignment",
    regex: /\b(?:api[_-]?key|secret[_-]?key|access[_-]?token|refresh[_-]?token|password|passwd|pwd|heslo|token)\s*[:=]\s*["']?[A-Za-z0-9!@#$%^&*_\-./+]{8,}["']?/i,
  },
];

const EPHEMERAL_PATTERNS: RegExp[] = [
  /^(?:ahoj|cau|čau|nazdar|dobrý den|dobry den|díky|diky|děkuji|dekuji|ok|super|jasně|jasne|fajn)[!.\s]*$/i,
  /\b(?:kolik je hodin|aktuální čas|aktualni cas|dnes je|právě teď|prave ted)\b/i,
  /^(?:přepni|prepni|otevři|otevri|zavři|zavri)\s+(?:do|na|panel|okno)/i,
];

const VALID_TYPES = new Set<MemoryType>([
  "fact",
  "preference",
  "decision",
  "architecture",
  "constraint",
  "summary",
]);

const VALID_SCOPES = new Set<MemoryScope>(["global", "project", "agent"]);

/**
 * Deterministically detects API keys, tokens, private keys, and raw passwords.
 * Must run BEFORE any candidate is written to Markdown memory or logs.
 */
export function scanForSecrets(text: string): SecretScanResult {
  const reasons: string[] = [];
  for (const rule of SECRET_PATTERNS) {
    if (rule.regex.test(text)) {
      reasons.push(rule.label);
    }
  }
  return { hasSecret: reasons.length > 0, reasons };
}

/**
 * Redacts any detected secrets before storing raw episode previews or logs.
 */
export function redactSecrets(text: string): string {
  let out = text;
  for (const rule of SECRET_PATTERNS) {
    out = out.replace(new RegExp(rule.regex.source, `${rule.regex.flags.includes("i") ? "i" : ""}g`), "[REDACTED_SECRET]");
  }
  return out;
}

/**
 * Rejects greetings, one-off transient UI commands, and very short noise.
 */
export function isEphemeralText(text: string): boolean {
  const trimmed = text.trim();
  if (trimmed.length < 14) return true;
  return EPHEMERAL_PATTERNS.some((re) => re.test(trimmed));
}

export function computeContentHash(text: string): string {
  const normalized = text
    .normalize("NFKC")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
  return crypto.createHash("sha256").update(normalized).digest("hex");
}

export type CandidateValidationResult =
  | { ok: true; candidate: MemoryCandidate }
  | { ok: false; reason: "invalid_schema" | "secret_detected" | "ephemeral" | "low_confidence"; detail: string };

/**
 * Validates raw JSON candidate returned by the background extractor role.
 */
export function validateMemoryCandidate(raw: unknown): CandidateValidationResult {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return { ok: false, reason: "invalid_schema", detail: "Candidate must be a JSON object" };
  }
  const obj = raw as Record<string, unknown>;
  const type = String(obj.type ?? "").trim().toLowerCase() as MemoryType;
  const scope = String(obj.scope ?? "global").trim().toLowerCase() as MemoryScope;
  const text = typeof obj.text === "string" ? obj.text.trim() : "";
  const source = typeof obj.source === "string" && obj.source.trim() ? obj.source.trim() : "conversation";
  const confidence = typeof obj.confidence === "number" ? obj.confidence : Number(obj.confidence);

  if (!VALID_TYPES.has(type)) {
    return { ok: false, reason: "invalid_schema", detail: `Invalid memory type: ${type}` };
  }
  if (!VALID_SCOPES.has(scope)) {
    return { ok: false, reason: "invalid_schema", detail: `Invalid scope: ${scope}` };
  }
  if (!text || text.length > 900) {
    return { ok: false, reason: "invalid_schema", detail: "Text is empty or exceeds 900 chars" };
  }
  if (!Number.isFinite(confidence) || confidence < 0 || confidence > 1) {
    return { ok: false, reason: "invalid_schema", detail: "Confidence must be between 0 and 1" };
  }
  if (confidence < 0.55) {
    return { ok: false, reason: "low_confidence", detail: `Confidence ${confidence} below threshold 0.55` };
  }

  const secretCheck = scanForSecrets(`${obj.title ?? ""}\n${text}`);
  if (secretCheck.hasSecret) {
    return {
      ok: false,
      reason: "secret_detected",
      detail: `Blocked secret: ${secretCheck.reasons.join(", ")}`,
    };
  }

  if (isEphemeralText(text)) {
    return { ok: false, reason: "ephemeral", detail: "Rejected ephemeral/short chatter" };
  }

  const tags = Array.isArray(obj.tags)
    ? obj.tags
        .map((t) => String(t).trim().toLowerCase())
        .filter((t) => t.length > 0 && t.length <= 32)
        .slice(0, 8)
    : [];

  const title =
    typeof obj.title === "string" && obj.title.trim()
      ? obj.title.trim().slice(0, 90)
      : text.slice(0, 64);

  return {
    ok: true,
    candidate: {
      type,
      scope,
      scopeKey: typeof obj.scopeKey === "string" && obj.scopeKey.trim() ? obj.scopeKey.trim() : undefined,
      title,
      text,
      tags,
      source: source.slice(0, 80),
      confidence: Math.round(confidence * 100) / 100,
      pinned: obj.pinned === true,
    },
  };
}
