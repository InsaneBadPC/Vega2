/**
 * Backend used by the packaged APK when the user has not saved a custom URL.
 * The Vega backend normally runs inside Termux on the same device, so this
 * defaults to the phone-local loopback server. Change it in Nastavení → Systém
 * (or at build time with the ASSISTANT_BACKEND_URL repository variable).
 */
export const DEFAULT_APK_BACKEND_URL = "http://127.0.0.1:3000";

export const ASSISTANT_BACKEND_STORAGE_KEY = "insane_vr_assistant_backend_url";

export type AssistantBackendHealth = {
  ok: boolean;
  provider?: string;
  hasGeminiKey: boolean;
  models?: {
    chat?: string;
    tts?: string;
    transcribe?: string;
  };
  toolsCount?: number;
  baseUrl: string;
  latencyMs: number;
  error?: string;
};

export type ResolveBaseUrlOptions = {
  customUrl?: string | null;
  envBackendUrl?: string | null;
  isNativeApp?: boolean;
  protocol?: string;
};

/**
 * Normalizes a backend server URL (accepts https://..., http://..., or bare hostname).
 * Returns empty string for empty input or null if the URL is syntactically invalid.
 */
export function normalizeBackendUrl(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return "";

  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(trimmed) && !/^https?:\/\//i.test(trimmed)) {
    return null;
  }

  const withScheme = /^https?:\/\//i.test(trimmed)
    ? trimmed
    : /^(localhost|127\.0\.0\.1|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/i.test(trimmed)
      ? `http://${trimmed}`
      : `https://${trimmed}`;

  try {
    const parsed = new URL(withScheme);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return null;
    if (!parsed.hostname) return null;
    return `${parsed.protocol}//${parsed.host}${parsed.pathname.replace(/\/+$/, "")}`;
  } catch {
    return null;
  }
}

/**
 * Detects whether the app is running inside a packaged Capacitor Android/iOS APK
 * rather than being served directly by our Express backend.
 */
export function isRunningInNativeApk(): boolean {
  if (typeof window === "undefined") return false;
  const cap = (window as unknown as {
    Capacitor?: { isNativePlatform?: () => boolean; getPlatform?: () => string };
  }).Capacitor;
  if (cap?.isNativePlatform?.()) return true;
  if (cap?.getPlatform && cap.getPlatform() !== "web") return true;
  const proto = window.location?.protocol ?? "";
  return proto === "capacitor:" || proto === "file:";
}

/**
 * Resolves the effective Gemini backend base URL.
 * - Custom saved URL always takes precedence.
 * - Inside a packaged native APK, routes directly to DEFAULT_APK_BACKEND_URL.
 * - In the hosted web app / local dev server, uses same-origin relative URLs ("").
 */
export function resolveAssistantBaseUrl(opts: ResolveBaseUrlOptions = {}): string {
  const custom = normalizeBackendUrl(opts.customUrl ?? "");
  if (custom) return custom;

  const isNative =
    typeof opts.isNativeApp === "boolean"
      ? opts.isNativeApp
      : opts.protocol === "capacitor:" || opts.protocol === "file:" || isRunningInNativeApk();

  const envUrl = normalizeBackendUrl(opts.envBackendUrl ?? "");

  if (isNative) {
    return envUrl || DEFAULT_APK_BACKEND_URL;
  }

  return "";
}

export function getEnvAssistantBackendUrl(): string {
  // Vite build-time override (web deployments). Undefined under node/tsx tests.
  const env = (import.meta as ImportMeta & { env?: Record<string, string | undefined> }).env;
  return normalizeBackendUrl(env?.VITE_ASSISTANT_BACKEND_URL ?? "") ?? "";
}

export function getSavedAssistantBackendUrl(): string {
  if (typeof window === "undefined") return "";
  try {
    return window.localStorage.getItem(ASSISTANT_BACKEND_STORAGE_KEY) ?? "";
  } catch {
    return "";
  }
}

export function saveAssistantBackendUrl(rawUrl: string): string | null {
  const normalized = normalizeBackendUrl(rawUrl);
  if (normalized === null) return null;
  if (typeof window !== "undefined") {
    try {
      if (normalized) {
        window.localStorage.setItem(ASSISTANT_BACKEND_STORAGE_KEY, normalized);
      } else {
        window.localStorage.removeItem(ASSISTANT_BACKEND_STORAGE_KEY);
      }
    } catch {
      /* ignore storage quota errors */
    }
  }
  return normalized;
}

export function getActiveAssistantBaseUrl(): string {
  return resolveAssistantBaseUrl({
    customUrl: getSavedAssistantBackendUrl(),
    envBackendUrl: getEnvAssistantBackendUrl(),
    isNativeApp: isRunningInNativeApk(),
  });
}

export function buildAssistantEndpoint(
  apiPath: `/api/${string}`,
  opts?: ResolveBaseUrlOptions
): string {
  const base = opts ? resolveAssistantBaseUrl(opts) : getActiveAssistantBaseUrl();
  return base ? `${base}${apiPath}` : apiPath;
}

export async function checkAssistantBackendHealth(
  customBaseUrl?: string,
  fetchImpl: typeof fetch = fetch
): Promise<AssistantBackendHealth> {
  const resolvedBase =
    typeof customBaseUrl === "string"
      ? normalizeBackendUrl(customBaseUrl) ?? ""
      : getActiveAssistantBaseUrl();
  const url = resolvedBase ? `${resolvedBase}/api/health` : "/api/health";
  const started = Date.now();

  try {
    const res = await fetchImpl(url, {
      method: "GET",
      headers: { Accept: "application/json" },
    });
    const latencyMs = Math.max(1, Date.now() - started);
    if (!res.ok) {
      return {
        ok: false,
        hasGeminiKey: false,
        baseUrl: resolvedBase || "(lokální server)",
        latencyMs,
        error: `Backend odpověděl HTTP ${res.status}`,
      };
    }
    const contentType = res.headers.get("content-type") ?? "";
    if (!contentType.includes("application/json")) {
      return {
        ok: false,
        hasGeminiKey: false,
        baseUrl: resolvedBase || "(lokální server)",
        latencyMs,
        error: "Endpoint nevrátil JSON (zřejmě vyžaduje veřejný přístup nebo vlastní nasazení backendu).",
      };
    }
    const data = (await res.json()) as {
      ok?: boolean;
      provider?: string;
      hasGeminiKey?: boolean;
      models?: AssistantBackendHealth["models"];
      toolsCount?: number;
    };
    return {
      ok: Boolean(data.ok),
      provider: data.provider ?? "Google Gemini",
      hasGeminiKey: Boolean(data.hasGeminiKey),
      models: data.models,
      toolsCount: data.toolsCount,
      baseUrl: resolvedBase || "(lokální server)",
      latencyMs,
    };
  } catch (err) {
    return {
      ok: false,
      hasGeminiKey: false,
      baseUrl: resolvedBase || "(lokální server)",
      latencyMs: Math.max(1, Date.now() - started),
      error: err instanceof Error ? err.message : "Nepodařilo se připojit k Gemini backendu.",
    };
  }
}
