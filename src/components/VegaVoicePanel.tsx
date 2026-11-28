import { useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  Bot,
  Brain,
  CheckCircle2,
  Clock,
  Database,
  Edit3,
  ExternalLink,
  MessageSquare,
  Mic,
  MicOff,
  OctagonX,
  Play,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  Send,
  ShieldAlert,
  Sparkles,
  Square,
  Trash2,
  Volume2,
  VolumeX,
  Wrench,
  X,
} from "lucide-react";
import {
  ASSISTANT_NAME,
  describeAssistantAction,
  type AssistantChatMessage,
  type VegaVoiceState,
} from "@/lib/assistantTools";
import type {
  AssistantAuditEntry,
  PendingApprovalItem,
} from "@/lib/assistantSecurity";
import {
  formatScriptWhichBadge,
  type ScriptExecutableStatus,
} from "@/lib/termux";
import type { VegaInstalledTool, VegaScriptInterpreter } from "@/lib/vegaDynamicTools";
import {
  formatChunkTimestamp,
  queryVectorChunks,
  type LongTermVectorChunk,
  type VectorChunkSortMode,
} from "@/lib/vectorMemory";

export type VegaVoicePanelProps = {
  messages: AssistantChatMessage[];
  busy: boolean;
  voiceState: VegaVoiceState;
  voiceNotice: string | null;
  speechOutputEnabled: boolean;
  backendMode: "free-cloud" | "gemini" | "local";
  activeProviderLabel?: string;
  installedTools: VegaInstalledTool[];
  scriptStatuses: Record<string, ScriptExecutableStatus>;
  vectorChunks: LongTermVectorChunk[];
  vectorChunksLoading: boolean;
  auditLog: AssistantAuditEntry[];
  pendingApprovals: PendingApprovalItem[];
  memoryMeta?: {
    enabled: boolean;
    latencyMs: number;
    injectedTokens: number;
    matchedSkill: string | null;
    activeModel: string;
    routedToolsCount?: number;
    totalToolsCount?: number;
  } | null;
  onSendMessage: (text: string) => void;
  onApprovePending: (id: string, alwaysAllow?: boolean) => void;
  onRejectPending: (id: string) => void;
  onUndoAuditEntry: (auditId: string) => void;
  onEmergencyStop: () => void;
  onToggleVoice: () => void;
  onFinishRecording: () => void;
  onInterruptSpeaking: () => void;
  onToggleSpeechOutput: () => void;
  onClearMessages: () => void;
  onRunInstalledTool: (tool: VegaInstalledTool) => void;
  onUpsertPlugin: (tool: Partial<VegaInstalledTool>) => VegaInstalledTool | null;
  onRemoveInstalledTool: (name: string) => void;
  onVerifyScript: (tool: VegaInstalledTool) => void;
  onVerifyAllScripts: () => void;
  onRefreshVectorChunks: () => void;
  onOpenMemoryCenter: (tab?: "memory" | "skills" | "plugins" | "api") => void;
};

type VegaTab = "voice" | "chat" | "tools" | "long-term-memory" | "memory";

const PHASE_LABELS: Record<VegaVoiceState["phase"], string> = {
  idle: "Připravena",
  listening: "Naslouchám…",
  thinking: "Vykonávám…",
  speaking: "Mluvím…",
};

const PHASE_COLORS: Record<
  VegaVoiceState["phase"],
  { primary: string; secondary: string; glow: string }
> = {
  idle: {
    primary: "rgba(74, 232, 255, 0.92)",
    secondary: "rgba(56, 174, 248, 0.34)",
    glow: "rgba(54, 214, 255, 0.45)",
  },
  listening: {
    primary: "rgba(105, 240, 174, 0.98)",
    secondary: "rgba(56, 224, 255, 0.44)",
    glow: "rgba(74, 242, 168, 0.58)",
  },
  thinking: {
    primary: "rgba(251, 191, 36, 0.96)",
    secondary: "rgba(74, 224, 255, 0.4)",
    glow: "rgba(251, 191, 36, 0.5)",
  },
  speaking: {
    primary: "rgba(86, 244, 255, 1)",
    secondary: "rgba(105, 240, 174, 0.48)",
    glow: "rgba(86, 236, 255, 0.62)",
  },
};

export default function VegaVoicePanel({
  messages,
  busy,
  voiceState,
  voiceNotice,
  speechOutputEnabled,
  backendMode,
  activeProviderLabel,
  installedTools,
  scriptStatuses,
  vectorChunks,
  vectorChunksLoading,
  auditLog,
  pendingApprovals,
  memoryMeta,
  onSendMessage,
  onApprovePending,
  onRejectPending,
  onUndoAuditEntry,
  onEmergencyStop,
  onToggleVoice,
  onFinishRecording,
  onInterruptSpeaking,
  onToggleSpeechOutput,
  onClearMessages,
  onRunInstalledTool,
  onUpsertPlugin,
  onRemoveInstalledTool,
  onVerifyScript,
  onVerifyAllScripts,
  onRefreshVectorChunks,
  onOpenMemoryCenter,
}: VegaVoicePanelProps) {
  const [activeTab, setActiveTab] = useState<VegaTab>("voice");
  const [input, setInput] = useState("");
  const [showPluginForm, setShowPluginForm] = useState(false);
  const [pluginName, setPluginName] = useState("");
  const [pluginPath, setPluginPath] = useState("");
  const [pluginInterpreter, setPluginInterpreter] = useState<VegaScriptInterpreter>("auto");
  const [pluginDesc, setPluginDesc] = useState("");
  const [pluginError, setPluginError] = useState<string | null>(null);
  const [ltmQuery, setLtmQuery] = useState("");
  const [ltmSort, setLtmSort] = useState<VectorChunkSortMode>("importance");

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  const voiceStateRef = useRef(voiceState);
  const onVerifyAllScriptsRef = useRef(onVerifyAllScripts);
  const onRefreshVectorChunksRef = useRef(onRefreshVectorChunks);
  voiceStateRef.current = voiceState;
  onVerifyAllScriptsRef.current = onVerifyAllScripts;
  onRefreshVectorChunksRef.current = onRefreshVectorChunks;

  useEffect(() => {
    if (activeTab === "chat") {
      messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
    }
  }, [activeTab, messages.length, busy, voiceState.transcript]);

  // Auto-run `which` check on unverified script plugins when entering Plugin Management tab
  useEffect(() => {
    if (activeTab !== "tools") return;
    const hasUncheckedScript = installedTools.some(
      (t) => t.runner === "script" && t.scriptPath && !scriptStatuses[t.name]
    );
    if (hasUncheckedScript) {
      onVerifyAllScriptsRef.current();
    }
  }, [activeTab, installedTools, scriptStatuses]);

  // Refresh vector chunks when entering Long-term Memory tab
  useEffect(() => {
    if (activeTab === "long-term-memory") {
      onRefreshVectorChunksRef.current();
    }
  }, [activeTab]);

  const filteredVectorChunks = useMemo(
    () =>
      queryVectorChunks(
        vectorChunks,
        ltmQuery,
        ltmQuery.trim() ? "similarity" : ltmSort
      ),
    [vectorChunks, ltmQuery, ltmSort]
  );

  useEffect(() => {
    if (activeTab !== "voice") return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const prefersReduced =
      typeof window !== "undefined" &&
      window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

    let rafId = 0;
    let smoothedAmp = 0.14;
    let phaseAngle = 0;

    const drawFrame = () => {
      const state = voiceStateRef.current;
      const palette = PHASE_COLORS[state.phase];
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const cssWidth = canvas.clientWidth || 220;
      const cssHeight = canvas.clientHeight || 48;
      const targetW = Math.round(cssWidth * dpr);
      const targetH = Math.round(cssHeight * dpr);
      if (canvas.width !== targetW || canvas.height !== targetH) {
        canvas.width = targetW;
        canvas.height = targetH;
      }

      ctx.save();
      ctx.scale(dpr, dpr);
      ctx.clearRect(0, 0, cssWidth, cssHeight);

      const midY = cssHeight * 0.5;
      const midX = cssWidth * 0.5;

      let targetAmp = 0.13;
      let speed = 0.032;
      if (state.phase === "listening") {
        targetAmp = 0.34 + Math.min(1, state.level) * 0.65;
        speed = 0.075;
      } else if (state.phase === "thinking") {
        targetAmp = 0.44;
        speed = 0.095;
      } else if (state.phase === "speaking") {
        targetAmp = 0.48 + Math.min(1, state.level) * 0.5;
        speed = 0.11;
      }

      smoothedAmp += (targetAmp - smoothedAmp) * 0.16;
      if (!prefersReduced) {
        phaseAngle += speed;
      }

      ctx.beginPath();
      ctx.moveTo(6, midY);
      ctx.lineTo(cssWidth - 6, midY);
      ctx.strokeStyle = "rgba(88, 198, 245, 0.16)";
      ctx.lineWidth = 1;
      ctx.stroke();

      const barCount = 26;
      const spanW = cssWidth - 16;
      const stepX = spanW / (barCount - 1);
      for (let i = 0; i < barCount; i++) {
        const normX = i / (barCount - 1);
        const envelope = Math.sin(normX * Math.PI);
        const distFromCenter = Math.abs(normX - 0.5) * 2;
        const centerWindow = 0.35 + 0.65 * Math.min(1, distFromCenter * 1.6);
        const harmonic = Math.abs(
          Math.sin(phaseAngle * 1.4 + i * 0.46) * 0.65 +
            Math.cos(phaseAngle * 0.9 - i * 0.27) * 0.35
        );
        const barH = Math.max(
          1.5,
          envelope * centerWindow * (4 + smoothedAmp * (cssHeight * 0.46) * harmonic)
        );
        const x = 8 + i * stepX;
        ctx.fillStyle = palette.secondary;
        ctx.fillRect(x - 1, midY - barH, 2, barH * 2);
      }

      const layers = [
        { freq: 3.2, phaseMul: 1.0, ampMul: 0.95, width: 1.9, color: palette.primary, shadow: 9 },
        { freq: 5.1, phaseMul: -1.35, ampMul: 0.56, width: 1.2, color: palette.secondary, shadow: 4 },
        { freq: 2.1, phaseMul: 0.65, ampMul: 0.4, width: 1.0, color: palette.secondary, shadow: 0 },
      ];

      for (const layer of layers) {
        ctx.beginPath();
        const samples = 68;
        for (let s = 0; s <= samples; s++) {
          const t = s / samples;
          const x = 6 + t * (cssWidth - 12);
          const edgeFade = Math.pow(Math.sin(t * Math.PI), 1.35);
          const wave =
            Math.sin(t * Math.PI * 2 * layer.freq + phaseAngle * layer.phaseMul) * 0.7 +
            Math.sin(t * Math.PI * 2 * (layer.freq * 1.65) - phaseAngle * 0.8) * 0.3;
          const y = midY + wave * edgeFade * smoothedAmp * (cssHeight * 0.38) * layer.ampMul;
          if (s === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.strokeStyle = layer.color;
        ctx.lineWidth = layer.width;
        ctx.shadowColor = palette.glow;
        ctx.shadowBlur = layer.shadow;
        ctx.stroke();
      }

      if (state.phase !== "idle") {
        const pulse = (phaseAngle * 0.32) % 1;
        const radius = 16 + pulse * Math.min(cssHeight * 0.44, 24);
        ctx.beginPath();
        ctx.arc(midX, midY, radius, 0, Math.PI * 2);
        ctx.strokeStyle = palette.primary;
        ctx.globalAlpha = Math.max(0, (1 - pulse) * 0.45);
        ctx.lineWidth = 1.2;
        ctx.shadowBlur = 0;
        ctx.stroke();
      }

      ctx.restore();

      if (!prefersReduced) {
        rafId = window.requestAnimationFrame(drawFrame);
      }
    };

    drawFrame();
    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
    };
  }, [activeTab]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = input.trim();
    if (!trimmed || busy) return;
    setInput("");
    onSendMessage(trimmed);
  };

  const handleSavePlugin = (e: React.FormEvent) => {
    e.preventDefault();
    const saved = onUpsertPlugin({
      name: pluginName.trim() || undefined,
      title: pluginName.trim() || undefined,
      scriptPath: pluginPath.trim(),
      interpreter: pluginInterpreter,
      description: pluginDesc.trim() || `Skriptový plugin (${pluginPath.trim()})`,
      runner: "script",
    });
    if (!saved) {
      setPluginError("Neplatná cesta ke skriptu (např. ~/scripts/deploy.sh)");
      return;
    }
    setPluginError(null);
    setPluginName("");
    setPluginPath("");
    setPluginDesc("");
    setPluginInterpreter("auto");
    setShowPluginForm(false);
  };

  const handleEditPlugin = (tool: VegaInstalledTool) => {
    setPluginName(tool.title);
    setPluginPath(tool.scriptPath ?? "");
    setPluginInterpreter(tool.interpreter ?? "auto");
    setPluginDesc(tool.description);
    setPluginError(null);
    setShowPluginForm(true);
  };

  const engineLabel =
    activeProviderLabel ||
    (backendMode === "free-cloud"
      ? "Cloud Free LLM"
      : backendMode === "gemini"
        ? "Gemini Cloud"
        : "Lokální");
  const latestAction = voiceState.lastAction;
  const caption =
    voiceState.transcript.trim() ||
    (busy
      ? "Vykonávám příkaz…"
      : latestAction
        ? latestAction
        : voiceState.lastReply
          ? voiceState.lastReply
          : "Řekni příkaz, zadej prompt agentům nebo přidej plugin");

  const hasActiveOps =
    busy || voiceState.active || voiceState.phase !== "idle" || pendingApprovals.length > 0;
  const auditById = new Map(auditLog.map((e) => [e.id, e]));
  const activeApproval = pendingApprovals[0] ?? null;
  const latestReversible = auditLog.find((e) => e.reversible && !e.undone) ?? null;

  return (
    <div
      className={`vega-panel phase-${voiceState.phase} ${voiceState.active ? "voice-active" : ""}`}
      data-testid="vega-w01-panel"
      onClick={(e) => e.stopPropagation()}
    >
      {/* Internal Micro-Navigation Bar — stays 100% strictly inside compact W01 */}
      <div className="vega-mini-tabs" role="tablist" aria-label={`Režimy okna ${ASSISTANT_NAME}`}>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === "voice"}
          className={`vega-tab-btn ${activeTab === "voice" ? "active" : ""}`}
          onClick={() => setActiveTab("voice")}
          data-testid="vega-tab-voice"
        >
          <Bot size={9} /> Hlas
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === "chat"}
          className={`vega-tab-btn ${activeTab === "chat" ? "active" : ""}`}
          onClick={() => setActiveTab("chat")}
          data-testid="vega-tab-chat"
        >
          <MessageSquare size={9} /> Chat
          {messages.length > 1 && <span className="vega-tab-count">{messages.length - 1}</span>}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === "tools"}
          className={`vega-tab-btn ${activeTab === "tools" ? "active" : ""}`}
          onClick={() => setActiveTab("tools")}
          data-testid="vega-tab-tools"
        >
          <Wrench size={9} /> Pluginy
          {installedTools.length > 0 && (
            <span className="vega-tab-count emerald">{installedTools.length}</span>
          )}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === "long-term-memory"}
          aria-label="Long-term Memory"
          className={`vega-tab-btn ${activeTab === "long-term-memory" ? "active" : ""}`}
          onClick={() => setActiveTab("long-term-memory")}
          data-testid="vega-tab-long-term-memory"
          title="Long-term Memory — uložené vektorové chunky, časová razítka a skóre důležitosti"
        >
          <Database size={9} /> Paměť
          {vectorChunks.length > 0 && (
            <span className="vega-tab-count cyan">{Math.min(99, vectorChunks.length)}</span>
          )}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === "memory"}
          className={`vega-tab-btn ${activeTab === "memory" ? "active" : ""}`}
          onClick={() => setActiveTab("memory")}
          data-testid="vega-tab-memory"
          title="Audit & Undo"
        >
          <Brain size={9} /> Audit
          {auditLog.length > 0 && <span className="vega-tab-count">{Math.min(99, auditLog.length)}</span>}
        </button>
        <button
          type="button"
          className="vega-tab-icon"
          onClick={onToggleSpeechOutput}
          title={speechOutputEnabled ? "Ztlumit hlas" : "Zapnout hlas"}
          aria-label={speechOutputEnabled ? "Ztlumit hlas" : "Zapnout hlas"}
        >
          {speechOutputEnabled ? <Volume2 size={9} /> : <VolumeX size={9} />}
        </button>
        <button
          type="button"
          className={`vega-stop-btn ${hasActiveOps ? "is-hot" : ""}`}
          onClick={onEmergencyStop}
          title="Nouzové zastavení (Stop) — zastaví smyčku, hlas i čekající akce"
          aria-label="Nouzové zastavení Stop"
          data-testid="vega-emergency-stop-btn"
        >
          <OctagonX size={9} />
        </button>
      </div>

      {/* Inline Authoritative Approval Card (Tier 2 & Tier 3) strictly inside compact W01 */}
      {activeApproval && (
        <div
          className={`vega-approval-card tier-${activeApproval.classification.tier}`}
          data-testid="vega-approval-card"
        >
          <div className="vega-approval-head">
            <span className={`vega-risk-badge tier-${activeApproval.classification.tier}`}>
              <ShieldAlert size={9} /> Riziko {activeApproval.classification.tier}
            </span>
            <strong title={describeAssistantAction(activeApproval.action)}>
              {describeAssistantAction(activeApproval.action)}
            </strong>
            {pendingApprovals.length > 1 && (
              <span className="vega-approval-queue">+{pendingApprovals.length - 1}</span>
            )}
          </div>
          <div className="vega-approval-args">
            {activeApproval.realArguments.slice(0, 3).map((arg, idx) => (
              <div key={`${activeApproval.id}-arg-${idx}`} className="vega-approval-arg-row">
                <span>{arg.key}:</span>
                <code title={arg.value}>{arg.value}</code>
              </div>
            ))}
            {activeApproval.manifest && (
              <div className="vega-approval-manifest" data-testid="vega-approval-manifest">
                <span>
                  {activeApproval.manifest.source} · v{activeApproval.manifest.version} · SHA{" "}
                  {activeApproval.manifest.sha256.slice(0, 10)}…
                </span>
                <span>Oprávnění: {activeApproval.manifest.permissions.join(", ")}</span>
                {activeApproval.manifest.warning && (
                  <span className="is-warn">{activeApproval.manifest.warning}</span>
                )}
              </div>
            )}
          </div>
          <div className="vega-approval-actions">
            <button
              type="button"
              className="vega-appr-btn approve"
              onClick={() => onApprovePending(activeApproval.id, false)}
              data-testid="vega-approve-btn"
            >
              Schválit
            </button>
            <button
              type="button"
              className="vega-appr-btn reject"
              onClick={() => onRejectPending(activeApproval.id)}
              data-testid="vega-reject-btn"
            >
              Zamítnout
            </button>
            {activeApproval.classification.allowPermanentTrust &&
              activeApproval.classification.tier === 2 && (
                <button
                  type="button"
                  className="vega-appr-btn always"
                  onClick={() => onApprovePending(activeApproval.id, true)}
                  title="Trvale povolit tento citlivý nástroj (Úroveň 2)"
                  data-testid="vega-always-allow-btn"
                >
                  Vždy povolit
                </button>
              )}
          </div>
        </div>
      )}

      {/* TAB 1: Holographic Voice Visualizer & Live Confirmation */}
      {!activeApproval && activeTab === "voice" && (
        <div className="vega-tab-body vega-voice-body">
          <div className="vega-visual-stage">
            <canvas
              ref={canvasRef}
              className="vega-voice-canvas"
              aria-hidden="true"
              data-testid="vega-voice-canvas"
            />
            <button
              type="button"
              className={`vega-core-orb phase-${voiceState.phase}`}
              onClick={onToggleVoice}
              title={
                voiceState.active
                  ? `Ukončit hlasový režim (${ASSISTANT_NAME})`
                  : `Mluvit s ${ASSISTANT_NAME}`
              }
              aria-label={
                voiceState.active
                  ? `Ukončit hlasový režim ${ASSISTANT_NAME}`
                  : `Spustit hlasový režim ${ASSISTANT_NAME}`
              }
              data-testid="vega-orb-btn"
            >
              <span className="vega-core-ring" aria-hidden="true" />
              <Bot size={16} />
            </button>
            {voiceState.phase === "listening" && voiceState.engine === "gemini-recorder" && (
              <button
                type="button"
                className="vega-stage-pill"
                onClick={onFinishRecording}
                title="Odeslat hlas hned"
              >
                <Send size={9} /> Odeslat
              </button>
            )}
            {voiceState.phase === "speaking" && (
              <button
                type="button"
                className="vega-stage-pill"
                onClick={onInterruptSpeaking}
                title="Přerušit mluvení"
              >
                <Square size={9} /> Stop
              </button>
            )}
          </div>

          <button
            type="button"
            className="vega-identity-btn"
            onClick={() => setActiveTab("chat")}
            title="Zobrazit celou historii a potvrzení v okně Vegy"
          >
            <div className="vega-name-line">
              <strong>{ASSISTANT_NAME}</strong>
              <span aria-hidden="true">·</span>
              <span className="vega-engine-tag" data-testid="vega-engine-badge">
                {engineLabel}
              </span>
              <span aria-hidden="true">·</span>
              <span className={`vega-phase-text phase-${voiceState.phase}`}>
                {PHASE_LABELS[voiceState.phase]}
              </span>
            </div>
            <p
              className={`vega-caption ${latestAction && !voiceState.transcript && !busy ? "confirmed" : ""}`}
              title={caption}
              data-testid="vega-live-caption"
            >
              {latestAction && !voiceState.transcript && !busy && (
                <CheckCircle2 size={9} className="vega-caption-icon" />
              )}
              <span>{voiceNotice || caption}</span>
            </p>
          </button>
          {latestReversible && !busy && (
            <div className="vega-quick-undo-bar">
              <span title={latestReversible.summary}>{latestReversible.summary}</span>
              <button
                type="button"
                className="vega-undo-btn"
                onClick={() => onUndoAuditEntry(latestReversible.id)}
                data-testid="vega-quick-undo-btn"
              >
                <RotateCcw size={9} /> Vrátit
              </button>
            </div>
          )}
        </div>
      )}

      {/* TAB 2: Compact Scrollable Conversation & Action Cards with 1-Click Undo inside W01 */}
      {!activeApproval && activeTab === "chat" && (
        <div className="vega-tab-body vega-chat-body" data-testid="assistant-messages">
          {messages.map((msg) => {
            const msgAudits = (msg.auditIds ?? [])
              .map((id) => auditById.get(id))
              .filter((e): e is AssistantAuditEntry => Boolean(e));
            return (
              <div
                key={msg.id}
                className={`vega-compact-msg is-${msg.role} ${msg.error ? "is-error" : ""}`}
              >
                <div className="vega-compact-meta">
                  <strong>{msg.role === "user" ? "Ty" : ASSISTANT_NAME}</strong>
                  <span>{msg.timestamp}</span>
                </div>
                <p>{msg.text}</p>
                {msg.warning && (
                  <div className="vega-injection-warn" data-testid="vega-injection-warn">
                    <AlertTriangle size={9} />
                    <span>{msg.warning}</span>
                  </div>
                )}
                {msgAudits.length > 0 ? (
                  <div className="vega-action-cards" data-testid="assistant-action-chips">
                    {msgAudits.map((aud) => (
                      <div key={aud.id} className={`vega-action-card status-${aud.status}`}>
                        <span className={`vega-risk-dot tier-${aud.riskTier}`}>R{aud.riskTier}</span>
                        <span className="vega-action-card-text" title={aud.outcome}>
                          {aud.summary}
                        </span>
                        {aud.reversible && !aud.undone && (
                          <button
                            type="button"
                            className="vega-undo-btn"
                            onClick={() => onUndoAuditEntry(aud.id)}
                            data-testid={`vega-undo-${aud.id}`}
                          >
                            <RotateCcw size={8} /> Vrátit
                          </button>
                        )}
                        {aud.undone && <span className="vega-undone-tag">Vráceno</span>}
                      </div>
                    ))}
                  </div>
                ) : (
                  msg.actionLabels &&
                  msg.actionLabels.length > 0 && (
                    <div className="vega-compact-chips" data-testid="assistant-action-chips">
                      {msg.actionLabels.map((label, idx) => (
                        <span key={`${msg.id}-act-${idx}`} className="vega-compact-chip">
                          <CheckCircle2 size={9} /> {label}
                        </span>
                      ))}
                    </div>
                  )
                )}
              </div>
            );
          })}
          {voiceState.transcript && (
            <div className="vega-compact-msg is-user is-draft">
              <div className="vega-compact-meta">
                <strong>Ty (hlas)</strong>
                <span>živě</span>
              </div>
              <p>{voiceState.transcript}</p>
            </div>
          )}
          {busy && (
            <div className="vega-compact-msg is-assistant is-thinking">
              <Sparkles size={10} /> {ASSISTANT_NAME} pracuje…
            </div>
          )}
          <div className="vega-chat-footer-actions">
            <button
              type="button"
              className="vega-tiny-link"
              onClick={onClearMessages}
              title="Vymazat konverzaci"
            >
              <Trash2 size={9} /> Vyčistit chat
            </button>
          </div>
          <div ref={messagesEndRef} />
        </div>
      )}

      {/* TAB 3: Plugin Management (Script Paths, Termux `which` Status & Dynamic Tools) strictly inside W01 */}
      {!activeApproval && activeTab === "tools" && (
        <div className="vega-tab-body vega-tools-body" data-testid="vega-installed-tools">
          <div className="vega-plugin-bar">
            <button
              type="button"
              className="vega-plugin-add-btn"
              onClick={() => {
                setShowPluginForm((v) => !v);
                setPluginError(null);
              }}
              data-testid="vega-w01-add-plugin-btn"
            >
              <Plus size={10} /> {showPluginForm ? "Zavřít" : "Skript / Plugin"}
            </button>
            <div className="vega-plugin-bar-right">
              {installedTools.some((t) => t.runner === "script" && t.scriptPath) && (
                <button
                  type="button"
                  className="vega-tiny-link"
                  onClick={onVerifyAllScripts}
                  title="Spustit `which` kontrolu spustitelnosti skriptů v Termuxu"
                  data-testid="vega-verify-scripts-btn"
                >
                  <RefreshCw size={8} /> which
                </button>
              )}
              <button
                type="button"
                className="vega-tiny-link"
                onClick={() => onOpenMemoryCenter("api")}
                title="Otevřít konfiguraci API nástrojů v pracovním panelu"
                data-testid="vega-w01-open-api-btn"
              >
                API <ExternalLink size={9} />
              </button>
            </div>
          </div>

          {showPluginForm && (
            <form
              className="vega-inline-plugin-form"
              onSubmit={handleSavePlugin}
              data-testid="vega-w01-plugin-form"
            >
              <input
                type="text"
                value={pluginName}
                onChange={(e) => setPluginName(e.target.value)}
                placeholder="Název pluginu (např. deploy_apk)"
                data-testid="vega-plugin-name-input"
              />
              <input
                type="text"
                value={pluginPath}
                onChange={(e) => setPluginPath(e.target.value)}
                placeholder="Cesta ke skriptu (např. ~/scripts/deploy.sh)"
                required
                data-testid="vega-plugin-path-input"
              />
              <div className="vega-inline-plugin-row">
                <select
                  value={pluginInterpreter}
                  onChange={(e) => setPluginInterpreter(e.target.value as VegaScriptInterpreter)}
                  aria-label="Interpret skriptu"
                >
                  <option value="auto">Auto</option>
                  <option value="bash">Bash</option>
                  <option value="python3">Python3</option>
                  <option value="node">Node</option>
                  <option value="tsx">TSX</option>
                </select>
                <button
                  type="submit"
                  className="vega-plugin-save-btn"
                  data-testid="vega-plugin-save-btn"
                >
                  Uložit
                </button>
              </div>
              {pluginError && <span className="vega-plugin-err">{pluginError}</span>}
            </form>
          )}

          {installedTools.length === 0 ? (
            <div className="vega-tools-empty">
              <strong>Žádné vlastní pluginy</strong>
              <span>
                Přidej cestu ke skriptu výše nebo napiš Veze „Přidej plugin ~/scripts/audit.sh“.
              </span>
            </div>
          ) : (
            installedTools.map((tool) => {
              const execStatus = tool.runner === "script" ? scriptStatuses[tool.name] : undefined;
              const badge = formatScriptWhichBadge(execStatus, tool.scriptPath);
              return (
                <div key={tool.name} className="vega-tool-row" data-testid={`vega-tool-${tool.name}`}>
                  <div className="vega-tool-info">
                    <div className="vega-tool-head">
                      <span className="vega-tool-kind">{tool.runner}</span>
                      <strong title={tool.description}>{tool.title}</strong>
                      {tool.runner === "script" && tool.scriptPath && (
                        <button
                          type="button"
                          className={`vega-script-status is-${badge.state}`}
                          onClick={() => onVerifyScript(tool)}
                          title={badge.title}
                          data-testid={`vega-script-status-${tool.name}`}
                          data-exec-state={badge.state}
                        >
                          <span className="vega-script-dot" aria-hidden="true" />
                          <span>{badge.label}</span>
                        </button>
                      )}
                    </div>
                    <small title={execStatus?.detail || tool.scriptPath || tool.description}>
                      {tool.scriptPath ? tool.scriptPath : tool.description}
                    </small>
                  </div>
                  <div className="vega-tool-actions">
                    {tool.runner === "script" && (
                      <button
                        type="button"
                        className="vega-tool-btn"
                        onClick={() => handleEditPlugin(tool)}
                        title={`Upravit cestu skriptu ${tool.title}`}
                        aria-label={`Upravit ${tool.title}`}
                      >
                        <Edit3 size={9} />
                      </button>
                    )}
                    <button
                      type="button"
                      className="vega-tool-btn run"
                      disabled={busy}
                      onClick={() => onRunInstalledTool(tool)}
                      title={`Spustit ${tool.title}`}
                      aria-label={`Spustit nástroj ${tool.title}`}
                    >
                      <Play size={9} />
                    </button>
                    <button
                      type="button"
                      className="vega-tool-btn del"
                      onClick={() => onRemoveInstalledTool(tool.name)}
                      title={`Odstranit ${tool.title}`}
                      aria-label={`Odstranit nástroj ${tool.title}`}
                    >
                      <X size={9} />
                    </button>
                  </div>
                </div>
              );
            })
          )}
        </div>
      )}

      {/* TAB 4: Dedicated Long-Term Memory (Stored Vector Chunks, Timestamps & Importance Scores) inside W01 */}
      {!activeApproval && activeTab === "long-term-memory" && (
        <div
          className="vega-tab-body vega-ltm-body"
          data-testid="vega-long-term-memory-tab"
        >
          <div className="vega-ltm-toolbar">
            <div className="vega-ltm-search-box">
              <Search size={9} className="vega-ltm-search-icon" />
              <input
                type="text"
                value={ltmQuery}
                onChange={(e) => setLtmQuery(e.target.value)}
                placeholder="Hledat vektorové chunky…"
                aria-label="Hledat v dlouhodobé paměti"
                data-testid="vega-ltm-search"
              />
            </div>
            <button
              type="button"
              className="vega-tiny-link"
              onClick={() =>
                setLtmSort((prev) => (prev === "importance" ? "timestamp" : "importance"))
              }
              title={
                ltmSort === "importance"
                  ? "Seřazeno dle důležitosti (přepnout na čas)"
                  : "Seřazeno dle času (přepnout na důležitost)"
              }
              data-testid="vega-ltm-sort"
            >
              {ltmSort === "importance" ? "Skóre" : "Čas"}
            </button>
            <button
              type="button"
              className="vega-tiny-link"
              onClick={onRefreshVectorChunks}
              disabled={vectorChunksLoading}
              title="Obnovit uložené vektorové chunky"
              aria-label="Obnovit vektorové chunky"
              data-testid="vega-ltm-refresh"
            >
              <RefreshCw size={8} />
            </button>
          </div>

          <div className="vega-ltm-list" data-testid="vega-vector-chunk-list">
            {vectorChunksLoading && filteredVectorChunks.length === 0 ? (
              <div className="vega-tools-empty">
                <strong>Načítám vektorovou paměť…</strong>
              </div>
            ) : filteredVectorChunks.length === 0 ? (
              <div className="vega-tools-empty">
                <strong>Žádné vektorové chunky</strong>
                <span>
                  {ltmQuery
                    ? "Hledání neodpovídá žádný uložený chunk."
                    : "Zatím nebyly uloženy žádné dlouhodobé paměti."}
                </span>
              </div>
            ) : (
              filteredVectorChunks.map((chunk) => {
                const importancePct = Math.round(chunk.importanceScore * 100);
                const tierClass =
                  importancePct >= 85
                    ? "is-high"
                    : importancePct >= 65
                      ? "is-mid"
                      : "is-low";
                return (
                  <div
                    key={chunk.id}
                    className="vega-ltm-chunk"
                    data-testid="vega-vector-chunk"
                    data-chunk-id={chunk.id}
                  >
                    <div className="vega-ltm-chunk-head">
                      <span className={`vega-ltm-scope scope-${chunk.scope}`}>
                        {chunk.scope}
                      </span>
                      <strong title={chunk.title}>{chunk.title}</strong>
                      <span
                        className={`vega-ltm-score ${tierClass}`}
                        title={`Skóre důležitosti: ${chunk.importanceScore.toFixed(2)} (${importancePct} %)`}
                        data-testid="vega-chunk-importance"
                      >
                        {importancePct}%
                      </span>
                    </div>
                    <p className="vega-ltm-chunk-text" title={chunk.content}>
                      {chunk.content}
                    </p>
                    <div className="vega-ltm-chunk-meta">
                      <div className="vega-ltm-bar-track" aria-hidden="true">
                        <div
                          className={`vega-ltm-bar-fill ${tierClass}`}
                          style={{ width: `${Math.max(8, importancePct)}%` }}
                        />
                      </div>
                      <code
                        className="vega-ltm-vec"
                        title={`${chunk.vectorDimensions}D embedding: ${chunk.vectorSignature}`}
                      >
                        {chunk.vectorDimensions}D {chunk.vectorSignature}
                        {typeof chunk.similarity === "number"
                          ? ` · ${Math.round(chunk.similarity * 100)}%`
                          : ""}
                      </code>
                      <span
                        className="vega-ltm-time"
                        title={chunk.timestamp}
                        data-testid="vega-chunk-timestamp"
                      >
                        <Clock size={8} /> {formatChunkTimestamp(chunk.timestamp)}
                      </span>
                    </div>
                  </div>
                );
              })
            )}
          </div>

          <div className="vega-ltm-footer">
            <span>
              {filteredVectorChunks.length} / {vectorChunks.length} chunků · 16D vec
            </span>
            <button
              type="button"
              className="vega-tiny-link"
              onClick={() => onOpenMemoryCenter("memory")}
              data-testid="vega-ltm-open-center-btn"
            >
              Centrum <ExternalLink size={8} />
            </button>
          </div>
        </div>
      )}

      {/* TAB 4: Compact Audit ("Co asistent změnil"), Undo & Memory Quick View inside W01 */}
      {!activeApproval && activeTab === "memory" && (
        <div className="vega-tab-body vega-memory-mini" data-testid="vega-w01-memory-mini">
          <div className="vega-mem-stat-line">
            <span>Paměť / Router</span>
            <strong className={memoryMeta?.enabled === false ? "is-off" : "is-on"}>
              {memoryMeta
                ? `${memoryMeta.latencyMs} ms · ${memoryMeta.routedToolsCount ?? 6}/${memoryMeta.totalToolsCount ?? 23} nástrojů`
                : "FTS5 < 20 ms"}
            </strong>
          </div>
          <div className="vega-audit-list" data-testid="vega-audit-list">
            {auditLog.length === 0 ? (
              <span className="vega-audit-empty">Zatím žádné zaznamenané akce.</span>
            ) : (
              auditLog.slice(0, 5).map((entry) => (
                <div key={entry.id} className={`vega-audit-row status-${entry.status}`}>
                  <span className={`vega-risk-dot tier-${entry.riskTier}`}>R{entry.riskTier}</span>
                  <span className="vega-audit-text" title={`${entry.timestamp} · ${entry.outcome}`}>
                    {entry.summary}
                  </span>
                  {entry.reversible && !entry.undone ? (
                    <button
                      type="button"
                      className="vega-undo-btn"
                      onClick={() => onUndoAuditEntry(entry.id)}
                      data-testid={`vega-audit-undo-${entry.id}`}
                    >
                      <RotateCcw size={8} /> Vrátit
                    </button>
                  ) : (
                    <span className="vega-audit-status">
                      {entry.undone ? "vráceno" : entry.status}
                    </span>
                  )}
                </div>
              ))
            )}
          </div>
          <div className="vega-mem-quick-actions">
            <button
              type="button"
              className="vega-plugin-add-btn"
              onClick={() => onOpenMemoryCenter("memory")}
              data-testid="vega-open-memory-center-btn"
            >
              <Brain size={10} /> Paměť & Skilly
            </button>
            <button
              type="button"
              className="vega-plugin-add-btn"
              onClick={() => onOpenMemoryCenter("api")}
              data-testid="vega-open-api-center-btn"
            >
              <ExternalLink size={10} /> API Prostředí
            </button>
          </div>
        </div>
      )}

      {/* Direct Input + Voice Bar strictly inside W01 */}
      <form className="vega-command-bar" onSubmit={handleSubmit}>
        <button
          type="button"
          className={`vega-mic-btn ${voiceState.active ? "active" : ""}`}
          onClick={onToggleVoice}
          title={voiceState.active ? "Ukončit hlasový režim" : `Mluvit s ${ASSISTANT_NAME}`}
          aria-label={voiceState.active ? "Ukončit hlas" : "Mluvit"}
          data-testid="vega-talk-btn"
        >
          {voiceState.active ? <MicOff size={11} /> : <Mic size={11} />}
        </button>

        <input
          id="vega-w01-input"
          type="text"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder={
            activeTab === "tools"
              ? "Napiš plugin nebo cestu ke skriptu…"
              : `Příkaz nebo prompt pro agenty…`
          }
          aria-label={`Příkaz pro ${ASSISTANT_NAME}`}
          disabled={busy}
          data-testid="vega-input"
        />

        <button
          type="submit"
          className="vega-send-btn"
          disabled={busy || !input.trim()}
          aria-label={`Odeslat ${ASSISTANT_NAME}`}
          data-testid="vega-send-btn"
        >
          <Send size={11} />
        </button>
      </form>
    </div>
  );
}
