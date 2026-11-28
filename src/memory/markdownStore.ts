import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { computeContentHash, scanForSecrets } from "./secretGuard.ts";
import type {
  MemoryItem,
  MemoryScope,
  MemoryType,
  SkillPermissionManifest,
  SkillRecord,
  SkillStatus,
} from "./types.ts";

export function resolveAgentHome(overrideHome?: string): string {
  const envHome = process.env.AGENT_HOME?.trim();
  const isValidEnvPath =
    Boolean(envHome) &&
    envHome!.startsWith("/") &&
    !envHome!.startsWith(process.cwd()) &&
    !/^(AQ\.|AIza|ghp_|github_pat_|sk-)/i.test(path.basename(envHome!));
  const defaultHome = path.join(os.homedir() || os.tmpdir(), ".agent");
  const target = overrideHome || (isValidEnvPath ? envHome! : defaultHome);
  try {
    fs.mkdirSync(target, { recursive: true });
    return target;
  } catch {
    const fallback = path.join(os.tmpdir(), "vega-agent-memory");
    fs.mkdirSync(fallback, { recursive: true });
    return fallback;
  }
}

export function sanitizeSlug(raw: string, fallback = "default"): string {
  const clean = raw
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 52);
  return clean || fallback;
}

/**
 * Minimal deterministic YAML frontmatter parser (handles scalars, booleans, numbers, inline arrays, simple nested objects).
 */
export function parseFrontmatter(raw: string): { meta: Record<string, unknown>; body: string } {
  const match = raw.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/);
  if (!match) return { meta: {}, body: raw.trim() };

  const yamlBlock = match[1];
  const body = match[2].trim();
  const meta: Record<string, unknown> = {};
  const lines = yamlBlock.split(/\r?\n/);

  let currentObjKey: string | null = null;
  let currentListKey: string | null = null;

  const parseScalar = (v: string): unknown => {
    const trimmed = v.trim();
    if (!trimmed || trimmed === "null" || trimmed === "~") return null;
    if (trimmed === "true") return true;
    if (trimmed === "false") return false;
    if (/^-?\d+(?:\.\d+)?$/.test(trimmed)) return Number(trimmed);
    if (trimmed.startsWith("[") && trimmed.endsWith("]")) {
      const inner = trimmed.slice(1, -1).trim();
      if (!inner) return [];
      return inner
        .split(",")
        .map((part) => part.trim().replace(/^["']|["']$/g, ""))
        .filter(Boolean);
    }
    if (
      (trimmed.startsWith('"') && trimmed.endsWith('"')) ||
      (trimmed.startsWith("'") && trimmed.endsWith("'"))
    ) {
      return trimmed.slice(1, -1).replace(/\\"/g, '"');
    }
    return trimmed;
  };

  for (const line of lines) {
    if (!line.trim() || line.trim().startsWith("#")) continue;

    const indent = line.length - line.trimStart().length;
    const trimmed = line.trim();

    if (indent >= 2 && trimmed.startsWith("- ") && currentListKey) {
      const val = parseScalar(trimmed.slice(2));
      const arr = Array.isArray(meta[currentListKey]) ? (meta[currentListKey] as unknown[]) : [];
      arr.push(val);
      meta[currentListKey] = arr;
      continue;
    }

    if (indent >= 2 && currentObjKey) {
      const colonIdx = trimmed.indexOf(":");
      if (colonIdx > 0) {
        const subKey = trimmed.slice(0, colonIdx).trim();
        const subVal = trimmed.slice(colonIdx + 1).trim();
        const obj =
          meta[currentObjKey] && typeof meta[currentObjKey] === "object" && !Array.isArray(meta[currentObjKey])
            ? (meta[currentObjKey] as Record<string, unknown>)
            : {};
        obj[subKey] = parseScalar(subVal);
        meta[currentObjKey] = obj;
      }
      continue;
    }

    currentObjKey = null;
    currentListKey = null;

    const colonIdx = trimmed.indexOf(":");
    if (colonIdx <= 0) continue;
    const key = trimmed.slice(0, colonIdx).trim();
    const rawVal = trimmed.slice(colonIdx + 1).trim();

    if (!rawVal) {
      // Peek semantics: either nested object (permissions) or list
      if (key === "permissions") {
        meta[key] = {};
        currentObjKey = key;
      } else {
        meta[key] = [];
        currentListKey = key;
      }
    } else {
      meta[key] = parseScalar(rawVal);
    }
  }

  return { meta, body };
}

function escapeYamlString(val: string): string {
  const clean = val.replace(/\r?\n/g, " ").replace(/"/g, '\\"');
  return `"${clean}"`;
}

function serializeInlineArray(items: string[]): string {
  return `[${items.map((x) => escapeYamlString(x)).join(", ")}]`;
}

export function serializeMemoryMarkdown(item: MemoryItem): string {
  const lines = [
    "---",
    `id: ${escapeYamlString(item.id)}`,
    `type: ${item.type}`,
    `scope: ${item.scope}`,
    `scope_key: ${escapeYamlString(item.scopeKey)}`,
    `title: ${escapeYamlString(item.title)}`,
    `tags: ${serializeInlineArray(item.tags)}`,
    `source: ${escapeYamlString(item.source)}`,
    `confidence: ${item.confidence}`,
    `pinned: ${item.pinned}`,
    `decay_score: ${item.decayScore}`,
    `created_at: ${escapeYamlString(item.createdAt)}`,
    `updated_at: ${escapeYamlString(item.updatedAt)}`,
    `last_used_at: ${escapeYamlString(item.lastUsedAt)}`,
    "---",
    "",
    item.text.trim(),
    "",
  ];
  return lines.join("\n");
}

export function serializeSkillMarkdown(skill: SkillRecord): string {
  const perms = skill.permissions ?? {};
  const lines = [
    "---",
    `name: ${escapeYamlString(skill.name)}`,
    `title: ${escapeYamlString(skill.title)}`,
    `description: ${escapeYamlString(skill.description)}`,
    `triggers: ${serializeInlineArray(skill.triggers)}`,
    `status: ${skill.status}`,
    `approved_script_hash: ${skill.approvedScriptHash ? escapeYamlString(skill.approvedScriptHash) : "null"}`,
    `approved_at: ${skill.approvedAt ? escapeYamlString(skill.approvedAt) : "null"}`,
    `created_at: ${escapeYamlString(skill.createdAt)}`,
    `updated_at: ${escapeYamlString(skill.updatedAt)}`,
    "permissions:",
    `  fsRead: ${serializeInlineArray(perms.fsRead ?? [])}`,
    `  fsWrite: ${serializeInlineArray(perms.fsWrite ?? [])}`,
    `  network: ${serializeInlineArray(perms.network ?? [])}`,
    `  exec: ${serializeInlineArray(perms.exec ?? [])}`,
    `  env: ${serializeInlineArray(perms.env ?? [])}`,
    "---",
    "",
    skill.body.trim(),
    "",
  ];
  return lines.join("\n");
}

export class MarkdownMemoryStore {
  readonly agentHome: string;
  readonly memoryDir: string;
  readonly skillsDir: string;
  readonly configDir: string;

  constructor(agentHome?: string) {
    this.agentHome = resolveAgentHome(agentHome);
    this.memoryDir = path.join(this.agentHome, "memory");
    this.skillsDir = path.join(this.agentHome, "skills");
    this.configDir = path.join(this.agentHome, "config");
    this.ensureStructure();
  }

  ensureStructure(): void {
    fs.mkdirSync(path.join(this.memoryDir, "global"), { recursive: true });
    fs.mkdirSync(path.join(this.memoryDir, "projects"), { recursive: true });
    fs.mkdirSync(path.join(this.memoryDir, "agents"), { recursive: true });
    fs.mkdirSync(this.skillsDir, { recursive: true });
    fs.mkdirSync(this.configDir, { recursive: true });
  }

  /**
   * Seeds initial helpful baseline memories and example skills ONLY when directory is completely empty.
   */
  seedDefaultsIfEmpty(): void {
    const existingMem = this.readAllMemories();
    if (existingMem.length === 0) {
      const now = new Date().toISOString();
      this.writeMemory({
        id: "core-language-cz",
        type: "preference",
        scope: "global",
        scopeKey: "global",
        title: "Jazyk rozhraní a asistenta",
        text: "Uživatel komunikuje česky a preferuje stručné, věcné odpovědi bez zbytečného balastu.",
        tags: ["jazyk", "cestina", "preference"],
        source: "system-seed",
        confidence: 1.0,
        pinned: true,
        decayScore: 1.0,
        createdAt: now,
        updatedAt: now,
        lastUsedAt: now,
      });
      this.writeMemory({
        id: "core-ui-w01-compact",
        type: "constraint",
        scope: "project",
        scopeKey: "vega2",
        title: "Kompaktní okno W01 pro Vegu",
        text: "Okno hlavního asistenta Vega (W01) musí vždy zůstat kompaktní v levém slotu kokpitu a nikdy nesmí zakrývat celé UI.",
        tags: ["ui", "w01", "vega", "layout"],
        source: "system-seed",
        confidence: 1.0,
        pinned: true,
        decayScore: 1.0,
        createdAt: now,
        updatedAt: now,
        lastUsedAt: now,
      });
      this.writeMemory({
        id: "core-termux-cli-agents",
        type: "architecture",
        scope: "agent",
        scopeKey: "vega",
        title: "Termux CLI agenti a sdílený MCP",
        text: "CLI agenti kilocode, antigravity a freebuff v Termuxu mohou instalovat nástroje přes pkg/npm/pip/cargo a sdílejí paměť v ~/.agent přes MCP server.",
        tags: ["termux", "cli", "mcp", "agenti"],
        source: "system-seed",
        confidence: 0.95,
        pinned: false,
        decayScore: 1.0,
        createdAt: now,
        updatedAt: now,
        lastUsedAt: now,
      });
    }

    const existingSkills = this.readAllSkills();
    if (existingSkills.length === 0) {
      const now = new Date().toISOString();
      this.writeSkill({
        name: "termux-agent-dispatch",
        title: "Delegování úkolů Termux CLI agentům",
        description:
          "Postup pro zadávání promptů a instalaci nástrojů přes CLI agenty Kilo Code, Antigravity a Freebuff v Termuxu.",
        triggers: ["termux", "kilo", "antigravity", "freebuff", "prompt", "cli", "instalace"],
        status: "active",
        hasScripts: false,
        scriptPaths: [],
        scriptHash: null,
        approvedScriptHash: null,
        approvedAt: null,
        permissions: { fsRead: ["~/.agent"], exec: ["kilocode", "antigravity", "freebuff"] },
        body: [
          "# Delegování úkolů Termux CLI agentům",
          "1. Zvol cílového agenta (`kilo` pro refaktor/kód, `antigravity` pro orchestraci, `freebuff` pro rychlý CLI zásah).",
          "2. Odešli strukturovaný prompt přes nástroj `send_agent_prompt`.",
          "3. Pokud agent potřebuje chybějící CLI balíček, povol mu instalaci (`pkg install -y`, `npm install -g`, `pip install`).",
        ].join("\n"),
        createdAt: now,
        updatedAt: now,
      });

      // Seed one scripted skill awaiting explicit user approval so the approval workflow is immediately testable & inspectable
      this.writeSkill(
        {
          name: "workspace-health-audit",
          title: "Audit prostředí a nástrojů Termuxu",
          description:
            "Skriptovaný skill, který ověří dostupnost pkg, npm, pip, cargo, git a volné paměti v Termuxu.",
          triggers: ["audit", "prostredi", "diagnostika", "nastroje", "health"],
          status: "draft",
          hasScripts: true,
          scriptPaths: ["scripts/audit.sh"],
          scriptHash: null,
          approvedScriptHash: null,
          approvedAt: null,
          permissions: {
            fsRead: ["$HOME/.agent"],
            exec: ["command", "df", "node", "git"],
          },
          body: [
            "# Audit prostředí a nástrojů",
            "Tento skill obsahuje shell skript `scripts/audit.sh` a vyžaduje explicitní schválení uživatele před prvním spuštěním.",
          ].join("\n"),
          createdAt: now,
          updatedAt: now,
        },
        {
          "scripts/audit.sh": [
            "#!/usr/bin/env bash",
            "set -euo pipefail",
            'echo "=== Termux Tooling Audit ==="',
            "for bin in pkg apt npm pip cargo node python3 git; do",
            '  printf "%-10s %s\\n" "$bin" "$(command -v "$bin" 2>/dev/null || echo missing)"',
            "done",
          ].join("\n"),
        }
      );
    }

    if (!existingSkills.some((s) => s.name === "vega-plugin-authoring")) {
      const now = new Date().toISOString();
      this.writeSkill({
        name: "vega-plugin-authoring",
        title: "Tvorba, ověřování a instalace dynamických pluginů pro Vegu",
        description:
          "Kompletní metodika pro tvorbu, smoke-testování a instalaci 5 typů dynamických pluginů (script, package, shell, http, js) přes install_tool a run_installed_tool.",
        triggers: [
          "plugin",
          "pluginy",
          "install_tool",
          "nastroj",
          "skript",
          "rozsireni",
          "smoke",
          "vytvorit",
        ],
        status: "active",
        hasScripts: false,
        scriptPaths: [],
        scriptHash: null,
        approvedScriptHash: null,
        approvedAt: null,
        permissions: {
          fsRead: ["~/.agent/plugins"],
          fsWrite: ["~/.agent/plugins"],
          exec: ["bash", "python3", "node", "pkg", "npm", "pip"],
        },
        body: [
          "# Tvorba a instalace pluginů pro Vegu (Dynamic Plugin Engine)",
          "Vega podporuje 5 typů dynamických pluginů instalovaných přes akci `install_tool` a spouštěných přes `run_installed_tool`:",
          "1. `script` (Bash / Python / Node.js skript do `~/.agent/plugins/<name>.<ext>`, `chmod +x`, spouštěný s JSON `VEGA_ARGS_JSON` a `{{klic}}` šablonami).",
          "2. `package` (Termux CLI balíček přes `pkg` / `apt` / `npm` / `pip`, ověřený přes `which <binary>` a spouštěný přes `commandTemplate`).",
          "3. `shell` (Termux shell šablona s bezpečným escapováním `{{arg}}`).",
          "4. `http` (REST / Webhook / API konektor s metodou `GET`/`POST`, `urlTemplate`, `headers` a `bodyTemplate`).",
          "5. `js` (Lokální sandboxovaný JavaScript s přístupem k `args`, `context` a `fetch`).",
          "",
          "## Povinná pravidla při tvorbě pluginu",
          "- Název `name` musí být `snake_case` (`^[a-z][a-z0-9_]{2,39}$`) a nesmí kolidovat s vestavěnými nástroji.",
          "- Vždy přidej `testArgs` (např. `{\"target\": \"test\"}`), aby po schválení uživatelem (Tier 3) proběhl automatický Smoke Test (`runPluginSmokeTest`). Pokud smoke test selže, plugin se automaticky rollbackne.",
          "- Pro kontrolu všech nainstalovaných pluginů použij `tool_test` s `{\"name\": \"all\"}`.",
        ].join("\n"),
        createdAt: now,
        updatedAt: now,
      });
    }
  }

  getMemoryFilePath(scope: MemoryScope, scopeKey: string, id: string): string {
    const safeId = sanitizeSlug(id, `mem-${Date.now()}`);
    if (scope === "global") {
      return path.join(this.memoryDir, "global", `${safeId}.md`);
    }
    const safeScopeKey = sanitizeSlug(scopeKey, "default");
    const folder = scope === "project" ? "projects" : "agents";
    const dir = path.join(this.memoryDir, folder, safeScopeKey);
    fs.mkdirSync(dir, { recursive: true });
    return path.join(dir, `${safeId}.md`);
  }

  writeMemory(
    input: Omit<MemoryItem, "filePath" | "contentHash"> & { filePath?: string }
  ): MemoryItem {
    const secretCheck = scanForSecrets(`${input.title}\n${input.text}`);
    if (secretCheck.hasSecret) {
      throw new Error(`Security violation: secret rejected (${secretCheck.reasons.join(", ")})`);
    }
    const filePath = input.filePath || this.getMemoryFilePath(input.scope, input.scopeKey, input.id);
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    const contentHash = computeContentHash(`${input.title}\n${input.text}`);
    const fullItem: MemoryItem = {
      ...input,
      filePath,
      contentHash,
    };
    fs.writeFileSync(filePath, serializeMemoryMarkdown(fullItem), "utf8");
    return fullItem;
  }

  deleteMemoryByFile(filePath: string): boolean {
    try {
      if (fs.existsSync(filePath)) {
        fs.unlinkSync(filePath);
        return true;
      }
      return false;
    } catch {
      return false;
    }
  }

  readAllMemories(): MemoryItem[] {
    const files: string[] = [];
    const walk = (dir: string) => {
      if (!fs.existsSync(dir)) return;
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) walk(full);
        else if (entry.isFile() && entry.name.endsWith(".md")) files.push(full);
      }
    };
    walk(this.memoryDir);

    const items: MemoryItem[] = [];
    for (const filePath of files) {
      try {
        const raw = fs.readFileSync(filePath, "utf8");
        const { meta, body } = parseFrontmatter(raw);
        const rel = path.relative(this.memoryDir, filePath).split(path.sep);
        let inferredScope: MemoryScope = "global";
        let inferredScopeKey = "global";
        if (rel[0] === "projects" && rel[1]) {
          inferredScope = "project";
          inferredScopeKey = rel[1];
        } else if (rel[0] === "agents" && rel[1]) {
          inferredScope = "agent";
          inferredScopeKey = rel[1];
        }

        const scope = (meta.scope as MemoryScope) || inferredScope;
        const scopeKey = String(meta.scope_key || inferredScopeKey);
        const id = String(meta.id || path.basename(filePath, ".md"));
        const title = String(meta.title || id);
        const now = new Date().toISOString();

        items.push({
          id,
          type: ((meta.type as MemoryType) || "fact") as MemoryType,
          scope,
          scopeKey,
          title,
          text: body,
          tags: Array.isArray(meta.tags) ? meta.tags.map(String) : [],
          source: String(meta.source || "markdown"),
          confidence: typeof meta.confidence === "number" ? meta.confidence : 0.9,
          pinned: meta.pinned === true,
          decayScore: typeof meta.decay_score === "number" ? meta.decay_score : 1.0,
          createdAt: String(meta.created_at || now),
          updatedAt: String(meta.updated_at || now),
          lastUsedAt: String(meta.last_used_at || now),
          filePath,
          contentHash: computeContentHash(`${title}\n${body}`),
        });
      } catch {
        /* skip malformed markdown file */
      }
    }
    return items;
  }

  /**
   * Computes deterministic SHA-256 hash over all scripts inside a skill's scripts/ directory.
   */
  computeSkillScriptsHash(skillDir: string): { scriptPaths: string[]; scriptHash: string | null } {
    const scriptsDir = path.join(skillDir, "scripts");
    if (!fs.existsSync(scriptsDir)) {
      return { scriptPaths: [], scriptHash: null };
    }
    const found: string[] = [];
    const walk = (dir: string) => {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) walk(full);
        else if (entry.isFile()) found.push(full);
      }
    };
    walk(scriptsDir);
    found.sort();
    if (found.length === 0) return { scriptPaths: [], scriptHash: null };

    const hash = crypto.createHash("sha256");
    const relPaths: string[] = [];
    for (const f of found) {
      const rel = path.relative(skillDir, f).replace(/\\/g, "/");
      relPaths.push(rel);
      hash.update(rel);
      hash.update("\0");
      hash.update(fs.readFileSync(f));
      hash.update("\0");
    }
    return { scriptPaths: relPaths, scriptHash: hash.digest("hex") };
  }

  writeSkill(
    input: Omit<SkillRecord, "filePath" | "contentHash">,
    scripts?: Record<string, string>
  ): SkillRecord {
    const safeName = sanitizeSlug(input.name, `skill-${Date.now()}`);
    const skillDir = path.join(this.skillsDir, safeName);
    fs.mkdirSync(skillDir, { recursive: true });

    if (scripts) {
      const scriptsBaseDir = path.resolve(skillDir, "scripts");
      for (const [relPath, content] of Object.entries(scripts)) {
        const normalizedRel = String(relPath ?? "")
          .replace(/\\/g, "/")
          .replace(/^\/+/, "");
        if (!normalizedRel || normalizedRel.includes("..")) continue;
        const subPath = normalizedRel.startsWith("scripts/")
          ? normalizedRel.slice("scripts/".length)
          : normalizedRel;
        if (!subPath) continue;
        const fullScript = path.resolve(scriptsBaseDir, subPath);
        if (!fullScript.startsWith(scriptsBaseDir + path.sep)) continue;
        fs.mkdirSync(path.dirname(fullScript), { recursive: true });
        fs.writeFileSync(fullScript, String(content ?? ""), "utf8");
      }
    }

    const { scriptPaths, scriptHash } = this.computeSkillScriptsHash(skillDir);
    const hasScripts = scriptPaths.length > 0;
    // Security invariant: scripted skills are NEVER auto-activated without matching approvedScriptHash
    let status: SkillStatus = input.status;
    if (hasScripts && (!input.approvedScriptHash || input.approvedScriptHash !== scriptHash)) {
      if (status === "active" || status === "probation") {
        status = "draft";
      }
    }

    const filePath = path.join(skillDir, "SKILL.md");
    const fullRecord: SkillRecord = {
      ...input,
      name: safeName,
      status,
      hasScripts,
      scriptPaths,
      scriptHash,
      filePath,
      contentHash: computeContentHash(`${input.title}\n${input.description}\n${input.body}\n${scriptHash ?? ""}`),
    };
    fs.writeFileSync(filePath, serializeSkillMarkdown(fullRecord), "utf8");
    return fullRecord;
  }

  readAllSkills(): SkillRecord[] {
    if (!fs.existsSync(this.skillsDir)) return [];
    const results: SkillRecord[] = [];
    for (const entry of fs.readdirSync(this.skillsDir, { withFileTypes: true })) {
      if (!entry.isDirectory()) continue;
      const skillDir = path.join(this.skillsDir, entry.name);
      const skillMd = path.join(skillDir, "SKILL.md");
      if (!fs.existsSync(skillMd)) continue;
      try {
        const raw = fs.readFileSync(skillMd, "utf8");
        const { meta, body } = parseFrontmatter(raw);
        const { scriptPaths, scriptHash } = this.computeSkillScriptsHash(skillDir);
        const hasScripts = scriptPaths.length > 0;
        const approvedScriptHash =
          typeof meta.approved_script_hash === "string" && meta.approved_script_hash
            ? meta.approved_script_hash
            : null;
        const permsRaw =
          meta.permissions && typeof meta.permissions === "object"
            ? (meta.permissions as Record<string, unknown>)
            : {};
        const toStrArr = (v: unknown) => (Array.isArray(v) ? v.map(String) : []);
        const permissions: SkillPermissionManifest = {
          fsRead: toStrArr(permsRaw.fsRead),
          fsWrite: toStrArr(permsRaw.fsWrite),
          network: toStrArr(permsRaw.network),
          exec: toStrArr(permsRaw.exec),
          env: toStrArr(permsRaw.env),
        };
        const now = new Date().toISOString();
        const name = String(meta.name || entry.name);
        const title = String(meta.title || name);
        const description = String(meta.description || "");
        let status = (meta.status as SkillStatus) || "draft";
        if (hasScripts && approvedScriptHash !== scriptHash && status === "active") {
          status = "draft";
        }

        results.push({
          name,
          title,
          description,
          triggers: Array.isArray(meta.triggers) ? meta.triggers.map(String) : [],
          status,
          hasScripts,
          scriptPaths,
          scriptHash,
          approvedScriptHash,
          approvedAt: typeof meta.approved_at === "string" ? meta.approved_at : null,
          permissions,
          body,
          filePath: skillMd,
          contentHash: computeContentHash(`${title}\n${description}\n${body}\n${scriptHash ?? ""}`),
          createdAt: String(meta.created_at || now),
          updatedAt: String(meta.updated_at || now),
        });
      } catch {
        /* skip malformed skill */
      }
    }
    return results;
  }
}
