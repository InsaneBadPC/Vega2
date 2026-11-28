import {
  normalizeAssistantAction,
  type AssistantAction,
  type AssistantAppContext,
} from "./assistantTools";
import { runLocalVegaEngine } from "./localVegaEngine";

export type FreeCloudModelId = string;

export type FreeCloudModelProfile = {
  id: FreeCloudModelId;
  provider: "free-cloud";
  upstreamModel: string;
  label: string;
  shortLabel: string;
  description: string;
  endpointUrl: string;
};

export const FREE_CLOUD_OPENAI_ENDPOINT = "https://text.pollinations.ai/openai";
export const FREE_CLOUD_TEXT_ENDPOINT = "https://text.pollinations.ai";

export const FREE_CLOUD_MODELS: FreeCloudModelProfile[] = [
  {
    id: "free-cloud-openai",
    provider: "free-cloud",
    upstreamModel: "openai",
    label: "GPT-4o Mini · Free Cloud LLM",
    shortLabel: "Cloud Free · GPT-4o",
    description: "Bezplatný cloudový LLM poskytovatel (OpenAI GPT-4o Mini přes Pollinations Cloud, bez API klíče).",
    endpointUrl: FREE_CLOUD_OPENAI_ENDPOINT,
  },
  {
    id: "free-cloud-qwen-coder",
    provider: "free-cloud",
    upstreamModel: "qwen-coder",
    label: "Qwen 2.5 Coder 32B · Free Cloud LLM",
    shortLabel: "Cloud Free · Qwen Coder",
    description: "Bezplatný cloudový model optimalizovaný pro kódování, TypeScript, Termux a CLI agenty.",
    endpointUrl: FREE_CLOUD_OPENAI_ENDPOINT,
  },
  {
    id: "free-cloud-llama",
    provider: "free-cloud",
    upstreamModel: "llama",
    label: "Llama 3.3 70B · Free Cloud LLM",
    shortLabel: "Cloud Free · Llama 70B",
    description: "Bezplatný open-weights cloudový LLM model Meta Llama 3.3 70B Instruct.",
    endpointUrl: FREE_CLOUD_OPENAI_ENDPOINT,
  },
  {
    id: "free-cloud-mistral",
    provider: "free-cloud",
    upstreamModel: "mistral",
    label: "Mistral Small 3 · Free Cloud LLM",
    shortLabel: "Cloud Free · Mistral",
    description: "Rychlý evropský bezplatný cloudový LLM s nízkou latencí pro hlasové odpovědi Vegy.",
    endpointUrl: FREE_CLOUD_OPENAI_ENDPOINT,
  },
  {
    id: "free-cloud-deepseek",
    provider: "free-cloud",
    upstreamModel: "deepseek",
    label: "DeepSeek V3 / R1 · Free Cloud LLM",
    shortLabel: "Cloud Free · DeepSeek",
    description: "Bezplatný cloudový model s hlubokým analytickým uvažováním a architekturou.",
    endpointUrl: FREE_CLOUD_OPENAI_ENDPOINT,
  },
];

export function getFreeCloudModelById(modelId?: string | null): FreeCloudModelProfile {
  if (modelId) {
    const exact = FREE_CLOUD_MODELS.find(
      (m) => m.id === modelId || m.upstreamModel === modelId
    );
    if (exact) return exact;
  }
  return FREE_CLOUD_MODELS[0];
}

export type FreeCloudMessage = {
  role: "system" | "user" | "assistant";
  content: string;
};

export type FreeCloudToolSchema = {
  name: string;
  description: string;
  parameters?: Record<string, unknown>;
};

export type FreeCloudCallInput = {
  modelId?: string;
  customEndpointUrl?: string;
  customModelName?: string;
  systemInstruction: string;
  messages: Array<{ role: "user" | "assistant" | "model"; text: string }>;
  tools?: FreeCloudToolSchema[];
  appState?: Partial<AssistantAppContext>;
  temperature?: number;
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
};

export type FreeCloudCallOutput = {
  text: string;
  functionCalls: Array<{ id?: string; name?: string; args?: Record<string, unknown> }>;
  actions: AssistantAction[];
  modelId: string;
  providerLabel: string;
  latencyMs: number;
};

export function buildFreeCloudToolInstruction(tools?: FreeCloudToolSchema[]): string {
  if (!tools || tools.length === 0) {
    return "";
  }
  const catalog = tools
    .slice(0, 12)
    .map((t) => `- ${t.name}: ${t.description}`)
    .join("\n");

  return [
    "DOSTUPNÉ AKCE V KOKPITU (volej pouze tehdy, když uživatel žádá o akci/změnu v aplikaci, terminálu, souborech nebo VR):",
    catalog,
    "",
    "FORMÁT ODPOVĚDI:",
    "1. Vždy odpověz přirozeně, věcně a česky (1–3 věty).",
    "2. Pokud uživatel žádá o provedení akce v aplikaci, přidej na konec odpovědi jednořádkový JSON blok ve tvaru:",
    '```json\n{"actions":[{"name":"nazev_nastroje","args":{}}]}\n```',
    "Pokud jde o běžnou otázku nebo konverzaci bez ovládání aplikace, žádný JSON blok nepřidávej a pouze přirozeně odpověz.",
  ].join("\n");
}

/**
 * Extracts tool calls / actions from a Free Cloud LLM text response and cleans any trailing JSON block
 * so the user sees a clean Czech reply while the cockpit executes the parsed actions.
 */
export function parseFreeCloudResponseText(
  rawText: string,
  userPrompt?: string,
  appState?: Partial<AssistantAppContext>
): {
  cleanText: string;
  functionCalls: Array<{ id?: string; name?: string; args?: Record<string, unknown> }>;
  actions: AssistantAction[];
} {
  let working = String(rawText ?? "").trim();
  const functionCalls: Array<{ id?: string; name?: string; args?: Record<string, unknown> }> = [];
  const actions: AssistantAction[] = [];

  const pushCandidateCall = (name?: unknown, args?: unknown) => {
    if (typeof name !== "string" || !name.trim()) return;
    const rawName = name.trim();
    const mappedName = rawName === "control_panel" ? "focus_panel" : rawName;
    const safeArgs =
      args && typeof args === "object" && !Array.isArray(args)
        ? (args as Record<string, unknown>)
        : {};
    const normalized = normalizeAssistantAction({ name: mappedName, args: safeArgs });
    if (normalized) {
      // Avoid duplicate identical actions
      const sig = JSON.stringify(normalized);
      if (!actions.some((a) => JSON.stringify(a) === sig)) {
        actions.push(normalized);
        functionCalls.push({
          id: `fc_${functionCalls.length + 1}`,
          name: mappedName,
          args: safeArgs,
        });
      }
    }
  };

  // 1. Check fenced ```json ... ``` blocks
  const fencedRegex = /```(?:json)?\s*([\s\S]*?)```/gi;
  let match: RegExpExecArray | null;
  const blocksToRemove: string[] = [];

  while ((match = fencedRegex.exec(working)) !== null) {
    const candidateJson = match[1].trim();
    try {
      const parsed = JSON.parse(candidateJson) as {
        actions?: Array<{ name?: string; type?: string; args?: Record<string, unknown> }>;
        name?: string;
        type?: string;
        args?: Record<string, unknown>;
      };
      let matchedToolBlock = false;
      if (Array.isArray(parsed.actions)) {
        matchedToolBlock = true;
        for (const item of parsed.actions) {
          pushCandidateCall(item.name ?? item.type, item.args ?? item);
        }
      } else if (parsed.name || parsed.type) {
        matchedToolBlock = true;
        pushCandidateCall(parsed.name ?? parsed.type, parsed.args ?? parsed);
      }
      if (matchedToolBlock) {
        blocksToRemove.push(match[0]);
      }
    } catch {
      // Not a tool action JSON block; keep it if it's code the user asked for
    }
  }

  for (const blk of blocksToRemove) {
    working = working.replace(blk, "").trim();
  }

  // 2. Check trailing raw JSON object {"actions":[...]} without fences
  const trailingActionsMatch = working.match(/\{\s*"actions"\s*:\s*\[[\s\S]*?\]\s*\}\s*$/);
  if (trailingActionsMatch) {
    try {
      const parsed = JSON.parse(trailingActionsMatch[0]) as {
        actions?: Array<{ name?: string; type?: string; args?: Record<string, unknown> }>;
      };
      if (Array.isArray(parsed.actions)) {
        for (const item of parsed.actions) {
          pushCandidateCall(item.name ?? item.type, item.args ?? item);
        }
        working = working.slice(0, trailingActionsMatch.index).trim();
      }
    } catch {
      // ignore
    }
  }

  // 3. Hybrid deterministic action supplement: if the user issued a direct cockpit command
  // (e.g. "otevři terminál", "přepni na stereo VR") and the cloud LLM answered conversationally
  // without emitting the exact tool schema, supplement the action deterministically.
  if (actions.length === 0 && userPrompt && userPrompt.trim()) {
    const localCheck = runLocalVegaEngine(userPrompt, appState);
    if (localCheck.actions.length > 0) {
      for (const act of localCheck.actions) {
        actions.push(act);
        const { type, ...rest } = act as Record<string, unknown>;
        functionCalls.push({
          id: `hybrid_${functionCalls.length + 1}`,
          name: String(type),
          args: rest,
        });
      }
    }
  }

  return {
    cleanText: working || (actions.length > 0 ? "Příkaz byl proveden přes Cloud Free LLM." : ""),
    functionCalls,
    actions,
  };
}

/**
 * Calls the Free Cloud LLM provider (Pollinations OpenAI-compatible API with automatic fallback
 * to the Pollinations direct text API, or a custom user-configured OpenAI-compatible endpoint).
 */
export async function callFreeCloudLlm(input: FreeCloudCallInput): Promise<FreeCloudCallOutput> {
  const startTime = Date.now();
  const fetchFn = input.fetchImpl ?? globalThis.fetch;
  if (typeof fetchFn !== "function") {
    throw new Error("Fetch API není v tomto prostředí dostupné.");
  }

  const profile = getFreeCloudModelById(input.modelId);
  const customEndpoint = input.customEndpointUrl?.trim();
  const endpointUrl = customEndpoint || profile.endpointUrl;
  const upstreamModel = input.customModelName?.trim() || profile.upstreamModel;
  const providerLabel = customEndpoint
    ? `Custom Cloud · ${upstreamModel}`
    : profile.shortLabel;

  const toolInstruction = buildFreeCloudToolInstruction(input.tools);
  const fullSystemPrompt = [input.systemInstruction.trim(), toolInstruction]
    .filter(Boolean)
    .join("\n\n");

  const openAiMessages: FreeCloudMessage[] = [
    {
      role: "system",
      content: fullSystemPrompt,
    },
  ];

  for (const msg of input.messages.slice(-10)) {
    const text = String(msg.text ?? "").trim();
    if (!text) continue;
    openAiMessages.push({
      role: msg.role === "assistant" || msg.role === "model" ? "assistant" : "user",
      content: text,
    });
  }

  const lastUserPrompt =
    [...input.messages].reverse().find((m) => m.role === "user")?.text ?? "";

  const timeoutMs = Math.min(25000, Math.max(3000, input.timeoutMs ?? 14000));

  // Attempt 1: OpenAI-compatible POST endpoint (e.g., https://text.pollinations.ai/openai)
  const controller1 = new AbortController();
  const timer1 = setTimeout(() => controller1.abort(), timeoutMs);
  try {
    const response = await fetchFn(endpointUrl, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      body: JSON.stringify({
        model: upstreamModel,
        messages: openAiMessages,
        temperature: typeof input.temperature === "number" ? input.temperature : 0.4,
        private: true,
      }),
      signal: controller1.signal,
    });

    if (response.ok) {
      const contentType = response.headers.get("content-type") ?? "";
      let rawContent = "";
      const nativeToolCalls: Array<{ id?: string; name?: string; args?: Record<string, unknown> }> = [];

      if (contentType.includes("application/json")) {
        const data = (await response.json()) as {
          choices?: Array<{
            message?: {
              content?: string;
              tool_calls?: Array<{
                id?: string;
                function?: { name?: string; arguments?: string };
              }>;
            };
          }>;
          reply?: string;
          text?: string;
        };
        const firstChoice = data.choices?.[0]?.message;
        rawContent = String(firstChoice?.content ?? data.reply ?? data.text ?? "").trim();

        if (Array.isArray(firstChoice?.tool_calls)) {
          for (const tc of firstChoice.tool_calls) {
            const fnName = tc.function?.name;
            if (!fnName) continue;
            let parsedArgs: Record<string, unknown> = {};
            if (tc.function?.arguments) {
              try {
                parsedArgs = JSON.parse(tc.function.arguments) as Record<string, unknown>;
              } catch {
                parsedArgs = {};
              }
            }
            nativeToolCalls.push({
              id: tc.id,
              name: fnName,
              args: parsedArgs,
            });
          }
        }
      } else {
        rawContent = (await response.text()).trim();
      }

      if (rawContent || nativeToolCalls.length > 0) {
        const parsed = parseFreeCloudResponseText(rawContent, lastUserPrompt, input.appState);
        for (const ntc of nativeToolCalls) {
          const norm = normalizeAssistantAction({ name: ntc.name, args: ntc.args });
          if (norm) {
            parsed.actions.push(norm);
            parsed.functionCalls.push(ntc);
          }
        }
        return {
          text: parsed.cleanText,
          functionCalls: parsed.functionCalls,
          actions: parsed.actions,
          modelId: customEndpoint ? upstreamModel : profile.id,
          providerLabel,
          latencyMs: Date.now() - startTime,
        };
      }
    }
  } catch {
    // Proceed to Attempt 2 fallback if primary endpoint timed out or failed
  } finally {
    clearTimeout(timer1);
  }

  // Attempt 2: Direct Pollinations Free Cloud Text POST/GET fallback (if not using a custom endpoint)
  if (!customEndpoint) {
    const controller2 = new AbortController();
    const timer2 = setTimeout(() => controller2.abort(), Math.min(12000, timeoutMs));
    try {
      const compactPrompt = [
        "Jsi Vega, hlasový a chatovací AI asistent v 3D VR vývojářském kokpitu. Odpověz stručně a česky.",
        lastUserPrompt ? `Uživatel: ${lastUserPrompt}` : "",
      ]
        .filter(Boolean)
        .join("\n");
      const fallbackUrl = `${FREE_CLOUD_TEXT_ENDPOINT}/${encodeURIComponent(compactPrompt)}?model=${encodeURIComponent(upstreamModel)}&json=false`;
      const resp2 = await fetchFn(fallbackUrl, {
        method: "GET",
        signal: controller2.signal,
      });
      if (resp2.ok) {
        const text2 = (await resp2.text()).trim();
        if (text2) {
          const parsed = parseFreeCloudResponseText(text2, lastUserPrompt, input.appState);
          return {
            text: parsed.cleanText,
            functionCalls: parsed.functionCalls,
            actions: parsed.actions,
            modelId: profile.id,
            providerLabel,
            latencyMs: Date.now() - startTime,
          };
        }
      }
    } catch {
      // Both cloud attempts failed
    } finally {
      clearTimeout(timer2);
    }
  }

  throw new Error(`Free Cloud LLM (${providerLabel}) je momentálně nedostupný.`);
}
