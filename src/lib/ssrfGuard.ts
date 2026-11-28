/**
 * Server-only SSRF guard: the synchronous string checks in `isPublicHttpUrl`
 * stop literal localhost/private URLs, but a public hostname can resolve to
 * 127.0.0.1 or a LAN address (DNS rebinding). Resolve the host before the
 * server fetches it and reject any private answer.
 */
import { lookup } from "node:dns/promises";
import { isPublicHttpUrl } from "./vegaDynamicTools.ts";

function isPrivateIpv4(ip: string): boolean {
  const parts = ip.split(".").map(Number);
  if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) {
    return true;
  }
  const [a, b] = parts;
  if (a === 0 || a === 10 || a === 127) return true;
  if (a === 169 && b === 254) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT
  if (a === 192 && b === 0) return true; // 192.0.0.0/24 + 192.0.2.0/24 docs
  if (a === 198 && (b === 18 || b === 19)) return true; // benchmarking
  if (a === 198 && b === 51) return true; // TEST-NET-2
  if (a === 203 && b === 0) return true; // TEST-NET-3
  if (a >= 224) return true; // multicast + reserved + broadcast
  return false;
}

export function isPrivateAddress(address: string): boolean {
  const clean = address.trim().toLowerCase().replace(/^\[|\]$/g, "");
  if (!clean) return true;
  if (clean.includes(":")) {
    const mapped = clean.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
    if (mapped) return isPrivateIpv4(mapped[1]);
    if (clean === "::" || clean === "::1") return true;
    if (/^(fc|fd)/.test(clean)) return true; // unique local
    if (/^fe[89ab]/.test(clean)) return true; // link-local
    if (clean.startsWith("ff")) return true; // multicast
    return false;
  }
  return isPrivateIpv4(clean);
}

/**
 * True only for syntactically public HTTP(S) URLs whose DNS answers are all
 * public. Network/DNS failures return false (fail closed).
 */
export async function isPublicResolvedUrl(rawUrl: string): Promise<boolean> {
  if (!isPublicHttpUrl(rawUrl)) return false;
  let host: string;
  try {
    host = new URL(rawUrl).hostname.replace(/^\[|\]$/g, "");
  } catch {
    return false;
  }
  if (/^\d+\.\d+\.\d+\.\d+$/.test(host) || host.includes(":")) {
    return !isPrivateAddress(host);
  }
  try {
    const answers = await lookup(host, { all: true, verbatim: true });
    if (answers.length === 0) return false;
    return answers.every((answer) => !isPrivateAddress(answer.address));
  } catch {
    return false;
  }
}
