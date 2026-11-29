import { runWorkspaceBuild } from "./workspaceFs";
export type ProjectFile = {
  path: string;
  language: string;
  originalContent: string;
  content: string;
};

export type DiffLine = {
  type: "context" | "add" | "del";
  text: string;
};

export type FileDiff = {
  path: string;
  additions: number;
  deletions: number;
  lines: DiffLine[];
};

export type AgentDef = {
  id: string;
  name: string;
  icon: string;
  status: "ready" | "busy" | "offline";
  color: string;
  role: string;
};

export type TaskItem = {
  id: string;
  label: string;
  done: boolean;
  duration: string;
};

export type ChatMessage = {
  from: "user" | "agent";
  text: string;
  time: string;
  agentName?: string;
};

export type SessionRecord = {
  id: string;
  title: string;
  agent: string;
  time: string;
  messages: ChatMessage[];
};

export const AGENTS: AgentDef[] = [
  { id: "B08", name: "Kilo Code", icon: "K", status: "ready", color: "#8aa6ff", role: "Kódování & refaktor" },
  { id: "B09", name: "Antigravity", icon: "A", status: "busy", color: "#ffb85c", role: "Autonomní orchestrace" },
  { id: "B10", name: "Freebuff CLI", icon: ">_", status: "ready", color: "#69f0ae", role: "Rychlý CLI agent" },
];

export const INITIAL_FILES: ProjectFile[] = [
  {
    path: "src/agent/worker.ts",
    language: "typescript",
    originalContent: `export interface AgentTask {
  id: string;
  command: string;
  sandboxed: boolean;
}

export async function runTask(task: AgentTask) {
  if (!task.sandboxed) {
    throw new Error("Only sandboxed tasks are permitted");
  }
  return { ok: true, id: task.id };
}`,
    content: `export interface AgentTask {
  id: string;
  command: string;
  sandboxed: boolean;
  priority?: "normal" | "high";
}

export async function runTask(task: AgentTask) {
  if (!task.sandboxed) {
    throw new Error("Only sandboxed tasks are permitted");
  }
  return executeWithTelemetry(task);
}

async function executeWithTelemetry(task: AgentTask) {
  return { ok: true, id: task.id, mode: "vr-3d-cockpit" };
}`,
  },
  {
    path: "src/lib/capacitor.ts",
    language: "typescript",
    originalContent: `import type { CapacitorConfig } from "@capacitor/cli";
const config: CapacitorConfig = {
  appId: "cz.insanebadpc.vega2",
  appName: "Vega2",
  webDir: "dist/public",
  server: {
    cleartext: false,
  },
  android: {
    allowMixedContent: false,
  },
};

export default config;`,
    content: `import type { CapacitorConfig } from "@capacitor/cli";

const config: CapacitorConfig = {
  appId: "cz.insanebadpc.vega2",
  appName: "Vega2",
  webDir: "dist/public",
  server: {
    cleartext: false,
  },
  android: {
    allowMixedContent: false,
  },
};

export default config;`,
  },
  {
    path: "src/lib/termux.ts",
    language: "typescript",
    originalContent: `export type TermuxResult = {
  ok: boolean;
  stdout: string;
  stderr?: string;
  code?: number;
  reason?: string;
};

export async function runTermuxCommand(command: string, cwd = "~"): Promise<TermuxResult> {
  const native = (globalThis as { Capacitor?: any }).Capacitor;
  const plugin = native?.Plugins?.TermuxBridge;
  if (native?.isNativePlatform?.() && plugin?.runCommand) {
    return plugin.runCommand({ command, cwd });
  }
  return {
    ok: false,
    stdout: "",
    stderr: "Termux bridge není v tomto webovém preview dostupný.",
    reason: "native_bridge_missing",
  };
}`,
    content: `export type TermuxResult = {
  ok: boolean;
  stdout: string;
  stderr?: string;
  code?: number;
  reason?: string;
};

export async function runTermuxCommand(command: string, cwd = "~"): Promise<TermuxResult> {
  const native = (globalThis as { Capacitor?: any }).Capacitor;
  const plugin = native?.Plugins?.TermuxBridge;
  if (native?.isNativePlatform?.() && plugin?.runCommand) {
    return plugin.runCommand({ command, cwd });
  }
  return {
    ok: false,
    stdout: "",
    stderr: "Termux bridge není v tomto webovém preview dostupný.",
    reason: "native_bridge_missing",
  };
}`,
  },
  {
    path: "android/TermuxBridgePlugin.java",
    language: "java",
    originalContent: `// Capacitor plugin bridge for com.termux.RUN_COMMAND
@CapacitorPlugin(name = "TermuxBridge")
public class TermuxBridgePlugin extends Plugin {
  @PluginMethod
  public void runCommand(PluginCall call) {
    String cmd = call.getString("command", "").trim();
    // Exports full Termux PATH, DEBIAN_FRONTEND=noninteractive, AGENT_HOME=~/.agent
    // Allows CLI agents (kilocode, antigravity, freebuff) to run pkg/npm/pip/cargo & scripts
  }
}`,
    content: `// Capacitor plugin bridge for com.termux.RUN_COMMAND
@CapacitorPlugin(name = "TermuxBridge")
public class TermuxBridgePlugin extends Plugin {
  @PluginMethod
  public void runCommand(PluginCall call) {
    String cmd = call.getString("command", "").trim();
    // Exports full Termux PATH, DEBIAN_FRONTEND=noninteractive, AGENT_HOME=~/.agent
    // Allows CLI agents (kilocode, antigravity, freebuff) to run pkg/npm/pip/cargo & scripts
  }
}`,
  },
];

export const INITIAL_TASKS: TaskItem[] = [
  { id: "t1", label: "Inicializovat VR 3D scénu", done: true, duration: "hotovo" },
  { id: "t2", label: "Ověřit Capacitor APK konfiguraci", done: true, duration: "hotovo" },
  { id: "t3", label: "Zkontrolovat diff worker.ts", done: false, duration: "běží" },
  { id: "t4", label: "Připravit Termux bridge allowlist", done: false, duration: "čeká" },
];

/**
 * Real LCS (Longest Common Subsequence) line diff with contextual hunks.
 */
export function computeFileDiffs(files: ProjectFile[]): FileDiff[] {
  const diffs: FileDiff[] = [];

  for (const file of files) {
    if (file.originalContent === file.content) continue;
    const a = file.originalContent.length === 0 ? [] : file.originalContent.split("\n");
    const b = file.content.length === 0 ? [] : file.content.split("\n");
    const n = a.length;
    const m = b.length;

    const dp: number[][] = Array.from({ length: n + 1 }, () => new Array<number>(m + 1).fill(0));
    for (let i = n - 1; i >= 0; i--) {
      for (let j = m - 1; j >= 0; j--) {
        dp[i][j] = a[i] === b[j] ? 1 + dp[i + 1][j + 1] : Math.max(dp[i + 1][j], dp[i][j + 1]);
      }
    }

    const rawOps: DiffLine[] = [];
    let i = 0;
    let j = 0;
    let additions = 0;
    let deletions = 0;

    while (i < n && j < m) {
      if (a[i] === b[j]) {
        rawOps.push({ type: "context", text: a[i] });
        i++;
        j++;
      } else if (dp[i + 1][j] >= dp[i][j + 1]) {
        rawOps.push({ type: "del", text: a[i] });
        deletions++;
        i++;
      } else {
        rawOps.push({ type: "add", text: b[j] });
        additions++;
        j++;
      }
    }
    while (i < n) {
      rawOps.push({ type: "del", text: a[i++] });
      deletions++;
    }
    while (j < m) {
      rawOps.push({ type: "add", text: b[j++] });
      additions++;
    }

    // Keep only lines within 1 line of a change
    const keep = new Set<number>();
    rawOps.forEach((op, idx) => {
      if (op.type !== "context") {
        if (idx - 1 >= 0) keep.add(idx - 1);
        keep.add(idx);
        if (idx + 1 < rawOps.length) keep.add(idx + 1);
      }
    });

    const lines = rawOps.filter((_, idx) => keep.has(idx)).slice(0, 24);
    diffs.push({
      path: file.path,
      additions,
      deletions,
      lines,
    });
  }

  return diffs;
}

export type SandboxCommandResult = {
  output: string[];
  clear?: boolean;
  openPanel?: string;
  commitFiles?: boolean;
  resetFiles?: boolean;
  createFilePath?: string;
};

export function executeSandboxCommand(
  rawCmd: string,
  shell: "Bash" | "Zsh" | "Sh",
  files: ProjectFile[],
  activeAgentName: string,
  sessionCount: number,
  metrics: { cpu: number; ram: number; gpu: number }
): SandboxCommandResult {
  const cmd = rawCmd.trim();
  const lower = cmd.toLowerCase();

  if (lower === "clear") {
    return { output: [], clear: true };
  }
  if (lower === "help") {
    return {
      output: [
        "Dostupné příkazy:",
        "  help               Zobrazí nápovědu příkazů",
        "  ls                 Vypíše soubory projektu",
        "  cat <cesta>        Zobrazí obsah souboru",
        "  touch <cesta>      Vytvoří nový soubor v projektu",
        "  git status         Zobrazí upravené soubory",
        "  git diff           Vypíše souhrn změn",
        "  git commit -m ...  Uloží změny jako základní stav",
        "  git reset --hard   Vrátí změny na HEAD",
        "  npm run build      Simuluje produkční build → dist/public",
        "  npx cap sync       Ověří Capacitor Android APK synchronizaci",
        "  status             Aktivní agent, relace a telemetrie",
        "  clear              Vymaže terminál",
      ],
    };
  }
  if (lower === "pwd") {
    return { output: ["/data/data/com.termux/files/home/Insane_UI"] };
  }
  if (lower === "whoami") {
    return { output: ["vega2-dev (cz.insanebadpc.vega2)"] };
  }
  if (lower === "uname -a") {
    return { output: [`Linux android-vr-cockpit 6.1.0 aarch64 ${shell} Capacitor/WebGL2`] };
  }
  if (lower === "date") {
    return { output: [new Date().toLocaleString("cs-CZ")] };
  }
  if (lower.startsWith("echo ")) {
    return { output: [cmd.slice(5)] };
  }
  if (lower === "ls" || lower === "ls -la") {
    return {
      output: [
        "android/  docs/  src/  index.html  package.json  vite.config.ts",
        ...files.map((f) => `  ${f.path}${f.content !== f.originalContent ? " [upraveno]" : ""}`),
      ],
    };
  }
  if (lower.startsWith("touch ")) {
    const path = cmd.slice(6).trim();
    if (!path) return { output: ["touch: zadej cestu souboru"] };
    if (files.some((f) => f.path === path)) {
      return { output: [`touch: soubor ${path} již existuje`] };
    }
    return {
      output: [`Vytvořen soubor: ${path}`],
      createFilePath: path,
      openPanel: "W08",
    };
  }
  if (lower.startsWith("cat ")) {
    const target = cmd.slice(4).trim();
    const match = files.find((f) => f.path === target || f.path.endsWith(target));
    if (!match) {
      return { output: [`cat: ${target}: Soubor nenalezen`] };
    }
    return { output: match.content.split("\n").slice(0, 24) };
  }
  if (lower === "git status") {
    const diffs = computeFileDiffs(files);
    if (diffs.length === 0) {
      return { output: ["On branch main", "nothing to commit, working tree clean"] };
    }
    return {
      output: [
        "On branch main",
        "Changes not staged for commit:",
        ...diffs.map((d) => `  modified:   ${d.path} (+${d.additions} -${d.deletions})`),
      ],
      openPanel: "W08",
    };
  }
  if (lower === "git diff") {
    const diffs = computeFileDiffs(files);
    if (diffs.length === 0) {
      return { output: ["Žádné rozdíly oproti HEAD."] };
    }
    return {
      output: diffs.flatMap((d) => [
        `--- a/${d.path}`,
        `+++ b/${d.path}`,
        ...d.lines.map((l) => (l.type === "add" ? `+ ${l.text}` : l.type === "del" ? `- ${l.text}` : `  ${l.text}`)),
      ]),
      openPanel: "W08",
    };
  }
  if (lower.startsWith("git commit")) {
    return {
      output: ["[main 9f4c2a1] Snapshot uložen do lokálního workspace", "working tree clean"],
      commitFiles: true,
    };
  }
  if (lower === "git checkout -- ." || lower === "git reset --hard") {
    return {
      output: ["HEAD is now at original snapshot (změny vráceny)"],
      resetFiles: true,
    };
  }
  if (lower === "npm run build" || lower === "vite build") {
    return {
      output: [
        "> vega2@1.0.0 build",
        "> vite build",
        "✓ modules transformed.",
        "dist/public/index.html   0.62 kB",
        "dist/public/assets/index.js  (Three.js + React bundle)",
        "✓ built → připraveno pro Capacitor APK",
      ],
    };
  }
  if (lower.startsWith("npx cap")) {
    return {
      output: [
        "[cap] Copying web assets from dist/public to android/app/src/main/assets/public",
        "[cap] Found plugin: TermuxBridgePlugin (cz.insanebadpc.vega2)",
        "[cap] Sync finished — připraveno pro Android Studio / Gradle APK",
      ],
    };
  }
  if (lower === "status") {
    return {
      output: [
        `shell=${shell} | agent=${activeAgentName} | sessions=${sessionCount}`,
        `cpu=${metrics.cpu}% | ram=${metrics.ram}% | gpu=${metrics.gpu}%`,
      ],
    };
  }

  return {
    output: [`[${shell}] neznámý sandbox příkaz '${cmd}' — napiš 'help' pro seznam`],
  };
}

/**
 * Provede příkaz tak, že "npm run <skript>" jde na skutečný backend.
 * Když backend není dostupný, vrátí simulaci a označí to ve výstupu,
 * aby UI nikdy netvrdilo, že build proběhl, když neproběhl.
 */
export async function executeCommandWithBackend(
  rawCmd: string,
  shell: "Bash" | "Zsh" | "Sh",
  files: ProjectFile[],
  activeAgentName: string,
  sessionCount: number,
  metrics: { cpu: number; ram: number; gpu: number }
): Promise<SandboxCommandResult & { exitCode: number; real: boolean }> {
  const cmd = rawCmd.trim();
  const scriptMatch = /^npm run ([\w:-]+)$/i.exec(cmd);
  const script = scriptMatch ? scriptMatch[1] : /^vite build$/i.test(cmd) ? "build" : null;

  if (script) {
    const res = await runWorkspaceBuild(script);
    if (res.ok) {
      const out: string[] = [`> vega2@2.0.0 ${script}`];
      const stdout = res.data.stdout.split(/\r?\n/).filter((l) => l.trim().length > 0);
      out.push(...stdout.slice(-30));
      if (res.data.exitCode !== 0) {
        const err = res.data.stderr.split(/\r?\n/).filter((l) => l.trim().length > 0);
        out.push(...err.slice(-10), `✖ ${script} selhal (exit ${res.data.exitCode}) po ${res.data.durationMs} ms`);
      } else {
        out.push(`✓ ${script} dokončen za ${res.data.durationMs} ms (skutečný běh)`);
      }
      return { output: out, exitCode: res.data.exitCode, real: true };
    }
    const simulated = executeSandboxCommand(rawCmd, shell, files, activeAgentName, sessionCount, metrics);
    return {
      ...simulated,
      output: [...simulated.output, `⚠ Backend nedostupný (${res.error}) — výstup výše je SIMULACE, ne skutečný build.`],
      exitCode: -1,
      real: false,
    };
  }

  return { ...executeSandboxCommand(rawCmd, shell, files, activeAgentName, sessionCount, metrics), exitCode: 0, real: false };
}
