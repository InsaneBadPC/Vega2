import { useCallback, useEffect, useRef, useState } from "react";
import {
  Brain,
  CheckCircle2,
  Database,
  Globe,
  Pin,
  Play,
  Plus,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Trash2,
  Wrench,
  X,
} from "lucide-react";
import { buildAssistantEndpoint } from "@/lib/assistantApi";
import type { ApiHttpMethod, ApiToolProfile } from "@/lib/apiToolsConfig";
import { resolveApiToolUrl } from "@/lib/apiToolsConfig";
import {
  formatScriptWhichBadge,
  probeTermuxToolInstallers,
  type ScriptExecutableStatus,
  type TermuxToolInstallerStatus,
} from "@/lib/termux";
import type { VegaInstalledTool, VegaScriptInterpreter } from "@/lib/vegaDynamicTools";

export type MemoryCenterTab = "memory" | "skills" | "plugins" | "api";

type MemoryItemDto = {
  id: string;
  type: string;
  scope: "global" | "project" | "agent";
  scopeKey: string;
  title: string;
  text: string;
  tags: string[];
  pinned: boolean;
  confidence: number;
  decayScore: number;
  updatedAt: string;
};

type EpisodeDto = {
  id: string;
  agentId: string;
  summary: string;
  toolsUsed: string[];
  outcome: string;
  createdAt: string;
};

type SkillDto = {
  name: string;
  title: string;
  description: string;
  status: "draft" | "probation" | "active" | "disabled";
  hasScripts: boolean;
  scriptPaths: string[];
  scriptHash: string | null;
  approvedScriptHash: string | null;
  permissions: {
    fsRead?: string[];
    fsWrite?: string[];
    network?: string[];
    exec?: string[];
    env?: string[];
  };
  totalSuccesses: number;
  totalFailures: number;
  successRate: number;
  requiresApproval: boolean;
  approvalReason?: string;
};

type MemoryStateDto = {
  enabled: boolean;
  agentHome: string;
  mcpCommand: string;
  metrics: {
    totalMemories: number;
    totalEpisodes: number;
    totalSkills: number;
    pendingApprovals: number;
    avgRetrievalLatencyMs: number;
    lastRetrievalLatencyMs: number;
    lastInjectedTokens: number;
    extractorAcceptanceRate: number;
    extractorRejectedSecret: number;
  };
  memories: MemoryItemDto[];
  episodes: EpisodeDto[];
  skills: SkillDto[];
  modelsConfig: {
    roles: Record<"chat" | "extractor" | "curator", { primary: string; fallbacks: string[] }>;
    profiles: Record<string, { id: string; label: string; provider: string; model_id: string }>;
  };
};

export type MemorySkillsDrawerProps = {
  initialTab?: MemoryCenterTab;
  installedTools: VegaInstalledTool[];
  scriptStatuses?: Record<string, ScriptExecutableStatus>;
  apiTools: ApiToolProfile[];
  batteryCharging: boolean;
  termuxCwd: string;
  onClose: () => void;
  onRunPlugin: (tool: VegaInstalledTool) => void;
  onUpsertPlugin: (tool: Partial<VegaInstalledTool>) => VegaInstalledTool | null;
  onRemovePlugin: (name: string) => void;
  onVerifyScript?: (tool: VegaInstalledTool) => void;
  onVerifyAllScripts?: () => void;
  onUpsertApiTool: (profile: Partial<ApiToolProfile>) => ApiToolProfile | null;
  onToggleApiTool: (id: string) => void;
  onRemoveApiTool: (id: string) => void;
  onNotify: (msg: string) => void;
};

export default function MemorySkillsDrawer({
  initialTab = "memory",
  installedTools,
  scriptStatuses = {},
  apiTools,
  batteryCharging,
  termuxCwd,
  onClose,
  onRunPlugin,
  onUpsertPlugin,
  onRemovePlugin,
  onVerifyScript,
  onVerifyAllScripts,
  onUpsertApiTool,
  onToggleApiTool,
  onRemoveApiTool,
  onNotify,
}: MemorySkillsDrawerProps) {
  const [tab, setTab] = useState<MemoryCenterTab>(initialTab);
  const [state, setState] = useState<MemoryStateDto | null>(null);
  const [loading, setLoading] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  // Memory creation form
  const [memTitle, setMemTitle] = useState("");
  const [memText, setMemText] = useState("");
  const [memScope, setMemScope] = useState<"global" | "project" | "agent">("project");
  const [memType, setMemType] = useState("fact");
  const [memPinned, setMemPinned] = useState(false);

  // Plugin (script path) form
  const [plName, setPlName] = useState("");
  const [plPath, setPlPath] = useState("");
  const [plInterp, setPlInterp] = useState<VegaScriptInterpreter>("auto");
  const [plArgs, setPlArgs] = useState("");
  const [plDesc, setPlDesc] = useState("");
  const [installers, setInstallers] = useState<TermuxToolInstallerStatus[]>([]);

  // API Environment form
  const [apiName, setApiName] = useState("");
  const [apiBaseUrl, setApiBaseUrl] = useState("");
  const [apiPath, setApiPath] = useState("");
  const [apiMethod, setApiMethod] = useState<ApiHttpMethod>("GET");
  const [apiAuthEnv, setApiAuthEnv] = useState("");
  const [apiTimeout, setApiTimeout] = useState("8000");
  const [apiDesc, setApiDesc] = useState("");
  const [apiTestResult, setApiTestResult] = useState<Record<string, string>>({});

  useEffect(() => {
    setTab(initialTab);
  }, [initialTab]);

  const fetchMemoryState = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch(buildAssistantEndpoint("/api/memory/state"));
      if (res.ok) {
        const data = (await res.json()) as MemoryStateDto;
        setState(data);
      }
    } catch {
      setStatusMsg("Backend paměti je offline (použij lokální pluginy / API profily).");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void fetchMemoryState();
  }, [fetchMemoryState]);

  const onVerifyAllScriptsRef = useRef(onVerifyAllScripts);
  onVerifyAllScriptsRef.current = onVerifyAllScripts;

  useEffect(() => {
    if (tab === "plugins") {
      void probeTermuxToolInstallers(termuxCwd).then((res) => setInstallers(res.installers));
      onVerifyAllScriptsRef.current?.();
    }
  }, [tab, termuxCwd]);

  const handleToggleMemory = async () => {
    if (!state) return;
    const nextEnabled = !state.enabled;
    const res = await fetch(buildAssistantEndpoint("/api/memory/toggle"), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ enabled: nextEnabled }),
    });
    if (res.ok) {
      onNotify(nextEnabled ? "Víceúrovňová paměť zapnuta" : "Víceúrovňová paměť vypnuta");
      await fetchMemoryState();
    }
  };

  const handleAddMemory = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!memText.trim()) return;
    const res = await fetch(buildAssistantEndpoint("/api/memory/items"), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        title: memTitle.trim() || memText.trim().slice(0, 52),
        text: memText.trim(),
        scope: memScope,
        type: memType,
        pinned: memPinned,
        confidence: 0.96,
      }),
    });
    const data = (await res.json()) as { ok?: boolean; error?: string };
    if (!res.ok || !data.ok) {
      setStatusMsg(`Odmítnuto: ${data.error || "neplatná položka"}`);
      return;
    }
    setMemTitle("");
    setMemText("");
    setMemPinned(false);
    setStatusMsg("Uloženo do Markdown paměti a FTS5 indexu.");
    await fetchMemoryState();
  };

  const handleTogglePin = async (item: MemoryItemDto) => {
    await fetch(buildAssistantEndpoint(`/api/memory/items/${encodeURIComponent(item.id)}`), {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ pinned: !item.pinned }),
    });
    await fetchMemoryState();
  };

  const handleDeleteMemory = async (id: string) => {
    await fetch(buildAssistantEndpoint(`/api/memory/items/${encodeURIComponent(id)}`), {
      method: "DELETE",
    });
    await fetchMemoryState();
  };

  const handleRebuildIndex = async () => {
    const res = await fetch(buildAssistantEndpoint("/api/memory/rebuild"), { method: "POST" });
    if (res.ok) {
      const data = (await res.json()) as { memoriesIndexed: number; skillsIndexed: number };
      const msg = `Index přestavěn z Markdownu (${data.memoriesIndexed} pamětí, ${data.skillsIndexed} skillů).`;
      setStatusMsg(msg);
      onNotify(msg);
      await fetchMemoryState();
    }
  };

  const handleConsolidate = async () => {
    const res = await fetch(buildAssistantEndpoint("/api/memory/consolidate"), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ isCharging: batteryCharging || true, isIdle: true }),
    });
    if (res.ok) {
      const data = (await res.json()) as {
        report: {
          ran: boolean;
          skippedReason?: string;
          mergedDuplicates: number;
          prunedEpisodes: number;
          indexIntegrityOk: boolean;
        };
      };
      const r = data.report;
      setStatusMsg(
        r.ran
          ? `Konsolidace hotova: sloučeno ${r.mergedDuplicates}, pročištěno ${r.prunedEpisodes} epizod, integrita ${r.indexIntegrityOk ? "OK" : "OPRAVENA"}.`
          : r.skippedReason || "Konsolidace přeskočena."
      );
      await fetchMemoryState();
    }
  };

  const handleSwitchChatModel = async (profileId: string) => {
    const res = await fetch(buildAssistantEndpoint("/api/models/switch"), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ role: "chat", profileId }),
    });
    if (res.ok) {
      onNotify(`Aktivní model přepnut na ${profileId}`);
      await fetchMemoryState();
    }
  };

  const handleApproveSkill = async (name: string) => {
    const res = await fetch(
      buildAssistantEndpoint(`/api/skills/${encodeURIComponent(name)}/approve`),
      { method: "POST" }
    );
    if (res.ok) {
      onNotify(`Skill '${name}' schválen a aktivován (SHA-256 potvrzen).`);
      await fetchMemoryState();
    }
  };

  const handleSetSkillStatus = async (name: string, status: SkillDto["status"]) => {
    const res = await fetch(
      buildAssistantEndpoint(`/api/skills/${encodeURIComponent(name)}/status`),
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status }),
      }
    );
    const data = (await res.json()) as { ok?: boolean; error?: string };
    if (!res.ok || !data.ok) {
      setStatusMsg(data.error || "Změna stavu selhala.");
      return;
    }
    await fetchMemoryState();
  };

  const handleSavePlugin = (e: React.FormEvent) => {
    e.preventDefault();
    const saved = onUpsertPlugin({
      name: plName.trim() || undefined,
      title: plName.trim() || undefined,
      scriptPath: plPath.trim(),
      interpreter: plInterp,
      argsTemplate: plArgs.trim() || undefined,
      description: plDesc.trim() || `Vlastní skriptový plugin (${plPath.trim()})`,
      runner: "script",
    });
    if (!saved) {
      setStatusMsg("Neplatná cesta ke skriptu (zadej např. ~/scripts/deploy.sh).");
      return;
    }
    setPlName("");
    setPlPath("");
    setPlArgs("");
    setPlDesc("");
    setStatusMsg(`Plugin uložen: ${saved.title} (${saved.scriptPath})`);
  };

  const handleSaveApiProfile = (e: React.FormEvent) => {
    e.preventDefault();
    const saved = onUpsertApiTool({
      name: apiName.trim() || undefined,
      title: apiName.trim() || undefined,
      baseUrl: apiBaseUrl.trim(),
      pathTemplate: apiPath.trim(),
      method: apiMethod,
      authEnvVar: apiAuthEnv.trim() || undefined,
      authHeaderName: apiAuthEnv.trim() ? "Authorization" : undefined,
      authPrefix: apiAuthEnv.trim() ? "Bearer" : undefined,
      timeoutMs: Number(apiTimeout) || 8000,
      description: apiDesc.trim() || `API profil ${apiName.trim()}`,
      enabled: true,
    });
    if (!saved) {
      setStatusMsg("Neplatná veřejná URL adresa API (localhost a privátní IP jsou blokovány).");
      return;
    }
    setApiName("");
    setApiBaseUrl("");
    setApiPath("");
    setApiAuthEnv("");
    setApiDesc("");
    setStatusMsg(`API profil uložen: ${saved.title}`);
  };

  const handleTestApiProfile = async (profile: ApiToolProfile) => {
    const sampleArgs: Record<string, string> =
      profile.name === "currency_rates_api"
        ? { from: "EUR", to: "CZK" }
        : profile.name === "github_latest_release"
          ? { owner: "insanebad", repo: "Insane_UI" }
          : {};
    const url = resolveApiToolUrl(profile, sampleArgs);
    if (!url) {
      setApiTestResult((prev) => ({ ...prev, [profile.id]: "Neplatná URL" }));
      return;
    }
    setApiTestResult((prev) => ({ ...prev, [profile.id]: "Volám API…" }));
    try {
      const res = await fetch(buildAssistantEndpoint("/api/assistant/fetch-proxy"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          url,
          method: profile.method,
          headers: profile.headers,
          timeoutMs: profile.timeoutMs,
          authEnvVar: profile.authEnvVar,
          authHeaderName: profile.authHeaderName,
          authPrefix: profile.authPrefix,
        }),
      });
      const data = (await res.json()) as { status?: number; body?: string; error?: string };
      setApiTestResult((prev) => ({
        ...prev,
        [profile.id]: res.ok
          ? `HTTP ${data.status ?? 200}: ${(data.body ?? "").slice(0, 140)}`
          : `Chyba: ${data.error || res.status}`,
      }));
    } catch {
      setApiTestResult((prev) => ({ ...prev, [profile.id]: "Proxy nedostupná" }));
    }
  };

  const pendingApprovals = state?.skills.filter((s) => s.requiresApproval) ?? [];

  return (
    <div
      className="subview-drawer memory-drawer"
      data-testid="memory-skills-drawer"
      onClick={(e) => e.stopPropagation()}
    >
      <div className="subview-header">
        <strong>
          <Brain size={14} /> Paměť, Skilly, Pluginy & API Prostředí
        </strong>
        <button type="button" className="panel-close" onClick={onClose} aria-label="Zavřít správce">
          <X size={13} />
        </button>
      </div>

      {/* 4 Sub-tabs */}
      <div className="mem-tabs" role="tablist">
        <button
          type="button"
          className={`mem-tab-btn ${tab === "memory" ? "active" : ""}`}
          onClick={() => setTab("memory")}
          data-testid="mem-tab-memory"
        >
          <Database size={11} /> Paměť ({state?.metrics.totalMemories ?? 0})
        </button>
        <button
          type="button"
          className={`mem-tab-btn ${tab === "skills" ? "active" : ""}`}
          onClick={() => setTab("skills")}
          data-testid="mem-tab-skills"
        >
          <Sparkles size={11} /> Skilly
          {pendingApprovals.length > 0 && (
            <span className="mem-badge warn">{pendingApprovals.length}</span>
          )}
        </button>
        <button
          type="button"
          className={`mem-tab-btn ${tab === "plugins" ? "active" : ""}`}
          onClick={() => setTab("plugins")}
          data-testid="mem-tab-plugins"
        >
          <Wrench size={11} /> Pluginy ({installedTools.length})
        </button>
        <button
          type="button"
          className={`mem-tab-btn ${tab === "api" ? "active" : ""}`}
          onClick={() => setTab("api")}
          data-testid="mem-tab-api"
        >
          <Globe size={11} /> API Prostředí ({apiTools.length})
        </button>
      </div>

      {statusMsg && (
        <div className="mem-status-banner" data-testid="mem-status-banner">
          <span>{statusMsg}</span>
          <button type="button" onClick={() => setStatusMsg(null)} aria-label="Zavřít hlášení">
            <X size={11} />
          </button>
        </div>
      )}

      {/* TAB 1: MULTI-LEVEL MEMORY */}
      {tab === "memory" && (
        <div className="mem-pane" data-testid="mem-pane-memory">
          <div className="mem-toolbar">
            <button
              type="button"
              className={`mem-action-btn ${state?.enabled ? "is-on" : ""}`}
              onClick={() => void handleToggleMemory()}
              data-testid="mem-toggle-flag-btn"
            >
              Paměť: {state?.enabled ? "ZAPNUTA" : "VYPNUTA"}
            </button>
            <button
              type="button"
              className="mem-action-btn"
              onClick={() => void handleRebuildIndex()}
              data-testid="mem-rebuild-index-btn"
            >
              <RefreshCw size={11} /> Přestavět index
            </button>
            <button
              type="button"
              className="mem-action-btn"
              onClick={() => void handleConsolidate()}
              data-testid="mem-consolidate-btn"
            >
              Konsolidovat
            </button>
            {state?.modelsConfig && (
              <label className="mem-model-select">
                <span>Model:</span>
                <select
                  value={state.modelsConfig.roles.chat.primary}
                  onChange={(e) => void handleSwitchChatModel(e.target.value)}
                  data-testid="mem-model-select"
                >
                  {Object.values(state.modelsConfig.profiles)
                    .filter((p) => p.provider === "gemini" || p.id === "local-vega-offline")
                    .map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.label}
                      </option>
                    ))}
                </select>
              </label>
            )}
          </div>

          {state && (
            <div className="mem-metrics-strip">
              <span>Latence: <strong>{state.metrics.lastRetrievalLatencyMs} ms</strong></span>
              <span>Kontext: <strong>{state.metrics.lastInjectedTokens} / 900 tok</strong></span>
              <span>Epizody: <strong>{state.metrics.totalEpisodes}</strong></span>
              <span>MCP: <code>{state.mcpCommand}</code></span>
            </div>
          )}

          <form className="mem-form" onSubmit={(e) => void handleAddMemory(e)}>
            <div className="mem-form-row">
              <input
                type="text"
                value={memTitle}
                onChange={(e) => setMemTitle(e.target.value)}
                placeholder="Nadpis paměti (např. Preferovaný styl kódu)"
                data-testid="mem-new-title"
              />
              <select value={memScope} onChange={(e) => setMemScope(e.target.value as "global" | "project" | "agent")}>
                <option value="global">Global</option>
                <option value="project">Project</option>
                <option value="agent">Agent</option>
              </select>
              <select value={memType} onChange={(e) => setMemType(e.target.value)}>
                <option value="fact">Fakt</option>
                <option value="preference">Preference</option>
                <option value="decision">Rozhodnutí</option>
                <option value="architecture">Architektura</option>
                <option value="constraint">Omezení</option>
              </select>
            </div>
            <div className="mem-form-row">
              <input
                type="text"
                value={memText}
                onChange={(e) => setMemText(e.target.value)}
                placeholder="Trvalá informace k uložení do ~/.agent/memory (tajemství jsou blokována)…"
                required
                data-testid="mem-new-text"
              />
              <label className="mem-check">
                <input
                  type="checkbox"
                  checked={memPinned}
                  onChange={(e) => setMemPinned(e.target.checked)}
                />
                Připnout
              </label>
              <button type="submit" className="mem-primary-btn" data-testid="mem-save-btn">
                <Plus size={11} /> Uložit
              </button>
            </div>
          </form>

          <div className="mem-list">
            {loading && !state ? (
              <p className="mem-empty">Načítám paměť…</p>
            ) : (
              (state?.memories ?? []).map((item) => (
                <div key={item.id} className="mem-card" data-testid={`mem-item-${item.id}`}>
                  <div className="mem-card-head">
                    <span className={`mem-scope-tag scope-${item.scope}`}>
                      {item.scope}/{item.type}
                    </span>
                    <strong>{item.title}</strong>
                    <div className="mem-card-actions">
                      <button
                        type="button"
                        className={`mem-icon-btn ${item.pinned ? "is-pinned" : ""}`}
                        onClick={() => void handleTogglePin(item)}
                        title={item.pinned ? "Odepnout z core prefixu" : "Připnout do core prefixu"}
                      >
                        <Pin size={11} />
                      </button>
                      <button
                        type="button"
                        className="mem-icon-btn del"
                        onClick={() => void handleDeleteMemory(item.id)}
                        title="Smazat položku paměti"
                      >
                        <Trash2 size={11} />
                      </button>
                    </div>
                  </div>
                  <p>{item.text}</p>
                </div>
              ))
            )}
          </div>

          {state && state.episodes.length > 0 && (
            <div className="mem-episodes-box">
              <h4>Poslední epizody (bez LLM)</h4>
              {state.episodes.slice(0, 5).map((ep) => (
                <div key={ep.id} className="mem-ep-row">
                  <span className="mem-scope-tag">{ep.agentId}</span>
                  <span>{ep.summary}</span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* TAB 2: SKILLS & SCRIPT APPROVAL QUEUE */}
      {tab === "skills" && (
        <div className="mem-pane" data-testid="mem-pane-skills">
          {pendingApprovals.length > 0 && (
            <div className="mem-approval-queue">
              <h4>
                <ShieldAlert size={13} /> Fronta schválení (skripty & návrhy)
              </h4>
              {pendingApprovals.map((sk) => (
                <div key={sk.name} className="mem-card is-pending" data-testid={`skill-approval-${sk.name}`}>
                  <div className="mem-card-head">
                    <span className="mem-scope-tag warn">{sk.hasScripts ? "SKRIPT" : "DRAFT"}</span>
                    <strong>{sk.title}</strong>
                    <button
                      type="button"
                      className="mem-primary-btn"
                      onClick={() => void handleApproveSkill(sk.name)}
                      data-testid={`approve-skill-${sk.name}`}
                    >
                      <ShieldCheck size={11} /> Schválit & aktivovat
                    </button>
                  </div>
                  <p>{sk.description}</p>
                  {sk.approvalReason && <small className="mem-warn-note">{sk.approvalReason}</small>}
                  {sk.hasScripts && (
                    <div className="mem-script-manifest">
                      <span>Skripty: <code>{sk.scriptPaths.join(", ")}</code></span>
                      <span>SHA-256: <code>{sk.scriptHash?.slice(0, 18)}…</code></span>
                      {sk.permissions.exec && sk.permissions.exec.length > 0 && (
                        <span>Oprávnění exec: <code>{sk.permissions.exec.join(", ")}</code></span>
                      )}
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}

          <div className="mem-list">
            {(state?.skills ?? []).map((sk) => (
              <div key={sk.name} className="mem-card" data-testid={`skill-card-${sk.name}`}>
                <div className="mem-card-head">
                  <span className={`mem-scope-tag status-${sk.status}`}>{sk.status}</span>
                  <strong>{sk.title}</strong>
                  <span className="mem-stat-chip">
                    <CheckCircle2 size={10} /> {sk.totalSuccesses}× ({Math.round(sk.successRate * 100)} %)
                  </span>
                  <div className="mem-card-actions">
                    {sk.status !== "disabled" ? (
                      <button
                        type="button"
                        className="mem-action-btn"
                        onClick={() => void handleSetSkillStatus(sk.name, "disabled")}
                      >
                        Zakázat
                      </button>
                    ) : (
                      <button
                        type="button"
                        className="mem-action-btn"
                        onClick={() => void handleApproveSkill(sk.name)}
                      >
                        Povolit
                      </button>
                    )}
                  </div>
                </div>
                <p>{sk.description}</p>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* TAB 3: PLUGIN MANAGEMENT (SCRIPT PATHS & TERMUX TOOLING) */}
      {tab === "plugins" && (
        <div className="mem-pane" data-testid="mem-pane-plugins">
          <div className="mem-metrics-strip">
            <span>Termux CLI instalátory:</span>
            {installers.map((inst) => (
              <span key={inst.installer} className={`mem-scope-tag ${inst.available ? "status-active" : ""}`}>
                {inst.installer} {inst.available ? "✓" : "—"}
              </span>
            ))}
          </div>

          <form className="mem-form" onSubmit={handleSavePlugin} data-testid="drawer-plugin-form">
            <div className="mem-form-row">
              <input
                type="text"
                value={plName}
                onChange={(e) => setPlName(e.target.value)}
                placeholder="Název pluginu (např. backup_workspace)"
                data-testid="drawer-plugin-name"
              />
              <input
                type="text"
                value={plPath}
                onChange={(e) => setPlPath(e.target.value)}
                placeholder="Cesta ke skriptu (např. ~/scripts/backup.sh)"
                required
                data-testid="drawer-plugin-path"
              />
              <select
                value={plInterp}
                onChange={(e) => setPlInterp(e.target.value as VegaScriptInterpreter)}
              >
                <option value="auto">Auto</option>
                <option value="bash">Bash</option>
                <option value="sh">Sh</option>
                <option value="python3">Python3</option>
                <option value="node">Node</option>
                <option value="tsx">TSX</option>
              </select>
            </div>
            <div className="mem-form-row">
              <input
                type="text"
                value={plArgs}
                onChange={(e) => setPlArgs(e.target.value)}
                placeholder="Šablona argumentů (volitelné, např. --env {{target}})"
              />
              <input
                type="text"
                value={plDesc}
                onChange={(e) => setPlDesc(e.target.value)}
                placeholder="Popis schopnosti pro Vegu"
              />
              <button type="submit" className="mem-primary-btn" data-testid="drawer-plugin-save">
                <Plus size={11} /> Uložit plugin
              </button>
            </div>
          </form>

          <div className="mem-list">
            {installedTools.length === 0 ? (
              <p className="mem-empty">
                Zatím nejsou přidané žádné vlastní pluginy. Zadej cestu ke skriptu výše.
              </p>
            ) : (
              installedTools.map((tool) => {
                const st = tool.runner === "script" ? scriptStatuses[tool.name] : undefined;
                const badge = formatScriptWhichBadge(st, tool.scriptPath);
                return (
                  <div key={tool.name} className="mem-card">
                    <div className="mem-card-head">
                      <span className="mem-scope-tag">{tool.runner}</span>
                      <strong>{tool.title}</strong>
                      {tool.runner === "script" && tool.scriptPath && (
                        <button
                          type="button"
                          className={`vega-script-status is-${badge.state}`}
                          onClick={() => onVerifyScript?.(tool)}
                          title={badge.title}
                          data-testid={`drawer-script-status-${tool.name}`}
                        >
                          <span className="vega-script-dot" aria-hidden="true" />
                          <span>{badge.label}</span>
                        </button>
                      )}
                      <div className="mem-card-actions">
                        <button
                          type="button"
                          className="mem-action-btn"
                          onClick={() => onRunPlugin(tool)}
                        >
                          <Play size={10} /> Spustit
                        </button>
                        <button
                          type="button"
                          className="mem-icon-btn del"
                          onClick={() => onRemovePlugin(tool.name)}
                          title="Odstranit plugin"
                        >
                          <Trash2 size={11} />
                        </button>
                      </div>
                    </div>
                    <p>
                      {tool.scriptPath ? <code>{tool.scriptPath}</code> : null}{" "}
                      {tool.description}
                    </p>
                  </div>
                );
              })
            )}
          </div>
        </div>
      )}

      {/* TAB 4: CONFIGURABLE API TOOLS ENVIRONMENT */}
      {tab === "api" && (
        <div className="mem-pane" data-testid="mem-pane-api">
          <form className="mem-form" onSubmit={handleSaveApiProfile} data-testid="api-env-form">
            <div className="mem-form-row">
              <input
                type="text"
                value={apiName}
                onChange={(e) => setApiName(e.target.value)}
                placeholder="Název API nástroje (např. weather_api)"
                required
                data-testid="api-name-input"
              />
              <input
                type="text"
                value={apiBaseUrl}
                onChange={(e) => setApiBaseUrl(e.target.value)}
                placeholder="Base URL (https://api.example.com)"
                required
                data-testid="api-baseurl-input"
              />
              <select
                value={apiMethod}
                onChange={(e) => setApiMethod(e.target.value as ApiHttpMethod)}
              >
                <option value="GET">GET</option>
                <option value="POST">POST</option>
                <option value="PUT">PUT</option>
                <option value="DELETE">DELETE</option>
              </select>
            </div>
            <div className="mem-form-row">
              <input
                type="text"
                value={apiPath}
                onChange={(e) => setApiPath(e.target.value)}
                placeholder="Cesta/dotaz (např. /v1/items?q={{query}})"
                data-testid="api-path-input"
              />
              <input
                type="text"
                value={apiAuthEnv}
                onChange={(e) => setApiAuthEnv(e.target.value)}
                placeholder="Auth ENV proměnná (např. GITHUB_TOKEN)"
              />
              <input
                type="number"
                value={apiTimeout}
                onChange={(e) => setApiTimeout(e.target.value)}
                placeholder="Timeout ms"
                min={1500}
                max={20000}
                style={{ width: 88 }}
              />
            </div>
            <div className="mem-form-row">
              <input
                type="text"
                value={apiDesc}
                onChange={(e) => setApiDesc(e.target.value)}
                placeholder="Popis účelu API pro Vegu"
              />
              <button type="submit" className="mem-primary-btn" data-testid="api-save-btn">
                <Plus size={11} /> Uložit API profil
              </button>
            </div>
          </form>

          <div className="mem-list">
            {apiTools.map((profile) => (
              <div key={profile.id} className="mem-card" data-testid={`api-profile-${profile.name}`}>
                <div className="mem-card-head">
                  <span className="mem-scope-tag">{profile.method}</span>
                  <strong>{profile.title}</strong>
                  <code className="mem-code-inline">{profile.name}</code>
                  <div className="mem-card-actions">
                    <button
                      type="button"
                      className={`mem-action-btn ${profile.enabled ? "is-on" : ""}`}
                      onClick={() => onToggleApiTool(profile.id)}
                    >
                      {profile.enabled ? "Aktivní" : "Vypnuto"}
                    </button>
                    <button
                      type="button"
                      className="mem-action-btn"
                      onClick={() => void handleTestApiProfile(profile)}
                      data-testid={`test-api-${profile.name}`}
                    >
                      <Play size={10} /> Test
                    </button>
                    <button
                      type="button"
                      className="mem-icon-btn del"
                      onClick={() => onRemoveApiTool(profile.id)}
                      title="Smazat API profil"
                    >
                      <Trash2 size={11} />
                    </button>
                  </div>
                </div>
                <p>
                  <code>{profile.baseUrl}{profile.pathTemplate}</code>
                  {profile.authEnvVar ? ` · Auth env: ${profile.authEnvVar}` : ""} · {profile.timeoutMs} ms
                </p>
                {apiTestResult[profile.id] && (
                  <small className="mem-test-out">{apiTestResult[profile.id]}</small>
                )}
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
