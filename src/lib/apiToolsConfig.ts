import { interpolateTemplate, isPublicHttpUrl, sanitizeToolName } from "./vegaDynamicTools.ts";

export type ApiHttpMethod = "GET" | "POST" | "PUT" | "DELETE";

export type ApiToolProfile = {
  id: string;
  name: string; // snake_case tool identifier exposed to Vega
  title: string;
  description: string;
  baseUrl: string;
  pathTemplate: string; // e.g. /repos/{{owner}}/{{repo}}/releases/latest
  method: ApiHttpMethod;
  headers: Record<string, string>;
  /**
   * Optional server-side environment variable name holding a secret token (e.g. GITHUB_TOKEN).
   * Raw secrets are NEVER stored in browser config or memory.
   */
  authEnvVar?: string;
  authHeaderName?: string; // e.g. Authorization
  authPrefix?: string; // e.g. Bearer
  timeoutMs: number;
  enabled: boolean;
  updatedAt: string;
};

export const STORAGE_KEY_API_TOOLS = "insane-vr-api-tools-v1";

const VALID_METHODS = new Set<ApiHttpMethod>(["GET", "POST", "PUT", "DELETE"]);

export const DEFAULT_API_TOOLS: ApiToolProfile[] = [
  {
    id: "api-github-releases",
    name: "github_latest_release",
    title: "GitHub Releases API",
    description: "Získá nejnovější release a verzi APK z libovolného GitHub repozitáře.",
    baseUrl: "https://api.github.com",
    pathTemplate: "/repos/{{owner}}/{{repo}}/releases/latest",
    method: "GET",
    headers: { Accept: "application/vnd.github+json" },
    authEnvVar: "GITHUB_TOKEN",
    authHeaderName: "Authorization",
    authPrefix: "Bearer",
    timeoutMs: 8000,
    enabled: true,
    updatedAt: "2026-01-01T00:00:00.000Z",
  },
  {
    id: "api-fx-rates",
    name: "currency_rates_api",
    title: "Kurzy měn (Frankfurter)",
    description: "Živé převodní kurzy měn (EUR, CZK, USD) bez potřeby API klíče.",
    baseUrl: "https://api.frankfurter.app",
    pathTemplate: "/latest?from={{from}}&to={{to}}",
    method: "GET",
    headers: { Accept: "application/json" },
    timeoutMs: 6000,
    enabled: true,
    updatedAt: "2026-01-01T00:00:00.000Z",
  },
];

export function sanitizeEnvVarName(raw?: string): string | undefined {
  if (!raw) return undefined;
  const trimmed = raw.trim().toUpperCase();
  if (!trimmed) return undefined;
  if (trimmed === "GEMINI_API_KEY") return undefined;
  if (!/^[A-Z][A-Z0-9_]{1,48}$/.test(trimmed)) return undefined;
  return trimmed;
}

export function normalizeApiToolProfile(
  input: Partial<ApiToolProfile>
): ApiToolProfile | null {
  const baseUrlRaw = String(input.baseUrl ?? "").trim().replace(/\/+$/, "");
  if (!baseUrlRaw) return null;
  const normalizedBase = baseUrlRaw.includes("://") ? baseUrlRaw : `https://${baseUrlRaw}`;
  if (!isPublicHttpUrl(normalizedBase)) return null;

  const title = String(input.title ?? input.name ?? "").trim().slice(0, 64);
  const name = sanitizeToolName(input.name || title);
  if (!name) return null;

  const pathTemplateRaw = String(input.pathTemplate ?? "").trim();
  const pathTemplate = pathTemplateRaw
    ? pathTemplateRaw.startsWith("/") || pathTemplateRaw.startsWith("?")
      ? pathTemplateRaw
      : `/${pathTemplateRaw}`
    : "";

  const method = input.method && VALID_METHODS.has(input.method) ? input.method : "GET";
  const timeoutRaw = Number(input.timeoutMs ?? 8000);
  const timeoutMs = Number.isFinite(timeoutRaw)
    ? Math.min(20000, Math.max(1500, Math.round(timeoutRaw)))
    : 8000;

  const cleanHeaders: Record<string, string> = {};
  if (input.headers && typeof input.headers === "object") {
    for (const [k, v] of Object.entries(input.headers)) {
      const key = k.trim();
      const val = String(v ?? "").trim();
      if (!key || !val) continue;
      // Guard: never persist raw Authorization or API-key headers in browser storage (use authEnvVar instead)
      if (/^(authorization|x-api-key|api-key)$/i.test(key)) {
        continue;
      }
      cleanHeaders[key] = val.slice(0, 200);
    }
  }

  return {
    id: input.id?.trim() || `api-${name}`,
    name,
    title: title || name,
    description:
      String(input.description ?? "").trim().slice(0, 220) ||
      `Konfigurovatelný API nástroj ${title || name}`,
    baseUrl: normalizedBase,
    pathTemplate,
    method,
    headers: cleanHeaders,
    authEnvVar: sanitizeEnvVarName(input.authEnvVar),
    authHeaderName: input.authHeaderName?.trim() || undefined,
    authPrefix: input.authPrefix?.trim() || undefined,
    timeoutMs,
    enabled: input.enabled !== false,
    updatedAt: input.updatedAt ?? new Date().toISOString(),
  };
}

export function resolveApiToolUrl(
  profile: ApiToolProfile,
  args: Record<string, string> = {}
): string | null {
  const pathResolved = interpolateTemplate(profile.pathTemplate, args, "url");
  const full = `${profile.baseUrl}${pathResolved}`;
  return isPublicHttpUrl(full) ? full : null;
}

export function loadApiTools(): ApiToolProfile[] {
  if (typeof localStorage === "undefined") return [...DEFAULT_API_TOOLS];
  try {
    const raw = localStorage.getItem(STORAGE_KEY_API_TOOLS);
    if (!raw) return [...DEFAULT_API_TOOLS];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [...DEFAULT_API_TOOLS];
    const valid = parsed
      .map((item) => normalizeApiToolProfile(item as Partial<ApiToolProfile>))
      .filter((x): x is ApiToolProfile => Boolean(x));
    return valid.length > 0 ? valid : [...DEFAULT_API_TOOLS];
  } catch {
    return [...DEFAULT_API_TOOLS];
  }
}

export function saveApiTools(tools: ApiToolProfile[]): void {
  if (typeof localStorage === "undefined") return;
  try {
    localStorage.setItem(STORAGE_KEY_API_TOOLS, JSON.stringify(tools.slice(0, 30)));
  } catch {
    /* ignore */
  }
}

export function upsertApiTool(
  tools: ApiToolProfile[],
  incoming: Partial<ApiToolProfile>
): { next: ApiToolProfile[]; saved: ApiToolProfile | null } {
  const normalized = normalizeApiToolProfile(incoming);
  if (!normalized) return { next: tools, saved: null };
  const idx = tools.findIndex((t) => t.id === normalized.id || t.name === normalized.name);
  if (idx >= 0) {
    const copy = [...tools];
    copy[idx] = normalized;
    return { next: copy, saved: normalized };
  }
  return { next: [normalized, ...tools], saved: normalized };
}
