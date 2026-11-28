import { useEffect, useMemo, useRef, useState, type Dispatch, type KeyboardEvent, type SetStateAction } from "react";
import { motion, useReducedMotion } from "framer-motion";
import {
  Activity,
  Bot,
  Box,
  Check,
  Cloud,
  Code2,
  Cpu,
  FileCode2,
  Folder,
  Glasses,
  Globe,
  Hand,
  HelpCircle,
  Home as HomeIcon,
  LayoutDashboard,
  Lightbulb,
  Mic,
  MicOff,
  Monitor,
  Play,
  Plus,
  Send,
  Settings,
  Signal,
  Sun,
  TerminalSquare,
  Youtube,
} from "lucide-react";
import type { ChatMessage } from "@/lib/workspaceStore";
import { getHoloGlobeMotionSpec } from "@/lib/holoGlobeMotion";
import {
  appendWaveHistory,
  classifyLoadLevel,
  computeSystemLoad,
  stepSystemMetrics,
  type MetricChannel,
  type SystemMetrics,
} from "@/lib/systemMonitor";

type DeskAgent = {
  id: string;
  name: string;
  subtitle: string;
  accent: string;
  icon: "opencode" | "web" | "system" | "youtube" | "custom";
};

const DEFAULT_DESK_AGENTS: DeskAgent[] = [
  {
    id: "opencode",
    name: "OpenCode Agent",
    subtitle: "Vývoj a úpravy kódu",
    accent: "#38dfff",
    icon: "opencode",
  },
  {
    id: "websearch",
    name: "Web Search Agent",
    subtitle: "Hledání na webu",
    accent: "#22d3ee",
    icon: "web",
  },
  {
    id: "system",
    name: "System Agent",
    subtitle: "Správa PC a úloh",
    accent: "#60a5fa",
    icon: "system",
  },
  {
    id: "youtube",
    name: "YouTube Agent",
    subtitle: "Tvorba obsahu",
    accent: "#ef4444",
    icon: "youtube",
  },
];

const DESK_KEYBOARD_ROWS: string[][] = [
  ["1", "2", "3", "4", "5", "6", "7", "8", "9", "0", "-", "="],
  ["Q", "W", "E", "R", "T", "Z", "U", "I", "O", "P", "[", "]", "\\"],
  ["A", "S", "D", "F", "G", "H", "J", "K", "L", ";", "'", "↵"],
  ["⇧", "Y", "X", "C", "V", "B", "N", "M", ",", ".", "/", "⌫"],
];

export type VrDeskWorkspaceProps = {
  formattedTime: string;
  formattedDate: string;
  formattedTemp: string;
  onToggleTemp: () => void;
  isOnline: boolean;
  metrics: { cpu: number; ram: number; gpu: number };
  activityBars: number[];
  terminalLines: string[];
  messages: ChatMessage[];
  draft: string;
  onDraftChange: Dispatch<SetStateAction<string>>;
  onSendMessage: (override?: string) => void;
  isListening: boolean;
  onToggleVoice: () => void;
  handTrackingEnabled: boolean;
  onToggleHandTracking: () => void;
  onOpenGestureGuide: () => void;
  onSwitchView: (mode: "hud" | "desk" | "stereo" | "scene3d") => void;
  onOpenEditor: () => void;
  onOpenAgents: () => void;
  onOpenVrSettings: () => void;
  onInspectNetwork: () => void;
  projectPath?: string;
  filesCount?: number;
  modifiedCount?: number;
  activeFilePath?: string;
  onOpenCommandPalette?: () => void;
  onOpenLivePreview?: () => void;
};

export default function VrDeskWorkspace({
  formattedTime,
  formattedDate,
  formattedTemp,
  onToggleTemp,
  isOnline,
  metrics,
  activityBars,
  terminalLines,
  messages,
  draft,
  onDraftChange,
  onSendMessage,
  isListening,
  onToggleVoice,
  handTrackingEnabled,
  onToggleHandTracking,
  onOpenGestureGuide,
  onSwitchView,
  onOpenEditor,
  onOpenAgents,
  onOpenVrSettings,
  onInspectNetwork,
  projectPath = "~/VegaCore",
  filesCount = 4,
  modifiedCount = 0,
  activeFilePath,
  onOpenCommandPalette,
  onOpenLivePreview,
}: VrDeskWorkspaceProps) {
  const [sidebarActive, setSidebarActive] = useState("Domů");
  const [centerTile, setCenterTile] = useState("Editor");
  const [deskAgents, setDeskAgents] = useState<DeskAgent[]>(DEFAULT_DESK_AGENTS);
  const [selectedAgentId, setSelectedAgentId] = useState("opencode");
  const [creatingCustom, setCreatingCustom] = useState(false);
  const [customAgentName, setCustomAgentName] = useState("");
  const [shiftOn, setShiftOn] = useState(false);
  const [lastPressedKey, setLastPressedKey] = useState<string | null>(null);
  const [mousePulse, setMousePulse] = useState(false);
  const prefersReducedMotion = Boolean(useReducedMotion());
  const globeMotion = useMemo(
    () => getHoloGlobeMotionSpec(prefersReducedMotion),
    [prefersReducedMotion],
  );

  // Real-time system monitoring simulation state for .desk-bar-fill & waveform
  const [telemetry, setTelemetry] = useState<{
    metrics: SystemMetrics;
    spiking: Record<MetricChannel, boolean>;
    trend: Record<MetricChannel, "up" | "down" | "flat">;
    wave: number[];
  }>(() => ({
    metrics: {
      cpu: metrics.cpu,
      ram: Math.max(metrics.ram, 62),
      gpu: Math.max(metrics.gpu, 44),
    },
    spiking: { cpu: false, ram: false, gpu: false },
    trend: { cpu: "flat", ram: "flat", gpu: "flat" },
    wave: [
      ...activityBars.slice(-12),
      metrics.cpu,
      metrics.ram,
      metrics.gpu,
      46,
      52,
      48,
    ],
  }));

  const tickRef = useRef(0);
  const burstRef = useRef(0);

  useEffect(() => {
    const timer = window.setInterval(() => {
      tickRef.current += 1;
      const activeBurst = burstRef.current;
      burstRef.current = Math.max(0, activeBurst - 8);

      setTelemetry((prev) => {
        const result = stepSystemMetrics(prev.metrics, {
          tick: tickRef.current,
          burst: activeBurst,
        });
        return {
          metrics: result.metrics,
          spiking: result.spiking,
          trend: {
            cpu: result.deltas.cpu > 0 ? "up" : result.deltas.cpu < 0 ? "down" : "flat",
            ram: result.deltas.ram > 0 ? "up" : result.deltas.ram < 0 ? "down" : "flat",
            gpu: result.deltas.gpu > 0 ? "up" : result.deltas.gpu < 0 ? "down" : "flat",
          },
          wave: appendWaveHistory(prev.wave, result.composite, 20),
        };
      });
    }, 650);

    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    setTelemetry((prev) => ({
      ...prev,
      metrics: {
        cpu: Math.round((prev.metrics.cpu + metrics.cpu) / 2),
        ram: Math.round((prev.metrics.ram + metrics.ram) / 2),
        gpu: Math.round((prev.metrics.gpu + metrics.gpu) / 2),
      },
    }));
  }, [metrics.cpu, metrics.ram, metrics.gpu]);

  const projectName = useMemo(() => {
    const cleaned = projectPath.replace(/[/\\]+$/, "").trim();
    const parts = cleaned.split(/[/\\]/).filter(Boolean);
    const last = parts[parts.length - 1];
    return last && last !== "~" ? last : "InsaneServis";
  }, [projectPath]);

  const triggerWorkloadBurst = (amount = 24) => {
    burstRef.current = Math.min(35, burstRef.current + amount);
  };

  const selectedAgent =
    deskAgents.find((a) => a.id === selectedAgentId) ?? deskAgents[0];

  const handleDeskKey = (key: string) => {
    setLastPressedKey(key);
    window.setTimeout(() => setLastPressedKey((k) => (k === key ? null : k)), 180);

    if (key === "⇧") {
      setShiftOn((s) => !s);
      return;
    }
    if (key === "⌫") {
      onDraftChange((prev) => prev.slice(0, -1));
      return;
    }
    if (key === "␣") {
      onDraftChange((prev) => `${prev} `);
      return;
    }
    if (key === "↵") {
      if (draft.trim()) {
        triggerWorkloadBurst(22);
        onSendMessage();
      }
      return;
    }
    const ch =
      key.length === 1 && /[A-Z]/.test(key)
        ? shiftOn
          ? key.toUpperCase()
          : key.toLowerCase()
        : key;
    onDraftChange((prev) => `${prev}${ch}`);
  };

  const handleInputKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter" && draft.trim()) {
      triggerWorkloadBurst(22);
      onSendMessage();
    }
  };

  const addCustomAgent = () => {
    const trimmed = customAgentName.trim();
    if (!trimmed) return;
    const id = `custom-${Date.now()}`;
    setDeskAgents((prev) => [
      ...prev,
      {
        id,
        name: trimmed,
        subtitle: "Vlastní CLI / AI agent",
        accent: "#a78bfa",
        icon: "custom",
      },
    ]);
    setSelectedAgentId(id);
    setCustomAgentName("");
    setCreatingCustom(false);
  };

  const renderAgentIcon = (icon: DeskAgent["icon"]) => {
    switch (icon) {
      case "opencode":
        return <Bot size={20} />;
      case "web":
        return <Globe size={20} />;
      case "system":
        return <Settings size={20} />;
      case "youtube":
        return <Youtube size={20} />;
      default:
        return <Cpu size={20} />;
    }
  };

  // Build live green telemetry waveform SVG path from rolling real-time samples
  const waveValues = telemetry.wave;
  const wavePoints = waveValues.map((val, i) => {
    const x = (i / Math.max(1, waveValues.length - 1)) * 280;
    const y = 38 - (Math.min(100, Math.max(10, val)) / 100) * 30;
    return `${x.toFixed(1)},${y.toFixed(1)}`;
  });
  const waveArea = `M 0,40 L ${wavePoints.join(" L ")} L 280,40 Z`;

  // Derive unified System Load indicator from the exact live `.desk-bar-fill` values
  const systemLoad = computeSystemLoad(telemetry.metrics);
  const anySpiking =
    telemetry.spiking.cpu || telemetry.spiking.ram || telemetry.spiking.gpu;
  const loadArcCircumference = 2 * Math.PI * 17;
  const loadArcOffset =
    loadArcCircumference * (1 - systemLoad.percent / 100);

  return (
    <div
      className={`desk-hud-layer load-${systemLoad.level}`}
      data-system-load={systemLoad.percent}
      data-load-level={systemLoad.level}
    >
      {/* Top Curved Observatory Header */}
      <header className="desk-header">
        <div className="hud-wing hud-wing-left">
          <div className="hud-context-item">
            <div>
              <strong className="tabular-nums desk-clock-big">{formattedTime}</strong>
              <small>{formattedDate}</small>
            </div>
          </div>
          <span className="hud-wing-sep" aria-hidden="true" />
          <button
            type="button"
            className="hud-context-item hud-weather-btn"
            onClick={onToggleTemp}
            title="Přepnout °C / °F"
          >
            <Sun size={18} className="hud-context-icon amber" />
            <div>
              <strong className="tabular-nums">{formattedTemp}</strong>
              <small>Milovice</small>
            </div>
          </button>
        </div>

        <div className="desk-brand-center">
          <div className="brand-lockup">
            <span className="brand-infinity" aria-hidden="true">
              <svg viewBox="0 0 64 32" className="brand-infinity-svg">
                <defs>
                  <linearGradient id="deskInfinityGrad" x1="0%" y1="50%" x2="100%" y2="50%">
                    <stop offset="0%" stopColor="#1ed8ff" />
                    <stop offset="46%" stopColor="#3b82f6" />
                    <stop offset="70%" stopColor="#fb923c" />
                    <stop offset="100%" stopColor="#ff7a18" />
                  </linearGradient>
                </defs>
                <path
                  d="M17.5 7.5C12.2 7.5 8 11.3 8 16s4.2 8.5 9.5 8.5c5.8 0 10.2-5.4 14.5-8.5 4.3-3.1 8.7-8.5 14.5-8.5 5.3 0 9.5 3.8 9.5 8.5s-4.2 8.5-9.5 8.5c-5.8 0-10.2-5.4-14.5-8.5-4.3-3.1-8.7-8.5-14.5-8.5z"
                  fill="none"
                  stroke="url(#deskInfinityGrad)"
                  strokeWidth="5.2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
            </span>
            <div>
              <strong className="brand-title desk-title-lg">
                Vega<span className="brand-vr-amber">2</span>
              </strong>
              <span className="brand-subtitle">Kóduj • Automatizuj • Ovládej svůj svět</span>
            </div>
          </div>

          <div className="vr-quick-rail desk-mode-rail" aria-label="Přepínač VR pohledů">
            <button
              type="button"
              className="vr-rail-btn"
              onClick={() => onSwitchView("hud")}
            >
              <LayoutDashboard size={12} /> Kokpit (49)
            </button>
            <button
              type="button"
              className="vr-rail-btn active"
              onClick={() => onSwitchView("desk")}
            >
              <Monitor size={12} /> VR Stůl
            </button>
            <button
              type="button"
              className="vr-rail-btn primary"
              onClick={() => onSwitchView("stereo")}
            >
              <Glasses size={12} /> VR L|R
            </button>
            <button
              type="button"
              className="vr-rail-btn"
              onClick={() => onSwitchView("scene3d")}
            >
              <Box size={12} /> 3D
            </button>
            <button
              type="button"
              className={`vr-rail-btn ${handTrackingEnabled ? "active" : ""}`}
              onClick={onToggleHandTracking}
              title="Kamera rukou"
              aria-label="Kamera rukou"
            >
              <Hand size={12} />
            </button>
            <button
              type="button"
              className="vr-rail-btn"
              onClick={onOpenGestureGuide}
              title="Průvodce gesty"
              aria-label="Průvodce gesty"
            >
              <HelpCircle size={12} />
            </button>
            {onOpenCommandPalette && (
              <button
                type="button"
                className="vr-rail-btn"
                onClick={onOpenCommandPalette}
                title="Příkazová paleta (Ctrl+K)"
              >
                Ctrl+K
              </button>
            )}
          </div>
        </div>

        <div className="hud-wing hud-wing-right desk-status-wing">
          <div className="status-online-group">
            <span className={`online-dot ${isOnline ? "" : "offline"}`} />
            <strong className="status-online-label">{isOnline ? "Online" : "Offline"}</strong>
          </div>
          <span className="hud-wing-sep" aria-hidden="true" />
          <button
            type="button"
            className="desk-status-chip"
            onClick={onInspectNetwork}
          >
            <Monitor size={14} /> PC: Připojeno <Cloud size={14} />
          </button>
          <span className="hud-wing-sep" aria-hidden="true" />
          <span className="desk-ai-badge">AI: Aktivní</span>
          <Signal size={15} className="desk-signal-green" />
        </div>
      </header>

      {/* Main 3-Column Holographic Desk Workspace */}
      <main className="desk-main-grid">
        {/* Left Column: Sidebar + AI Agenti + Aktivní projekt */}
        <div className="desk-left-cluster">
          <div className="desk-left-top">
            {/* Vertical Navigation Sidebar */}
            <nav className="desk-sidebar panel curve-far-left" aria-label="Boční menu">
              {(
                [
                  { label: "Domů", icon: HomeIcon },
                  { label: "Projekty", icon: Folder },
                  { label: "Agenti", icon: Bot },
                  { label: "Terminál", icon: TerminalSquare },
                  { label: "Soubory", icon: FileCode2 },
                  { label: "Nastavení", icon: Settings },
                  { label: "Nápověda", icon: HelpCircle },
                ] as const
              ).map(({ label, icon: Icon }) => (
                <button
                  key={label}
                  type="button"
                  className={`desk-side-btn ${sidebarActive === label ? "active" : ""}`}
                  onClick={() => {
                    setSidebarActive(label);
                    if (label === "Nastavení") onOpenVrSettings();
                    if (label === "Nápověda") onOpenGestureGuide();
                    if (label === "Soubory" || label === "Projekty") onOpenEditor();
                  }}
                >
                  <Icon size={16} />
                  <span>{label}</span>
                </button>
              ))}
            </nav>

            {/* AI Agenti Panel */}
            <section className="panel desk-agents-panel curve-near-left">
              <header className="panel-header">
                <div className="panel-title">
                  <span className="panel-title-text">AI Agenti</span>
                </div>
                <span className="desk-active-pill">
                  <span className="online-dot" /> Aktivní
                </span>
              </header>
              <div className="desk-agent-list">
                {deskAgents.map((agent) => {
                  const active = agent.id === selectedAgent.id;
                  return (
                    <button
                      key={agent.id}
                      type="button"
                      className={`desk-agent-row ${active ? "active" : ""}`}
                      onClick={() => {
                        setSelectedAgentId(agent.id);
                        triggerWorkloadBurst(28);
                        onSendMessage(`Spusť ${agent.name} — ${agent.subtitle}`);
                      }}
                    >
                      <span
                        className={`desk-agent-icon icon-${agent.icon}`}
                        style={{ color: agent.accent }}
                      >
                        {renderAgentIcon(agent.icon)}
                      </span>
                      <span className="desk-agent-copy">
                        <strong>{agent.name}</strong>
                        <small>{agent.subtitle}</small>
                      </span>
                      <span className="desk-play-badge" aria-hidden="true">
                        <Play size={11} fill="currentColor" />
                      </span>
                    </button>
                  );
                })}

                {creatingCustom ? (
                  <div className="desk-custom-form">
                    <input
                      value={customAgentName}
                      onChange={(e) => setCustomAgentName(e.target.value)}
                      onKeyDown={(e) => e.key === "Enter" && addCustomAgent()}
                      placeholder="Název vlastního agenta…"
                      aria-label="Název vlastního agenta"
                    />
                    <button type="button" className="select-chip" onClick={addCustomAgent}>
                      Přidat
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    className="desk-agent-row custom-add"
                    onClick={() => setCreatingCustom(true)}
                  >
                    <span className="desk-agent-icon icon-custom">
                      <Bot size={18} />
                    </span>
                    <span className="desk-agent-copy">
                      <strong>Custom Agent</strong>
                      <small>Váš vlastní agent</small>
                    </span>
                    <span className="desk-play-badge">
                      <Plus size={13} />
                    </span>
                  </button>
                )}
              </div>
            </section>
          </div>

          {/* Bottom-Left: Aktivní projekt */}
          <section className="panel desk-project-card curve-far-left">
            <header className="panel-header">
              <div className="panel-title">
                <span className="panel-title-text">Aktivní projekt</span>
              </div>
            </header>
            <div className="desk-project-body">
              <div className="desk-project-thumb" aria-hidden="true">
                <div className="thumb-glow" />
                <Code2 size={32} className="thumb-icon" />
                <span className="thumb-tag">VR · APK</span>
              </div>
              <div className="desk-project-meta">
                <strong>{projectName}</strong>
                <code title={activeFilePath ? `Aktivní soubor: ${activeFilePath}` : projectPath}>
                  {projectPath}
                </code>
                <div className="desk-project-status">
                  <span>
                    Status: <i className={`online-dot ${isOnline ? "" : "offline"}`} />{" "}
                    <b>{isOnline ? "Aktivní" : "Lokální"}</b>
                  </span>
                  <span className="tabular-nums">
                    {filesCount} souborů{modifiedCount > 0 ? ` · ${modifiedCount} změn` : ""}
                  </span>
                </div>
                <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                  <button
                    type="button"
                    className="desk-open-editor-btn"
                    onClick={onOpenEditor}
                  >
                    <Code2 size={13} /> Otevřít v editoru
                  </button>
                  {onOpenLivePreview && (
                    <button
                      type="button"
                      className="desk-open-editor-btn"
                      onClick={onOpenLivePreview}
                    >
                      <Globe size={13} /> Živý náhled
                    </button>
                  )}
                </div>
              </div>
            </div>
          </section>
        </div>

        {/* Center Column: System Load HUD Indicator + Holographic Earth Globe Pedestal + 5 Glowing Console Tiles */}
        <div className="desk-center-stage">
          <section
            className={`desk-system-load level-${systemLoad.level} ${anySpiking ? "is-spiking" : ""}`}
            aria-label="System Load"
            data-system-load={systemLoad.percent}
            data-load-level={systemLoad.level}
          >
            <div className="desk-load-gauge" aria-hidden="true">
              <svg viewBox="0 0 44 44" className="desk-load-ring-svg">
                <circle cx="22" cy="22" r="17" className="desk-load-ring-track" />
                <circle
                  cx="22"
                  cy="22"
                  r="17"
                  className="desk-load-ring-fill"
                  strokeDasharray={loadArcCircumference.toFixed(2)}
                  strokeDashoffset={loadArcOffset.toFixed(2)}
                />
              </svg>
              <span className="desk-load-ring-value tabular-nums">{systemLoad.percent}%</span>
            </div>

            <div className="desk-load-meta">
              <div className="desk-load-heading">
                <Activity size={12} className="desk-load-icon" aria-hidden="true" />
                <span className="desk-load-title">System Load</span>
                <span className={`desk-load-state level-${systemLoad.level}`}>
                  {systemLoad.statusLabel}
                </span>
              </div>
              <div
                className="desk-load-meter"
                role="progressbar"
                aria-label="System Load"
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={systemLoad.percent}
              >
                <div
                  className={`desk-load-meter-fill level-${systemLoad.level}`}
                  style={{ width: `${systemLoad.percent}%` }}
                />
              </div>
              <div className="desk-load-channels">
                <span className="desk-load-ch cyan tabular-nums">
                  <i /> CPU {telemetry.metrics.cpu}%
                </span>
                <span className="desk-load-ch green tabular-nums">
                  <i /> RAM {telemetry.metrics.ram}%
                </span>
                <span className="desk-load-ch amber tabular-nums">
                  <i /> GPU {telemetry.metrics.gpu}%
                </span>
                <span className="desk-load-peak">Peak: {systemLoad.peakChannel}</span>
              </div>
            </div>
          </section>

          <div className="holo-globe-stage" aria-label="Holografický 3D glóbus">
            <div className="holo-orbit-ring ring-1" />
            <div className="holo-orbit-ring ring-2" />
            <motion.div
              className="holo-globe-float"
              animate={globeMotion.floatAnimate}
              transition={globeMotion.floatTransition}
            >
              <motion.svg
                viewBox="0 0 220 220"
                className="holo-globe-svg"
                data-testid="holo-globe-svg"
                data-heartbeat={prefersReducedMotion ? "reduced" : "active"}
                aria-hidden="true"
                initial={{ scale: 1 }}
                animate={globeMotion.heartbeatAnimate}
                transition={globeMotion.heartbeatTransition}
              >
                <defs>
                  <radialGradient id="globeCore" cx="42%" cy="38%" r="60%">
                    <stop offset="0%" stopColor="#72f1ff" stopOpacity="0.92" />
                    <stop offset="48%" stopColor="#1488e8" stopOpacity="0.65" />
                    <stop offset="100%" stopColor="#04224a" stopOpacity="0.88" />
                  </radialGradient>
                </defs>
                <circle cx="110" cy="110" r="78" fill="url(#globeCore)" stroke="#5eeeff" strokeWidth="1.8" />
                <ellipse cx="110" cy="110" rx="78" ry="26" fill="none" stroke="rgba(128,242,255,0.45)" strokeWidth="1" />
                <ellipse cx="110" cy="110" rx="78" ry="52" fill="none" stroke="rgba(128,242,255,0.32)" strokeWidth="1" />
                <ellipse cx="110" cy="110" rx="34" ry="78" fill="none" stroke="rgba(128,242,255,0.45)" strokeWidth="1" />
                <ellipse cx="110" cy="110" rx="60" ry="78" fill="none" stroke="rgba(128,242,255,0.32)" strokeWidth="1" />
                <line x1="110" y1="32" x2="110" y2="188" stroke="rgba(148,246,255,0.42)" strokeWidth="1" />
                <path
                  d="M72,76 C84,68 104,64 118,74 C128,82 132,96 124,108 C114,116 102,114 96,126 C90,138 82,148 74,142 C64,132 62,110 66,92 Z"
                  fill="rgba(140, 248, 255, 0.42)"
                />
                <path
                  d="M126,88 C138,84 156,92 162,106 C168,120 156,142 142,148 C130,152 124,136 128,122 C132,110 120,98 126,88 Z"
                  fill="rgba(140, 248, 255, 0.36)"
                />
              </motion.svg>
            </motion.div>
            <motion.div
              className="holo-beam"
              animate={globeMotion.beamAnimate}
              transition={globeMotion.beamTransition}
            />
            <div className="holo-pedestal">
              <span className="holo-pedestal-ring" />
            </div>
          </div>

          {/* 5 Glowing Center Action Tiles */}
          <nav className="desk-center-tiles" aria-label="Centrální moduly">
            {(
              [
                { label: "Editor", icon: Code2 },
                { label: "Terminál", icon: TerminalSquare },
                { label: "Soubory", icon: Folder },
                { label: "Agenti", icon: Bot },
                { label: "Nastavení", icon: Settings },
              ] as const
            ).map(({ label, icon: Icon }) => (
              <button
                key={label}
                type="button"
                className={`desk-center-tile ${centerTile === label ? "active" : ""}`}
                onClick={() => {
                  setCenterTile(label);
                  if (label === "Editor" || label === "Soubory") onOpenEditor();
                  if (label === "Agenti") onOpenAgents();
                  if (label === "Nastavení") onOpenVrSettings();
                  if (label === "Terminál") onSwitchView("hud");
                }}
              >
                <Icon size={24} />
                <span>{label}</span>
              </button>
            ))}
          </nav>
        </div>

        {/* Right Column: Terminál / Chat s agentem + Systém */}
        <div className="desk-right-cluster">
          <section className="panel desk-chat-panel curve-far-right">
            <header className="panel-header">
              <div className="panel-title">
                <span className="panel-title-text">Terminál / Chat s agentem</span>
              </div>
              <span className="desk-agent-tag">{selectedAgent.name}</span>
            </header>

            <div className="desk-terminal-head-lines">
              {terminalLines.slice(-3).map((line, i) => (
                <div key={i}>{line}</div>
              ))}
            </div>

            <div className="desk-chat-messages">
              {messages.slice(-4).map((msg, i) => (
                <div key={i} className={`desk-msg ${msg.from}`}>
                  <span className="desk-msg-avatar">
                    {msg.from === "user" ? <Monitor size={13} /> : <Bot size={13} />}
                  </span>
                  <div className="desk-msg-bubble">
                    <div>{msg.text}</div>
                    {msg.from === "agent" && (
                      <div className="desk-checklist">
                        <span>
                          <Check size={10} /> Analýza kódu
                        </span>
                        <span>
                          <Check size={10} /> Implementace funkcí
                        </span>
                      </div>
                    )}
                  </div>
                </div>
              ))}
            </div>

            <div className="composer desk-composer">
              <button
                type="button"
                className={`mic-button ${isListening ? "active" : ""}`}
                onClick={onToggleVoice}
                aria-label="Hlasový vstup"
              >
                {isListening ? <MicOff size={16} /> : <Mic size={16} />}
              </button>
              <input
                value={draft}
                onChange={(e) => onDraftChange(e.target.value)}
                onKeyDown={handleInputKeyDown}
                placeholder="Řekněte příkaz nebo napište..."
                aria-label="Příkaz pro agenta"
              />
              <button
                type="button"
                className="send-button"
                onClick={() => {
                  triggerWorkloadBurst(22);
                  onSendMessage();
                }}
                aria-label="Odeslat příkaz"
              >
                <Send size={15} />
              </button>
            </div>
          </section>

          <section className="panel desk-system-panel curve-far-right" aria-label="Systémový monitor">
            <header className="panel-header">
              <div className="panel-title">
                <span className="panel-title-text">Systém</span>
              </div>
              <span className="desk-monitor-pulse" aria-hidden="true" />
            </header>
            <div className="desk-metric-bars">
              {(
                [
                  { key: "cpu", label: "CPU", tone: "cyan", value: telemetry.metrics.cpu },
                  { key: "ram", label: "RAM", tone: "green", value: telemetry.metrics.ram },
                  { key: "gpu", label: "GPU", tone: "amber", value: telemetry.metrics.gpu },
                ] as const
              ).map(({ key, label, tone, value }) => {
                const loadLevel = classifyLoadLevel(value);
                const isSpiking = telemetry.spiking[key];
                const trend = telemetry.trend[key];
                return (
                  <div key={key} className="desk-bar-row">
                    <span>{label}</span>
                    <div
                      className="desk-bar-track"
                      role="progressbar"
                      aria-label={`Vytížení ${label}`}
                      aria-valuemin={0}
                      aria-valuemax={100}
                      aria-valuenow={value}
                    >
                      <div
                        className={`desk-bar-fill ${tone} is-monitoring ${isSpiking ? "is-spiking" : ""} trend-${trend}`}
                        data-metric={key}
                        data-load-level={loadLevel}
                        style={{ width: `${value}%` }}
                      />
                    </div>
                    <strong className="tabular-nums">{value} %</strong>
                  </div>
                );
              })}
            </div>
            <svg viewBox="0 0 280 42" className="desk-wave-svg" preserveAspectRatio="none" aria-hidden="true">
              <defs>
                <linearGradient id="deskWaveFill" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="rgba(34, 229, 130, 0.35)" />
                  <stop offset="100%" stopColor="rgba(34, 229, 130, 0.02)" />
                </linearGradient>
              </defs>
              <path d={waveArea} fill="url(#deskWaveFill)" />
              <polyline points={wavePoints.join(" ")} className="desk-wave-line" />
            </svg>
          </section>
        </div>
      </main>

      {/* Bottom Physical VR Desk: Hlasové ovládání | Full Neon QWERTZ Keyboard | 3D Mouse | Tip */}
      <footer className="desk-console-footer">
        <button
          type="button"
          className={`desk-voice-wing ${isListening ? "active" : ""}`}
          onClick={onToggleVoice}
        >
          <span className={`desk-voice-mic ${isListening ? "listening" : ""}`}>
            <Mic size={22} />
          </span>
          <span className="desk-voice-copy">
            <strong>Hlasové ovládání</strong>
            <small>{isListening ? "Poslouchám příkaz…" : "Řekněte příkaz..."}</small>
            <span className="desk-eq-bars" aria-hidden="true">
              {[35, 62, 48, 88, 72, 54, 92, 65, 44, 78, 56, 38].map((h, i) => (
                <i key={i} style={{ height: `${isListening ? Math.min(100, h + 18) : h}%` }} />
              ))}
            </span>
          </span>
        </button>

        {/* Always-Visible Glowing Cyberpunk QWERTZ Desk Keyboard */}
        <div className="desk-keyboard-deck" aria-label="Virtuální VR klávesnice">
          {DESK_KEYBOARD_ROWS.map((row, rIdx) => (
            <div key={rIdx} className="desk-kb-row">
              {row.map((key) => {
                const label =
                  key.length === 1 && /[A-Z]/.test(key)
                    ? shiftOn
                      ? key
                      : key.toLowerCase()
                    : key;
                return (
                  <button
                    key={key}
                    type="button"
                    className={`desk-kb-key ${
                      key === "↵" || key === "⌫" || key === "⇧" ? "wide" : ""
                    } ${lastPressedKey === key ? "pressed" : ""} ${
                      key === "⇧" && shiftOn ? "shift-active" : ""
                    }`}
                    onClick={() => handleDeskKey(key)}
                  >
                    {label}
                  </button>
                );
              })}
            </div>
          ))}
          <div className="desk-kb-row space-row">
            <button
              type="button"
              className={`desk-kb-key space ${lastPressedKey === "␣" ? "pressed" : ""}`}
              onClick={() => handleDeskKey("␣")}
            >
              MEZERNÍK
            </button>
          </div>
        </div>

        {/* Interactive Cyberpunk VR Mouse */}
        <button
          type="button"
          className={`desk-mouse-pad ${mousePulse ? "pulsed" : ""}`}
          onClick={() => {
            setMousePulse(true);
            window.setTimeout(() => setMousePulse(false), 320);
            onSwitchView("scene3d");
          }}
          title="Kliknutím přepneš do volného 3D ovládání myší"
          aria-label="3D ovládání myší"
        >
          <svg viewBox="0 0 68 92" className="desk-mouse-svg" aria-hidden="true">
            <path
              d="M34 8 C52 8 60 22 60 44 C60 68 50 84 34 84 C18 84 8 68 8 44 C8 22 16 8 34 8 Z"
              fill="rgba(7, 24, 48, 0.92)"
              stroke="#48e2ff"
              strokeWidth="2.4"
            />
            <line x1="34" y1="8" x2="34" y2="38" stroke="#48e2ff" strokeWidth="1.6" />
            <rect x="30.5" y="17" width="7" height="16" rx="3.5" fill="#4ae8ff" />
            <path d="M16 56 Q34 74 52 56" fill="none" stroke="rgba(74, 232, 255, 0.75)" strokeWidth="2" />
          </svg>
        </button>

        {/* Bottom-Right Tip Wing */}
        <button
          type="button"
          className="desk-tip-wing"
          onClick={onOpenGestureGuide}
        >
          <span className="desk-tip-bulb">
            <Lightbulb size={22} />
          </span>
          <span className="desk-tip-copy">
            <strong>Tip:</strong>
            <small>Použijte myš nebo hlas</small>
          </span>
        </button>
      </footer>
    </div>
  );
}
