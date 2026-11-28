export type VegaToolRunner = "js" | "http" | "shell" | "package" | "script";

export type VegaPackageManager = "pkg" | "npm" | "pip" | "cargo";
export type VegaScriptInterpreter = "auto" | "bash" | "sh" | "python3" | "node" | "tsx";

export type VegaInstalledTool = {
  name: string;
  title: string;
  description: string;
  runner: VegaToolRunner;
  packageManager?: VegaPackageManager;
  packageName?: string;
  scriptPath?: string;
  interpreter?: VegaScriptInterpreter;
  argsTemplate?: string;
  commandTemplate?: string;
  urlTemplate?: string;
  httpMethod?: "GET" | "POST";
  /** Name of the server-side env var whose secret is attached to the request. */
  authEnvVar?: string;
  authHeaderName?: string;
  authPrefix?: string;
  jsCode?: string;
  enabled?: boolean;
  installedAt: string;
};

export const STORAGE_KEY_VEGA_TOOLS = "insane-vr-vega-tools-v1";

const VALID_RUNNERS = new Set<VegaToolRunner>(["js", "http", "shell", "package", "script"]);
const VALID_PKG_MANAGERS = new Set<VegaPackageManager>(["pkg", "npm", "pip", "cargo"]);
const VALID_INTERPRETERS = new Set<VegaScriptInterpreter>([
  "auto",
  "bash",
  "sh",
  "python3",
  "node",
  "tsx",
]);

export function sanitizeToolName(raw: string): string {
  const normalized = raw
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 40);
  return normalized || "custom_tool";
}

export function sanitizePackageName(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 80) return null;
  if (!/^[a-zA-Z0-9@._/+:-]+$/.test(trimmed)) return null;
  if (trimmed.includes("..") || trimmed.startsWith("-")) return null;
  return trimmed;
}

/**
 * Validates a plugin script path (supports ~/, ./, relative scripts/, or absolute Termux paths).
 * Rejects directory traversal ('..') and shell injection metacharacters.
 */
export function sanitizeScriptPath(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 220) return null;
  if (trimmed.includes("..") || /[;&|`$<>\\'"\n\r]/.test(trimmed)) return null;
  if (!/^(?:~\/|\.\/|\/|[a-zA-Z0-9_.-])[a-zA-Z0-9_./-]*$/.test(trimmed)) return null;
  return trimmed;
}

export function detectScriptInterpreter(
  scriptPath: string,
  preferred: VegaScriptInterpreter = "auto"
): Exclude<VegaScriptInterpreter, "auto"> {
  if (preferred !== "auto" && VALID_INTERPRETERS.has(preferred)) {
    return preferred;
  }
  const lower = scriptPath.toLowerCase();
  if (lower.endsWith(".py")) return "python3";
  if (lower.endsWith(".ts") || lower.endsWith(".mts")) return "tsx";
  if (lower.endsWith(".js") || lower.endsWith(".mjs") || lower.endsWith(".cjs")) return "node";
  if (lower.endsWith(".sh")) return "bash";
  return "bash";
}

export function buildScriptPluginCommand(
  scriptPath: string,
  interpreter: VegaScriptInterpreter = "auto",
  argsTemplate?: string,
  args: Record<string, string> = {}
): string | null {
  const safePath = sanitizeScriptPath(scriptPath);
  if (!safePath) return null;
  const runtime = detectScriptInterpreter(safePath, interpreter);
  const runnerPrefix = runtime === "tsx" ? "npx tsx" : runtime;
  // Preserve leading ~/ expansion outside single quotes
  const quotedPath = safePath.startsWith("~/")
    ? `"$HOME/${safePath.slice(2)}"`
    : escapeShellArg(safePath);
  const resolvedArgs = argsTemplate
    ? interpolateTemplate(argsTemplate, args, "shell").trim()
    : args.input
      ? escapeShellArg(args.input)
      : "";
  return resolvedArgs ? `${runnerPrefix} ${quotedPath} ${resolvedArgs}` : `${runnerPrefix} ${quotedPath}`;
}

export function buildPackageInstallCommand(
  manager: VegaPackageManager,
  packageName: string
): string | null {
  const safePkg = sanitizePackageName(packageName);
  if (!safePkg) return null;
  switch (manager) {
    case "pkg":
      return `pkg install -y ${safePkg}`;
    case "npm":
      return `npm install -g ${safePkg}`;
    case "pip":
      return `pip install --upgrade ${safePkg}`;
    case "cargo":
      return `cargo install ${safePkg}`;
  }
}

function escapeShellArg(value: string): string {
  return `'${value.replace(/'/g, `'\\''`)}'`;
}

export function interpolateTemplate(
  template: string,
  args: Record<string, string>,
  encodeMode: "raw" | "url" | "shell" = "raw"
): string {
  return template.replace(/\{\{\s*([a-zA-Z0-9_.-]+)\s*\}\}/g, (_match, key: string) => {
    const val = args[key] ?? "";
    if (encodeMode === "url") return encodeURIComponent(val);
    if (encodeMode === "shell") return escapeShellArg(val);
    return val;
  });
}

/**
 * Verifies a URL targets a public http(s) host and blocks loopback/private SSRF targets.
 */
export function isPublicHttpUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return false;
    const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, "").replace(/\.$/, "");
    if (!host) return false;
    if (
      host === "localhost" ||
      host === "0.0.0.0" ||
      host === "::" ||
      host === "::1" ||
      host === "0:0:0:0:0:0:0:1" ||
      host === "0:0:0:0:0:0:0:0" ||
      host === "metadata" ||
      host === "metadata.google.internal" ||
      host.endsWith(".localhost") ||
      host.endsWith(".local") ||
      host.endsWith(".internal")
    ) {
      return false;
    }
    // Block IPv6 private (fc00::/7), link-local (fe80::/10), and IPv4-mapped IPv6 (::ffff:...)
    if (host.includes(":")) {
      if (
        host.startsWith("::ffff:") ||
        host.startsWith("fc") ||
        host.startsWith("fd") ||
        host.startsWith("fe8") ||
        host.startsWith("fe9") ||
        host.startsWith("fea") ||
        host.startsWith("feb")
      ) {
        return false;
      }
    }
    const ipv4 = host.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
    if (ipv4) {
      const a = Number(ipv4[1]);
      const b = Number(ipv4[2]);
      const c = Number(ipv4[3]);
      const d = Number(ipv4[4]);
      if (a > 255 || b > 255 || c > 255 || d > 255) return false;
      if (a === 10 || a === 127 || a === 0) return false;
      if (a === 169 && b === 254) return false;
      if (a === 192 && b === 168) return false;
      if (a === 172 && b >= 16 && b <= 31) return false;
      // Carrier-grade NAT / Alibaba Cloud metadata (100.64.0.0/10, 100.100.100.200)
      if (a === 100 && b >= 64 && b <= 127) return false;
    }
    return true;
  } catch {
    return false;
  }
}

export function normalizeInstalledTool(input: Partial<VegaInstalledTool>): VegaInstalledTool | null {
  const runner = input.runner;
  if (!runner || !VALID_RUNNERS.has(runner)) return null;

  const derivedFromScript = input.scriptPath
    ? input.scriptPath.split("/").pop()?.replace(/\.[^.]+$/, "") ?? ""
    : "";
  const title = (input.title ?? input.name ?? input.packageName ?? derivedFromScript)
    .trim()
    .slice(0, 60);
  const name = sanitizeToolName(input.name || input.packageName || derivedFromScript || title);
  const description = (input.description ?? "").trim().slice(0, 200) || `Nástroj ${title || name}`;

  if (runner === "script") {
    const safePath = sanitizeScriptPath(input.scriptPath ?? "");
    if (!safePath) return null;
    const interpreter: VegaScriptInterpreter =
      input.interpreter && VALID_INTERPRETERS.has(input.interpreter) ? input.interpreter : "auto";
    const argsTemplate = input.argsTemplate?.trim().slice(0, 220) || undefined;
    const cmd = buildScriptPluginCommand(safePath, interpreter, argsTemplate);
    if (!cmd) return null;
    return {
      name,
      title: title || derivedFromScript || name,
      description,
      runner: "script",
      scriptPath: safePath,
      interpreter,
      argsTemplate,
      commandTemplate: cmd,
      enabled: input.enabled !== false,
      installedAt: input.installedAt ?? new Date().toISOString(),
    };
  }

  if (runner === "package") {
    const pm = input.packageManager && VALID_PKG_MANAGERS.has(input.packageManager)
      ? input.packageManager
      : "pkg";
    const pkg = sanitizePackageName(input.packageName ?? input.name ?? "");
    if (!pkg) return null;
    const cmd = buildPackageInstallCommand(pm, pkg);
    if (!cmd) return null;
    return {
      name,
      title: title || `${pkg} (${pm})`,
      description,
      runner: "package",
      packageManager: pm,
      packageName: pkg,
      commandTemplate: input.commandTemplate?.trim() || cmd,
      enabled: input.enabled !== false,
      installedAt: input.installedAt ?? new Date().toISOString(),
    };
  }

  if (runner === "js") {
    const jsCode = (input.jsCode ?? "").trim();
    if (!jsCode || jsCode.length > 4000) return null;
    return {
      name,
      title: title || name,
      description,
      runner: "js",
      jsCode,
      enabled: input.enabled !== false,
      installedAt: input.installedAt ?? new Date().toISOString(),
    };
  }

  if (runner === "http") {
    const urlTemplate = (input.urlTemplate ?? "").trim();
    if (!urlTemplate) return null;
    const probeUrl = interpolateTemplate(urlTemplate, {}, "url").replace(/\{\{[^}]+\}\}/g, "test");
    if (!isPublicHttpUrl(probeUrl.includes("://") ? probeUrl : `https://${probeUrl}`)) return null;
    return {
      name,
      title: title || name,
      description,
      runner: "http",
      urlTemplate: urlTemplate.includes("://") ? urlTemplate : `https://${urlTemplate}`,
      httpMethod: input.httpMethod === "POST" ? "POST" : "GET",
      authEnvVar: input.authEnvVar?.trim() || undefined,
      authHeaderName: input.authHeaderName?.trim() || undefined,
      authPrefix: input.authPrefix?.trim() || undefined,
      enabled: input.enabled !== false,
      installedAt: input.installedAt ?? new Date().toISOString(),
    };
  }

  // shell runner
  const commandTemplate = (input.commandTemplate ?? "").trim();
  if (!commandTemplate || commandTemplate.length > 500) return null;
  return {
    name,
    title: title || name,
    description,
    runner: "shell",
    commandTemplate,
    enabled: input.enabled !== false,
    installedAt: input.installedAt ?? new Date().toISOString(),
  };
}

export function upsertInstalledTool(
  tools: VegaInstalledTool[],
  incoming: Partial<VegaInstalledTool>
): { next: VegaInstalledTool[]; saved: VegaInstalledTool | null } {
  const normalized = normalizeInstalledTool(incoming);
  if (!normalized) return { next: tools, saved: null };
  const idx = tools.findIndex((t) => t.name === normalized.name);
  if (idx >= 0) {
    const copy = [...tools];
    copy[idx] = normalized;
    return { next: copy, saved: normalized };
  }
  return { next: [normalized, ...tools], saved: normalized };
}

/**
 * Safely executes a Vega JS skill with shadowed browser/network globals.
 */
export function executeJsTool(
  jsCode: string,
  args: Record<string, string>,
  context: Record<string, unknown> = {}
): { ok: boolean; output: string } {
  try {
    const trimmed = jsCode.trim();
    const wrappedBody = /\breturn\b/.test(trimmed) ? trimmed : `return (${trimmed});`;
    const fn = new Function(
      "args",
      "context",
      "window",
      "document",
      "globalThis",
      "fetch",
      "localStorage",
      "sessionStorage",
      `"use strict";\n${wrappedBody}`
    );
    const result = fn(
      { ...args },
      { ...context },
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined
    );
    if (result === undefined || result === null) {
      return { ok: true, output: "Dokončeno bez výstupu." };
    }
    if (typeof result === "string") {
      return { ok: true, output: result.slice(0, 600) };
    }
    return { ok: true, output: JSON.stringify(result).slice(0, 600) };
  } catch (err) {
    return {
      ok: false,
      output: `Chyba nástroje: ${err instanceof Error ? err.message : String(err)}`,
    };
  }
}

export function loadInstalledTools(): VegaInstalledTool[] {
  if (typeof localStorage === "undefined") return [];
  try {
    const raw = localStorage.getItem(STORAGE_KEY_VEGA_TOOLS);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .map((item) => normalizeInstalledTool(item as Partial<VegaInstalledTool>))
      .filter((t): t is VegaInstalledTool => Boolean(t));
  } catch {
    return [];
  }
}

export function saveInstalledTools(tools: VegaInstalledTool[]): void {
  if (typeof localStorage === "undefined") return;
  try {
    localStorage.setItem(STORAGE_KEY_VEGA_TOOLS, JSON.stringify(tools.slice(0, 40)));
  } catch {
    /* ignore */
  }
}
