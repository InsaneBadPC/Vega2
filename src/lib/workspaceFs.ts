/**
 * Vega2 — klientská vrstva pro skutečné souborové operace a build.
 *
 * Cíl: nahradit simulace ("✓ built" bez spuštění, zápis jen do React state)
 * reálným backendem. Když backend není dostupný (např. APK bez Termuxu),
 * volající dostane { ok: false } a použije stávající simulaci — aplikace
 * nesmí spadnout.
 */

export type FsOk<T> = { ok: true; data: T };
export type FsErr = { ok: false; error: string; code?: string };
export type FsResult<T> = FsOk<T> | FsErr;

export const ALLOWED_BUILD_SCRIPTS = ["build", "lint", "test", "typecheck"] as const;
export type BuildScript = (typeof ALLOWED_BUILD_SCRIPTS)[number];

export const MAX_FILE_BYTES = 2 * 1024 * 1024;
const BUILD_TIMEOUT_MS = 180_000;
const FETCH_TIMEOUT_MS = 15_000;

/** Zakázané segmenty cesty (spouštěcí plochy a metadata). */
const FORBIDDEN_SEGMENTS = new Set([".git", ".ssh", ".gnupg", "node_modules/.bin"]);

/**
 * Normalizuje relativní cestu a rozhodne, zda je bezpečná.
 * Čistá funkce — testuje se bez sítě i bez filesystemu.
 */
export function normalizeWorkspacePath(input: string): { ok: true; path: string } | FsErr {
  const raw = String(input ?? "").trim();
  if (!raw) return { ok: false, error: "Cesta je prázdná." };
  if (raw.length > 512) return { ok: false, error: "Cesta je příliš dlouhá." };
  // NUL byte a řídicí znaky
  if (/[\u0000-\u001f]/.test(raw)) return { ok: false, error: "Cesta obsahuje řídicí znak." };
  // Absolutní cesty a UNC
  if (/^[a-zA-Z]:[\\/]/.test(raw) || raw.startsWith("/") || raw.startsWith("\\")) {
    return { ok: false, error: "Absolutní cesty nejsou povolené." };
  }
  if (raw.startsWith("~")) return { ok: false, error: "Vlnovka se neexpanduje." };

  const parts = raw.split(/[\\/]+/).filter((p) => p.length > 0 && p !== ".");
  if (parts.some((p) => p === "..")) return { ok: false, error: "Cesta nesmí obsahovat '..'." };
  if (parts.length === 0) return { ok: false, error: "Cesta neobsahuje žádný segment." };
  if (parts.some((p) => FORBIDDEN_SEGMENTS.has(p.toLowerCase()))) {
    return { ok: false, error: "Do této části repozitáře se zapisovat nesmí." };
  }
  if (parts.length > 24) return { ok: false, error: "Cesta je příliš hluboká." };

  return { ok: true, path: parts.join("/") };
}

/** Ověří, že výsledná absolutní cesta leží uvnitř kořene (prefix se separátorem). */
export function isPathInsideRoot(absolutePath: string, root: string): boolean {
  const norm = (p: string) => p.replace(/\\/g, "/").replace(/\/+$/, "").toLowerCase();
  const target = norm(absolutePath);
  const base = norm(root);
  if (!base) return false;
  return target === base || target.startsWith(base + "/");
}

/** Povolené skripty pro build — žádný shell, žádné argumenty. */
export function isAllowedBuildScript(name: string): name is BuildScript {
  return (ALLOWED_BUILD_SCRIPTS as readonly string[]).includes(String(name ?? "").trim());
}

function apiBase(): string {
  if (typeof window === "undefined") return "";
  return "";
}

async function request<T>(path: string, init?: RequestInit, timeoutMs = FETCH_TIMEOUT_MS): Promise<FsResult<T>> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(apiBase() + path, { ...init, signal: controller.signal });
    const text = await res.text();
    let body: unknown = null;
    try {
      body = text ? JSON.parse(text) : null;
    } catch {
      return { ok: false, error: "Backend nevrátil JSON (běží simulace?).", code: "bad_json" };
    }
    if (!res.ok) {
      const err = body as { error?: string; code?: string } | null;
      return { ok: false, error: err?.error || `HTTP ${res.status}`, code: err?.code };
    }
    return { ok: true, data: body as T };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return { ok: false, error: `Backend nedostupný: ${message}`, code: "unreachable" };
  } finally {
    clearTimeout(timer);
  }
}

export type WorkspaceEntry = { name: string; path: string; type: "file" | "dir"; size: number };

export function listWorkspace(path = "."): Promise<FsResult<{ root: string; entries: WorkspaceEntry[] }>> {
  return request(`/api/workspace/list?path=${encodeURIComponent(path)}`);
}

export function readWorkspaceFile(path: string): Promise<FsResult<{ path: string; content: string; size: number }>> {
  return request(`/api/workspace/file?path=${encodeURIComponent(path)}`);
}

export async function writeWorkspaceFile(
  path: string,
  content: string
): Promise<FsResult<{ path: string; bytes: number }>> {
  const safe = normalizeWorkspacePath(path);
  if (!safe.ok) return safe;
  if (typeof content !== "string") return { ok: false, error: "Obsah musí být text." };
  const bytes = new TextEncoder().encode(content).length;
  if (bytes > MAX_FILE_BYTES) {
    return { ok: false, error: `Soubor je příliš velký (${bytes} B, limit 2 MB).`, code: "too_large" };
  }
  return request(
    "/api/workspace/file",
    {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ path: safe.path, content }),
    },
    30_000
  );
}

export type BuildResult = {
  script: string;
  exitCode: number;
  stdout: string;
  stderr: string;
  durationMs: number;
};

export async function runWorkspaceBuild(script: string): Promise<FsResult<BuildResult>> {
  if (!isAllowedBuildScript(script)) {
    return { ok: false, error: `Skript "${script}" není povolený.`, code: "script_not_allowed" };
  }
  return request(
    "/api/workspace/build",
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ script }),
    },
    BUILD_TIMEOUT_MS
  );
}

export type WorkspaceStatus = { branch: string; clean: boolean; changed: string[] };

export function workspaceStatus(): Promise<FsResult<WorkspaceStatus>> {
  return request("/api/workspace/status");
}
