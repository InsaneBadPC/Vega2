import { Component, type ErrorInfo, type ReactNode } from "react";
import {
  AlertTriangle,
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  RefreshCw,
  RotateCcw,
  ShieldAlert,
  Trash2,
} from "lucide-react";
import {
  buildErrorReport,
  clearAppPersistedState,
  formatErrorReportText,
  type ErrorReport,
} from "@/lib/errorReporting";

export type ErrorBoundaryProps = {
  children: ReactNode;
  route?: string;
  onNavigateHome?: () => void;
  onTryAgain?: () => void;
  onResetAppState?: () => void;
};

type ErrorBoundaryState = {
  hasError: boolean;
  report: ErrorReport | null;
  recoveryKey: number;
  recoveryAttempts: number;
  detailsExpanded: boolean;
  copied: boolean;
  confirmingReset: boolean;
  lastResetNotice: string | null;
};

export default class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  private copyTimer: number | null = null;

  constructor(props: ErrorBoundaryProps) {
    super(props);
    this.state = {
      hasError: false,
      report: null,
      recoveryKey: 0,
      recoveryAttempts: 0,
      detailsExpanded: false,
      copied: false,
      confirmingReset: false,
      lastResetNotice: null,
    };
  }

  static getDerivedStateFromError(error: Error): Partial<ErrorBoundaryState> {
    const route =
      typeof window !== "undefined"
        ? `${window.location.pathname}${window.location.search}`
        : "/";
    const userAgent =
      typeof navigator !== "undefined" ? navigator.userAgent : "unknown";

    return {
      hasError: true,
      report: buildErrorReport({
        error,
        route,
        userAgent,
      }),
    };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    const route =
      this.props.route ||
      (typeof window !== "undefined"
        ? `${window.location.pathname}${window.location.search}`
        : "/");
    const userAgent =
      typeof navigator !== "undefined" ? navigator.userAgent : "unknown";

    const report = buildErrorReport({
      error,
      componentStack: info.componentStack ?? "",
      route,
      userAgent,
      recoveryAttempts: this.state.recoveryAttempts,
    });

    console.error(`[ErrorBoundary ${report.incidentId}]`, error, info);
    this.setState({ report });
  }

  componentDidUpdate(prevProps: ErrorBoundaryProps) {
    if (this.state.hasError && prevProps.route !== this.props.route) {
      this.setState({
        hasError: false,
        report: null,
        confirmingReset: false,
        detailsExpanded: false,
      });
    }
  }

  componentWillUnmount() {
    if (this.copyTimer !== null) {
      window.clearTimeout(this.copyTimer);
    }
  }

  private handleTryAgain = () => {
    this.props.onTryAgain?.();
    this.setState((prev) => ({
      hasError: false,
      report: null,
      recoveryKey: prev.recoveryKey + 1,
      recoveryAttempts: prev.recoveryAttempts + 1,
      confirmingReset: false,
      detailsExpanded: false,
      lastResetNotice: null,
    }));
  };

  private handleHardReload = () => {
    if (typeof window !== "undefined") {
      window.location.reload();
    }
  };

  private handleConfirmResetState = () => {
    let clearedCount = 0;
    if (typeof window !== "undefined") {
      try {
        const cleared = clearAppPersistedState(window.localStorage, window.sessionStorage);
        clearedCount = cleared.length;
      } catch (err) {
        console.warn("[ErrorBoundary] Failed clearing persisted state:", err);
      }
    }
    this.props.onResetAppState?.();
    this.props.onNavigateHome?.();
    this.setState((prev) => ({
      hasError: false,
      report: null,
      recoveryKey: prev.recoveryKey + 1,
      recoveryAttempts: 0,
      confirmingReset: false,
      detailsExpanded: false,
      lastResetNotice: `Cleared ${clearedCount} cached state entries.`,
    }));
  };

  private handleCopyReport = async () => {
    if (!this.state.report) return;
    const text = formatErrorReportText(this.state.report);
    let ok = false;

    if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
      try {
        await navigator.clipboard.writeText(text);
        ok = true;
      } catch {
        ok = false;
      }
    }

    if (!ok && typeof document !== "undefined") {
      try {
        const area = document.createElement("textarea");
        area.value = text;
        area.setAttribute("readonly", "true");
        area.className = "sr-only";
        document.body.appendChild(area);
        area.select();
        ok = document.execCommand("copy");
        document.body.removeChild(area);
      } catch (err) {
        console.warn("[ErrorBoundary] Fallback clipboard copy failed:", err);
      }
    }

    if (ok) {
      this.setState({ copied: true });
      if (this.copyTimer !== null) {
        window.clearTimeout(this.copyTimer);
      }
      this.copyTimer = window.setTimeout(() => {
        this.setState({ copied: false });
      }, 2200);
    }
  };

  render() {
    if (!this.state.hasError || !this.state.report) {
      return <div key={this.state.recoveryKey} className="contents">{this.props.children}</div>;
    }

    const { report, detailsExpanded, copied, confirmingReset, recoveryAttempts } = this.state;
    const formattedTime = (() => {
      try {
        return new Date(report.timestamp).toLocaleTimeString([], {
          hour: "2-digit",
          minute: "2-digit",
          second: "2-digit",
        });
      } catch {
        return report.timestamp;
      }
    })();

    return (
      <main
        role="alert"
        aria-live="assertive"
        data-testid="error-boundary-screen"
        data-incident-id={report.incidentId}
        className="min-h-screen w-full bg-[#020815] text-slate-100 flex items-center justify-center p-4 sm:p-6"
      >
        <section className="w-full max-w-2xl rounded-2xl border border-cyan-400/35 bg-gradient-to-b from-[#071a36]/95 to-[#030d20]/98 shadow-[0_0_48px_rgba(20,180,255,0.22)] overflow-hidden">
          {/* Header Banner */}
          <header className="flex items-start justify-between gap-4 border-b border-cyan-400/20 bg-red-950/25 px-6 py-5">
            <div className="flex items-start gap-3.5">
              <div className="mt-0.5 flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-red-400/40 bg-red-500/15 text-red-300 shadow-[0_0_20px_rgba(248,113,113,0.22)]">
                <ShieldAlert className="h-6 w-6" aria-hidden="true" />
              </div>
              <div>
                <div className="flex flex-wrap items-center gap-2 text-xs font-medium tracking-wide uppercase text-cyan-300/90">
                  <span>{report.categoryLabel}</span>
                  <span aria-hidden="true" className="text-cyan-500/50">•</span>
                  <span className="font-mono text-red-300">{report.incidentId}</span>
                </div>
                <h1 className="mt-1 text-xl font-semibold tracking-tight text-white">
                  Something went wrong in this view
                </h1>
                <p className="mt-1 text-sm text-slate-300 leading-relaxed">
                  {report.recoveryHint}
                </p>
              </div>
            </div>
          </header>

          {/* Error Summary Box */}
          <div className="px-6 py-5 space-y-5">
            <div className="rounded-xl border border-red-400/25 bg-[#020b1b]/90 p-4">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-400">
                <span className="inline-flex items-center gap-1.5 font-mono text-red-300 font-semibold">
                  <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  {report.name}
                </span>
                <span className="font-mono tabular-nums">
                  Route: <strong className="text-cyan-200">{report.route}</strong> · {formattedTime}
                </span>
              </div>
              <p
                data-testid="error-boundary-message"
                className="mt-2 font-mono text-sm text-slate-100 break-words leading-relaxed"
              >
                {report.message}
              </p>
              {recoveryAttempts > 0 && (
                <p className="mt-2.5 text-xs text-amber-300">
                  Recovery attempt #{recoveryAttempts} hit this error again. Consider using{" "}
                  <strong>Reload Route</strong> or <strong>Reset App State</strong>.
                </p>
              )}
            </div>

            {/* Primary & Secondary Recovery Controls */}
            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                onClick={this.handleTryAgain}
                className="inline-flex items-center justify-center gap-2 rounded-xl border border-cyan-300/60 bg-cyan-500/20 px-4 py-2.5 text-sm font-semibold text-cyan-100 shadow-[0_0_20px_rgba(34,211,238,0.2)] transition hover:bg-cyan-400/30 hover:text-white focus:outline-none focus:ring-2 focus:ring-cyan-400/70 cursor-pointer"
              >
                <RefreshCw className="h-4 w-4" aria-hidden="true" />
                Try Again
              </button>

              <button
                type="button"
                onClick={this.handleHardReload}
                className="inline-flex items-center justify-center gap-2 rounded-xl border border-slate-500/40 bg-slate-800/70 px-4 py-2.5 text-sm font-medium text-slate-200 transition hover:border-cyan-400/40 hover:bg-slate-800 hover:text-white focus:outline-none focus:ring-2 focus:ring-cyan-400/60 cursor-pointer"
              >
                <RotateCcw className="h-4 w-4" aria-hidden="true" />
                Reload Route
              </button>

              {!confirmingReset ? (
                <button
                  type="button"
                  onClick={() => this.setState({ confirmingReset: true })}
                  className="inline-flex items-center justify-center gap-2 rounded-xl border border-amber-400/40 bg-amber-500/10 px-4 py-2.5 text-sm font-medium text-amber-200 transition hover:bg-amber-500/20 hover:text-amber-100 focus:outline-none focus:ring-2 focus:ring-amber-400/60 cursor-pointer"
                >
                  <Trash2 className="h-4 w-4" aria-hidden="true" />
                  Reset App State
                </button>
              ) : (
                <div
                  role="group"
                  aria-label="Confirm application state reset"
                  className="flex flex-wrap items-center gap-2 rounded-xl border border-amber-400/50 bg-amber-950/40 px-3 py-1.5"
                >
                  <span className="text-xs text-amber-200">
                    Clear saved local workspace &amp; VR preferences?
                  </span>
                  <button
                    type="button"
                    onClick={this.handleConfirmResetState}
                    className="rounded-lg bg-amber-500 px-2.5 py-1 text-xs font-semibold text-slate-950 hover:bg-amber-400 transition cursor-pointer"
                  >
                    Confirm Reset
                  </button>
                  <button
                    type="button"
                    onClick={() => this.setState({ confirmingReset: false })}
                    className="rounded-lg border border-slate-600 px-2.5 py-1 text-xs text-slate-300 hover:bg-slate-800 transition cursor-pointer"
                  >
                    Cancel
                  </button>
                </div>
              )}
            </div>

            {/* Expandable Technical Diagnostics */}
            <div className="border-t border-cyan-400/15 pt-4">
              <div className="flex items-center justify-between gap-3">
                <button
                  type="button"
                  aria-expanded={detailsExpanded}
                  aria-controls="error-technical-details"
                  onClick={() =>
                    this.setState((prev) => ({ detailsExpanded: !prev.detailsExpanded }))
                  }
                  className="inline-flex items-center gap-2 text-xs font-medium text-cyan-300 hover:text-cyan-200 focus:outline-none cursor-pointer"
                >
                  {detailsExpanded ? (
                    <ChevronUp className="h-4 w-4" aria-hidden="true" />
                  ) : (
                    <ChevronDown className="h-4 w-4" aria-hidden="true" />
                  )}
                  {detailsExpanded ? "Hide Technical Details" : "Show Technical Details"}
                </button>

                <button
                  type="button"
                  onClick={this.handleCopyReport}
                  className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-cyan-500/30 bg-[#04142c] px-3 py-1.5 text-xs font-medium text-cyan-200 transition hover:border-cyan-400/60 hover:bg-cyan-950/60 focus:outline-none focus:ring-2 focus:ring-cyan-400/60 cursor-pointer"
                >
                  {copied ? (
                    <>
                      <Check className="h-3.5 w-3.5 text-emerald-400" aria-hidden="true" />
                      <span className="text-emerald-300">Report Copied</span>
                    </>
                  ) : (
                    <>
                      <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Copy Report</span>
                    </>
                  )}
                </button>
              </div>

              {detailsExpanded && (
                <div
                  id="error-technical-details"
                  className="mt-3 space-y-3 rounded-xl border border-cyan-500/20 bg-[#010611] p-4"
                >
                  {report.stack && (
                    <div>
                      <h2 className="text-[11px] font-semibold uppercase tracking-wider text-cyan-400/80">
                        Stack Trace
                      </h2>
                      <pre className="mt-1.5 max-h-44 overflow-auto whitespace-pre-wrap break-words font-mono text-[11px] leading-relaxed text-slate-300">
                        {report.stack}
                      </pre>
                    </div>
                  )}
                  {report.componentStack && (
                    <div>
                      <h2 className="text-[11px] font-semibold uppercase tracking-wider text-cyan-400/80">
                        Component Stack
                      </h2>
                      <pre className="mt-1.5 max-h-36 overflow-auto whitespace-pre-wrap break-words font-mono text-[11px] leading-relaxed text-slate-400">
                        {report.componentStack}
                      </pre>
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        </section>
      </main>
    );
  }
}
