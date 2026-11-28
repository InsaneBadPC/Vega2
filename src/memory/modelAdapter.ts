import fs from "node:fs";
import path from "node:path";
import {
  GoogleGenAI,
  ThinkingLevel,
  Type,
  type Content,
  type FunctionDeclaration,
} from "@google/genai";
import type { ModelProfile, ModelRole, ModelsConfig } from "./types.ts";
import { callFreeCloudLlm } from "../lib/freeCloudLlm.ts";

export type NeutralToolProperty = {
  type: "string" | "number" | "boolean";
  description: string;
};

export type NeutralToolSchema = {
  name: string;
  description: string;
  properties: Record<string, NeutralToolProperty>;
  required?: string[];
};

const DEFAULT_CONFIG: ModelsConfig = {
  version: 1,
  roles: {
    chat: {
      primary: "gemini-4-hydrogen",
      fallbacks: [
        "free-cloud-openai",
        "free-cloud-qwen-coder",
        "free-cloud-llama",
        "gemini-4-neon",
        "local-vega-offline",
      ],
    },
    extractor: {
      primary: "gemini-3.1-flash-lite",
      fallbacks: ["free-cloud-openai", "gemini-4-hydrogen", "local-heuristic-extractor"],
    },
    curator: {
      primary: "gemini-4-hydrogen",
      fallbacks: ["free-cloud-openai", "gemini-4-neon", "local-heuristic-curator"],
    },
  },
  profiles: {
    "gemini-4-hydrogen": {
      id: "gemini-4-hydrogen",
      provider: "gemini",
      model_id: "gemini-4-hydrogen",
      label: "Gemini 4 Hydrogen (Rychlý chat)",
      context_budget: 32000,
      skill_cap: 1,
      max_tools: 24,
      caching: true,
      structured_output: true,
      thinking_level: "LOW",
    },
    "gemini-4-neon": {
      id: "gemini-4-neon",
      provider: "gemini",
      model_id: "gemini-4-neon",
      label: "Gemini 4 Neon (Hluboké uvažování)",
      context_budget: 64000,
      skill_cap: 1,
      max_tools: 24,
      caching: true,
      structured_output: true,
      thinking_level: "LOW",
    },
    "gemini-3.1-flash-lite": {
      id: "gemini-3.1-flash-lite",
      provider: "gemini",
      model_id: "gemini-3.1-flash-lite",
      label: "Gemini 3.1 Flash Lite (Ekonomický extraktor)",
      context_budget: 16000,
      skill_cap: 1,
      max_tools: 8,
      caching: true,
      structured_output: true,
      thinking_level: "MINIMAL",
    },
    "free-cloud-openai": {
      id: "free-cloud-openai",
      provider: "free-cloud",
      model_id: "free-cloud-openai",
      label: "GPT-4o Mini · Free Cloud LLM (Bez klíče)",
      context_budget: 32000,
      skill_cap: 1,
      max_tools: 16,
      caching: false,
      structured_output: true,
      thinking_level: "NONE",
    },
    "free-cloud-qwen-coder": {
      id: "free-cloud-qwen-coder",
      provider: "free-cloud",
      model_id: "free-cloud-qwen-coder",
      label: "Qwen 2.5 Coder 32B · Free Cloud LLM",
      context_budget: 32000,
      skill_cap: 1,
      max_tools: 16,
      caching: false,
      structured_output: true,
      thinking_level: "NONE",
    },
    "free-cloud-llama": {
      id: "free-cloud-llama",
      provider: "free-cloud",
      model_id: "free-cloud-llama",
      label: "Llama 3.3 70B · Free Cloud LLM",
      context_budget: 32000,
      skill_cap: 1,
      max_tools: 16,
      caching: false,
      structured_output: true,
      thinking_level: "NONE",
    },
    "free-cloud-mistral": {
      id: "free-cloud-mistral",
      provider: "free-cloud",
      model_id: "free-cloud-mistral",
      label: "Mistral Small 3 · Free Cloud LLM",
      context_budget: 24000,
      skill_cap: 1,
      max_tools: 14,
      caching: false,
      structured_output: true,
      thinking_level: "NONE",
    },
    "free-cloud-deepseek": {
      id: "free-cloud-deepseek",
      provider: "free-cloud",
      model_id: "free-cloud-deepseek",
      label: "DeepSeek V3 / R1 · Free Cloud LLM",
      context_budget: 32000,
      skill_cap: 1,
      max_tools: 16,
      caching: false,
      structured_output: true,
      thinking_level: "NONE",
    },
    "local-vega-offline": {
      id: "local-vega-offline",
      provider: "local",
      model_id: "local-vega-offline",
      label: "Vega Offline (Lokální NLP)",
      context_budget: 8000,
      skill_cap: 1,
      max_tools: 16,
      caching: false,
      structured_output: false,
      thinking_level: "NONE",
    },
    "local-heuristic-extractor": {
      id: "local-heuristic-extractor",
      provider: "local",
      model_id: "local-heuristic-extractor",
      label: "Deterministický lokální extraktor",
      context_budget: 4000,
      skill_cap: 1,
      max_tools: 0,
      caching: false,
      structured_output: true,
      thinking_level: "NONE",
    },
    "local-heuristic-curator": {
      id: "local-heuristic-curator",
      provider: "local",
      model_id: "local-heuristic-curator",
      label: "Deterministický lokální kurátor",
      context_budget: 4000,
      skill_cap: 1,
      max_tools: 0,
      caching: false,
      structured_output: true,
      thinking_level: "NONE",
    },
  },
};

/**
 * Lightweight deterministic YAML parser tailored for config/models.yaml.
 * Zero third-party YAML dependency needed.
 */
export function parseModelsYaml(raw: string): ModelsConfig {
  const config: ModelsConfig = {
    version: 1,
    roles: {
      chat: { ...DEFAULT_CONFIG.roles.chat, fallbacks: [...DEFAULT_CONFIG.roles.chat.fallbacks] },
      extractor: {
        ...DEFAULT_CONFIG.roles.extractor,
        fallbacks: [...DEFAULT_CONFIG.roles.extractor.fallbacks],
      },
      curator: {
        ...DEFAULT_CONFIG.roles.curator,
        fallbacks: [...DEFAULT_CONFIG.roles.curator.fallbacks],
      },
    },
    profiles: { ...DEFAULT_CONFIG.profiles },
  };

  let section: "root" | "roles" | "profiles" = "root";
  let currentRole: ModelRole | null = null;
  let currentProfile: string | null = null;
  let inFallbacks = false;

  const cleanVal = (s: string) => s.trim().replace(/^["']|["']$/g, "");

  for (const rawLine of raw.split(/\r?\n/)) {
    const trimmed = rawLine.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const indent = rawLine.length - rawLine.trimStart().length;

    if (indent === 0) {
      currentRole = null;
      currentProfile = null;
      inFallbacks = false;
      if (trimmed.startsWith("version:")) {
        const v = Number(cleanVal(trimmed.slice(8)));
        if (Number.isFinite(v)) config.version = v;
      } else if (trimmed === "roles:") {
        section = "roles";
      } else if (trimmed === "profiles:") {
        section = "profiles";
      }
      continue;
    }

    if (section === "roles") {
      if (indent === 2 && trimmed.endsWith(":")) {
        const roleName = trimmed.slice(0, -1).trim() as ModelRole;
        if (roleName === "chat" || roleName === "extractor" || roleName === "curator") {
          currentRole = roleName;
          inFallbacks = false;
          config.roles[roleName] = { primary: "", fallbacks: [] };
        }
        continue;
      }
      if (currentRole && indent >= 4) {
        if (trimmed.startsWith("primary:")) {
          config.roles[currentRole].primary = cleanVal(trimmed.slice(8));
          inFallbacks = false;
        } else if (trimmed.startsWith("fallbacks:")) {
          const rest = trimmed.slice(10).trim();
          if (rest.startsWith("[") && rest.endsWith("]")) {
            config.roles[currentRole].fallbacks = rest
              .slice(1, -1)
              .split(",")
              .map((x) => cleanVal(x))
              .filter(Boolean);
            inFallbacks = false;
          } else {
            config.roles[currentRole].fallbacks = [];
            inFallbacks = true;
          }
        } else if (inFallbacks && trimmed.startsWith("- ")) {
          config.roles[currentRole].fallbacks.push(cleanVal(trimmed.slice(2)));
        }
      }
      continue;
    }

    if (section === "profiles") {
      if (indent === 2 && trimmed.endsWith(":")) {
        currentProfile = trimmed.slice(0, -1).trim();
        config.profiles[currentProfile] = {
          id: currentProfile,
          provider: "gemini",
          model_id: currentProfile,
          label: currentProfile,
          context_budget: 32000,
          skill_cap: 1,
          max_tools: 24,
          caching: true,
          structured_output: true,
          thinking_level: "LOW",
        };
        continue;
      }
      if (currentProfile && indent >= 4) {
        const idx = trimmed.indexOf(":");
        if (idx <= 0) continue;
        const k = trimmed.slice(0, idx).trim();
        const v = cleanVal(trimmed.slice(idx + 1));
        const p = config.profiles[currentProfile];
        if (k === "provider" && (v === "gemini" || v === "free-cloud" || v === "local")) p.provider = v;
        else if (k === "model_id") p.model_id = v;
        else if (k === "label") p.label = v;
        else if (k === "context_budget") p.context_budget = Number(v) || 32000;
        else if (k === "skill_cap") p.skill_cap = Number(v) || 1;
        else if (k === "max_tools") p.max_tools = Number(v) || 24;
        else if (k === "caching") p.caching = v === "true";
        else if (k === "structured_output") p.structured_output = v === "true";
        else if (
          k === "thinking_level" &&
          (v === "NONE" || v === "MINIMAL" || v === "LOW" || v === "MEDIUM" || v === "HIGH")
        ) {
          p.thinking_level = v;
        }
      }
    }
  }

  return config;
}

export function serializeModelsYaml(config: ModelsConfig): string {
  const lines: string[] = [`version: ${config.version}`, "", "roles:"];
  for (const role of ["chat", "extractor", "curator"] as ModelRole[]) {
    const r = config.roles[role];
    lines.push(`  ${role}:`);
    lines.push(`    primary: ${r.primary}`);
    lines.push("    fallbacks:");
    for (const fb of r.fallbacks) {
      lines.push(`      - ${fb}`);
    }
  }
  lines.push("", "profiles:");
  for (const [id, p] of Object.entries(config.profiles)) {
    lines.push(`  ${id}:`);
    lines.push(`    provider: ${p.provider}`);
    lines.push(`    model_id: ${p.model_id}`);
    lines.push(`    label: "${p.label.replace(/"/g, '\\"')}"`);
    lines.push(`    context_budget: ${p.context_budget}`);
    lines.push(`    skill_cap: ${p.skill_cap}`);
    lines.push(`    max_tools: ${p.max_tools}`);
    lines.push(`    caching: ${p.caching}`);
    lines.push(`    structured_output: ${p.structured_output}`);
    lines.push(`    thinking_level: ${p.thinking_level}`);
  }
  return `${lines.join("\n")}\n`;
}

export function toGeminiFunctionDeclarations(
  tools: NeutralToolSchema[],
  maxTools?: number
): FunctionDeclaration[] {
  const limited = typeof maxTools === "number" ? tools.slice(0, maxTools) : tools;
  return limited.map((tool) => {
    const properties: Record<string, { type: Type; description: string }> = {};
    for (const [k, prop] of Object.entries(tool.properties)) {
      properties[k] = {
        type:
          prop.type === "number"
            ? Type.NUMBER
            : prop.type === "boolean"
              ? Type.BOOLEAN
              : Type.STRING,
        description: prop.description,
      };
    }
    return {
      name: tool.name,
      description: tool.description,
      parameters: {
        type: Type.OBJECT,
        properties,
        required: tool.required,
      },
    };
  });
}

function mapThinkingLevel(level: ModelProfile["thinking_level"], modelId: string): ThinkingLevel | undefined {
  if (level === "NONE") return undefined;
  // gemini-4-* does NOT support MINIMAL; map MINIMAL -> LOW safely
  if (level === "MINIMAL" && modelId.startsWith("gemini-4")) {
    return ThinkingLevel.LOW;
  }
  switch (level) {
    case "MINIMAL":
      return ThinkingLevel.MINIMAL;
    case "LOW":
      return ThinkingLevel.LOW;
    case "MEDIUM":
      return ThinkingLevel.MEDIUM;
    case "HIGH":
      return ThinkingLevel.HIGH;
  }
}

function isTransientError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err ?? "");
  return /\b(503|429|UNAVAILABLE|RESOURCE_EXHAUSTED|high demand|overloaded|timeout|ECONNRESET)\b/i.test(
    msg
  );
}

/**
 * Single Model-Specific Adapter Layer.
 * Core memory/skills logic never depends on any vendor SDK directly.
 * Switching active models mid-session only requires updating models.yaml (or calling setRolePrimary).
 */
export class ModelAdapter {
  readonly configPath: string;
  private config: ModelsConfig;
  private customGeminiRunner?: (args: {
    profile: ModelProfile;
    systemInstruction: string;
    contents: Content[];
    tools?: FunctionDeclaration[];
    responseMimeType?: string;
  }) => Promise<{ text: string; functionCalls: Array<{ id?: string; name?: string; args?: Record<string, unknown> }>; rawContent?: Content }>;

  constructor(
    agentHome: string,
    opts?: {
      repoDefaultYamlPath?: string;
      customGeminiRunner?: ModelAdapter["customGeminiRunner"];
    }
  ) {
    this.configPath = path.join(agentHome, "config", "models.yaml");
    this.customGeminiRunner = opts?.customGeminiRunner;
    this.config = this.loadOrInitConfig(opts?.repoDefaultYamlPath);
  }

  private loadOrInitConfig(repoDefaultYamlPath?: string): ModelsConfig {
    if (fs.existsSync(this.configPath)) {
      try {
        return parseModelsYaml(fs.readFileSync(this.configPath, "utf8"));
      } catch {
        /* fallback */
      }
    }
    const repoPath = repoDefaultYamlPath || path.resolve(process.cwd(), "config", "models.yaml");
    if (fs.existsSync(repoPath)) {
      try {
        const raw = fs.readFileSync(repoPath, "utf8");
        fs.mkdirSync(path.dirname(this.configPath), { recursive: true });
        fs.writeFileSync(this.configPath, raw, "utf8");
        return parseModelsYaml(raw);
      } catch {
        /* fallback */
      }
    }
    fs.mkdirSync(path.dirname(this.configPath), { recursive: true });
    fs.writeFileSync(this.configPath, serializeModelsYaml(DEFAULT_CONFIG), "utf8");
    return parseModelsYaml(serializeModelsYaml(DEFAULT_CONFIG));
  }

  reload(): ModelsConfig {
    if (fs.existsSync(this.configPath)) {
      this.config = parseModelsYaml(fs.readFileSync(this.configPath, "utf8"));
    }
    return this.config;
  }

  getConfig(): ModelsConfig {
    return this.config;
  }

  getRoleChain(role: ModelRole): ModelProfile[] {
    const mapping = this.config.roles[role];
    if (!mapping) return [];
    const ids = [mapping.primary, ...mapping.fallbacks].filter(Boolean);
    const seen = new Set<string>();
    const chain: ModelProfile[] = [];
    for (const id of ids) {
      if (seen.has(id)) continue;
      seen.add(id);
      const profile = this.config.profiles[id];
      if (profile) chain.push(profile);
    }
    return chain;
  }

  getPrimaryProfile(role: ModelRole): ModelProfile {
    const chain = this.getRoleChain(role);
    return chain[0] ?? DEFAULT_CONFIG.profiles["gemini-4-hydrogen"];
  }

  /**
   * Switches active model for a role via config file only (no code change, stateless handoff).
   */
  setRolePrimary(role: ModelRole, profileId: string): ModelsConfig {
    if (!this.config.profiles[profileId]) {
      throw new Error(`Unknown model profile: ${profileId}`);
    }
    const prev = this.config.roles[role];
    const nextFallbacks = [
      ...(prev.primary && prev.primary !== profileId ? [prev.primary] : []),
      ...prev.fallbacks.filter((id) => id !== profileId && id !== prev.primary),
    ];
    this.config.roles[role] = {
      primary: profileId,
      fallbacks: nextFallbacks,
    };
    fs.writeFileSync(this.configPath, serializeModelsYaml(this.config), "utf8");
    return this.config;
  }

  private createClient(): GoogleGenAI | null {
    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) return null;
    return new GoogleGenAI({
      apiKey,
      httpOptions: {
        headers: { "User-Agent": "aistudio-build" },
      },
    });
  }

  async generateForRole(params: {
    role: ModelRole;
    systemInstruction: string;
    contents: Content[];
    tools?: FunctionDeclaration[];
    responseMimeType?: string;
    preferredProfileId?: string;
    customEndpointUrl?: string;
    customModelName?: string;
    temperature?: number;
  }): Promise<{
    profile: ModelProfile;
    text: string;
    functionCalls: Array<{ id?: string; name?: string; args?: Record<string, unknown> }>;
    rawContent?: Content;
  }> {
    let chain = this.getRoleChain(params.role);
    if (params.preferredProfileId && this.config.profiles[params.preferredProfileId]) {
      const preferred = this.config.profiles[params.preferredProfileId];
      chain = [preferred, ...chain.filter((p) => p.id !== preferred.id)];
    }

    let lastError: unknown;

    for (const profile of chain) {
      if (profile.provider === "local") {
        // Local profiles are handled deterministically by caller
        return {
          profile,
          text: "",
          functionCalls: [],
        };
      }

      if (profile.provider === "free-cloud") {
        try {
          const messages = params.contents
            .map((c) => ({
              role: (c.role === "model" ? "assistant" : "user") as "user" | "assistant",
              text: (c.parts ?? [])
                .map((p) => (typeof p.text === "string" ? p.text : ""))
                .filter(Boolean)
                .join("\n"),
            }))
            .filter((m) => m.text.trim().length > 0);

          const freeTools = (params.tools ?? []).slice(0, profile.max_tools).map((t) => ({
            name: t.name ?? "",
            description: t.description ?? "",
          }));

          const cloudOut = await callFreeCloudLlm({
            modelId: profile.model_id,
            customEndpointUrl: params.customEndpointUrl,
            customModelName: params.customModelName,
            systemInstruction: params.systemInstruction,
            messages,
            tools: freeTools,
            temperature: params.temperature,
          });

          return {
            profile,
            text: cloudOut.text,
            functionCalls: cloudOut.functionCalls,
          };
        } catch (err) {
          lastError = err;
          continue;
        }
      }

      if (this.customGeminiRunner) {
        try {
          const out = await this.customGeminiRunner({
            profile,
            systemInstruction: params.systemInstruction,
            contents: params.contents,
            tools: params.tools?.slice(0, profile.max_tools),
            responseMimeType: params.responseMimeType,
          });
          return { profile, ...out };
        } catch (err) {
          lastError = err;
          if (!isTransientError(err)) continue;
          continue;
        }
      }

      const ai = this.createClient();
      if (!ai) {
        lastError = new Error("GEMINI_API_KEY is not configured");
        continue;
      }

      const maxAttempts = 2;
      for (let attempt = 1; attempt <= maxAttempts; attempt++) {
        try {
          const thinkingLevel = mapThinkingLevel(profile.thinking_level, profile.model_id);
          const cfg: Record<string, unknown> = {
            systemInstruction: params.systemInstruction,
          };
          if (params.tools && params.tools.length > 0 && profile.max_tools > 0) {
            cfg.tools = [{ functionDeclarations: params.tools.slice(0, profile.max_tools) }];
          }
          if (thinkingLevel) {
            cfg.thinkingConfig = { thinkingLevel };
          }
          if (params.responseMimeType && profile.structured_output) {
            cfg.responseMimeType = params.responseMimeType;
          }

          const resp = await ai.models.generateContent({
            model: profile.model_id,
            contents: params.contents,
            config: cfg,
          });

          return {
            profile,
            text: (resp.text ?? "").trim(),
            functionCalls: (resp.functionCalls ?? []).map((fc) => ({
              id: fc.id,
              name: fc.name,
              args: (fc.args as Record<string, unknown> | undefined) ?? {},
            })),
            rawContent: resp.candidates?.[0]?.content,
          };
        } catch (err) {
          lastError = err;
          if (attempt < maxAttempts && isTransientError(err)) {
            await new Promise((r) => setTimeout(r, 250 * attempt));
            continue;
          }
          break;
        }
      }
    }

    throw lastError instanceof Error
      ? lastError
      : new Error("Všechny nakonfigurované modely v řetězci selhaly.");
  }
}
