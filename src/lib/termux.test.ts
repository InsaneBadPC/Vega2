import test from "node:test";
import assert from "node:assert/strict";
import {
  buildAgentShellCommand,
  buildScriptWhichCheckCommand,
  extractCliBinaryName,
  formatScriptWhichBadge,
  normalizeTermuxShell,
  parseScriptWhichCheckOutput,
  parseUnifiedDiff,
  probeAgentCliBinaries,
  probeTermuxToolInstallers,
  shellEscapeSingle,
} from "./termux";

test("normalizeTermuxShell maps UI labels to Termux binaries", () => {
  assert.equal(normalizeTermuxShell("Bash"), "bash");
  assert.equal(normalizeTermuxShell("Zsh"), "zsh");
  assert.equal(normalizeTermuxShell("Sh"), "sh");
});

test("shellEscapeSingle safely escapes single quotes and metacharacters", () => {
  assert.equal(shellEscapeSingle("hello world"), "'hello world'");
  assert.equal(shellEscapeSingle("it's $(rm -rf /)"), "'it'\\''s $(rm -rf /)'");
});

test("buildAgentShellCommand maps B08/B09/B10 with Termux tool-install bootstrap and {prompt} templates", () => {
  const prefix = 'AGENT_HOME="${AGENT_HOME:-$HOME/.agent}" DEBIAN_FRONTEND=noninteractive TERMUX_ALLOW_TOOL_INSTALL=1 ';
  assert.equal(
    buildAgentShellCommand("B08", "oprav chybu"),
    `${prefix}kilocode 'oprav chybu'`
  );
  assert.equal(
    buildAgentShellCommand("B09", "spusť testy"),
    `${prefix}antigravity 'spusť testy'`
  );
  assert.equal(
    buildAgentShellCommand("B10", "git status", { B10: "freebuff --ask {prompt} --yes" }),
    `${prefix}freebuff --ask 'git status' --yes`
  );
});

test("parseUnifiedDiff extracts file paths, counts, and diff hunks from real git diff", () => {
  const sample = [
    "diff --git a/src/app.ts b/src/app.ts",
    "index 1234567..89abcdef 100644",
    "--- a/src/app.ts",
    "+++ a/src/app.ts",
    "@@ -1,3 +1,4 @@",
    " const x = 1;",
    "-const oldVal = true;",
    "+const newVal = true;",
    "+export const vr = true;",
  ].join("\n");

  const parsed = parseUnifiedDiff(sample);
  assert.equal(parsed.length, 1);
  assert.equal(parsed[0].path, "src/app.ts");
  assert.equal(parsed[0].additions, 2);
  assert.equal(parsed[0].deletions, 1);
  assert.deepEqual(parsed[0].lines, [
    { type: "context", text: "const x = 1;" },
    { type: "del", text: "const oldVal = true;" },
    { type: "add", text: "const newVal = true;" },
    { type: "add", text: "export const vr = true;" },
  ]);
});

test("extractCliBinaryName, probeAgentCliBinaries, and probeTermuxToolInstallers resolve binaries and sandbox fallback", async () => {
  assert.equal(extractCliBinaryName("kilocode --ask {prompt}"), "kilocode");
  assert.equal(extractCliBinaryName("  antigravity  "), "antigravity");
  const probed = await probeAgentCliBinaries("~/project");
  assert.equal(probed.B08.binary, "kilocode");
  assert.equal(probed.B08.state, "sandbox");
  assert.equal(probed.B09.binary, "antigravity");
  assert.equal(probed.B10.binary, "freebuff");

  const installers = await probeTermuxToolInstallers("~/project");
  assert.equal(installers.native, false);
  // Without a Termux bridge nothing can be probed, so no installer is claimed as available.
  assert.equal(installers.installers.length > 0, true);
  assert.equal(installers.installers.every((item) => item.available === false), true);
  assert.equal(installers.installers.every((item) => item.path === undefined), true);
});

test("buildScriptWhichCheckCommand builds safe Termux `which` probe and rejects injection", () => {
  const builtHome = buildScriptWhichCheckCommand("~/scripts/deploy.sh", "auto");
  assert.ok(builtHome);
  assert.equal(builtHome.safePath, "~/scripts/deploy.sh");
  assert.equal(builtHome.interpreterBin, "bash");
  assert.ok(builtHome.command.includes('which "$T"'));
  assert.ok(builtHome.command.includes('"$HOME/scripts/deploy.sh"'));

  const builtPy = buildScriptWhichCheckCommand("/usr/local/bin/audit.py", "python3");
  assert.ok(builtPy);
  assert.equal(builtPy.interpreterBin, "python3");

  assert.equal(buildScriptWhichCheckCommand("~/scripts/a.sh; rm -rf /"), null);
  assert.equal(buildScriptWhichCheckCommand("../../etc/passwd"), null);
});

test("parseScriptWhichCheckOutput distinguishes executable, not-executable, and missing states", () => {
  const execRes = parseScriptWhichCheckOutput(
    "WHICH_SCRIPT=/data/data/com.termux/files/home/scripts/deploy.sh\nFILE_EXISTS=1\nFILE_EXEC=1\nWHICH_INTERP=/data/data/com.termux/files/usr/bin/bash\n",
    0,
    "~/scripts/deploy.sh",
    "which ~/scripts/deploy.sh",
    "termux-bridge",
    "bash"
  );
  assert.equal(execRes.state, "executable");
  assert.equal(execRes.resolvedPath, "/data/data/com.termux/files/home/scripts/deploy.sh");
  assert.equal(execRes.interpreterPath, "/data/data/com.termux/files/usr/bin/bash");

  const nonExecRes = parseScriptWhichCheckOutput(
    "WHICH_SCRIPT=\nFILE_EXISTS=1\nFILE_EXEC=0\nWHICH_INTERP=/usr/bin/bash\n",
    0,
    "~/scripts/notes.sh",
    "which ~/scripts/notes.sh",
    "termux-bridge",
    "bash"
  );
  assert.equal(nonExecRes.state, "not-executable");
  assert.ok(nonExecRes.detail.includes("chmod +x"));

  const missingRes = parseScriptWhichCheckOutput(
    "WHICH_SCRIPT=\nFILE_EXISTS=0\nFILE_EXEC=0\nWHICH_INTERP=/usr/bin/bash\n",
    1,
    "~/scripts/missing.sh",
    "which ~/scripts/missing.sh",
    "termux-bridge",
    "bash"
  );
  assert.equal(missingRes.state, "missing");
  assert.ok(missingRes.detail.includes("nenalezeno"));

  assert.deepEqual(formatScriptWhichBadge(undefined, "~/scripts/test.sh"), {
    state: "checking",
    label: "which…",
    title: "Ověřuji which ~/scripts/test.sh",
  });
  assert.equal(formatScriptWhichBadge(execRes).label, "which OK");
  assert.equal(formatScriptWhichBadge(nonExecRes).label, "chmod +x");
  assert.equal(formatScriptWhichBadge(missingRes).label, "chybí");
});




