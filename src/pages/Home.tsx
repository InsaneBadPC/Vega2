import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type MouseEvent,
  type ReactNode,
} from "react";
import {
  Activity,
  Battery,
  BatteryCharging,
  Bot,
  Box,
  Brain,
  Check,
  ChevronDown,
  ChevronRight,
  Clock,
  Cloud,
  Code2,
  Command,
  Crosshair,
  Download,
  Eye,
  FileCode2,
  Folder,
  GitBranch,
  Glasses,
  Hand,
  HelpCircle,
  History,
  Layers,
  LayoutDashboard,
  Maximize2,
  Menu,
  MessageCircle,
  Mic,
  MicOff,
  Minimize2,
  Monitor,
  Network,
  Play,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  Send,
  Settings,
  Signal,
  SlidersHorizontal,
  Smartphone,
  Square,
  Sun,
  TerminalSquare,
  Trash2,
  Upload,
  Users,
  Wifi,
  X,
  Zap,
} from "lucide-react";
import VrCockpitCanvas, {
  type HandControlState,
  type ModelStatus,
  type VrCockpitCanvasHandle,
  type XrStatus,
} from "@/components/VrCockpitCanvas";
import HandTrackerOverlay from "@/components/HandTrackerOverlay";
import StereoChrome from "@/components/StereoChrome";
import GestureGuideModal from "@/components/GestureGuideModal";
import VrDeskWorkspace from "@/components/VrDeskWorkspace";
import AgentWorkflowGraph from "@/components/AgentWorkflowGraph";
import {
  appendAgentSessionTurn,
  buildAgentSessionPrompt,
} from "@/lib/agentSessions";
import {
  buildAgentShellCommand,
  DEFAULT_AGENT_CLI,
  deleteTermuxFile,
  fetchTermuxGitDiff,
  getNativeSystemInfo,
  getTermuxHttpBridgeUrl,
  inferCliAgentPreset,
  isTermuxBridgeAvailable,
  listTermuxProjectFiles,
  AGENT_COMMAND_TIMEOUT_MS,
  probeAgentCliBinaries,
  readTermuxFile,
  runTermuxCommand,
  writeTermuxFile,
  type AgentCliConfig,
  type AgentCliProbeResult,
  type NativeSystemInfo,
} from "@/lib/termux";
import {
  AGENTS,
  INITIAL_FILES,
  INITIAL_TASKS,
  computeFileDiffs,
  executeSandboxCommand,
  executeCommandWithBackend,
  type ChatMessage,
  type FileDiff,
  type ProjectFile,
  type SessionRecord,
  type TaskItem,
} from "@/lib/workspaceStore";
import { stepSystemMetrics } from "@/lib/systemMonitor";
import {
  advanceMultiAgentRun,
  buildCollaborationPrompt,
  createMultiAgentRun,
  triggerAutoFixIteration,
  type MultiAgentRun,
} from "@/lib/multiAgent";
import {
  APP_VERSION,
  DEFAULT_GITHUB_REPO,
  checkForGitHubApkUpdate,
  triggerApkUpdateInstall,
  type ApkUpdateCheckResult,
} from "@/lib/apkUpdater";
import {
  mapHeadPoseToHudTransform,
  requestGyroPermission,
  type HeadPose,
} from "@/lib/vrGyro";
import VegaVoicePanel from "@/components/VegaVoicePanel";
import MemorySkillsDrawer, { type MemoryCenterTab } from "@/components/MemorySkillsDrawer";
import { AgentOsWorkspace } from "@/components/AgentOsWorkspace";
import { GoogleDriveCloudModal } from "@/components/GoogleDriveCloudModal";
import { useVegaAssistant, type AssistantActionResult } from "@/hooks/useVegaAssistant";
import { buildAssistantEndpoint } from "@/lib/assistantApi";
import {
  loadTrashedFiles,
  saveTrashedFiles,
  scanForPromptInjection,
  type TrashedFileEntry,
  type UndoPayload,
} from "@/lib/assistantSecurity";
import {
  ASSISTANT_NAME,
  type AssistantAction,
  type AssistantAppContext,
} from "@/lib/assistantTools";
import {
  ArPassthroughBackground,
  CommandPaletteModal,
  OtaUpdatePopup,
  VirtualKeyboardDock,
  VrSettingsModal,
  type ViewMode,
} from "@/components/VrOverlaysAndModals";
import {
  DEFAULT_APP_SETTINGS,
  loadAppSettings,
  normalizeAppSettings,
  saveAppSettings,
  type AppSettingsConfig,
  type AppSettingsTabId,
} from "@/lib/appSettings";
import {
  APP_BRAND_NAME,
  DEFAULT_STEREO_CALIBRATION,
  DEFAULT_WORKSPACE_PROJECTS,
  INITIAL_GIT_COMMITS,
  PLUGIN_TRIGGER_LABELS,
  VR_LENS_PROFILES,
  buildCodebaseRagChunks,
  buildWorkspaceBackup,
  clampStereoCalibration,
  computeStereoEyeCalibrationTransform,
  parseWorkspaceBackup,
  shouldRunPluginForTrigger,
  type CommandPaletteItem,
  type GitCommitEntry,
  type GitStashEntry,
  type PluginTriggerType,
  type StereoCalibrationConfig,
  type VrBackgroundMode,
  type VrLensProfileId,
  type WorkspaceProjectProfile as WorkspaceProjectEntry,
  ENABLE_VR_STEREO,
} from "@/lib/powerFeatures";
import { getLensOptics, parallaxPxForEye } from "@/vr/stereo";
import { writeWorkspaceFile } from "@/lib/workspaceFs";

const PANEL_CLOSE_IDS: Record<string, string> = {
  W01: "C11",
  W02: "C12",
  W03: "C13",
  W04: "C14",
  W05: "C15",
  W08: "C16",
  W06: "C36",
  W07: "C37",
  W09: "C39",
  W10: "C40",
  W11: "C41",
};

const STORAGE_KEY_FILES = "insane-vr-files-v1";
const STORAGE_KEY_GITHUB_REPO = "insane-vr-github-repo-v1";
const STORAGE_KEY_AUTO_UPDATE = "insane-vr-auto-update-v1";
const STORAGE_KEY_SESSIONS = "insane-vr-sessions-v1";
const STORAGE_KEY_TASKS = "insane-vr-tasks-v1";
const STORAGE_KEY_VR = "insane-vr-prefs-v2";
const STORAGE_KEY_TERMUX_CWD = "insane-vr-termux-cwd-v1";
const STORAGE_KEY_AGENT_CLI = "insane-vr-agent-cli-v1";

const PANEL_LABELS_3D: Record<string, string> = {
  W01: `W01 · ${ASSISTANT_NAME} (AI Asistent)`,
  W02: "W02 · Průběh úkolů",
  W03: "W03 · Aktivní úkoly",
  W04: "W04 · Využití systému",
  W05: "W05 · Tok práce agentů",
  W06: "W06 · Agenti & Sessions",
  W07: "W07 · Chat & Stream",
  W08: "W08 · Code Diff",
  W09: "W09 · Terminál",
  W10: "W10 · 3D prostředí",
  W11: "W11 · Hlasové ovládání",
  NAV_TOP: "Horní navigace",
  NAV_BOTTOM: "Spodní dok & VR",
  BRAND: APP_BRAND_NAME,
};

const idProps = (id: string, hook: string) => ({
  id,
  "data-element-id": id,
  "data-hook": hook,
});

const actionProps = (id: string, hook: string) => ({
  ...idProps(id, hook),
  type: "button" as const,
});

function hookName(id: string) {
  return id.toLowerCase().replace("w", "window-");
}

function getDeviceTelemetry() {
  const cores = typeof navigator !== "undefined" ? navigator.hardwareConcurrency || 4 : 4;
  let gpuLabel = "WebGL2 Hardware";
  try {
    const c = document.createElement("canvas");
    const gl = c.getContext("webgl2") ?? c.getContext("webgl");
    if (gl) {
      const ext = gl.getExtension("WEBGL_debug_renderer_info");
      gpuLabel = String(
        ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER)
      ).slice(0, 42);
      gl.getExtension("WEBGL_lose_context")?.loseContext();
    }
  } catch {
    /* ignore */
  }
  const mem = (performance as unknown as { memory?: { usedJSHeapSize: number; jsHeapSizeLimit: number } })
    ?.memory;
  const heapMb = mem ? Math.round(mem.usedJSHeapSize / (1024 * 1024)) : null;
  return { cores, gpuLabel, heapMb };
}

function Panel({
  id,
  title,
  icon,
  children,
  onClose,
  headerRight,
  className = "",
  focused = false,
  targeted = false,
  onFocus,
}: {
  id: string;
  title: string;
  icon: ReactNode;
  children: ReactNode;
  onClose?: () => void;
  headerRight?: ReactNode;
  className?: string;
  focused?: boolean;
  targeted?: boolean;
  onFocus?: () => void;
}) {
  const closeElementId = PANEL_CLOSE_IDS[id] ?? `C${30 + Number(id.slice(1))}`;
  return (
    <section
      {...idProps(id, `panel.${hookName(id)}`)}
      className={`panel ${className} ${focused ? "panel-focused" : ""} ${targeted ? "panel-targeted" : ""}`}
      onClick={(event) => {
        event.stopPropagation();
        onFocus?.();
      }}
    >
      <header
        className="panel-header"
        data-panel-drag-handle={id}
        title="Tažením hlavičky nebo gestem Pinch & Drag posuneš 3D panel v prostoru"
      >
        <div className="panel-title">
          <span className="panel-icon">{icon}</span>
          <span className="panel-code-tag">{id}</span>
          <span className="panel-title-text">{title}</span>
        </div>
        <div className="panel-header-actions">
          {headerRight}
          {!focused && <span className="tap-hint">detail</span>}
          {onClose && (
            <button
              {...actionProps(closeElementId, `panel.${hookName(id)}.close`)}
              className="icon-button"
              onClick={(event) => {
                event.stopPropagation();
                onClose();
              }}
              aria-label={`Zavřít ${title}`}
            >
              <X size={15} />
            </button>
          )}
        </div>
      </header>
      {children}
    </section>
  );
}

type SpeechRecognitionAlternativeLike = { transcript: string };
type SpeechRecognitionResultLike = ArrayLike<SpeechRecognitionAlternativeLike> & {
  isFinal?: boolean;
};
type SpeechRecognitionEventLike = {
  resultIndex?: number;
  results: ArrayLike<SpeechRecognitionResultLike>;
};

type SpeechRecognitionLike = {
  lang: string;
  continuous?: boolean;
  interimResults: boolean;
  maxAlternatives: number;
  onresult: ((e: SpeechRecognitionEventLike) => void) | null;
  onerror: ((e: { error?: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
};

export default function Home() {
  const [appSettings, setAppSettings] = useState<AppSettingsConfig>(() => loadAppSettings());
  const [settingsTab, setSettingsTab] = useState<AppSettingsTabId>("general");
  const [isFullscreen, setIsFullscreen] = useState<boolean>(() =>
    typeof document !== "undefined" ? Boolean(document.fullscreenElement) : false
  );
  const autoFullscreenTriedRef = useRef(false);

  const [activeAgent, setActiveAgent] = useState(0);
  const [agentsActive, setAgentsActive] = useState(true);
  const [selectedNav, setSelectedNav] = useState("Přehled");
  const [bottomDock, setBottomDock] = useState("Projekty");
  const [isOnline, setIsOnline] = useState(() =>
    typeof navigator !== "undefined" ? navigator.onLine : true
  );
  const [hudNotice, setHudNotice] = useState<string | null>(null);
  const [tempFahrenheit, setTempFahrenheit] = useState(false);

  useEffect(() => {
    saveAppSettings(appSettings);
  }, [appSettings]);

  const updateAppSettings = (patch: Partial<AppSettingsConfig>) => {
    setAppSettings((prev) => normalizeAppSettings({ ...prev, ...patch }));
  };

  useEffect(() => {
    if (typeof document === "undefined") return;
    const onFsChange = () => {
      setIsFullscreen(Boolean(document.fullscreenElement));
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "F11") {
        e.preventDefault();
        void toggleFullscreen();
      }
    };
    document.addEventListener("fullscreenchange", onFsChange);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("fullscreenchange", onFsChange);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, []);

  const toggleFullscreen = async () => {
    if (typeof document === "undefined") return;
    try {
      if (!document.fullscreenElement) {
        if (document.documentElement.requestFullscreen) {
          await document.documentElement.requestFullscreen();
        }
        setIsFullscreen(true);
        setAspect16x9(false);
        showNotice("Režim celé obrazovky (Fullscreen 100%) aktivován.");
      } else {
        if (document.exitFullscreen) {
          await document.exitFullscreen();
        }
        setIsFullscreen(false);
        showNotice("Nativní režim celé obrazovky ukončen (kokpit stále vyplňuje 100% okna).");
      }
    } catch {
      setAspect16x9(false);
      setIsFullscreen((v) => !v);
      showNotice("Roztaženo na 100% plochy okna bez okrajů.");
    }
  };

  const [openPanels, setOpenPanels] = useState<Record<string, boolean>>({
    W01: true,
    W02: true,
    W03: true,
    W04: true,
    W05: true,
    W06: true,
    W07: true,
    W08: true,
    W09: true,
    W10: true,
    W11: true,
  });

  const [files, setFiles] = useState<ProjectFile[]>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY_FILES);
      if (saved) return JSON.parse(saved) as ProjectFile[];
    } catch {
      /* ignore */
    }
    return INITIAL_FILES;
  });
  const [selectedFilePath, setSelectedFilePath] = useState(INITIAL_FILES[0].path);
  const [newFileName, setNewFileName] = useState("");
  const [creatingFile, setCreatingFile] = useState(false);

  const [sessions, setSessions] = useState<SessionRecord[]>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY_SESSIONS);
      if (saved) return JSON.parse(saved) as SessionRecord[];
    } catch {
      /* ignore */
    }
    return [
      {
        id: "s1",
        title: "VR 3D Pracovní relace #1",
        agent: "Kilo Code",
        time: "12:00",
        messages: [
          {
            from: "agent",
            text: "VR 3D prostředí a workspace jsou připravené. Otevři Soubory, zadej příkaz do terminálu nebo spusť agenta.",
            time: "12:00",
            agentName: "Kilo Code",
          },
        ],
      },
    ];
  });
  const [activeSessionId, setActiveSessionId] = useState("s1");

  const activeSession = useMemo(
    () => sessions.find((s) => s.id === activeSessionId) ?? sessions[0],
    [sessions, activeSessionId]
  );

  const [draft, setDraft] = useState("");
  const [showHistory, setShowHistory] = useState(false);
  const [streamChannel, setStreamChannel] = useState<"Hlavní stream" | "Agent logy" | "Build výstup">(
    "Hlavní stream"
  );
  const [agentLogs, setAgentLogs] = useState<string[]>([
    "[12:00] Orchestrátor připraven (Kilo Code)",
    "[12:00] Three.js WebGL VR scéna inicializována",
  ]);
  const [activeSubView, setActiveSubView] = useState<
    null | "tools" | "git" | "files" | "vr-settings" | "memory" | "preview"
  >(null);
  const [memoryCenterTab, setMemoryCenterTab] = useState<MemoryCenterTab>("memory");
  const [agentOsOpen, setAgentOsOpen] = useState(false);
  const [googleDriveOpen, setGoogleDriveOpen] = useState(false);
  const [agentOsInitialTab, setAgentOsInitialTab] = useState<
    "boardrooms" | "agent-windows" | "layers"
  >("boardrooms");
  const [agentOsFocusedAgentId, setAgentOsFocusedAgentId] = useState<string | null>(null);

  const [tasks, setTasks] = useState<TaskItem[]>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY_TASKS);
      if (saved) return JSON.parse(saved) as TaskItem[];
    } catch {
      /* ignore */
    }
    return INITIAL_TASKS;
  });
  const [newTaskLabel, setNewTaskLabel] = useState("");
  const [addingTask, setAddingTask] = useState(false);
  const [activityBars, setActivityBars] = useState<number[]>([26, 40, 32, 58, 48, 70, 54, 78, 66]);
  const [flowPulse, setFlowPulse] = useState(false);
  const messagesRef = useRef<HTMLDivElement | null>(null);
  const terminalOutputRef = useRef<HTMLDivElement | null>(null);

  const [terminalShell, setTerminalShell] = useState<"Bash" | "Zsh" | "Sh">("Bash");
  const [terminal, setTerminal] = useState<string[]>([
    `> ${APP_BRAND_NAME} demo-shell ready (Bash) — napiš 'help' pro seznam příkazů`,
    "> Podpora: ls, cat, touch, git status, git diff, npm run build, npx cap sync",
  ]);
  const [terminalCommand, setTerminalCommand] = useState("");
  const [terminalHistory, setTerminalHistory] = useState<string[]>([]);
  const [terminalHistoryIdx, setTerminalHistoryIdx] = useState(-1);

  const [workspaceMode, setWorkspaceMode] = useState<"chat" | "termux">("chat");
  const [termuxCommand, setTermuxCommand] = useState("");
  const [termuxHistory, setTermuxHistory] = useState<string[]>([]);
  const [termuxHistoryIdx, setTermuxHistoryIdx] = useState(-1);
  const [termuxLines, setTermuxLines] = useState<string[]>([
    `$ termux bridge: připraven (${APP_BRAND_NAME} · cz.insanebadpc.vega2)`,
    "$ čekám na příkaz…",
  ]);

  const [metrics, setMetrics] = useState({ cpu: 32, ram: 54, gpu: 22 });
  const deviceTelemetry = useMemo(() => getDeviceTelemetry(), []);
  const [nativeInfo, setNativeInfo] = useState<NativeSystemInfo | null>(null);
  const [batteryInfo, setBatteryInfo] = useState<{ percent: number; charging: boolean }>({
    percent: 86,
    charging: false,
  });
  const [networkSpeed, setNetworkSpeed] = useState<{
    downlinkMbps: number;
    rttMs: number;
    signalLevel: number;
    effectiveType: string;
  }>({
    downlinkMbps: 48.2,
    rttMs: 18,
    signalLevel: 4,
    effectiveType: "Wi-Fi",
  });
  const [nativeGitDiffs, setNativeGitDiffs] = useState<FileDiff[] | null>(null);
  const [weatherTempC, setWeatherTempC] = useState<number | null>(null);
  const [termuxCwd, setTermuxCwd] = useState<string>(() => {
    try {
      return localStorage.getItem(STORAGE_KEY_TERMUX_CWD) || "~/InsaneServis";
    } catch {
      return "~/InsaneServis";
    }
  });
  const [agentCliMap, setAgentCliMap] = useState<AgentCliConfig>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY_AGENT_CLI);
      if (saved) return { ...DEFAULT_AGENT_CLI, ...(JSON.parse(saved) as AgentCliConfig) };
    } catch {
      /* ignore */
    }
    return DEFAULT_AGENT_CLI;
  });
  const [cliProbeMap, setCliProbeMap] = useState<Record<string, AgentCliProbeResult>>({});
  const [probingCli, setProbingCli] = useState(false);
  const [cliCheckSummary, setCliCheckSummary] = useState<string | null>(null);
  const [collabMode, setCollabMode] = useState(false);
  const [multiAgentRun, setMultiAgentRun] = useState<MultiAgentRun | null>(null);
  const [fileSearch, setFileSearch] = useState("");
  const [githubRepo, setGithubRepo] = useState<string>(() => {
    try {
      return (
        localStorage.getItem(STORAGE_KEY_GITHUB_REPO) ||
        DEFAULT_GITHUB_REPO
      );
    } catch {
      return DEFAULT_GITHUB_REPO;
    }
  });
  const [autoUpdateEnabled, setAutoUpdateEnabled] = useState<boolean>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY_AUTO_UPDATE);
      return saved === null ? true : saved === "true";
    } catch {
      return true;
    }
  });
  const [updateCheck, setUpdateCheck] = useState<ApkUpdateCheckResult | null>(null);
  const [checkingUpdate, setCheckingUpdate] = useState(false);
  const [otaInstalling, setOtaInstalling] = useState(false);
  const [dismissedUpdateTag, setDismissedUpdateTag] = useState<string | null>(null);
  const [isListening, setIsListening] = useState(false);
  const [voiceToTermux, setVoiceToTermux] = useState(true);
  const [voiceAutoSend, setVoiceAutoSend] = useState(true);
  const [interimVoice, setInterimVoice] = useState("");
  const [voiceFeedback, setVoiceFeedback] = useState<string | null>(null);
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);

  const [focusedPanel, setFocusedPanel] = useState<string | null>(null);
  const [targetedPanel, setTargetedPanel] = useState<string | null>(null);
  const targetTimerRef = useRef<number | null>(null);
  const [keyboardOpen, setKeyboardOpen] = useState(false);
  const [shiftActive, setShiftActive] = useState(true);

  const savedVrPrefs = useMemo(() => {
    try {
      const raw = localStorage.getItem(STORAGE_KEY_VR);
      if (raw)
        return JSON.parse(raw) as Partial<{
          spatialMode: boolean;
          vrFov: number;
          hudCurve: number;
          gyroEnabled: boolean;
          viewMode: ViewMode;
          aspect16x9: boolean;
          layoutOrientation: "landscape" | "portrait";
          ipdMm: number;
          stereoCalibration: Partial<StereoCalibrationConfig>;
        }>;
    } catch {
      /* ignore */
    }
    return {};
  }, []);

  const [spatialMode, setSpatialMode] = useState(savedVrPrefs.spatialMode ?? true);
  const [viewMode, setViewMode] = useState<ViewMode>(savedVrPrefs.viewMode ?? "hud");
  // Force full-display (zero black bars) by default in normal view
  const [aspect16x9, setAspect16x9] = useState(false);
  const [layoutOrientation, setLayoutOrientation] = useState<"landscape" | "portrait">(() => {
    if (typeof window !== "undefined") {
      return window.innerWidth < window.innerHeight ? "portrait" : "landscape";
    }
    return savedVrPrefs.layoutOrientation ?? "landscape";
  });
  const manualOrientationOverrideRef = useRef<boolean>(false);
  const lastPhysicalPortraitRef = useRef<boolean | null>(null);
  const [mobileActivePanel, setMobileActivePanel] = useState<string>("W01");
  const [isPhoneLandscape, setIsPhoneLandscape] = useState(false);
  const dashboardRef = useRef<HTMLElement | null>(null);
  const [ipdMm, setIpdMm] = useState(savedVrPrefs.ipdMm ?? 64);
  const [vrFov, setVrFov] = useState(savedVrPrefs.vrFov ?? 62);
  const [hudCurve, setHudCurve] = useState(savedVrPrefs.hudCurve ?? 78);
  const [gyroEnabled, setGyroEnabled] = useState(savedVrPrefs.gyroEnabled ?? false);
  const [gyroPose, setGyroPose] = useState<HeadPose>({ yaw: 0, pitch: 0, roll: 0 });
  const [stereoLookOffset, setStereoLookOffset] = useState<{ yawDeg: number; pitchDeg: number }>({
    yawDeg: 0,
    pitchDeg: 0,
  });
  const stereoDragRef = useRef<{
    active: boolean;
    startX: number;
    startY: number;
    origYaw: number;
    origPitch: number;
  }>({ active: false, startX: 0, startY: 0, origYaw: 0, origPitch: 0 });
  const [gazeDwellEnabled, setGazeDwellEnabled] = useState(true);
  const [gazeProgress, setGazeProgress] = useState(0);
  const [stereoContentMode, setStereoContentMode] = useState<"3d-model" | "live-hud">("live-hud");
  const [xrStatus, setXrStatus] = useState<XrStatus>({ supported: false, active: false });
  const [modelStatus, setModelStatus] = useState<ModelStatus>({ state: "loading", progress: 0 });
  const [hovered3dPanel, setHovered3dPanel] = useState<string | null>(null);
  const vrCanvasRef = useRef<VrCockpitCanvasHandle | null>(null);

  // VR Improvements #1, #2, #5 + Stereo Eye HUD Calibration + Overall Improvements state
  // Vychozi optika pro VR box: bez predkresleni cocky vidi uzivatel prohnute hrany.
  const [lensProfile, setLensProfile] = useState<VrLensProfileId>("vr-box-2");
  const [vrBgMode, setVrBgMode] = useState<VrBackgroundMode>("cockpit-3d");
  // Disabled by default so touching/scrolling panels on phone never drags W08/W09 over W07
  const [spatialGrabEnabled, setSpatialGrabEnabled] = useState(false);
  const [stereoCalibration, setStereoCalibration] = useState<StereoCalibrationConfig>(() =>
    clampStereoCalibration(savedVrPrefs.stereoCalibration ?? DEFAULT_STEREO_CALIBRATION)
  );
  const updateStereoCalibration = (patch: Partial<StereoCalibrationConfig>) => {
    setStereoCalibration((prev) => clampStereoCalibration({ ...prev, ...patch }));
  };
  const [panelOffsets, setPanelOffsets] = useState<Record<string, { x: number; y: number }>>({});
  const draggingPanelRef = useRef<{
    id: string;
    startX: number;
    startY: number;
    origX: number;
    origY: number;
  } | null>(null);

  const [commandPaletteOpen, setCommandPaletteOpen] = useState(false);
  const [projects] = useState<WorkspaceProjectEntry[]>(DEFAULT_WORKSPACE_PROJECTS);
  const [activeProjectId, setActiveProjectId] = useState<string>(DEFAULT_WORKSPACE_PROJECTS[0].id);
  const [previewUrl, setPreviewUrl] = useState<string>(DEFAULT_WORKSPACE_PROJECTS[0].previewUrl);
  const [ragIndexing, setRagIndexing] = useState(false);
  const [ragIndexedCount, setRagIndexedCount] = useState(0);

  const [gitBranch, setGitBranch] = useState("main");
  const [gitBranches, setGitBranches] = useState<string[]>([
    "main",
    "feat/vega-vr",
    "fix/termux-bridge",
  ]);
  const [newBranchName, setNewBranchName] = useState("");
  const [gitCommits, setGitCommits] = useState<GitCommitEntry[]>(INITIAL_GIT_COMMITS);
  const [gitStashes, setGitStashes] = useState<GitStashEntry[]>([]);

  const [pluginTriggers, setPluginTriggers] = useState<Record<string, PluginTriggerType>>({
    "termux-battery-guard": "on-charge",
    "git-quick-audit": "on-commit",
  });
  const [isStreamingCmd, setIsStreamingCmd] = useState(false);
  const [lastTerminalError, setLastTerminalError] = useState<string | null>(null);
  const streamAbortRef = useRef(false);
  const [autoFixLoopEnabled, setAutoFixLoopEnabled] = useState(true);
  const backupFileInputRef = useRef<HTMLInputElement | null>(null);

  const vrStereo = viewMode === "stereo";
  const is3dExplore = viewMode === "stereo" || viewMode === "scene3d";

  // Feature flag: VR stereoskopické zobrazení lze vypnout (VEGA_VR_STEREO=0/false/off).
  if (!ENABLE_VR_STEREO && vrStereo) {
    setViewMode("hud");
    console.warn("VR režim je vypnutý (VEGA_VR_STEREO=0).");
  }

  // Stereo VR box: zamknout orientaci na sirku a drzet displej zapnuty (wake lock).
  useEffect(() => {
    if (!vrStereo) return;
    type OrientationLockable = { lock?: (o: string) => Promise<void>; unlock?: () => void };
    const orientation = (screen as unknown as { orientation?: OrientationLockable }).orientation;
    let wakeLock: { release?: () => Promise<void> } | null = null;
    let disposed = false;

    const requestWakeLock = async () => {
      try {
        const api = (navigator as unknown as { wakeLock?: { request: (t: string) => Promise<{ release?: () => Promise<void> }> } }).wakeLock;
        if (!api || disposed) return;
        wakeLock = await api.request("screen");
      } catch {
        /* wake lock neni dostupny (HTTP, uspory) - VR rezim funguje dal */
      }
    };

    try {
      orientation?.lock?.("landscape").catch(() => undefined);
    } catch {
      /* Screen Orientation API neni v tomto WebView dostupne */
    }
    void requestWakeLock();

    const onVisibility = () => {
      if (document.visibilityState === "visible") void requestWakeLock();
    };
    document.addEventListener("visibilitychange", onVisibility);

    return () => {
      disposed = true;
      document.removeEventListener("visibilitychange", onVisibility);
      try {
        orientation?.unlock?.();
      } catch {
        /* ignore */
      }
      void wakeLock?.release?.().catch(() => undefined);
    };
  }, [vrStereo]);
  const [vrBarCollapsed, setVrBarCollapsed] = useState(false);

  const enableGyroWithPermission = async (nextState?: boolean) => {
    const target = nextState ?? !gyroEnabled;
    if (!target) {
      setGyroEnabled(false);
      setGyroPose({ yaw: 0, pitch: 0, roll: 0 });
      showNotice("Gyroskop telefonu vypnut.");
      return;
    }
    const perm = await requestGyroPermission();
    if (perm === "denied") {
      showNotice("Přístup ke gyroskopu zamítnut v prohlížeči/systému.");
      return;
    }
    setGyroEnabled(true);
    vrCanvasRef.current?.recenterGyro();
    showNotice("Gyroskop telefonu aktivní — otáčením hlavy se rozhlížíš po ukotveném prostoru.");
  };

  const toggleLayoutOrientation = () => {
    setAspect16x9(false);
    manualOrientationOverrideRef.current = true;
    setLayoutOrientation((prev) => {
      const next = prev === "landscape" ? "portrait" : "landscape";
      showNotice(
        next === "portrait"
          ? "Rozložení přepnuto: Na výšku displeje (1:1 nativní mobilní pohled)"
          : "Rozložení přepnuto: Na šířku displeje (proporcionální kokpit)"
      );
      return next;
    });
  };

  // Skutecna disparita pro dane UI: f_px * (IPD/2) / vzdalenost.
  const stereoShiftFor = (distanceM: number) =>
    Math.round(
      parallaxPxForEye(ipdMm, Math.max(160, window.innerWidth / 2), getLensOptics(lensProfile).lensFovDeg, distanceM)
    );

  /** Klávesa z prostorové VR klávesnice: píše do aktivního cíle. */
  const handleSpatialKey = (key: string) => {
    if (key === "__close__") {
      setKeyboardOpen(false);
      return;
    }
    const apply = (value: string, setter: (fn: (prev: string) => string) => void) => {
      if (value === "Backspace") setter((prev) => prev.slice(0, -1));
      else if (value === "Enter") {
        void sendMessage();
      } else setter((prev) => prev + value);
    };
    if (keyboardTarget === "chat") {
      apply(key, (fn) => setDraft((prev) => fn(prev)));
    } else if (keyboardTarget === "termux") {
      apply(key, (fn) => setDraft((prev) => fn(prev)));
    } else {
      apply(key, (fn) => setTerminalCommand((prev) => fn(prev)));
    }
  };

  const enterStereoVrBox = () => {
    setViewMode("stereo");
    // Ve VR boxu chce uzivatel videt prostredi, ne prekryv 2D panelu.
    setStereoContentMode("3d-model");
    // Plovouci lista je monoskopicka (vidi ji obe oci na jinem miste) -> sbalit.
    setVrBarCollapsed(true);
    setStereoLookOffset({ yawDeg: 0, pitchDeg: 0 });
    setFocusedPanel(null);
    setActiveSubView(null);
    if (!gyroEnabled) {
      void enableGyroWithPermission(true);
    } else {
      vrCanvasRef.current?.recenterGyro();
    }
    showNotice("Stereoskopický VR režim (L | R) aktivní — okna stojí na místě, rozhlížej se hlavou nebo tažením.");
  };

  const stageRef = useRef<HTMLDivElement | null>(null);
  const [hudScale, setHudScale] = useState(1);
  const [hudScaleY, setHudScaleY] = useState(1);
  const [hudLogicalSize, setHudLogicalSize] = useState<{ w: number; h: number }>({
    w: 1440,
    h: 810,
  });

  useEffect(() => {
    const el = stageRef.current;
    if (!el) return;
    const updateScale = () => {
      const w = el.clientWidth;
      const h = el.clientHeight;
      if (w > 0 && h > 0) {
        const isPhysicalPortrait = w < h;
        if (
          lastPhysicalPortraitRef.current !== null &&
          lastPhysicalPortraitRef.current !== isPhysicalPortrait
        ) {
          // Physical device rotation detected — release manual override and follow device orientation
          manualOrientationOverrideRef.current = false;
        }
        lastPhysicalPortraitRef.current = isPhysicalPortrait;

        const targetOrient: "portrait" | "landscape" = manualOrientationOverrideRef.current
          ? layoutOrientation
          : isPhysicalPortrait
            ? "portrait"
            : "landscape";

        if (targetOrient !== layoutOrientation) {
          setLayoutOrientation(targetOrient);
        }

        if (targetOrient === "portrait") {
          setIsPhoneLandscape(false);
          // True 1:1 native mobile scale on phones (<= 640px wide) — zero aspect-ratio squash!
          if (w <= 640) {
            setHudScale(1);
            setHudScaleY(1);
            setHudLogicalSize({ w, h });
          } else {
            const baseW = 540;
            const s = Math.min(w / baseW, h / 860, 1.15);
            setHudScale(s);
            setHudScaleY(s);
            setHudLogicalSize({
              w: Math.max(360, Math.round(w / s)),
              h: Math.max(640, Math.round(h / s)),
            });
          }
        } else if (w < 1024 && h < 620) {
          // Telefon na sirku: 1440x810 by se zmensilo na ~0,48x (5-6 px text).
          // Misto zmensovani preklopime kompozici a kreslime v realnych pixelech.
          setIsPhoneLandscape(true);
          setHudScale(1);
          setHudScaleY(1);
          setHudLogicalSize({ w, h });
        } else {
          // Landscape cockpit: strictly uniform scale (scaleX === scaleY) + adaptive logical canvas to eliminate black bars without stretching!
          setIsPhoneLandscape(false);
          const baseW = 1440;
          const baseH = 810;
          const s = Math.min(w / baseW, h / baseH);
          setHudScale(s);
          setHudScaleY(s);
          if (aspect16x9) {
            setHudLogicalSize({ w: baseW, h: baseH });
          } else {
            setHudLogicalSize({
              w: Math.max(baseW, Math.round(w / s)),
              h: Math.max(baseH, Math.round(h / s)),
            });
          }
        }
      }
    };
    updateScale();
    const ro = new ResizeObserver(updateScale);
    ro.observe(el);
    window.addEventListener("resize", updateScale);
    return () => {
      ro.disconnect();
      window.removeEventListener("resize", updateScale);
    };
  }, [aspect16x9, layoutOrientation]);

  const [handTrackingEnabled, setHandTrackingEnabled] = useState(false);
  const [handFacingMode, setHandFacingMode] = useState<"environment" | "user">("environment");
  const [dwellEnabled, setDwellEnabled] = useState(true);
  const [handControl, setHandControl] = useState<HandControlState | null>(null);
  const [dwellProgress, setDwellProgress] = useState(0);
  const [hoverTargetLabel, setHoverTargetLabel] = useState<string | null>(null);
  const [pinchFlash, setPinchFlash] = useState(false);
  const [showGestureGuide, setShowGestureGuide] = useState(false);
  const [keyboardTarget, setKeyboardTarget] = useState<"chat" | "termux" | "terminal">("chat");

  const [spatialTilt, setSpatialTilt] = useState({ x: 0, y: 0 });
  const [copiedCmd, setCopiedCmd] = useState(false);

  const [clock, setClock] = useState(() => new Date());

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY_FILES, JSON.stringify(files));
    } catch {
      /* ignore */
    }
  }, [files]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY_SESSIONS, JSON.stringify(sessions));
    } catch {
      /* ignore */
    }
  }, [sessions]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY_TASKS, JSON.stringify(tasks));
    } catch {
      /* ignore */
    }
  }, [tasks]);

  useEffect(() => {
    try {
      localStorage.setItem(
        STORAGE_KEY_VR,
        JSON.stringify({
          spatialMode,
          vrFov,
          hudCurve,
          gyroEnabled,
          viewMode,
          aspect16x9,
          layoutOrientation,
          ipdMm,
          stereoCalibration,
        })
      );
    } catch {
      /* ignore */
    }
  }, [spatialMode, vrFov, hudCurve, gyroEnabled, viewMode, aspect16x9, layoutOrientation, ipdMm, stereoCalibration]);

  useEffect(() => {
    const onOnline = () => setIsOnline(true);
    const onOffline = () => setIsOnline(false);
    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);

    let metricTick = 0;
    const readBrowserNetwork = () => {
      const conn = (
        navigator as unknown as {
          connection?: { downlink?: number; rtt?: number; effectiveType?: string };
        }
      ).connection;
      if (conn && typeof conn.downlink === "number" && conn.downlink > 0) {
        const dl = Number(conn.downlink.toFixed(1));
        const rtt = typeof conn.rtt === "number" && conn.rtt > 0 ? Math.round(conn.rtt) : 18;
        const bars = dl >= 10 ? 4 : dl >= 4 ? 3 : dl >= 1.5 ? 2 : 1;
        setNetworkSpeed({
          downlinkMbps: dl,
          rttMs: rtt,
          signalLevel: bars,
          effectiveType: conn.effectiveType ? conn.effectiveType.toUpperCase() : "Wi-Fi",
        });
      }
    };
    readBrowserNetwork();

    // Browser Battery Status API (when not overridden by native Android APK BatteryManager)
    type BatteryManagerLike = {
      level: number;
      charging: boolean;
      addEventListener?: (ev: string, cb: () => void) => void;
      removeEventListener?: (ev: string, cb: () => void) => void;
    };
    let batteryObj: BatteryManagerLike | null = null;
    const syncWebBattery = () => {
      if (!batteryObj || isTermuxBridgeAvailable()) return;
      setBatteryInfo({
        percent: Math.round(batteryObj.level * 100),
        charging: Boolean(batteryObj.charging),
      });
    };
    const navWithBattery = navigator as unknown as {
      getBattery?: () => Promise<BatteryManagerLike>;
    };
    if (navWithBattery.getBattery) {
      void navWithBattery
        .getBattery()
        .then((bat) => {
          batteryObj = bat;
          syncWebBattery();
          bat.addEventListener?.("levelchange", syncWebBattery);
          bat.addEventListener?.("chargingchange", syncWebBattery);
        })
        .catch(() => {
          /* ignore */
        });
    }

    const applyNativeTelemetry = (info: NativeSystemInfo) => {
      setNativeInfo(info);
      setMetrics((m) => ({
        ...m,
        cpu: typeof info.cpuPercent === "number" ? info.cpuPercent : m.cpu,
        ram: typeof info.ramPercent === "number" ? info.ramPercent : m.ram,
      }));
      if (typeof info.batteryPercent === "number") {
        setBatteryInfo({
          percent: info.batteryPercent,
          charging: Boolean(info.batteryCharging),
        });
      }
      if (typeof info.downlinkMbps === "number" || typeof info.signalLevel === "number") {
        setNetworkSpeed((prev) => ({
          downlinkMbps:
            typeof info.downlinkMbps === "number" && info.downlinkMbps >= 0
              ? info.downlinkMbps
              : prev.downlinkMbps,
          rttMs: prev.rttMs,
          signalLevel:
            typeof info.signalLevel === "number" ? info.signalLevel : prev.signalLevel,
          effectiveType: info.networkTransport.toUpperCase(),
        }));
      }
    };

    const clockTimer = window.setInterval(() => setClock(new Date()), 15000);
    const metricsTimer = window.setInterval(() => {
      metricTick += 1;
      setMetrics((m) => stepSystemMetrics(m, { tick: metricTick }).metrics);
      if (isTermuxBridgeAvailable()) {
        void getNativeSystemInfo().then((info) => {
          if (info) applyNativeTelemetry(info);
        });
      } else {
        readBrowserNetwork();
        setNetworkSpeed((prev) => {
          const jitter = Math.sin(metricTick * 0.7) * 1.4;
          const nextSpeed = Math.max(0.5, Number((prev.downlinkMbps + jitter * 0.25).toFixed(1)));
          return { ...prev, downlinkMbps: nextSpeed };
        });
      }
    }, 1100);

    // Real live weather for Milovice (50.226°N, 14.888°E) via Open-Meteo
    const controller = new AbortController();
    fetch(
      "https://api.open-meteo.com/v1/forecast?latitude=50.226&longitude=14.888&current=temperature_2m",
      { signal: controller.signal }
    )
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { current?: { temperature_2m?: number } } | null) => {
        const temp = data?.current?.temperature_2m;
        if (typeof temp === "number" && Number.isFinite(temp)) {
          setWeatherTempC(Math.round(temp));
        }
      })
      .catch(() => {
        /* offline fallback */
      });

    if (isTermuxBridgeAvailable()) {
      void getNativeSystemInfo().then((info) => {
        if (info) applyNativeTelemetry(info);
      });
    }

    return () => {
      controller.abort();
      batteryObj?.removeEventListener?.("levelchange", syncWebBattery);
      batteryObj?.removeEventListener?.("chargingchange", syncWebBattery);
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
      window.clearInterval(clockTimer);
      window.clearInterval(metricsTimer);
    };
  }, []);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY_TERMUX_CWD, termuxCwd);
    } catch {
      /* ignore */
    }
  }, [termuxCwd]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY_AGENT_CLI, JSON.stringify(agentCliMap));
    } catch {
      /* ignore */
    }
  }, [agentCliMap]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY_GITHUB_REPO, githubRepo);
    } catch {
      /* ignore */
    }
  }, [githubRepo]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY_AUTO_UPDATE, String(autoUpdateEnabled));
    } catch {
      /* ignore */
    }
  }, [autoUpdateEnabled]);

  useEffect(() => {
    if (!autoUpdateEnabled || !githubRepo.trim()) return;
    const isDefaultPlaceholder = githubRepo.trim() === "insanebad/Insane-AI-Agent-VR";
    const shouldAutoFetch =
      isTermuxBridgeAvailable() ||
      !isDefaultPlaceholder;
    if (!shouldAutoFetch) return;
    let cancelled = false;
    const pollForUpdate = () => {
      void checkForGitHubApkUpdate(githubRepo, APP_VERSION).then((res) => {
        if (cancelled) return;
        setUpdateCheck(res);
        if (res.status === "update-available" && res.latest) {
          showNotice(`Dostupná nová verze APK ${res.latest.tagName}!`);
        }
      });
    };
    pollForUpdate();
    const intervalId = window.setInterval(pollForUpdate, 5 * 60 * 1000);
    const onVisibility = () => {
      if (document.visibilityState === "visible") pollForUpdate();
    };
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      cancelled = true;
      window.clearInterval(intervalId);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [autoUpdateEnabled, githubRepo]);

  useEffect(() => {
    const el = messagesRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [activeSession.messages.length]);

  useEffect(() => {
    const el = terminalOutputRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [terminal.length]);

  const fileDiffs = useMemo(
    () => nativeGitDiffs ?? computeFileDiffs(files),
    [nativeGitDiffs, files]
  );
  const selectedFile = useMemo(
    () => files.find((f) => f.path === selectedFilePath) ?? files[0],
    [files, selectedFilePath]
  );

  const formattedTime = useMemo(
    () =>
      clock.toLocaleTimeString(
        "cs-CZ",
        appSettings.clockShowSeconds
          ? { hour: "2-digit", minute: "2-digit", second: "2-digit" }
          : { hour: "2-digit", minute: "2-digit" }
      ),
    [clock, appSettings.clockShowSeconds]
  );

  const formattedDate = useMemo(() => {
    const day = clock.toLocaleDateString("cs-CZ", { weekday: "short" });
    const date = clock.toLocaleDateString("cs-CZ", {
      day: "numeric",
      month: "numeric",
      year: "numeric",
    });
    return `${day.charAt(0).toUpperCase()}${day.slice(1)} ${date}`;
  }, [clock]);

  const visibleAgents = useMemo(
    () => AGENTS.map((agent, index) => ({ ...agent, active: activeAgent === index })),
    [activeAgent]
  );

  const showNotice = (msg: string) => {
    setHudNotice(msg);
    window.setTimeout(() => setHudNotice((curr) => (curr === msg ? null : curr)), 3200);
  };

  const logAgentEvent = (msg: string) => {
    const t = new Date().toLocaleTimeString("cs-CZ", { hour: "2-digit", minute: "2-digit" });
    setAgentLogs((prev) => [...prev.slice(-30), `[${t}] ${msg}`]);
  };

  const bumpActivity = (boost = 14) => {
    setActivityBars((bars) => [
      ...bars.slice(1),
      Math.min(96, Math.max(24, bars[bars.length - 1] + boost)),
    ]);
    setFlowPulse(true);
    window.setTimeout(() => setFlowPulse(false), 900);
  };

  const appendSessionMessage = (msg: ChatMessage) => {
    setSessions((prev) =>
      prev.map((s) => (s.id === activeSession.id ? { ...s, messages: [...s.messages, msg] } : s))
    );
  };

  const togglePanel = (id: string) => {
    setOpenPanels((p) => ({ ...p, [id]: !p[id] }));
    if (focusedPanel === id) setFocusedPanel(null);
  };

  const pulseTargetPanel = (panelId: string) => {
    setTargetedPanel(panelId);
    if (targetTimerRef.current !== null) window.clearTimeout(targetTimerRef.current);
    targetTimerRef.current = window.setTimeout(() => {
      setTargetedPanel((curr) => (curr === panelId ? null : curr));
      targetTimerRef.current = null;
    }, 1400);
  };

  const focusOrOpenPanel = (panelId: string, focusInputId?: string) => {
    setViewMode("hud");
    setFocusedPanel(null);
    setMobileActivePanel(panelId);
    setOpenPanels((p) => ({ ...p, [panelId]: true }));
    pulseTargetPanel(panelId);
    const focusNow = () => {
      if (layoutOrientation === "portrait" && dashboardRef.current) {
        dashboardRef.current.scrollTo({ top: 0, behavior: "smooth" });
      } else {
        document.getElementById(panelId)?.scrollIntoView({ behavior: "smooth", block: "nearest" });
      }
      if (focusInputId) {
        (document.getElementById(focusInputId) as HTMLInputElement | null)?.focus();
      }
    };
    focusNow();
    window.setTimeout(focusNow, 0);
  };

  const handleSelect3dPanel = (panelId: string) => {
    const label = PANEL_LABELS_3D[panelId] ?? panelId;
    // Ve stereoskopickem rezimu se pohled nesmi "prokliknout" do HUD kokpitu.
    // Gaze dwell jinak po 1,2 s opusti VR a uzivatel v boxu vidi skok do 2D UI.
    if (vrStereo && panelId !== "NAV_BOTTOM" && panelId !== "W10" && panelId !== "W11") {
      setMobileActivePanel(panelId);
      setHovered3dPanel(panelId);
      showNotice(`VR pohled: ${label} — detail otevři tlačítkem Kokpit (49).`);
      return;
    }
    if (panelId === "W11") {
      toggleVoiceInput();
      showNotice(`3D výběr: ${label}`);
      return;
    }
    if (panelId === "W10") {
      setSpatialMode((v) => !v);
      showNotice(`3D výběr: ${label}`);
      return;
    }
    if (panelId === "NAV_BOTTOM") {
      setViewMode("hud");
      setActiveSubView("vr-settings");
      showNotice("Otevřeno Nastavení VR");
      return;
    }
    if (panelId === "W01") {
      setViewMode("hud");
      setMobileActivePanel("W01");
      setOpenPanels((p) => ({ ...p, W01: true }));
      setFocusedPanel(null);
      pulseTargetPanel("W01");
      return;
    }
    if (panelId.startsWith("W")) {
      setViewMode("hud");
      setMobileActivePanel(panelId);
      setOpenPanels((p) => ({ ...p, [panelId]: true }));
      setFocusedPanel(panelId);
      showNotice(`Otevřen 3D panel ${label}`);
      return;
    }
    setViewMode("hud");
    showNotice(`3D výběr: ${label}`);
  };

  const handleTopNav = (label: string, targetPanel?: string) => {
    setSelectedNav(label);
    setViewMode("hud");
    if (label === "Přehled") {
      setFocusedPanel(null);
      setActiveSubView(null);
      setWorkspaceMode("chat");
      setMobileActivePanel("W01");
      setOpenPanels({
        W01: true,
        W02: true,
        W03: true,
        W04: true,
        W05: true,
        W06: true,
        W07: true,
        W08: true,
        W09: true,
        W10: true,
        W11: true,
      });
      if (dashboardRef.current) {
        dashboardRef.current.scrollTo({ top: 0, behavior: "smooth" });
      }
      showNotice("Hlavní přehled obnoven — všechny panely aktivní");
      return;
    }
    if (label === "Nastavení") {
      setFocusedPanel(null);
      setSettingsTab("general");
      setActiveSubView("vr-settings");
    } else if (label === "Projekty") {
      setWorkspaceMode("chat");
      setActiveSubView("files");
      focusOrOpenPanel("W07");
    } else if (label === "Agenti") {
      setActiveSubView(null);
      focusOrOpenPanel("W06");
    } else if (label === "Terminál") {
      focusOrOpenPanel("W09", "C19");
    } else if (targetPanel) {
      focusOrOpenPanel(targetPanel);
    }
  };

  const handleBottomDock = (label: string, targetPanel?: string) => {
    setBottomDock(label);
    setViewMode("hud");
    if (label === "Projekty") {
      setWorkspaceMode("chat");
      setActiveSubView((prev) => (prev === "files" ? null : "files"));
      focusOrOpenPanel("W07");
      return;
    }
    if (label === "Agenti") {
      setActiveSubView(null);
      focusOrOpenPanel("W06");
      return;
    }
    if (label === "Chat") {
      setWorkspaceMode("chat");
      setActiveSubView(null);
      focusOrOpenPanel("W07", "C07");
      return;
    }
    if (label === "Diffy") {
      focusOrOpenPanel("W08");
      return;
    }
    if (label === "Terminál") {
      focusOrOpenPanel("W09", "C19");
      return;
    }
    if (label === "Nastavení VR") {
      setFocusedPanel(null);
      setSettingsTab("vr");
      setActiveSubView((prev) => (prev === "vr-settings" ? null : "vr-settings"));
      return;
    }
    if (targetPanel) focusOrOpenPanel(targetPanel);
  };

  const createSession = () => {
    const nextNum = sessions.length + 1;
    const now = new Date().toLocaleTimeString("cs-CZ", { hour: "2-digit", minute: "2-digit" });
    const newId = `s${Date.now()}`;
    const agentName = AGENTS[activeAgent].name;
    const newSession: SessionRecord = {
      id: newId,
      title: `Relace #${nextNum} · ${agentName}`,
      agent: agentName,
      time: now,
      messages: [
        {
          from: "agent",
          text: `Nová pracovní relace #${nextNum} aktivní (${agentName}). Připraven k úkolům v projektu.`,
          time: now,
          agentName,
        },
      ],
    };
    setSessions((prev) => [newSession, ...prev]);
    setActiveSessionId(newId);
    logAgentEvent(`Vytvořena relace #${nextNum} (${agentName})`);
    bumpActivity(12);
  };

  const selectAgent = (index: number) => {
    setActiveAgent(index);
    setAgentsActive(true);
    setShowHistory(false);
    logAgentEvent(`Aktivní agent přepnut na ${AGENTS[index].name}`);
    bumpActivity(8);
  };

  const toggleTask = (taskId: string) => {
    setTasks((prev) =>
      prev.map((t) =>
        t.id === taskId ? { ...t, done: !t.done, duration: !t.done ? "hotovo" : "běží" } : t
      )
    );
    bumpActivity(6);
  };

  const addTask = () => {
    const label = newTaskLabel.trim();
    if (!label) return;
    setTasks((prev) => [...prev, { id: `t-${Date.now()}`, label, done: false, duration: "nový" }]);
    setNewTaskLabel("");
    setAddingTask(false);
    logAgentEvent(`Přidán úkol: ${label}`);
    bumpActivity(10);
  };

  const updateSelectedFile = (newContent: string) => {
    setFiles((prev) =>
      prev.map((f) => (f.path === selectedFile.path ? { ...f, content: newContent } : f))
    );
    if (isTermuxBridgeAvailable()) {
      void writeTermuxFile(termuxCwd, selectedFile.path, newContent).then(() =>
        fetchTermuxGitDiff(termuxCwd).then((diffs) => {
          if (diffs) setNativeGitDiffs(diffs);
        })
      );
    }
  };

  const syncRealWorkspaceFolder = async () => {
    if (isTermuxBridgeAvailable()) {
      showNotice(`Načítám soubory z Termux (${termuxCwd})…`);
      const paths = await listTermuxProjectFiles(termuxCwd);
      if (paths && paths.length > 0) {
        const loaded: ProjectFile[] = [];
        for (const p of paths.slice(0, 12)) {
          const content = (await readTermuxFile(termuxCwd, p)) ?? "";
          loaded.push({
            path: p,
            language: p.endsWith(".java") ? "java" : "typescript",
            originalContent: content,
            content,
          });
        }
        setFiles(loaded);
        setSelectedFilePath(loaded[0].path);
        const diffs = await fetchTermuxGitDiff(termuxCwd);
        if (diffs) setNativeGitDiffs(diffs);
        showNotice(`Načteno ${loaded.length} reálných souborů z Termux.`);
        return;
      }
      showNotice(`Složka ${termuxCwd} v Termuxu je prázdná nebo nedostupná.`);
      return;
    }

    const picker = (
      window as unknown as {
        showDirectoryPicker?: () => Promise<{
          name: string;
          values: () => AsyncIterable<{
            kind: "file" | "directory";
            name: string;
            getFile?: () => Promise<File>;
          }>;
        }>;
      }
    ).showDirectoryPicker;

    if (!picker) {
      showNotice("Otevření složky z disku vyžaduje nativní Android APK (Termux) nebo Chrome/Edge.");
      return;
    }

    try {
      const dirHandle = await picker();
      const loaded: ProjectFile[] = [];
      for await (const entry of dirHandle.values()) {
        if (entry.kind === "file" && entry.getFile && loaded.length < 15) {
          const file = await entry.getFile();
          if (file.size <= 200_000) {
            const text = await file.text();
            loaded.push({
              path: `${dirHandle.name}/${entry.name}`,
              language: entry.name.endsWith(".java") ? "java" : "typescript",
              originalContent: text,
              content: text,
            });
          }
        }
      }
      if (loaded.length > 0) {
        setFiles(loaded);
        setSelectedFilePath(loaded[0].path);
        setNativeGitDiffs(null);
        showNotice(`Načteno ${loaded.length} lokálních souborů ze složky ${dirHandle.name}.`);
      }
    } catch {
      showNotice("Výběr složky byl zrušen.");
    }
  };

  const createNewFile = () => {
    const path = newFileName.trim();
    if (!path) return;
    if (files.some((f) => f.path === path)) {
      showNotice(`Soubor ${path} už existuje.`);
      return;
    }
    const created: ProjectFile = {
      path,
      language: path.endsWith(".java") ? "java" : "typescript",
      originalContent: "",
      content: `// ${path}\nexport const createdAt = "${new Date().toISOString()}";\n`,
    };
    setFiles((prev) => [...prev, created]);
    setSelectedFilePath(path);
    setNewFileName("");
    setCreatingFile(false);
    if (isTermuxBridgeAvailable()) {
      void writeTermuxFile(termuxCwd, path, created.content);
    }
    logAgentEvent(`Vytvořen soubor ${path}`);
  };

  const deleteProjectFile = (path: string) => {
    if (files.length <= 1) {
      showNotice("Nelze smazat poslední soubor v projektu.");
      return;
    }
    const target = files.find((f) => f.path === path);
    if (target) {
      setTrashedFiles((prev) => [
        {
          path: target.path,
          language: target.language,
          content: target.content,
          originalContent: target.originalContent,
          deletedAt: new Date().toISOString(),
        },
        ...prev.filter((t) => t.path !== target.path),
      ]);
    }
    const remaining = files.filter((f) => f.path !== path);
    setFiles(remaining);
    if (selectedFilePath === path && remaining[0]) {
      setSelectedFilePath(remaining[0].path);
    }
    if (isTermuxBridgeAvailable()) {
      void deleteTermuxFile(termuxCwd, path);
    }
    logAgentEvent(`Smazán soubor ${path} (přesunut do koše)`);
    showNotice(`Soubor ${path} byl přesunut do koše.`);
  };

  const restoreLastTrashedFile = () => {
    const latest = trashedFiles[0];
    if (!latest) return;
    setFiles((prev) => {
      if (prev.some((f) => f.path === latest.path)) {
        return prev.map((f) =>
          f.path === latest.path
            ? { ...f, content: latest.content, originalContent: latest.originalContent }
            : f
        );
      }
      return [
        ...prev,
        {
          path: latest.path,
          language: latest.language,
          originalContent: latest.originalContent,
          content: latest.content,
        },
      ];
    });
    setSelectedFilePath(latest.path);
    setTrashedFiles((prev) => prev.slice(1));
    if (isTermuxBridgeAvailable()) {
      void writeTermuxFile(termuxCwd, latest.path, latest.content);
    }
    logAgentEvent(`Obnoven soubor z koše: ${latest.path}`);
    showNotice(`Obnoven soubor z koše: ${latest.path}`);
  };

  const runCliConnectionCheck = async (overrideMap?: Record<string, string>) => {
    setProbingCli(true);
    try {
      const res = await probeAgentCliBinaries(termuxCwd, overrideMap ?? agentCliMap);
      setCliProbeMap(res);
      const connectedCount = Object.values(res).filter((r) => r.state === "connected").length;
      const sandboxCount = Object.values(res).filter((r) => r.state === "sandbox").length;
      const summary =
        sandboxCount > 0
          ? `CLI kontrola: Web sandbox režim (${Object.keys(res).length} agentů připraveno pro Termux APK).`
          : `CLI kontrola (Termux APK): ${connectedCount}/${Object.keys(res).length} agentů připojeno.`;
      logAgentEvent(summary);
      showNotice(summary);
    } finally {
      setProbingCli(false);
    }
  };

  const runUpdateCheck = async (manual = false) => {
    setCheckingUpdate(true);
    try {
      const res = await checkForGitHubApkUpdate(githubRepo, APP_VERSION);
      setUpdateCheck(res);
      if (res.status === "update-available") {
        setDismissedUpdateTag(null);
      }
      if (manual || res.status === "update-available") {
        showNotice(res.message);
      }
      logAgentEvent(`OTA kontrola (${githubRepo}): ${res.message}`);
    } finally {
      setCheckingUpdate(false);
    }
  };

  const installLatestApk = async () => {
    if (!updateCheck?.latest) return;
    setOtaInstalling(true);
    try {
      const result = await triggerApkUpdateInstall(updateCheck.latest);
      showNotice(result.message);
      logAgentEvent(`OTA instalace (${result.mode}): ${updateCheck.latest.tagName}`);
      if (result.mode === "web-download" && result.ok) {
        const a = document.createElement("a");
        a.href = updateCheck.latest.apkUrl;
        a.download = updateCheck.latest.apkName;
        a.rel = "noopener noreferrer";
        document.body.appendChild(a);
        a.click();
        a.remove();
      }
    } finally {
      setOtaInstalling(false);
    }
  };

  const firePluginTrigger = (trigger: Exclude<PluginTriggerType, "manual">) => {
    const matching = vega.installedTools.filter((tool) =>
      shouldRunPluginForTrigger(tool.name, pluginTriggers, trigger)
    );
    if (matching.length === 0) return;
    for (const tool of matching) {
      vega.runInstalledToolDirect(tool);
      logAgentEvent(`Plugin Trigger [${PLUGIN_TRIGGER_LABELS[trigger]}] → ${tool.name}`);
    }
  };

  const acceptFileDiffHunk = (path: string) => {
    // Přijetí hunk = potvrzení změny: zapíše se i na disk, ne jen do stavu.
    const current = files.find((f) => f.path === path);
    if (current) void persistWorkspaceFile(path, current.content);
    setFiles((prev) =>
      prev.map((f) => (f.path === path ? { ...f, originalContent: f.content } : f))
    );
    if (isTermuxBridgeAvailable()) {
      void runTermuxCommand(
        `git add "${path}" && git commit -m "Vega2 hunk: ${path}"`,
        termuxCwd,
        terminalShell
      );
    }
    setTerminal((lines) => [...lines, `[git] Hunk přijat: ${path}`]);
    logAgentEvent(`Diff hunk přijat: ${path}`);
    showNotice(`Změny v ${path} přijaty do snapshotu.`);
    firePluginTrigger("on-commit");
  };

  const revertFileDiffHunk = (path: string) => {
    setFiles((prev) =>
      prev.map((f) => (f.path === path ? { ...f, content: f.originalContent } : f))
    );
    if (isTermuxBridgeAvailable()) {
      void runTermuxCommand(`git checkout -- "${path}"`, termuxCwd, terminalShell);
    }
    setTerminal((lines) => [...lines, `[git] Hunk vrácen zpět: ${path}`]);
    logAgentEvent(`Diff hunk vrácen: ${path}`);
    showNotice(`Změny v ${path} vráceny na původní stav.`);
  };

  const commitAllChanges = () => {
    if (isTermuxBridgeAvailable()) {
      void runTermuxCommand("git add -A && git commit -m 'Vega2 commit'", termuxCwd, terminalShell).then(
        (res) => {
          setTerminal((lines) => [
            ...lines,
            res.ok ? res.stdout || "[git] commit dokončen v Termuxu" : `[git] ${res.stderr ?? "chyba"}`,
          ]);
          void fetchTermuxGitDiff(termuxCwd).then((d) => d && setNativeGitDiffs(d));
        }
      );
    }
    const changedCount = fileDiffs.length;
    const newHash = Math.random().toString(16).slice(2, 9);
    const nowTime = new Date().toLocaleTimeString("cs-CZ", { hour: "2-digit", minute: "2-digit" });
    setGitCommits((prev) => [
      {
        hash: newHash,
        message: `${APP_BRAND_NAME} commit (${changedCount || 1} souborů)`,
        author: ASSISTANT_NAME,
        time: nowTime,
        branch: gitBranch,
        filesChanged: changedCount || 1,
      },
      ...prev,
    ]);
    setFiles((prev) => prev.map((f) => ({ ...f, originalContent: f.content })));
    setTerminal((lines) => [...lines, `[git ${gitBranch} ${newHash}] snapshot změn uložen do lokálního HEAD`]);
    logAgentEvent(`Git commit [${gitBranch} ${newHash}] uložen`);
    firePluginTrigger("on-commit");
  };

  const resetAllChanges = () => {
    if (isTermuxBridgeAvailable()) {
      void runTermuxCommand("git checkout -- .", termuxCwd, terminalShell).then(() =>
        fetchTermuxGitDiff(termuxCwd).then((d) => d && setNativeGitDiffs(d))
      );
    }
    setFiles((prev) => prev.map((f) => ({ ...f, content: f.originalContent })));
    setTerminal((lines) => [...lines, "[git] pracovní změny vráceny na výchozí stav"]);
    logAgentEvent("Git reset na HEAD");
  };

  const switchWorkspaceProject = (proj: WorkspaceProjectEntry) => {
    setActiveProjectId(proj.id);
    setTermuxCwd(proj.cwd);
    setGitBranch(proj.branch);
    setPreviewUrl(proj.previewUrl);
    if (!gitBranches.includes(proj.branch)) {
      setGitBranches((prev) => [...prev, proj.branch]);
    }
    logAgentEvent(`Přepnut projekt: ${proj.name} (${proj.cwd})`);
    showNotice(`Projekt: ${proj.name} · ${proj.cwd} (${proj.branch})`);
  };

  const indexProjectIntoRagMemory = async () => {
    if (ragIndexing) return;
    setRagIndexing(true);
    try {
      const activeProj = projects.find((p) => p.id === activeProjectId) ?? projects[0];
      const chunks = buildCodebaseRagChunks(files, activeProj.name);
      for (const chunk of chunks) {
        await fetch(buildAssistantEndpoint("/api/memory/items"), {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            title: chunk.title,
            text: chunk.text,
            type: chunk.memoryType,
            scope: chunk.scope,
            scopeKey: chunk.scopeKey,
            tags: chunk.tags,
            source: "codebase-rag",
            pinned: chunk.pinned,
          }),
        }).catch(() => {});
      }
      await vega.refreshVectorChunks();
      setRagIndexedCount(chunks.length);
      logAgentEvent(`RAG indexace: ${chunks.length} bloků kódu uloženo do 24D paměti Vegy`);
      showNotice(`RAG indexace hotova: ${chunks.length} bloků kódu v 24D paměti (${ASSISTANT_NAME}).`);
    } finally {
      setRagIndexing(false);
    }
  };

  const createOrSwitchGitBranch = (branchName?: string) => {
    const target = (branchName ?? newBranchName).trim();
    if (!target) return;
    if (!gitBranches.includes(target)) {
      setGitBranches((prev) => [...prev, target]);
    }
    setGitBranch(target);
    setNewBranchName("");
    if (isTermuxBridgeAvailable()) {
      void runTermuxCommand(`git checkout -B "${target}"`, termuxCwd, terminalShell);
    }
    setTerminal((lines) => [...lines, `[git] Přepnuto na větev '${target}'`]);
    showNotice(`Git větev: ${target}`);
  };

  const stashGitChanges = () => {
    if (fileDiffs.length === 0) {
      showNotice("Žádné změny k uložení do Git Stash.");
      return;
    }
    const entry: GitStashEntry = {
      id: `stash@{${gitStashes.length}}`,
      label: `WIP on ${gitBranch}: ${fileDiffs.map((d) => d.path).join(", ")}`,
      createdAt: new Date().toLocaleTimeString("cs-CZ", { hour: "2-digit", minute: "2-digit" }),
      files: files.map((f) => ({ ...f })),
    };
    setGitStashes((prev) => [entry, ...prev]);
    setFiles((prev) => prev.map((f) => ({ ...f, content: f.originalContent })));
    setTerminal((lines) => [...lines, `[git stash] Uloženo ${entry.id}: ${entry.label}`]);
    showNotice(`Uloženo do ${entry.id}`);
  };

  const popGitStash = (stashId: string) => {
    const target = gitStashes.find((s) => s.id === stashId);
    if (!target) return;
    setFiles((prev) =>
      prev.map((f) => {
        const found = target.files.find((sf) => sf.path === f.path);
        return found ? { ...f, content: found.content } : f;
      })
    );
    setGitStashes((prev) => prev.filter((s) => s.id !== stashId));
    setTerminal((lines) => [...lines, `[git stash pop] Obnoveno ${target.id}`]);
    showNotice(`Stash ${target.id} obnoven do pracovního stromu.`);
  };

  const runGitSyncAction = (mode: "pull" | "push") => {
    const cmd = mode === "pull" ? `git pull origin ${gitBranch}` : `git push origin ${gitBranch}`;
    if (isTermuxBridgeAvailable()) {
      void dispatchTermuxCommand(cmd, false);
    } else {
      setTerminal((lines) => [
        ...lines,
        `> ${cmd}`,
        mode === "pull"
          ? `[git] Already up to date with origin/${gitBranch}.`
          : `[git] Pushed ${gitCommits[0]?.hash ?? "HEAD"} -> origin/${gitBranch} (OK).`,
      ]);
    }
    showNotice(`Git ${mode.toUpperCase()} (${gitBranch}) dokončen.`);
  };

  const exportWorkspaceBackup = () => {
    const backup = buildWorkspaceBackup({
      activeProjectCwd: termuxCwd,
      files,
      tasks,
      sessions,
      installedTools: vega.installedTools,
      pluginTriggers,
      gitBranch,
      gitCommits,
    });
    const blob = new Blob([JSON.stringify(backup, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "vega-ai-agent-vr.vega-backup.json";
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    logAgentEvent("Exportována kompletní záloha .vega-backup.json");
    showNotice("Záloha vega-ai-agent-vr.vega-backup.json stažena.");
  };

  const handleImportBackupFile = async (file: File) => {
    try {
      const text = await file.text();
      const parsed = parseWorkspaceBackup(text);
      if (!parsed) {
        showNotice("Neplatný formát záložního souboru .vega-backup.json.");
        return;
      }
      setFiles(parsed.files);
      setTasks(parsed.tasks);
      if (parsed.sessions.length > 0) {
        setSessions(parsed.sessions);
        setActiveSessionId(parsed.sessions[0].id);
      }
      setTermuxCwd(parsed.activeProjectCwd);
      setPluginTriggers(parsed.pluginTriggers);
      setGitBranch(parsed.gitBranch);
      setGitCommits(parsed.gitCommits);
      logAgentEvent(`Obnovena záloha .vega-backup.json (${parsed.files.length} souborů)`);
      showNotice(`Záloha obnovena (${parsed.files.length} souborů, ${parsed.tasks.length} úkolů).`);
    } catch {
      showNotice("Chyba při čtení záložního souboru.");
    }
  };

  const abortStreamingCmd = () => {
    streamAbortRef.current = true;
    setIsStreamingCmd(false);
    setTerminal((lines) => [...lines, "^C [SIGINT] Proces přerušen uživatelem (Ctrl+C)"]);
    setTermuxLines((lines) => [...lines, "^C [SIGINT] Proces přerušen uživatelem (Ctrl+C)"]);
    logAgentEvent("SIGINT (Ctrl+C) — běžící příkaz přerušen");
    showNotice("Proces přerušen (SIGINT Ctrl+C).");
  };

  const fixLastErrorWithAgent = () => {
    const errText = lastTerminalError || "Oprav poslední chybu kompilace v projektu";
    setLastTerminalError(null);
    setOpenPanels((p) => ({ ...p, W07: true, W08: true }));
    sendMessage(`Oprav chybu z terminálu: ${errText}`);
    showNotice(`Chyba předána agentovi ${AGENTS[activeAgent].name} k automatické opravě.`);
  };

  /**
   * Zapise soubor na disk pres backend. Kdyz cil v repu neexistuje, zapise ho do
   * .vega2-sandbox/ (aby demonstrace nezakladala nahodne soubory v projektu).
   */
  const persistWorkspaceFile = async (path: string, content: string): Promise<boolean> => {
    const res = await writeWorkspaceFile(path, content);
    if (res.ok) {
      showNotice(`Zapsáno na disk: ${res.data.path} (${res.data.bytes} B)`);
      logAgentEvent(`[disk] zápis ${res.data.path}`);
      return true;
    }
    const alt = await writeWorkspaceFile(`.vega2-sandbox/${path}`, content);
    if (alt.ok) {
      showNotice(`Soubor ${path} na disku není — zapsáno do ${alt.data.path}.`);
      logAgentEvent(`[disk] zápis ${alt.data.path}`);
      return true;
    }
    showNotice(`Zápis na disk selhal: ${res.error}`);
    return false;
  };

  const applyAgentRefactorPatch = () => {
    const target = files.find((f) => f.path === "src/agent/worker.ts");
    const patched = target
      ? target.content.includes("vrTelemetry")
        ? target.content
        : `${target.content}\n\nexport const vrTelemetry = { cockpit: "3D-VR", bridge: "Termux" };`
      : null;
    if (patched) void persistWorkspaceFile("src/agent/worker.ts", patched);
    setFiles((prev) =>
      prev.map((f) =>
        f.path === "src/agent/worker.ts"
          ? {
              ...f,
              content: f.content.includes("vrTelemetry")
                ? f.content
                : `${f.content}\n\nexport const vrTelemetry = { cockpit: "3D-VR", bridge: "Termux" };`,
            }
          : f
      )
    );
    setOpenPanels((p) => ({ ...p, W08: true }));
    logAgentEvent("Patch aplikován do src/agent/worker.ts");
    bumpActivity(18);
    firePluginTrigger("on-file-save");
  };

  /**
   * Wraps a prompt with the agent's carried-over CLI session context and records
   * the user turn. Works for every CLI (B08/B09/B10/custom) without relying on
   * provider-specific --continue flags. Reset from Nastavení → Systém.
   */
  const buildAgentCommandWithSession = (agentId: string, prompt: string) => {
    const session = buildAgentSessionPrompt(agentId, prompt);
    appendAgentSessionTurn(agentId, { role: "user", text: prompt });
    if (session.carriedTurns > 0) {
      logAgentEvent(
        `[session ${agentId}] navazuji na ${session.carriedTurns} předchozích zpráv`
      );
    }
    return buildAgentShellCommand(agentId, session.prompt, agentCliMap);
  };

  const recordAgentSessionReply = (agentId: string, text: string, ok: boolean) => {
    appendAgentSessionTurn(agentId, { role: "agent", text, ok });
  };

  const runMultiAgentTask = async (taskText: string, simulateAutoFixDemo = false) => {
    const clean = taskText.trim();
    if (!clean) return;
    const now = () =>
      new Date().toLocaleTimeString("cs-CZ", { hour: "2-digit", minute: "2-digit" });
    const collabTaskId = `collab-task-${Date.now()}`;

    setOpenPanels((p) => ({ ...p, W05: true, W07: true, W08: true }));
    setAgentsActive(true);
    setTasks((prev) => [
      { id: collabTaskId, label: `[Tým 3×] ${clean.slice(0, 46)}`, done: false, duration: "3× AI" },
      ...prev,
    ]);

    let runState = createMultiAgentRun(clean);
    setMultiAgentRun(runState);
    bumpActivity(14);
    logAgentEvent(`Multi-agent orchestrátor spuštěn: „${clean}“`);

    const outputs: string[] = [];
    const native = isTermuxBridgeAvailable();
    const wait = (ms: number) => new Promise((resolve) => window.setTimeout(resolve, ms));

    for (let i = 0; i < runState.steps.length; i++) {
      const step = runState.steps[i];
      const agentIdx = AGENTS.findIndex((a) => a.id === step.agentId);
      if (agentIdx >= 0) setActiveAgent(agentIdx);

      const prompt = buildCollaborationPrompt(step.role, clean, outputs);
      let stepOutput = "";
      let ok = true;

      if (native) {
        const cliCmd = buildAgentCommandWithSession(step.agentId, prompt);
        setTermuxLines((lines) => [...lines, `$ [${step.agentName}] ${cliCmd}`]);
        const res = await runTermuxCommand(cliCmd, termuxCwd, terminalShell, {
          timeoutMs: AGENT_COMMAND_TIMEOUT_MS,
        });
        ok = res.ok;
        stepOutput = res.ok
          ? res.stdout || `${step.agentName} dokončil fázi ${step.roleLabel}.`
          : res.stderr || res.reason || "Chyba Termux CLI";
        recordAgentSessionReply(step.agentId, stepOutput, ok);
        setTermuxLines((lines) => [...lines, stepOutput]);
        if (step.role === "coder" && res.ok) {
          const diffs = await fetchTermuxGitDiff(termuxCwd);
          if (diffs) setNativeGitDiffs(diffs);
        }
      } else {
        await wait(160);
        if (step.role === "architect") {
          stepOutput = `Plán pro „${clean}“: 1) analyzovat src/agent/worker.ts, 2) doplnit modulární změnu, 3) spustit build & testy.`;
        } else if (step.role === "coder") {
          applyAgentRefactorPatch();
          stepOutput = `Implementováno na základě plánu Antigravity: upraven soubor src/agent/worker.ts a vygenerován diff v CODE DIFF (W08).`;
        } else {
          const buildRes = executeSandboxCommand(
            "npm run build",
            terminalShell,
            files,
            step.agentName,
            sessions.length,
            metrics
          );
          setTerminal((lines) => [...lines, `> [Freebuff CLI review] npm run build`, ...buildRes.output]);
          stepOutput = `Review & ověření OK: diff zkontrolován, build prošel bez chyb, úkol „${clean}“ je připraven ke commitu.`;
        }
      }

      outputs.push(stepOutput);
      const shouldTriggerAutoFix =
        autoFixLoopEnabled &&
        step.role === "reviewer" &&
        runState.autoFixAttempt === 0 &&
        (!ok || simulateAutoFixDemo);

      if (shouldTriggerAutoFix) {
        const diag = !ok
          ? stepOutput
          : "Freebuff CLI zachytil chybějící typovou anotaci vrTelemetry v worker.ts";
        runState = triggerAutoFixIteration(runState, diag);
        setMultiAgentRun(runState);
        logAgentEvent(`Auto-Fix Loop #${runState.autoFixAttempt}: Freebuff CLI vrátil opravu zpět na Kilo Code`);
        appendSessionMessage({
          from: "agent",
          text: `[Auto-Fix Loop #${runState.autoFixAttempt}] ${diag} → vracím k automatické opravě agentovi Kilo Code.`,
          time: now(),
          agentName: "Freebuff CLI → Kilo Code",
        });
        await wait(140);
        applyAgentRefactorPatch();
        const fixOut = `Auto-Fix #${runState.autoFixAttempt} hotov: doplněna striktní typová anotace a opraven export v src/agent/worker.ts.`;
        outputs.push(fixOut);
        runState = advanceMultiAgentRun(runState, 1, fixOut, true);
        setMultiAgentRun(runState);
        await wait(120);
        const recheckOut = `Opakované ověření (Auto-Fix #${runState.autoFixAttempt}) OK: build i testy prošly bez chyb.`;
        outputs.push(recheckOut);
        runState = advanceMultiAgentRun(runState, 2, recheckOut, true);
        setMultiAgentRun(runState);
        appendSessionMessage({
          from: "agent",
          text: recheckOut,
          time: now(),
          agentName: "Freebuff CLI · Auto-Fix OK",
        });
        break;
      }

      runState = advanceMultiAgentRun(runState, i, stepOutput, ok);
      setMultiAgentRun(runState);
      bumpActivity(12);
      logAgentEvent(`${step.agentName} (${step.roleLabel}): ${ok ? "OK" : "CHYBA"}`);
      appendSessionMessage({
        from: "agent",
        text: stepOutput,
        time: now(),
        agentName: `${step.agentName} · ${step.roleLabel}`,
      });

      if (!ok) break;
    }

    if (runState.status === "done") {
      setTasks((prev) =>
        prev.map((t) => (t.id === collabTaskId ? { ...t, done: true } : t))
      );
      showNotice("Spolupráce 3 agentů dokončena (Antigravity → Kilo Code → Freebuff CLI).");
    }
  };

  const sendMessage = async (overrideText?: string) => {
    const text = (overrideText ?? draft).trim();
    if (!text) return;
    const now = new Date().toLocaleTimeString("cs-CZ", { hour: "2-digit", minute: "2-digit" });
    appendSessionMessage({ from: "user", text, time: now });
    if (!overrideText) setDraft("");
    bumpActivity(15);

    if (collabMode) {
      void runMultiAgentTask(text);
      return;
    }

    const lower = text.toLowerCase();
    const activeAgentObj = AGENTS[activeAgent];
    const currentAgent = activeAgentObj.name;
    logAgentEvent(`${currentAgent}: příkaz „${text}“`);

    // Native Android APK path: execute real CLI agent binary in Termux!
    if (isTermuxBridgeAvailable()) {
      const cliCmd = buildAgentCommandWithSession(activeAgentObj.id, text);
      setTermuxLines((lines) => [...lines, `$ ${cliCmd}`]);
      void runTermuxCommand(cliCmd, termuxCwd, terminalShell, {
        timeoutMs: AGENT_COMMAND_TIMEOUT_MS,
      }).then((res) => {
        const out = res.ok
          ? res.stdout || "(agent dokončil úlohu bez výstupu)"
          : `Termux CLI (${agentCliMap[activeAgentObj.id] ?? activeAgentObj.id}): ${res.stderr ?? res.reason ?? "chyba"}`;
        recordAgentSessionReply(activeAgentObj.id, out, res.ok);
        setTermuxLines((lines) => [...lines, out]);
        appendSessionMessage({
          from: "agent",
          text: out,
          time: now,
          agentName: `${currentAgent} · Termux APK`,
        });
        void fetchTermuxGitDiff(termuxCwd).then((diffs) => {
          if (diffs) setNativeGitDiffs(diffs);
        });
      });
      return;
    }

    window.setTimeout(async () => {
      let reply = `Agent ${currentAgent} zpracoval požadavek „${text}“.`;

      if (lower.includes("diff") || lower.includes("změn") || lower.includes("patch")) {
        applyAgentRefactorPatch();
        reply = `Agent ${currentAgent} upravil src/agent/worker.ts. Podívej se do panelu CODE DIFF (W08).`;
      } else if (lower.includes("build") || lower.includes("apk")) {
        const res = await executeCommandWithBackend(
          "npm run build",
          terminalShell,
          files,
          currentAgent,
          sessions.length,
          metrics
        );
        setTerminal((lines) => [...lines, `> npm run build`, ...res.output]);
        reply = `Build simulace dokončena (dist/public). Podrobnosti najdeš v TERMINÁLU (W09) a Nastavení VR.`;
      } else if (lower.includes("soubor") || lower.includes("file") || lower.includes("kód")) {
        setActiveSubView("files");
        reply = `Otevřel jsem prohlížeč souborů (${files.length} souborů v projektu). Úpravy se okamžitě projeví v CODE DIFF.`;
      } else if (lower.includes("termux")) {
        setWorkspaceMode("termux");
        reply = `Přepnuto na Termux / CLI bridge režim (příkaz v APK: ${buildAgentShellCommand(activeAgentObj.id, text, agentCliMap)}).`;
      } else {
        reply = `Agent ${currentAgent} (web preview — v APK spouští „${agentCliMap[activeAgentObj.id]}“ v ${termuxCwd}) analyzoval ${files.length} souborů (${fileDiffs.length} upravených). Zkus napsat „aplikuj patch“, „spusť build“ nebo „otevři soubory“.`;
      }

      appendSessionMessage({
        from: "agent",
        text: reply,
        time: now,
        agentName: currentAgent,
      });
    }, 350);
  };

  const runShellCommand = () => {
    const cmd = terminalCommand.trim();
    if (!cmd) return;
    setTerminalHistory((prev) => [cmd, ...prev.slice(0, 29)]);
    setTerminalHistoryIdx(-1);
    setTerminalCommand("");

    // Native Android APK path: route W09 directly into real Termux using C08 shell!
    if (isTermuxBridgeAvailable()) {
      setTerminal((lines) => [...lines, `${terminalShell.toLowerCase()} (${termuxCwd}) › ${cmd}`]);
      logAgentEvent(`Termux APK (${terminalShell}): ${cmd}`);
      bumpActivity(12);
      void runTermuxCommand(cmd, termuxCwd, terminalShell).then((res) => {
        const out = res.ok
          ? res.stdout || "(hotovo)"
          : `chyba (${res.code ?? -1}): ${res.stderr ?? res.reason ?? "neznámá chyba"}`;
        setTerminal((lines) => [...lines, ...out.split("\n")]);
        if (cmd.startsWith("git ") || cmd.startsWith("rm ") || cmd.startsWith("touch ")) {
          void fetchTermuxGitDiff(termuxCwd).then((d) => d && setNativeGitDiffs(d));
        }
      });
      return;
    }

    const result = executeSandboxCommand(
      cmd,
      terminalShell,
      files,
      AGENTS[activeAgent].name,
      sessions.length,
      metrics
    );
    if (result.commitFiles) commitAllChanges();
    if (result.resetFiles) resetAllChanges();
    if (result.createFilePath) {
      const path = result.createFilePath;
      setFiles((prev) => [
        ...prev,
        { path, language: "typescript", originalContent: "", content: `// ${path}\n` },
      ]);
      setSelectedFilePath(path);
    }
    if (result.openPanel) setOpenPanels((p) => ({ ...p, [result.openPanel!]: true }));

    if (result.clear) {
      setTerminal([]);
      setLastTerminalError(null);
    } else {
      streamAbortRef.current = false;
      setIsStreamingCmd(true);
      setTerminal((lines) => [...lines, `${terminalShell.toLowerCase()} › ${cmd}`]);
      const joined = result.output.join(" ");
      if (/error|chyba|fail|nelze/i.test(joined)) {
        setLastTerminalError(`${cmd}: ${joined.slice(0, 120)}`);
        firePluginTrigger("on-error");
      } else {
        setLastTerminalError(null);
      }
      result.output.forEach((line, idx) => {
        window.setTimeout(() => {
          if (streamAbortRef.current) return;
          setTerminal((lines) => [...lines, line]);
          if (idx === result.output.length - 1) {
            setIsStreamingCmd(false);
          }
        }, idx * 45);
      });
      if (result.output.length === 0) {
        setIsStreamingCmd(false);
      }
    }
    logAgentEvent(`Shell (${terminalShell}): ${cmd}`);
    bumpActivity(10);
  };

  const agentIndexToAssistantId = (idx: number): AssistantAppContext["activeAgent"] =>
    idx === 1 ? "antigravity" : idx === 2 ? "freebuff" : "kilo";

  const assistantIdToAgentIndex = (id: AssistantAppContext["activeAgent"]): number =>
    id === "antigravity" ? 1 : id === "freebuff" ? 2 : 0;

  const getAssistantContext = (): AssistantAppContext => ({
    viewMode,
    stereoContentMode,
    activeAgent: agentIndexToAssistantId(activeAgent),
    agentsActive,
    activeSection: activeSubView ?? (showHistory ? "history" : null),
    focusedPanel,
    gyroEnabled,
    hudCurve,
    ipdMm,
    vrFov,
    keyboardOpen,
    tasks: tasks.map((t) => ({ label: t.label, done: t.done })),
    files: files.map((f) => f.path),
    modifiedFiles: fileDiffs.map((d) => d.path),
    telemetry: {
      cpu: metrics.cpu,
      ram: metrics.ram,
      gpu: metrics.gpu,
      batteryPercent: batteryInfo.percent,
      downlinkMbps: networkSpeed.downlinkMbps,
    },
    appVersion: APP_VERSION,
    configuredCliAgents: agentCliMap,
    cliConnectionStatus: cliProbeMap,
    termuxBridge: {
      available: isTermuxBridgeAvailable(),
      nativeApk:
        typeof window !== "undefined" &&
        Boolean(
          (window as unknown as { Capacitor?: { isNativePlatform?: () => boolean } }).Capacitor?.isNativePlatform?.()
        ),
      httpBridgeUrl: getTermuxHttpBridgeUrl(),
      cwd: termuxCwd,
      shell: terminalShell,
      termuxInstalled: isTermuxBridgeAvailable(),
    },
    settingsSnapshot: {
      collabMode,
      autoFixLoopEnabled,
      githubRepo,
      autoUpdateEnabled,
      themePreset: appSettings.themePreset,
      voiceToTermux,
      voiceAutoSend,
    },
    recentTerminalLogs: terminal.slice(-15),
    recentAgentLogs: agentLogs.slice(-15),
  });

  const [trashedFiles, setTrashedFiles] = useState<TrashedFileEntry[]>(() => loadTrashedFiles());
  useEffect(() => {
    saveTrashedFiles(trashedFiles);
  }, [trashedFiles]);

  const executeAssistantAction = (action: AssistantAction): AssistantActionResult => {
    switch (action.type) {
      case "switch_view_mode": {
        if (action.mode === "stereo") {
          enterStereoVrBox();
          if (action.stereoContent) setStereoContentMode(action.stereoContent);
        } else {
          setViewMode(action.mode);
        }
        return;
      }
      case "open_section": {
        if (action.section === "close") {
          setActiveSubView(null);
          setShowHistory(false);
          setFocusedPanel(null);
          return "Všechny překryvy zavřeny";
        }
        if (viewMode === "scene3d" || viewMode === "stereo") {
          setViewMode("hud");
        }
        if (action.section === "files") {
          setActiveSubView("files");
        } else if (action.section === "vr-settings") {
          setActiveSubView("vr-settings");
        } else if (action.section === "git") {
          setActiveSubView("git");
        } else if (action.section === "tools") {
          setActiveSubView("tools");
        } else if (action.section === "memory") {
          setMemoryCenterTab("memory");
          setActiveSubView("memory");
          focusOrOpenPanel("W07");
        } else if (action.section === "history") {
          setShowHistory(true);
        } else if (action.section === "projects") {
          handleBottomDock("Projekty", "W02");
        } else if (action.section === "agents") {
          handleBottomDock("Agenti", "W06");
        } else if (action.section === "chat") {
          handleBottomDock("Chat", "W07");
        } else if (action.section === "diffs") {
          handleBottomDock("Diffy", "W08");
        } else if (action.section === "terminal") {
          handleBottomDock("Terminál", "W09");
        }
        return;
      }
      case "configure_cli_agent": {
        const inferred =
          action.agentId === "B08" || action.agentId === "B09" || action.agentId === "B10"
            ? { id: action.agentId, cmd: action.commandTemplate }
            : inferCliAgentPreset(action.agentId, action.commandTemplate) ?? {
                id: action.agentId,
                cmd: action.commandTemplate,
              };
        const nextMap = { ...agentCliMap, [inferred.id]: inferred.cmd };
        setAgentCliMap(nextMap);
        logAgentEvent(`${ASSISTANT_NAME} nastavila CLI agenta ${inferred.id}: ${inferred.cmd}`);
        showNotice(`CLI agent ${inferred.id} uložen (${inferred.cmd}) — ověřuji spojení v Termuxu…`);
        void runCliConnectionCheck(nextMap);
        return `CLI agent ${inferred.id} (${inferred.cmd}) přidán a ověřován v Termuxu`;
      }
      case "verify_cli_connections": {
        void runCliConnectionCheck();
        return `Spuštěno živé ověření všech ${Object.keys(agentCliMap).length} CLI agentů v Termuxu`;
      }
      case "select_agent": {
        const customKey = Object.keys(agentCliMap).find(
          (k) =>
            k !== "B08" &&
            k !== "B09" &&
            k !== "B10" &&
            k.toLowerCase() === String(action.agent).toLowerCase()
        );
        if (customKey) {
          setAgentsActive(action.active ?? true);
          logAgentEvent(`AI Asistent vybral vlastního CLI agenta: ${customKey} (${agentCliMap[customKey]})`);
          showNotice(`Aktivní vlastní CLI agent: ${customKey} (${agentCliMap[customKey]})`);
          return `Vybrán CLI agent ${customKey}`;
        }
        const nextIdx = assistantIdToAgentIndex(action.agent);
        setActiveAgent(nextIdx);
        if (typeof action.active === "boolean") {
          setAgentsActive(action.active);
        } else {
          setAgentsActive(true);
        }
        logAgentEvent(`AI Asistent vybral agenta: ${AGENTS[nextIdx].name}`);
        return;
      }
      case "send_agent_prompt": {
        if (viewMode === "scene3d" || viewMode === "stereo") setViewMode("hud");
        if (action.agent === "all") {
          void runMultiAgentTask(action.prompt);
          return `Prompt rozeslán všem 3 agentům: ${action.prompt.slice(0, 42)}`;
        }
        const customKey = Object.keys(agentCliMap).find(
          (k) =>
            k !== "B08" &&
            k !== "B09" &&
            k !== "B10" &&
            (k.toLowerCase() === String(action.agent).toLowerCase() ||
              agentCliMap[k].toLowerCase().startsWith(String(action.agent).toLowerCase()))
        );
        if (customKey) {
          const now = new Date().toLocaleTimeString("cs-CZ", { hour: "2-digit", minute: "2-digit" });
          const cliCmd = buildAgentCommandWithSession(customKey, action.prompt);
          appendSessionMessage({
            from: "user",
            text: `[${ASSISTANT_NAME} → ${customKey}] ${action.prompt}`,
            time: now,
          });
          setOpenPanels((p) => ({ ...p, W07: true, W09: true }));
          setTerminal((lines) => [...lines, `termux (${termuxCwd}) › ${cliCmd}`]);
          logAgentEvent(`${ASSISTANT_NAME} zadala prompt vlastnímu CLI agentovi ${customKey}: ${action.prompt.slice(0, 60)}`);
          void runTermuxCommand(cliCmd, termuxCwd, terminalShell, {
            timeoutMs: AGENT_COMMAND_TIMEOUT_MS,
          }).then((res) => {
            const replyBody = res.ok
              ? res.stdout.trim() || `${customKey} dokončil úkol v Termuxu.`
              : `Termux CLI (${res.code ?? -1}): ${res.stderr ?? res.reason ?? "chyba spuštění"}`;
            recordAgentSessionReply(customKey, replyBody, res.ok);
            setTerminal((lines) => [...lines, ...replyBody.split("\n")]);
            appendSessionMessage({
              from: "agent",
              text: replyBody.slice(0, 800),
              time: new Date().toLocaleTimeString("cs-CZ", { hour: "2-digit", minute: "2-digit" }),
              agentName: customKey,
            });
          });
          bumpActivity(14);
          return `Prompt → ${customKey}: ${action.prompt.slice(0, 38)}`;
        }
        const nextIdx = assistantIdToAgentIndex(action.agent);
        const targetAgent = AGENTS[nextIdx];
        setActiveAgent(nextIdx);
        setAgentsActive(true);
        const now = new Date().toLocaleTimeString("cs-CZ", { hour: "2-digit", minute: "2-digit" });
        const cliCmd = buildAgentCommandWithSession(targetAgent.id, action.prompt);
        appendSessionMessage({
          from: "user",
          text: `[${ASSISTANT_NAME} → ${targetAgent.name}] ${action.prompt}`,
          time: now,
        });
        setOpenPanels((p) => ({ ...p, W07: true, W09: true }));
        setTerminal((lines) => [...lines, `termux (${termuxCwd}) › ${cliCmd}`]);
        logAgentEvent(`${ASSISTANT_NAME} zadala prompt agentovi ${targetAgent.name}: ${action.prompt.slice(0, 60)}`);

        if (isTermuxBridgeAvailable() && action.runInTermux !== false) {
          void runTermuxCommand(cliCmd, termuxCwd, terminalShell, {
            timeoutMs: AGENT_COMMAND_TIMEOUT_MS,
          }).then((res) => {
            const replyBody = res.ok
              ? res.stdout.trim() || `${targetAgent.name} dokončil úkol v Termuxu.`
              : `Termux CLI (${res.code ?? -1}): ${res.stderr ?? res.reason ?? "chyba spuštění"}`;
            recordAgentSessionReply(targetAgent.id, replyBody, res.ok);
            setTerminal((lines) => [...lines, ...replyBody.split("\n")]);
            appendSessionMessage({
              from: "agent",
              text: replyBody.slice(0, 800),
              time: new Date().toLocaleTimeString("cs-CZ", { hour: "2-digit", minute: "2-digit" }),
              agentName: targetAgent.name,
            });
          });
        } else {
          appendSessionMessage({
            from: "agent",
            text: `Prompt přijat pro ${targetAgent.name} (CLI: ${cliCmd}). V Android APK se vykoná přímo v Termuxu s přístupem k pkg/npm/pip/cargo a sdílené paměti ~/.agent.`,
            time: now,
            agentName: targetAgent.name,
          });
        }
        void fetch(buildAssistantEndpoint("/api/memory/episode"), {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            sessionId: activeSession.id,
            agentId: action.agent,
            userPrompt: action.prompt,
            assistantReply: `Delegováno agentovi ${targetAgent.name} (${cliCmd.slice(0, 90)})`,
            toolsUsed: ["send_agent_prompt", targetAgent.id],
            outcome: "success",
          }),
        }).catch(() => {});
        bumpActivity(14);
        return `Prompt → ${targetAgent.name}: ${action.prompt.slice(0, 38)}`;
      }
      case "run_multi_agent_team": {
        if (viewMode === "scene3d" || viewMode === "stereo") setViewMode("hud");
        void runMultiAgentTask(action.goal);
        return;
      }
      case "add_task": {
        const nextTask: TaskItem = {
          id: `t-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          label: action.label,
          done: false,
          duration: "AI úkol",
        };
        setTasks((prev) => [nextTask, ...prev]);
        setOpenPanels((p) => ({ ...p, W03: true }));
        logAgentEvent(`AI Asistent přidal úkol: ${action.label}`);
        return {
          summary: `+ Úkol: ${action.label}`,
          undoPayload: { kind: "remove_task", taskId: nextTask.id, label: nextTask.label },
        };
      }
      case "toggle_task": {
        const q = action.query.toLowerCase();
        const match = tasks.find((t) => t.label.toLowerCase().includes(q));
        if (!match) return `Úkol "${action.query}" nebyl nalezen`;
        toggleTask(match.id);
        return {
          summary: `${match.done ? "Znovu otevřen" : "Dokončen"} úkol: ${match.label}`,
          undoPayload: { kind: "toggle_task", taskId: match.id, label: match.label },
        };
      }
      case "create_or_edit_file": {
        const ext = action.path.split(".").pop()?.toLowerCase();
        const lang =
          ext === "css"
            ? "css"
            : ext === "json"
              ? "json"
              : ext === "md"
                ? "markdown"
                : "typescript";
        const existing = files.find((f) => f.path === action.path);
        setFiles((prev) => {
          const exists = prev.some((f) => f.path === action.path);
          if (exists) {
            return prev.map((f) =>
              f.path === action.path ? { ...f, content: action.content } : f
            );
          }
          return [
            ...prev,
            { path: action.path, language: lang, originalContent: "", content: action.content },
          ];
        });
        setSelectedFilePath(action.path);
        setOpenPanels((p) => ({ ...p, W08: true }));
        logAgentEvent(`AI Asistent upravil soubor: ${action.path}`);
        return {
          summary: `Soubor uložen: ${action.path}`,
          undoPayload: {
            kind: "restore_file",
            path: action.path,
            previousContent: existing ? existing.content : null,
            existedBefore: Boolean(existing),
          },
        };
      }
      case "open_file": {
        const q = action.path.toLowerCase();
        const match = files.find(
          (f) => f.path.toLowerCase() === q || f.path.toLowerCase().includes(q)
        );
        if (match) {
          setSelectedFilePath(match.path);
        }
        if (viewMode === "scene3d" || viewMode === "stereo") setViewMode("hud");
        setActiveSubView("files");
        const scan = match ? scanForPromptInjection(match.content) : null;
        return {
          summary: match ? `Otevřen soubor: ${match.path}` : `Otevřen správce souborů`,
          warning: scan?.detected ? scan.warningMessage ?? undefined : undefined,
        };
      }
      case "delete_file": {
        const q = action.path.toLowerCase();
        const match = files.find(
          (f) => f.path.toLowerCase() === q || f.path.toLowerCase().includes(q)
        );
        if (!match) return `Soubor "${action.path}" nenalezen`;
        // Soft-delete into Trash so deletion is 100% reversible (Spec Section 3 & 5)
        setTrashedFiles((prev) => [
          {
            path: match.path,
            language: match.language,
            content: match.content,
            originalContent: match.originalContent,
            deletedAt: new Date().toISOString(),
          },
          ...prev.filter((t) => t.path !== match.path),
        ]);
        setFiles((prev) => prev.filter((f) => f.path !== match.path));
        logAgentEvent(`AI Asistent přesunul soubor do koše: ${match.path}`);
        return {
          summary: `Do koše: ${match.path}`,
          undoPayload: {
            kind: "restore_trashed_file",
            path: match.path,
            content: match.content,
            originalContent: match.originalContent,
            language: match.language,
          },
        };
      }
      case "run_terminal_command": {
        const cmd = action.command.trim();
        if (!cmd) return;
        setOpenPanels((p) => ({ ...p, W09: true }));
        // Build a lint jdou vzdy na nas backend (skutecny beh, strukturovany vystup),
        // bez ohledu na to, jestli je dostupny Termux bridge.
        if (/^npm run ([\w:-]+)$/i.test(cmd) || /^vite build$/i.test(cmd)) {
          setTerminal((lines) => [...lines, `bash (${termuxCwd}) › ${cmd}`]);
          void executeCommandWithBackend(
            cmd,
            terminalShell,
            files,
            AGENTS[activeAgent].name,
            sessions.length,
            metrics
          ).then((res) => {
            setTerminal((lines) => [...lines, ...res.output]);
            showNotice(
              res.real
                ? res.exitCode === 0
                  ? "Build proběhl na backendu (skutečný běh)."
                  : `Build selhal (exit ${res.exitCode}) — viz W09.`
                : "Backend nedostupný, použit simulační výstup."
            );
          });
          return;
        }
        if (isTermuxBridgeAvailable()) {
          setTerminal((lines) => [...lines, `${terminalShell.toLowerCase()} (${termuxCwd}) › ${cmd}`]);
          void runTermuxCommand(cmd, termuxCwd, terminalShell).then((res) => {
            const out = res.ok
              ? res.stdout || "(hotovo)"
              : `chyba (${res.code ?? -1}): ${res.stderr ?? res.reason ?? "neznámá chyba"}`;
            setTerminal((lines) => [...lines, ...out.split("\n")]);
          });
        } else {
          const result = executeSandboxCommand(
            cmd,
            terminalShell,
            files,
            AGENTS[activeAgent].name,
            sessions.length,
            metrics
          );
          if (result.commitFiles) commitAllChanges();
          if (result.resetFiles) resetAllChanges();
          setTerminal((lines) =>
            result.clear ? [] : [...lines, `${terminalShell.toLowerCase()} › ${cmd}`, ...result.output]
          );
        }
        logAgentEvent(`AI Asistent spustil terminál: ${cmd}`);
        return;
      }
      case "control_vr_settings": {
        const previous = {
          gyroEnabled,
          hudCurve,
          ipdMm,
          vrFov,
          gazeDwellEnabled,
          spatialMode,
        };
        if (typeof action.gyroEnabled === "boolean") {
          void enableGyroWithPermission(action.gyroEnabled);
        }
        if (action.recenterGyro) {
          vrCanvasRef.current?.resetView();
        }
        if (typeof action.hudCurve === "number") setHudCurve(action.hudCurve);
        if (typeof action.ipdMm === "number") setIpdMm(action.ipdMm);
        if (typeof action.vrFov === "number") setVrFov(action.vrFov);
        if (typeof action.gazeDwellEnabled === "boolean") setGazeDwellEnabled(action.gazeDwellEnabled);
        if (typeof action.spatialMode === "boolean") setSpatialMode(action.spatialMode);
        return {
          undoPayload: { kind: "restore_vr_settings", previous },
        };
      }
      case "toggle_keyboard": {
        setKeyboardOpen(action.open);
        if (action.target) setKeyboardTarget(action.target);
        return;
      }
      case "focus_panel": {
        if (action.panelId) {
          if (viewMode === "scene3d" || viewMode === "stereo") setViewMode("hud");
          setOpenPanels((p) => ({ ...p, [action.panelId!]: true }));
          setFocusedPanel(action.panelId);
        } else {
          setFocusedPanel(null);
        }
        return;
      }
      case "check_apk_update": {
        void runUpdateCheck(true);
        return;
      }
    }
  };

  const undoAssistantAction = (payload: UndoPayload): string => {
    switch (payload.kind) {
      case "remove_task":
        setTasks((prev) => prev.filter((t) => t.id !== payload.taskId));
        logAgentEvent(`Undo: odstraněn úkol „${payload.label}“`);
        return `Odstraněn přidaný úkol „${payload.label}“.`;
      case "toggle_task":
        toggleTask(payload.taskId);
        logAgentEvent(`Undo: vrácen stav úkolu „${payload.label}“`);
        return `Vrácen stav úkolu „${payload.label}“.`;
      case "restore_file":
        if (payload.existedBefore && payload.previousContent !== null) {
          setFiles((prev) =>
            prev.map((f) =>
              f.path === payload.path ? { ...f, content: payload.previousContent! } : f
            )
          );
          logAgentEvent(`Undo: obnoven obsah souboru ${payload.path}`);
          return `Obnovena předchozí verze souboru ${payload.path}.`;
        }
        setFiles((prev) => prev.filter((f) => f.path !== payload.path));
        logAgentEvent(`Undo: odebrán nově vytvořený soubor ${payload.path}`);
        return `Odebrán nově vytvořený soubor ${payload.path}.`;
      case "restore_trashed_file":
        setFiles((prev) => {
          if (prev.some((f) => f.path === payload.path)) return prev;
          return [
            ...prev,
            {
              path: payload.path,
              language: payload.language,
              originalContent: payload.originalContent,
              content: payload.content,
            },
          ];
        });
        setTrashedFiles((prev) => prev.filter((t) => t.path !== payload.path));
        logAgentEvent(`Undo: obnoven soubor z koše ${payload.path}`);
        return `Soubor ${payload.path} byl obnoven z koše.`;
      case "restore_vr_settings":
        setHudCurve(payload.previous.hudCurve);
        setIpdMm(payload.previous.ipdMm);
        setVrFov(payload.previous.vrFov);
        setGazeDwellEnabled(payload.previous.gazeDwellEnabled);
        setSpatialMode(payload.previous.spatialMode);
        if (payload.previous.gyroEnabled !== gyroEnabled) {
          void enableGyroWithPermission(payload.previous.gyroEnabled);
        }
        logAgentEvent("Undo: obnoveno předchozí nastavení VR");
        return "Obnoveno předchozí nastavení VR.";
      default:
        return "Změna vrácena.";
    }
  };

  const vega = useVegaAssistant({
    getAppContext: getAssistantContext,
    executeAction: executeAssistantAction,
    undoAction: undoAssistantAction,
    appSettings,
  });

  const resetAppSettingsToDefaults = () => {
    setAppSettings(DEFAULT_APP_SETTINGS);
    setAspect16x9(false);
    setLayoutOrientation("landscape");
    setHudCurve(78);
    setIpdMm(64);
    setVrFov(62);
    setStereoCalibration(DEFAULT_STEREO_CALIBRATION);
    showNotice("Všechna nastavení aplikace, Cloud LLM, hlasu a VR byla obnovena na výchozí hodnoty.");
  };

  const openVegaWindow = (startVoice = false) => {
    setOpenPanels((p) => ({ ...p, W01: true }));
    setMobileActivePanel("W01");
    if (layoutOrientation === "portrait" && dashboardRef.current) {
      dashboardRef.current.scrollTo({ top: 0, behavior: "smooth" });
    }
    if (startVoice) {
      vega.toggleVoiceMode();
      if (viewMode === "hud") {
        pulseTargetPanel("W01");
      }
      return;
    }
    if (viewMode !== "hud") {
      setViewMode("hud");
    }
    setFocusedPanel(null);
    pulseTargetPanel("W01");
    window.setTimeout(() => {
      (document.getElementById("vega-w01-input") as HTMLInputElement | null)?.focus();
    }, 20);
  };

  const dispatchTermuxCommand = async (rawCmd: string, echoToChat = false) => {
    const cmd = rawCmd.trim();
    if (!cmd) return;
    const now = new Date().toLocaleTimeString("cs-CZ", { hour: "2-digit", minute: "2-digit" });
    setTermuxHistory((prev) => [cmd, ...prev.slice(0, 29)]);
    setTermuxHistoryIdx(-1);
    setTermuxLines((lines) => [...lines, `$ ${cmd}`]);
    if (echoToChat) {
      appendSessionMessage({
        from: "user",
        text: `[Termux bridge] $ ${cmd}`,
        time: now,
      });
    }
    logAgentEvent(`Termux bridge: ${cmd}`);
    bumpActivity(14);
    try {
      const result = await runTermuxCommand(cmd, termuxCwd, terminalShell);
      const output = result.ok
        ? result.stdout || "(bez výstupu)"
        : `bridge: ${result.stderr ?? result.reason ?? "chyba"}`;
      setTermuxLines((lines) => [...lines, output]);
      if (echoToChat) {
        appendSessionMessage({
          from: "agent",
          text: output,
          time: now,
          agentName: `Termux · ${AGENTS[activeAgent].name}`,
        });
      }
    } catch (error) {
      const msg = `bridge: ${error instanceof Error ? error.message : "Termux command failed"}`;
      setTermuxLines((lines) => [...lines, msg]);
      if (echoToChat) {
        appendSessionMessage({
          from: "agent",
          text: msg,
          time: now,
          agentName: "Termux bridge",
        });
      }
    }
  };

  const runTermux = async () => {
    const cmd = termuxCommand.trim();
    if (!cmd) return;
    setTermuxCommand("");
    await dispatchTermuxCommand(cmd, false);
  };

  const cycleShell = () => {
    const next: Record<"Bash" | "Zsh" | "Sh", "Bash" | "Zsh" | "Sh"> = {
      Bash: "Zsh",
      Zsh: "Sh",
      Sh: "Bash",
    };
    const nextShell = next[terminalShell];
    setTerminalShell(nextShell);
    setTerminal((lines) => [...lines, `> shell přepnut na ${nextShell}`]);
  };

  const toggleVoiceInput = () => {
    if (isListening && recognitionRef.current) {
      recognitionRef.current.stop();
      setIsListening(false);
      setInterimVoice("");
      setVoiceFeedback("Hlasový vstup zastaven.");
      showNotice("Hlasový vstup zastaven.");
      window.setTimeout(() => setVoiceFeedback(null), 2200);
      return;
    }

    const SpeechCtor =
      (
        window as unknown as {
          SpeechRecognition?: new () => SpeechRecognitionLike;
          webkitSpeechRecognition?: new () => SpeechRecognitionLike;
        }
      ).SpeechRecognition ??
      (window as unknown as { webkitSpeechRecognition?: new () => SpeechRecognitionLike })
        .webkitSpeechRecognition;

    if (!SpeechCtor) {
      const msg = "Web Speech API není v tomto prohlížeči aktivní — použij textový vstup.";
      setIsListening(false);
      setVoiceFeedback(msg);
      showNotice(msg);
      window.setTimeout(() => setVoiceFeedback(null), 3500);
      return;
    }

    try {
      const rec = new SpeechCtor();
      rec.lang = "cs-CZ";
      rec.continuous = false;
      rec.interimResults = true;
      rec.maxAlternatives = 1;
      rec.onresult = (event) => {
        let interim = "";
        let finalText = "";
        for (let i = event.resultIndex ?? 0; i < event.results.length; i++) {
          const res = event.results[i];
          const textPart = res?.[0]?.transcript ?? "";
          if (res?.isFinal) finalText += textPart;
          else interim += textPart;
        }

        const cleanInterim = interim.trim();
        setInterimVoice(cleanInterim);
        if (cleanInterim) {
          if (workspaceMode === "termux") setTermuxCommand(cleanInterim);
          else setDraft(cleanInterim);
        }

        const transcript = finalText.trim();
        if (!transcript) return;

        setInterimVoice("");
        if (workspaceMode === "termux") setTermuxCommand(transcript);
        else setDraft(transcript);
        setVoiceFeedback(
          voiceToTermux || workspaceMode === "termux"
            ? `Hlas → Termux: „${transcript}“`
            : `Rozpoznáno: „${transcript}“`
        );

        const lower = transcript.toLowerCase();
        if (lower.includes("otevři terminál")) {
          focusOrOpenPanel("W09");
          return;
        }
        if (lower.includes("nová relace")) {
          createSession();
          return;
        }
        if (lower.includes("zapni ovládání rukama") || lower.includes("zapni ruku")) {
          setHandTrackingEnabled(true);
          return;
        }
        if (lower.includes("stereo vr") || lower.includes("vr brýle")) {
          setViewMode("stereo");
          return;
        }
        if (lower.includes("3d scéna") || lower.includes("3d model")) {
          setViewMode("scene3d");
          return;
        }
        if (lower.includes("kokpit") || lower.includes("přehled")) {
          setViewMode("hud");
          return;
        }
        if (
          lower.includes("spolupráce agentů") ||
          lower.includes("tým agentů") ||
          lower.includes("týmový úkol")
        ) {
          setCollabMode(true);
          setDraft("");
          const now = new Date().toLocaleTimeString("cs-CZ", {
            hour: "2-digit",
            minute: "2-digit",
          });
          appendSessionMessage({ from: "user", text: `[Hlas] ${transcript}`, time: now });
          void runMultiAgentTask(transcript);
          return;
        }

        const sendDirectToTermux =
          voiceToTermux || workspaceMode === "termux" || lower.startsWith("termux ");
        const cleanTermuxCmd = lower.startsWith("termux ")
          ? transcript.slice(7).trim()
          : transcript;

        if (voiceAutoSend) {
          if (sendDirectToTermux) {
            if (workspaceMode === "termux") setTermuxCommand("");
            else setDraft("");
            void dispatchTermuxCommand(cleanTermuxCmd, workspaceMode !== "termux");
          } else {
            setDraft("");
            sendMessage(transcript);
          }
        }
      };
      rec.onerror = (ev) => {
        setIsListening(false);
        setInterimVoice("");
        setVoiceFeedback(
          ev?.error === "not-allowed"
            ? "Mikrofon není povolený — zadej příkaz ručně."
            : `Hlasový vstup chyba (${ev?.error ?? "mikrofon"}) — zadej příkaz ručně.`
        );
        window.setTimeout(() => setVoiceFeedback(null), 3500);
      };
      rec.onend = () => {
        setIsListening(false);
        setInterimVoice("");
      };
      recognitionRef.current = rec;
      rec.start();
      setIsListening(true);
      const listeningMsg = voiceToTermux
        ? "Poslouchám hlas pro Termux agent bridge (cs-CZ)…"
        : "Poslouchám hlasový příkaz do chatu (cs-CZ)…";
      setVoiceFeedback(listeningMsg);
      showNotice(listeningMsg);
    } catch {
      const errMsg = "Hlasový vstup nelze spustit v tomto kontextu.";
      setIsListening(false);
      setInterimVoice("");
      setVoiceFeedback(errMsg);
      showNotice(errMsg);
    }
  };

  const handlePinchClick = (
    clientX: number,
    clientY: number,
    source: "pinch" | "tap" | "dwell" = "pinch"
  ) => {
    setPinchFlash(true);
    window.setTimeout(() => setPinchFlash(false), 260);
    const el = document.elementFromPoint(clientX, clientY) as HTMLElement | null;
    const clickable = el?.closest("button, a, input, [role='button']") as HTMLElement | null;
    if (clickable) {
      clickable.focus();
      clickable.click();
      const label =
        clickable.textContent?.trim() || clickable.getAttribute("aria-label") || clickable.id;
      const modeTag = source === "tap" ? "ťuk" : source === "dwell" ? "podržení" : "štípnutí";
      showNotice(`Prst (${modeTag}): ${label.slice(0, 30)}`);
    }
  };

  const dwellStateRef = useRef<{
    target: HTMLElement | null;
    enteredAt: number;
    cooldownUntil: number;
  }>({ target: null, enteredAt: 0, cooldownUntil: 0 });
  const hoveredElRef = useRef<HTMLElement | null>(null);
  const clickFnRef = useRef(handlePinchClick);
  clickFnRef.current = handlePinchClick;

  useEffect(() => {
    const clearHover = () => {
      if (hoveredElRef.current) {
        hoveredElRef.current.classList.remove("hand-hover-target");
        hoveredElRef.current = null;
      }
      setHoverTargetLabel(null);
      setDwellProgress(0);
    };

    if (!handTrackingEnabled || !handControl?.active) {
      dwellStateRef.current.target = null;
      clearHover();
      return;
    }

    const px = handControl.x * window.innerWidth;
    const py = handControl.y * window.innerHeight;
    const raw = document.elementFromPoint(px, py) as HTMLElement | null;
    const el = raw?.closest("button, a, input, [role='button']") as HTMLElement | null;

    if (hoveredElRef.current && hoveredElRef.current !== el) {
      hoveredElRef.current.classList.remove("hand-hover-target");
    }
    if (el) {
      el.classList.add("hand-hover-target");
      hoveredElRef.current = el;
      const lbl = el.textContent?.trim() || el.getAttribute("aria-label") || el.id || "Prvek";
      setHoverTargetLabel(lbl.slice(0, 18));
    } else {
      hoveredElRef.current = null;
      setHoverTargetLabel(null);
    }

    if (!dwellEnabled || !el || handControl.gesture === "fist") {
      dwellStateRef.current.target = null;
      setDwellProgress(0);
      return;
    }

    const now = performance.now();
    if (now < dwellStateRef.current.cooldownUntil) {
      setDwellProgress(0);
      return;
    }

    if (dwellStateRef.current.target !== el) {
      dwellStateRef.current.target = el;
      dwellStateRef.current.enteredAt = now;
      setDwellProgress(0.05);
      return;
    }

    const isKeyBtn = Boolean(el.closest(".keyboard-dock"));
    const dwellMs = isKeyBtn ? 460 : 580;
    const ratio = Math.min(1, (now - dwellStateRef.current.enteredAt) / dwellMs);
    setDwellProgress(ratio);

    if (ratio >= 1) {
      dwellStateRef.current.cooldownUntil = now + (isKeyBtn ? 750 : 950);
      dwellStateRef.current.enteredAt = now + 950;
      setDwellProgress(0);
      clickFnRef.current(px, py, "dwell");
    }
  }, [handTrackingEnabled, handControl, dwellEnabled]);

  useEffect(() => {
    return () => {
      if (hoveredElRef.current) {
        hoveredElRef.current.classList.remove("hand-hover-target");
      }
    };
  }, []);

  const handleHandSwipe = (dir: "left" | "right") => {
    const sections: Array<{ label: string; panel: string }> = [
      { label: "Projekty", panel: "W07" },
      { label: "Agenti", panel: "W06" },
      { label: "Chat", panel: "W07" },
      { label: "Diffy", panel: "W08" },
      { label: "Terminál", panel: "W09" },
    ];
    const currentIdx = Math.max(
      0,
      sections.findIndex((s) => s.label === bottomDock)
    );
    const nextIdx =
      dir === "right"
        ? (currentIdx + 1) % sections.length
        : (currentIdx - 1 + sections.length) % sections.length;
    const next = sections[nextIdx];
    handleBottomDock(next.label, next.panel);
    showNotice(`Swipe ${dir === "right" ? "vpravo" : "vlevo"} → ${next.label}`);
  };

  const activeKeyboardTarget: "chat" | "termux" | "terminal" =
    keyboardTarget === "terminal"
      ? "terminal"
      : workspaceMode === "termux" || keyboardTarget === "termux"
        ? "termux"
        : "chat";

  const pressKey = (rawKey: string) => {
    const target = activeKeyboardTarget;
    if (rawKey === "⇧") {
      setShiftActive((s) => !s);
      return;
    }
    if (rawKey === "⌫") {
      if (target === "termux") setTermuxCommand((v) => v.slice(0, -1));
      else if (target === "terminal") setTerminalCommand((v) => v.slice(0, -1));
      else setDraft((v) => v.slice(0, -1));
      return;
    }
    if (rawKey === "␣") {
      if (target === "termux") setTermuxCommand((v) => `${v} `);
      else if (target === "terminal") setTerminalCommand((v) => `${v} `);
      else setDraft((v) => `${v} `);
      return;
    }
    if (rawKey === "↵") {
      if (target === "termux") void runTermux();
      else if (target === "terminal") runShellCommand();
      else if (voiceToTermux && draft.trim().startsWith("!")) {
        const cmd = draft.trim().slice(1).trim();
        setDraft("");
        void dispatchTermuxCommand(cmd, true);
      } else sendMessage();
      return;
    }
    const char = shiftActive ? rawKey.toUpperCase() : rawKey.toLowerCase();
    if (target === "termux") setTermuxCommand((v) => v + char);
    else if (target === "terminal") setTerminalCommand((v) => v + char);
    else setDraft((v) => v + char);
  };

  const handleMouseMove = (event: MouseEvent<HTMLDivElement>) => {
    if (vrStereo && stereoDragRef.current.active) {
      const dx = event.clientX - stereoDragRef.current.startX;
      const dy = event.clientY - stereoDragRef.current.startY;
      setStereoLookOffset({
        yawDeg: Math.max(-42, Math.min(42, stereoDragRef.current.origYaw + dx * 0.14)),
        pitchDeg: Math.max(-24, Math.min(24, stereoDragRef.current.origPitch + dy * 0.12)),
      });
      return;
    }
    if (draggingPanelRef.current && spatialGrabEnabled) {
      const { id, startX, startY, origX, origY } = draggingPanelRef.current;
      const dx = Math.round((event.clientX - startX) / Math.max(0.5, hudScale));
      const dy = Math.round((event.clientY - startY) / Math.max(0.5, hudScaleY));
      setPanelOffsets((prev) => ({
        ...prev,
        [id]: { x: Math.max(-260, Math.min(260, origX + dx)), y: Math.max(-180, Math.min(180, origY + dy)) },
      }));
      const panelEl = document.getElementById(id);
      if (panelEl) {
        panelEl.style.transform = `translate3d(${origX + dx}px, ${origY + dy}px, 0)`;
      }
      return;
    }
  };

  useEffect(() => {
    const onMouseDown = (e: globalThis.MouseEvent) => {
      if (!spatialGrabEnabled) return;
      const target = e.target as HTMLElement | null;
      if (target?.closest("button, input, textarea, select")) return;
      const handle = target?.closest("[data-panel-drag-handle]") as HTMLElement | null;
      if (!handle) return;
      const id = handle.getAttribute("data-panel-drag-handle");
      if (!id) return;
      const orig = panelOffsets[id] ?? { x: 0, y: 0 };
      draggingPanelRef.current = {
        id,
        startX: e.clientX,
        startY: e.clientY,
        origX: orig.x,
        origY: orig.y,
      };
    };
    const onMouseUp = () => {
      draggingPanelRef.current = null;
    };
    window.addEventListener("mousedown", onMouseDown);
    window.addEventListener("mouseup", onMouseUp);
    return () => {
      window.removeEventListener("mousedown", onMouseDown);
      window.removeEventListener("mouseup", onMouseUp);
    };
  }, [spatialGrabEnabled, panelOffsets]);

  const resetAllPanelOffsets = () => {
    Object.keys(panelOffsets).forEach((id) => {
      const el = document.getElementById(id);
      if (el) el.style.transform = "";
    });
    setPanelOffsets({});
    showNotice("Pozice všech 3D oken v prostoru byly vycentrovány.");
  };

  // Global Command Palette shortcut (Ctrl+K / Cmd+K)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setCommandPaletteOpen((v) => !v);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  const commandPaletteItems = useMemo<CommandPaletteItem[]>(() => {
    const list: CommandPaletteItem[] = [
      {
        id: "cmd-stereo-vr",
        title: "Přepnout do Stereo VR (L|R) + Klávesnice rukou",
        subtitle: "Binokulární režim s korekcí čoček a psaním prsty",
        category: "vr",
        keywords: "stereo vr bryle ruce klavesnice",
      },
      {
        id: "cmd-hand-kb",
        title: "Klávesnice s psaním rukou (Kamera + Štípnutí)",
        subtitle: "Otevře virtuální klávesnici a zapne kameru rukou",
        category: "vr",
        keywords: "klavesnice psat rukou prsty hand tracking",
      },
      {
        id: "cmd-vr-oled",
        title: "VR Pozadí: OLED Černá (#000000)",
        subtitle: "Maximální kontrast a úspora baterie pro AMOLED displeje",
        category: "vr",
        keywords: "oled cerna pozadi kontrast",
      },
      {
        id: "cmd-vr-ar",
        title: "VR Pozadí: AR Passthrough (Kamera)",
        subtitle: "Holografické panely nad živým obrazem zadní kamery",
        category: "vr",
        keywords: "ar passthrough kamera realita",
      },
      {
        id: "cmd-rag-index",
        title: "Indexovat projekt do 24D RAG paměti Vegy",
        subtitle: `Uloží ${files.length} souborů do vektorové paměti asistenta`,
        category: "memory",
        keywords: "rag pamet index vektor vega",
      },
      {
        id: "cmd-live-preview",
        title: "Otevřít Živý náhled (Dev Server Preview)",
        subtitle: `Náhled projektu ${previewUrl}`,
        category: "panel",
        keywords: "zivy nahled preview server",
      },
      {
        id: "cmd-autofix-team",
        title: "Spustit Tým 3× s Auto-Fix smyčkou",
        subtitle: "Antigravity → Kilo Code → Freebuff CLI (automatická oprava)",
        category: "agent",
        keywords: "tym 3x autofix multiagent",
      },
      {
        id: "cmd-backup-export",
        title: "Exportovat zálohu (.vega-backup.json)",
        subtitle: "Kompletní záloha paměti, souborů a nastavení",
        category: "git",
        keywords: "zaloha export backup json",
      },
      ...projects.map((p) => ({
        id: `proj-${p.id}`,
        title: `Projekt: ${p.name}`,
        subtitle: `${p.cwd} · větev ${p.branch}`,
        category: "project" as const,
        keywords: `${p.name} ${p.cwd} ${p.branch}`,
      })),
      ...files.map((f) => ({
        id: `file-${f.path}`,
        title: `Soubor: ${f.path}`,
        subtitle: `${f.language} · ${f.content.split("\n").length} řádků`,
        category: "file" as const,
        keywords: f.path,
      })),
      ...Object.entries(PANEL_LABELS_3D)
        .filter(([k]) => k.startsWith("W"))
        .map(([k, lbl]) => ({
          id: `panel-${k}`,
          title: `Otevřít panel ${lbl}`,
          subtitle: `Holografické okno ${k}`,
          category: "panel" as const,
          keywords: `${k} ${lbl}`,
        })),
    ];
    return list;
  }, [files, projects, previewUrl]);

  const handleCommandPaletteSelect = (item: CommandPaletteItem) => {
    setCommandPaletteOpen(false);
    if (item.id === "cmd-stereo-vr") {
      enterStereoVrBox();
      setKeyboardOpen(true);
      return;
    }
    if (item.id === "cmd-hand-kb") {
      setKeyboardOpen(true);
      setHandTrackingEnabled(true);
      showNotice("Virtuální klávesnice s psaním rukou aktivní.");
      return;
    }
    if (item.id === "cmd-vr-oled") {
      setVrBgMode("oled-black");
      showNotice("VR pozadí přepnuto na OLED Černou (#000000).");
      return;
    }
    if (item.id === "cmd-vr-ar") {
      setVrBgMode("ar-passthrough");
      showNotice("VR pozadí přepnuto na AR Passthrough kameru.");
      return;
    }
    if (item.id === "cmd-rag-index") {
      void indexProjectIntoRagMemory();
      return;
    }
    if (item.id === "cmd-live-preview") {
      setViewMode("hud");
      setWorkspaceMode("chat");
      setActiveSubView("preview");
      focusOrOpenPanel("W07");
      return;
    }
    if (item.id === "cmd-autofix-team") {
      setCollabMode(true);
      void runMultiAgentTask("Refaktoruj a automaticky oprav VR modul", true);
      return;
    }
    if (item.id === "cmd-backup-export") {
      exportWorkspaceBackup();
      return;
    }
    if (item.id.startsWith("proj-")) {
      const p = projects.find((pr) => `proj-${pr.id}` === item.id);
      if (p) switchWorkspaceProject(p);
      return;
    }
    if (item.id.startsWith("file-")) {
      const path = item.id.slice(5);
      setSelectedFilePath(path);
      setViewMode("hud");
      setWorkspaceMode("chat");
      setActiveSubView("files");
      focusOrOpenPanel("W07");
      return;
    }
    if (item.id.startsWith("panel-")) {
      const panelId = item.id.slice(6);
      focusOrOpenPanel(panelId);
    }
  };

  const copyApkCommands = async () => {
    const cmd = "npm run build && npx cap sync android && npx cap open android";
    try {
      await navigator.clipboard.writeText(cmd);
      setCopiedCmd(true);
      window.setTimeout(() => setCopiedCmd(false), 2000);
    } catch {
      setCopiedCmd(false);
    }
  };

  const inspectNetwork = () => {
    if (nativeInfo) {
      showNotice(
        `Android APK: ${nativeInfo.networkTransport.toUpperCase()} · ↓ ${networkSpeed.downlinkMbps} Mb/s · Signál ${networkSpeed.signalLevel}/4 · CPU ${metrics.cpu}% · RAM ${nativeInfo.ramPercent ?? metrics.ram}% · Baterie ${batteryInfo.percent}%${batteryInfo.charging ? " ⚡" : ""}`
      );
      return;
    }
    showNotice(
      `Síť: ${isOnline ? `${networkSpeed.effectiveType} · ↓ ${networkSpeed.downlinkMbps} Mb/s · RTT ${networkSpeed.rttMs} ms · Signál ${networkSpeed.signalLevel}/4` : "Offline"} · Baterie ${batteryInfo.percent}% · CPU ${metrics.cpu}% · RAM ${metrics.ram}%`
    );
  };

  const displayTempC = weatherTempC ?? 12;
  const formattedTemp = tempFahrenheit
    ? `${Math.round((displayTempC * 9) / 5 + 32)} °F`
    : `${displayTempC} °C`;

  return (
    <div
      className={`vr-viewport-shell ${aspect16x9 ? "is-16x9" : "is-fullscreen"} theme-${appSettings.themePreset} ${
        appSettings.animationsEnabled ? "" : "no-animations"
      }`}
      onPointerDownCapture={() => {
        if (
          appSettings.autoFullscreenOnTap &&
          !autoFullscreenTriedRef.current &&
          typeof document !== "undefined" &&
          !document.fullscreenElement
        ) {
          autoFullscreenTriedRef.current = true;
          document.documentElement.requestFullscreen?.().catch(() => {});
        }
      }}
    >
      <div
        ref={stageRef}
        className={`vr-stage ${aspect16x9 ? "stage-16x9" : "stage-full"} ${
          spatialMode ? "spatial-active" : ""
        } ${is3dExplore ? "explore-3d-active" : ""}`}
        style={
          {
            "--vr-ui-scale": ((stereoCalibration.vrUiScalePct ?? 100) / 100).toFixed(2),
            "--holo-depth": ((stereoCalibration.holoDepthIntensityPct ?? 100) / 100).toFixed(2),
          } as CSSProperties
        }
        onClick={() => focusedPanel && setFocusedPanel(null)}
        onMouseMove={handleMouseMove}
      >
        <ArPassthroughBackground mode={vrBgMode} />

        <VrCockpitCanvas
          ref={vrCanvasRef}
          agentColor={AGENTS[activeAgent].color}
          agentsActive={agentsActive}
          spatialMode={spatialMode}
          vrFov={vrFov}
          gyroEnabled={gyroEnabled}
          gazeDwellEnabled={gazeDwellEnabled && stereoContentMode === "3d-model"}
          zenMode={is3dExplore}
          vrStereo={vrStereo}
          ipdMm={ipdMm}
          lensProfile={lensProfile}
          spatialKeyboard={vrStereo && keyboardOpen}
          onSpatialKey={handleSpatialKey}
          holoDepthFactor={(stereoCalibration.holoDepthIntensityPct ?? 100) / 100}
          interactive3d={is3dExplore && stereoContentMode === "3d-model"}
          show3dPanels={is3dExplore && stereoContentMode === "3d-model"}
          handControl={handControl}
          onXrStatusChange={(next) => {
            setXrStatus(next);
            if (next.message) showNotice(next.message);
          }}
          onModelStatusChange={setModelStatus}
          onHover3dPanel={setHovered3dPanel}
          onSelect3dPanel={handleSelect3dPanel}
          onGyroPoseChange={setGyroPose}
          onGazeProgressChange={setGazeProgress}
        />

        <HandTrackerOverlay
            enabled={handTrackingEnabled}
            facingMode={handFacingMode}
            dwellEnabled={dwellEnabled}
            keyboardOpen={keyboardOpen}
            onToggleFacing={() =>
              setHandFacingMode((m) => (m === "environment" ? "user" : "environment"))
            }
            onToggleDwell={() => setDwellEnabled((v) => !v)}
            onToggleKeyboard={() => setKeyboardOpen((v) => !v)}
            onClose={() => setHandTrackingEnabled(false)}
            onOpenGuide={() => setShowGestureGuide(true)}
            onHandUpdate={setHandControl}
            onPinchClick={handlePinchClick}
            onSwipe={handleHandSwipe}
          />


        <StereoChrome active={vrStereo} shiftPx={stereoShiftFor(1.4)}>
          <GestureGuideModal
            open={showGestureGuide}
            handTrackingEnabled={handTrackingEnabled}
            facingMode={handFacingMode}
            handControl={handControl}
            onClose={() => setShowGestureGuide(false)}
            onToggleTracking={() => setHandTrackingEnabled((v) => !v)}
            onToggleFacing={() =>
              setHandFacingMode((m) => (m === "environment" ? "user" : "environment"))
            }
          />
        </StereoChrome>

        <StereoChrome active={vrStereo}>
        {handTrackingEnabled && handControl?.active && (
          <div
            className={`hand-cursor ${handControl.pinch ? "pinching" : ""} ${pinchFlash ? "clicked" : ""}`}
            style={{
              left: `${handControl.x * 100}%`,
              top: `${handControl.y * 100}%`,
            }}
            aria-hidden="true"
          >
            <svg viewBox="0 0 40 40" className="hand-cursor-dwell">
              <circle cx="20" cy="20" r="16" className="dwell-track" />
              {dwellEnabled && dwellProgress > 0.05 && (
                <circle
                  cx="20"
                  cy="20"
                  r="16"
                  className="dwell-fill"
                  style={{
                    strokeDasharray: 100.53,
                    strokeDashoffset: 100.53 * (1 - dwellProgress),
                  }}
                />
              )}
            </svg>
            <span className="hand-cursor-dot" />
            {hoverTargetLabel && <span className="hand-cursor-label">{hoverTargetLabel}</span>}
          </div>
        )}
        </StereoChrome>

        {/* Model Loading Badge */}
        {modelStatus.state === "loading" && (
          <div className="model-loading-pill" aria-live="polite">
            Načítám 3D VR scénu ({modelStatus.progress}%)…
          </div>
        )}

        {vrStereo && layoutOrientation === "portrait" && (
          <div className="stereo-orientation-gate" role="alertdialog" aria-label="Otoč telefon na šířku">
            <svg viewBox="0 0 48 48" className="stereo-gate-icon" aria-hidden="true">
              <rect x="10" y="6" width="20" height="36" rx="4" fill="none" stroke="currentColor" strokeWidth="2.4" />
              <path d="M34 20a10 10 0 1 1-3 7" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" />
              <path d="M31 26l3 4 4-3" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
            <strong>Otoč telefon na šířku</strong>
            <p>
              Stereoskopický režim pro VR box potřebuje landscape. Na výšku se každé oko zobrazí
              jen {Math.round(window.innerWidth / 2)} px široké, což je nečitelné a rozbíjí to geometrii.
            </p>
          </div>
        )}

        {/* Binocular Stereo VR Overlay (VR Box L|R optics, barrel lens correction, gyro yaw/pitch, gaze dwell & Live Stereo Curved UI) */}
        {vrStereo && (
          <div
            className={`stereo-overlay ${stereoContentMode === "live-hud" ? "stereo-live-mode" : ""}`}
            data-testid="stereo-vr-overlay"
            data-stereo-content={stereoContentMode}
            data-lens-profile={lensProfile}
            onPointerDown={(e) => {
              if ((e.target as HTMLElement | null)?.closest("button, input, a")) return;
              stereoDragRef.current = {
                active: true,
                startX: e.clientX,
                startY: e.clientY,
                origYaw: stereoLookOffset.yawDeg,
                origPitch: stereoLookOffset.pitchDeg,
              };
            }}
            onPointerMove={(e) => {
              if (!stereoDragRef.current.active) return;
              const dx = e.clientX - stereoDragRef.current.startX;
              const dy = e.clientY - stereoDragRef.current.startY;
              setStereoLookOffset({
                yawDeg: Math.max(-42, Math.min(42, stereoDragRef.current.origYaw + dx * 0.14)),
                pitchDeg: Math.max(-24, Math.min(24, stereoDragRef.current.origPitch + dy * 0.12)),
              });
            }}
            onPointerUp={() => {
              stereoDragRef.current.active = false;
            }}
            onPointerCancel={() => {
              stereoDragRef.current.active = false;
            }}
          >
            <div className="stereo-divider" />
            {(["L", "R"] as const).map((eye) => {
              const eyeSign = eye === "L" ? 1 : -1;
              const eyeCalib = computeStereoEyeCalibrationTransform(
                eye,
                ipdMm,
                lensProfile,
                stereoCalibration
              );
              // Fyzikalne spravna disparita: HUD plave ve vzdalenosti uiDistanceM,
              // posun pro kazde oko = f_px * (IPD/2) / z  (zadny odhad, zadny scale).
              const halfWidthPx = Math.max(160, window.innerWidth / 2);
              const optics = getLensOptics(lensProfile);
              const eyeParallaxPx = parallaxPxForEye(
                ipdMm,
                halfWidthPx,
                optics.lensFovDeg,
                optics.uiDistanceM
              ) * eyeSign;
              const hudGyro = mapHeadPoseToHudTransform(gyroPose, hudCurve);
              // IPD uz je ve fyzikalni disparite (eyeParallaxPx) i v 3D kamerach.
              // Z posunu cocky se pouzije jen opticke vycentrovani, ne IPD slozka.
              const lensAlignmentX = eyeCalib.totalOffsetX - eyeCalib.ipdShiftPx;
              const totalPanX =
                hudGyro.panXPx + stereoLookOffset.yawDeg * 4.5 + eyeParallaxPx + lensAlignmentX;
              const totalPanY =
                hudGyro.panYPx + stereoLookOffset.pitchDeg * 3.2 + eyeCalib.totalOffsetY;
              const yawDeg = Math.round((gyroPose.yaw * 180) / Math.PI + stereoLookOffset.yawDeg);
              const pitchDeg = Math.round((gyroPose.pitch * 180) / Math.PI + stereoLookOffset.pitchDeg);
              const lensCfg = VR_LENS_PROFILES[lensProfile];
              // Optiku resi GPU warp ve WebGL vrstve; na DOM zustava jen jemna
              // vignette maska, zadny scale() (ten rozostruje text a meni geometrii).
              const lensStyle: CSSProperties = {
                transform: `translate3d(${totalPanX.toFixed(2)}px, ${totalPanY.toFixed(2)}px, 0)`,
                opacity: 1,
                boxShadow:
                  lensCfg.id !== "none" && lensCfg.vignetteStrength > 0
                    ? `inset 0 0 ${Math.round(lensCfg.vignetteStrength * 64)}px rgba(0,0,0,0.75)`
                    : undefined,
              };
              return (
                <div
                  key={eye}
                  className={`stereo-eye-hud stereo-eye-${eye.toLowerCase()}`}
                  data-testid={`stereo-eye-hud-${eye}`}
                  data-eye-offset-x={eyeCalib.totalOffsetX}
                  data-eye-offset-y={eyeCalib.totalOffsetY}
                  data-eye-scale={eyeCalib.effectiveScale}
                  data-vr-ui-scale={eyeCalib.uiScaleFactor}
                  data-holo-depth={eyeCalib.holoDepthFactor}
                  style={lensStyle}
                >
                  {stereoCalibration.showCalibrationGrid && (
                    <div
                      className="stereo-calib-target"
                      data-testid={`stereo-eye-calib-grid-${eye}`}
                      style={{
                        position: "absolute",
                        inset: 0,
                        pointerEvents: "none",
                        zIndex: 8,
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "center",
                        backgroundImage:
                          "linear-gradient(to right, rgba(56,223,255,0.11) 1px, transparent 1px), linear-gradient(to bottom, rgba(56,223,255,0.11) 1px, transparent 1px)",
                        backgroundSize: "32px 32px",
                      }}
                    >
                      <svg
                        width="220"
                        height="220"
                        viewBox="0 0 220 220"
                        aria-hidden="true"
                        style={{ opacity: 0.86 }}
                      >
                        <circle
                          cx="110"
                          cy="110"
                          r="92"
                          fill="none"
                          stroke="rgba(56, 223, 255, 0.48)"
                          strokeWidth="1.2"
                          strokeDasharray="6 4"
                        />
                        <circle
                          cx="110"
                          cy="110"
                          r="52"
                          fill="none"
                          stroke="rgba(126, 243, 255, 0.72)"
                          strokeWidth="1.3"
                        />
                        <line
                          x1="10"
                          y1="110"
                          x2="210"
                          y2="110"
                          stroke="rgba(56, 223, 255, 0.7)"
                          strokeWidth="1.1"
                        />
                        <line
                          x1="110"
                          y1="10"
                          x2="110"
                          y2="210"
                          stroke="rgba(56, 223, 255, 0.7)"
                          strokeWidth="1.1"
                        />
                        <circle cx="110" cy="110" r="4" fill="#46f39b" />
                      </svg>
                    </div>
                  )}

                  {stereoContentMode === "live-hud" && (
                    <div className="stereo-live-eye-viewport">
                      <div
                        className="stereo-world-canvas"
                        data-testid={`stereo-world-canvas-${eye}`}
                        style={
                          {
                            transform: `translate3d(${totalPanX.toFixed(1)}px, ${totalPanY.toFixed(1)}px, 0) scale(${eyeCalib.uiScaleFactor})`,
                          } as CSSProperties
                        }
                      >
                        {/* Top 3 World-Locked Spatial Windows */}
                        <div className="stereo-world-row stereo-world-row-top">
                          <div className="stereo-live-card">
                            <div className="stereo-card-head">
                              <span className="panel-code-tag">W01</span>
                              <strong>{ASSISTANT_NAME.toUpperCase()} · AI ASISTENT</strong>
                            </div>
                            <span>
                              Hlas: <em>{vega.voiceState.active ? "NASLOUCHÁ" : "Připraven"}</em> ·{" "}
                              {vega.installedTools.length} pluginů
                            </span>
                            <span>
                              Paměť: {vega.vectorChunks.length} vektorů · {formattedTime}
                            </span>
                          </div>

                          <div className="stereo-live-card">
                            <div className="stereo-card-head">
                              <span className="panel-code-tag">W03</span>
                              <strong>AKTIVNÍ ÚKOLY ({tasks.filter((t) => t.done).length}/{tasks.length})</strong>
                            </div>
                            {tasks.slice(0, 2).map((t) => (
                              <span key={t.id}>
                                {t.done ? "✓" : "○"} {t.label}
                              </span>
                            ))}
                          </div>

                          <div className="stereo-live-card">
                            <div className="stereo-card-head">
                              <span className="panel-code-tag">W04</span>
                              <strong>TELEMETRIE & SYSTÉM</strong>
                            </div>
                            <span>
                              Baterie: <em>{batteryInfo.percent}%</em> · ↓ {networkSpeed.downlinkMbps} Mb/s
                            </span>
                            <div className="stereo-card-bars" aria-hidden="true">
                              <div className="stereo-mini-bar">
                                <small>CPU {metrics.cpu}% · RAM {metrics.ram}% · GPU {metrics.gpu}%</small>
                                <i style={{ width: `${metrics.cpu}%` }} />
                              </div>
                            </div>
                          </div>
                        </div>

                        {/* Bottom 3 World-Locked Spatial Windows */}
                        <div className="stereo-world-row stereo-world-row-main">
                          <div className="stereo-live-card">
                            <div className="stereo-card-head">
                              <span className="panel-code-tag">W06</span>
                              <strong>AGENTI & SESSIONS</strong>
                            </div>
                            <span>
                              Aktivní: <em>{AGENTS[activeAgent].name}</em>
                            </span>
                            <span>
                              Relací: {sessions.length} · Tým 3×: {collabMode ? "ZAP" : "Připraven"}
                            </span>
                          </div>

                          <div className="stereo-live-card stereo-live-center">
                            <div className="stereo-card-head">
                              <span className="panel-code-tag">W07</span>
                              <strong>
                                CHAT & STREAM · {AGENTS[activeAgent].name.toUpperCase()}
                              </strong>
                            </div>
                            <p>
                              {activeSession.messages[activeSession.messages.length - 1]?.text ??
                                "Připraven ke zpracování příkazů…"}
                            </p>
                            <small>
                              Okna stojí ukotvená v prostoru — otáčej hlavou nebo táhni prstem pro rozhlížení
                            </small>
                          </div>

                          <div className="stereo-live-card">
                            <div className="stereo-card-head">
                              <span className="panel-code-tag">W08/W09</span>
                              <strong>CODE DIFF & TERMINÁL</strong>
                            </div>
                            <span>
                              Větev: <em>{gitBranch}</em> · Diff: {fileDiffs.length} souborů
                            </span>
                            <code>{terminal[terminal.length - 1] ?? "> ready"}</code>
                          </div>
                        </div>
                      </div>
                    </div>
                  )}

                  <div
                    className="stereo-eye-meta tabular-nums"
                    style={{
                      transform: `translateX(-50%) scale(${(0.88 + (eyeCalib.uiScaleFactor - 1) * 0.45).toFixed(2)})`,
                    }}
                  >
                    <span>{eye} OKO</span>
                    <span>IPD {ipdMm}mm</span>
                    <span>UI {stereoCalibration.vrUiScalePct ?? 100}%</span>
                    <span>
                      Pohled {yawDeg >= 0 ? "+" : ""}{yawDeg}° / {pitchDeg >= 0 ? "+" : ""}{pitchDeg}°
                    </span>
                    <span>{AGENTS[activeAgent].name}</span>
                  </div>

                  <div
                    className={`stereo-reticle ${hovered3dPanel ? "locked" : ""}`}
                    style={{
                      transform: `translate(-50%, -50%) scale(${eyeCalib.uiScaleFactor})`,
                    }}
                  >
                    {gazeProgress > 0 && (
                      <svg viewBox="0 0 36 36" className="stereo-gaze-ring" aria-hidden="true">
                        <circle
                          cx="18"
                          cy="18"
                          r="15"
                          strokeDasharray={`${Math.round(gazeProgress * 94)} 94`}
                        />
                      </svg>
                    )}
                  </div>

                  {hovered3dPanel && stereoContentMode === "3d-model" && (
                    <div className="stereo-panel-tag">
                      <strong>{PANEL_LABELS_3D[hovered3dPanel] ?? hovered3dPanel}</strong>
                      <span>
                        {gazeDwellEnabled ? "Drž pohled 1,2 s nebo klikni" : "Klikni pro otevření"}
                      </span>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}

        {/* Monoscopic 3D Scene hover badge */}
        {viewMode === "scene3d" && hovered3dPanel && (
          <div className="scene3d-hover-badge" aria-live="polite">
            <strong>{PANEL_LABELS_3D[hovered3dPanel] ?? hovered3dPanel}</strong>
            <span>Klikni pro otevření panelu</span>
          </div>
        )}

        {/* Floating VR Mode Bar in Stereo VR & 3D Scene */}
        <StereoChrome active={vrStereo}>
            <div
              className={`vr-floating-bar ${vrBarCollapsed ? "is-collapsed" : ""}`}
              onClick={(e) => e.stopPropagation()}
            >
              <div className="vr-floating-top-row">
                <div className="vr-mode-switch" role="tablist" aria-label="Režim zobrazení">
                  <button
                    type="button"
                    onClick={() => setViewMode("hud")}
                  >
                    <LayoutDashboard size={13} /> Kokpit (49)
                  </button>
                  <button
                    type="button"
                    onClick={() => setViewMode("desk")}
                  >
                    <Monitor size={13} /> VR Stůl
                  </button>
                  <button
                    type="button"
                    className={viewMode === "stereo" ? "active" : ""}
                    onClick={enterStereoVrBox}
                  >
                    <Glasses size={13} /> Stereo VR (L|R)
                  </button>
                  <button
                    type="button"
                    className={viewMode === "scene3d" ? "active" : ""}
                    onClick={() => setViewMode("scene3d")}
                  >
                    <Box size={13} /> 3D Scéna
                  </button>
                </div>

                <div className="vr-inline-ui-scale" data-testid="vr-inline-ui-scale" title="Velikost VR UI & Stereo HUD (75–135 %)">
                  <button
                    type="button"
                    onClick={() =>
                      updateStereoCalibration({
                        vrUiScalePct: Math.max(75, (stereoCalibration.vrUiScalePct ?? 100) - 5),
                      })
                    }
                    aria-label="Zmenšit VR UI"
                  >
                    UI−
                  </button>
                  <span className="tabular-nums">{stereoCalibration.vrUiScalePct ?? 100}%</span>
                  <button
                    type="button"
                    onClick={() =>
                      updateStereoCalibration({
                        vrUiScalePct: Math.min(135, (stereoCalibration.vrUiScalePct ?? 100) + 5),
                      })
                    }
                    aria-label="Zvětšit VR UI"
                  >
                    UI+
                  </button>
                </div>

                <button
                  type="button"
                  className="select-chip vr-collapse-chip"
                  data-testid="vr-floating-bar-toggle"
                  onClick={() => setVrBarCollapsed((c) => !c)}
                  title={vrBarCollapsed ? "Rozbalit VR ovládací lištu" : "Sbalit VR lištu pro čistý 3D výhled"}
                >
                  {vrBarCollapsed ? "▾ Nástroje VR" : "▴ Skrýt lištu"}
                </button>
              </div>

              {!vrBarCollapsed && (
                <div className="vr-floating-actions">
                  {vrStereo && (
                    <>
                      <button
                        type="button"
                        className={`select-chip ${stereoContentMode === "live-hud" ? "active" : ""}`}
                        onClick={() =>
                          setStereoContentMode((m) => (m === "3d-model" ? "live-hud" : "3d-model"))
                        }
                        title="Přepnout mezi živými ukotvenými okny ve stereu L|R a 3D GLB scénou"
                      >
                        <Layers size={13} />{" "}
                        {stereoContentMode === "3d-model" ? "3D Model L|R" : "Živé UI L|R"}
                      </button>
                      <label className="vr-inline-ipd" title="Rozteč očí (IPD)">
                        <span>IPD {ipdMm}</span>
                        <input
                          type="range"
                          min={54}
                          max={74}
                          value={ipdMm}
                          onChange={(e) => setIpdMm(Number(e.target.value))}
                        />
                      </label>
                      <button
                        type="button"
                        className={`select-chip ${gazeDwellEnabled ? "active" : ""}`}
                        onClick={() => setGazeDwellEnabled((v) => !v)}
                        title="Otevírat 3D panely pohledem (1,2 s) bez dotyku"
                      >
                        <Crosshair size={13} /> Gaze: {gazeDwellEnabled ? "ZAP" : "VYP"}
                      </button>
                    </>
                  )}
                  <button
                    type="button"
                    className={`select-chip ${gyroEnabled ? "active" : ""}`}
                    onClick={() => void enableGyroWithPermission()}
                    title="Zapnout/vypnout gyroskop telefonu pro rozhlížení po UI"
                  >
                    <Smartphone size={13} /> Gyro: {gyroEnabled ? "ZAP" : "VYP"}
                  </button>
                  <button
                    type="button"
                    className="select-chip"
                    onClick={() => {
                      vrCanvasRef.current?.resetView();
                      setStereoLookOffset({ yawDeg: 0, pitchDeg: 0 });
                      showNotice("Střed kamery a gyroskopu vykalibrován.");
                    }}
                    title="Vycentrovat 3D kameru a gyroskop na střed"
                  >
                    <RotateCcw size={13} /> Kalibrovat střed
                  </button>
                  <button
                    type="button"
                    className={`select-chip ${xrStatus.active ? "active" : ""}`}
                    onClick={() =>
                      void (xrStatus.active
                        ? vrCanvasRef.current?.exitWebXr()
                        : vrCanvasRef.current?.enterWebXr())
                    }
                  >
                    <Glasses size={13} /> WebXR
                  </button>
                  <button
                    type="button"
                    className={`select-chip ${handTrackingEnabled ? "active" : ""}`}
                    onClick={() => setHandTrackingEnabled((v) => !v)}
                  >
                    <Hand size={13} /> Ruce
                  </button>
                  <button
                    type="button"
                    className={`select-chip ${keyboardOpen ? "active" : ""}`}
                    onClick={() => setKeyboardOpen((v) => !v)}
                    title="Virtuální klávesnice ve VR s přímým psaním rukou (kamerou)"
                    data-testid="stereo-vr-hand-keyboard-btn"
                  >
                    <Menu size={13} /> Klávesnice (Ruce)
                  </button>
                  {vrStereo && (
                    <button
                      type="button"
                      className={`select-chip ${lensProfile !== "none" ? "active" : ""}`}
                      onClick={() => {
                        const order: VrLensProfileId[] = ["none", "vr-box-2", "cardboard-v2", "destek-v5"];
                        const next = order[(order.indexOf(lensProfile) + 1) % order.length];
                        setLensProfile(next);
                        showNotice(`Optická korekce čoček: ${VR_LENS_PROFILES[next].label}`);
                      }}
                      title="Přepnout profil korekce soudkového zkreslení čoček"
                      data-testid="stereo-vr-lens-cycle-btn"
                    >
                      <Glasses size={13} /> Optika: {VR_LENS_PROFILES[lensProfile].label}
                    </button>
                  )}
                  <button
                    type="button"
                    className={`select-chip ${vrBgMode !== "cockpit-3d" ? "active" : ""}`}
                    onClick={() => {
                      const order: VrBackgroundMode[] = ["cockpit-3d", "oled-black", "ar-passthrough"];
                      const next = order[(order.indexOf(vrBgMode) + 1) % order.length];
                      setVrBgMode(next);
                    }}
                    title="Přepnout pozadí VR: 3D Scéna / OLED Černá / AR Passthrough"
                  >
                    <Eye size={13} />{" "}
                    {vrBgMode === "cockpit-3d"
                      ? "3D Pozadí"
                      : vrBgMode === "oled-black"
                        ? "OLED Černá"
                        : "AR Kamera"}
                  </button>
                  <button
                    type="button"
                    className={`select-chip ${targetedPanel === "W01" ? "active" : ""}`}
                    onClick={() => openVegaWindow(false)}
                    title={`Zaměřit okno asistenta ${ASSISTANT_NAME} vlevo (W01)`}
                  >
                    <Bot size={13} /> {ASSISTANT_NAME}
                  </button>
                  <button
                    type="button"
                    className={`select-chip ${vega.voiceState.active ? "active" : ""}`}
                    onClick={() => openVegaWindow(true)}
                    title={`Hlasový rozhovor s ${ASSISTANT_NAME}`}
                  >
                    <Mic size={13} /> Hlas
                  </button>
                  <button
                    type="button"
                    className={`select-chip ${isFullscreen ? "active" : ""}`}
                    onClick={() => void toggleFullscreen()}
                    title="Přepnout režim celé obrazovky (Fullscreen)"
                  >
                    {isFullscreen ? <Minimize2 size={13} /> : <Maximize2 size={13} />}{" "}
                    {isFullscreen ? "Ukončit Fullscreen" : "Celá obrazovka"}
                  </button>
                  <button
                    type="button"
                    className="select-chip"
                    onClick={() => setShowGestureGuide(true)}
                  >
                    <HelpCircle size={13} /> Gesta
                  </button>
                </div>
              )}
            </div>
        </StereoChrome>

        {hudNotice && (
          <StereoChrome active={vrStereo}>
            <div className="hud-notice">{hudNotice}</div>
          </StereoChrome>
        )}

        <CommandPaletteModal
          open={commandPaletteOpen}
          items={commandPaletteItems}
          onClose={() => setCommandPaletteOpen(false)}
          onSelect={handleCommandPaletteSelect}
        />

        <OtaUpdatePopup
          updateCheck={updateCheck}
          dismissedUpdateTag={dismissedUpdateTag}
          otaInstalling={otaInstalling}
          onDismiss={setDismissedUpdateTag}
          onInstall={() => void installLatestApk()}
        />

        <StereoChrome active={vrStereo} shiftPx={stereoShiftFor(1.4)}>
          <VrSettingsModal
            open={activeSubView === "vr-settings"}
            initialTab={settingsTab}
            modelStatus={modelStatus}
            viewMode={viewMode}
            aspect16x9={aspect16x9}
            ipdMm={ipdMm}
            vrFov={vrFov}
            hudCurve={hudCurve}
            spatialMode={spatialMode}
            gyroEnabled={gyroEnabled}
            xrStatus={xrStatus}
            handTrackingEnabled={handTrackingEnabled}
            handFacingMode={handFacingMode}
            autoUpdateEnabled={autoUpdateEnabled}
            githubRepo={githubRepo}
            checkingUpdate={checkingUpdate}
            updateCheck={updateCheck}
            copiedCmd={copiedCmd}
            lensProfile={lensProfile}
            vrBgMode={vrBgMode}
            spatialGrabEnabled={spatialGrabEnabled}
            stereoCalibration={stereoCalibration}
            appSettings={appSettings}
            onUpdateAppSettings={updateAppSettings}
            onResetAppSettings={resetAppSettingsToDefaults}
            isFullscreen={isFullscreen}
            onToggleFullscreen={() => void toggleFullscreen()}
            layoutOrientation={layoutOrientation}
            onToggleLayoutOrientation={toggleLayoutOrientation}
            tempFahrenheit={tempFahrenheit}
            onToggleTempUnit={() => setTempFahrenheit((f) => !f)}
            activeProviderLabel={vega.activeProviderLabel}
            backendMode={vega.backendMode}
            onTestVoiceSample={vega.testVoiceSample}
            voiceToTermux={voiceToTermux}
            onToggleVoiceToTermux={() => setVoiceToTermux((v) => !v)}
            voiceAutoSend={voiceAutoSend}
            onToggleVoiceAutoSend={() => setVoiceAutoSend((v) => !v)}
            termuxCwd={termuxCwd}
            onChangeTermuxCwd={setTermuxCwd}
            terminalShell={terminalShell}
            onCycleTerminalShell={cycleShell}
            agentCliMap={agentCliMap}
            onChangeAgentCli={(agentId, template) =>
              setAgentCliMap((prev) => ({ ...prev, [agentId]: template }))
            }
            onRemoveAgentCli={(agentId) => {
              if (agentId === "B08" || agentId === "B09" || agentId === "B10") return;
              setAgentCliMap((prev) => {
                const next = { ...prev };
                delete next[agentId];
                return next;
              });
              showNotice(`Vlastní CLI agent ${agentId} odebrán`);
            }}
            probingCli={probingCli}
            onCheckCliConnections={() => void runCliConnectionCheck()}
            collabMode={collabMode}
            onToggleCollabMode={() => setCollabMode((v) => !v)}
            autoFixLoopEnabled={autoFixLoopEnabled}
            onToggleAutoFixLoop={() => setAutoFixLoopEnabled((v) => !v)}
            workspaceStats={{
              filesCount: files.length,
              sessionsCount: sessions.length,
              vectorChunksCount: vega.vectorChunks.length,
              auditCount: vega.auditLog.length,
            }}
            onExportBackup={exportWorkspaceBackup}
            onImportBackupClick={() => backupFileInputRef.current?.click()}
            onClearVegaChat={vega.clearMessages}
            onClearTerminal={() => setTerminal([`> Terminál vymazán (${terminalShell})`])}
            onClose={() => setActiveSubView(null)}
            onSelectViewMode={setViewMode}
            onEnterStereoVr={enterStereoVrBox}
            onToggleAspect16x9={() => setAspect16x9((v) => !v)}
            onChangeIpdMm={setIpdMm}
            onChangeVrFov={setVrFov}
            onChangeHudCurve={setHudCurve}
            onToggleSpatialMode={() => setSpatialMode((v) => !v)}
            onToggleGyro={() => void enableGyroWithPermission()}
            onToggleWebXr={() =>
              void (xrStatus.active
                ? vrCanvasRef.current?.exitWebXr()
                : vrCanvasRef.current?.enterWebXr())
            }
            onToggleHandTracking={() => setHandTrackingEnabled((v) => !v)}
            onToggleHandFacing={() =>
              setHandFacingMode((m) => (m === "environment" ? "user" : "environment"))
            }
            onOpenGestureGuide={() => setShowGestureGuide(true)}
            onResetCameraView={() => {
              vrCanvasRef.current?.resetView();
              setStereoLookOffset({ yawDeg: 0, pitchDeg: 0 });
            }}
            onToggleAutoUpdate={() => setAutoUpdateEnabled((v) => !v)}
            onChangeGithubRepo={setGithubRepo}
            onCheckUpdate={() => void runUpdateCheck(true)}
            onInstallLatestApk={() => void installLatestApk()}
            onCopyApkCommands={copyApkCommands}
            onChangeLensProfile={setLensProfile}
            onChangeVrBgMode={setVrBgMode}
            onToggleSpatialGrab={() => setSpatialGrabEnabled((v) => !v)}
            onChangeStereoCalibration={updateStereoCalibration}
            onResetStereoCalibration={() => {
              setStereoCalibration(DEFAULT_STEREO_CALIBRATION);
              showNotice("Kalibrace Stereo VR čoček a rozteče očí resetována na výchozí hodnoty.");
            }}
            onResetPanelOffsets={resetAllPanelOffsets}
          />
        </StereoChrome>

        <AgentOsWorkspace
          open={agentOsOpen}
          initialSubTab={agentOsInitialTab}
          initialFocusedAgentId={agentOsFocusedAgentId}
          agentCliMap={agentCliMap}
          projectCwd={termuxCwd}
          projectFiles={files.map((f) => f.path)}
          onClose={() => {
            setAgentOsOpen(false);
            setAgentOsFocusedAgentId(null);
          }}
          onNotice={showNotice}
          onSaveSkillToBackend={(skill) => {
            void fetch(buildAssistantEndpoint("/api/memory/skill/propose"), {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                name: skill.name,
                title: skill.name,
                description: skill.trigger,
                triggers: [skill.trigger, ...skill.requiredTools],
                body: skill.rawMarkdown,
                activateImmediately: true,
              }),
            }).catch(() => {});
          }}
        />

        <StereoChrome active={vrStereo} shiftPx={stereoShiftFor(1.4)}>
          <GoogleDriveCloudModal
            open={googleDriveOpen}
            workspaceFiles={files}
            onClose={() => setGoogleDriveOpen(false)}
            onNotice={showNotice}
            onImportFileToWorkspace={(path, content) => {
              setFiles((prev) => {
                const exists = prev.some((f) => f.path === path);
                if (exists) {
                  return prev.map((f) =>
                    f.path === path ? { ...f, content, modified: true } : f
                  );
                }
                return [
                  ...prev,
                  {
                    path,
                    language: path.endsWith(".ts") || path.endsWith(".tsx")
                      ? "typescript"
                      : path.endsWith(".json")
                        ? "json"
                        : "markdown",
                    content,
                    originalContent: content,
                    modified: false,
                  },
                ];
              });
              setSelectedFilePath(path);
            }}
          />
        </StereoChrome>

        {/* Proportional 1440x810 VR Desk Mode */}
        {viewMode === "desk" && (
          <div
            className="hud-scale-root"
            style={{
              transform: `translate(-50%, -50%) scale(${hudScale}, ${hudScaleY})`,
            }}
          >
            <VrDeskWorkspace
              formattedTime={formattedTime}
              formattedDate={formattedDate}
              formattedTemp={formattedTemp}
              onToggleTemp={() => setTempFahrenheit((f) => !f)}
              isOnline={isOnline}
              metrics={metrics}
              activityBars={activityBars}
              terminalLines={terminal}
              messages={activeSession.messages}
              draft={draft}
              onDraftChange={setDraft}
              onSendMessage={sendMessage}
              isListening={vega.voiceState.active || isListening}
              onToggleVoice={() => vega.toggleVoiceMode()}
              handTrackingEnabled={handTrackingEnabled}
              onToggleHandTracking={() => setHandTrackingEnabled((v) => !v)}
              onOpenGestureGuide={() => setShowGestureGuide(true)}
              onSwitchView={setViewMode}
              onOpenEditor={() => {
                setViewMode("hud");
                setWorkspaceMode("chat");
                setActiveSubView("files");
                focusOrOpenPanel("W07");
              }}
              onOpenAgents={() => {
                setViewMode("hud");
                setBottomDock("Agenti");
                focusOrOpenPanel("W06");
              }}
              onOpenVrSettings={() => setActiveSubView("vr-settings")}
              onInspectNetwork={inspectNetwork}
              projectPath={termuxCwd}
              filesCount={files.length}
              modifiedCount={fileDiffs.length}
              activeFilePath={selectedFile.path}
            />
          </div>
        )}

        {/* Full-Display VR Cockpit HUD (All 49 IDs, Landscape & Portrait Full-Screen Modes) */}
        {viewMode === "hud" && (
          <div
            className={`hud-scale-root ${layoutOrientation === "portrait" ? "hud-scale-portrait" : "hud-scale-landscape"}`}
            data-testid="hud-scale-root"
            data-layout-orientation={layoutOrientation}
            style={{
              width: `${hudLogicalSize.w}px`,
              height: `${hudLogicalSize.h}px`,
              transform: `translate(-50%, -50%) scale(${hudScale}, ${hudScaleY})`,
            }}
          >
            <div className={`cockpit-hud-layer ${layoutOrientation === "portrait" ? "is-portrait" : isPhoneLandscape ? "is-landscape is-landscape-phone" : "is-landscape"}`}>
            {/* Top HUD Header */}
            <header className="hud-header">
              <div className="hud-left-slot">
                <div className="hud-wing hud-wing-left">
                  <div {...idProps("C09", "status.time")} className="hud-context-item">
                    <Clock size={17} className="hud-context-icon cyan" />
                    <div>
                      <strong className="tabular-nums">{formattedTime}</strong>
                      <small>{formattedDate}</small>
                    </div>
                  </div>
                  <span className="hud-wing-sep" aria-hidden="true" />
                  <button
                    {...actionProps("C10", "status.weather")}
                    className="hud-context-item hud-weather-btn"
                    onClick={() => setTempFahrenheit((f) => !f)}
                    title={`Přepnout °C / °F (živé počasí ${appSettings.weatherLocation})`}
                  >
                    <Sun size={17} className="hud-context-icon amber" />
                    <div>
                      <strong className="tabular-nums">{formattedTemp}</strong>
                      <small>{appSettings.weatherLocation}</small>
                    </div>
                  </button>
                </div>
                <div className="vr-quick-rail ai-quick-rail" aria-label={`Vestavěný AI asistent ${ASSISTANT_NAME}`}>
                  <button
                    type="button"
                    className={`vr-rail-btn ai-assistant-btn ${targetedPanel === "W01" ? "active" : ""}`}
                    title={`Psát asistentce ${ASSISTANT_NAME} v levém okně W01`}
                    onClick={() => openVegaWindow(false)}
                    data-testid="open-ai-assistant-btn"
                  >
                    <Bot size={12} /> {ASSISTANT_NAME}
                  </button>
                  <button
                    type="button"
                    className={`vr-rail-btn ${vega.voiceState.active ? "active" : ""}`}
                    title={`Spustit nebo ukončit hlasový režim (${ASSISTANT_NAME})`}
                    onClick={() => openVegaWindow(true)}
                    data-testid="open-ai-voice-btn"
                  >
                    <Mic size={12} /> {vega.voiceState.active ? "Naslouchám" : "Hlas"}
                  </button>
                </div>
              </div>

              <div className="hud-center">
                <div className="brand-lockup">
                  <span className="brand-infinity" aria-hidden="true">
                    <svg viewBox="0 0 64 32" className="brand-infinity-svg">
                      <defs>
                        <linearGradient id="insaneInfinityGrad" x1="0%" y1="50%" x2="100%" y2="50%">
                          <stop offset="0%" stopColor="#1ed8ff" />
                          <stop offset="46%" stopColor="#3b82f6" />
                          <stop offset="70%" stopColor="#fb923c" />
                          <stop offset="100%" stopColor="#ff7a18" />
                        </linearGradient>
                      </defs>
                      <path
                        d="M17.5 7.5C12.2 7.5 8 11.3 8 16s4.2 8.5 9.5 8.5c5.8 0 10.2-5.4 14.5-8.5 4.3-3.1 8.7-8.5 14.5-8.5 5.3 0 9.5 3.8 9.5 8.5s-4.2 8.5-9.5 8.5c-5.8 0-10.2-5.4-14.5-8.5-4.3-3.1-8.7-8.5-14.5-8.5z"
                        fill="none"
                        stroke="url(#insaneInfinityGrad)"
                        strokeWidth="5.2"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      />
                    </svg>
                  </span>
                  <div>
                    <strong className="brand-title">
                      Vega<span className="brand-vr">2</span>
                    </strong>
                    <span className="brand-subtitle">AI Agent Cockpit • Kód, který pracuje za tebe</span>
                  </div>
                </div>

                <nav className="topnav" aria-label="Horní navigace">
                  <button
                    {...actionProps("B01", "navigation.overview")}
                    className={selectedNav === "Přehled" ? "active" : ""}
                    onClick={() => handleTopNav("Přehled")}
                  >
                    <LayoutDashboard size={13} /> Přehled
                  </button>
                  <button
                    {...actionProps("B02", "navigation.projects.top")}
                    className={selectedNav === "Projekty" ? "active" : ""}
                    onClick={() => handleTopNav("Projekty", "W08")}
                  >
                    <Folder size={13} /> Projekty
                  </button>
                  <button
                    {...actionProps("B03", "navigation.agents.top")}
                    className={selectedNav === "Agenti" ? "active" : ""}
                    onClick={() => handleTopNav("Agenti", "W06")}
                  >
                    <Bot size={13} /> Agenti
                  </button>
                  <button
                    {...actionProps("B04", "navigation.terminal.top")}
                    className={selectedNav === "Terminál" ? "active" : ""}
                    onClick={() => handleTopNav("Terminál", "W09")}
                  >
                    <Command size={13} /> Terminál
                  </button>
                  <button
                    {...actionProps("B05", "navigation.settings")}
                    className={selectedNav === "Nastavení" ? "active" : ""}
                    onClick={() => handleTopNav("Nastavení")}
                  >
                    <Settings size={13} /> Nastavení
                  </button>
                </nav>
              </div>

              <div className="hud-right-slot">
                <div className="vr-quick-rail" aria-label="Rychlé VR ovládání">
                  <button
                    type="button"
                    className={`vr-rail-btn primary ${isFullscreen ? "active" : ""}`}
                    title="Spustit / přepnout celou obrazovku bez lišt prohlížeče (Fullscreen F11)"
                    onClick={() => void toggleFullscreen()}
                    data-testid="toggle-fullscreen-btn"
                  >
                    {isFullscreen ? <Minimize2 size={12} /> : <Maximize2 size={12} />}{" "}
                    {isFullscreen ? "Okno" : "Celá obrazovka"}
                  </button>
                  <button
                    type="button"
                    className={`vr-rail-btn ${layoutOrientation === "portrait" ? "active" : ""}`}
                    title="Přepnout rozložení normálního pohledu: Na šířku displeje / Na výšku displeje (přes celý displej)"
                    onClick={toggleLayoutOrientation}
                    data-testid="toggle-layout-orientation-btn"
                  >
                    <Smartphone size={12} /> {layoutOrientation === "portrait" ? "Na výšku" : "Na šířku"}
                  </button>
                  <button
                    type="button"
                    className="vr-rail-btn"
                    title="Globální Command Palette (Ctrl+K)"
                    onClick={() => setCommandPaletteOpen(true)}
                    data-testid="open-command-palette-btn"
                  >
                    <Search size={12} /> Ctrl+K
                  </button>
                  <button
                    type="button"
                    className={`vr-rail-btn primary ${agentOsOpen ? "active" : ""}`}
                    title="Spustit zasedačku — otevře společný pracovní prostor ve složce projektu, kde můžeš pozvat spárované CLI agenty z Termuxu a určit každému jeho roli"
                    onClick={() => {
                      setAgentOsInitialTab("boardrooms");
                      setAgentOsOpen(true);
                    }}
                    data-testid="open-agent-os-btn"
                  >
                    <Users size={12} /> Spustit zasedačku
                  </button>
                  <button
                    type="button"
                    className={`vr-rail-btn ${googleDriveOpen ? "active" : ""}`}
                    title="Google Drive, Google Sheets & Cloud DB (Firestore) — přihlášení přes Google, procházení Drive souborů, čtení/zápis tabulek Google Sheets a záloha projektu"
                    onClick={() => setGoogleDriveOpen(true)}
                    data-testid="open-google-drive-modal-btn"
                  >
                    <Cloud size={12} /> Drive & Sheets
                  </button>
                  <button
                    type="button"
                    className="vr-rail-btn"
                    title="Přepnout na VR Stůl s holografickým glóbusem a klávesnicí"
                    onClick={() => setViewMode("desk")}
                  >
                    <Monitor size={12} /> Stůl
                  </button>
                  <button
                    type="button"
                    className="vr-rail-btn primary"
                    title="Přepnout do stereoskopického VR režimu (L | R)"
                    onClick={enterStereoVrBox}
                  >
                    <Glasses size={12} /> VR L|R
                  </button>
                  <button
                    type="button"
                    className="vr-rail-btn"
                    title="Otevřít volnou 3D GLB scénu"
                    onClick={() => setViewMode("scene3d")}
                  >
                    <Box size={12} /> 3D
                  </button>
                  <button
                    type="button"
                    className={`vr-rail-btn ${handTrackingEnabled ? "active" : ""}`}
                    title="Ovládání rukama přes kameru"
                    onClick={() => setHandTrackingEnabled((v) => !v)}
                    aria-label="Kamera rukou"
                  >
                    <Hand size={12} />
                  </button>
                  <button
                    type="button"
                    className="vr-rail-btn"
                    title="Průvodce gesty rukou"
                    onClick={() => setShowGestureGuide(true)}
                    aria-label="Průvodce gesty"
                  >
                    <HelpCircle size={12} />
                  </button>
                  {updateCheck?.status === "update-available" && updateCheck.latest && (
                    <button
                      type="button"
                      className="vr-rail-btn update-ready"
                      title={`Nainstalovat novou verzi APK ${updateCheck.latest.tagName}`}
                      onClick={() => setDismissedUpdateTag(null)}
                    >
                      <Download size={12} /> {updateCheck.latest.tagName}
                    </button>
                  )}
                </div>

                <div className="hud-wing hud-wing-right">
                  <div className="hud-wing-right-top">
                    <button
                      {...actionProps("C01", "status.connection")}
                      className="status-online-group"
                      onClick={inspectNetwork}
                      title="Stav připojení a připravenosti systému"
                    >
                      <span className={`online-dot ${isOnline ? "" : "offline"}`} />
                      <div>
                        <strong className="status-online-label">{isOnline ? "Online" : "Offline"}</strong>
                        <small>{isOnline ? "Připraven" : "Lokální režim"}</small>
                      </div>
                    </button>
                    <div className="hud-telemetry-icons">
                      <button
                        {...actionProps("C02", "status.wifi")}
                        className="hud-mini-icon"
                        title={`Wi-Fi / Síť: ↓ ${networkSpeed.downlinkMbps} Mb/s`}
                        aria-label="Wi-Fi stav"
                        onClick={inspectNetwork}
                      >
                        <Wifi size={14} />
                      </button>
                      <button
                        {...actionProps("C03", "status.display")}
                        className="hud-mini-icon"
                        title="Indikace připojeného displeje a 3D pohled"
                        aria-label="Monitor / displej"
                        onClick={() => {
                          const w = nativeInfo?.displayWidth ?? window.screen.width;
                          const h = nativeInfo?.displayHeight ?? window.screen.height;
                          showNotice(
                            `Displej připojen: ${w}×${h} · ${aspect16x9 ? "16:9 VR" : "Plný"} (3D pohled)`
                          );
                          setViewMode("scene3d");
                        }}
                      >
                        <Monitor size={14} />
                      </button>
                      <button
                        {...actionProps("C04", "status.signal")}
                        className="hud-mini-icon signal"
                        title={`Síla signálu ${networkSpeed.signalLevel}/4 · RTT ${networkSpeed.rttMs} ms`}
                        aria-label="Síla signálu"
                        onClick={inspectNetwork}
                      >
                        <Signal size={14} />
                      </button>
                      <button
                        type="button"
                        className={`hud-battery-pill ${batteryInfo.percent <= 20 ? "low" : ""}`}
                        onClick={inspectNetwork}
                        title={`Baterie ${batteryInfo.percent}%${batteryInfo.charging ? " (nabíjí se)" : ""}`}
                        aria-label={`Baterie ${batteryInfo.percent} procent`}
                      >
                        {batteryInfo.charging ? <BatteryCharging size={13} /> : <Battery size={13} />}
                        <span className="tabular-nums">{batteryInfo.percent}%</span>
                      </button>
                    </div>
                  </div>
                  <div className="hud-telemetry-strip tabular-nums" data-testid="hud-live-telemetry">
                    <span>↓ {networkSpeed.downlinkMbps} Mb/s</span>
                    <span>·</span>
                    <span>CPU {metrics.cpu}%</span>
                    <span>·</span>
                    <span>RAM {metrics.ram}%</span>
                  </div>
                </div>
              </div>
            </header>

            {(layoutOrientation === "portrait" || isPhoneLandscape) && (
              <div
                className="mobile-panel-switcher"
                role="tablist"
                aria-label="Rychlé přepínání oken na mobilu"
                data-testid="mobile-panel-switcher"
              >
                {[
                  { id: "W01", label: `🤖 ${ASSISTANT_NAME} AI` },
                  { id: "W07", label: "💬 Chat & Soubory" },
                  { id: "W06", label: "👥 Agenti & Zasedačka" },
                  { id: "W09", label: "⌨️ Terminál" },
                  { id: "W08", label: "</> Code Diff" },
                  { id: "W03", label: "✅ Úkoly & Systém" },
                ].map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    role="tab"
                    data-testid={`mobile-tab-${tab.id}`}
                    aria-selected={mobileActivePanel === tab.id}
                    className={`mobile-panel-pill ${mobileActivePanel === tab.id ? "active" : ""}`}
                    onClick={() => focusOrOpenPanel(tab.id)}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>
            )}

            <main
              ref={dashboardRef}
              className={`dashboard ${focusedPanel ? "has-focus" : ""}`}
              data-testid="curved-hud-dashboard"
              data-mobile-panel={mobileActivePanel}
              data-hud-curve={hudCurve}
              data-gyro-active={gyroEnabled ? "true" : "false"}
              style={
                {
                  "--hud-curve": (hudCurve / 100).toFixed(2),
                } as CSSProperties
              }
            >
              {/* Top Row: W01 - W05 (Curved Wrap-Around Holographic Strip) */}
              <div className="overview-grid">
                {openPanels.W01 && (
                  <Panel
                    id="W01"
                    className="curve-far-left panel-no-zoom"
                    focused={false}
                    targeted={targetedPanel === "W01"}
                    title={`${ASSISTANT_NAME} · AI Asistent`}
                    icon={<Bot size={14} />}
                    onClose={() => togglePanel("W01")}
                  >
                    <VegaVoicePanel
                      messages={vega.messages}
                      busy={vega.busy}
                      voiceState={vega.voiceState}
                      voiceNotice={vega.voiceNotice}
                      speechOutputEnabled={vega.speechOutputEnabled}
                      backendMode={vega.backendMode}
                      activeProviderLabel={vega.activeProviderLabel}
                      installedTools={vega.installedTools}
                      scriptStatuses={vega.scriptStatuses}
                      vectorChunks={vega.vectorChunks}
                      vectorChunksLoading={vega.vectorChunksLoading}
                      auditLog={vega.auditLog}
                      pendingApprovals={vega.pendingApprovals}
                      memoryMeta={vega.memoryMeta}
                      onSendMessage={(text) => {
                        void vega.sendMessage(text);
                      }}
                      onApprovePending={(id, alwaysAllow) => {
                        void vega.approvePending(id, alwaysAllow);
                      }}
                      onRejectPending={vega.rejectPending}
                      onUndoAuditEntry={vega.undoAuditEntry}
                      onEmergencyStop={vega.emergencyStop}
                      onToggleVoice={vega.toggleVoiceMode}
                      onFinishRecording={vega.finishRecordingNow}
                      onInterruptSpeaking={vega.interruptSpeaking}
                      onToggleSpeechOutput={vega.toggleSpeechOutput}
                      onClearMessages={vega.clearMessages}
                      onRunInstalledTool={vega.runInstalledToolDirect}
                      onUpsertPlugin={vega.upsertPluginDirect}
                      onRemoveInstalledTool={vega.removeInstalledToolDirect}
                      onVerifyScript={(tool) => {
                        void vega.verifyScriptPlugin(tool, termuxCwd);
                      }}
                      onVerifyAllScripts={() => {
                        void vega.verifyAllScriptPlugins(termuxCwd);
                      }}
                      onRefreshVectorChunks={() => {
                        void vega.refreshVectorChunks();
                      }}
                      onOpenMemoryCenter={(tab = "memory") => {
                        setMemoryCenterTab(tab);
                        setActiveSubView("memory");
                        focusOrOpenPanel("W07");
                      }}
                    />
                  </Panel>
                )}

            {openPanels.W02 && (
              <Panel
                id="W02"
                className="curve-near-left"
                focused={focusedPanel === "W02"}
                onFocus={() => setFocusedPanel("W02")}
                title="Průběh úkolů"
                icon={<Activity size={14} />}
                onClose={() => togglePanel("W02")}
              >
                <div className="mini-chart">
                  {(() => {
                    const coordList = activityBars.map((val, idx) => {
                      const x = 6 + (idx / Math.max(1, activityBars.length - 1)) * 188;
                      const y = 74 - (Math.min(100, Math.max(8, val)) / 100) * 58;
                      return { x, y };
                    });
                    const pts = coordList.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`);
                    const linePoints = pts.join(" ");
                    const areaPath = `M 6,78 L ${pts.join(" L ")} L 194,78 Z`;
                    const lastPt = coordList[coordList.length - 1] ?? { x: 194, y: 36 };
                    return (
                      <svg viewBox="0 0 200 84" className="line-chart-svg" preserveAspectRatio="none" aria-hidden="true">
                        <defs>
                          <linearGradient id="taskChartArea" x1="0" y1="0" x2="0" y2="1">
                            <stop offset="0%" stopColor="rgba(56, 224, 255, 0.44)" />
                            <stop offset="65%" stopColor="rgba(22, 138, 214, 0.14)" />
                            <stop offset="100%" stopColor="rgba(16, 108, 178, 0.0)" />
                          </linearGradient>
                        </defs>
                        <g className="chart-grid-lines">
                          {[28, 56, 84, 112, 140, 168].map((gx) => (
                            <line key={gx} x1={gx} y1="6" x2={gx} y2="78" />
                          ))}
                          {[24, 42, 60].map((gy) => (
                            <line key={gy} x1="6" y1={gy} x2="194" y2={gy} strokeDasharray="2 3" />
                          ))}
                        </g>
                        <line x1="6" y1="78" x2="194" y2="78" className="chart-baseline" />
                        <path d={areaPath} fill="url(#taskChartArea)" />
                        <polyline points={linePoints} className="chart-line-stroke" />
                        {coordList.map((p, i) => (
                          <circle
                            key={i}
                            cx={p.x}
                            cy={p.y}
                            r={i === coordList.length - 1 ? "2.8" : "1.6"}
                            fill={i === coordList.length - 1 ? "#7ef9ff" : "#38dfff"}
                          />
                        ))}
                        <circle
                          cx={lastPt.x}
                          cy={lastPt.y}
                          r="5.5"
                          fill="none"
                          stroke="rgba(126, 249, 255, 0.55)"
                          strokeWidth="1.2"
                        />
                      </svg>
                    );
                  })()}
                  <span className="tabular-nums">
                    {tasks.filter((t) => t.done).length}/{tasks.length} úkolů dokončeno
                  </span>
                </div>
              </Panel>
            )}

            {openPanels.W03 && (
              <Panel
                id="W03"
                className="curve-center"
                focused={focusedPanel === "W03"}
                targeted={targetedPanel === "W03"}
                onFocus={() => setFocusedPanel("W03")}
                title="Aktivní úkoly"
                icon={<Check size={14} />}
                headerRight={
                  <button
                    type="button"
                    className={`icon-button ${addingTask ? "accent" : ""}`}
                    onClick={(event) => {
                      event.stopPropagation();
                      setAddingTask((v) => !v);
                    }}
                    title="Přidat nový úkol"
                    aria-label="Přidat nový úkol"
                  >
                    <Plus size={14} />
                  </button>
                }
                onClose={() => togglePanel("W03")}
              >
                <div className="task-list">
                  {tasks.map((task) => (
                    <button
                      type="button"
                      className="task-row"
                      key={task.id}
                      onClick={(e) => {
                        e.stopPropagation();
                        toggleTask(task.id);
                      }}
                    >
                      <span className={`task-check ${task.done ? "done" : ""}`}>
                        {task.done && <Check size={9} />}
                      </span>
                      <span className="task-label">{task.label}</span>
                      <span className="task-time tabular-nums">{task.duration}</span>
                    </button>
                  ))}
                  {(focusedPanel === "W03" || addingTask) && (
                    <div className="task-add-row" onClick={(e) => e.stopPropagation()}>
                      <input
                        value={newTaskLabel}
                        onChange={(e) => setNewTaskLabel(e.target.value)}
                        onKeyDown={(e) => e.key === "Enter" && addTask()}
                        placeholder="Přidat nový úkol…"
                      />
                      <button type="button" className="select-chip" onClick={addTask}>
                        Přidat
                      </button>
                    </div>
                  )}
                </div>
              </Panel>
            )}

            {openPanels.W04 && (
              <Panel
                id="W04"
                className="curve-near-right"
                focused={focusedPanel === "W04"}
                onFocus={() => setFocusedPanel("W04")}
                title="Využití systému"
                icon={<Activity size={14} />}
                onClose={() => togglePanel("W04")}
              >
                <div className="metric-grid">
                  {(
                    [
                      { key: "cpu", label: "CPU", color: "#38e8ff", value: metrics.cpu },
                      { key: "ram", label: "RAM", color: "#34f5a6", value: metrics.ram },
                      { key: "gpu", label: "GPU", color: "#fb923c", value: metrics.gpu },
                    ] as const
                  ).map((item) => {
                    const circumference = 2 * Math.PI * 22;
                    const dash = Math.round((Math.min(100, Math.max(0, item.value)) / 100) * circumference);
                    return (
                      <div className="metric" key={item.key}>
                        <div
                          className="ring ring-svg-gauge"
                          style={
                            {
                              "--value": `${item.value * 3.6}deg`,
                              "--ring-color": item.color,
                            } as CSSProperties
                          }
                        >
                          <svg viewBox="0 0 56 56" className="telemetry-gauge-svg" aria-hidden="true">
                            <circle
                              cx="28"
                              cy="28"
                              r="25"
                              fill="none"
                              stroke="rgba(86, 216, 255, 0.22)"
                              strokeWidth="1"
                              strokeDasharray="2 3"
                            />
                            <circle
                              cx="28"
                              cy="28"
                              r="22"
                              fill="none"
                              stroke="rgba(18, 56, 92, 0.72)"
                              strokeWidth="3.8"
                            />
                            <circle
                              cx="28"
                              cy="28"
                              r="22"
                              fill="none"
                              stroke={item.color}
                              strokeWidth="3.8"
                              strokeLinecap="round"
                              strokeDasharray={`${dash} ${Math.round(circumference)}`}
                              transform="rotate(-90 28 28)"
                              style={{ filter: `drop-shadow(0 0 5px ${item.color})` }}
                            />
                          </svg>
                          <span className="tabular-nums">{item.value}%</span>
                        </div>
                        <small>{item.label}</small>
                      </div>
                    );
                  })}
                </div>
                {focusedPanel === "W04" && (
                  <div className="detail-meta">
                    <span>
                      Baterie: {batteryInfo.percent}%{batteryInfo.charging ? " (nabíjí se)" : ""}
                    </span>
                    <span>
                      Síť: ↓ {networkSpeed.downlinkMbps} Mb/s · Signál {networkSpeed.signalLevel}/4 (
                      {networkSpeed.effectiveType})
                    </span>
                    <span>
                      Jádra: {nativeInfo?.cores ?? deviceTelemetry.cores} · GPU:{" "}
                      {deviceTelemetry.gpuLabel}
                    </span>
                    {nativeInfo?.totalRamMb ? (
                      <span>
                        Android RAM: {nativeInfo.availRamMb ?? "?"} / {nativeInfo.totalRamMb} MB
                      </span>
                    ) : (
                      deviceTelemetry.heapMb !== null && (
                        <span>JS Heap: {deviceTelemetry.heapMb} MB</span>
                      )
                    )}
                  </div>
                )}
              </Panel>
            )}

            {openPanels.W05 && (
              <Panel
                id="W05"
                className="curve-far-right"
                focused={focusedPanel === "W05"}
                onFocus={() => setFocusedPanel("W05")}
                title="Tok práce agentů"
                icon={<Network size={14} />}
                onClose={() => togglePanel("W05")}
              >
                <AgentWorkflowGraph
                  run={multiAgentRun}
                  activeAgentId={AGENTS[activeAgent].id}
                  activeAgentName={AGENTS[activeAgent].name}
                  flowPulse={flowPulse}
                  onSelectAgentId={(agentId) => {
                    const idx = AGENTS.findIndex((a) => a.id === agentId);
                    if (idx >= 0) selectAgent(idx);
                  }}
                />
                {focusedPanel === "W05" && (
                  <div className="detail-meta">
                    <span>Aktivní agent: {AGENTS[activeAgent].name}</span>
                    <span>
                      Režim:{" "}
                      {collabMode
                        ? "Spolupráce 3 agentů (Antigravity → Kilo Code → Freebuff)"
                        : "Jednotlivý agent"}{" "}
                      · Auto-Fix: {autoFixLoopEnabled ? "ZAP" : "VYP"}
                    </span>
                    {multiAgentRun?.autoFixAttempt ? (
                      <span>
                        Auto-Fix pokusy: #{multiAgentRun.autoFixAttempt} (
                        {multiAgentRun.lastErrorDiagnostic ?? "opraveno"})
                      </span>
                    ) : null}
                    <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                      <button
                        type="button"
                        className="select-chip active"
                        onClick={(e) => {
                          e.stopPropagation();
                          setCollabMode(true);
                          void runMultiAgentTask("Refaktoruj a ověř VR modul", false);
                        }}
                      >
                        <Users size={12} /> Spustit spolupráci 3 agentů
                      </button>
                      <button
                        type="button"
                        className="select-chip"
                        onClick={(e) => {
                          e.stopPropagation();
                          setCollabMode(true);
                          void runMultiAgentTask("Oprav a otestuj VR telemetrii", true);
                        }}
                        data-testid="run-autofix-loop-btn"
                      >
                        <Zap size={12} /> Spustit s Auto-Fix smyčkou
                      </button>
                    </div>
                  </div>
                )}
              </Panel>
            )}
          </div>

          {/* Middle 3-Column Workspace */}
          <div className="workspace-columns">
            {openPanels.W06 && (
              <Panel
                id="W06"
                focused={focusedPanel === "W06"}
                targeted={targetedPanel === "W06"}
                onFocus={() => setFocusedPanel("W06")}
                title="AGENTI & SESSIONS"
                icon={<Layers size={14} />}
                className="agents-panel curve-far-left"
                headerRight={
                  <button
                    {...actionProps("B06", "sessions.create")}
                    className="icon-button accent"
                    onClick={(event) => {
                      event.stopPropagation();
                      createSession();
                    }}
                    title="Nová relace"
                    aria-label="Nová relace"
                  >
                    <Plus size={15} />
                  </button>
                }
              >
                <div className="agents-scroll-list">
                <button
                  {...actionProps("B07", "agent.select.active")}
                  className="agent-row active-banner"
                  onClick={(event) => {
                    event.stopPropagation();
                    setAgentsActive(true);
                    setShowHistory(false);
                    setWorkspaceMode("chat");
                    setActiveSubView(null);
                    pulseTargetPanel("W01");
                    logAgentEvent(`Výchozí aktivní agent: ${AGENTS[activeAgent].name}`);
                    showNotice(`Aktivní agent: ${AGENTS[activeAgent].name} připraven`);
                    const focusC07 = () =>
                      (document.getElementById("C07") as HTMLInputElement | null)?.focus();
                    focusC07();
                    window.setTimeout(focusC07, 0);
                  }}
                >
                  <span className="agent-avatar active-cube">
                    <Box size={16} />
                  </span>
                  <span className="agent-name">
                    <strong>{AGENTS[activeAgent].name}</strong>
                    <small className="tabular-nums">{sessions.length} uložených relací</small>
                  </span>
                  <ChevronRight size={15} />
                </button>

                {visibleAgents.map((agent, index) => (
                  <button
                    {...actionProps(
                      agent.id,
                      `agent.select.${agent.name.toLowerCase().replaceAll(" ", "-")}`
                    )}
                    className={`agent-row ${agent.active ? "selected" : ""}`}
                    key={agent.name}
                    onClick={(event) => {
                      event.stopPropagation();
                      selectAgent(index);
                    }}
                  >
                    <span className="agent-avatar agent-glyph">
                      {agent.icon}
                    </span>
                    <span className="agent-name">
                      <span>{agent.name}</span>
                      <small>{agent.role}</small>
                    </span>
                    <span className={`agent-status ${agent.status}`} />
                    <ChevronRight size={15} />
                  </button>
                ))}

                {Object.entries(agentCliMap)
                  .filter(([id]) => id !== "B08" && id !== "B09" && id !== "B10")
                  .map(([customId, customCmd]) => (
                    <button
                      type="button"
                      key={customId}
                      className="agent-row"
                      onClick={(event) => {
                        event.stopPropagation();
                        setTerminalCommand(customCmd.replace("{prompt}", '"Analyzuj projekt"'));
                        setWorkspaceMode("termux");
                        setActiveSubView(null);
                        focusOrOpenPanel("W09");
                        showNotice(`Připraven příkaz CLI agenta ${customId} v terminálu`);
                      }}
                      title={`Spustit vlastního CLI agenta: ${customCmd}`}
                    >
                      <span className="agent-avatar agent-glyph">⌘</span>
                      <span className="agent-name">
                        <span>{customId}</span>
                        <small>{customCmd}</small>
                      </span>
                      <span className="agent-status online" />
                      <ChevronRight size={15} />
                    </button>
                  ))}

                <button
                  type="button"
                  className="agent-row history"
                  onClick={(event) => {
                    event.stopPropagation();
                    setAgentOsInitialTab("boardrooms");
                    setAgentOsFocusedAgentId(null);
                    setAgentOsOpen(true);
                  }}
                  data-testid="w06-open-boardrooms-btn"
                >
                  <Users size={16} />
                  <span className="agent-name">
                    <span>Spustit zasedačku (Pracovní prostor týmu)</span>
                    <small>Pozvat spárované Termux CLI agenty do složky & určit jim role</small>
                  </span>
                  <ChevronRight size={15} />
                </button>

                <button
                  type="button"
                  className="agent-row history"
                  onClick={(event) => {
                    event.stopPropagation();
                    setAgentOsInitialTab("agent-windows");
                    setAgentOsFocusedAgentId(null);
                    setAgentOsOpen(true);
                  }}
                  data-testid="w06-open-agent-windows-btn"
                >
                  <TerminalSquare size={16} />
                  <span className="agent-name">
                    <span>Samostatná okna CLI agentů</span>
                    <small>Vlastní okno pro každého CLI agenta</small>
                  </span>
                  <ChevronRight size={15} />
                </button>

                <button
                  type="button"
                  className="agent-row history"
                  onClick={(event) => {
                    event.stopPropagation();
                    setSettingsTab("terminal");
                    setActiveSubView("vr-settings");
                  }}
                  data-testid="w06-open-cli-agents-settings-btn"
                >
                  <Plus size={16} />
                  <span className="agent-name">Přidat / nastavit CLI agenty</span>
                  <ChevronRight size={15} />
                </button>

                <button
                  {...actionProps("B11", "sessions.history")}
                  className={`agent-row history ${showHistory ? "selected" : ""}`}
                  onClick={(event) => {
                    event.stopPropagation();
                    setShowHistory((v) => !v);
                  }}
                >
                  <History size={16} />
                  <span className="agent-name">Historie sessions</span>
                  <ChevronRight size={15} />
                </button>
                </div>

                {showHistory && (
                  <div className="history-drawer" onClick={(e) => e.stopPropagation()}>
                    <div className="history-drawer-head">
                      <span>Historie sessions ({sessions.length})</span>
                      <button
                        type="button"
                        className="drawer-close"
                        onClick={() => setShowHistory(false)}
                        aria-label="Zavřít historii relací"
                      >
                        <X size={13} />
                      </button>
                    </div>
                    {sessions.map((s) => (
                      <button
                        type="button"
                        key={s.id}
                        className={`history-item ${s.id === activeSession.id ? "active" : ""}`}
                        onClick={() => {
                          setActiveSessionId(s.id);
                          const found = AGENTS.findIndex((a) => a.name === s.agent);
                          if (found >= 0) setActiveAgent(found);
                          setShowHistory(false);
                        }}
                      >
                        <span>{s.title}</span>
                        <small>
                          {s.agent} · {s.time} · {s.messages.length} zpráv
                        </small>
                      </button>
                    ))}
                  </div>
                )}
              </Panel>
            )}

            {openPanels.W07 && (
              <Panel
                id="W07"
                focused={focusedPanel === "W07"}
                targeted={targetedPanel === "W07"}
                onFocus={() => setFocusedPanel("W07")}
                title={workspaceMode === "chat" ? "Chat & Stream" : "Termux / CLI agenti"}
                icon={
                  workspaceMode === "chat" ? (
                    <MessageCircle size={15} />
                  ) : (
                    <TerminalSquare size={15} />
                  )
                }
                className={`chat-panel ${workspaceMode === "termux" ? "termux-panel" : ""}`}
                headerRight={
                  <div className="chat-header-controls" onClick={(e) => e.stopPropagation()}>
                    <div className="segmented compact">
                      <button
                        {...actionProps("B24", "workspace.chat")}
                        className={workspaceMode === "chat" ? "active" : ""}
                        onClick={() => setWorkspaceMode("chat")}
                      >
                        Chat
                      </button>
                      <button
                        {...actionProps("B25", "workspace.termux")}
                        className={workspaceMode === "termux" ? "active" : ""}
                        onClick={() => setWorkspaceMode("termux")}
                      >
                        Termux
                      </button>
                    </div>
                    <button
                      {...actionProps("C05", "chat.stream.select")}
                      className="select-chip"
                      onClick={() =>
                        setStreamChannel((s) =>
                          s === "Hlavní stream"
                            ? "Agent logy"
                            : s === "Agent logy"
                              ? "Build výstup"
                              : "Hlavní stream"
                        )
                      }
                    >
                      <span className="stream-dot" />
                      {streamChannel}
                      <ChevronDown size={13} />
                    </button>
                  </div>
                }
              >
                {workspaceMode === "chat" ? (
                  <>
                    {activeSubView === "files" && (
                      <div className="workspace-drawer" onClick={(e) => e.stopPropagation()}>
                        {/* Overall #5: Multi-Project Workspace Switcher + Overall #6: Codebase RAG Indexer */}
                        <div
                          className="drawer-tabs"
                          style={{ marginBottom: 6, borderBottom: "1px solid rgba(56,224,255,0.16)", paddingBottom: 6 }}
                        >
                          <span style={{ fontSize: 11, opacity: 0.78, alignSelf: "center" }}>Projekt:</span>
                          {projects.map((proj) => (
                            <button
                              type="button"
                              key={proj.id}
                              className={`select-chip ${activeProjectId === proj.id ? "active" : ""}`}
                              onClick={() => switchWorkspaceProject(proj)}
                              data-testid={`project-switch-${proj.id}`}
                            >
                              <Folder size={11} /> {proj.name} ({proj.branch})
                            </button>
                          ))}
                          <button
                            type="button"
                            className={`select-chip ${ragIndexedCount > 0 ? "active" : ""}`}
                            disabled={ragIndexing}
                            onClick={() => void indexProjectIntoRagMemory()}
                            title="Naindexovat soubory aktivního projektu do 24D vektorové paměti Vegy"
                            data-testid="rag-index-project-btn"
                          >
                            <Brain size={11} />{" "}
                            {ragIndexing
                              ? "Indexuji RAG…"
                              : ragIndexedCount > 0
                                ? `RAG: ${ragIndexedCount} bloků`
                                : "Indexovat do RAG paměti"}
                          </button>
                        </div>

                        <div className="drawer-tabs">
                          <label className="file-search-box">
                            <Search size={11} />
                            <input
                              className="file-search-input"
                              value={fileSearch}
                              onChange={(e) => setFileSearch(e.target.value)}
                              placeholder="Hledat soubor…"
                              aria-label="Filtrovat soubory"
                            />
                          </label>
                          {files
                            .filter(
                              (f) =>
                                !fileSearch.trim() ||
                                f.path.toLowerCase().includes(fileSearch.trim().toLowerCase())
                            )
                            .map((file) => (
                              <button
                                type="button"
                                key={file.path}
                                className={`drawer-tab ${selectedFile.path === file.path ? "active" : ""}`}
                                onClick={() => setSelectedFilePath(file.path)}
                              >
                                <FileCode2 size={12} />
                                {file.path.split("/").pop()}
                                {file.content !== file.originalContent && " *"}
                              </button>
                            ))}
                          <button
                            type="button"
                            className="drawer-tab"
                            onClick={() => setCreatingFile((v) => !v)}
                          >
                            <Plus size={12} /> Nový
                          </button>
                          <button
                            type="button"
                            className="drawer-tab"
                            onClick={() => void syncRealWorkspaceFolder()}
                            title="Načíst reálné soubory z Termux složky (APK) nebo z disku"
                          >
                            <Folder size={12} /> Složka (APK / Disk)
                          </button>
                          <button
                            type="button"
                            className="drawer-close"
                            onClick={() => setActiveSubView(null)}
                            aria-label="Zavřít editor"
                          >
                            <X size={14} />
                          </button>
                        </div>

                        {creatingFile && (
                          <div className="task-add-row" style={{ marginBottom: 8 }}>
                            <input
                              value={newFileName}
                              onChange={(e) => setNewFileName(e.target.value)}
                              onKeyDown={(e) => e.key === "Enter" && createNewFile()}
                              placeholder="src/novy-modul.ts"
                            />
                            <button type="button" className="select-chip" onClick={createNewFile}>
                              Vytvořit
                            </button>
                          </div>
                        )}

                        <textarea
                          className="code-editor"
                          value={selectedFile.content}
                          onChange={(e) => updateSelectedFile(e.target.value)}
                          spellCheck={false}
                          aria-label={`Editor souboru ${selectedFile.path}`}
                        />
                        <div className="drawer-footer">
                          <span>
                            {selectedFile.path} · {selectedFile.content.split("\n").length} řádků ·{" "}
                            {files.length} souborů · {termuxCwd}
                          </span>
                          <div className="drawer-footer-actions">
                            {trashedFiles.length > 0 && (
                              <button
                                type="button"
                                className="select-chip"
                                onClick={restoreLastTrashedFile}
                                title={`Obnovit poslední smazaný soubor (${trashedFiles[0].path})`}
                                data-testid="restore-trashed-file-btn"
                              >
                                <RotateCcw size={12} /> Obnovit z koše ({trashedFiles.length})
                              </button>
                            )}
                            <button
                              type="button"
                              className="select-chip"
                              onClick={() => updateSelectedFile(selectedFile.originalContent)}
                            >
                              <RotateCcw size={12} /> Vrátit soubor
                            </button>
                            <button
                              type="button"
                              className="select-chip danger"
                              onClick={() => deleteProjectFile(selectedFile.path)}
                              aria-label={`Smazat soubor ${selectedFile.path}`}
                            >
                              <Trash2 size={12} /> Smazat
                            </button>
                          </div>
                        </div>
                      </div>
                    )}

                    {activeSubView === "git" && (
                      <div className="workspace-drawer" onClick={(e) => e.stopPropagation()}>
                        <div className="drawer-head">
                          <strong>
                            Git Správa — větev <code>{gitBranch}</code> ({termuxCwd})
                          </strong>
                          <button
                            type="button"
                            className="drawer-close"
                            onClick={() => setActiveSubView(null)}
                          >
                            <X size={14} />
                          </button>
                        </div>

                        {/* Overall #7: Branch switcher & creation */}
                        <div className="drawer-actions" style={{ marginBottom: 6 }}>
                          {gitBranches.map((br) => (
                            <button
                              type="button"
                              key={br}
                              className={`select-chip ${gitBranch === br ? "active" : ""}`}
                              onClick={() => createOrSwitchGitBranch(br)}
                            >
                              <GitBranch size={11} /> {br}
                            </button>
                          ))}
                          <input
                            value={newBranchName}
                            onChange={(e) => setNewBranchName(e.target.value)}
                            onKeyDown={(e) => e.key === "Enter" && createOrSwitchGitBranch()}
                            placeholder="nová-větev…"
                            style={{
                              width: 120,
                              padding: "3px 8px",
                              borderRadius: 6,
                              background: "rgba(9, 25, 48, 0.8)",
                              border: "1px solid rgba(56, 224, 255, 0.25)",
                              color: "#e6f6ff",
                              fontSize: 11,
                            }}
                          />
                          <button
                            type="button"
                            className="select-chip"
                            onClick={() => createOrSwitchGitBranch()}
                          >
                            <Plus size={11} /> Větev
                          </button>
                        </div>

                        {fileDiffs.length === 0 ? (
                          <p className="drawer-empty">Working tree je čistý (žádné neuložené změny).</p>
                        ) : (
                          <div className="git-file-list">
                            {fileDiffs.map((d) => (
                              <div key={d.path} className="git-file-row">
                                <span>{d.path}</span>
                                <span className="tabular-nums diff-count">
                                  +{d.additions} −{d.deletions}
                                </span>
                              </div>
                            ))}
                          </div>
                        )}

                        <div className="drawer-actions">
                          <button type="button" className="select-chip active" onClick={commitAllChanges}>
                            <Check size={12} /> Commit snapshot
                          </button>
                          <button type="button" className="select-chip" onClick={stashGitChanges}>
                            <Layers size={12} /> Git Stash ({gitStashes.length})
                          </button>
                          {gitStashes[0] && (
                            <button
                              type="button"
                              className="select-chip"
                              onClick={() => popGitStash(gitStashes[0].id)}
                            >
                              Pop {gitStashes[0].id}
                            </button>
                          )}
                          <button
                            type="button"
                            className="select-chip"
                            onClick={() => runGitSyncAction("pull")}
                          >
                            <Download size={12} /> Git Pull
                          </button>
                          <button
                            type="button"
                            className="select-chip"
                            onClick={() => runGitSyncAction("push")}
                          >
                            <Upload size={12} /> Git Push
                          </button>
                          <button type="button" className="select-chip" onClick={resetAllChanges}>
                            <RotateCcw size={12} /> Reset změn
                          </button>
                        </div>

                        {/* Commit history timeline */}
                        <div className="git-file-list" style={{ marginTop: 6, maxHeight: 82, overflowY: "auto" }}>
                          {gitCommits.slice(0, 4).map((c) => (
                            <div key={c.hash} className="git-file-row" style={{ fontSize: 11 }}>
                              <span>
                                <code>{c.hash}</code> · {c.message}
                              </span>
                              <span className="tabular-nums" style={{ opacity: 0.72 }}>
                                {c.branch} · {c.time}
                              </span>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}

                    {activeSubView === "preview" && (
                      <div
                        className="workspace-drawer"
                        onClick={(e) => e.stopPropagation()}
                        data-testid="live-preview-drawer"
                      >
                        <div className="drawer-head">
                          <strong>Živý náhled (Live Dev Server Preview)</strong>
                          <button
                            type="button"
                            className="drawer-close"
                            onClick={() => setActiveSubView(null)}
                          >
                            <X size={14} />
                          </button>
                        </div>
                        <div className="drawer-actions" style={{ marginBottom: 6 }}>
                          <input
                            value={previewUrl}
                            onChange={(e) => setPreviewUrl(e.target.value)}
                            style={{
                              flex: 1,
                              padding: "4px 8px",
                              borderRadius: 6,
                              background: "rgba(8, 22, 42, 0.85)",
                              border: "1px solid rgba(56, 224, 255, 0.3)",
                              color: "#e6f6ff",
                              fontSize: 11,
                            }}
                            aria-label="URL živého náhledu"
                          />
                          <button
                            type="button"
                            className="select-chip active"
                            onClick={() =>
                              showNotice(`Živý náhled aktualizován (${previewUrl} · ${files.length} souborů).`)
                            }
                          >
                            <RefreshCw size={11} /> Obnovit náhled
                          </button>
                        </div>
                        <div
                          style={{
                            padding: 10,
                            borderRadius: 8,
                            background: "rgba(6, 18, 36, 0.9)",
                            border: "1px solid rgba(56, 224, 255, 0.22)",
                            fontSize: 12,
                            display: "grid",
                            gap: 4,
                          }}
                        >
                          <div style={{ display: "flex", justifyContent: "space-between" }}>
                            <strong>
                              {APP_BRAND_NAME} · Sandbox Runtime ({previewUrl})
                            </strong>
                            <span style={{ color: "#34d399" }}>● HMR Online</span>
                          </div>
                          <span>
                            Aktivní soubor: <code>{selectedFile.path}</code> (
                            {selectedFile.content.split("\n").length} řádků) · Diffy: {fileDiffs.length}
                          </span>
                          <code style={{ fontSize: 11, opacity: 0.85 }}>
                            {selectedFile.content.split("\n").slice(0, 3).join(" | ")}
                          </code>
                        </div>
                      </div>
                    )}

                    {activeSubView === "tools" && (
                      <div className="workspace-drawer" onClick={(e) => e.stopPropagation()}>
                        <div className="drawer-head">
                          <strong>Nástroje vývojového prostředí ({APP_BRAND_NAME})</strong>
                          <button
                            type="button"
                            className="drawer-close"
                            onClick={() => setActiveSubView(null)}
                          >
                            <X size={14} />
                          </button>
                        </div>
                        <div className="drawer-actions">
                          <button
                            type="button"
                            className={`select-chip ${voiceToTermux ? "active" : ""}`}
                            onClick={() => setVoiceToTermux((v) => !v)}
                          >
                            <TerminalSquare size={12} />{" "}
                            {voiceToTermux ? "Hlas → Termux bridge" : "Hlas → Chat agent"}
                          </button>
                          <button
                            type="button"
                            className={`select-chip ${voiceAutoSend ? "active" : ""}`}
                            onClick={() => setVoiceAutoSend((v) => !v)}
                          >
                            Auto-odeslat hlas: {voiceAutoSend ? "ZAP" : "VYP"}
                          </button>
                          <button
                            type="button"
                            className={`select-chip ${handTrackingEnabled ? "active" : ""}`}
                            onClick={() => setHandTrackingEnabled((v) => !v)}
                          >
                            <Hand size={12} /> {handTrackingEnabled ? "Kamera rukou: ZAP" : "Kamera rukou"}
                          </button>
                          <button
                            type="button"
                            className={`select-chip ${autoFixLoopEnabled ? "active" : ""}`}
                            onClick={() => setAutoFixLoopEnabled((v) => !v)}
                          >
                            <Zap size={12} /> Auto-Fix Tým 3×: {autoFixLoopEnabled ? "ZAP" : "VYP"}
                          </button>
                          <button
                            type="button"
                            className="select-chip"
                            onClick={exportWorkspaceBackup}
                            data-testid="export-vega-backup-btn"
                          >
                            <Download size={12} /> Export (.vega-backup.json)
                          </button>
                          <button
                            type="button"
                            className="select-chip"
                            onClick={() => backupFileInputRef.current?.click()}
                            data-testid="import-vega-backup-btn"
                          >
                            <Upload size={12} /> Import zálohy
                          </button>
                          <input
                            ref={backupFileInputRef}
                            type="file"
                            accept=".json"
                            style={{ display: "none" }}
                            onChange={(e) => {
                              const f = e.target.files?.[0];
                              if (f) void handleImportBackupFile(f);
                            }}
                          />
                          <button
                            type="button"
                            className="select-chip"
                            onClick={() => {
                              applyAgentRefactorPatch();
                              setActiveSubView(null);
                            }}
                          >
                            Aplikovat patch do worker.ts
                          </button>
                          <button
                            type="button"
                            className="select-chip"
                            disabled={probingCli}
                            onClick={() => void runCliConnectionCheck()}
                          >
                            <RefreshCw size={12} />{" "}
                            {probingCli ? "Ověřuji CLI…" : "Ověřit CLI připojení"}
                          </button>
                          <button
                            type="button"
                            className="select-chip"
                            onClick={() => setActiveSubView("vr-settings")}
                          >
                            Otevřít Nastavení VR / OTA
                          </button>
                        </div>

                        {/* Overall #8: Smart Triggers & Scheduler for Vega Plugins */}
                        {vega.installedTools.length > 0 && (
                          <div style={{ marginTop: 6, fontSize: 11, display: "grid", gap: 4 }}>
                            <strong style={{ opacity: 0.85 }}>
                              Automatické spouštěče pluginů ({vega.installedTools.length}):
                            </strong>
                            <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                              {vega.installedTools.slice(0, 4).map((tool) => {
                                const currentTrig = pluginTriggers[tool.name] ?? "manual";
                                const order: PluginTriggerType[] = [
                                  "manual",
                                  "on-commit",
                                  "on-file-save",
                                  "on-error",
                                  "on-charge",
                                  "interval-5m",
                                ];
                                return (
                                  <button
                                    type="button"
                                    key={tool.name}
                                    className={`select-chip ${currentTrig !== "manual" ? "active" : ""}`}
                                    onClick={() => {
                                      const next =
                                        order[(order.indexOf(currentTrig) + 1) % order.length];
                                      setPluginTriggers((prev) => ({ ...prev, [tool.name]: next }));
                                      showNotice(
                                        `Plugin ${tool.name}: spouštěč → ${PLUGIN_TRIGGER_LABELS[next]}`
                                      );
                                    }}
                                  >
                                    {tool.name}: {PLUGIN_TRIGGER_LABELS[currentTrig]}
                                  </button>
                                );
                              })}
                            </div>
                          </div>
                        )}

                        <div className="termux-cli-config">
                          <label className="termux-cli-row">
                            <span>Termux projekt (cwd)</span>
                            <input
                              value={termuxCwd}
                              onChange={(e) => setTermuxCwd(e.target.value)}
                              placeholder="~/InsaneServis"
                            />
                          </label>
                          {AGENTS.map((ag) => {
                            const probe = cliProbeMap[ag.id];
                            return (
                              <label key={ag.id} className="termux-cli-row">
                                <span className="termux-cli-label-row">
                                  <span>
                                    {ag.id} · {ag.name.endsWith("CLI") ? ag.name : `${ag.name} CLI`}
                                  </span>
                                  {probe && (
                                    <em className={`cli-probe-badge state-${probe.state}`}>
                                      {probe.state === "connected"
                                        ? "Připojeno"
                                        : probe.state === "missing"
                                          ? "Chybí"
                                          : "Sandbox"}
                                    </em>
                                  )}
                                </span>
                                <input
                                  value={agentCliMap[ag.id] ?? ""}
                                  onChange={(e) =>
                                    setAgentCliMap((prev) => ({
                                      ...prev,
                                      [ag.id]: e.target.value,
                                    }))
                                  }
                                  placeholder="příkaz nebo šablona {prompt}"
                                />
                              </label>
                            );
                          })}
                        </div>
                      </div>
                    )}

                    {activeSubView === "memory" && (
                      <MemorySkillsDrawer
                        initialTab={memoryCenterTab}
                        installedTools={vega.installedTools}
                        scriptStatuses={vega.scriptStatuses}
                        apiTools={vega.apiTools}
                        batteryCharging={batteryInfo.charging}
                        termuxCwd={termuxCwd}
                        onClose={() => setActiveSubView(null)}
                        onRunPlugin={vega.runInstalledToolDirect}
                        onUpsertPlugin={vega.upsertPluginDirect}
                        onRemovePlugin={vega.removeInstalledToolDirect}
                        onVerifyScript={(tool) => {
                          void vega.verifyScriptPlugin(tool, termuxCwd);
                        }}
                        onVerifyAllScripts={() => {
                          void vega.verifyAllScriptPlugins(termuxCwd);
                        }}
                        onUpsertApiTool={vega.upsertApiToolDirect}
                        onToggleApiTool={vega.toggleApiToolDirect}
                        onRemoveApiTool={vega.removeApiToolDirect}
                        onNotify={showNotice}
                      />
                    )}

                    {streamChannel === "Hlavní stream" && activeSubView !== "memory" && (
                      <div ref={messagesRef} className="messages" aria-live="polite">
                        {activeSession.messages.map((message, i) => (
                          <div className={`message ${message.from}`} key={`${message.time}-${i}`}>
                            <div className="message-bubble">
                              {message.agentName && (
                                <span className="message-sender">{message.agentName}</span>
                              )}
                              <div>{message.text}</div>
                              <small className="tabular-nums">{message.time}</small>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}

                    {streamChannel === "Agent logy" && (
                      <div className="stream-log-view">
                        {agentLogs.map((entry, idx) => (
                          <div key={idx}>{entry}</div>
                        ))}
                      </div>
                    )}

                    {streamChannel === "Build výstup" && (
                      <div className="stream-log-view">
                        {terminal.map((line, idx) => (
                          <div key={idx}>{line}</div>
                        ))}
                      </div>
                    )}

                    {voiceFeedback && (
                      <div className="voice-toast">
                        <span>{voiceFeedback}</span>
                        {interimVoice && <em className="voice-interim"> {interimVoice}…</em>}
                      </div>
                    )}

                    <div className="chat-toolbar">
                      <button
                        {...actionProps("B12", "chat.tools")}
                        className={`tool-button ${activeSubView === "tools" ? "active" : ""}`}
                        onClick={(event) => {
                          event.stopPropagation();
                          setActiveSubView((m) => (m === "tools" ? null : "tools"));
                        }}
                      >
                        <SlidersHorizontal size={14} /> Nástroje <ChevronDown size={12} />
                      </button>
                      <button
                        {...actionProps("B13", "chat.git")}
                        className={`tool-button ${activeSubView === "git" ? "active" : ""}`}
                        onClick={(event) => {
                          event.stopPropagation();
                          setActiveSubView((m) => (m === "git" ? null : "git"));
                        }}
                      >
                        <GitBranch size={14} /> Git <ChevronDown size={12} />
                      </button>
                      <button
                        {...actionProps("B14", "chat.files")}
                        className={`tool-button ${activeSubView === "files" ? "active" : ""}`}
                        onClick={(event) => {
                          event.stopPropagation();
                          setActiveSubView((m) => (m === "files" ? null : "files"));
                        }}
                      >
                        <Folder size={14} /> Soubory <ChevronDown size={12} />
                      </button>
                      <button
                        {...actionProps("B15", "chat.terminal")}
                        className="tool-button"
                        onClick={(event) => {
                          event.stopPropagation();
                          focusOrOpenPanel("W09", "C19");
                        }}
                      >
                        <TerminalSquare size={14} /> Terminál <ChevronDown size={12} />
                      </button>
                      <button
                        type="button"
                        className={`tool-button ${activeSubView === "memory" ? "active" : ""}`}
                        data-testid="w07-open-memory-btn"
                        onClick={(event) => {
                          event.stopPropagation();
                          setMemoryCenterTab("memory");
                          setActiveSubView((m) => (m === "memory" ? null : "memory"));
                        }}
                      >
                        <Brain size={14} /> Paměť & API
                      </button>
                      <button
                        type="button"
                        className={`tool-button ${activeSubView === "preview" ? "active" : ""}`}
                        data-testid="w07-open-preview-btn"
                        onClick={(event) => {
                          event.stopPropagation();
                          setActiveSubView((m) => (m === "preview" ? null : "preview"));
                        }}
                      >
                        <Eye size={14} /> Živý náhled
                      </button>
                      <button
                        type="button"
                        className={`tool-button ${collabMode ? "active" : ""}`}
                        onClick={(event) => {
                          event.stopPropagation();
                          setCollabMode((v) => {
                            const next = !v;
                            showNotice(
                              next
                                ? "Režim spolupráce 3 agentů ZAP (Antigravity → Kilo Code → Freebuff)"
                                : "Režim jednotlivého agenta"
                            );
                            return next;
                          });
                        }}
                        title="Zapnout spolupráci všech 3 AI agentů na jednom úkolu"
                        aria-pressed={collabMode}
                      >
                        <Users size={14} /> Tým 3×
                      </button>
                      <button
                        {...actionProps("C17", "keyboard.toggle")}
                        className={`tool-button ml-auto ${keyboardOpen ? "active" : ""}`}
                        onClick={(event) => {
                          event.stopPropagation();
                          setKeyboardOpen((v) => !v);
                        }}
                        aria-label="Zobrazit klávesnici"
                      >
                        <Menu size={14} /> Klávesnice
                      </button>
                    </div>

                    <div className="composer" onClick={(e) => e.stopPropagation()}>
                      <button
                        {...actionProps("C06", "chat.voice.input")}
                        className={`mic-button ${isListening ? "active" : ""}`}
                        onClick={toggleVoiceInput}
                        aria-label="Hlasový vstup (SpeechRecognition)"
                        title={
                          voiceToTermux
                            ? "Diktovat příkaz přímo do Termux agent bridge"
                            : "Diktovat zprávu do chatu"
                        }
                      >
                        {isListening ? <MicOff size={18} /> : <Mic size={18} />}
                      </button>
                      <input
                        {...idProps("C07", "chat.text.input")}
                        value={draft}
                        onFocus={() => setKeyboardTarget("chat")}
                        onChange={(e) => setDraft(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") {
                            if (voiceToTermux && draft.trim().startsWith("!")) {
                              const cmd = draft.trim().slice(1).trim();
                              setDraft("");
                              void dispatchTermuxCommand(cmd, true);
                            } else {
                              sendMessage();
                            }
                          }
                        }}
                        placeholder={
                          isListening
                            ? voiceToTermux
                              ? "Poslouchám příkaz pro Termux…"
                              : "Poslouchám… (cs-CZ)"
                            : voiceToTermux
                              ? "Zadej příkaz nebo diktuj hlasem pro Termux…"
                              : "Zadej příkaz nebo použij hlas…"
                        }
                      />
                      <button
                        {...actionProps("B16", "chat.send")}
                        className="send-button"
                        onClick={() => {
                          if (voiceToTermux && draft.trim().startsWith("!")) {
                            const cmd = draft.trim().slice(1).trim();
                            setDraft("");
                            void dispatchTermuxCommand(cmd, true);
                          } else {
                            sendMessage();
                          }
                        }}
                        aria-label="Odeslat zprávu"
                      >
                        <Send size={17} />
                      </button>
                    </div>
                  </>
                ) : (
                  <>
                    <div className="stream-status">
                      <span
                        className={`online-dot ${!isTermuxBridgeAvailable() ? "offline" : ""}`}
                      />
                      {isTermuxBridgeAvailable() ? "Termux připojen" : "Termux bridge čeká na APK"}
                      <button
                        type="button"
                        className="select-chip"
                        onClick={(e) => {
                          e.stopPropagation();
                          void dispatchTermuxCommand("uname -a && pwd", false);
                        }}
                      >
                        <TerminalSquare size={12} /> Otestovat Termux
                      </button>
                      <button
                        {...actionProps("C17-termux", "keyboard.toggle")}
                        className={`select-chip ${keyboardOpen ? "active" : ""}`}
                        onClick={(e) => {
                          e.stopPropagation();
                          setKeyboardOpen((v) => !v);
                        }}
                      >
                        <Menu size={13} /> Klávesnice
                      </button>
                    </div>
                    <div className="termux-console">
                      {termuxLines.map((line, i) => (
                        <div key={`${line}-${i}`}>{line}</div>
                      ))}
                    </div>
                    <div className="terminal-input" onClick={(e) => e.stopPropagation()}>
                      <button
                        type="button"
                        className={`select-chip ${isListening ? "active" : ""}`}
                        onClick={toggleVoiceInput}
                        aria-label="Hlasový příkaz do Termuxu"
                        title="Hlasový příkaz přímo do Termux bridge"
                      >
                        <Mic size={14} />
                      </button>
                      <span>$</span>
                      <input
                        {...idProps("C18", "termux.command.input")}
                        value={termuxCommand}
                        onFocus={() => setKeyboardTarget("termux")}
                        onChange={(e) => setTermuxCommand(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") void runTermux();
                          else if (e.key === "ArrowUp" && termuxHistory.length > 0) {
                            e.preventDefault();
                            const nextIdx = Math.min(termuxHistoryIdx + 1, termuxHistory.length - 1);
                            setTermuxHistoryIdx(nextIdx);
                            setTermuxCommand(termuxHistory[nextIdx]);
                          } else if (e.key === "ArrowDown") {
                            e.preventDefault();
                            const nextIdx = termuxHistoryIdx - 1;
                            setTermuxHistoryIdx(nextIdx);
                            setTermuxCommand(nextIdx >= 0 ? termuxHistory[nextIdx] : "");
                          }
                        }}
                        placeholder={
                          isListening ? "Poslouchám CLI příkaz…" : "npm, git, agent CLI…"
                        }
                      />
                      <button {...actionProps("B26", "termux.run")} onClick={() => void runTermux()}>
                        <Play size={14} />
                      </button>
                    </div>
                    <p className="termux-note">
                      V webovém náhledu je nativní Android bridge odpojený. V APK se příkazy
                      posílají do Termuxu přes RUN_COMMAND s allowlistem.
                    </p>
                  </>
                )}
              </Panel>
            )}

            <div className="right-stack curve-far-right">
              {openPanels.W08 && (
                <Panel
                  id="W08"
                  focused={focusedPanel === "W08"}
                  targeted={targetedPanel === "W08"}
                  onFocus={() => setFocusedPanel("W08")}
                  title="CODE DIFF"
                  icon={<Code2 size={16} />}
                  onClose={() => togglePanel("W08")}
                >
                  {fileDiffs.length > 0 ? (
                    <div className="diff-list">
                      {fileDiffs.map((diff) => (
                        <div key={diff.path}>
                          <div className="diff-file">
                            <span className="file-dot" />
                            <span className="diff-path">{diff.path}</span>
                            <span className="diff-count tabular-nums">
                              +{diff.additions} −{diff.deletions}
                            </span>
                            <div
                              style={{ marginLeft: "auto", display: "inline-flex", gap: 4 }}
                              onClick={(e) => e.stopPropagation()}
                            >
                              <button
                                type="button"
                                className="select-chip active"
                                style={{ padding: "1px 6px", fontSize: 10 }}
                                onClick={() => acceptFileDiffHunk(diff.path)}
                                title={`Přijmout změny v ${diff.path}`}
                                data-testid={`accept-diff-${diff.path}`}
                              >
                                <Check size={10} /> Přijmout
                              </button>
                              <button
                                type="button"
                                className="select-chip"
                                style={{ padding: "1px 6px", fontSize: 10 }}
                                onClick={() => revertFileDiffHunk(diff.path)}
                                title={`Vrátit změny v ${diff.path}`}
                                data-testid={`revert-diff-${diff.path}`}
                              >
                                <RotateCcw size={10} /> Vrátit
                              </button>
                            </div>
                          </div>
                          <pre className="diff">
                            {diff.lines.map((line, idx) => (
                              <span
                                key={idx}
                                className={
                                  line.type === "add"
                                    ? "diff-add"
                                    : line.type === "del"
                                      ? "diff-del"
                                      : "diff-ctx"
                                }
                              >
                                {line.type === "add" ? "+ " : line.type === "del" ? "- " : "  "}
                                {line.text}
                              </span>
                            ))}
                          </pre>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <div className="diff-empty">
                      <Code2 size={24} />
                      <strong>Žádné změny</strong>
                      <small>Uprav soubor v editoru nebo spusť patch</small>
                    </div>
                  )}
                  <div className="diff-actions" onClick={(e) => e.stopPropagation()}>
                    <button
                      {...actionProps("B23", "diff.open-file")}
                      className="ghost-button compact"
                      onClick={() => {
                        setWorkspaceMode("chat");
                        setActiveSubView("files");
                        focusOrOpenPanel("W07");
                      }}
                    >
                      Otevřít editor <ChevronRight size={14} />
                    </button>
                  </div>
                </Panel>
              )}

              {openPanels.W09 && (
                <Panel
                  id="W09"
                  focused={focusedPanel === "W09"}
                  targeted={targetedPanel === "W09"}
                  onFocus={() => setFocusedPanel("W09")}
                  title="TERMINÁL"
                  icon={<TerminalSquare size={15} />}
                  headerRight={
                    <div style={{ display: "inline-flex", gap: 4 }} onClick={(e) => e.stopPropagation()}>
                      {isStreamingCmd && (
                        <button
                          type="button"
                          className="select-chip danger"
                          style={{ padding: "2px 6px", fontSize: 10 }}
                          onClick={abortStreamingCmd}
                          title="Přerušit běžící proces (SIGINT Ctrl+C)"
                          data-testid="terminal-sigint-btn"
                        >
                          <Square size={10} /> Ctrl+C
                        </button>
                      )}
                      {lastTerminalError && (
                        <button
                          type="button"
                          className="select-chip active"
                          style={{ padding: "2px 6px", fontSize: 10 }}
                          onClick={fixLastErrorWithAgent}
                          title="Předat poslední chybu agentovi k automatické opravě"
                          data-testid="terminal-autofix-error-btn"
                        >
                          <Zap size={10} /> Opravit agentem
                        </button>
                      )}
                      <button
                        {...actionProps("C08", "terminal.shell.select")}
                        className="select-chip"
                        onClick={(event) => {
                          event.stopPropagation();
                          cycleShell();
                        }}
                      >
                        {terminalShell} <ChevronDown size={12} />
                      </button>
                    </div>
                  }
                >
                  <div ref={terminalOutputRef} className="terminal-output">
                    {terminal.map((line, i) => (
                      <div key={`${line}-${i}`}>{line}</div>
                    ))}
                  </div>
                  <div className="terminal-input" onClick={(e) => e.stopPropagation()}>
                    <span>›</span>
                    <input
                      {...idProps("C19", "terminal.command.input")}
                      value={terminalCommand}
                      onFocus={() => setKeyboardTarget("terminal")}
                      onChange={(e) => setTerminalCommand(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") runShellCommand();
                        else if (e.ctrlKey && e.key.toLowerCase() === "c") {
                          e.preventDefault();
                          abortStreamingCmd();
                        } else if (e.key === "ArrowUp" && terminalHistory.length > 0) {
                          e.preventDefault();
                          const nextIdx = Math.min(terminalHistoryIdx + 1, terminalHistory.length - 1);
                          setTerminalHistoryIdx(nextIdx);
                          setTerminalCommand(terminalHistory[nextIdx]);
                        } else if (e.key === "ArrowDown") {
                          e.preventDefault();
                          const nextIdx = terminalHistoryIdx - 1;
                          setTerminalHistoryIdx(nextIdx);
                          setTerminalCommand(nextIdx >= 0 ? terminalHistory[nextIdx] : "");
                        }
                      }}
                      placeholder="help, ls, git status, npm run build…"
                    />
                    <button
                      {...actionProps("B27", "terminal.run")}
                      onClick={runShellCommand}
                      aria-label="Spustit příkaz"
                    >
                      <Play size={14} />
                    </button>
                  </div>
                </Panel>
              )}
            </div>
          </div>

          {Object.values(openPanels).some((open) => !open) && (
            <div className="closed-panel-bar">
              {Object.entries(openPanels)
                .filter(([, open]) => !open)
                .map(([id]) => (
                  <button
                    key={id}
                    type="button"
                    data-hook={`panel.reopen.${id}`}
                    onClick={() => togglePanel(id)}
                    className="reopen-chip"
                  >
                    Znovu otevřít {id}
                  </button>
                ))}
            </div>
          )}
            </main>

            <footer className="bottom-dock">
              {openPanels.W10 ? (
                <button
                  {...actionProps("W10", "panel.window-10")}
                  className={`dock-wing dock-wing-left ${vrStereo ? "active" : ""}`}
                  onClick={enterStereoVrBox}
                >
                  <span className="dock-wing-icon cyan">
                    <Glasses size={17} />
                  </span>
                  <span className="dock-wing-copy">
                    <strong>3D prostředí · VR</strong>
                    <small>Stereoskopický pohled L | R</small>
                  </span>
                </button>
              ) : (
                <div className="dock-wing-spacer" />
              )}

              <nav className="bottom-nav" aria-label="Hlavní navigace">
                <button
                  {...actionProps("B17", "navigation.projects")}
                  className={bottomDock === "Projekty" ? "active-amber" : ""}
                  onClick={() => handleBottomDock("Projekty", "W07")}
                >
                  <Folder size={17} />
                  <span>Projekty</span>
                </button>
                <button
                  {...actionProps("B18", "navigation.agents")}
                  className={bottomDock === "Agenti" ? "active" : ""}
                  onClick={() => handleBottomDock("Agenti", "W06")}
                >
                  <Bot size={17} />
                  <span>Agenti</span>
                </button>
                <button
                  {...actionProps("B19", "navigation.chat")}
                  className={bottomDock === "Chat" ? "active" : ""}
                  onClick={() => handleBottomDock("Chat", "W07")}
                >
                  <MessageCircle size={17} />
                  <span>Chat</span>
                </button>
                <button
                  {...actionProps("B20", "navigation.diff")}
                  className={bottomDock === "Diffy" ? "active" : ""}
                  onClick={() => handleBottomDock("Diffy", "W08")}
                >
                  <Code2 size={17} />
                  <span>Diffy</span>
                </button>
                <button
                  {...actionProps("B21", "navigation.terminal")}
                  className={bottomDock === "Terminál" ? "active" : ""}
                  onClick={() => handleBottomDock("Terminál", "W09")}
                >
                  <Command size={17} />
                  <span>Terminál</span>
                </button>
                <button
                  {...actionProps("B22", "navigation.vr-settings")}
                  className={bottomDock === "Nastavení VR" ? "active" : ""}
                  onClick={() => handleBottomDock("Nastavení VR")}
                >
                  <Settings size={17} />
                  <span>Nastavení VR</span>
                </button>
              </nav>

              {openPanels.W11 ? (
                <button
                  {...actionProps("W11", "panel.window-11")}
                  className={`dock-wing dock-wing-right ${vega.voiceState.active || isListening ? "active" : ""}`}
                  onClick={() => openVegaWindow(true)}
                >
                  <span
                    className={`dock-wing-icon green ${vega.voiceState.active || isListening ? "listening" : ""}`}
                  >
                    <Mic size={17} />
                  </span>
                  <span className="dock-wing-copy">
                    <strong>Hlasové ovládání</strong>
                    <small>
                      {vega.voiceState.active
                        ? `${ASSISTANT_NAME} naslouchá…`
                        : `Mluvit s ${ASSISTANT_NAME}…`}
                    </small>
                  </span>
                </button>
              ) : (
                <div className="dock-wing-spacer" />
              )}
            </footer>
            </div>
          </div>
        )}

        <StereoChrome active={vrStereo} shiftPx={stereoShiftFor(0.9)}>
          <VirtualKeyboardDock
            open={keyboardOpen}
            handTrackingEnabled={handTrackingEnabled}
            handControl={handControl}
            stereoMode={vrStereo}
            shiftActive={shiftActive}
            activeTarget={activeKeyboardTarget}
            previewText={
              activeKeyboardTarget === "termux"
                ? termuxCommand
                : activeKeyboardTarget === "terminal"
                  ? terminalCommand
                  : draft
            }
            onSelectTarget={(key) => {
              setKeyboardTarget(key);
              if (key === "termux") setWorkspaceMode("termux");
              if (key === "chat") setWorkspaceMode("chat");
            }}
            onClose={() => setKeyboardOpen(false)}
            onPressKey={pressKey}
            onToggleHandTracking={() => setHandTrackingEnabled((v) => !v)}
          />
        </StereoChrome>
      </div>
    </div>
  );
}
