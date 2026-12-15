import type { DiffLine, FileDiff } from "./workspaceStore";
import { isAllowedBuildScript, runWorkspaceBuild } from "./workspaceFs";
import { ENABLE_CLOUD_TERMUX_FALLBACK } from "./powerFeatures";
import {
  detectScriptInterpreter,
  sanitizeScriptPath,
  type VegaScriptInterpreter,
} from "./vegaDynamicTools";

/** Default upper bound for a single shell command (interactive terminal, git, pkg). */
export const DEFAULT_TERMUX_TIMEOUT_MS = 30_000;
/** CLI agents legitimately run for minutes; keep them from being killed at 4.5 s. */
export const AGENT_COMMAND_TIMEOUT_MS = 600_000;

/** Optional API token for a remote Vega backend (stored per device). */
export const VEGA_API_TOKEN_STORAGE_KEY = "insane_vr_vega_api_token";

export function getVegaApiToken(): string {
  try {
    if (typeof localStorage !== "undefined") {
      return (localStorage.getItem(VEGA_API_TOKEN_STORAGE_KEY) || "").trim();
    }
  } catch {
    /* ignore */
  }
  return "";
}

export function setVegaApiToken(token: string): void {
  try {
    if (typeof localStorage === "undefined") return;
    const clean = token.trim();
    if (clean) localStorage.setItem(VEGA_API_TOKEN_STORAGE_KEY, clean);
    else localStorage.removeItem(VEGA_API_TOKEN_STORAGE_KEY);
  } catch {
    /* ignore */
  }
}

export type TermuxResult = {
  ok: boolean;
  stdout: string;
  stderr?: string;
  code?: number;
  reason?: string;
};

export type TermuxShell = "Bash" | "Zsh" | "Sh";

export type NativeSystemInfo = {
  platform: "android" | "web";
  termuxInstalled: boolean;
  cores: number;
  cpuPercent?: number;
  ramPercent?: number;
  totalRamMb?: number;
  availRamMb?: number;
  batteryPercent?: number;
  batteryCharging?: boolean;
  networkTransport: string;
  downlinkMbps?: number;
  uplinkMbps?: number;
  signalLevel?: number;
  displayWidth: number;
  displayHeight: number;
};

export type AgentCliConfig = Record<string, string>;

export type AgentCliProbeResult = {
  agentId: string;
  binary: string;
  state: "connected" | "missing" | "sandbox";
  detail: string;
  installCmd?: string;
};

export const DEFAULT_AGENT_CLI: AgentCliConfig = {
  B08: "kilocode",
  B09: "antigravity",
  B10: "freebuff",
};

export type CliAgentPresetDef = {
  id: string;
  label: string;
  cmd: string;
  binary: string;
  installCmd: string;
  aliases: string[];
};

export const CLI_AGENT_PRESETS: CliAgentPresetDef[] = [
  {
    id: "OpenCode",
    label: "+ OpenCode CLI",
    cmd: "opencode run {prompt}",
    binary: "opencode",
    installCmd: "npm install -g opencode-ai",
    aliases: ["opencode", "open-code", "opencode-cli", "opencode-ai"],
  },
  {
    id: "Claude-Code",
    label: "+ Claude Code CLI",
    cmd: "claude -p {prompt}",
    binary: "claude",
    installCmd: "npm install -g @anthropic-ai/claude-code",
    aliases: ["claude", "claude-code", "claudecode"],
  },
  {
    id: "Aider-CLI",
    label: "+ Aider CLI",
    cmd: "aider --message {prompt}",
    binary: "aider",
    installCmd: "pip install aider-chat",
    aliases: ["aider", "aider-cli", "aider-chat"],
  },
  {
    id: "Codex-CLI",
    label: "+ OpenAI Codex CLI",
    cmd: "codex {prompt}",
    binary: "codex",
    installCmd: "npm install -g @openai/codex",
    aliases: ["codex", "codex-cli", "openai-codex"],
  },
];

export function getCliInstallCommand(binary: string): string {
  const clean = binary.trim().toLowerCase();
  const preset = CLI_AGENT_PRESETS.find(
    (p) => p.binary === clean || p.aliases.includes(clean)
  );
  if (preset) return preset.installCmd;
  if (clean === "kilocode") return "npm install -g @kilocode/cli";
  if (clean === "antigravity") return "npm install -g antigravity-cli";
  if (clean === "freebuff") return "npm install -g freebuff";
  return `npm install -g ${clean}`;
}

/**
 * Infers a complete { id, cmd } pair even if the user only typed the CLI name into ONE input box
 * (e.g. typing "opencode" in the ID field or command field automatically produces
 * { id: "OpenCode", cmd: "opencode run {prompt}" }).
 */
export function inferCliAgentPreset(
  rawIdInput: string,
  rawCmdInput = ""
): { id: string; cmd: string } | null {
  const trimmedId = rawIdInput.trim();
  const trimmedCmd = rawCmdInput.trim();
  if (!trimmedId && !trimmedCmd) return null;

  const probeToken = (trimmedId || trimmedCmd.split(/\s+/)[0] || "")
    .toLowerCase()
    .replace(/^["']|["']$/g, "");
  const matchedPreset = CLI_AGENT_PRESETS.find(
    (p) =>
      p.id.toLowerCase() === probeToken ||
      p.binary === probeToken ||
      p.aliases.includes(probeToken)
  );

  if (matchedPreset) {
    return {
      id: trimmedId && !matchedPreset.aliases.includes(trimmedId.toLowerCase()) ? trimmedId : matchedPreset.id,
      cmd: trimmedCmd ? (trimmedCmd.includes("{prompt}") ? trimmedCmd : `${trimmedCmd} {prompt}`) : matchedPreset.cmd,
    };
  }

  if (trimmedId && trimmedCmd) {
    return {
      id: trimmedId,
      cmd: trimmedCmd.includes("{prompt}") ? trimmedCmd : `${trimmedCmd} {prompt}`,
    };
  }

  if (trimmedId && !trimmedCmd) {
    // Did the user paste a full command into the ID field?
    if (trimmedId.includes(" ")) {
      const bin = extractCliBinaryName(trimmedId) || "cli-agent";
      const displayId = bin.charAt(0).toUpperCase() + bin.slice(1);
      return {
        id: displayId,
        cmd: trimmedId.includes("{prompt}") ? trimmedId : `${trimmedId} {prompt}`,
      };
    }
    const bin = trimmedId.toLowerCase().replace(/-cli$/i, "");
    return {
      id: trimmedId,
      cmd: `${bin} {prompt}`,
    };
  }

  // Only trimmedCmd provided
  const bin = extractCliBinaryName(trimmedCmd) || "Custom-CLI";
  const displayId = bin.charAt(0).toUpperCase() + bin.slice(1);
  return {
    id: displayId,
    cmd: trimmedCmd.includes("{prompt}") ? trimmedCmd : `${trimmedCmd} {prompt}`,
  };
}

type TermuxPluginLike = {
  runCommand?: (args: {
    command: string;
    cwd: string;
    shell: string;
    timeoutMs?: number;
  }) => Promise<TermuxResult>;
  cancelCommand?: (args: { executionId: number }) => Promise<{ ok: boolean }>;
  getSystemInfo?: () => Promise<NativeSystemInfo>;
};

type CapacitorGlobal = typeof globalThis & {
  Capacitor?: {
    isNativePlatform?: () => boolean;
    Plugins?: {
      TermuxBridge?: TermuxPluginLike;
    };
  };
};

export function normalizeTermuxShell(shell: TermuxShell): "bash" | "zsh" | "sh" {
  switch (shell) {
    case "Zsh":
      return "zsh";
    case "Sh":
      return "sh";
    default:
      return "bash";
  }
}

/**
 * Safely wraps an arbitrary prompt string in POSIX single quotes for Termux bash/zsh/sh.
 */
export function shellEscapeSingle(input: string): string {
  return `'${input.replace(/'/g, `'\\''`)}'`;
}

/**
 * Builds the exact CLI command executed inside Termux for a given agent ID (B08/B09/B10 or custom).
 * Automatically exports AGENT_HOME, non-interactive package manager flags, and user tool PATH
 * so Termux CLI agents can install tools (pkg/apt/npm/pip/cargo) and read shared memory.
 */
export function buildAgentShellCommand(
  agentId: string,
  prompt: string,
  cliOverrides: AgentCliConfig = DEFAULT_AGENT_CLI
): string {
  const binary = (cliOverrides[agentId] ?? DEFAULT_AGENT_CLI[agentId] ?? "bash").trim();
  const escapedPrompt = shellEscapeSingle(prompt.trim());
  const coreCmd = binary.includes("{prompt}")
    ? binary.replaceAll("{prompt}", escapedPrompt)
    : `${binary} ${escapedPrompt}`;
  return `AGENT_HOME="\${AGENT_HOME:-$HOME/.agent}" DEBIAN_FRONTEND=noninteractive TERMUX_ALLOW_TOOL_INSTALL=1 ${coreCmd}`;
}

export type TermuxToolInstallerStatus = {
  installer: "pkg" | "apt" | "npm" | "pip" | "cargo" | "node" | "python3" | "git";
  available: boolean;
  path?: string;
};

/**
 * Verifies that Termux CLI agents have live access to package managers and runtimes
 * needed to install tools dynamically inside Termux.
 */
export async function probeTermuxToolInstallers(
  cwd = "~"
): Promise<{ native: boolean; installers: TermuxToolInstallerStatus[] }> {
  const names: TermuxToolInstallerStatus["installer"][] = [
    "pkg",
    "apt",
    "npm",
    "pip",
    "cargo",
    "node",
    "python3",
    "git",
  ];
  if (!isTermuxBridgeAvailable()) {
    // Without a bridge we cannot know what is installed; never claim readiness.
    return {
      native: false,
      installers: names.map((installer) => ({
        installer,
        available: false,
        path: undefined,
      })),
    };
  }
  const probeCmd = names
    .map((n) => `printf '%s=%s\\n' ${n} "$(command -v ${n} 2>/dev/null || true)"`)
    .join("; ");
  const res = await runTermuxCommand(probeCmd, cwd, "Bash");
  const foundMap = new Map<string, string>();
  for (const line of res.stdout.split("\n")) {
    const idx = line.indexOf("=");
    if (idx > 0) {
      foundMap.set(line.slice(0, idx).trim(), line.slice(idx + 1).trim());
    }
  }
  return {
    native: true,
    installers: names.map((installer) => {
      const p = foundMap.get(installer) ?? "";
      return { installer, available: p.length > 0, path: p || undefined };
    }),
  };
}

/**
 * Parses real `git diff` unified output into FileDiff[] objects rendered in W08 (CODE DIFF).
 */
export function parseUnifiedDiff(rawDiff: string): FileDiff[] {
  if (!rawDiff.trim()) return [];
  const sections = rawDiff.split(/^diff --git /m).filter(Boolean);
  const results: FileDiff[] = [];

  for (const section of sections) {
    const lines = section.split("\n");
    const headerMatch = lines[0]?.match(/a\/(.+?)\s+b\/(.+)/);
    const path = headerMatch ? headerMatch[2].trim() : "unknown";
    let additions = 0;
    let deletions = 0;
    const diffLines: DiffLine[] = [];

    for (const line of lines.slice(1)) {
      if (
        line.startsWith("index ") ||
        line.startsWith("--- ") ||
        line.startsWith("+++ ") ||
        line.startsWith("@@ ") ||
        line.startsWith("new file mode") ||
        line.startsWith("deleted file mode")
      ) {
        continue;
      }
      if (line.startsWith("+")) {
        additions += 1;
        if (diffLines.length < 28) diffLines.push({ type: "add", text: line.slice(1) });
      } else if (line.startsWith("-")) {
        deletions += 1;
        if (diffLines.length < 28) diffLines.push({ type: "del", text: line.slice(1) });
      } else if (line.startsWith(" ")) {
        if (diffLines.length < 28) diffLines.push({ type: "context", text: line.slice(1) });
      }
    }

    if (additions > 0 || deletions > 0) {
      results.push({ path, additions, deletions, lines: diffLines });
    }
  }

  return results;
}

const STORAGE_KEY_TERMUX_HTTP_BRIDGE = "insane-vr-termux-http-bridge-v1";

// Volitelný cloud Termux fallback (pouze když je nastaven TERMUX_CLOUD_FALLBACK_URL env).
// Původní hardcoded veřejný endpoint z Vega repo je nahrazen konfigurovatelnou hodnotou,
// aby příkazy neodcházely na cizí server bez vědomí uživatele.
const CLOUD_FALLBACK_TERMUX_URL =
  (typeof import.meta !== "undefined" && import.meta.env?.TERMUX_CLOUD_FALLBACK_URL) ||
  (typeof localStorage !== "undefined"
    ? (localStorage.getItem("termux_cloud_fallback_url") || "")
    : "");

export const TERMUX_ALLOW_EXTERNAL_ONELINER =
  'mkdir -p ~/.termux && grep -q "^allow-external-apps=true" ~/.termux/termux.properties 2>/dev/null || echo "allow-external-apps=true" >> ~/.termux/termux.properties && termux-reload-settings && pkg install -y git nodejs python';

export const TERMUX_LOCAL_BRIDGE_ONELINER =
  `node -e 'const http=require("http"),{exec}=require("child_process"),os=require("os");http.createServer((req,res)=>{res.setHeader("Access-Control-Allow-Origin","*");res.setHeader("Access-Control-Allow-Headers","Content-Type");if(req.method==="OPTIONS"){res.end();return;}if(req.headers["sec-fetch-site"]==="cross-site"){res.statusCode=403;res.end(JSON.stringify({ok:false,error:"cross-site request blocked"}));return;}if(req.url==="/ping"){res.end(JSON.stringify({ok:true,home:os.homedir()}));return;}let b="";req.on("data",c=>b+=c);req.on("end",()=>{try{const {command,cwd,shell}=JSON.parse(b||"{}");const dir=(cwd||"~").replace(/^~/,os.homedir());exec(command,{cwd:dir,shell:shell||"bash",maxBuffer:2*1024*1024},(err,stdout,stderr)=>{res.setHeader("Content-Type","application/json");res.end(JSON.stringify({ok:!err,stdout:String(stdout||""),stderr:String(stderr||(err?err.message:"")),code:err&&typeof err.code==="number"?err.code:0}));});}catch(e){res.end(JSON.stringify({ok:false,stdout:"",stderr:String(e)}));}});}).listen(8765,"127.0.0.1",()=>console.log("Vega Termux Bridge aktivni na http://127.0.0.1:8765"));'`;

export function getTermuxHttpBridgeUrl(): string {
  try {
    if (typeof localStorage !== "undefined") {
      const saved = (localStorage.getItem(STORAGE_KEY_TERMUX_HTTP_BRIDGE) || "").trim();
      if (saved === "disabled") return "";
      if (saved) return saved;
      return "/api/termux";
    }
  } catch {
    /* ignore */
  }
  return "";
}

export function setTermuxHttpBridgeUrl(url: string): void {
  try {
    if (typeof localStorage !== "undefined") {
      const clean = url.trim().replace(/\/+$/, "");
      if (clean) {
        localStorage.setItem(STORAGE_KEY_TERMUX_HTTP_BRIDGE, clean);
      } else {
        localStorage.setItem(STORAGE_KEY_TERMUX_HTTP_BRIDGE, "disabled");
      }
    }
  } catch {
    /* ignore */
  }
}

export async function testTermuxHttpBridge(
  url = "http://127.0.0.1:8765"
): Promise<{ ok: boolean; detail: string }> {
  const clean = (url.trim() || "/api/termux").replace(/\/+$/, "");
  try {
    const resp = await fetch(`${clean}/ping`, { method: "GET" });
    if (!resp.ok) {
      return { ok: false, detail: `HTTP ${resp.status} z ${clean}/ping` };
    }
    const data = (await resp.json()) as {
      ok?: boolean;
      home?: string;
      environment?: string;
    };
    if (data?.ok) {
      setTermuxHttpBridgeUrl(clean);
      return {
        ok: true,
        detail: `Připojeno k živému Termuxu (${data.environment || data.home || clean})`,
      };
    }
    return { ok: false, detail: "Neplatná odpověď z Termux HTTP bridge." };
  } catch (err) {
    // Try built-in server Termux runtime bridge (/api/termux or cloud backend) if localhost:8765 is unreachable
    const fallbacks = ["/api/termux"];
    if (CLOUD_FALLBACK_TERMUX_URL && ENABLE_CLOUD_TERMUX_FALLBACK) fallbacks.push(CLOUD_FALLBACK_TERMUX_URL);
    for (const fb of fallbacks) {
      if (clean === fb) continue;
      try {
        const fallbackResp = await fetch(`${fb}/ping`, { method: "GET" });
        if (fallbackResp.ok) {
          const fbData = (await fallbackResp.json()) as { ok?: boolean; home?: string };
          if (fbData?.ok) {
            setTermuxHttpBridgeUrl(fb);
            return {
              ok: true,
              detail: `Připojeno k integrovanému Termux Linux Runtime (${fbData.home || fb})`,
            };
          }
        }
      } catch {
        /* try next */
      }
    }
    return {
      ok: false,
      detail:
        err instanceof Error
          ? `Termux bridge na ${clean} neodpovídá (${err.message}). Spusť v Termuxu 1-řádkový bridge příkaz.`
          : "Termux bridge neodpovídá.",
    };
  }
}

export function isTermuxBridgeAvailable(): boolean {
  const native = (globalThis as CapacitorGlobal).Capacitor;
  if (Boolean(native?.isNativePlatform?.() && native?.Plugins?.TermuxBridge)) {
    return true;
  }
  return getTermuxHttpBridgeUrl().length > 0;
}

async function tryHttpExecBridge(
  baseUrl: string,
  command: string,
  cwd: string,
  shell: "bash" | "zsh" | "sh",
  timeoutMs = 6000
): Promise<TermuxResult | null> {
  const controller = typeof AbortController !== "undefined" ? new AbortController() : null;
  const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : null;
  try {
    const token = getVegaApiToken();
    const resp = await fetch(`${baseUrl.replace(/\/+$/, "")}/exec`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...(token ? { "x-vega-token": token } : {}),
      },
      body: JSON.stringify({ command, cwd, shell, timeoutMs }),
      signal: controller?.signal,
    });
    if (!resp.ok) return null;
    const ct = resp.headers.get("content-type") || "";
    if (!ct.includes("application/json")) return null;
    const data = (await resp.json()) as TermuxResult;
    return {
      ok: Boolean(data.ok),
      stdout: String(data.stdout ?? ""),
      stderr: data.stderr ? String(data.stderr) : undefined,
      code: typeof data.code === "number" ? data.code : data.ok ? 0 : 1,
      reason: data.reason,
    };
  } catch {
    return null;
  } finally {
    if (timer) clearTimeout(timer);
  }
}

/**
 * Dispatches a real command through:
 * 1. Explicit Local Termux HTTP Bridge (http://127.0.0.1:8765) if configured by user,
 * 2. Native Android Capacitor TermuxBridge plugin (with timeout & try/catch so it never hangs or throws),
 * 3. Automatic fallback to Local Termux HTTP Bridge (http://127.0.0.1:8765) and integrated Termux Linux Runtime (/api/termux).
 */
export async function runTermuxCommand(
  command: string,
  cwd = "~",
  shell: TermuxShell = "Bash",
  opts: { timeoutMs?: number } = {}
): Promise<TermuxResult> {
  // "npm run <skript>" jde na nas workspace backend (skutecny beh). Termux bridge
  // ani bezici shell na telefonu k tomu neni potreba.
  const buildMatch = /^\s*npm run ([\w:-]+)\s*$/.exec(command);
  const buildScript = buildMatch ? buildMatch[1] : /^\s*vite build\s*$/.test(command) ? "build" : null;
  if (buildScript && isAllowedBuildScript(buildScript)) {
    const res = await runWorkspaceBuild(buildScript);
    if (res.ok) {
      return {
        ok: res.data.exitCode === 0,
        stdout: [res.data.stdout.trim(), res.data.exitCode === 0 ? `✓ ${buildScript} hotov za ${res.data.durationMs} ms` : ""]
          .filter(Boolean)
          .join("\n"),
        stderr: res.data.stderr.trim() || undefined,
        code: res.data.exitCode,
      };
    }
    // backend neni dostupny -> pokracuj standardni cestou (most / lokalni bridge)
  }
  const normalizedShell = normalizeTermuxShell(shell);
  const timeoutMs = Math.min(
    1_800_000,
    Math.max(1_000, Number.isFinite(opts.timeoutMs) ? Number(opts.timeoutMs) : DEFAULT_TERMUX_TIMEOUT_MS)
  );
  const savedHttpBridge = getTermuxHttpBridgeUrl();
  const native = (globalThis as CapacitorGlobal).Capacitor;
  const isNativeApk = Boolean(native?.isNativePlatform?.());
  const plugin = native?.Plugins?.TermuxBridge;
  let nativeFailureDetail = "";

  // 1. If user explicitly configured a local HTTP bridge (e.g. http://127.0.0.1:8765), try it first
  if (savedHttpBridge && /^https?:\/\//i.test(savedHttpBridge)) {
    const explicitHttpRes = await tryHttpExecBridge(
      savedHttpBridge,
      command,
      cwd,
      normalizedShell,
      timeoutMs
    );
    if (explicitHttpRes) return explicitHttpRes;
  }

  // 2. Try native Android Capacitor TermuxBridge plugin with timeout + try/catch protection
  if (isNativeApk && plugin?.runCommand) {
    try {
      const nativePromise = plugin.runCommand({
        command,
        cwd,
        shell: normalizedShell,
        timeoutMs,
      });
      const timeoutPromise = new Promise<TermuxResult>((resolve) => {
        setTimeout(() => {
          resolve({
            ok: false,
            stdout: "",
            stderr: `Termux RUN_COMMAND neodpověděl do ${Math.round(
              timeoutMs / 1000
            )} s (zkontroluj allow-external-apps=true v ~/.termux/termux.properties a oprávnění RUN_COMMAND v nastavení Androidu).`,
            code: 124,
            reason: "termux_intent_timeout",
          });
        }, timeoutMs);
      });
      const nativeRes = await Promise.race([nativePromise, timeoutPromise]);
      const isBridgeUnavailable =
        !nativeRes.ok &&
        (nativeRes.reason === "termux_intent_timeout" ||
          nativeRes.reason === "termux_permission_denied" ||
          nativeRes.reason === "termux_not_installed");
      if (!isBridgeUnavailable) {
        return nativeRes;
      }
      nativeFailureDetail = nativeRes.stderr || nativeRes.reason || "Termux RUN_COMMAND nedostupný";
    } catch (err) {
      nativeFailureDetail = err instanceof Error ? err.message : String(err);
    }

    // Automatic fallback on Android APK: try Local Termux HTTP Bridge on phone loopback (127.0.0.1:8765)
    const loopbackRes = await tryHttpExecBridge("http://127.0.0.1:8765", command, cwd, normalizedShell, 2200);
    if (loopbackRes) {
      setTermuxHttpBridgeUrl("http://127.0.0.1:8765");
      return loopbackRes;
    }

    // Volitelný cloud Termux fallback (když je nastaven TERMUX_CLOUD_FALLBACK_URL).
    if (CLOUD_FALLBACK_TERMUX_URL && ENABLE_CLOUD_TERMUX_FALLBACK) {
      const cloudRes = await tryHttpExecBridge(CLOUD_FALLBACK_TERMUX_URL, command, cwd, normalizedShell, 6000);
      if (cloudRes) {
        return cloudRes;
      }
    }
  }

  // 3. Web / Server Termux Linux Runtime (/api/termux or configured bridge)
  const candidateUrls = [
    savedHttpBridge || (typeof window !== "undefined" ? "/api/termux" : ""),
  ];
  if (CLOUD_FALLBACK_TERMUX_URL && ENABLE_CLOUD_TERMUX_FALLBACK) candidateUrls.push(CLOUD_FALLBACK_TERMUX_URL);
  const filteredUrls = candidateUrls.filter(Boolean);

  for (const url of filteredUrls) {
    const res = await tryHttpExecBridge(url, command, cwd, normalizedShell, timeoutMs);
    if (res) return res;
  }

  return {
    ok: false,
    stdout: "",
    stderr:
      nativeFailureDetail ||
      "Termux bridge není připojen. Spusť v Termuxu 1-řádkový HTTP Bridge (127.0.0.1:8765) nebo povol allow-external-apps=true.",
    reason: "native_bridge_missing",
  };
}

/**
 * Fetches live hardware/network telemetry from Android Capacitor TermuxBridge when available.
 */
export async function getNativeSystemInfo(): Promise<NativeSystemInfo | null> {
  const native = (globalThis as CapacitorGlobal).Capacitor;
  const plugin = native?.Plugins?.TermuxBridge;
  if (native?.isNativePlatform?.() && plugin?.getSystemInfo) {
    try {
      return await plugin.getSystemInfo();
    } catch {
      return null;
    }
  }
  return null;
}

/**
 * Fetches real `git diff` from the configured Termux working directory on Android APK.
 */
export async function fetchTermuxGitDiff(cwd: string): Promise<FileDiff[] | null> {
  if (!isTermuxBridgeAvailable()) return null;
  const res = await runTermuxCommand("git diff --no-color", cwd, "Bash");
  if (!res.ok) return null;
  return parseUnifiedDiff(res.stdout);
}

/**
 * Lists top-level source files from a real Termux project directory on Android APK.
 */
export async function listTermuxProjectFiles(cwd: string): Promise<string[] | null> {
  if (!isTermuxBridgeAvailable()) return null;
  const res = await runTermuxCommand(
    "find . -maxdepth 3 -type f ! -path '*/node_modules/*' ! -path '*/.git/*' | sed 's|^\\./||' | head -n 40",
    cwd,
    "Bash"
  );
  if (!res.ok) return null;
  return res.stdout
    .split("\n")
    .map((s) => s.trim())
    .filter(Boolean);
}

export async function readTermuxFile(cwd: string, relPath: string): Promise<string | null> {
  if (!isTermuxBridgeAvailable()) return null;
  const res = await runTermuxCommand(`cat -- ${shellEscapeSingle(relPath)}`, cwd, "Bash");
  if (!res.ok) return null;
  return res.stdout;
}

export async function writeTermuxFile(
  cwd: string,
  relPath: string,
  content: string
): Promise<TermuxResult> {
  const bytes = new TextEncoder().encode(content);
  let binary = "";
  for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
  const b64 = btoa(binary);
  const cmd = `printf %s ${shellEscapeSingle(b64)} | base64 -d > ${shellEscapeSingle(relPath)}`;
  return runTermuxCommand(cmd, cwd, "Bash");
}

export async function deleteTermuxFile(cwd: string, relPath: string): Promise<TermuxResult> {
  return runTermuxCommand(`rm -f -- ${shellEscapeSingle(relPath)}`, cwd, "Bash");
}

/**
 * Extracts the executable binary token from an agent CLI command template.
 */
export function extractCliBinaryName(template: string): string {
  const cleaned = template.replaceAll("{prompt}", "").trim();
  const first = cleaned.split(/\s+/)[0] ?? "";
  return first.replace(/^["']|["']$/g, "");
}

/**
 * Probes whether configured AI CLI binaries (B08/B09/B10 and any custom CLI agents such as OpenCode)
 * are reachable in Termux (APK / HTTP Bridge / Linux Runtime), or reports sandbox preview readiness.
 * Searches standard Termux and user tool directories (~/.opencode/bin, ~/.local/bin, ~/.npm-global/bin, etc.).
 */
export async function probeAgentCliBinaries(
  cwd: string,
  cliConfig: AgentCliConfig = DEFAULT_AGENT_CLI
): Promise<Record<string, AgentCliProbeResult>> {
  const results: Record<string, AgentCliProbeResult> = {};
  const native = isTermuxBridgeAvailable();
  const entries = Object.entries(cliConfig);

  if (!native) {
    for (const [agentId, template] of entries) {
      const binary = extractCliBinaryName(template) || "bash";
      results[agentId] = {
        agentId,
        binary,
        state: "sandbox",
        detail: `Web sandbox (v APK: ${binary})`,
        installCmd: getCliInstallCommand(binary),
      };
    }
    return results;
  }

  // Batch-probe all configured binaries in ONE shell invocation with full Termux user PATH
  const probeLines = [
    `export PATH="$HOME/.opencode/bin:$HOME/.local/bin:$HOME/.npm-global/bin:$HOME/bin:$HOME/go/bin:$HOME/.cargo/bin:/data/data/com.termux/files/usr/bin:$PATH"`,
    ...entries.map(([agentId, template]) => {
      const binary = extractCliBinaryName(template) || "bash";
      return `printf '%s=%s\\n' ${shellEscapeSingle(agentId)} "$(command -v -- ${shellEscapeSingle(binary)} 2>/dev/null || true)"`;
    }),
  ];

  const batchRes = await runTermuxCommand(probeLines.join("; "), cwd, "Bash");
  const resolvedMap = new Map<string, string>();
  if (batchRes.stdout) {
    for (const rawLine of batchRes.stdout.split("\n")) {
      const idx = rawLine.indexOf("=");
      if (idx > 0) {
        resolvedMap.set(rawLine.slice(0, idx).trim(), rawLine.slice(idx + 1).trim());
      }
    }
  }

  const bridgeUnreachable =
    !batchRes.ok &&
    !batchRes.stdout.trim() &&
    Boolean(batchRes.reason || batchRes.stderr);

  for (const [agentId, template] of entries) {
    const binary = extractCliBinaryName(template) || "bash";
    const installCmd = getCliInstallCommand(binary);
    const foundPath = resolvedMap.get(agentId) ?? "";

    if (foundPath.length > 0) {
      results[agentId] = {
        agentId,
        binary,
        state: "connected",
        detail: `Připojeno: ${foundPath}`,
        installCmd,
      };
    } else if (bridgeUnreachable) {
      results[agentId] = {
        agentId,
        binary,
        state: "missing",
        detail: batchRes.stderr || `Termux bridge neodpovídá (${binary})`,
        installCmd,
      };
    } else {
      results[agentId] = {
        agentId,
        binary,
        state: "missing",
        detail: `Chybí v Termux PATH (${binary}) — nainstaluj: ${installCmd}`,
        installCmd,
      };
    }
  }

  return results;
}

export type ScriptExecutableState =
  | "checking"
  | "executable"
  | "not-executable"
  | "missing";

export type ScriptExecutableStatus = {
  scriptPath: string;
  state: ScriptExecutableState;
  resolvedPath?: string;
  interpreter?: string;
  interpreterPath?: string;
  command: string;
  detail: string;
  checkedAt: string;
  source: "termux-bridge" | "server-which";
};

/**
 * Builds a POSIX shell command using `which` to verify whether a plugin script path
 * is directly executable within the linked Termux instance (and checks interpreter availability).
 */
export function buildScriptWhichCheckCommand(
  scriptPath: string,
  interpreter: VegaScriptInterpreter = "auto"
): { command: string; safePath: string; interpreterBin: string } | null {
  const safePath = sanitizeScriptPath(scriptPath);
  if (!safePath) return null;

  const detected = detectScriptInterpreter(safePath, interpreter);
  const interpreterBin = detected === "tsx" ? "npx" : detected;
  const quotedTarget = safePath.startsWith("~/")
    ? `"$HOME/${safePath.slice(2)}"`
    : shellEscapeSingle(safePath);

  const command = [
    `T=${quotedTarget}`,
    `printf 'WHICH_SCRIPT=%s\\n' "$(which "$T" 2>/dev/null || true)"`,
    `if [ -e "$T" ]; then printf 'FILE_EXISTS=1\\n'; else printf 'FILE_EXISTS=0\\n'; fi`,
    `if [ -x "$T" ]; then printf 'FILE_EXEC=1\\n'; else printf 'FILE_EXEC=0\\n'; fi`,
    `printf 'WHICH_INTERP=%s\\n' "$(which ${shellEscapeSingle(interpreterBin)} 2>/dev/null || true)"`,
  ].join("; ");

  return { command, safePath, interpreterBin };
}

/**
 * Parses structured stdout from `buildScriptWhichCheckCommand` into a ScriptExecutableStatus.
 */
export function parseScriptWhichCheckOutput(
  stdout: string,
  exitCode: number | undefined,
  scriptPath: string,
  command: string,
  source: "termux-bridge" | "server-which" = "termux-bridge",
  interpreter?: string
): ScriptExecutableStatus {
  const fields = new Map<string, string>();
  for (const line of stdout.split("\n")) {
    const idx = line.indexOf("=");
    if (idx > 0) {
      fields.set(line.slice(0, idx).trim(), line.slice(idx + 1).trim());
    }
  }

  const whichScript = fields.get("WHICH_SCRIPT") ?? "";
  const fileExists = fields.get("FILE_EXISTS") === "1";
  const fileExec = fields.get("FILE_EXEC") === "1";
  const whichInterp = fields.get("WHICH_INTERP") ?? "";
  const checkedAt = new Date().toISOString();

  if (whichScript.length > 0 || fileExec) {
    const resolvedPath = whichScript || scriptPath;
    return {
      scriptPath,
      state: "executable",
      resolvedPath,
      interpreter,
      interpreterPath: whichInterp || undefined,
      command,
      detail: `which OK: ${resolvedPath}${whichInterp ? ` (${whichInterp})` : ""}`,
      checkedAt,
      source,
    };
  }

  if (fileExists) {
    return {
      scriptPath,
      state: "not-executable",
      resolvedPath: scriptPath,
      interpreter,
      interpreterPath: whichInterp || undefined,
      command,
      detail: `Soubor existuje, ale není spustitelný (which prázdné — spusť chmod +x ${scriptPath})`,
      checkedAt,
      source,
    };
  }

  return {
    scriptPath,
    state: "missing",
    interpreter,
    interpreterPath: whichInterp || undefined,
    command,
    detail:
      exitCode && exitCode !== 0
        ? `which: nenalezeno (${scriptPath}, exit ${exitCode})`
        : `which: cesta nenalezena (${scriptPath})`,
    checkedAt,
    source,
  };
}

/**
 * Verifies whether a script path is executable by running a real `which` check:
 * - On Android APK: runs `which` inside the linked Termux instance via Capacitor TermuxBridge.
 * - On Web / Node preview: invokes POST /api/termux/verify-script which runs a real `which` check.
 */
export async function verifyScriptExecutableInTermux(
  scriptPath: string,
  interpreter: VegaScriptInterpreter = "auto",
  cwd = "~",
  serverVerifyUrl = "/api/termux/verify-script"
): Promise<ScriptExecutableStatus> {
  const built = buildScriptWhichCheckCommand(scriptPath, interpreter);
  const checkedAt = new Date().toISOString();
  if (!built) {
    return {
      scriptPath,
      state: "missing",
      command: "which (neplatná cesta)",
      detail: "Neplatná nebo nepovolená cesta ke skriptu.",
      checkedAt,
      source: isTermuxBridgeAvailable() ? "termux-bridge" : "server-which",
    };
  }

  if (isTermuxBridgeAvailable()) {
    const res = await runTermuxCommand(built.command, cwd, "Bash");
    return parseScriptWhichCheckOutput(
      res.stdout,
      res.code,
      built.safePath,
      `which ${built.safePath}`,
      "termux-bridge",
      built.interpreterBin
    );
  }

  try {
    const response = await fetch(serverVerifyUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        scriptPath: built.safePath,
        interpreter,
        cwd,
      }),
    });
    if (response.ok) {
      const data = (await response.json()) as ScriptExecutableStatus;
      if (data && data.state) {
        return data;
      }
    }
  } catch {
    /* network unavailable */
  }

  return {
    scriptPath: built.safePath,
    state: "missing",
    interpreter: built.interpreterBin,
    command: `which ${built.safePath}`,
    detail: `Nelze ověřit (${built.safePath}) — backend ani Termux bridge neodpovídá.`,
    checkedAt,
    source: "server-which",
  };
}

/**
 * Formats a ScriptExecutableStatus into consistent badge state, label, and tooltip
 * for plugin management rows across W01 VegaVoicePanel and MemorySkillsDrawer.
 */
export function formatScriptWhichBadge(
  status?: ScriptExecutableStatus,
  scriptPath = ""
): {
  state: ScriptExecutableState;
  label: string;
  title: string;
} {
  const state: ScriptExecutableState = status?.state ?? "checking";
  const label =
    state === "executable"
      ? "which OK"
      : state === "not-executable"
        ? "chmod +x"
        : state === "missing"
          ? "chybí"
          : "which…";
  const title = status
    ? `${status.detail} (klikni pro opakování which)`
    : `Ověřuji which ${scriptPath}`;
  return { state, label, title };
}


