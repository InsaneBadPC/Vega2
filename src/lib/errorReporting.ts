export type ErrorCategory = "render" | "network" | "webgl" | "storage" | "chunk";

export type ErrorReport = {
  incidentId: string;
  category: ErrorCategory;
  categoryLabel: string;
  recoveryHint: string;
  name: string;
  message: string;
  stack: string;
  componentStack: string;
  route: string;
  timestamp: string;
  userAgent: string;
  recoveryAttempts: number;
};

export interface StorageLike {
  readonly length: number;
  key(index: number): string | null;
  removeItem(key: string): void;
}

const APP_STORAGE_PREFIXES = ["insane-vr-", "insane_vr_"] as const;

/**
 * Keys that survive the "reset app state" recovery path. The audit trail is
 * forensic evidence of what Vega did; wiping it on an error is exactly when we
 * need it most. Mirrors STORAGE_KEY_VEGA_AUDIT in assistantSecurity.ts.
 */
export const PRESERVED_STORAGE_KEYS = new Set<string>(["insane_vr_vega_audit_v1"]);

const REDACTION_PATTERNS: Array<[RegExp, string]> = [
  [/\bgh[pousr]_[A-Za-z0-9_]{12,}\b/g, "[REDACTED_GH_TOKEN]"],
  [/\bAIza[0-9A-Za-z_-]{20,}\b/g, "[REDACTED_API_KEY]"],
  [/\bsk-[A-Za-z0-9_-]{16,}\b/g, "[REDACTED_SECRET_KEY]"],
  [/Bearer\s+[A-Za-z0-9._~+/=-]{10,}/gi, "Bearer [REDACTED]"],
  [/([?&](?:token|key|api_key|apikey|secret|auth)=)[^&#\s]+/gi, "$1[REDACTED]"],
];

export function redactSensitiveText(input: string): string {
  let out = input;
  for (const [pattern, replacement] of REDACTION_PATTERNS) {
    out = out.replace(pattern, replacement);
  }
  return out;
}

function hashIncidentCode(seed: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < seed.length; i++) {
    h ^= seed.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return `ERR-${h.toString(16).toUpperCase().padStart(8, "0")}`;
}

export function classifyError(name: string, message: string): {
  category: ErrorCategory;
  categoryLabel: string;
  recoveryHint: string;
} {
  const combined = `${name} ${message}`.toLowerCase();

  if (
    combined.includes("loading chunk") ||
    combined.includes("dynamically imported module") ||
    combined.includes("failed to fetch dynamically imported")
  ) {
    return {
      category: "chunk",
      categoryLabel: "Module Load Error",
      recoveryHint:
        "A lazy-loaded bundle could not be fetched. Use Try Again or Reload Route to fetch the latest assets.",
    };
  }

  if (
    combined.includes("webgl") ||
    combined.includes("three") ||
    combined.includes("shader") ||
    combined.includes("context lost")
  ) {
    return {
      category: "webgl",
      categoryLabel: "3D / WebGL Context Error",
      recoveryHint:
        "The 3D cockpit renderer encountered a graphics error. Try Again will remount the canvas cleanly.",
    };
  }

  if (
    combined.includes("localstorage") ||
    combined.includes("quotaexceeded") ||
    combined.includes("json") ||
    combined.includes("unexpected token")
  ) {
    return {
      category: "storage",
      categoryLabel: "Local State Error",
      recoveryHint:
        "Saved workspace or VR preferences may be corrupted. Use Reset App State to restore clean defaults.",
    };
  }

  if (
    combined.includes("network") ||
    combined.includes("failed to fetch") ||
    combined.includes("timeout")
  ) {
    return {
      category: "network",
      categoryLabel: "Network / API Error",
      recoveryHint:
        "A backend or network request failed unexpectedly. Verify connectivity and click Try Again.",
    };
  }

  return {
    category: "render",
    categoryLabel: "UI Runtime Error",
    recoveryHint:
      "An unexpected component error interrupted this view. Click Try Again to reload the current route, or Reset App State if the issue persists.",
  };
}

export function buildErrorReport(params: {
  error: unknown;
  componentStack?: string;
  route?: string;
  timestamp?: string;
  userAgent?: string;
  recoveryAttempts?: number;
}): ErrorReport {
  const errObj =
    params.error instanceof Error
      ? params.error
      : new Error(typeof params.error === "string" ? params.error : "Unknown application error");

  const name = redactSensitiveText((errObj.name || "Error").trim());
  const message = redactSensitiveText((errObj.message || "Unexpected runtime failure").trim());
  const stack = redactSensitiveText((errObj.stack || "").trim());
  const componentStack = redactSensitiveText((params.componentStack || "").trim());
  const route = redactSensitiveText((params.route || "/").trim() || "/");
  const timestamp = params.timestamp || new Date().toISOString();
  const userAgent = params.userAgent || "unknown";
  const recoveryAttempts = Math.max(0, Math.floor(params.recoveryAttempts ?? 0));

  const classification = classifyError(name, message);
  const incidentId = hashIncidentCode(`${name}|${message}|${route}`);

  return {
    incidentId,
    category: classification.category,
    categoryLabel: classification.categoryLabel,
    recoveryHint: classification.recoveryHint,
    name,
    message,
    stack,
    componentStack,
    route,
    timestamp,
    userAgent,
    recoveryAttempts,
  };
}

export function formatErrorReportText(report: ErrorReport): string {
  const lines = [
    `=== Vega2 — Diagnostic Error Report ===`,
    `Incident ID: ${report.incidentId}`,
    `Category:    ${report.categoryLabel}`,
    `Timestamp:   ${report.timestamp}`,
    `Route:       ${report.route}`,
    `Attempts:    ${report.recoveryAttempts}`,
    `Error:       ${report.name}: ${report.message}`,
    `User-Agent:  ${report.userAgent}`,
  ];

  if (report.stack) {
    lines.push("", "--- Stack Trace ---", report.stack);
  }
  if (report.componentStack) {
    lines.push("", "--- Component Stack ---", report.componentStack);
  }
  return lines.join("\n");
}

export function isAppStorageKey(key: string): boolean {
  return APP_STORAGE_PREFIXES.some((prefix) => key.startsWith(prefix));
}

export function clearAppPersistedState(
  localStore?: StorageLike | null,
  sessionStore?: StorageLike | null,
): string[] {
  const removed: string[] = [];

  const sweep = (store: StorageLike | null | undefined, label: string) => {
    if (!store) return;
    const keysToRemove: string[] = [];
    for (let i = 0; i < store.length; i++) {
      const k = store.key(i);
      if (k && isAppStorageKey(k) && !PRESERVED_STORAGE_KEYS.has(k)) {
        keysToRemove.push(k);
      }
    }
    for (const key of keysToRemove) {
      store.removeItem(key);
      removed.push(`${label}:${key}`);
    }
  };

  sweep(localStore, "local");
  sweep(sessionStore, "session");
  return removed;
}
