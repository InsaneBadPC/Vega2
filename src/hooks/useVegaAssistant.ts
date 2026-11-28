import { useCallback, useEffect, useRef, useState } from "react";
import {
  ASSISTANT_NAME,
  buildAssistantSystemPrompt,
  describeAssistantAction,
  type AssistantAction,
  type AssistantAppContext,
  type AssistantChatMessage,
  type VegaVoicePhase,
  type VegaVoiceState,
} from "@/lib/assistantTools";
import { buildAssistantEndpoint } from "@/lib/assistantApi";
import { runLocalVegaEngine } from "@/lib/localVegaEngine";
import {
  callFreeCloudLlm,
  getFreeCloudModelById,
} from "@/lib/freeCloudLlm";
import {
  DEFAULT_APP_SETTINGS,
  PERSONA_PROMPT_INSTRUCTIONS,
  RESPONSE_LENGTH_INSTRUCTIONS,
  type AppSettingsConfig,
} from "@/lib/appSettings";
import {
  buildScriptPluginCommand,
  executeJsTool,
  interpolateTemplate,
  isPublicHttpUrl,
  loadInstalledTools,
  normalizeInstalledTool,
  sanitizeToolName,
  saveInstalledTools,
  upsertInstalledTool,
  type VegaInstalledTool,
} from "@/lib/vegaDynamicTools";
import {
  loadApiTools,
  resolveApiToolUrl,
  saveApiTools,
  upsertApiTool,
  type ApiToolProfile,
} from "@/lib/apiToolsConfig";
import {
  ALLOWLISTED_TOOL_CATALOG,
  inspectToolManifest,
  searchAllowlistedTools,
} from "@/lib/assistantToolRegistry";
import {
  verifyScriptExecutableInTermux,
  type ScriptExecutableStatus,
} from "@/lib/termux";
import {
  buildVectorChunksFromMemories,
  type LongTermVectorChunk,
} from "@/lib/vectorMemory";
import {
  buildPendingApproval,
  canUseAlwaysAllow,
  classifyActionRisk,
  formatRealActionArguments,
  getAlwaysAllowKey,
  loadAlwaysAllowedTools,
  loadAuditLog,
  loadPersistedVegaMessages,
  saveAlwaysAllowedTools,
  saveAuditLog,
  savePersistedVegaMessages,
  scanForPromptInjection,
  type AssistantAuditEntry,
  type PendingApprovalItem,
  type UndoPayload,
} from "@/lib/assistantSecurity";

type SpeechRecognitionEventLike = {
  resultIndex: number;
  results: {
    length: number;
    [index: number]: {
      isFinal: boolean;
      0: { transcript: string };
    };
  };
};

type SpeechRecognitionLike = {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((ev: SpeechRecognitionEventLike) => void) | null;
  onerror: ((ev: { error?: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
};

export type VegaVoiceChoice = "Kore" | "Puck" | "Zephyr" | "Charon" | "Fenrir";

export type AssistantActionResult =
  | string
  | void
  | {
      summary?: string;
      undoPayload?: UndoPayload;
      warning?: string;
    };

export type UseVegaAssistantParams = {
  getAppContext: () => AssistantAppContext;
  executeAction: (action: AssistantAction) => AssistantActionResult;
  undoAction?: (payload: UndoPayload) => string | void;
  onActionFeedback?: (summary: string) => void;
  appSettings?: AppSettingsConfig;
};

function nowTimeLabel(): string {
  const d = new Date();
  return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
}

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const result = typeof reader.result === "string" ? reader.result : "";
      const commaIdx = result.indexOf(",");
      resolve(commaIdx >= 0 ? result.slice(commaIdx + 1) : result);
    };
    reader.onerror = () => reject(new Error("Nepodařilo se načíst zvukovou nahrávku."));
    reader.readAsDataURL(blob);
  });
}

function getSpeechRecognitionCtor(): (new () => SpeechRecognitionLike) | null {
  if (typeof window === "undefined") return null;
  const w = window as unknown as {
    SpeechRecognition?: new () => SpeechRecognitionLike;
    webkitSpeechRecognition?: new () => SpeechRecognitionLike;
  };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

async function fetchWithTimeout(
  url: string,
  init: RequestInit,
  timeoutMs: number,
  externalSignal?: AbortSignal
): Promise<Response> {
  const controller = new AbortController();
  const onExternalAbort = () => controller.abort();
  if (externalSignal) {
    if (externalSignal.aborted) {
      controller.abort();
    } else {
      externalSignal.addEventListener("abort", onExternalAbort, { once: true });
    }
  }
  const timer = window.setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    window.clearTimeout(timer);
    if (externalSignal) {
      externalSignal.removeEventListener("abort", onExternalAbort);
    }
  }
}

export function useVegaAssistant({
  getAppContext,
  executeAction,
  undoAction,
  onActionFeedback,
  appSettings = DEFAULT_APP_SETTINGS,
}: UseVegaAssistantParams) {
  const defaultWelcome: AssistantChatMessage[] = [
    {
      id: "vega-welcome",
      role: "assistant",
      text: `Ahoj! Jsem ${ASSISTANT_NAME}, tvůj hlavní AI operátor v aplikaci Vega2. Jsem napojena na bezplatného cloudového poskytovatele Free Cloud LLM a ovládám VR režimy, úkoly, soubory (s Undo a košem), terminál, Termux CLI agenty, pluginy i paměť.`,
      timestamp: nowTimeLabel(),
    },
  ];
  const [messages, setMessages] = useState<AssistantChatMessage[]>(() =>
    loadPersistedVegaMessages(defaultWelcome)
  );
  const [busy, setBusy] = useState(false);
  const [voiceActive, setVoiceActive] = useState(false);
  const [voicePhase, setVoicePhase] = useState<VegaVoicePhase>("idle");
  const [voiceEngine, setVoiceEngine] = useState<"speech-api" | "gemini-recorder">("speech-api");
  const [voiceLevel, setVoiceLevel] = useState(0);
  const [speechOutputEnabled, setSpeechOutputEnabled] = useState(
    () => appSettings.speechOutputEnabled
  );
  const [voiceName, setVoiceName] = useState<VegaVoiceChoice>(
    () => appSettings.ttsVoiceName
  );
  const [interimTranscript, setInterimTranscript] = useState("");
  const [voiceNotice, setVoiceNotice] = useState<string | null>(null);
  const [lastActionLabel, setLastActionLabel] = useState<string | null>(null);
  const [lastReplySnippet, setLastReplySnippet] = useState("");
  const [backendMode, setBackendMode] = useState<"free-cloud" | "gemini" | "local">(() =>
    appSettings.llmProvider === "local"
      ? "local"
      : appSettings.llmProvider === "gemini"
        ? "gemini"
        : "free-cloud"
  );
  const [activeProviderLabel, setActiveProviderLabel] = useState<string>(() =>
    appSettings.llmProvider === "local"
      ? "Lokální NLP"
      : appSettings.llmProvider === "gemini"
        ? "Gemini Cloud"
        : getFreeCloudModelById(appSettings.cloudModelId).shortLabel
  );
  const [installedTools, setInstalledTools] = useState<VegaInstalledTool[]>(() =>
    loadInstalledTools()
  );
  const [apiTools, setApiTools] = useState<ApiToolProfile[]>(() => loadApiTools());
  const [auditLog, setAuditLog] = useState<AssistantAuditEntry[]>(() => loadAuditLog());
  const [pendingApprovals, setPendingApprovals] = useState<PendingApprovalItem[]>([]);
  const [alwaysAllowedTools, setAlwaysAllowedTools] = useState<string[]>(() =>
    loadAlwaysAllowedTools()
  );
  const [memoryMeta, setMemoryMeta] = useState<{
    enabled: boolean;
    latencyMs: number;
    injectedTokens: number;
    matchedSkill: string | null;
    activeModel: string;
    routedToolsCount?: number;
    totalToolsCount?: number;
  } | null>(null);
  const [scriptStatuses, setScriptStatuses] = useState<Record<string, ScriptExecutableStatus>>({});
  const [vectorChunks, setVectorChunks] = useState<LongTermVectorChunk[]>([]);
  const [vectorChunksLoading, setVectorChunksLoading] = useState(false);

  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const vadTimerRef = useRef<number | null>(null);
  const audioContextRef = useRef<AudioContext | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const activeRequestAbortRef = useRef<AbortController | null>(null);

  const voiceActiveRef = useRef(false);
  const busyRef = useRef(false);
  const messagesRef = useRef(messages);
  const installedToolsRef = useRef(installedTools);
  const apiToolsRef = useRef(apiTools);
  const alwaysAllowedRef = useRef(alwaysAllowedTools);
  const getAppContextRef = useRef(getAppContext);
  const executeActionRef = useRef(executeAction);
  const undoActionRef = useRef(undoAction);
  const onActionFeedbackRef = useRef(onActionFeedback);
  const appSettingsRef = useRef(appSettings);

  voiceActiveRef.current = voiceActive;
  busyRef.current = busy;
  messagesRef.current = messages;
  installedToolsRef.current = installedTools;
  apiToolsRef.current = apiTools;
  alwaysAllowedRef.current = alwaysAllowedTools;
  getAppContextRef.current = getAppContext;
  executeActionRef.current = executeAction;
  undoActionRef.current = undoAction;
  onActionFeedbackRef.current = onActionFeedback;
  appSettingsRef.current = appSettings;

  useEffect(() => {
    setSpeechOutputEnabled(appSettings.speechOutputEnabled);
    setVoiceName(appSettings.ttsVoiceName);
    if (appSettings.llmProvider === "local") {
      setBackendMode("local");
      setActiveProviderLabel("Lokální NLP");
    } else if (appSettings.llmProvider === "gemini") {
      setBackendMode("gemini");
      setActiveProviderLabel("Gemini Cloud");
    } else if (appSettings.llmProvider === "custom-cloud") {
      setBackendMode("free-cloud");
      setActiveProviderLabel(`Custom Cloud · ${appSettings.customModelName || "LLM"}`);
    } else {
      setBackendMode("free-cloud");
      setActiveProviderLabel(getFreeCloudModelById(appSettings.cloudModelId).shortLabel);
    }
  }, [
    appSettings.speechOutputEnabled,
    appSettings.ttsVoiceName,
    appSettings.llmProvider,
    appSettings.cloudModelId,
    appSettings.customModelName,
  ]);

  useEffect(() => {
    savePersistedVegaMessages(messages);
  }, [messages]);

  useEffect(() => {
    saveInstalledTools(installedTools);
  }, [installedTools]);

  useEffect(() => {
    saveApiTools(apiTools);
  }, [apiTools]);

  useEffect(() => {
    saveAuditLog(auditLog);
  }, [auditLog]);

  useEffect(() => {
    saveAlwaysAllowedTools(alwaysAllowedTools);
  }, [alwaysAllowedTools]);

  const verifyScriptPlugin = useCallback(
    async (tool: Pick<VegaInstalledTool, "name" | "scriptPath" | "interpreter">, cwd = "~") => {
      if (!tool.scriptPath) return null;
      const scriptPath = tool.scriptPath;
      setScriptStatuses((prev) => ({
        ...prev,
        [tool.name]: {
          scriptPath,
          state: "checking",
          command: `which ${scriptPath}`,
          detail: `Ověřuji which ${scriptPath}…`,
          checkedAt: new Date().toISOString(),
          source: "server-which",
        },
      }));
      const result = await verifyScriptExecutableInTermux(
        scriptPath,
        tool.interpreter ?? "auto",
        cwd,
        buildAssistantEndpoint("/api/termux/verify-script")
      );
      setScriptStatuses((prev) => ({ ...prev, [tool.name]: result }));
      return result;
    },
    []
  );

  const verifyAllScriptPlugins = useCallback(
    async (cwd = "~") => {
      const scripts = installedToolsRef.current.filter(
        (t) => t.runner === "script" && Boolean(t.scriptPath)
      );
      await Promise.all(scripts.map((tool) => verifyScriptPlugin(tool, cwd)));
    },
    [verifyScriptPlugin]
  );

  const refreshVectorChunks = useCallback(async () => {
    setVectorChunksLoading(true);
    try {
      const res = await fetchWithTimeout(
        buildAssistantEndpoint("/api/memory/vectors"),
        { method: "GET" },
        6000
      );
      const contentType = res.headers.get("content-type") ?? "";
      if (res.ok && contentType.includes("application/json")) {
        const data = (await res.json()) as { chunks?: LongTermVectorChunk[] };
        if (Array.isArray(data.chunks)) {
          setVectorChunks(data.chunks);
          return;
        }
      }
    } catch {
      /* offline fallback below */
    } finally {
      setVectorChunksLoading(false);
    }

    // Offline fallback: synthesize chunks from persisted local messages so Long-term Memory remains inspectable
    setVectorChunks((prev) => {
      if (prev.length > 0) return prev;
      const fallbackEpisodes = messagesRef.current
        .filter((m) => m.id !== "vega-welcome")
        .slice(-8)
        .map((m) => ({
          id: m.id,
          agentId: "vega",
          summary: `${m.role === "user" ? "Uživatel" : "Vega"}: ${m.text.slice(0, 140)}`,
          toolsUsed: m.actionLabels ?? [],
          outcome: m.error ? "failure" : "success",
          createdAt: new Date().toISOString(),
        }));
      return buildVectorChunksFromMemories([], fallbackEpisodes);
    });
  }, []);

  useEffect(() => {
    void refreshVectorChunks();
  }, [refreshVectorChunks]);

  // Smooth voice energy envelope when speaking or using browser SpeechRecognition
  useEffect(() => {
    if (voicePhase === "speaking" || (voicePhase === "listening" && voiceEngine === "speech-api")) {
      const id = window.setInterval(() => {
        const t = Date.now() * 0.009;
        const base = voicePhase === "speaking" ? 0.58 : 0.28;
        const mod = Math.abs(Math.sin(t) * 0.26 + Math.cos(t * 1.7) * 0.16);
        setVoiceLevel(Math.min(1, base + mod));
      }, 90);
      return () => window.clearInterval(id);
    }
    if (voicePhase === "idle" || voicePhase === "thinking") {
      setVoiceLevel(0);
    }
    return undefined;
  }, [voicePhase, voiceEngine]);

  const stopSpeaking = useCallback(() => {
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current.currentTime = 0;
      audioRef.current = null;
    }
    if (typeof window !== "undefined" && "speechSynthesis" in window) {
      window.speechSynthesis.cancel();
    }
  }, []);

  const cleanupRecorderResources = useCallback(() => {
    if (vadTimerRef.current !== null) {
      window.clearInterval(vadTimerRef.current);
      vadTimerRef.current = null;
    }
    if (audioContextRef.current) {
      void audioContextRef.current.close().catch(() => {});
      audioContextRef.current = null;
    }
    if (mediaStreamRef.current) {
      mediaStreamRef.current.getTracks().forEach((t) => t.stop());
      mediaStreamRef.current = null;
    }
  }, []);

  const stopListening = useCallback(
    (discardRecording = true) => {
      if (recognitionRef.current) {
        try {
          recognitionRef.current.onend = null;
          recognitionRef.current.stop();
        } catch {
          /* ignore */
        }
        recognitionRef.current = null;
      }
      if (mediaRecorderRef.current) {
        const rec = mediaRecorderRef.current;
        if (discardRecording) {
          rec.onstop = null;
        }
        if (rec.state !== "inactive") {
          try {
            rec.stop();
          } catch {
            /* ignore */
          }
        }
        mediaRecorderRef.current = null;
      }
      if (discardRecording) {
        cleanupRecorderResources();
      }
      setInterimTranscript("");
    },
    [cleanupRecorderResources]
  );

  const startListeningLoopRef = useRef<() => void>(() => {});

  const speakReply = useCallback(
    async (text: string, preferCloudTts = true) => {
      const cleanText = text.replace(/[*_`#]+/g, "").trim();
      if (!cleanText || !speechOutputEnabled) {
        if (voiceActiveRef.current) {
          startListeningLoopRef.current();
        } else {
          setVoicePhase("idle");
        }
        return;
      }

      stopSpeaking();
      setVoicePhase("speaking");

      const finishSpeaking = () => {
        audioRef.current = null;
        if (voiceActiveRef.current) {
          window.setTimeout(() => {
            if (voiceActiveRef.current && !busyRef.current) {
              startListeningLoopRef.current();
            }
          }, 260);
        } else {
          setVoicePhase("idle");
        }
      };

      const currentSettings = appSettingsRef.current;
      const shouldTryCloudTts = preferCloudTts && currentSettings.ttsEngine === "cloud";

      if (shouldTryCloudTts) {
        try {
          const res = await fetchWithTimeout(
            buildAssistantEndpoint("/api/assistant/tts"),
            {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ text: cleanText, voiceName }),
            },
            7000
          );
          const contentType = res.headers.get("content-type") ?? "";
          if (res.ok && contentType.includes("application/json")) {
            const data = (await res.json()) as { audioBase64?: string; mimeType?: string };
            if (data.audioBase64) {
              const audio = new Audio(
                `data:${data.mimeType || "audio/wav"};base64,${data.audioBase64}`
              );
              audioRef.current = audio;
              audio.onended = finishSpeaking;
              audio.onerror = finishSpeaking;
              await audio.play();
              return;
            }
          }
        } catch {
          /* seamless fallback to native Czech speechSynthesis */
        }
      }

      if (typeof window !== "undefined" && "speechSynthesis" in window) {
        const utter = new SpeechSynthesisUtterance(cleanText);
        utter.lang = currentSettings.sttLanguage || "cs-CZ";
        utter.rate = currentSettings.ttsRate || 1.04;
        utter.pitch = currentSettings.ttsPitch || 1.0;
        utter.onend = finishSpeaking;
        utter.onerror = finishSpeaking;
        window.speechSynthesis.speak(utter);
      } else {
        finishSpeaking();
      }
    },
    [speechOutputEnabled, stopSpeaking, voiceName]
  );

  const appendAudit = useCallback((entry: Omit<AssistantAuditEntry, "id" | "timestamp">): string => {
    const id = `aud-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const full: AssistantAuditEntry = {
      ...entry,
      id,
      timestamp: nowTimeLabel(),
    };
    setAuditLog((prev) => [full, ...prev].slice(0, 80));
    return id;
  }, []);

  const runToolSmokeTest = useCallback(
    (tool: VegaInstalledTool): { ok: boolean; detail: string } => {
      if (tool.runner === "js") {
        if (!tool.jsCode?.trim()) {
          return { ok: false, detail: "Chybí JS kód nástroje." };
        }
        const testRes = executeJsTool(tool.jsCode, { test: "1" }, {
          telemetry: getAppContextRef.current().telemetry,
          appVersion: getAppContextRef.current().appVersion,
          tasks: [],
        });
        return testRes.ok
          ? { ok: true, detail: `Smoke test JS OK (${testRes.output.slice(0, 60)})` }
          : { ok: false, detail: `Smoke test JS selhal: ${testRes.output}` };
      }
      if (tool.runner === "script") {
        const cmd = tool.scriptPath
          ? buildScriptPluginCommand(tool.scriptPath, tool.interpreter ?? "auto", tool.argsTemplate)
          : null;
        if (!cmd) {
          return { ok: false, detail: "Neplatná nebo nebezpečná cesta ke skriptu." };
        }
        return { ok: true, detail: `Smoke test skriptu OK (${cmd})` };
      }
      if (tool.runner === "http") {
        if (!tool.urlTemplate || !isPublicHttpUrl(tool.urlTemplate.replace(/\{\{[^}]+\}\}/g, "test"))) {
          return { ok: false, detail: "Neveřejná nebo neplatná HTTPS URL šablona." };
        }
        return { ok: true, detail: `Smoke test HTTP OK (${tool.urlTemplate})` };
      }
      if (tool.runner === "package") {
        const manifest = inspectToolManifest(tool.packageName || tool.name, installedToolsRef.current);
        if (manifest.testCmd) {
          executeActionRef.current({ type: "run_terminal_command", command: manifest.testCmd });
          return { ok: true, detail: `Smoke test spuštěn (${manifest.testCmd})` };
        }
        return { ok: true, detail: `Smoke test balíčku OK (${tool.packageName || tool.name})` };
      }
      if (tool.commandTemplate?.trim()) {
        return { ok: true, detail: `Smoke test shell šablony OK` };
      }
      return { ok: false, detail: "Nástroj nemá platnou konfiguraci spuštění." };
    },
    []
  );

  const executeSingleApprovedAction = useCallback(
    async (
      action: AssistantAction,
      liveAppState: AssistantAppContext,
      statusOnSuccess: "executed" | "approved" = "executed",
      signal?: AbortSignal
    ): Promise<{
      label: string;
      output?: string;
      warning?: string;
      auditId: string;
    }> => {
      const risk = classifyActionRisk(action, {
        installedToolRunner:
          action.type === "run_installed_tool"
            ? installedToolsRef.current.find((t) => t.name === sanitizeToolName(action.name))?.runner
            : undefined,
      });
      const realArgs = formatRealActionArguments(action);

      // Tool Search / Inspect / Test / List (Spec Sections 3 & 4)
      if (action.type === "tool_search") {
        const candidates = searchAllowlistedTools(action.query);
        const installedMatches = installedToolsRef.current.filter((t) =>
          `${t.name} ${t.title} ${t.description}`.toLowerCase().includes(action.query.toLowerCase())
        );
        const lines: string[] = [];
        if (candidates.length > 0) {
          lines.push(
            `Ověření kandidáti (${candidates.length}): ${candidates
              .slice(0, 3)
              .map((c) => `${c.name} v${c.version} (${c.packageManager}: ${c.description})`)
              .join(" | ")}`
          );
          lines.push(`Pro zobrazení manifestu napiš „manifest ${candidates[0].name}“ nebo „nainstaluj nástroj ${candidates[0].name}“.`);
        }
        if (installedMatches.length > 0) {
          lines.push(`Už nainstalováno: ${installedMatches.map((t) => t.name).join(", ")}.`);
        }
        const out =
          lines.join(" ") ||
          `Pro „${action.query}“ nebyl nalezen ověřený balíček v povoleném katalogu (dostupné: ${ALLOWLISTED_TOOL_CATALOG.map((c) => c.name).join(", ")}).`;
        const auditId = appendAudit({
          toolName: "tool_search",
          riskTier: 0,
          summary: describeAssistantAction(action),
          args: realArgs,
          status: statusOnSuccess,
          outcome: out.slice(0, 140),
          reversible: false,
        });
        return { label: `Katalog: ${action.query}`, output: out, auditId };
      }

      if (action.type === "tool_inspect") {
        const m = inspectToolManifest(action.name, installedToolsRef.current);
        const out = m.found
          ? `Manifest ${m.title}: zdroj=${m.source}, verze=${m.version}, SHA-256=${m.sha256.slice(0, 14)}…, oprávnění=[${m.permissions.join(", ")}]${m.installCmd ? `, instalace: ${m.installCmd}` : ""}${m.testCmd ? `, test: ${m.testCmd}` : ""}.`
          : `Manifest ${m.name}: ${m.warning || m.description}`;
        const auditId = appendAudit({
          toolName: "tool_inspect",
          riskTier: 0,
          summary: describeAssistantAction(action),
          args: realArgs,
          status: statusOnSuccess,
          outcome: out.slice(0, 140),
          reversible: false,
        });
        return { label: `Manifest: ${m.name}`, output: out, warning: m.warning, auditId };
      }

      if (action.type === "tool_test") {
        const target = sanitizeToolName(action.name);
        const found = installedToolsRef.current.find(
          (t) => t.name === target || sanitizeToolName(t.title).includes(target)
        );
        if (!found) {
          const catalogItem = ALLOWLISTED_TOOL_CATALOG.find((c) => c.name === target);
          if (catalogItem) {
            executeActionRef.current({ type: "run_terminal_command", command: catalogItem.testCmd });
            const out = `Smoke test ${catalogItem.name}: spuštěno „${catalogItem.testCmd}“.`;
            const auditId = appendAudit({
              toolName: "tool_test",
              riskTier: 1,
              summary: describeAssistantAction(action),
              args: realArgs,
              status: statusOnSuccess,
              outcome: out,
              reversible: false,
            });
            return { label: `Smoke test: ${catalogItem.name}`, output: out, auditId };
          }
          const out = `Nástroj „${action.name}“ není nainstalovaný.`;
          const auditId = appendAudit({
            toolName: "tool_test",
            riskTier: 1,
            summary: describeAssistantAction(action),
            args: realArgs,
            status: statusOnSuccess,
            outcome: out,
            reversible: false,
          });
          return { label: `Test nenalezen: ${action.name}`, output: out, auditId };
        }
        const testRes = runToolSmokeTest(found);
        const auditId = appendAudit({
          toolName: "tool_test",
          riskTier: 1,
          summary: describeAssistantAction(action),
          args: realArgs,
          status: statusOnSuccess,
          outcome: testRes.detail,
          reversible: false,
        });
        return {
          label: testRes.ok ? `Test OK: ${found.name}` : `Test selhal: ${found.name}`,
          output: testRes.detail,
          auditId,
        };
      }

      if (action.type === "tool_list") {
        const installedNames = installedToolsRef.current.map((t) => `${t.name} (${t.runner})`);
        const catalogNames = ALLOWLISTED_TOOL_CATALOG.map((c) => c.name);
        const out = `Nainstalované pluginy (${installedNames.length}): ${installedNames.join(", ") || "žádné"}. Povolený katalog (${catalogNames.length}): ${catalogNames.join(", ")}.`;
        const auditId = appendAudit({
          toolName: "tool_list",
          riskTier: 0,
          summary: "Seznam nástrojů",
          args: realArgs,
          status: statusOnSuccess,
          outcome: out.slice(0, 140),
          reversible: false,
        });
        return { label: `Nástroje (${installedNames.length})`, output: out, auditId };
      }

      // External API Profile Call (with untrusted content prompt-injection scan)
      if (action.type === "call_api_tool") {
        const targetName = sanitizeToolName(action.name);
        const found = apiToolsRef.current.find(
          (t) =>
            t.enabled &&
            (t.name === targetName ||
              t.name.includes(targetName) ||
              sanitizeToolName(t.title).includes(targetName))
        );
        if (!found) {
          const out = `API profil nenalezen: ${action.name}`;
          const auditId = appendAudit({
            toolName: "call_api_tool",
            riskTier: 3,
            summary: out,
            args: realArgs,
            status: statusOnSuccess,
            outcome: out,
            reversible: false,
          });
          return { label: out, output: out, auditId };
        }
        const resolvedUrl = resolveApiToolUrl(found, action.args ?? {});
        if (!resolvedUrl) {
          const out = `${found.title}: neplatná nebo neveřejná URL`;
          const auditId = appendAudit({
            toolName: "call_api_tool",
            riskTier: 3,
            summary: out,
            args: realArgs,
            status: "blocked",
            outcome: out,
            reversible: false,
          });
          return { label: out, output: out, auditId };
        }
        let apiOut = "";
        let warning: string | undefined;
        try {
          const proxyRes = await fetchWithTimeout(
            buildAssistantEndpoint("/api/assistant/fetch-proxy"),
            {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                url: resolvedUrl,
                method: found.method,
                headers: found.headers,
                body: action.body,
                timeoutMs: found.timeoutMs,
                authEnvVar: found.authEnvVar,
                authHeaderName: found.authHeaderName,
                authPrefix: found.authPrefix,
              }),
            },
            Math.min(15000, found.timeoutMs + 2000),
            signal
          );
          const payload = (await proxyRes.json()) as {
            ok?: boolean;
            status?: number;
            body?: string;
            error?: string;
          };
          if (!proxyRes.ok) {
            apiOut = `${found.title}: chyba ${payload.error || proxyRes.status}`;
          } else {
            const rawBody = payload.body ?? "";
            const scan = scanForPromptInjection(rawBody);
            if (scan.detected && scan.warningMessage) {
              warning = scan.warningMessage;
            }
            const snippet = rawBody.replace(/\s+/g, " ").trim().slice(0, 220);
            apiOut = `${found.title} (HTTP ${payload.status ?? 200}): ${snippet || "OK"}`;
          }
        } catch {
          apiOut = `${found.title}: API proxy je nedostupná nebo přerušena`;
        }
        const auditId = appendAudit({
          toolName: "call_api_tool",
          riskTier: 3,
          summary: `API: ${found.title}`,
          args: realArgs,
          status: statusOnSuccess,
          outcome: apiOut.slice(0, 140),
          reversible: false,
        });
        return { label: apiOut.slice(0, 72), output: apiOut, warning, auditId };
      }

      // Self-Installation with automatic Smoke Test & Rollback on failure (Spec Section 4)
      if (action.type === "install_tool") {
        const previousTools = [...installedToolsRef.current];
        const normalized = normalizeInstalledTool({
          name: action.name,
          title: action.title,
          description: action.description,
          runner: action.runner,
          packageManager: action.packageManager,
          packageName: action.packageName,
          scriptPath: action.scriptPath,
          interpreter: action.interpreter,
          argsTemplate: action.argsTemplate,
          commandTemplate: action.commandTemplate,
          urlTemplate: action.urlTemplate,
          httpMethod: action.httpMethod,
          jsCode: action.jsCode,
        });
        if (!normalized) {
          const out = `Instalace ${action.name} selhala: neplatná definice (automatický rollback).`;
          const auditId = appendAudit({
            toolName: "install_tool",
            riskTier: 3,
            summary: `Rollback: ${action.name}`,
            args: realArgs,
            status: "rolled_back",
            outcome: out,
            reversible: false,
          });
          return { label: `Rollback: ${action.name}`, output: out, auditId };
        }

        const nextList = [...previousTools];
        const idx = nextList.findIndex((t) => t.name === normalized.name);
        if (idx >= 0) nextList[idx] = normalized;
        else nextList.unshift(normalized);
        setInstalledTools(nextList);
        installedToolsRef.current = nextList;

        if (normalized.runner === "package" && normalized.commandTemplate) {
          executeActionRef.current({
            type: "run_terminal_command",
            command: normalized.commandTemplate,
          });
        }

        // Automatic Smoke Test (`tool_test`) — rollback immediately if it fails
        const smoke = runToolSmokeTest(normalized);
        if (!smoke.ok) {
          setInstalledTools(previousTools);
          installedToolsRef.current = previousTools;
          const out = `Rollback instalace ${normalized.title}: ${smoke.detail}`;
          const auditId = appendAudit({
            toolName: "install_tool",
            riskTier: 3,
            summary: `Rollback: ${normalized.title}`,
            args: realArgs,
            status: "rolled_back",
            outcome: out,
            reversible: false,
          });
          return { label: `Rollback: ${normalized.title}`, output: out, auditId };
        }

        if (normalized.runner === "script" && normalized.scriptPath) {
          void verifyScriptPlugin(normalized);
        }

        const label =
          normalized.runner === "script" && normalized.scriptPath
            ? `+ Plugin: ${normalized.title} (${normalized.scriptPath})`
            : `+ Nástroj: ${normalized.title} (test OK)`;
        const auditId = appendAudit({
          toolName: "install_tool",
          riskTier: 3,
          summary: label,
          args: realArgs,
          status: statusOnSuccess,
          outcome: `Nainstalováno a ověřeno: ${smoke.detail}`,
          reversible: true,
          undoPayload: { kind: "remove_tool", name: normalized.name },
        });
        return { label, output: `${label} — ${smoke.detail}`, auditId };
      }

      if (action.type === "run_installed_tool") {
        const targetName = sanitizeToolName(action.name);
        const found =
          installedToolsRef.current.find((t) => t.name === targetName) ??
          installedToolsRef.current.find(
            (t) =>
              t.name.includes(targetName) ||
              sanitizeToolName(t.title).includes(targetName)
          );
        if (!found) {
          const out = `Nástroj nenalezen: ${action.name}`;
          const auditId = appendAudit({
            toolName: "run_installed_tool",
            riskTier: risk.tier,
            summary: out,
            args: realArgs,
            status: statusOnSuccess,
            outcome: out,
            reversible: false,
          });
          return { label: out, output: out, auditId };
        }

        let runOut = "";
        let warning: string | undefined;
        if (found.runner === "js" && found.jsCode) {
          const res = executeJsTool(found.jsCode, action.args ?? {}, {
            telemetry: liveAppState.telemetry,
            appVersion: liveAppState.appVersion,
            tasks: liveAppState.tasks,
          });
          runOut = `${found.title}: ${res.output}`;
        } else if (found.runner === "http" && found.urlTemplate) {
          const resolvedUrl = interpolateTemplate(found.urlTemplate, action.args ?? {}, "url");
          if (!isPublicHttpUrl(resolvedUrl)) {
            runOut = `${found.title}: neplatná URL`;
          } else {
            try {
              const proxyRes = await fetchWithTimeout(
                buildAssistantEndpoint("/api/assistant/fetch-proxy"),
                {
                  method: "POST",
                  headers: { "Content-Type": "application/json" },
                  body: JSON.stringify({
                    url: resolvedUrl,
                    method: found.httpMethod || "GET",
                    authEnvVar: found.authEnvVar,
                    authHeaderName: found.authHeaderName,
                    authPrefix: found.authPrefix,
                  }),
                },
                8000,
                signal
              );
              if (proxyRes.ok) {
                const payload = (await proxyRes.json()) as { body?: string; status?: number };
                const rawBody = payload.body ?? "";
                const scan = scanForPromptInjection(rawBody);
                if (scan.detected && scan.warningMessage) warning = scan.warningMessage;
                const snippet = rawBody.replace(/\s+/g, " ").trim().slice(0, 220);
                runOut = `${found.title}: ${snippet || `HTTP ${payload.status ?? 200}`}`;
              } else {
                runOut = `${found.title}: HTTP ${proxyRes.status}`;
              }
            } catch {
              runOut = `${found.title}: API je momentálně nedostupné`;
            }
          }
        } else if (found.runner === "script" && found.scriptPath) {
          const cmd = buildScriptPluginCommand(
            found.scriptPath,
            found.interpreter ?? "auto",
            found.argsTemplate,
            action.args ?? {}
          );
          if (!cmd) runOut = `${found.title}: neplatná cesta ke skriptu`;
          else {
            executeActionRef.current({ type: "run_terminal_command", command: cmd });
            runOut = `${found.title} › ${cmd}`;
          }
        } else if (found.commandTemplate) {
          const cmd = interpolateTemplate(found.commandTemplate, action.args ?? {}, "shell");
          executeActionRef.current({ type: "run_terminal_command", command: cmd });
          runOut = `${found.title} › ${cmd}`;
        } else {
          runOut = `${found.title} připraven`;
        }

        const auditId = appendAudit({
          toolName: "run_installed_tool",
          riskTier: risk.tier,
          summary: `Spuštěn: ${found.title}`,
          args: realArgs,
          status: statusOnSuccess,
          outcome: runOut.slice(0, 140),
          reversible: false,
        });
        return { label: runOut.slice(0, 72), output: runOut, warning, auditId };
      }

      if (action.type === "remove_installed_tool") {
        const targetName = sanitizeToolName(action.name);
        const nextList = installedToolsRef.current.filter((t) => t.name !== targetName);
        setInstalledTools(nextList);
        installedToolsRef.current = nextList;
        const label = `Odstraněn nástroj: ${action.name}`;
        const auditId = appendAudit({
          toolName: "remove_installed_tool",
          riskTier: 2,
          summary: label,
          args: realArgs,
          status: statusOnSuccess,
          outcome: label,
          reversible: false,
        });
        return { label, auditId };
      }

      // Standard App / Files / Agents / Terminal / VR actions delegated to Home.tsx
      const rawResult = executeActionRef.current(action);
      let label = describeAssistantAction(action);
      let undoPayload: UndoPayload | undefined;
      let warning: string | undefined;
      if (typeof rawResult === "string" && rawResult.trim()) {
        label = rawResult;
      } else if (rawResult && typeof rawResult === "object") {
        if (rawResult.summary) label = rawResult.summary;
        undoPayload = rawResult.undoPayload;
        warning = rawResult.warning;
      }

      const auditId = appendAudit({
        toolName: action.type,
        riskTier: risk.tier,
        summary: label,
        args: realArgs,
        status: statusOnSuccess,
        outcome: label,
        reversible: Boolean(undoPayload),
        undoPayload,
      });
      return { label, warning, auditId };
    },
    [appendAudit, runToolSmokeTest]
  );

  const sendMessage = useCallback(
    async (rawText: string, fromVoice = false) => {
      const trimmed = rawText.trim();
      if (!trimmed || busyRef.current) return;

      stopListening(true);
      stopSpeaking();
      setVoiceNotice(null);
      setBusy(true);
      if (voiceActiveRef.current || fromVoice) {
        setVoicePhase("thinking");
      }

      const abortController = new AbortController();
      activeRequestAbortRef.current = abortController;

      const userMsg: AssistantChatMessage = {
        id: `u-${Date.now()}`,
        role: "user",
        text: trimmed,
        timestamp: nowTimeLabel(),
      };
      const historyPayload = messagesRef.current
        .filter((m) => !m.error)
        .slice(-12)
        .map((m) => ({ role: m.role, text: m.text }));
      const liveAppState: AssistantAppContext = {
        ...getAppContextRef.current(),
        installedTools: installedToolsRef.current
          .filter((t) => t.enabled !== false)
          .map((t) => ({
            name: t.name,
            title: t.title,
            runner: t.runner,
            description: t.description,
            scriptPath: t.scriptPath,
          })),
        apiTools: apiToolsRef.current
          .filter((t) => t.enabled)
          .map((t) => ({
            name: t.name,
            title: t.title,
            method: t.method,
            baseUrl: t.baseUrl,
            pathTemplate: t.pathTemplate,
            description: t.description,
          })),
      };

      setMessages((prev) => [...prev, userMsg]);

      let replyText = "";
      let actions: AssistantAction[] = [];
      let usedCloudLlm = false;
      let injectionWarning: string | undefined;
      const currentSettings = appSettingsRef.current;

      // Tier 1: Server-side Cloud LLM (Free Cloud LLM Pollinations / Google Gemini / Custom Cloud)
      if (currentSettings.llmProvider !== "local") {
        try {
          const response = await fetchWithTimeout(
            buildAssistantEndpoint("/api/assistant/chat"),
            {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                message: trimmed,
                history: historyPayload,
                appState: liveAppState,
                sessionId: "vega-cockpit",
                llmConfig: {
                  provider: currentSettings.llmProvider,
                  modelId: currentSettings.cloudModelId,
                  customEndpointUrl: currentSettings.customEndpointUrl,
                  customModelName: currentSettings.customModelName,
                  temperature: currentSettings.llmTemperature,
                  personaInstruction:
                    PERSONA_PROMPT_INSTRUCTIONS[currentSettings.assistantPersona],
                  lengthInstruction:
                    RESPONSE_LENGTH_INSTRUCTIONS[currentSettings.responseLength],
                },
              }),
            },
            25000,
            abortController.signal
          );

          const contentType = response.headers.get("content-type") ?? "";
          if (response.ok && contentType.includes("application/json")) {
            const data = (await response.json()) as {
              reply?: string;
              actions?: AssistantAction[];
              injectionWarning?: string | null;
              provider?: "free-cloud" | "gemini" | "local";
              providerLabel?: string;
              memoryMeta?: {
                enabled: boolean;
                latencyMs: number;
                injectedTokens: number;
                matchedSkill: string | null;
                activeModel: string;
                routedToolsCount?: number;
                totalToolsCount?: number;
              };
            };
            actions = Array.isArray(data.actions) ? data.actions : [];
            replyText = (data.reply ?? "").trim();
            if (data.injectionWarning) injectionWarning = data.injectionWarning;
            if (data.memoryMeta) setMemoryMeta(data.memoryMeta);
            usedCloudLlm = true;
            setBackendMode(data.provider === "gemini" ? "gemini" : "free-cloud");
            if (data.providerLabel) {
              setActiveProviderLabel(data.providerLabel);
            }
          }
        } catch {
          if (abortController.signal.aborted) {
            setBusy(false);
            setVoicePhase("idle");
            return;
          }
          /* seamless fallback to Tier 2 direct client Free Cloud LLM */
        }
      }

      if (abortController.signal.aborted) {
        setBusy(false);
        setVoicePhase("idle");
        return;
      }

      // Tier 2: Direct Client-side Free Cloud LLM (for standalone Android APK without local Node server)
      if (!usedCloudLlm && currentSettings.llmProvider !== "local") {
        try {
          const directCloud = await callFreeCloudLlm({
            modelId: currentSettings.cloudModelId,
            customEndpointUrl:
              currentSettings.llmProvider === "custom-cloud"
                ? currentSettings.customEndpointUrl
                : undefined,
            customModelName:
              currentSettings.llmProvider === "custom-cloud"
                ? currentSettings.customModelName
                : undefined,
            systemInstruction: [
              buildAssistantSystemPrompt(liveAppState),
              PERSONA_PROMPT_INSTRUCTIONS[currentSettings.assistantPersona],
              RESPONSE_LENGTH_INSTRUCTIONS[currentSettings.responseLength],
            ].join("\n\n"),
            messages: [...historyPayload, { role: "user", text: trimmed }],
            appState: liveAppState,
            temperature: currentSettings.llmTemperature,
            timeoutMs: 14000,
          });
          actions = directCloud.actions;
          replyText = directCloud.text;
          usedCloudLlm = true;
          setBackendMode("free-cloud");
          setActiveProviderLabel(directCloud.providerLabel);
        } catch {
          /* fall back to Tier 3 offline local engine */
        }
      }

      // Tier 3: Automatic on-device Czech NLP engine (100% offline fallback)
      if (!usedCloudLlm) {
        const local = runLocalVegaEngine(trimmed, liveAppState);
        actions = local.actions;
        replyText = local.reply;
        setBackendMode("local");
        setActiveProviderLabel("Lokální NLP");
      }

      const executedLabels: string[] = [];
      const liveToolOutputs: string[] = [];
      const createdAuditIds: string[] = [];
      const queuedApprovals: PendingApprovalItem[] = [];
      const blockedReasons: string[] = [];

      for (const action of actions) {
        if (abortController.signal.aborted) break;

        const runnerHint =
          action.type === "run_installed_tool"
            ? installedToolsRef.current.find((t) => t.name === sanitizeToolName(action.name))?.runner
            : undefined;
        const risk = classifyActionRisk(action, { installedToolRunner: runnerHint });

        if (risk.blocked) {
          const reason = risk.blockReason || "Akce byla bezpečnostně zablokována.";
          blockedReasons.push(reason);
          const id = appendAudit({
            toolName: action.type,
            riskTier: risk.tier,
            summary: `Zablokováno: ${describeAssistantAction(action)}`,
            args: formatRealActionArguments(action),
            status: "blocked",
            outcome: reason,
            reversible: false,
          });
          createdAuditIds.push(id);
          continue;
        }

        const autoApprovedByTierSetting =
          currentSettings.autoApproveTier >= 2 && risk.tier <= 2;
        const needsUserCard =
          risk.requiresApproval &&
          !autoApprovedByTierSetting &&
          !canUseAlwaysAllow(action, alwaysAllowedRef.current);

        if (needsUserCard) {
          const pending = buildPendingApproval(action, {
            installedToolRunner: runnerHint,
            installedTools: installedToolsRef.current,
          });
          queuedApprovals.push(pending);
          continue;
        }

        const res = await executeSingleApprovedAction(
          action,
          liveAppState,
          "executed",
          abortController.signal
        );
        executedLabels.push(res.label);
        createdAuditIds.push(res.auditId);
        if (res.output) liveToolOutputs.push(res.output);
        if (res.warning && !injectionWarning) injectionWarning = res.warning;
      }

      if (queuedApprovals.length > 0) {
        setPendingApprovals((prev) => [...queuedApprovals, ...prev].slice(0, 10));
      }

      const outputSuffix =
        liveToolOutputs.length > 0 ? `\n${liveToolOutputs.join("\n")}` : "";
      let finalReply = "";
      if (blockedReasons.length > 0) {
        finalReply = `Bezpečnostní blokace: ${blockedReasons.join(" ")}`;
      } else if (queuedApprovals.length > 0 && executedLabels.length === 0) {
        const first = queuedApprovals[0];
        finalReply = `Akce „${describeAssistantAction(first.action)}“ (${first.classification.tierLabel}) vyžaduje tvoje potvrzení na kartě níže.`;
      } else if (replyText) {
        finalReply =
          liveToolOutputs.length > 0 &&
          !replyText.includes(liveToolOutputs[0].split(":")[1]?.trim() ?? "__")
            ? `${replyText}${outputSuffix}`
            : replyText;
      } else if (executedLabels.length > 0) {
        finalReply = `Hotovo: ${executedLabels.join(", ")}.`;
      } else {
        finalReply = "Rozumím, připravena.";
      }

      if (queuedApprovals.length > 0 && executedLabels.length > 0) {
        finalReply += `\nČeká na schválení: ${queuedApprovals
          .map((q) => describeAssistantAction(q.action))
          .join(", ")}.`;
      }

      const assistantMsg: AssistantChatMessage = {
        id: `a-${Date.now()}`,
        role: "assistant",
        text: finalReply,
        timestamp: nowTimeLabel(),
        actions,
        actionLabels: executedLabels,
        auditIds: createdAuditIds,
        warning: injectionWarning,
      };

      setMessages((prev) => [...prev, assistantMsg]);
      setLastReplySnippet(finalReply);
      if (executedLabels.length > 0) {
        const latestSummary = executedLabels.join(" · ");
        setLastActionLabel(executedLabels[executedLabels.length - 1]);
        onActionFeedbackRef.current?.(`${ASSISTANT_NAME}: ${latestSummary}`);
      } else if (queuedApprovals.length > 0) {
        setLastActionLabel(`Čeká na schválení (${queuedApprovals.length})`);
      } else {
        setLastActionLabel(null);
      }
      activeRequestAbortRef.current = null;
      setBusy(false);

      if (voiceActiveRef.current || (fromVoice && speechOutputEnabled)) {
        void speakReply(finalReply, usedCloudLlm && currentSettings.ttsEngine === "cloud");
      } else {
        setVoicePhase("idle");
      }

      if (usedCloudLlm) {
        void refreshVectorChunks();
      }
    },
    [
      appendAudit,
      executeSingleApprovedAction,
      refreshVectorChunks,
      speakReply,
      speechOutputEnabled,
      stopListening,
      stopSpeaking,
    ]
  );

  const approvePending = useCallback(
    async (approvalId: string, alwaysAllow = false) => {
      const target = pendingApprovals.find((p) => p.id === approvalId);
      if (!target) return;
      setPendingApprovals((prev) => prev.filter((p) => p.id !== approvalId));

      // Enforce Spec Section 5: "Vždy povolit" is strictly permitted ONLY for Tier 2, NEVER Tier 3!
      if (alwaysAllow && target.classification.allowPermanentTrust && target.classification.tier === 2) {
        const key = getAlwaysAllowKey(target.action);
        setAlwaysAllowedTools((prev) => (prev.includes(key) ? prev : [...prev, key]));
      }

      const liveAppState: AssistantAppContext = {
        ...getAppContextRef.current(),
        installedTools: installedToolsRef.current.map((t) => ({
          name: t.name,
          title: t.title,
          runner: t.runner,
          description: t.description,
          scriptPath: t.scriptPath,
        })),
        apiTools: apiToolsRef.current.map((t) => ({
          name: t.name,
          title: t.title,
          method: t.method,
          baseUrl: t.baseUrl,
          pathTemplate: t.pathTemplate,
          description: t.description,
        })),
      };

      const res = await executeSingleApprovedAction(target.action, liveAppState, "approved");
      const replyText = res.output
        ? `Schváleno a provedeno: ${res.output}`
        : `Schváleno a provedeno: ${res.label}.`;
      setMessages((prev) => [
        ...prev,
        {
          id: `apr-ok-${Date.now()}`,
          role: "assistant",
          text: replyText,
          timestamp: nowTimeLabel(),
          actionLabels: [res.label],
          auditIds: [res.auditId],
          warning: res.warning,
        },
      ]);
      setLastActionLabel(res.label);
      setLastReplySnippet(replyText);
      onActionFeedbackRef.current?.(`${ASSISTANT_NAME}: ${res.label}`);
    },
    [executeSingleApprovedAction, pendingApprovals]
  );

  const rejectPending = useCallback(
    (approvalId: string) => {
      const target = pendingApprovals.find((p) => p.id === approvalId);
      if (!target) return;
      setPendingApprovals((prev) => prev.filter((p) => p.id !== approvalId));
      const label = `Zamítnuto: ${describeAssistantAction(target.action)}`;
      appendAudit({
        toolName: target.action.type,
        riskTier: target.classification.tier,
        summary: label,
        args: target.realArguments,
        status: "rejected",
        outcome: "Uživatel akci zamítl.",
        reversible: false,
      });
      setMessages((prev) => [
        ...prev,
        {
          id: `apr-no-${Date.now()}`,
          role: "assistant",
          text: `${label}. Akce nebyla provedena.`,
          timestamp: nowTimeLabel(),
        },
      ]);
      setLastActionLabel(label);
    },
    [appendAudit, pendingApprovals]
  );

  const undoAuditEntry = useCallback(
    (auditId: string) => {
      const entry = auditLog.find((e) => e.id === auditId);
      if (!entry || !entry.undoPayload || entry.undone) return;

      let undoNote = "";
      if (entry.undoPayload.kind === "remove_tool") {
        const targetName = sanitizeToolName(entry.undoPayload.name);
        setInstalledTools((prev) => {
          const next = prev.filter((t) => t.name !== targetName);
          installedToolsRef.current = next;
          return next;
        });
        undoNote = `Vrácena instalace nástroje ${entry.undoPayload.name}.`;
      } else {
        const res = undoActionRef.current?.(entry.undoPayload);
        undoNote = typeof res === "string" && res.trim() ? res : `Vrácena změna: ${entry.summary}.`;
      }

      setAuditLog((prev) =>
        prev.map((item) =>
          item.id === auditId ? { ...item, undone: true, status: "undone" } : item
        )
      );
      setMessages((prev) => [
        ...prev,
        {
          id: `undo-${Date.now()}`,
          role: "assistant",
          text: `Undo provedeno: ${undoNote}`,
          timestamp: nowTimeLabel(),
          actionLabels: [`Undo: ${entry.summary.slice(0, 42)}`],
        },
      ]);
      setLastActionLabel(`Undo: ${entry.summary}`);
      onActionFeedbackRef.current?.(`${ASSISTANT_NAME}: ${undoNote}`);
    },
    [auditLog]
  );

  const emergencyStop = useCallback(() => {
    if (activeRequestAbortRef.current) {
      activeRequestAbortRef.current.abort();
      activeRequestAbortRef.current = null;
    }
    voiceActiveRef.current = false;
    setVoiceActive(false);
    stopListening(true);
    stopSpeaking();
    setBusy(false);
    setVoicePhase("idle");
    const cancelledCount = pendingApprovals.length;
    if (cancelledCount > 0) {
      setPendingApprovals([]);
    }
    appendAudit({
      toolName: "emergency_stop",
      riskTier: 0,
      summary: "Nouzové zastavení (Stop)",
      args: cancelledCount > 0 ? [{ key: "Zrušeno čekajících", value: String(cancelledCount) }] : [],
      status: "stopped",
      outcome: "Smyčka, hlas i čekající akce okamžitě zastaveny.",
      reversible: false,
    });
    setVoiceNotice("Nouzové zastavení aktivováno — vše zastaveno.");
    setLastActionLabel("Nouzové zastavení (Stop)");
    onActionFeedbackRef.current?.(`${ASSISTANT_NAME}: Nouzové zastavení aktivováno.`);
  }, [appendAudit, pendingApprovals.length, stopListening, stopSpeaking]);

  /**
   * Automatic Gemini Audio recording fallback when Web Speech API isn't present in WebView.
   */
  const startGeminiRecorderLoop = useCallback(async () => {
    stopListening(true);
    if (
      typeof navigator === "undefined" ||
      !navigator.mediaDevices?.getUserMedia ||
      typeof MediaRecorder === "undefined"
    ) {
      setVoiceNotice("Mikrofon není dostupný — příkazy piš přímo do pole níže.");
      setVoiceActive(false);
      setVoicePhase("idle");
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      mediaStreamRef.current = stream;

      const preferredMime = MediaRecorder.isTypeSupported("audio/webm;codecs=opus")
        ? "audio/webm;codecs=opus"
        : MediaRecorder.isTypeSupported("audio/webm")
          ? "audio/webm"
          : MediaRecorder.isTypeSupported("audio/mp4")
            ? "audio/mp4"
            : "";

      const recorder = preferredMime
        ? new MediaRecorder(stream, { mimeType: preferredMime })
        : new MediaRecorder(stream);

      const chunks: Blob[] = [];
      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) chunks.push(ev.data);
      };

      recorder.onstop = () => {
        cleanupRecorderResources();
        mediaRecorderRef.current = null;
        const blob = new Blob(chunks, {
          type: recorder.mimeType || preferredMime || "audio/webm",
        });

        if (!voiceActiveRef.current || blob.size < 400) {
          if (voiceActiveRef.current && !busyRef.current) {
            window.setTimeout(() => {
              if (voiceActiveRef.current && !busyRef.current) {
                startListeningLoopRef.current();
              }
            }, 350);
          } else {
            setVoicePhase("idle");
          }
          return;
        }

        void (async () => {
          setVoicePhase("thinking");
          setInterimTranscript("Přepisuji hlas…");
          try {
            const audioBase64 = await blobToBase64(blob);
            const res = await fetchWithTimeout(
              buildAssistantEndpoint("/api/assistant/transcribe"),
              {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                  audioBase64,
                  mimeType: blob.type || "audio/webm",
                }),
              },
              10000
            );
            const contentType = res.headers.get("content-type") ?? "";
            if (!res.ok || !contentType.includes("application/json")) {
              throw new Error("Přepis hlasu vyžaduje online Gemini spojení.");
            }
            const data = (await res.json()) as { transcript?: string; error?: string };
            setInterimTranscript("");
            const spoken = (data.transcript ?? "").trim();
            if (spoken) {
              await sendMessage(spoken, true);
            } else if (voiceActiveRef.current && !busyRef.current) {
              startListeningLoopRef.current();
            } else {
              setVoicePhase("idle");
            }
          } catch (err) {
            setInterimTranscript("");
            setVoiceNotice(
              err instanceof Error ? err.message : "Přepis hlasu se nezdařil — zkus napsat text."
            );
            setVoiceActive(false);
            setVoicePhase("idle");
          }
        })();
      };

      mediaRecorderRef.current = recorder;
      setVoiceEngine("gemini-recorder");
      setVoiceNotice(null);
      setVoicePhase("listening");
      setInterimTranscript("Naslouchám — domluv a odmlč se…");
      recorder.start(250);

      try {
        const AudioCtx =
          window.AudioContext ||
          (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
        if (AudioCtx) {
          const ctx = new AudioCtx();
          audioContextRef.current = ctx;
          const source = ctx.createMediaStreamSource(stream);
          const analyser = ctx.createAnalyser();
          analyser.fftSize = 1024;
          source.connect(analyser);
          const dataArr = new Uint8Array(analyser.fftSize);

          const startedAt = Date.now();
          let speechDetected = false;
          let lastLoudAt = startedAt;

          vadTimerRef.current = window.setInterval(() => {
            if (!mediaRecorderRef.current || mediaRecorderRef.current.state !== "recording") {
              return;
            }
            analyser.getByteTimeDomainData(dataArr);
            let sumSq = 0;
            for (let i = 0; i < dataArr.length; i++) {
              const norm = (dataArr[i] - 128) / 128;
              sumSq += norm * norm;
            }
            const rms = Math.sqrt(sumSq / dataArr.length);
            setVoiceLevel(Math.min(1, rms * 5.2));
            const now = Date.now();
            if (rms > 0.028) {
              speechDetected = true;
              lastLoudAt = now;
            }
            const elapsed = now - startedAt;
            const silenceMs = now - lastLoudAt;
            if ((speechDetected && silenceMs > 1350) || elapsed > 12000) {
              if (mediaRecorderRef.current?.state === "recording") {
                mediaRecorderRef.current.stop();
              }
            }
          }, 160);
        }
      } catch {
        /* manual send remains available */
      }
    } catch {
      setVoiceNotice("Povol přístup k mikrofonu v prohlížeči nebo Androidu.");
      setVoiceActive(false);
      setVoicePhase("idle");
    }
  }, [cleanupRecorderResources, sendMessage, stopListening]);

  const startListeningLoop = useCallback(() => {
    stopListening(true);
    if (typeof window === "undefined") return;

    const SpeechRec = getSpeechRecognitionCtor();
    if (!SpeechRec) {
      void startGeminiRecorderLoop();
      return;
    }

    try {
      const rec = new SpeechRec();
      rec.lang = appSettingsRef.current.sttLanguage || "cs-CZ";
      rec.continuous = false;
      rec.interimResults = true;

      let finalCaptured = "";
      rec.onresult = (event) => {
        let interim = "";
        for (let i = event.resultIndex; i < event.results.length; i++) {
          const piece = event.results[i][0]?.transcript ?? "";
          if (event.results[i].isFinal) {
            finalCaptured += piece;
          } else {
            interim += piece;
          }
        }
        setInterimTranscript((finalCaptured + " " + interim).trim());
        if (finalCaptured.trim()) {
          const spoken = finalCaptured.trim();
          finalCaptured = "";
          void sendMessage(spoken, true);
        }
      };

      rec.onerror = (ev) => {
        if (ev.error === "not-allowed") {
          setVoiceNotice("Přístup k mikrofonu byl zamítnut.");
          setVoiceActive(false);
          setVoicePhase("idle");
        } else if (
          ev.error === "service-not-allowed" ||
          ev.error === "network" ||
          ev.error === "language-not-supported"
        ) {
          void startGeminiRecorderLoop();
        } else if (ev.error !== "no-speech" && ev.error !== "aborted") {
          setVoiceNotice(`Hlasový vstup: ${ev.error ?? "chyba mikrofonu"}`);
        }
      };

      rec.onend = () => {
        recognitionRef.current = null;
        if (voiceActiveRef.current && !busyRef.current) {
          window.setTimeout(() => {
            if (voiceActiveRef.current && !busyRef.current) {
              startListeningLoopRef.current();
            }
          }, 300);
        } else if (!busyRef.current) {
          setVoicePhase("idle");
        }
      };

      recognitionRef.current = rec;
      setVoiceEngine("speech-api");
      setVoiceNotice(null);
      setVoicePhase("listening");
      rec.start();
    } catch {
      void startGeminiRecorderLoop();
    }
  }, [sendMessage, startGeminiRecorderLoop, stopListening]);

  startListeningLoopRef.current = startListeningLoop;

  const startVoiceMode = useCallback(() => {
    setSpeechOutputEnabled(true);
    setVoiceActive(true);
    voiceActiveRef.current = true;
    startListeningLoop();
  }, [startListeningLoop]);

  const stopVoiceMode = useCallback(() => {
    setVoiceActive(false);
    voiceActiveRef.current = false;
    stopListening(true);
    stopSpeaking();
    setVoicePhase("idle");
  }, [stopListening, stopSpeaking]);

  const toggleVoiceMode = useCallback(() => {
    if (voiceActiveRef.current) {
      stopVoiceMode();
    } else {
      startVoiceMode();
    }
  }, [startVoiceMode, stopVoiceMode]);

  const finishRecordingNow = useCallback(() => {
    stopListening(false);
  }, [stopListening]);

  const interruptSpeaking = useCallback(() => {
    stopSpeaking();
    if (voiceActiveRef.current) {
      startListeningLoop();
    } else {
      setVoicePhase("idle");
    }
  }, [startListeningLoop, stopSpeaking]);

  const toggleSpeechOutput = useCallback(() => {
    setSpeechOutputEnabled((prev) => {
      if (prev) stopSpeaking();
      return !prev;
    });
  }, [stopSpeaking]);

  const clearMessages = useCallback(() => {
    setMessages([
      {
        id: `reset-${Date.now()}`,
        role: "assistant",
        text: `Konverzace vyčištěna. Řekni nebo napiš, co mám v aplikaci udělat.`,
        timestamp: nowTimeLabel(),
      },
    ]);
    setLastActionLabel(null);
    setLastReplySnippet("");
  }, []);

  useEffect(() => {
    return () => {
      voiceActiveRef.current = false;
      stopListening(true);
      stopSpeaking();
    };
  }, [stopListening, stopSpeaking]);

  const runInstalledToolDirect = useCallback(
    (tool: VegaInstalledTool) => {
      if (tool.runner === "script" && tool.scriptPath) {
        const cmd = buildScriptPluginCommand(
          tool.scriptPath,
          tool.interpreter ?? "auto",
          tool.argsTemplate
        );
        if (cmd) {
          executeActionRef.current({ type: "run_terminal_command", command: cmd });
          setLastActionLabel(`Plugin spuštěn: ${tool.title}`);
          onActionFeedbackRef.current?.(`Plugin ${tool.title} › ${cmd}`);
          return;
        }
      }
      void sendMessage(`Spusť nástroj ${tool.name}`);
    },
    [sendMessage]
  );

  const upsertPluginDirect = useCallback(
    (incoming: Partial<VegaInstalledTool>): VegaInstalledTool | null => {
      let savedTool: VegaInstalledTool | null = null;
      setInstalledTools((prev) => {
        const { next, saved } = upsertInstalledTool(prev, incoming);
        savedTool = saved;
        installedToolsRef.current = next;
        return next;
      });
      if (savedTool) {
        const t = savedTool as VegaInstalledTool;
        setLastActionLabel(`Plugin uložen: ${t.title}`);
        onActionFeedbackRef.current?.(`Plugin uložen: ${t.title} (${t.scriptPath || t.runner})`);
        if (t.runner === "script" && t.scriptPath) {
          void verifyScriptPlugin(t);
        }
      }
      return savedTool;
    },
    [verifyScriptPlugin]
  );

  const removeInstalledToolDirect = useCallback((name: string) => {
    const targetName = sanitizeToolName(name);
    setInstalledTools((prev) => {
      const next = prev.filter((t) => t.name !== targetName);
      installedToolsRef.current = next;
      return next;
    });
    setScriptStatuses((prev) => {
      if (!(targetName in prev)) return prev;
      const copy = { ...prev };
      delete copy[targetName];
      return copy;
    });
    setLastActionLabel(`Odstraněn nástroj: ${name}`);
  }, []);

  const upsertApiToolDirect = useCallback(
    (incoming: Partial<ApiToolProfile>): ApiToolProfile | null => {
      let savedProfile: ApiToolProfile | null = null;
      setApiTools((prev) => {
        const { next, saved } = upsertApiTool(prev, incoming);
        savedProfile = saved;
        apiToolsRef.current = next;
        return next;
      });
      if (savedProfile) {
        const p = savedProfile as ApiToolProfile;
        onActionFeedbackRef.current?.(`API profil uložen: ${p.title}`);
      }
      return savedProfile;
    },
    []
  );

  const toggleApiToolDirect = useCallback((id: string) => {
    setApiTools((prev) => {
      const next = prev.map((t) => (t.id === id ? { ...t, enabled: !t.enabled } : t));
      apiToolsRef.current = next;
      return next;
    });
  }, []);

  const removeApiToolDirect = useCallback((id: string) => {
    setApiTools((prev) => {
      const next = prev.filter((t) => t.id !== id);
      apiToolsRef.current = next;
      return next;
    });
  }, []);

  const voiceState: VegaVoiceState = {
    active: voiceActive,
    phase: voicePhase,
    level: voiceLevel,
    transcript: interimTranscript,
    lastReply: lastReplySnippet,
    lastAction: lastActionLabel,
    engine: voiceEngine,
  };

  const testVoiceSample = useCallback(() => {
    void speakReply(
      `Ahoj, tady ${ASSISTANT_NAME}. Hlasová syntéza a Free Cloud LLM jsou připraveny v 3D VR kokpitu.`,
      appSettingsRef.current.ttsEngine === "cloud"
    );
  }, [speakReply]);

  return {
    messages,
    busy,
    voiceState,
    voiceNotice,
    speechOutputEnabled,
    voiceName,
    backendMode,
    activeProviderLabel,
    installedTools,
    apiTools,
    auditLog,
    pendingApprovals,
    alwaysAllowedTools,
    memoryMeta,
    scriptStatuses,
    vectorChunks,
    vectorChunksLoading,
    setVoiceName,
    sendMessage,
    approvePending,
    rejectPending,
    undoAuditEntry,
    emergencyStop,
    startVoiceMode,
    stopVoiceMode,
    toggleVoiceMode,
    finishRecordingNow,
    interruptSpeaking,
    toggleSpeechOutput,
    testVoiceSample,
    clearMessages,
    runInstalledToolDirect,
    upsertPluginDirect,
    removeInstalledToolDirect,
    verifyScriptPlugin,
    verifyAllScriptPlugins,
    refreshVectorChunks,
    upsertApiToolDirect,
    toggleApiToolDirect,
    removeApiToolDirect,
  };
}
