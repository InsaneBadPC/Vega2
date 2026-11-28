import { useState, type CSSProperties } from "react";
import {
  Check,
  KeyRound,
  Loader2,
  RotateCcw,
  Server,
  Trash2,
  X,
} from "lucide-react";
import {
  checkAssistantBackendHealth,
  getActiveAssistantBaseUrl,
  getSavedAssistantBackendUrl,
  normalizeBackendUrl,
  saveAssistantBackendUrl,
} from "@/lib/assistantApi";
import { summarizeAgentSessions, resetAgentSession, resetAllAgentSessions } from "@/lib/agentSessions";
import { getVegaApiToken, setVegaApiToken } from "@/lib/termux";

type TestResult = {
  ok: boolean;
  text: string;
  detail?: string;
};

const AGENT_LABELS: Record<string, string> = {
  B08: "Kilo Code (B08)",
  B09: "Antigravity (B09)",
  B10: "Freebuff CLI (B10)",
};

function isLoopbackUrl(base: string): boolean {
  try {
    const host = new URL(base).hostname.toLowerCase();
    return host === "localhost" || host === "127.0.0.1" || host === "::1" || host === "10.0.2.2";
  } catch {
    return true;
  }
}

/**
 * Backend connection (URL + API token) and per-agent CLI session control.
 * Rendered inside Nastavení → Systém. Reads/writes the same storage keys the
 * assistant and Termux bridge use, so no prop drilling is required.
 */
export function BackendSessionsPanel() {
  const [url, setUrl] = useState(() => getSavedAssistantBackendUrl());
  const [token, setToken] = useState(() => getVegaApiToken());
  const [showToken, setShowToken] = useState(false);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<TestResult | null>(null);
  const [sessions, setSessions] = useState(() => summarizeAgentSessions());

  const refreshSessions = () => setSessions(summarizeAgentSessions());

  const persist = (): string | null => {
    const normalized = normalizeBackendUrl(url);
    if (normalized === null) {
      setResult({ ok: false, text: "Neplatná URL backendu." });
      return null;
    }
    saveAssistantBackendUrl(normalized);
    setUrl(normalized);
    setVegaApiToken(token);
    return normalized;
  };

  const onSave = () => {
    const normalized = persist();
    if (normalized !== null) {
      setResult({ ok: true, text: "Připojení uloženo." });
    }
  };

  const onTest = async () => {
    const normalized = persist();
    if (normalized === null) return;
    setBusy(true);
    setResult(null);
    try {
      const health = await checkAssistantBackendHealth(normalized || undefined);
      if (!health.ok) {
        setResult({
          ok: false,
          text: "Backend neodpovídá.",
          detail: health.error ?? `Zkontroluj, že server běží na ${normalized || "stejné adrese"}.`,
        });
        return;
      }

      // Token check against an authenticated endpoint (health is public by design).
      const base = normalized || getActiveAssistantBaseUrl();
      const authUrl = base ? `${base}/api/memory/state` : "/api/memory/state";
      const cleanToken = token.trim();
      try {
        const res = await fetch(authUrl, {
          headers: cleanToken ? { "x-vega-token": cleanToken } : {},
        });
        if (res.status === 401) {
          setResult({
            ok: false,
            text: "Backend běží, ale odmítl API token (HTTP 401).",
            detail: "Vlož token z ~/.agent/api-token nebo VEGA_API_TOKEN na serveru.",
          });
          return;
        }
        if (!res.ok) {
          setResult({
            ok: false,
            text: `Backend běží, ale ověření tokenu vrátilo HTTP ${res.status}.`,
          });
          return;
        }
      } catch (err) {
        setResult({
          ok: false,
          text: "Backend odpověděl na health, ale autentizovaný požadavek selhal.",
          detail: err instanceof Error ? err.message : undefined,
        });
        return;
      }

      const warnHttp =
        normalized && normalized.startsWith("http://") && !isLoopbackUrl(normalized)
          ? " Pozor: komunikace přes HTTP v LAN není šifrovaná."
          : "";
      setResult({
        ok: true,
        text: `Připojení funguje (${health.latencyMs} ms, ${health.provider ?? "backend"}).${warnHttp}`,
      });
    } finally {
      setBusy(false);
    }
  };

  const onResetSession = (agentId: string) => {
    resetAgentSession(agentId);
    refreshSessions();
  };

  const onResetAll = () => {
    resetAllAgentSessions();
    refreshSessions();
  };

  const inputStyle: CSSProperties = {
    width: "100%",
    padding: "8px 10px",
    borderRadius: 8,
    border: "1px solid rgba(126, 249, 255, 0.28)",
    background: "rgba(3, 12, 24, 0.85)",
    color: "#d9f7ff",
    fontSize: 12,
  };

  return (
    <div
      className="vr-settings-grid"
      data-testid="settings-backend-panel"
      style={{ gridColumn: "1 / -1", display: "grid", gap: 10, marginBottom: 12 }}
    >
      <div style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 12, fontWeight: 700 }}>
        <Server size={14} /> Backend & API token
      </div>

      <label style={{ display: "grid", gap: 4, fontSize: 11 }}>
        URL backendu (prázdné = stejný server)
        <input
          type="url"
          inputMode="url"
          spellCheck={false}
          autoComplete="off"
          placeholder="http://127.0.0.1:3000"
          value={url}
          onChange={(e) => setUrl(e.target.value)}
          style={inputStyle}
          data-testid="settings-backend-url"
        />
      </label>

      <label style={{ display: "grid", gap: 4, fontSize: 11 }}>
        <span style={{ display: "flex", alignItems: "center", gap: 6 }}>
          <KeyRound size={12} /> API token (VEGA_API_TOKEN)
        </span>
        <span style={{ display: "flex", gap: 6 }}>
          <input
            type={showToken ? "text" : "password"}
            spellCheck={false}
            autoComplete="off"
            placeholder="volitelné u lokálního serveru"
            value={token}
            onChange={(e) => setToken(e.target.value)}
            style={inputStyle}
            data-testid="settings-backend-token"
          />
          <button
            type="button"
            className="select-chip"
            onClick={() => setShowToken((v) => !v)}
            aria-label={showToken ? "Skrýt token" : "Zobrazit token"}
          >
            {showToken ? <X size={12} /> : <KeyRound size={12} />}
          </button>
        </span>
      </label>

      <div className="vr-toggle-group">
        <button type="button" className="select-chip active" onClick={onSave} data-testid="settings-backend-save">
          <Check size={12} /> Uložit připojení
        </button>
        <button
          type="button"
          className="select-chip"
          onClick={() => void onTest()}
          disabled={busy}
          data-testid="settings-backend-test"
        >
          {busy ? <Loader2 size={12} className="spin" /> : <Server size={12} />} Uložit & otestovat
        </button>
      </div>

      {result && (
        <div
          role="status"
          data-testid="settings-backend-result"
          style={{
            fontSize: 11,
            lineHeight: 1.45,
            color: result.ok ? "#69f0ae" : "#ffb4b4",
            border: `1px solid ${result.ok ? "rgba(105,240,174,0.35)" : "rgba(255,120,120,0.35)"}`,
            borderRadius: 8,
            padding: "8px 10px",
          }}
        >
          {result.text}
          {result.detail ? <div style={{ opacity: 0.75 }}>{result.detail}</div> : null}
        </div>
      )}

      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 8,
          marginTop: 4,
          fontSize: 12,
          fontWeight: 700,
        }}
      >
        <span>CLI session agentů (kontext mezi příkazy)</span>
        <button
          type="button"
          className="select-chip danger"
          onClick={onResetAll}
          disabled={sessions.length === 0}
          data-testid="settings-sessions-reset-all"
        >
          <RotateCcw size={12} /> Nová session pro všechny
        </button>
      </div>

      {sessions.length === 0 ? (
        <div style={{ fontSize: 11, opacity: 0.7 }}>
          Zatím žádná aktivní session. První příkaz pro CLI agenta ji založí.
        </div>
      ) : (
        <div style={{ display: "grid", gap: 6 }}>
          {sessions.map((s) => (
            <div
              key={s.agentId}
              style={{
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                gap: 8,
                fontSize: 11,
                border: "1px solid rgba(126, 249, 255, 0.18)",
                borderRadius: 8,
                padding: "6px 8px",
              }}
            >
              <span>
                <strong>{AGENT_LABELS[s.agentId] ?? s.agentId}</strong>
                {" · "}
                {s.turns} zpráv
                {s.updatedAt ? ` · ${new Date(s.updatedAt).toLocaleTimeString("cs-CZ")}` : ""}
              </span>
              <button
                type="button"
                className="select-chip"
                onClick={() => onResetSession(s.agentId)}
                aria-label={`Nová session pro ${s.agentId}`}
                data-testid={`settings-session-reset-${s.agentId}`}
              >
                <Trash2 size={12} />
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
