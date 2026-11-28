import { useEffect, useMemo, useRef, useState } from "react";
import {
  Bot,
  Box,
  Brain,
  Camera,
  Check,
  Cloud,
  Command,
  Copy,
  Crosshair,
  Database,
  Download,
  Eye,
  FileCode2,
  Folder,
  Glasses,
  Hand,
  HelpCircle,
  LayoutDashboard,
  Maximize2,
  Menu,
  Mic,
  Minimize2,
  Monitor,
  Move,
  Palette,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  ShieldAlert,
  SlidersHorizontal,
  Smartphone,
  Sparkles,
  TerminalSquare,
  Trash2,
  Upload,
  Volume2,
  Wrench,
  X,
  Zap,
} from "lucide-react";
import type { HandControlState, ModelStatus, XrStatus } from "@/components/VrCockpitCanvas";
import { APP_VERSION, type ApkUpdateCheckResult } from "@/lib/apkUpdater";
import { buildAssistantEndpoint } from "@/lib/assistantApi";
import { BackendSessionsPanel } from "@/components/BackendSessionsPanel";
import {
  APP_THEME_PRESETS,
  DEFAULT_APP_SETTINGS,
  type AppLlmProviderMode,
  type AppSettingsConfig,
  type AppSettingsTabId,
  type AppSttLanguage,
  type AppThemePresetId,
  type AssistantPersonaStyle,
  type AssistantResponseLength,
} from "@/lib/appSettings";
import {
  FREE_CLOUD_MODELS,
  callFreeCloudLlm,
} from "@/lib/freeCloudLlm";
import {
  DEFAULT_STEREO_CALIBRATION,
  VR_LENS_PROFILES,
  computeStereoEyeCalibrationTransform,
  filterCommandPaletteItems,
  type CommandPaletteItem,
  type StereoCalibrationConfig,
  type VrBackgroundMode,
  type VrLensProfileId,
} from "@/lib/powerFeatures";
import {
  TERMUX_ALLOW_EXTERNAL_ONELINER,
  TERMUX_LOCAL_BRIDGE_ONELINER,
  getTermuxHttpBridgeUrl,
  inferCliAgentPreset,
  isTermuxBridgeAvailable,
  setTermuxHttpBridgeUrl,
  testTermuxHttpBridge,
  type AgentCliProbeResult,
} from "@/lib/termux";

export type ViewMode = "hud" | "desk" | "stereo" | "scene3d";

const KEYBOARD_ROWS = [
  ["1", "2", "3", "4", "5", "6", "7", "8", "9", "0"],
  ["Q", "W", "E", "R", "T", "Z", "U", "I", "O", "P"],
  ["A", "S", "D", "F", "G", "H", "J", "K", "L"],
  ["⌫", "⇧", "Y", "X", "C", "V", "B", "N", "M", "↵"],
  ["␣"],
];

const actionProps = (id: string, hook: string) => ({
  id,
  "data-element-id": id,
  "data-hook": hook,
  type: "button" as const,
});

export function ArPassthroughBackground({
  mode,
}: {
  mode: VrBackgroundMode;
}) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const [cameraActive, setCameraActive] = useState(false);

  useEffect(() => {
    if (mode !== "ar-passthrough") {
      setCameraActive(false);
      return;
    }
    let stream: MediaStream | null = null;
    let cancelled = false;

    if (typeof navigator !== "undefined" && navigator.mediaDevices?.getUserMedia) {
      navigator.mediaDevices
        .getUserMedia({
          video: { facingMode: { ideal: "environment" }, width: { ideal: 1280 }, height: { ideal: 720 } },
          audio: false,
        })
        .then((s) => {
          if (cancelled) {
            s.getTracks().forEach((t) => t.stop());
            return;
          }
          stream = s;
          if (videoRef.current) {
            videoRef.current.srcObject = s;
            void videoRef.current.play().catch(() => {});
          }
          setCameraActive(true);
        })
        .catch(() => {
          setCameraActive(false);
        });
    }

    return () => {
      cancelled = true;
      if (stream) {
        stream.getTracks().forEach((t) => t.stop());
      }
    };
  }, [mode]);

  if (mode === "cockpit-3d") return null;

  if (mode === "oled-black") {
    return (
      <div
        className="vr-bg-layer oled-black-bg"
        data-testid="vr-bg-oled-black"
        aria-hidden="true"
        style={{
          position: "absolute",
          inset: 0,
          background: "#000000",
          zIndex: 1,
          pointerEvents: "none",
        }}
      />
    );
  }

  return (
    <div
      className="vr-bg-layer ar-passthrough-bg"
      data-testid="vr-bg-ar-passthrough"
      aria-hidden="true"
      style={{
        position: "absolute",
        inset: 0,
        background:
          "radial-gradient(circle at 50% 50%, rgba(12, 38, 66, 0.45), rgba(2, 8, 18, 0.85))",
        zIndex: 1,
        overflow: "hidden",
        pointerEvents: "none",
      }}
    >
      <video
        ref={videoRef}
        playsInline
        muted
        style={{
          width: "100%",
          height: "100%",
          objectFit: "cover",
          opacity: cameraActive ? 0.72 : 0,
          transition: "opacity 240ms ease",
        }}
      />
      <div
        style={{
          position: "absolute",
          top: 10,
          left: "50%",
          transform: "translateX(-50%)",
          padding: "3px 10px",
          borderRadius: 4,
          fontSize: 10,
          letterSpacing: "0.06em",
          background: "rgba(3, 18, 34, 0.78)",
          border: "1px solid rgba(56, 223, 255, 0.4)",
          color: "#7ef3ff",
        }}
      >
        {cameraActive
          ? "AR PASSTHROUGH · ŽIVÁ KAMERA AKTIVNÍ"
          : "AR PASSTHROUGH · PRŮHLEDNÉ HOLOGRAFICKÉ POZADÍ"}
      </div>
    </div>
  );
}

export function OtaUpdatePopup({
  updateCheck,
  dismissedUpdateTag,
  otaInstalling,
  onDismiss,
  onInstall,
}: {
  updateCheck: ApkUpdateCheckResult | null;
  dismissedUpdateTag: string | null;
  otaInstalling: boolean;
  onDismiss: (tag: string | null) => void;
  onInstall: () => void;
}) {
  if (
    updateCheck?.status !== "update-available" ||
    !updateCheck.latest ||
    dismissedUpdateTag === updateCheck.latest.tagName
  ) {
    return null;
  }

  const latest = updateCheck.latest;

  return (
    <div
      className="ota-popup-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="ota-popup-title"
      data-testid="ota-update-popup"
      onClick={(e) => e.stopPropagation()}
    >
      <section className="ota-popup-card">
        <div className="ota-popup-head">
          <div className="ota-popup-title-wrap">
            <span className="ota-popup-badge">NOVÉ SESTAVENÍ APK Z GITHUBU</span>
            <h2 id="ota-popup-title">Je dostupná aktualizace {latest.tagName}</h2>
          </div>
          <button
            type="button"
            className="panel-close"
            aria-label="Zavřít oznámení aktualizace"
            onClick={() => onDismiss(latest.tagName)}
          >
            <X size={14} />
          </button>
        </div>

        <div className="ota-version-row tabular-nums">
          <span className="ota-version-pill current">Aktuální: v{APP_VERSION}</span>
          <span className="ota-version-arrow">→</span>
          <span className="ota-version-pill next">Nová: {latest.tagName}</span>
          {latest.apkSizeBytes > 0 && (
            <span className="ota-version-size">
              {(latest.apkSizeBytes / (1024 * 1024)).toFixed(1)} MB
            </span>
          )}
        </div>

        <div className="ota-popup-file">
          <code>{latest.apkName}</code>
        </div>

        {latest.notes && <div className="ota-popup-notes">{latest.notes}</div>}

        <div className="ota-popup-actions">
          <button
            type="button"
            className="ota-install-btn"
            disabled={otaInstalling}
            onClick={onInstall}
          >
            <Download size={14} />{" "}
            {otaInstalling
              ? "Stahuji a spouštím instalátor…"
              : `Stáhnout a nainstalovat ${latest.tagName}`}
          </button>
          <button
            type="button"
            className="select-chip"
            onClick={() => onDismiss(latest.tagName)}
          >
            Později
          </button>
        </div>
      </section>
    </div>
  );
}

export function VrSettingsModal({
  open,
  initialTab = "general",
  appSettings = DEFAULT_APP_SETTINGS,
  onUpdateAppSettings,
  onResetAppSettings,
  isFullscreen = false,
  onToggleFullscreen,
  layoutOrientation = "landscape",
  onToggleLayoutOrientation,
  tempFahrenheit = false,
  onToggleTempUnit,
  activeProviderLabel,
  backendMode = "free-cloud",
  onTestVoiceSample,
  voiceAutoSend = true,
  onToggleVoiceAutoSend,
  voiceToTermux = false,
  onToggleVoiceToTermux,
  termuxCwd = "~/InsaneServis",
  onChangeTermuxCwd,
  terminalShell = "Bash",
  onCycleTerminalShell,
  collabMode = false,
  onToggleCollabMode,
  autoFixLoopEnabled = true,
  onToggleAutoFixLoop,
  agentCliMap = {},
  onChangeAgentCli,
  onRemoveAgentCli,
  onCheckCliConnections,
  probingCli = false,
  cliProbeMap = {},
  cliCheckSummary = null,
  onInstallCliInTermux,
  onExportBackup,
  onImportBackupClick,
  onClearVegaChat,
  onClearTerminal,
  workspaceStats,
  modelStatus,
  viewMode,
  aspect16x9,
  ipdMm,
  vrFov,
  hudCurve,
  spatialMode,
  gyroEnabled,
  xrStatus,
  handTrackingEnabled,
  handFacingMode,
  lensProfile,
  vrBgMode,
  spatialGrabEnabled,
  stereoCalibration = DEFAULT_STEREO_CALIBRATION,
  autoUpdateEnabled,
  githubRepo,
  checkingUpdate,
  updateCheck,
  copiedCmd,
  onClose,
  onSelectViewMode,
  onEnterStereoVr,
  onToggleAspect16x9,
  onChangeIpdMm,
  onChangeVrFov,
  onChangeHudCurve,
  onToggleSpatialMode,
  onToggleGyro,
  onToggleWebXr,
  onToggleHandTracking,
  onToggleHandFacing,
  onChangeLensProfile,
  onChangeVrBgMode,
  onToggleSpatialGrab,
  onChangeStereoCalibration,
  onResetStereoCalibration,
  onResetPanelOffsets,
  onOpenGestureGuide,
  onResetCameraView,
  onToggleAutoUpdate,
  onChangeGithubRepo,
  onCheckUpdate,
  onInstallLatestApk,
  onCopyApkCommands,
}: {
  open: boolean;
  initialTab?: AppSettingsTabId;
  appSettings?: AppSettingsConfig;
  onUpdateAppSettings?: (patch: Partial<AppSettingsConfig>) => void;
  onResetAppSettings?: () => void;
  isFullscreen?: boolean;
  onToggleFullscreen?: () => void;
  layoutOrientation?: "landscape" | "portrait";
  onToggleLayoutOrientation?: () => void;
  tempFahrenheit?: boolean;
  onToggleTempUnit?: () => void;
  activeProviderLabel?: string;
  backendMode?: "free-cloud" | "gemini" | "local";
  onTestVoiceSample?: () => void;
  voiceAutoSend?: boolean;
  onToggleVoiceAutoSend?: () => void;
  voiceToTermux?: boolean;
  onToggleVoiceToTermux?: () => void;
  termuxCwd?: string;
  onChangeTermuxCwd?: (cwd: string) => void;
  terminalShell?: string;
  onCycleTerminalShell?: () => void;
  collabMode?: boolean;
  onToggleCollabMode?: () => void;
  autoFixLoopEnabled?: boolean;
  onToggleAutoFixLoop?: () => void;
  agentCliMap?: Record<string, string>;
  onChangeAgentCli?: (agentId: string, cmd: string) => void;
  onRemoveAgentCli?: (agentId: string) => void;
  onCheckCliConnections?: () => void;
  probingCli?: boolean;
  cliProbeMap?: Record<string, AgentCliProbeResult>;
  cliCheckSummary?: string | null;
  onInstallCliInTermux?: (binary: string, installCmd: string) => void;
  onExportBackup?: () => void;
  onImportBackupClick?: () => void;
  onClearVegaChat?: () => void;
  onClearTerminal?: () => void;
  workspaceStats?: {
    filesCount: number;
    sessionsCount: number;
    vectorChunksCount: number;
    auditCount: number;
  };
  modelStatus: ModelStatus;
  viewMode: ViewMode;
  aspect16x9: boolean;
  ipdMm: number;
  vrFov: number;
  hudCurve: number;
  spatialMode: boolean;
  gyroEnabled: boolean;
  xrStatus: XrStatus;
  handTrackingEnabled: boolean;
  handFacingMode: "environment" | "user";
  lensProfile: VrLensProfileId;
  vrBgMode: VrBackgroundMode;
  spatialGrabEnabled: boolean;
  stereoCalibration?: StereoCalibrationConfig;
  autoUpdateEnabled: boolean;
  githubRepo: string;
  checkingUpdate: boolean;
  updateCheck: ApkUpdateCheckResult | null;
  copiedCmd: boolean;
  onClose: () => void;
  onSelectViewMode: (mode: ViewMode) => void;
  onEnterStereoVr: () => void;
  onToggleAspect16x9: () => void;
  onChangeIpdMm: (ipd: number) => void;
  onChangeVrFov: (fov: number) => void;
  onChangeHudCurve: (curve: number) => void;
  onToggleSpatialMode: () => void;
  onToggleGyro: () => void;
  onToggleWebXr: () => void;
  onToggleHandTracking: () => void;
  onToggleHandFacing: () => void;
  onChangeLensProfile: (id: VrLensProfileId) => void;
  onChangeVrBgMode: (mode: VrBackgroundMode) => void;
  onToggleSpatialGrab: () => void;
  onChangeStereoCalibration?: (patch: Partial<StereoCalibrationConfig>) => void;
  onResetStereoCalibration?: () => void;
  onResetPanelOffsets: () => void;
  onOpenGestureGuide: () => void;
  onResetCameraView: () => void;
  onToggleAutoUpdate: () => void;
  onChangeGithubRepo: (repo: string) => void;
  onCheckUpdate: () => void;
  onInstallLatestApk: () => void;
  onCopyApkCommands: () => void;
}) {
  const [activeTab, setActiveTab] = useState<AppSettingsTabId>(initialTab);
  const [testingLlm, setTestingLlm] = useState(false);
  const [newCliId, setNewCliId] = useState("");
  const [newCliCmd, setNewCliCmd] = useState("");
  const [llmTestResult, setLlmTestResult] = useState<{
    ok: boolean;
    label: string;
    latencyMs: number;
    reply: string;
  } | null>(null);

  useEffect(() => {
    if (open && initialTab) {
      setActiveTab(initialTab);
    }
  }, [open, initialTab]);

  const dragLensRef = useRef<{
    startX: number;
    startY: number;
    origOffsetX: number;
    origOffsetY: number;
  } | null>(null);

  if (!open) return null;

  const updateSetting = (patch: Partial<AppSettingsConfig>) => {
    onUpdateAppSettings?.(patch);
  };

  const runLiveCloudLlmTest = async () => {
    setTestingLlm(true);
    setLlmTestResult(null);
    const startMs = Date.now();
    try {
      const resp = await fetch(buildAssistantEndpoint("/api/assistant/test-llm"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          provider: appSettings.llmProvider,
          modelId: appSettings.cloudModelId,
          customEndpointUrl: appSettings.customEndpointUrl,
          customModelName: appSettings.customModelName,
        }),
      });
      if (resp.ok) {
        const data = (await resp.json()) as {
          ok?: boolean;
          label?: string;
          latencyMs?: number;
          reply?: string;
        };
        setLlmTestResult({
          ok: true,
          label: data.label || appSettings.cloudModelId,
          latencyMs: data.latencyMs ?? Date.now() - startMs,
          reply: data.reply || "Spojení s Cloud LLM je aktivní.",
        });
        setTestingLlm(false);
        return;
      }
    } catch {
      // fallback to direct client Free Cloud LLM check
    }

    try {
      const direct = await callFreeCloudLlm({
        modelId: appSettings.cloudModelId,
        customEndpointUrl:
          appSettings.llmProvider === "custom-cloud"
            ? appSettings.customEndpointUrl
            : undefined,
        customModelName:
          appSettings.llmProvider === "custom-cloud"
            ? appSettings.customModelName
            : undefined,
        systemInstruction:
          "Jsi Vega, AI asistent ve 3D VR kokpitu. Odpověz jednou krátkou větou česky.",
        messages: [{ role: "user", text: "Potvrď spojení s Free Cloud LLM." }],
        timeoutMs: 10000,
      });
      setLlmTestResult({
        ok: true,
        label: direct.providerLabel,
        latencyMs: direct.latencyMs,
        reply: direct.text,
      });
    } catch (err) {
      setLlmTestResult({
        ok: false,
        label: "Chyba spojení",
        latencyMs: Date.now() - startMs,
        reply: err instanceof Error ? err.message : "Cloud LLM není dostupný.",
      });
    } finally {
      setTestingLlm(false);
    }
  };

  const leftEyeTransform = computeStereoEyeCalibrationTransform(
    "L",
    ipdMm,
    lensProfile,
    stereoCalibration
  );
  const rightEyeTransform = computeStereoEyeCalibrationTransform(
    "R",
    ipdMm,
    lensProfile,
    stereoCalibration
  );
  const lensCfg = VR_LENS_PROFILES[lensProfile];

  const TABS: Array<{ id: AppSettingsTabId; label: string; icon: React.ReactNode }> = [
    { id: "general", label: "Obecné & Obrazovka", icon: <Maximize2 size={13} /> },
    { id: "ai-llm", label: "AI & Free Cloud LLM", icon: <Cloud size={13} /> },
    { id: "voice", label: "Hlas & Zvuk", icon: <Mic size={13} /> },
    { id: "terminal", label: "Terminál & Agenti", icon: <TerminalSquare size={13} /> },
    { id: "vr", label: "VR 3D & Optika", icon: <Glasses size={13} /> },
    { id: "system", label: "Systém, Záloha & APK", icon: <Database size={13} /> },
  ];

  return (
    <div className="vr-settings-backdrop" onClick={onClose} data-testid="app-settings-modal">
      <section
        className="vr-settings-card app-settings-center-card"
        onClick={(e) => e.stopPropagation()}
        style={{ width: "min(920px, 98vw)", maxHeight: "92dvh" }}
      >
        <div className="vr-settings-head">
          <div>
            <strong>Vega2 · Centrální nastavení aplikace, Cloud LLM, Hlasu & VR</strong>
            <span>
              AI Engine:{" "}
              <code data-testid="settings-active-llm-badge">
                {activeProviderLabel ||
                  (backendMode === "free-cloud"
                    ? "Free Cloud LLM"
                    : backendMode === "gemini"
                      ? "Gemini Cloud"
                      : "Lokální NLP")}
              </code>{" "}
              · Obrazovka:{" "}
              <code>{isFullscreen ? "Celá obrazovka (Fullscreen)" : "Okno 100%"}</code> · 3D scéna:{" "}
              <code>
                {modelStatus.state === "ready"
                  ? `vr_cockpit.glb (${modelStatus.meshCount ?? 109} meshů)`
                  : modelStatus.state === "loading"
                    ? `Načítám ${modelStatus.progress}%`
                    : "Fallback scéna"}
              </code>{" "}
              · Termux: {isTermuxBridgeAvailable() ? "Připojen" : "Web Preview"}
            </span>
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
            {onToggleFullscreen && (
              <button
                type="button"
                className={`select-chip ${isFullscreen ? "active" : ""}`}
                onClick={onToggleFullscreen}
                data-testid="settings-header-fullscreen-btn"
                title="Přepnout nativní celou obrazovku (Fullscreen API / F11)"
              >
                {isFullscreen ? <Minimize2 size={13} /> : <Maximize2 size={13} />}
                {isFullscreen ? "Ukončit celou obrazovku" : "Celá obrazovka"}
              </button>
            )}
            <button
              type="button"
              className="icon-button"
              onClick={onClose}
              aria-label="Zavřít nastavení"
              data-testid="close-settings-modal-btn"
            >
              <X size={15} />
            </button>
          </div>
        </div>

        {/* Category Navigation Tabs */}
        <div
          className="vr-mode-row"
          role="tablist"
          aria-label="Kategorie nastavení aplikace"
          data-testid="settings-category-tabs"
          style={{ marginBottom: 12, paddingBottom: 10 }}
        >
          {TABS.map((t) => (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={activeTab === t.id}
              className={`select-chip ${activeTab === t.id ? "active" : ""}`}
              onClick={() => setActiveTab(t.id)}
              data-testid={`settings-tab-${t.id}`}
            >
              {t.icon} {t.label}
            </button>
          ))}
        </div>

        {/* TAB 1: OBECNÉ & ZOBRAZENÍ (Fullscreen, Theme, UI Scale, Orientation, Clock & Weather) */}
        {activeTab === "general" && (
          <div className="vr-settings-grid" data-testid="settings-panel-general" style={{ marginBottom: 12 }}>
            <div
              style={{
                gridColumn: "1 / -1",
                padding: "10px 12px",
                borderRadius: 12,
                border: "1px solid rgba(64, 212, 255, 0.42)",
                background: "rgba(5, 22, 46, 0.85)",
                display: "grid",
                gap: 8,
              }}
            >
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 8 }}>
                <div>
                  <strong style={{ fontSize: 12, color: "#eafbff", display: "block" }}>
                    Režim celé obrazovky (Fullscreen) & Roztažení displeje
                  </strong>
                  <span style={{ fontSize: 10.5, color: "#8cb5cf" }}>
                    Roztáhne kokpit na 100 % plochy displeje bez okrajů a skryje lišty prohlížeče nebo systému Android.
                  </span>
                </div>
                {onToggleFullscreen && (
                  <button
                    type="button"
                    className={`select-chip ${isFullscreen ? "active" : ""}`}
                    onClick={onToggleFullscreen}
                    data-testid="general-toggle-fullscreen-btn"
                  >
                    {isFullscreen ? <Minimize2 size={13} /> : <Maximize2 size={13} />}
                    {isFullscreen ? "Aktivní: Celá obrazovka (Vypnout)" : "Spustit na celou obrazovku (F11)"}
                  </button>
                )}
              </div>

              <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
                <button
                  type="button"
                  className={`select-chip ${!aspect16x9 && appSettings.viewportFitMode === "fill" ? "active" : ""}`}
                  onClick={() => {
                    updateSetting({ viewportFitMode: "fill" });
                    if (aspect16x9) onToggleAspect16x9();
                  }}
                  data-testid="viewport-fit-fill-btn"
                >
                  <Maximize2 size={12} /> Roztáhnout na 100 % okna (Edge-to-Edge)
                </button>
                <button
                  type="button"
                  className={`select-chip ${aspect16x9 || appSettings.viewportFitMode === "16x9" ? "active" : ""}`}
                  onClick={() => {
                    updateSetting({ viewportFitMode: "16x9" });
                    if (!aspect16x9) onToggleAspect16x9();
                  }}
                  data-testid="viewport-fit-16x9-btn"
                >
                  <Monitor size={12} /> Pevný rám 16:9
                </button>
                <button
                  type="button"
                  className={`select-chip ${appSettings.autoFullscreenOnTap ? "active" : ""}`}
                  onClick={() =>
                    updateSetting({ autoFullscreenOnTap: !appSettings.autoFullscreenOnTap })
                  }
                  data-testid="toggle-auto-fullscreen-btn"
                >
                  Auto-Fullscreen při prvním dotyku: {appSettings.autoFullscreenOnTap ? "ZAP" : "VYP"}
                </button>
                {onToggleLayoutOrientation && (
                  <button
                    type="button"
                    className={`select-chip ${layoutOrientation === "portrait" ? "active" : ""}`}
                    onClick={onToggleLayoutOrientation}
                    data-testid="settings-toggle-orientation-btn"
                  >
                    <Smartphone size={12} /> Orientace:{" "}
                    {layoutOrientation === "portrait" ? "Na výšku (Portrait)" : "Na šířku (Landscape)"}
                  </button>
                )}
              </div>
            </div>

            {/* Color Theme Presets */}
            <div
              style={{
                gridColumn: "1 / -1",
                padding: "10px 12px",
                borderRadius: 12,
                border: "1px solid rgba(64, 212, 255, 0.3)",
                background: "rgba(4, 17, 36, 0.82)",
                display: "grid",
                gap: 7,
              }}
            >
              <strong style={{ fontSize: 12, color: "#eafbff", display: "flex", alignItems: "center", gap: 6 }}>
                <Palette size={13} /> Barevné schéma a vizuální téma kokpitu
              </strong>
              <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
                {(Object.keys(APP_THEME_PRESETS) as AppThemePresetId[]).map((themeId) => {
                  const preset = APP_THEME_PRESETS[themeId];
                  return (
                    <button
                      key={themeId}
                      type="button"
                      className={`select-chip ${appSettings.themePreset === themeId ? "active" : ""}`}
                      onClick={() => updateSetting({ themePreset: themeId })}
                      title={preset.description}
                      data-testid={`theme-preset-${themeId}`}
                    >
                      <span
                        style={{
                          width: 9,
                          height: 9,
                          borderRadius: "50%",
                          background: preset.accentColor,
                          display: "inline-block",
                        }}
                      />
                      {preset.label}
                    </button>
                  );
                })}
              </div>
            </div>

            <label className="vr-control">
              <span>Velikost písma a hustota UI ({appSettings.uiFontScalePct} %)</span>
              <input
                type="range"
                min={85}
                max={125}
                step={5}
                value={appSettings.uiFontScalePct}
                onChange={(e) => updateSetting({ uiFontScalePct: Number(e.target.value) })}
                data-testid="settings-ui-font-scale-slider"
              />
            </label>

            <label className="vr-control">
              <span>Zakřivení HUD panelů ({hudCurve} %)</span>
              <input
                type="range"
                min={0}
                max={100}
                value={hudCurve}
                onChange={(e) => onChangeHudCurve(Number(e.target.value))}
              />
            </label>

            <label className="vr-control">
              <span>Lokalita pro živé počasí v hlavičce</span>
              <input
                type="text"
                value={appSettings.weatherLocation}
                onChange={(e) => updateSetting({ weatherLocation: e.target.value })}
                placeholder="Milovice"
                style={{
                  padding: "5px 8px",
                  borderRadius: 7,
                  background: "rgba(3, 14, 30, 0.9)",
                  border: "1px solid rgba(64, 202, 255, 0.35)",
                  color: "#e9f8ff",
                  fontSize: 11,
                }}
                data-testid="settings-weather-location-input"
              />
            </label>

            <div className="vr-toggle-group">
              <button
                type="button"
                className={`select-chip ${appSettings.animationsEnabled ? "active" : ""}`}
                onClick={() =>
                  updateSetting({ animationsEnabled: !appSettings.animationsEnabled })
                }
              >
                <Sparkles size={12} /> Animace & efekty: {appSettings.animationsEnabled ? "ZAP" : "VYP"}
              </button>
              <button
                type="button"
                className={`select-chip ${appSettings.clockShowSeconds ? "active" : ""}`}
                onClick={() =>
                  updateSetting({ clockShowSeconds: !appSettings.clockShowSeconds })
                }
              >
                Sekundy v hodinách: {appSettings.clockShowSeconds ? "ZAP" : "VYP"}
              </button>
              {onToggleTempUnit && (
                <button
                  type="button"
                  className="select-chip"
                  onClick={onToggleTempUnit}
                >
                  Jednotka teploty: {tempFahrenheit ? "°F (Fahrenheit)" : "°C (Celsius)"}
                </button>
              )}
              <button
                type="button"
                className={`select-chip ${appSettings.compactHeader ? "active" : ""}`}
                onClick={() => updateSetting({ compactHeader: !appSettings.compactHeader })}
              >
                Kompaktní horní lišta: {appSettings.compactHeader ? "ZAP" : "VYP"}
              </button>
            </div>
          </div>
        )}

        {/* TAB 2: AI & FREE CLOUD LLM (Provider, Models, Custom Endpoint, Persona, Risk Policy & Live Test) */}
        {activeTab === "ai-llm" && (
          <div className="vr-settings-grid" data-testid="settings-panel-ai-llm" style={{ marginBottom: 12 }}>
            <div
              style={{
                gridColumn: "1 / -1",
                padding: "10px 12px",
                borderRadius: 12,
                border: "1px solid rgba(56, 224, 255, 0.45)",
                background: "rgba(5, 22, 46, 0.88)",
                display: "grid",
                gap: 8,
              }}
            >
              <div>
                <strong style={{ fontSize: 12, color: "#eafbff", display: "block" }}>
                  Poskytovatel AI pro asistentku Vega (Cloud Free LLM / Gemini / Vlastní / Offline)
                </strong>
                <span style={{ fontSize: 10.5, color: "#8cb5cf" }}>
                  Free Cloud LLM připojuje Vegu přímo na bezplatné cloudové modely (GPT-4o Mini, Qwen 2.5 Coder, Llama 3.3 70B, Mistral, DeepSeek) bez nutnosti zadávat API klíč.
                </span>
              </div>

              <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
                {(
                  [
                    {
                      id: "free-cloud",
                      label: "Free Cloud LLM (Zdarma · Bez API klíče)",
                    },
                    {
                      id: "gemini",
                      label: "Google Gemini Cloud (s Free Cloud zálohou)",
                    },
                    {
                      id: "custom-cloud",
                      label: "Vlastní OpenAI-kompatibilní Cloud URL",
                    },
                    {
                      id: "local",
                      label: "Lokální Offline NLP Engine",
                    },
                  ] as Array<{ id: AppLlmProviderMode; label: string }>
                ).map((prov) => (
                  <button
                    key={prov.id}
                    type="button"
                    className={`select-chip ${appSettings.llmProvider === prov.id ? "active" : ""}`}
                    onClick={() => updateSetting({ llmProvider: prov.id })}
                    data-testid={`llm-provider-${prov.id}`}
                  >
                    <Cloud size={12} /> {prov.label}
                  </button>
                ))}
              </div>

              {appSettings.llmProvider !== "local" && (
                <div style={{ display: "grid", gap: 6, marginTop: 4 }}>
                  <span style={{ fontSize: 11, color: "#bde8ff", fontWeight: 600 }}>
                    Aktivní Cloud LLM model:
                  </span>
                  <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
                    {FREE_CLOUD_MODELS.map((m) => (
                      <button
                        key={m.id}
                        type="button"
                        className={`select-chip ${appSettings.cloudModelId === m.id ? "active" : ""}`}
                        onClick={() =>
                          updateSetting({
                            llmProvider: "free-cloud",
                            cloudModelId: m.id,
                          })
                        }
                        title={m.description}
                        data-testid={`cloud-model-${m.id}`}
                      >
                        <Bot size={12} /> {m.label}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {appSettings.llmProvider === "custom-cloud" && (
                <div
                  style={{
                    display: "grid",
                    gridTemplateColumns: "2fr 1fr",
                    gap: 8,
                    marginTop: 4,
                  }}
                >
                  <label className="vr-control">
                    <span>OpenAI-kompatibilní Chat Completions URL</span>
                    <input
                      type="url"
                      value={appSettings.customEndpointUrl}
                      onChange={(e) => updateSetting({ customEndpointUrl: e.target.value })}
                      placeholder="https://text.pollinations.ai/openai"
                      style={{
                        padding: "5px 8px",
                        borderRadius: 7,
                        background: "rgba(3, 14, 30, 0.9)",
                        border: "1px solid rgba(64, 202, 255, 0.35)",
                        color: "#e9f8ff",
                        fontSize: 11,
                      }}
                    />
                  </label>
                  <label className="vr-control">
                    <span>Název modelu</span>
                    <input
                      type="text"
                      value={appSettings.customModelName}
                      onChange={(e) => updateSetting({ customModelName: e.target.value })}
                      placeholder="openai / qwen-coder / llama"
                      style={{
                        padding: "5px 8px",
                        borderRadius: 7,
                        background: "rgba(3, 14, 30, 0.9)",
                        border: "1px solid rgba(64, 202, 255, 0.35)",
                        color: "#e9f8ff",
                        fontSize: 11,
                      }}
                    />
                  </label>
                </div>
              )}

              <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap", marginTop: 4 }}>
                <button
                  type="button"
                  className="select-chip active"
                  disabled={testingLlm}
                  onClick={() => void runLiveCloudLlmTest()}
                  data-testid="test-cloud-llm-btn"
                >
                  <RefreshCw size={12} />{" "}
                  {testingLlm ? "Testuji spojení s Cloud LLM…" : "Otestovat Cloud LLM spojení nyní"}
                </button>
                {llmTestResult && (
                  <span
                    data-testid="test-cloud-llm-result"
                    style={{
                      fontSize: 11,
                      color: llmTestResult.ok ? "#6df2b4" : "#fda4af",
                    }}
                  >
                    {llmTestResult.ok ? "✓" : "✕"} {llmTestResult.label} ({llmTestResult.latencyMs} ms):{" "}
                    <em>{llmTestResult.reply}</em>
                  </span>
                )}
              </div>
            </div>

            <div className="vr-control">
              <span>Osobnost a styl asistenta Vega</span>
              <div style={{ display: "flex", flexWrap: "wrap", gap: 5 }}>
                {(
                  [
                    { id: "operator", label: "Stručný operátor" },
                    { id: "coder", label: "Senior vývojář" },
                    { id: "architect", label: "Systémový architekt" },
                    { id: "mentor", label: "Přátelský průvodce" },
                  ] as Array<{ id: AssistantPersonaStyle; label: string }>
                ).map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    className={`select-chip ${appSettings.assistantPersona === p.id ? "active" : ""}`}
                    onClick={() => updateSetting({ assistantPersona: p.id })}
                  >
                    {p.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="vr-control">
              <span>Délka odpovědí Vegy</span>
              <div style={{ display: "flex", flexWrap: "wrap", gap: 5 }}>
                {(
                  [
                    { id: "concise", label: "Stručná (1–2 věty)" },
                    { id: "balanced", label: "Vyvážená" },
                    { id: "detailed", label: "Podrobná" },
                  ] as Array<{ id: AssistantResponseLength; label: string }>
                ).map((len) => (
                  <button
                    key={len.id}
                    type="button"
                    className={`select-chip ${appSettings.responseLength === len.id ? "active" : ""}`}
                    onClick={() => updateSetting({ responseLength: len.id })}
                  >
                    {len.label}
                  </button>
                ))}
              </div>
            </div>

            <label className="vr-control">
              <span>Teplota / Kreativita modelu ({appSettings.llmTemperature.toFixed(2)})</span>
              <input
                type="range"
                min={0}
                max={1}
                step={0.05}
                value={appSettings.llmTemperature}
                onChange={(e) => updateSetting({ llmTemperature: Number(e.target.value) })}
              />
            </label>

            <label className="vr-control">
              <span>Token budget dlouhodobé paměti ({appSettings.contextBudgetTokens} tokenů)</span>
              <input
                type="range"
                min={4000}
                max={64000}
                step={4000}
                value={appSettings.contextBudgetTokens}
                onChange={(e) => updateSetting({ contextBudgetTokens: Number(e.target.value) })}
              />
            </label>

            <div className="vr-toggle-group">
              <button
                type="button"
                className={`select-chip ${appSettings.autoApproveTier === 2 ? "active" : ""}`}
                onClick={() =>
                  updateSetting({
                    autoApproveTier: appSettings.autoApproveTier === 2 ? 1 : 2,
                  })
                }
                title="Riziko 0–1 se provádí vždy automaticky. Při zapnutí Úrovně 2 se bez dotazu provedou i citlivější akce (Úroveň 3 destruktivní vždy vyžaduje schválení)."
              >
                <ShieldAlert size={12} /> Auto-schvalování akcí:{" "}
                {appSettings.autoApproveTier === 2
                  ? "Úroveň 0–2 (Rychlý režim)"
                  : "Pouze Úroveň 0–1 (Doporučeno)"}
              </button>
              <button
                type="button"
                className={`select-chip ${appSettings.memoryEnabled ? "active" : ""}`}
                onClick={() => updateSetting({ memoryEnabled: !appSettings.memoryEnabled })}
              >
                <Brain size={12} /> FTS5 + Vektorová paměť: {appSettings.memoryEnabled ? "ZAP" : "VYP"}
              </button>
              <button
                type="button"
                className={`select-chip ${appSettings.autoExtractMemory ? "active" : ""}`}
                onClick={() =>
                  updateSetting({ autoExtractMemory: !appSettings.autoExtractMemory })
                }
              >
                Automatické učení z konverzace: {appSettings.autoExtractMemory ? "ZAP" : "VYP"}
              </button>
            </div>
          </div>
        )}

        {/* TAB 3: HLAS & ZVUK (Voice Assistant, TTS, STT, Rate, Pitch, Sample) */}
        {activeTab === "voice" && (
          <div className="vr-settings-grid" data-testid="settings-panel-voice" style={{ marginBottom: 12 }}>
            <div className="vr-control">
              <span>Hlasová syntéza odpovědí Vegy (TTS engine)</span>
              <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
                <button
                  type="button"
                  className={`select-chip ${appSettings.speechOutputEnabled ? "active" : ""}`}
                  onClick={() =>
                    updateSetting({ speechOutputEnabled: !appSettings.speechOutputEnabled })
                  }
                >
                  <Volume2 size={12} /> Hlasový výstup:{" "}
                  {appSettings.speechOutputEnabled ? "ZAPNUTO" : "ZTLUMENO"}
                </button>
                <button
                  type="button"
                  className={`select-chip ${appSettings.ttsEngine === "browser" ? "active" : ""}`}
                  onClick={() => updateSetting({ ttsEngine: "browser" })}
                >
                  Systémový hlas prohlížeče (Okamžitý, zdarma)
                </button>
                <button
                  type="button"
                  className={`select-chip ${appSettings.ttsEngine === "cloud" ? "active" : ""}`}
                  onClick={() => updateSetting({ ttsEngine: "cloud" })}
                >
                  Cloud Gemini Neural TTS
                </button>
              </div>
            </div>

            <div className="vr-control">
              <span>Barva hlasu (Voice Persona)</span>
              <div style={{ display: "flex", flexWrap: "wrap", gap: 5 }}>
                {(["Kore", "Puck", "Zephyr", "Charon", "Fenrir"] as const).map((v) => (
                  <button
                    key={v}
                    type="button"
                    className={`select-chip ${appSettings.ttsVoiceName === v ? "active" : ""}`}
                    onClick={() => updateSetting({ ttsVoiceName: v })}
                  >
                    {v}
                  </button>
                ))}
              </div>
            </div>

            <label className="vr-control">
              <span>Rychlost řeči Vegy ({appSettings.ttsRate.toFixed(2)}×)</span>
              <input
                type="range"
                min={0.75}
                max={1.45}
                step={0.05}
                value={appSettings.ttsRate}
                onChange={(e) => updateSetting({ ttsRate: Number(e.target.value) })}
              />
            </label>

            <label className="vr-control">
              <span>Výška hlasu ({appSettings.ttsPitch.toFixed(2)})</span>
              <input
                type="range"
                min={0.8}
                max={1.2}
                step={0.05}
                value={appSettings.ttsPitch}
                onChange={(e) => updateSetting({ ttsPitch: Number(e.target.value) })}
              />
            </label>

            <div className="vr-control">
              <span>Jazyk rozpoznávání hlasu (STT Mikrofon)</span>
              <div style={{ display: "flex", flexWrap: "wrap", gap: 5 }}>
                {(
                  [
                    { id: "cs-CZ", label: "Čeština (cs-CZ)" },
                    { id: "sk-SK", label: "Slovenština (sk-SK)" },
                    { id: "en-US", label: "English (en-US)" },
                    { id: "de-DE", label: "Deutsch (de-DE)" },
                  ] as Array<{ id: AppSttLanguage; label: string }>
                ).map((lang) => (
                  <button
                    key={lang.id}
                    type="button"
                    className={`select-chip ${appSettings.sttLanguage === lang.id ? "active" : ""}`}
                    onClick={() => updateSetting({ sttLanguage: lang.id })}
                  >
                    {lang.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="vr-toggle-group">
              {onToggleVoiceAutoSend && (
                <button
                  type="button"
                  className={`select-chip ${voiceAutoSend ? "active" : ""}`}
                  onClick={onToggleVoiceAutoSend}
                >
                  Auto-odeslat po domluvení: {voiceAutoSend ? "ZAP" : "VYP"}
                </button>
              )}
              {onToggleVoiceToTermux && (
                <button
                  type="button"
                  className={`select-chip ${voiceToTermux ? "active" : ""}`}
                  onClick={onToggleVoiceToTermux}
                >
                  <TerminalSquare size={12} /> Diktovat hlas přímo do Termuxu:{" "}
                  {voiceToTermux ? "ZAP" : "VYP"}
                </button>
              )}
              <button
                type="button"
                className={`select-chip ${appSettings.uiSoundsEnabled ? "active" : ""}`}
                onClick={() =>
                  updateSetting({ uiSoundsEnabled: !appSettings.uiSoundsEnabled })
                }
              >
                Zvuková odezva rozhraní: {appSettings.uiSoundsEnabled ? "ZAP" : "VYP"}
              </button>
              {onTestVoiceSample && (
                <button
                  type="button"
                  className="select-chip active"
                  onClick={onTestVoiceSample}
                  data-testid="test-voice-sample-btn"
                >
                  <Volume2 size={12} /> Přehrát ukázku hlasu Vegy
                </button>
              )}
            </div>
          </div>
        )}

        {/* TAB 4: TERMINÁL, TERMUX & CLI AGENTI */}
        {activeTab === "terminal" && (
          <div className="vr-settings-grid" data-testid="settings-panel-terminal" style={{ marginBottom: 12 }}>
            <div
              style={{
                gridColumn: "1 / -1",
                padding: "10px 12px",
                borderRadius: 12,
                border: "1px solid rgba(56, 224, 255, 0.45)",
                background: "rgba(5, 22, 46, 0.88)",
                display: "grid",
                gap: 8,
              }}
            >
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 6 }}>
                <div>
                  <strong style={{ fontSize: 12, color: "#eafbff", display: "block" }}>
                    Propojení s aplikací Termux (1. Nativní Android APK · 2. Web / Chrome HTTP Bridge)
                  </strong>
                  <span style={{ fontSize: 10.5, color: "#8cb5cf" }}>
                    Stav bridge:{" "}
                    <code style={{ color: isTermuxBridgeAvailable() ? "#6df2b4" : "#fde047" }}>
                      {isTermuxBridgeAvailable()
                        ? `PŘIPOJEN (${getTermuxHttpBridgeUrl() || "Nativní Android APK RunCommandService"})`
                        : "Web Sandbox (nepřipojen k živému Termuxu)"}
                    </code>
                  </span>
                </div>
                <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                  <button
                    type="button"
                    className="select-chip"
                    onClick={() => {
                      void navigator.clipboard?.writeText(TERMUX_ALLOW_EXTERNAL_ONELINER);
                    }}
                    title="Zkopíruje příkaz pro povolení allow-external-apps=true v Termuxu (nutné pro Android APK)"
                    data-testid="copy-termux-apk-setup-btn"
                  >
                    <Copy size={11} /> 1. Zkopírovat příkaz pro APK (allow-external-apps)
                  </button>
                  <button
                    type="button"
                    className="select-chip"
                    onClick={() => {
                      void navigator.clipboard?.writeText(TERMUX_LOCAL_BRIDGE_ONELINER);
                    }}
                    title="Zkopíruje 1-řádkový Node.js HTTP bridge pro spuštění v Termuxu (propojí i webovou verzi v Chrome na 127.0.0.1:8765)"
                    data-testid="copy-termux-http-bridge-cmd-btn"
                  >
                    <Copy size={11} /> 2. Zkopírovat příkaz pro Web Bridge (127.0.0.1:8765)
                  </button>
                </div>
              </div>

              <div
                style={{
                  display: "grid",
                  gridTemplateColumns: "1fr auto auto",
                  gap: 6,
                  alignItems: "center",
                }}
              >
                <input
                  type="url"
                  defaultValue={getTermuxHttpBridgeUrl() || "http://127.0.0.1:8765"}
                  id="termux-http-bridge-url-input"
                  placeholder="http://127.0.0.1:8765"
                  style={{
                    padding: "5px 8px",
                    borderRadius: 7,
                    background: "rgba(3, 14, 30, 0.9)",
                    border: "1px solid rgba(64, 202, 255, 0.35)",
                    color: "#e9f8ff",
                    fontSize: 11,
                  }}
                />
                <button
                  type="button"
                  className="select-chip active"
                  onClick={async () => {
                    const inputEl = document.getElementById(
                      "termux-http-bridge-url-input"
                    ) as HTMLInputElement | null;
                    const url = inputEl?.value || "http://127.0.0.1:8765";
                    const res = await testTermuxHttpBridge(url);
                    const statusEl = document.getElementById("termux-bridge-test-status");
                    if (statusEl) {
                      statusEl.textContent = res.detail;
                      statusEl.style.color = res.ok ? "#6df2b4" : "#fda4af";
                    }
                  }}
                  data-testid="connect-termux-http-bridge-btn"
                >
                  <RefreshCw size={11} /> Připojit / Otestovat Termux HTTP Bridge
                </button>
                {getTermuxHttpBridgeUrl() && (
                  <button
                    type="button"
                    className="select-chip danger"
                    onClick={() => {
                      setTermuxHttpBridgeUrl("");
                      const statusEl = document.getElementById("termux-bridge-test-status");
                      if (statusEl) {
                        statusEl.textContent = "HTTP Bridge odpojen.";
                        statusEl.style.color = "#8cb5cf";
                      }
                    }}
                  >
                    Odpojit
                  </button>
                )}
              </div>
              <span
                id="termux-bridge-test-status"
                style={{ fontSize: 10.5, color: "#8cb5cf" }}
              >
                Pro APK stačí povolit <code>allow-external-apps=true</code> v Termuxu. Pro webový prohlížeč v telefonu vlož do Termuxu 2. příkaz a klikni na Připojit.
              </span>
            </div>

            <label className="vr-control">
              <span>Pracovní adresář projektu v Termuxu (cwd)</span>
              <input
                type="text"
                value={termuxCwd}
                onChange={(e) => onChangeTermuxCwd?.(e.target.value)}
                placeholder="~/InsaneServis"
                style={{
                  padding: "5px 8px",
                  borderRadius: 7,
                  background: "rgba(3, 14, 30, 0.9)",
                  border: "1px solid rgba(64, 202, 255, 0.35)",
                  color: "#e9f8ff",
                  fontSize: 11,
                }}
                data-testid="settings-termux-cwd-input"
              />
            </label>

            <div className="vr-control">
              <span>Výchozí shell terminálu W09</span>
              <div style={{ display: "flex", gap: 6 }}>
                <button
                  type="button"
                  className="select-chip active"
                  onClick={onCycleTerminalShell}
                >
                  <TerminalSquare size={12} /> Aktivní shell: {terminalShell} (Klikni pro přepnutí)
                </button>
              </div>
            </div>

            <label className="vr-control">
              <span>Velikost písma v terminálu a editoru ({appSettings.terminalFontSizePx} px)</span>
              <input
                type="range"
                min={10}
                max={16}
                value={appSettings.terminalFontSizePx}
                onChange={(e) => updateSetting({ terminalFontSizePx: Number(e.target.value) })}
              />
            </label>

            <label className="vr-control">
              <span>Maximální historie řádků terminálu ({appSettings.terminalMaxLines})</span>
              <input
                type="range"
                min={100}
                max={1000}
                step={50}
                value={appSettings.terminalMaxLines}
                onChange={(e) => updateSetting({ terminalMaxLines: Number(e.target.value) })}
              />
            </label>

            <label className="vr-control">
              <span>Timeout shell příkazu ({appSettings.commandTimeoutSec} s)</span>
              <input
                type="range"
                min={10}
                max={120}
                step={5}
                value={appSettings.commandTimeoutSec}
                onChange={(e) => updateSetting({ commandTimeoutSec: Number(e.target.value) })}
              />
            </label>

            <label className="vr-control">
              <span>Max. počet pokusů Auto-Fix smyčky ({appSettings.autoFixMaxAttempts}×)</span>
              <input
                type="range"
                min={1}
                max={5}
                value={appSettings.autoFixMaxAttempts}
                onChange={(e) => updateSetting({ autoFixMaxAttempts: Number(e.target.value) })}
              />
            </label>

            {Object.keys(agentCliMap).length > 0 && (
              <div
                style={{
                  gridColumn: "1 / -1",
                  padding: "10px 12px",
                  borderRadius: 12,
                  border: "1px solid rgba(64, 212, 255, 0.3)",
                  background: "rgba(4, 17, 36, 0.82)",
                  display: "grid",
                  gap: 8,
                }}
              >
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 6 }}>
                  <strong style={{ fontSize: 11.5, color: "#eafbff" }}>
                    Šablony CLI příkazů pro agenty v Termuxu (B08 Kilo Code, B09 Antigravity, B10 Freebuff + vlastní CLI agenti)
                  </strong>
                  {onCheckCliConnections && (
                    <button
                      type="button"
                      className="select-chip active"
                      disabled={probingCli}
                      data-testid="verify-all-cli-connections-btn"
                      onClick={() => {
                        const pending = inferCliAgentPreset(newCliId, newCliCmd);
                        if (pending) {
                          onChangeAgentCli?.(pending.id, pending.cmd);
                          setNewCliId("");
                          setNewCliCmd("");
                        }
                        onCheckCliConnections();
                      }}
                    >
                      <RefreshCw size={11} />{" "}
                      {probingCli ? "Ověřuji CLI v Termuxu…" : "Ověřit CLI připojení"}
                    </button>
                  )}
                </div>

                {/* Live inline connection check banner inside Settings */}
                <div
                  data-testid="cli-connection-check-banner"
                  style={{
                    padding: "7px 10px",
                    borderRadius: 8,
                    fontSize: 11,
                    background: probingCli
                      ? "rgba(56, 223, 255, 0.14)"
                      : cliCheckSummary
                        ? "rgba(22, 163, 74, 0.16)"
                        : "rgba(10, 32, 60, 0.72)",
                    border: probingCli
                      ? "1px solid rgba(56, 223, 255, 0.45)"
                      : cliCheckSummary
                        ? "1px solid rgba(74, 222, 128, 0.45)"
                        : "1px solid rgba(64, 202, 255, 0.22)",
                    color: "#e9f8ff",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                    flexWrap: "wrap",
                    gap: 6,
                  }}
                >
                  <span>
                    {probingCli
                      ? "Probíhá živý test CLI binárek v Termuxu (PATH, ~/.opencode/bin, ~/.npm-global/bin, ~/.local/bin)…"
                      : cliCheckSummary ||
                        `Nastaveno ${Object.keys(agentCliMap).length} CLI agentů. Klikni na „Ověřit CLI připojení“ pro živý test binárek v Termuxu.`}
                  </span>
                </div>

                {Object.entries(agentCliMap).map(([agentId, cmd]) => {
                  const isBuiltIn = agentId === "B08" || agentId === "B09" || agentId === "B10";
                  const probe = cliProbeMap[agentId];
                  const isReady = probe?.state === "connected";
                  const isMissing = probe?.state === "missing";
                  const isChecking = probingCli;

                  return (
                    <div
                      key={agentId}
                      data-testid={`cli-agent-row-${agentId}`}
                      style={{
                        display: "grid",
                        gap: 4,
                        padding: "6px 8px",
                        borderRadius: 8,
                        background: "rgba(3, 12, 26, 0.65)",
                        border: isReady
                          ? "1px solid rgba(74, 222, 128, 0.35)"
                          : isMissing
                            ? "1px solid rgba(251, 146, 60, 0.4)"
                            : "1px solid rgba(64, 202, 255, 0.18)",
                      }}
                    >
                      <div
                        style={{
                          display: "flex",
                          flexWrap: "wrap",
                          alignItems: "center",
                          gap: 6,
                          fontSize: 11,
                        }}
                      >
                        <code style={{ minWidth: 110, fontWeight: 700, color: "#eafbff" }}>{agentId}</code>
                        <input
                          type="text"
                          value={cmd}
                          onChange={(e) => onChangeAgentCli?.(agentId, e.target.value)}
                          style={{
                            flex: "1 1 180px",
                            minWidth: 140,
                            padding: "4px 8px",
                            borderRadius: 6,
                            background: "rgba(3, 14, 30, 0.9)",
                            border: "1px solid rgba(64, 202, 255, 0.3)",
                            color: "#e9f8ff",
                            fontSize: 11,
                          }}
                        />
                        <span
                          data-testid={`cli-status-badge-${agentId}`}
                          title={probe?.detail || "Stav CLI binárky v Termuxu"}
                          style={{
                            padding: "3px 8px",
                            borderRadius: 999,
                            fontSize: 10.5,
                            fontWeight: 600,
                            whiteSpace: "nowrap",
                            background: isChecking
                              ? "rgba(56, 223, 255, 0.16)"
                              : isReady
                                ? "rgba(34, 197, 94, 0.2)"
                                : isMissing
                                  ? "rgba(249, 115, 22, 0.22)"
                                  : "rgba(148, 163, 184, 0.16)",
                            border: isChecking
                              ? "1px solid rgba(56, 223, 255, 0.45)"
                              : isReady
                                ? "1px solid rgba(74, 222, 128, 0.5)"
                                : isMissing
                                  ? "1px solid rgba(251, 146, 60, 0.55)"
                                  : "1px solid rgba(148, 163, 184, 0.35)",
                            color: isChecking
                              ? "#7ef3ff"
                              : isReady
                                ? "#86efac"
                                : isMissing
                                  ? "#fdba74"
                                  : "#cbd5e1",
                          }}
                        >
                          {isChecking
                            ? "● Ověřuji…"
                            : isReady
                              ? `● Připojeno (${probe.binary})`
                              : isMissing
                                ? `● Chybí v PATH (${probe.binary})`
                                : "● Nepověřeno"}
                        </span>
                        {onCheckCliConnections && (
                          <button
                            type="button"
                            className="select-chip"
                            disabled={probingCli}
                            onClick={onCheckCliConnections}
                            data-testid={`verify-cli-row-btn-${agentId}`}
                            title={`Ověřit připojení ${agentId} v Termuxu`}
                          >
                            <RefreshCw size={10} /> Ověřit
                          </button>
                        )}
                        {isMissing && probe?.installCmd && onInstallCliInTermux && (
                          <button
                            type="button"
                            className="select-chip active"
                            onClick={() => onInstallCliInTermux(probe.binary, probe.installCmd!)}
                            data-testid={`install-cli-row-btn-${agentId}`}
                            title={`Spustit v Termuxu: ${probe.installCmd}`}
                          >
                            <Download size={10} /> Nainstalovat v Termuxu
                          </button>
                        )}
                        {!isBuiltIn && onRemoveAgentCli && (
                          <button
                            type="button"
                            className="select-chip danger"
                            onClick={() => onRemoveAgentCli(agentId)}
                            title={`Odebrat vlastního CLI agenta ${agentId}`}
                            data-testid={`remove-cli-row-btn-${agentId}`}
                          >
                            <Trash2 size={11} />
                          </button>
                        )}
                      </div>
                      {probe?.detail && (
                        <div style={{ fontSize: 10, color: isReady ? "#86efac" : "#94a3b8", paddingLeft: 4 }}>
                          {probe.detail}
                          {isMissing && probe.installCmd ? ` · Instalace v Termuxu: ${probe.installCmd}` : ""}
                        </div>
                      )}
                    </div>
                  );
                })}

                <div
                  style={{
                    borderTop: "1px solid rgba(64, 202, 255, 0.2)",
                    paddingTop: 8,
                    display: "grid",
                    gap: 6,
                  }}
                >
                  <div style={{ display: "flex", flexWrap: "wrap", gap: 5, alignItems: "center" }}>
                    <span style={{ fontSize: 10.5, color: "#8cb5cf", marginRight: 4 }}>
                      + Rychle přidat dalšího CLI agenta (1 klikem):
                    </span>
                    {[
                      { id: "OpenCode", label: "+ OpenCode CLI", cmd: "opencode run {prompt}" },
                      { id: "Claude-Code", label: "+ Claude Code CLI", cmd: "claude -p {prompt}" },
                      { id: "Aider-CLI", label: "+ Aider CLI", cmd: "aider --message {prompt}" },
                      { id: "Codex-CLI", label: "+ OpenAI Codex CLI", cmd: "codex {prompt}" },
                    ].map((preset) => (
                      <button
                        key={preset.id}
                        type="button"
                        className={`select-chip ${agentCliMap[preset.id] ? "active" : ""}`}
                        onClick={() => onChangeAgentCli?.(preset.id, preset.cmd)}
                        data-testid={`add-preset-cli-${preset.id.toLowerCase()}`}
                      >
                        <Plus size={11} /> {preset.label}
                      </button>
                    ))}
                  </div>
                  <div
                    style={{
                      display: "flex",
                      flexWrap: "wrap",
                      gap: 6,
                      alignItems: "center",
                    }}
                  >
                    <input
                      type="text"
                      value={newCliId}
                      onChange={(e) => setNewCliId(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") {
                          e.preventDefault();
                          const inferred = inferCliAgentPreset(newCliId, newCliCmd);
                          if (!inferred) return;
                          onChangeAgentCli?.(inferred.id, inferred.cmd);
                          setNewCliId("");
                          setNewCliCmd("");
                        }
                      }}
                      placeholder="Název / příkaz (stačí napsat např. opencode)"
                      style={{
                        flex: "1 1 160px",
                        padding: "5px 8px",
                        borderRadius: 6,
                        background: "rgba(3, 14, 30, 0.9)",
                        border: "1px solid rgba(64, 202, 255, 0.3)",
                        color: "#e9f8ff",
                        fontSize: 11,
                      }}
                      data-testid="new-cli-agent-id-input"
                    />
                    <input
                      type="text"
                      value={newCliCmd}
                      onChange={(e) => setNewCliCmd(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") {
                          e.preventDefault();
                          const inferred = inferCliAgentPreset(newCliId, newCliCmd);
                          if (!inferred) return;
                          onChangeAgentCli?.(inferred.id, inferred.cmd);
                          setNewCliId("");
                          setNewCliCmd("");
                        }
                      }}
                      placeholder="Volitelná šablona (doplní se automaticky, např. opencode run {prompt})"
                      style={{
                        flex: "2 1 220px",
                        padding: "5px 8px",
                        borderRadius: 6,
                        background: "rgba(3, 14, 30, 0.9)",
                        border: "1px solid rgba(64, 202, 255, 0.3)",
                        color: "#e9f8ff",
                        fontSize: 11,
                      }}
                      data-testid="new-cli-agent-cmd-input"
                    />
                    <button
                      type="button"
                      className="select-chip active"
                      disabled={!newCliId.trim() && !newCliCmd.trim()}
                      onClick={() => {
                        const inferred = inferCliAgentPreset(newCliId, newCliCmd);
                        if (!inferred) return;
                        onChangeAgentCli?.(inferred.id, inferred.cmd);
                        setNewCliId("");
                        setNewCliCmd("");
                      }}
                      data-testid="add-custom-cli-agent-btn"
                    >
                      <Plus size={11} /> Přidat CLI agenta
                    </button>
                  </div>
                  {(newCliId.trim() || newCliCmd.trim()) && (() => {
                    const preview = inferCliAgentPreset(newCliId, newCliCmd);
                    return preview ? (
                      <div style={{ fontSize: 10.5, color: "#7ef3ff" }}>
                        Bude přidán CLI agent: <code>{preview.id}</code> → <code>{preview.cmd}</code> (klikni na „+ Přidat CLI agenta“ nebo stiskni Enter)
                      </div>
                    ) : null;
                  })()}
                </div>
              </div>
            )}

            <div className="vr-toggle-group">
              {onToggleCollabMode && (
                <button
                  type="button"
                  className={`select-chip ${collabMode ? "active" : ""}`}
                  onClick={onToggleCollabMode}
                >
                  Spolupráce Tým 3× (Antigravity → Kilo → Freebuff): {collabMode ? "ZAP" : "VYP"}
                </button>
              )}
              {onToggleAutoFixLoop && (
                <button
                  type="button"
                  className={`select-chip ${autoFixLoopEnabled ? "active" : ""}`}
                  onClick={onToggleAutoFixLoop}
                >
                  <Zap size={12} /> Auto-Fix smyčka při chybě buildu: {autoFixLoopEnabled ? "ZAP" : "VYP"}
                </button>
              )}
              <button
                type="button"
                className={`select-chip ${appSettings.editorWordWrap ? "active" : ""}`}
                onClick={() => updateSetting({ editorWordWrap: !appSettings.editorWordWrap })}
              >
                Zalamování řádků v editoru: {appSettings.editorWordWrap ? "ZAP" : "VYP"}
              </button>
              <button
                type="button"
                className={`select-chip ${appSettings.autoSaveFiles ? "active" : ""}`}
                onClick={() => updateSetting({ autoSaveFiles: !appSettings.autoSaveFiles })}
              >
                Automatické ukládání souborů: {appSettings.autoSaveFiles ? "ZAP" : "VYP"}
              </button>
            </div>
          </div>
        )}

        {/* TAB 6: SYSTÉM, ÚLOŽIŠTĚ, ZÁLOHA & AKTUALIZACE APK */}
        {activeTab === "system" && (
          <div className="vr-settings-grid" data-testid="settings-panel-system" style={{ marginBottom: 12 }}>
            <BackendSessionsPanel />
            {workspaceStats && (
              <div
                style={{
                  gridColumn: "1 / -1",
                  display: "grid",
                  gridTemplateColumns: "repeat(auto-fit, minmax(140px, 1fr))",
                  gap: 8,
                }}
              >
                <div className="apk-build-box">
                  <span>Soubory projektu:</span>
                  <strong>{workspaceStats.filesCount}</strong>
                </div>
                <div className="apk-build-box">
                  <span>Uložené relace:</span>
                  <strong>{workspaceStats.sessionsCount}</strong>
                </div>
                <div className="apk-build-box">
                  <span>Vektorové chunky:</span>
                  <strong>{workspaceStats.vectorChunksCount}</strong>
                </div>
                <div className="apk-build-box">
                  <span>Audit záznamy:</span>
                  <strong>{workspaceStats.auditCount}</strong>
                </div>
              </div>
            )}

            <div className="vr-toggle-group">
              {onExportBackup && (
                <button
                  type="button"
                  className="select-chip active"
                  onClick={onExportBackup}
                  data-testid="settings-export-backup-btn"
                >
                  <Download size={12} /> Exportovat zálohu (.vega-backup.json)
                </button>
              )}
              {onImportBackupClick && (
                <button
                  type="button"
                  className="select-chip"
                  onClick={onImportBackupClick}
                  data-testid="settings-import-backup-btn"
                >
                  <Upload size={12} /> Importovat zálohu
                </button>
              )}
              {onClearVegaChat && (
                <button
                  type="button"
                  className="select-chip"
                  onClick={onClearVegaChat}
                >
                  <Trash2 size={12} /> Vymazat historii chatu Vegy
                </button>
              )}
              {onClearTerminal && (
                <button
                  type="button"
                  className="select-chip"
                  onClick={onClearTerminal}
                >
                  <TerminalSquare size={12} /> Vyčistit výstup terminálu
                </button>
              )}
              {onResetAppSettings && (
                <button
                  type="button"
                  className="select-chip danger"
                  onClick={onResetAppSettings}
                  data-testid="settings-reset-defaults-btn"
                >
                  <RotateCcw size={12} /> Resetovat všechna nastavení na výchozí
                </button>
              )}
            </div>
          </div>
        )}

        {/* TAB 5: VR 3D, OPTIKA & SENZORY */}
        <div
          style={{
            display: activeTab === "vr" ? "block" : "none",
          }}
          data-testid="settings-panel-vr"
        >
        <div className="vr-mode-row">
          <button
            type="button"
            className={`select-chip ${viewMode === "hud" ? "active" : ""}`}
            onClick={() => {
              onSelectViewMode("hud");
              onClose();
            }}
          >
            <LayoutDashboard size={13} /> Kokpit 16:9 (49 prvků)
          </button>
          <button
            type="button"
            className={`select-chip ${viewMode === "desk" ? "active" : ""}`}
            onClick={() => {
              onSelectViewMode("desk");
              onClose();
            }}
          >
            <Monitor size={13} /> VR Stůl & Klávesnice
          </button>
          <button
            type="button"
            className={`select-chip ${viewMode === "stereo" ? "active" : ""}`}
            onClick={() => {
              onEnterStereoVr();
              onClose();
            }}
          >
            <Glasses size={13} /> Stereo VR (L | R)
          </button>
          <button
            type="button"
            className={`select-chip ${viewMode === "scene3d" ? "active" : ""}`}
            onClick={() => {
              onSelectViewMode("scene3d");
              onClose();
            }}
          >
            <Box size={13} /> 3D Scéna (GLB)
          </button>
          <button
            type="button"
            className={`select-chip ${aspect16x9 ? "active" : ""}`}
            onClick={onToggleAspect16x9}
          >
            <Maximize2 size={13} /> Poměr 16:9: {aspect16x9 ? "ZAP" : "Plná"}
          </button>
        </div>

        <div className="vr-settings-grid">
          <label className="vr-control">
            <span>Rozteč očí Stereo VR (IPD): {ipdMm} mm</span>
            <input
              type="range"
              min={54}
              max={74}
              step={0.5}
              value={ipdMm}
              onChange={(e) => onChangeIpdMm(Number(e.target.value))}
            />
          </label>
          <label className="vr-control">
            <span>Zorné pole VR kamery (FOV): {vrFov}°</span>
            <input
              type="range"
              min={50}
              max={95}
              value={vrFov}
              onChange={(e) => onChangeVrFov(Number(e.target.value))}
            />
          </label>
          <label className="vr-control">
            <span>3D Parallax HUD náklon: {hudCurve}%</span>
            <input
              type="range"
              min={0}
              max={100}
              value={hudCurve}
              onChange={(e) => onChangeHudCurve(Number(e.target.value))}
            />
          </label>

          {/* Interactive VR Calibration Tool for .stereo-eye-hud (Pupil Distance IPD & Lens Alignment) */}
          <div
            className="ota-update-box"
            data-testid="stereo-calibration-tool"
            style={{
              borderColor: "rgba(56, 223, 255, 0.36)",
              background:
                "linear-gradient(180deg, rgba(6, 24, 46, 0.92), rgba(4, 15, 31, 0.94))",
            }}
          >
            <div className="ota-update-head">
              <div>
                <strong style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
                  <SlidersHorizontal size={13} /> Interaktivní VR kalibrace čoček a rozteče zornic (
                  <code>stereo-eye-hud</code>)
                </strong>
                <small>
                  Táhni myší/prstem v optickém náhledu L|R nebo dolaď posuvníky: IPD ({ipdMm} mm),
                  konvergenci X ({stereoCalibration.lensOffsetXPx > 0 ? "+" : ""}
                  {stereoCalibration.lensOffsetXPx} px), výšku Y (
                  {stereoCalibration.lensOffsetYPx > 0 ? "+" : ""}
                  {stereoCalibration.lensOffsetYPx} px), sklon L/R (
                  {stereoCalibration.leftEyeDeltaYPx > 0 ? "+" : ""}
                  {stereoCalibration.leftEyeDeltaYPx} px) a měřítko čočky (
                  {stereoCalibration.barrelZoomPct} %)
                </small>
              </div>
              <div style={{ display: "inline-flex", gap: 6, flexWrap: "wrap" }}>
                <button
                  type="button"
                  className={`select-chip ${stereoCalibration.showCalibrationGrid ? "active" : ""}`}
                  onClick={() =>
                    onChangeStereoCalibration?.({
                      showCalibrationGrid: !stereoCalibration.showCalibrationGrid,
                    })
                  }
                  data-testid="calib-toggle-grid-btn"
                  title="Zobrazit kalibrační terč a mřížku přímo v levém a pravém oku (.stereo-eye-hud)"
                >
                  <Crosshair size={12} /> Kalibrační mřížka v HUD:{" "}
                  {stereoCalibration.showCalibrationGrid ? "ZAP" : "VYP"}
                </button>
                <button
                  type="button"
                  className="select-chip active"
                  onClick={() => {
                    onChangeStereoCalibration?.({ showCalibrationGrid: true });
                    onEnterStereoVr();
                    onClose();
                  }}
                  data-testid="calib-launch-stereo-btn"
                  title="Spustit Stereo VR (L|R) s aktivním kalibračním terčem"
                >
                  <Glasses size={12} /> Kalibrovat ve Stereo VR
                </button>
                <button
                  type="button"
                  className="select-chip"
                  onClick={() => {
                    onChangeIpdMm(64);
                    onResetStereoCalibration?.();
                  }}
                  data-testid="calib-reset-btn"
                  title="Resetovat IPD na 64 mm a zarovnání čoček na střed (0 px, 100 %)"
                >
                  <RotateCcw size={12} /> Reset optiky
                </button>
              </div>
            </div>

            {/* Live Dual-Eye (L | R) Optical Simulator for .stereo-eye-hud */}
            <div
              data-testid="stereo-calibration-preview"
              onPointerDown={(e) => {
                dragLensRef.current = {
                  startX: e.clientX,
                  startY: e.clientY,
                  origOffsetX: stereoCalibration.lensOffsetXPx,
                  origOffsetY: stereoCalibration.lensOffsetYPx,
                };
              }}
              onPointerMove={(e) => {
                if (!dragLensRef.current) return;
                const dx = Math.round((e.clientX - dragLensRef.current.startX) * 0.45);
                const dy = Math.round((e.clientY - dragLensRef.current.startY) * 0.45);
                onChangeStereoCalibration?.({
                  lensOffsetXPx: Math.max(
                    -40,
                    Math.min(40, dragLensRef.current.origOffsetX + dx)
                  ),
                  lensOffsetYPx: Math.max(
                    -30,
                    Math.min(30, dragLensRef.current.origOffsetY + dy)
                  ),
                });
              }}
              onPointerUp={() => {
                dragLensRef.current = null;
              }}
              onPointerLeave={() => {
                dragLensRef.current = null;
              }}
              style={{
                display: "grid",
                gridTemplateColumns: "1fr 1fr",
                gap: 8,
                padding: "8px 10px",
                borderRadius: 6,
                background: "rgba(1, 8, 18, 0.88)",
                border: "1px solid rgba(56, 223, 255, 0.25)",
                cursor: "grab",
                userSelect: "none",
                touchAction: "none",
              }}
            >
              {([
                { eye: "L" as const, label: "LEVÉ OKO (L)", tf: leftEyeTransform },
                { eye: "R" as const, label: "PRAVÉ OKO (R)", tf: rightEyeTransform },
              ] as const).map(({ eye, label, tf }) => (
                <div
                  key={eye}
                  data-testid={`stereo-calib-preview-eye-${eye}`}
                  data-preview-offset-x={tf.totalOffsetX}
                  data-preview-offset-y={tf.totalOffsetY}
                  data-preview-scale={tf.effectiveScale}
                  style={{
                    position: "relative",
                    height: 112,
                    borderRadius: lensCfg.id !== "none" ? `${Math.max(12, lensCfg.borderRadiusPct)}%` : 6,
                    border: "1px solid rgba(56, 223, 255, 0.35)",
                    background:
                      "radial-gradient(circle at 50% 50%, rgba(16, 62, 102, 0.42), rgba(2, 10, 22, 0.96))",
                    overflow: "hidden",
                    boxShadow:
                      lensCfg.id !== "none"
                        ? `inset 0 0 ${Math.round(lensCfg.vignetteStrength * 45)}px rgba(0,0,0,0.9)`
                        : undefined,
                  }}
                >
                  {/* Fixed optical reference housing center */}
                  <div
                    style={{
                      position: "absolute",
                      inset: 0,
                      backgroundImage:
                        "linear-gradient(to right, rgba(56,223,255,0.08) 1px, transparent 1px), linear-gradient(to bottom, rgba(56,223,255,0.08) 1px, transparent 1px)",
                      backgroundSize: "18px 18px",
                    }}
                  />
                  {/* Moving calibrated .stereo-eye-hud lens reticle */}
                  <div
                    style={{
                      position: "absolute",
                      inset: 0,
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "center",
                      transform: `translate3d(${(tf.totalOffsetX * 0.65).toFixed(1)}px, ${(tf.totalOffsetY * 0.65).toFixed(1)}px, 0) scale(${tf.effectiveScale})`,
                      transition: "transform 60ms linear",
                    }}
                  >
                    <svg
                      width="86"
                      height="86"
                      viewBox="0 0 86 86"
                      aria-hidden="true"
                      style={{ overflow: "visible" }}
                    >
                      <circle
                        cx="43"
                        cy="43"
                        r="34"
                        fill="none"
                        stroke="rgba(56, 223, 255, 0.42)"
                        strokeWidth="1.2"
                        strokeDasharray="4 3"
                      />
                      <circle
                        cx="43"
                        cy="43"
                        r="20"
                        fill="none"
                        stroke="rgba(126, 243, 255, 0.72)"
                        strokeWidth="1.2"
                      />
                      <line
                        x1="4"
                        y1="43"
                        x2="82"
                        y2="43"
                        stroke="rgba(56, 223, 255, 0.65)"
                        strokeWidth="1"
                      />
                      <line
                        x1="43"
                        y1="4"
                        x2="43"
                        y2="82"
                        stroke="rgba(56, 223, 255, 0.65)"
                        strokeWidth="1"
                      />
                      <circle cx="43" cy="43" r="3.2" fill="#46f39b" />
                    </svg>
                  </div>
                  <div
                    className="tabular-nums"
                    style={{
                      position: "absolute",
                      top: 5,
                      left: 7,
                      right: 7,
                      display: "flex",
                      justifyContent: "space-between",
                      fontSize: 10,
                      color: "#9beeff",
                      pointerEvents: "none",
                    }}
                  >
                    <strong>{label}</strong>
                    <span>
                      X: {tf.totalOffsetX > 0 ? "+" : ""}
                      {tf.totalOffsetX}px · Y: {tf.totalOffsetY > 0 ? "+" : ""}
                      {tf.totalOffsetY}px
                    </span>
                  </div>
                  <div
                    className="tabular-nums"
                    style={{
                      position: "absolute",
                      bottom: 5,
                      left: 7,
                      right: 7,
                      display: "flex",
                      justifyContent: "space-between",
                      fontSize: 9.5,
                      color: "rgba(180, 232, 255, 0.78)",
                      pointerEvents: "none",
                    }}
                  >
                    <span>IPD posun: {tf.ipdShiftPx > 0 ? "+" : ""}{tf.ipdShiftPx}px</span>
                    <span>Měřítko: {Math.round(tf.effectiveScale * 100)}%</span>
                  </div>
                </div>
              ))}
            </div>

            {/* Sliders & Directional Nudge Controls */}
            <div
              style={{
                display: "grid",
                gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))",
                gap: 8,
                marginTop: 6,
              }}
            >
              <label className="vr-control">
                <span className="tabular-nums">
                  1. Rozteč zornic (IPD): <strong>{ipdMm} mm</strong> (54–74 mm)
                </span>
                <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                  <button
                    type="button"
                    className="select-chip"
                    onClick={() => onChangeIpdMm(Math.max(54, Number((ipdMm - 0.5).toFixed(1))))}
                    data-testid="calib-ipd-dec-btn"
                    title="Zmenšit IPD o 0.5 mm"
                  >
                    -0.5
                  </button>
                  <input
                    type="range"
                    min={54}
                    max={74}
                    step={0.5}
                    value={ipdMm}
                    onChange={(e) => onChangeIpdMm(Number(e.target.value))}
                    data-testid="calib-ipd-slider"
                    style={{ flex: 1 }}
                  />
                  <button
                    type="button"
                    className="select-chip"
                    onClick={() => onChangeIpdMm(Math.min(74, Number((ipdMm + 0.5).toFixed(1))))}
                    data-testid="calib-ipd-inc-btn"
                    title="Zvětšit IPD o 0.5 mm"
                  >
                    +0.5
                  </button>
                </div>
              </label>

              <label className="vr-control">
                <span className="tabular-nums">
                  2. Horizontální konvergence čoček (X):{" "}
                  <strong>
                    {stereoCalibration.lensOffsetXPx > 0 ? "+" : ""}
                    {stereoCalibration.lensOffsetXPx} px
                  </strong>
                </span>
                <input
                  type="range"
                  min={-40}
                  max={40}
                  step={1}
                  value={stereoCalibration.lensOffsetXPx}
                  onChange={(e) =>
                    onChangeStereoCalibration?.({ lensOffsetXPx: Number(e.target.value) })
                  }
                  data-testid="calib-offset-x-slider"
                />
              </label>

              <label className="vr-control">
                <span className="tabular-nums">
                  3. Vertikální zarovnání středu čočky (Y):{" "}
                  <strong>
                    {stereoCalibration.lensOffsetYPx > 0 ? "+" : ""}
                    {stereoCalibration.lensOffsetYPx} px
                  </strong>
                </span>
                <input
                  type="range"
                  min={-30}
                  max={30}
                  step={1}
                  value={stereoCalibration.lensOffsetYPx}
                  onChange={(e) =>
                    onChangeStereoCalibration?.({ lensOffsetYPx: Number(e.target.value) })
                  }
                  data-testid="calib-offset-y-slider"
                />
              </label>

              <label className="vr-control">
                <span className="tabular-nums">
                  4. Korekce výškové asymetrie L/R oka:{" "}
                  <strong>
                    {stereoCalibration.leftEyeDeltaYPx > 0 ? "+" : ""}
                    {stereoCalibration.leftEyeDeltaYPx} px
                  </strong>
                </span>
                <input
                  type="range"
                  min={-15}
                  max={15}
                  step={1}
                  value={stereoCalibration.leftEyeDeltaYPx}
                  onChange={(e) =>
                    onChangeStereoCalibration?.({ leftEyeDeltaYPx: Number(e.target.value) })
                  }
                  data-testid="calib-delta-y-slider"
                />
              </label>

              <label className="vr-control">
                <span className="tabular-nums">
                  5. Optický zoom / kompenzace soudku:{" "}
                  <strong>{stereoCalibration.barrelZoomPct} %</strong>
                </span>
                <input
                  type="range"
                  min={82}
                  max={108}
                  step={1}
                  value={stereoCalibration.barrelZoomPct}
                  onChange={(e) =>
                    onChangeStereoCalibration?.({ barrelZoomPct: Number(e.target.value) })
                  }
                  data-testid="calib-zoom-slider"
                />
              </label>

              <label className="vr-control">
                <span className="tabular-nums">
                  6. Velikost VR UI & Stereo HUD:{" "}
                  <strong>{stereoCalibration.vrUiScalePct ?? 100} %</strong> (75–135 %)
                </span>
                <input
                  type="range"
                  min={75}
                  max={135}
                  step={1}
                  value={stereoCalibration.vrUiScalePct ?? 100}
                  onChange={(e) =>
                    onChangeStereoCalibration?.({ vrUiScalePct: Number(e.target.value) })
                  }
                  data-testid="calib-ui-scale-slider"
                />
              </label>

              <label className="vr-control">
                <span className="tabular-nums">
                  7. Intenzita 3D efektů & hologramů:{" "}
                  <strong>{stereoCalibration.holoDepthIntensityPct ?? 100} %</strong>
                </span>
                <input
                  type="range"
                  min={0}
                  max={150}
                  step={5}
                  value={stereoCalibration.holoDepthIntensityPct ?? 100}
                  onChange={(e) =>
                    onChangeStereoCalibration?.({
                      holoDepthIntensityPct: Number(e.target.value),
                    })
                  }
                  data-testid="calib-holo-depth-slider"
                />
              </label>
            </div>
          </div>

          {/* VR Improvement #1 & #5: Lens Correction Profiles & OLED / AR Passthrough Background */}
          <div className="vr-toggle-group" data-testid="vr-optics-and-bg-controls">
            {(Object.keys(VR_LENS_PROFILES) as VrLensProfileId[]).map((id) => (
              <button
                key={id}
                type="button"
                className={`select-chip ${lensProfile === id ? "active" : ""}`}
                onClick={() => onChangeLensProfile(id)}
                data-testid={`lens-profile-${id}`}
              >
                <Eye size={12} /> Optika: {VR_LENS_PROFILES[id].label}
              </button>
            ))}
            <button
              type="button"
              className={`select-chip ${vrBgMode === "cockpit-3d" ? "active" : ""}`}
              onClick={() => onChangeVrBgMode("cockpit-3d")}
              data-testid="vr-bg-mode-cockpit"
            >
              <Box size={12} /> Pozadí: 3D Kokpit
            </button>
            <button
              type="button"
              className={`select-chip ${vrBgMode === "oled-black" ? "active" : ""}`}
              onClick={() => onChangeVrBgMode("oled-black")}
              data-testid="vr-bg-mode-oled"
            >
              <Sparkles size={12} /> Pozadí: OLED Černá
            </button>
            <button
              type="button"
              className={`select-chip ${vrBgMode === "ar-passthrough" ? "active" : ""}`}
              onClick={() => onChangeVrBgMode("ar-passthrough")}
              data-testid="vr-bg-mode-ar"
            >
              <Camera size={12} /> Pozadí: AR Passthrough
            </button>
          </div>

          <div className="vr-toggle-group">
            <button
              type="button"
              className={`select-chip ${spatialMode ? "active" : ""}`}
              onClick={onToggleSpatialMode}
            >
              <Monitor size={13} /> 3D Myš: {spatialMode ? "ZAP" : "VYP"}
            </button>
            <button
              type="button"
              className={`select-chip ${spatialGrabEnabled ? "active" : ""}`}
              onClick={onToggleSpatialGrab}
              data-testid="toggle-spatial-grab-btn"
            >
              <Move size={13} /> 3D Přesun oken rukou/myší: {spatialGrabEnabled ? "ZAP" : "VYP"}
            </button>
            <button
              type="button"
              className="select-chip"
              onClick={onResetPanelOffsets}
              data-testid="reset-panel-offsets-btn"
            >
              <RotateCcw size={13} /> Reset pozic oken
            </button>
            <button
              type="button"
              className={`select-chip ${gyroEnabled ? "active" : ""}`}
              onClick={onToggleGyro}
            >
              <Smartphone size={13} /> Gyroskop: {gyroEnabled ? "ZAP" : "VYP"}
            </button>
            <button
              type="button"
              className={`select-chip ${xrStatus.active ? "active" : ""}`}
              onClick={onToggleWebXr}
            >
              <Glasses size={13} /> WebXR:{" "}
              {xrStatus.active ? "AKTIVNÍ" : xrStatus.supported ? "Ready" : "Mobil/XR"}
            </button>
            <button
              type="button"
              className={`select-chip ${handTrackingEnabled ? "active" : ""}`}
              onClick={onToggleHandTracking}
            >
              <Hand size={13} /> Ruce: {handTrackingEnabled ? "ZAP" : "VYP"}
            </button>
            <button
              type="button"
              className="select-chip"
              onClick={onToggleHandFacing}
            >
              <Camera size={13} /> Kamera:{" "}
              {handFacingMode === "environment" ? "Zadní" : "Přední"}
            </button>
            <button
              type="button"
              className="select-chip"
              onClick={onOpenGestureGuide}
            >
              <HelpCircle size={13} /> Průvodce gesty
            </button>
            <button
              type="button"
              className="select-chip"
              onClick={onResetCameraView}
            >
              <RotateCcw size={13} /> Reset kamery
            </button>
          </div>
        </div>
        </div>

        {/* OTA APK Updater & Build Box (shown on System & APK tab and VR tab) */}
        <div
          className="vr-settings-grid"
          style={{
            display: activeTab === "system" || activeTab === "vr" ? "grid" : "none",
          }}
        >
          <div className="ota-update-box" data-testid="ota-update-box">
            <div className="ota-update-head">
              <div>
                <strong>Automatická aktualizace APK (GitHub Releases)</strong>
                <small>
                  Nainstalovaná verze: <code>v{APP_VERSION}</code> · CI/CD workflow:{" "}
                  <code>.github/workflows/build-apk.yml</code> (auto-build při každém push)
                </small>
              </div>
              <button
                type="button"
                className={`select-chip ${autoUpdateEnabled ? "active" : ""}`}
                onClick={onToggleAutoUpdate}
              >
                Auto-kontrola: {autoUpdateEnabled ? "ZAP" : "VYP"}
              </button>
            </div>
            <div className="ota-update-controls">
              <input
                aria-label="GitHub repozitář pro OTA aktualizace"
                value={githubRepo}
                onChange={(e) => onChangeGithubRepo(e.target.value)}
                placeholder="vlastnik/repozitar"
              />
              <button
                type="button"
                className="select-chip"
                disabled={checkingUpdate}
                onClick={onCheckUpdate}
              >
                <RefreshCw size={12} />{" "}
                {checkingUpdate ? "Kontroluji…" : "Zkontrolovat aktualizaci APK"}
              </button>
              {updateCheck?.latest && (
                <button
                  type="button"
                  className="select-chip active"
                  onClick={onInstallLatestApk}
                >
                  <Download size={12} /> Stáhnout a nainstalovat {updateCheck.latest.tagName}
                </button>
              )}
            </div>
            {updateCheck && (
              <div
                className={`ota-update-status status-${updateCheck.status}`}
                data-testid="ota-update-status"
              >
                {updateCheck.message}
              </div>
            )}
          </div>
          <div className="apk-build-box">
            <code>npm run build && npx cap sync android && npx cap open android</code>
            <button type="button" className="select-chip" onClick={onCopyApkCommands}>
              <Copy size={13} /> {copiedCmd ? "Zkopírováno" : "Kopírovat"}
            </button>
          </div>
        </div>
      </section>
    </div>
  );
}

/**
 * VirtualKeyboardDock — supports touch, mouse, Gaze Dwell in Stereo VR, and direct Hand-Tracking
 * camera typing ("psát i rukou") with finger-hover detection, pinch-to-type, and dwell-to-type.
 */
export function VirtualKeyboardDock({
  open,
  handTrackingEnabled,
  handControl,
  stereoMode = false,
  shiftActive,
  activeTarget,
  previewText,
  onSelectTarget,
  onClose,
  onPressKey,
  onToggleHandTracking,
}: {
  open: boolean;
  handTrackingEnabled: boolean;
  handControl?: HandControlState | null;
  stereoMode?: boolean;
  shiftActive: boolean;
  activeTarget: "chat" | "termux" | "terminal";
  previewText: string;
  onSelectTarget: (target: "chat" | "termux" | "terminal") => void;
  onClose: () => void;
  onPressKey: (key: string) => void;
  onToggleHandTracking?: () => void;
}) {
  const [hoveredKey, setHoveredKey] = useState<string | null>(null);
  const [lastTypedKey, setLastTypedKey] = useState<string | null>(null);
  const gazeTimerRef = useRef<number | null>(null);

  const triggerKey = (key: string) => {
    setLastTypedKey(key);
    window.setTimeout(() => {
      setLastTypedKey((curr) => (curr === key ? null : curr));
    }, 240);
    onPressKey(key);
  };

  useEffect(() => {
    return () => {
      if (gazeTimerRef.current !== null) window.clearTimeout(gazeTimerRef.current);
    };
  }, []);

  if (!open) return null;

  const renderKeyboardCard = (eyePrefix = "") => (
    <div
      className={`keyboard-dock ${handTrackingEnabled ? "hand-friendly" : ""} ${stereoMode ? "stereo-keyboard-dock" : ""}`}
      data-testid={eyePrefix ? `virtual-keyboard-${eyePrefix}` : "virtual-keyboard-dock"}
      onClick={(event) => event.stopPropagation()}
      style={
        stereoMode
          ? {
              position: "relative",
              bottom: "auto",
              left: "auto",
              transform: "none",
              width: "94%",
              maxWidth: 520,
              margin: "0 auto",
              zIndex: 85,
            }
          : undefined
      }
    >
      <div className="keyboard-dock-head">
        <span>
          <Menu size={14} /> VR Klávesnice ({shiftActive ? "VELKÁ" : "malá"})
          {handTrackingEnabled && (
            <em
              style={{
                marginLeft: 8,
                fontSize: 10,
                color: "#4ade80",
                fontStyle: "normal",
              }}
            >
              · Psaní rukou aktivní (štípni / podrž prst)
            </em>
          )}
        </span>
        <div style={{ display: "inline-flex", alignItems: "center", gap: 8 }}>
          <div className="keyboard-targets">
            {(
              [
                { key: "chat", label: "Chat" },
                { key: "termux", label: "Termux" },
                { key: "terminal", label: "Terminál" },
              ] as const
            ).map((item) => (
              <button
                key={item.key}
                type="button"
                className={activeTarget === item.key ? "active" : ""}
                onClick={() => onSelectTarget(item.key)}
              >
                {item.label}
              </button>
            ))}
          </div>
          {onToggleHandTracking && (
            <button
              type="button"
              className={`select-chip ${handTrackingEnabled ? "active" : ""}`}
              style={{
                whiteSpace: "nowrap",
                display: "inline-flex",
                alignItems: "center",
                gap: 5,
                padding: "4px 10px",
              }}
              onClick={onToggleHandTracking}
              title="Zapnout/vypnout psaní rukou přes kameru"
              data-testid="keyboard-hand-toggle-btn"
            >
              <Hand size={12} /> Psát rukou
            </button>
          )}
        </div>
        <button
          {...(eyePrefix ? { type: "button" as const } : actionProps("C42", "keyboard.close"))}
          onClick={onClose}
        >
          <X size={15} />
        </button>
      </div>
      <div className="keyboard-preview">
        <small>{activeTarget.toUpperCase()}:</small>
        <span>
          {previewText || "Piš rukou před kamerou (štípnutí/podržení), pohledem nebo dotykem…"}
        </span>
        {handControl?.active && (
          <small style={{ marginLeft: "auto", color: "#38dfff" }}>
            Prst: {Math.round(handControl.x * 100)}%, {Math.round(handControl.y * 100)}%
            {handControl.pinch ? " · ŠTÍPNUTÍ" : ""}
          </small>
        )}
      </div>
      {KEYBOARD_ROWS.map((row, rowIndex) => (
        <div className="keyboard-row" key={rowIndex}>
          {row.map((key, keyIndex) => {
            const label =
              key.length === 1 && /[A-Z]/.test(key)
                ? shiftActive
                  ? key
                  : key.toLowerCase()
                : key;
            const keyId = `K${rowIndex + 1}${keyIndex + 1}`;
            const isHovered = hoveredKey === key;
            const isJustTyped = lastTypedKey === key;
            return (
              <button
                key={key}
                {...(eyePrefix
                  ? { type: "button" as const, "data-stereo-key": keyId }
                  : actionProps(keyId, `keyboard.key.${key}`))}
                className={`${key === "␣" ? "space-key" : ""} ${
                  key === "⇧" && shiftActive ? "shift-on" : ""
                } ${isHovered ? "hand-hover-target" : ""}`}
                style={
                  isJustTyped
                    ? {
                        borderColor: "#4ade80",
                        boxShadow: "0 0 14px rgba(74, 222, 128, 0.55)",
                      }
                    : undefined
                }
                onMouseEnter={() => {
                  setHoveredKey(key);
                  if (stereoMode) {
                    if (gazeTimerRef.current !== null) window.clearTimeout(gazeTimerRef.current);
                    gazeTimerRef.current = window.setTimeout(() => {
                      triggerKey(key);
                    }, 620);
                  }
                }}
                onMouseLeave={() => {
                  setHoveredKey((curr) => (curr === key ? null : curr));
                  if (gazeTimerRef.current !== null) {
                    window.clearTimeout(gazeTimerRef.current);
                    gazeTimerRef.current = null;
                  }
                }}
                onClick={() => triggerKey(key)}
              >
                {label}
              </button>
            );
          })}
        </div>
      ))}
    </div>
  );

  return renderKeyboardCard();
}

export function CommandPaletteModal({
  open,
  items,
  onClose,
  onSelect,
}: {
  open: boolean;
  items: CommandPaletteItem[];
  onClose: () => void;
  onSelect: (item: CommandPaletteItem) => void;
}) {
  const [query, setQuery] = useState("");
  const [selectedIndex, setSelectedIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement | null>(null);

  const filtered = useMemo(() => filterCommandPaletteItems(items, query), [items, query]);

  useEffect(() => {
    if (open) {
      setQuery("");
      setSelectedIndex(0);
      window.setTimeout(() => inputRef.current?.focus(), 20);
    }
  }, [open]);

  useEffect(() => {
    setSelectedIndex(0);
  }, [query]);

  if (!open) return null;

  const categoryIcon = (cat: CommandPaletteItem["category"]) => {
    switch (cat) {
      case "file":
        return <FileCode2 size={14} />;
      case "vr":
        return <Glasses size={14} />;
      case "project":
        return <Folder size={14} />;
      case "tool":
        return <Wrench size={14} />;
      default:
        return <Command size={14} />;
    }
  };

  return (
    <div
      className="vr-settings-backdrop"
      data-testid="command-palette-modal"
      onClick={onClose}
    >
      <section
        className="vr-settings-card"
        style={{ maxWidth: 640, padding: 14 }}
        onClick={(e) => e.stopPropagation()}
      >
        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: 10,
            padding: "8px 12px",
            background: "rgba(4, 18, 36, 0.9)",
            border: "1px solid rgba(56, 223, 255, 0.35)",
            borderRadius: 6,
            marginBottom: 10,
          }}
        >
          <Search size={15} style={{ color: "#38dfff" }} />
          <input
            ref={inputRef}
            data-testid="command-palette-input"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Escape") {
                onClose();
              } else if (e.key === "ArrowDown") {
                e.preventDefault();
                setSelectedIndex((i) => Math.min(filtered.length - 1, i + 1));
              } else if (e.key === "ArrowUp") {
                e.preventDefault();
                setSelectedIndex((i) => Math.max(0, i - 1));
              } else if (e.key === "Enter" && filtered[selectedIndex]) {
                e.preventDefault();
                onSelect(filtered[selectedIndex]);
                onClose();
              }
            }}
            placeholder="Hledat soubor, VR režim, projekt, panel (W01–W11), plugin nebo příkaz…"
            style={{
              flex: 1,
              background: "transparent",
              border: "none",
              outline: "none",
              color: "#e6f6ff",
              fontSize: 13,
            }}
          />
          <button
            type="button"
            className="icon-button"
            onClick={onClose}
            aria-label="Zavřít příkazovou paletu"
          >
            <X size={14} />
          </button>
        </div>

        <div
          style={{
            maxHeight: 340,
            overflowY: "auto",
            display: "flex",
            flexDirection: "column",
            gap: 4,
          }}
        >
          {filtered.length === 0 ? (
            <div style={{ padding: 16, textAlign: "center", color: "#8ba6c1", fontSize: 12 }}>
              Žádný výsledek pro „{query}“
            </div>
          ) : (
            filtered.map((item, idx) => (
              <button
                key={item.id}
                type="button"
                data-testid={`palette-item-${item.id}`}
                onClick={() => {
                  onSelect(item);
                  onClose();
                }}
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: 10,
                  padding: "8px 10px",
                  borderRadius: 5,
                  textAlign: "left",
                  background:
                    idx === selectedIndex
                      ? "rgba(30, 216, 255, 0.16)"
                      : "rgba(7, 22, 42, 0.55)",
                  border:
                    idx === selectedIndex
                      ? "1px solid rgba(56, 223, 255, 0.55)"
                      : "1px solid rgba(56, 223, 255, 0.12)",
                  color: "#e6f6ff",
                  cursor: "pointer",
                }}
              >
                <span style={{ color: "#38dfff" }}>{categoryIcon(item.category)}</span>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontSize: 12, fontWeight: 600 }}>{item.title}</div>
                  <div style={{ fontSize: 11, color: "#8ba6c1" }}>{item.subtitle}</div>
                </div>
                <span
                  style={{
                    fontSize: 10,
                    textTransform: "uppercase",
                    color: "#7ef3ff",
                    padding: "2px 6px",
                    borderRadius: 3,
                    background: "rgba(30, 216, 255, 0.12)",
                  }}
                >
                  {item.category}
                </span>
              </button>
            ))
          )}
        </div>
      </section>
    </div>
  );
}
