export type AppThemePresetId =
  | "cyan-cockpit"
  | "emerald-matrix"
  | "amber-tactical"
  | "violet-quantum"
  | "oled-contrast";

export type AppLlmProviderMode = "free-cloud" | "gemini" | "custom-cloud" | "local";

export type AssistantPersonaStyle = "operator" | "architect" | "coder" | "mentor";

export type AssistantResponseLength = "concise" | "balanced" | "detailed";

export type AppTtsEngine = "browser" | "cloud";

export type AppSttLanguage = "cs-CZ" | "sk-SK" | "en-US" | "de-DE";

export type AppSettingsTabId =
  | "general"
  | "ai-llm"
  | "voice"
  | "terminal"
  | "vr"
  | "system";

export type AppSettingsConfig = {
  // 1. General, Fullscreen & Display
  autoFullscreenOnTap: boolean;
  viewportFitMode: "fill" | "16x9";
  themePreset: AppThemePresetId;
  uiFontScalePct: number; // 85..125
  animationsEnabled: boolean;
  clockShowSeconds: boolean;
  weatherLocation: string;
  compactHeader: boolean;

  // 2. AI & Cloud LLM (Vega & Providers)
  llmProvider: AppLlmProviderMode;
  cloudModelId: string;
  customEndpointUrl: string;
  customModelName: string;
  assistantPersona: AssistantPersonaStyle;
  responseLength: AssistantResponseLength;
  llmTemperature: number; // 0.0..1.0
  autoApproveTier: 1 | 2;
  memoryEnabled: boolean;
  autoExtractMemory: boolean;
  contextBudgetTokens: number; // 4000..64000

  // 3. Voice, STT & TTS
  speechOutputEnabled: boolean;
  ttsEngine: AppTtsEngine;
  ttsVoiceName: "Kore" | "Puck" | "Zephyr" | "Charon" | "Fenrir";
  ttsRate: number; // 0.7..1.5
  ttsPitch: number; // 0.8..1.2
  sttLanguage: AppSttLanguage;
  uiSoundsEnabled: boolean;

  // 4. Terminal, Termux & CLI Agents
  terminalFontSizePx: number; // 10..16
  terminalMaxLines: number; // 100..1000
  commandTimeoutSec: number; // 10..120
  autoFixMaxAttempts: number; // 1..5
  editorWordWrap: boolean;
  autoSaveFiles: boolean;
};

export const APP_SETTINGS_STORAGE_KEY = "insane-app-settings-v3";

export const DEFAULT_APP_SETTINGS: AppSettingsConfig = {
  autoFullscreenOnTap: false,
  viewportFitMode: "fill",
  themePreset: "cyan-cockpit",
  uiFontScalePct: 100,
  animationsEnabled: true,
  clockShowSeconds: false,
  weatherLocation: "Milovice",
  compactHeader: false,

  llmProvider: "free-cloud",
  cloudModelId: "free-cloud-openai",
  customEndpointUrl: "",
  customModelName: "",
  assistantPersona: "operator",
  responseLength: "balanced",
  llmTemperature: 0.4,
  autoApproveTier: 1,
  memoryEnabled: true,
  autoExtractMemory: true,
  contextBudgetTokens: 32000,

  speechOutputEnabled: true,
  ttsEngine: "browser",
  ttsVoiceName: "Kore",
  ttsRate: 1.05,
  ttsPitch: 1.0,
  sttLanguage: "cs-CZ",
  uiSoundsEnabled: true,

  terminalFontSizePx: 12,
  terminalMaxLines: 300,
  commandTimeoutSec: 30,
  autoFixMaxAttempts: 3,
  editorWordWrap: true,
  autoSaveFiles: true,
};

export type AppThemePresetMeta = {
  id: AppThemePresetId;
  label: string;
  description: string;
  accentColor: string;
  borderGlow: string;
  bgTint: string;
};

export const APP_THEME_PRESETS: Record<AppThemePresetId, AppThemePresetMeta> = {
  "cyan-cockpit": {
    id: "cyan-cockpit",
    label: "Cyan Kokpit (Výchozí)",
    description: "Holografická azurová a hluboká vesmírná modř",
    accentColor: "#38e8ff",
    borderGlow: "rgba(64, 212, 255, 0.72)",
    bgTint: "#020815",
  },
  "emerald-matrix": {
    id: "emerald-matrix",
    label: "Emerald Matrix",
    description: "Kybernetická smaragdová zelená pro terminálové operátory",
    accentColor: "#34f5a6",
    borderGlow: "rgba(52, 245, 166, 0.72)",
    bgTint: "#02120c",
  },
  "amber-tactical": {
    id: "amber-tactical",
    label: "Amber Tactical HUD",
    description: "Vysokokontrastní jantarová a zlatá pro noční letecký HUD",
    accentColor: "#fbbf24",
    borderGlow: "rgba(251, 191, 36, 0.72)",
    bgTint: "#120b02",
  },
  "violet-quantum": {
    id: "violet-quantum",
    label: "Quantum Violet",
    description: "Kvantová fialová s neonově purpurovým akcentem",
    accentColor: "#c084fc",
    borderGlow: "rgba(192, 132, 252, 0.72)",
    bgTint: "#0b0416",
  },
  "oled-contrast": {
    id: "oled-contrast",
    label: "OLED Černá (Max kontrast)",
    description: "Čistě černé pozadí #000000 šetřící baterii na AMOLED/VR displejích",
    accentColor: "#7ef9ff",
    borderGlow: "rgba(126, 249, 255, 0.85)",
    bgTint: "#000000",
  },
};

export const PERSONA_PROMPT_INSTRUCTIONS: Record<AssistantPersonaStyle, string> = {
  operator:
    "Odpovídej jako svižný operátor 3D VR kokpitu: jasně, věcně, bez zbytečné vaty.",
  architect:
    "Odpovídej jako systémový architekt: vysvětluj souvislosti, bezpečnost a strukturu řešení.",
  coder:
    "Odpovídej jako senior TypeScript/Linux vývojář: zaměř se na přesný kód, příkazy a ladění.",
  mentor:
    "Odpovídej jako přátelský technický průvodce: srozumitelně a nápomocně.",
};

export const RESPONSE_LENGTH_INSTRUCTIONS: Record<AssistantResponseLength, string> = {
  concise: "Maximálně 1 až 2 krátké věty.",
  balanced: "Stručně a přehledně (2 až 4 věty).",
  detailed: "Podrobná odpověď s kompletním vysvětlením postupů.",
};

function clampNumber(value: unknown, min: number, max: number, fallback: number): number {
  const num = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(num)) return fallback;
  return Math.min(max, Math.max(min, num));
}

export function normalizeAppSettings(raw?: Partial<AppSettingsConfig> | null): AppSettingsConfig {
  const src = raw && typeof raw === "object" ? raw : {};

  const validThemes: AppThemePresetId[] = [
    "cyan-cockpit",
    "emerald-matrix",
    "amber-tactical",
    "violet-quantum",
    "oled-contrast",
  ];
  const themePreset = validThemes.includes(src.themePreset as AppThemePresetId)
    ? (src.themePreset as AppThemePresetId)
    : DEFAULT_APP_SETTINGS.themePreset;

  const validProviders: AppLlmProviderMode[] = [
    "free-cloud",
    "gemini",
    "custom-cloud",
    "local",
  ];
  const llmProvider = validProviders.includes(src.llmProvider as AppLlmProviderMode)
    ? (src.llmProvider as AppLlmProviderMode)
    : DEFAULT_APP_SETTINGS.llmProvider;

  const validPersonas: AssistantPersonaStyle[] = [
    "operator",
    "architect",
    "coder",
    "mentor",
  ];
  const assistantPersona = validPersonas.includes(src.assistantPersona as AssistantPersonaStyle)
    ? (src.assistantPersona as AssistantPersonaStyle)
    : DEFAULT_APP_SETTINGS.assistantPersona;

  const validLengths: AssistantResponseLength[] = ["concise", "balanced", "detailed"];
  const responseLength = validLengths.includes(src.responseLength as AssistantResponseLength)
    ? (src.responseLength as AssistantResponseLength)
    : DEFAULT_APP_SETTINGS.responseLength;

  const validVoices = ["Kore", "Puck", "Zephyr", "Charon", "Fenrir"] as const;
  const ttsVoiceName = validVoices.includes(src.ttsVoiceName as (typeof validVoices)[number])
    ? (src.ttsVoiceName as (typeof validVoices)[number])
    : DEFAULT_APP_SETTINGS.ttsVoiceName;

  const validLangs: AppSttLanguage[] = ["cs-CZ", "sk-SK", "en-US", "de-DE"];
  const sttLanguage = validLangs.includes(src.sttLanguage as AppSttLanguage)
    ? (src.sttLanguage as AppSttLanguage)
    : DEFAULT_APP_SETTINGS.sttLanguage;

  return {
    autoFullscreenOnTap:
      typeof src.autoFullscreenOnTap === "boolean"
        ? src.autoFullscreenOnTap
        : DEFAULT_APP_SETTINGS.autoFullscreenOnTap,
    viewportFitMode: src.viewportFitMode === "16x9" ? "16x9" : "fill",
    themePreset,
    uiFontScalePct: Math.round(
      clampNumber(src.uiFontScalePct, 85, 125, DEFAULT_APP_SETTINGS.uiFontScalePct)
    ),
    animationsEnabled:
      typeof src.animationsEnabled === "boolean"
        ? src.animationsEnabled
        : DEFAULT_APP_SETTINGS.animationsEnabled,
    clockShowSeconds:
      typeof src.clockShowSeconds === "boolean"
        ? src.clockShowSeconds
        : DEFAULT_APP_SETTINGS.clockShowSeconds,
    weatherLocation:
      typeof src.weatherLocation === "string" && src.weatherLocation.trim()
        ? src.weatherLocation.trim().slice(0, 32)
        : DEFAULT_APP_SETTINGS.weatherLocation,
    compactHeader:
      typeof src.compactHeader === "boolean"
        ? src.compactHeader
        : DEFAULT_APP_SETTINGS.compactHeader,

    llmProvider,
    cloudModelId:
      typeof src.cloudModelId === "string" && src.cloudModelId.trim()
        ? src.cloudModelId.trim()
        : DEFAULT_APP_SETTINGS.cloudModelId,
    customEndpointUrl:
      typeof src.customEndpointUrl === "string" ? src.customEndpointUrl.trim() : "",
    customModelName:
      typeof src.customModelName === "string" ? src.customModelName.trim() : "",
    assistantPersona,
    responseLength,
    llmTemperature: Number(
      clampNumber(src.llmTemperature, 0, 1, DEFAULT_APP_SETTINGS.llmTemperature).toFixed(2)
    ),
    autoApproveTier: src.autoApproveTier === 2 ? 2 : 1,
    memoryEnabled:
      typeof src.memoryEnabled === "boolean"
        ? src.memoryEnabled
        : DEFAULT_APP_SETTINGS.memoryEnabled,
    autoExtractMemory:
      typeof src.autoExtractMemory === "boolean"
        ? src.autoExtractMemory
        : DEFAULT_APP_SETTINGS.autoExtractMemory,
    contextBudgetTokens: Math.round(
      clampNumber(src.contextBudgetTokens, 4000, 64000, DEFAULT_APP_SETTINGS.contextBudgetTokens)
    ),

    speechOutputEnabled:
      typeof src.speechOutputEnabled === "boolean"
        ? src.speechOutputEnabled
        : DEFAULT_APP_SETTINGS.speechOutputEnabled,
    ttsEngine: src.ttsEngine === "cloud" ? "cloud" : "browser",
    ttsVoiceName,
    ttsRate: Number(clampNumber(src.ttsRate, 0.7, 1.5, DEFAULT_APP_SETTINGS.ttsRate).toFixed(2)),
    ttsPitch: Number(
      clampNumber(src.ttsPitch, 0.8, 1.2, DEFAULT_APP_SETTINGS.ttsPitch).toFixed(2)
    ),
    sttLanguage,
    uiSoundsEnabled:
      typeof src.uiSoundsEnabled === "boolean"
        ? src.uiSoundsEnabled
        : DEFAULT_APP_SETTINGS.uiSoundsEnabled,

    terminalFontSizePx: Math.round(
      clampNumber(src.terminalFontSizePx, 10, 16, DEFAULT_APP_SETTINGS.terminalFontSizePx)
    ),
    terminalMaxLines: Math.round(
      clampNumber(src.terminalMaxLines, 100, 1000, DEFAULT_APP_SETTINGS.terminalMaxLines)
    ),
    commandTimeoutSec: Math.round(
      clampNumber(src.commandTimeoutSec, 10, 120, DEFAULT_APP_SETTINGS.commandTimeoutSec)
    ),
    autoFixMaxAttempts: Math.round(
      clampNumber(src.autoFixMaxAttempts, 1, 5, DEFAULT_APP_SETTINGS.autoFixMaxAttempts)
    ),
    editorWordWrap:
      typeof src.editorWordWrap === "boolean"
        ? src.editorWordWrap
        : DEFAULT_APP_SETTINGS.editorWordWrap,
    autoSaveFiles:
      typeof src.autoSaveFiles === "boolean"
        ? src.autoSaveFiles
        : DEFAULT_APP_SETTINGS.autoSaveFiles,
  };
}

export function loadAppSettings(): AppSettingsConfig {
  try {
    if (typeof window === "undefined" || !window.localStorage) {
      return DEFAULT_APP_SETTINGS;
    }
    const raw = window.localStorage.getItem(APP_SETTINGS_STORAGE_KEY);
    if (!raw) return DEFAULT_APP_SETTINGS;
    return normalizeAppSettings(JSON.parse(raw) as Partial<AppSettingsConfig>);
  } catch {
    return DEFAULT_APP_SETTINGS;
  }
}

export function saveAppSettings(settings: AppSettingsConfig): void {
  try {
    if (typeof window === "undefined" || !window.localStorage) return;
    window.localStorage.setItem(
      APP_SETTINGS_STORAGE_KEY,
      JSON.stringify(normalizeAppSettings(settings))
    );
  } catch {
    // ignore storage quota errors
  }
}
