/**
 * Server-side guard for commands accepted by `/api/termux/exec`.
 *
 * This is a *defence in depth* layer, not a sandbox: the endpoint is meant for
 * the local Vega runtime, never for untrusted remote callers. The guard blocks
 * the classic foot-guns (recursive delete of the filesystem or the user home,
 * disk wipes, fork bombs) while still allowing ordinary project commands such
 * as `rm -rf ./dist` or `rm -rf node_modules`.
 */

export type CommandValidation = { ok: true } | { ok: false; reason: string };

export const MAX_TERMUX_COMMAND_LENGTH = 8000;

const HARD_BLOCK_PATTERNS: Array<{ pattern: RegExp; reason: string }> = [
  { pattern: /\bmkfs(\.[a-z0-9]+)?\b/i, reason: "Formátování filesystemu je zablokované." },
  { pattern: /\bdd\s+[^;&|]*\bof=\/dev\//i, reason: "Zápis na blokové zařízení je zablokovaný." },
  { pattern: /:\s*\(\s*\)\s*\{.*\};?\s*:/, reason: "Fork bomba je zablokovaná." },
  { pattern: /\b(shred|wipefs)\b[^;&|]*\s\/dev\//i, reason: "Mazání blokových zařízení je zablokované." },
  { pattern: />\s*\/dev\/(sd|mmcblk|block)/i, reason: "Přímý zápis do zařízení je zablokovaný." },
  { pattern: /\bchmod\s+-R\s+0?777\s+\/(\s|$)/i, reason: "Rekurzivní chmod na / je zablokovaný." },
  { pattern: /\bchown\s+-R\s+[^;&|]*\s+\/(\s|$)/i, reason: "Rekurzivní chown na / je zablokovaný." },
];

/** Paths that must never be the target of a recursive force delete. */
const PROTECTED_PATHS = new Set([
  "/",
  "/*",
  "~",
  "~/",
  "~/*",
  "$HOME",
  "$HOME/",
  "$HOME/*",
  "${HOME}",
  "${HOME}/",
  "${HOME}/*",
  "/data",
  "/data/*",
  "/sdcard",
  "/sdcard/*",
  "/storage",
  "/storage/*",
  "/system",
  "/system/*",
]);

function splitCommandSegments(command: string): string[] {
  return command
    .split(/&&|\|\||[;|\n]/)
    .map((part) => part.trim())
    .filter(Boolean);
}

function tokenize(segment: string): string[] {
  // Quotes are stripped for analysis only; we never execute this token list.
  return segment
    .replace(/["']/g, " ")
    .split(/\s+/)
    .map((token) => token.trim())
    .filter(Boolean);
}

function findRecursiveForceDeleteTargets(segment: string): string[] {
  const tokens = tokenize(segment);
  const targets: string[] = [];
  for (let i = 0; i < tokens.length; i += 1) {
    const token = tokens[i];
    if (token !== "rm" && token !== "/bin/rm" && token !== "/usr/bin/rm") continue;

    let recursive = false;
    let force = false;
    let endOfFlags = false;
    const candidates: string[] = [];

    for (let j = i + 1; j < tokens.length; j += 1) {
      const arg = tokens[j];
      if (!endOfFlags && arg === "--") {
        endOfFlags = true;
        continue;
      }
      if (!endOfFlags && arg.startsWith("--")) {
        if (arg === "--recursive") recursive = true;
        if (arg === "--force") force = true;
        continue;
      }
      if (!endOfFlags && arg.startsWith("-") && arg.length > 1) {
        if (arg.includes("r") || arg.includes("R")) recursive = true;
        if (arg.includes("f")) force = true;
        continue;
      }
      candidates.push(arg);
    }

    if (recursive && force) targets.push(...candidates);
  }
  return targets;
}

function isProtectedPath(target: string): boolean {
  const cleaned = target.replace(/\/+$/, "") || "/";
  if (PROTECTED_PATHS.has(target) || PROTECTED_PATHS.has(cleaned)) return true;
  // Home directory itself, with or without trailing slash.
  if (/^~\/?$/.test(cleaned) || /^\$HOME\/?$/.test(cleaned) || /^\$\{HOME\}\/?$/.test(cleaned)) {
    return true;
  }
  // Recursive delete of an absolute top-level directory (`/etc`, `/data`, ...)
  if (/^\/[A-Za-z0-9._-]+$/.test(cleaned)) return true;
  return false;
}

export function validateTermuxCommand(command: string): CommandValidation {
  const raw = command.trim();
  if (!raw) return { ok: false, reason: "Prázdný příkaz." };
  if (raw.length > MAX_TERMUX_COMMAND_LENGTH) {
    return {
      ok: false,
      reason: `Příkaz je příliš dlouhý (${raw.length} znaků, limit ${MAX_TERMUX_COMMAND_LENGTH}).`,
    };
  }
  if (raw.includes("\0")) return { ok: false, reason: "Příkaz obsahuje NUL byte." };

  for (const { pattern, reason } of HARD_BLOCK_PATTERNS) {
    if (pattern.test(raw)) return { ok: false, reason };
  }

  for (const segment of splitCommandSegments(raw)) {
    for (const target of findRecursiveForceDeleteTargets(segment)) {
      // `rm -rf $(echo ~)` would expand to $HOME after this guard has looked at
      // the text, so any dynamic target of a recursive delete is refused.
      if (/[$`]|\(/.test(target)) {
        return {
          ok: false,
          reason: `Rekurzivní smazání s dynamickou cestou (${target}) je zablokované.`,
        };
      }
      if (isProtectedPath(target)) {
        return {
          ok: false,
          reason: `Rekurzivní smazání chráněné cesty (${target}) je zablokované.`,
        };
      }
    }
  }

  return { ok: true };
}

const DENIED_ENV_VARS = new Set([
  "HOME",
  "PATH",
  "PWD",
  "OLDPWD",
  "SHELL",
  "USER",
  "LOGNAME",
  "TERM",
  "TMPDIR",
  "AGENT_HOME",
  "GEMINI_API_KEY",
  "VEGA_API_TOKEN",
  "ANDROID_KEYSTORE_PASSWORD",
  "ANDROID_KEY_ALIAS",
  "ANDROID_STORE_PASSWORD",
]);

const CREDENTIAL_ENV_NAME =
  /^[A-Z][A-Z0-9_]{2,63}_(KEY|TOKEN|SECRET|PASSWORD|PAT|CREDENTIALS|API_KEY)$/;

/**
 * `/api/assistant/fetch-proxy` may forward *a* credential from the server env,
 * but only one whose name looks like a per-service credential. Anything else
 * (HOME, PATH, keystore passwords, ...) is refused.
 */
export function isAllowedAuthEnvVar(name: string): boolean {
  const clean = name.trim();
  if (!clean) return false;
  if (DENIED_ENV_VARS.has(clean)) return false;
  if (clean.startsWith("VEGA_") || clean.startsWith("ANDROID_")) return false;
  return CREDENTIAL_ENV_NAME.test(clean);
}
