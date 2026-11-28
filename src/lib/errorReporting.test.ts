import test from "node:test";
import assert from "node:assert/strict";
import {
  buildErrorReport,
  clearAppPersistedState,
  formatErrorReportText,
  redactSensitiveText,
  type StorageLike,
} from "./errorReporting";

function createMemoryStorage(initial: Record<string, string>): StorageLike & { keys(): string[] } {
  const map = new Map<string, string>(Object.entries(initial));
  return {
    get length() {
      return map.size;
    },
    key(index: number) {
      return Array.from(map.keys())[index] ?? null;
    },
    removeItem(key: string) {
      map.delete(key);
    },
    keys() {
      return Array.from(map.keys());
    },
  };
}

test("buildErrorReport normalizes errors, generates deterministic incident ID, and classifies categories", () => {
  const webglErr = new Error("WebGL context lost during cockpit draw");
  const r1 = buildErrorReport({
    error: webglErr,
    route: "/",
    timestamp: "2026-11-20T18:00:00.000Z",
    recoveryAttempts: 1,
  });
  const r2 = buildErrorReport({
    error: webglErr,
    route: "/",
    timestamp: "2026-11-20T18:05:00.000Z",
    recoveryAttempts: 2,
  });

  assert.match(r1.incidentId, /^ERR-[0-9A-F]{8}$/);
  assert.equal(r1.incidentId, r2.incidentId);
  assert.equal(r1.category, "webgl");
  assert.equal(r1.recoveryAttempts, 1);

  const chunkReport = buildErrorReport({
    error: new Error("Failed to fetch dynamically imported module: Home.js"),
    route: "/desk",
  });
  assert.equal(chunkReport.category, "chunk");

  const storageReport = buildErrorReport({
    error: new SyntaxError("Unexpected token in JSON at position 0"),
  });
  assert.equal(storageReport.category, "storage");
});

test("redactSensitiveText and formatErrorReportText strip secrets and include diagnostics", () => {
  const leakyRoute = "/?token=supersecret12345&view=desk";
  const leakyErr = new Error("Failed with Bearer eyJhbGciOiJIUzI1NiJ9.abcdef and AIzaSyD1234567890abcdefghij");
  const report = buildErrorReport({
    error: leakyErr,
    componentStack: "\n    at VrDeskWorkspace\n    at Home",
    route: leakyRoute,
    timestamp: "2026-11-20T18:00:00.000Z",
    userAgent: "ChromiumTest/1.0",
  });

  const text = formatErrorReportText(report);
  assert.ok(!text.includes("supersecret12345"), "Query token must be redacted");
  assert.ok(!text.includes("eyJhbGciOiJIUzI1NiJ9"), "Bearer token must be redacted");
  assert.ok(!text.includes("AIzaSyD1234567890"), "API key must be redacted");
  assert.ok(text.includes(report.incidentId));
  assert.ok(text.includes("VrDeskWorkspace"));
  assert.ok(redactSensitiveText("safe message").includes("safe message"));
});

test("clearAppPersistedState removes only app-owned insane-vr keys and keeps unrelated keys", () => {
  const local = createMemoryStorage({
    "insane-vr-files-v1": "[]",
    "insane-vr-prefs-v2": "{}",
    "insane_vr_vega_session_v1": "[]",
    "unrelated-theme": "dark",
  });
  const session = createMemoryStorage({
    "insane_vr_tmp": "1",
    "other-session": "keep",
  });

  const removed = clearAppPersistedState(local, session);
  assert.equal(removed.length, 4);
  assert.deepEqual(local.keys(), ["unrelated-theme"]);
  assert.deepEqual(session.keys(), ["other-session"]);
});

test("clearAppPersistedState keeps the Vega audit trail (forensic evidence)", () => {
  const local = createMemoryStorage({
    "insane_vr_vega_audit_v1": "[{\"toolName\":\"run_terminal_command\"}]",
    "insane_vr_vega_session_v1": "[]",
    "insane-vr-files-v1": "[]",
  });

  const removed = clearAppPersistedState(local, null);
  assert.deepEqual(removed.sort(), ["local:insane-vr-files-v1", "local:insane_vr_vega_session_v1"]);
  assert.deepEqual(local.keys(), ["insane_vr_vega_audit_v1"]);
});
