import { randomBytes, timingSafeEqual } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";

export const API_TOKEN_FILE_NAME = "api-token";
export const API_TOKEN_HEADER = "x-vega-token";

export type ApiTokenSource = "env" | "file" | "generated";

export type LoadedApiToken = {
  token: string;
  source: ApiTokenSource;
  path: string;
};

/**
 * True for loopback addresses only. Unix sockets and missing values are treated
 * as local because the request never crossed the network.
 */
export function isLoopbackAddress(ip: string | undefined): boolean {
  if (!ip) return true;
  const clean = ip.trim().toLowerCase();
  if (clean === "::1" || clean === "localhost" || clean.startsWith("/")) return true;
  if (clean.startsWith("::ffff:")) return isLoopbackAddress(clean.slice("::ffff:".length));
  if (/^127\./.test(clean)) return true;
  return false;
}

export function safeCompare(a: string, b: string): boolean {
  const left = Buffer.from(a, "utf8");
  const right = Buffer.from(b, "utf8");
  if (left.length !== right.length || left.length === 0) return false;
  return timingSafeEqual(left, right);
}

export function extractRequestToken(input: {
  headerToken?: string | undefined;
  authorization?: string | undefined;
  queryToken?: string | undefined;
}): string {
  const header = (input.headerToken ?? "").trim();
  if (header) return header;
  const auth = (input.authorization ?? "").trim();
  const match = auth.match(/^Bearer\s+(.+)$/i);
  if (match) return match[1].trim();
  return (input.queryToken ?? "").trim();
}

export type AuthorizationDecision =
  | { allowed: true; reason: "loopback" | "token" }
  | { allowed: false; reason: "remote_requires_token" | "invalid_token" | "no_token_configured" };

/**
 * Loopback is always allowed. Remote callers must present a token that matches
 * the configured one.
 */
export function authorizeRequest(input: {
  clientIp: string | undefined;
  configuredToken: string;
  presentedToken: string;
}): AuthorizationDecision {
  if (isLoopbackAddress(input.clientIp)) return { allowed: true, reason: "loopback" };
  if (!input.configuredToken) return { allowed: false, reason: "no_token_configured" };
  if (safeCompare(input.presentedToken, input.configuredToken)) {
    return { allowed: true, reason: "token" };
  }
  return { allowed: false, reason: "invalid_token" };
}

/**
 * Reads the API token from `VEGA_API_TOKEN`, or from `$AGENT_HOME/api-token`.
 * When neither exists a fresh token is generated and persisted with 0600 so the
 * server keeps the same secret across restarts.
 */
export async function loadApiToken(agentHome: string): Promise<LoadedApiToken> {
  const envToken = (process.env.VEGA_API_TOKEN ?? "").trim();
  const tokenPath = path.join(agentHome, API_TOKEN_FILE_NAME);

  if (envToken) {
    return { token: envToken, source: "env", path: tokenPath };
  }

  try {
    const existing = (await fs.readFile(tokenPath, "utf8")).trim();
    if (existing.length >= 16) {
      return { token: existing, source: "file", path: tokenPath };
    }
  } catch {
    /* missing or unreadable -> generate */
  }

  const generated = randomBytes(24).toString("base64url");
  await fs.mkdir(agentHome, { recursive: true });
  await fs.writeFile(tokenPath, `${generated}\n`, { mode: 0o600 });
  try {
    await fs.chmod(tokenPath, 0o600);
  } catch {
    /* best effort on filesystems without POSIX modes */
  }
  return { token: generated, source: "generated", path: tokenPath };
}
