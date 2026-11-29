import assert from "node:assert/strict";
import test from "node:test";

import {
  ALLOWED_BUILD_SCRIPTS,
  isAllowedBuildScript,
  isPathInsideRoot,
  normalizeWorkspacePath,
} from "./workspaceFs";

test("normalizeWorkspacePath přijme běžné relativní cesty a sjednotí separátory", () => {
  assert.deepEqual(normalizeWorkspacePath("src/lib/file.ts"), { ok: true, path: "src/lib/file.ts" });
  assert.deepEqual(normalizeWorkspacePath("src\\lib\\file.ts"), { ok: true, path: "src/lib/file.ts" });
  assert.deepEqual(normalizeWorkspacePath("./docs/README.md"), { ok: true, path: "docs/README.md" });
  assert.deepEqual(normalizeWorkspacePath("  README.md  "), { ok: true, path: "README.md" });
});

test("normalizeWorkspacePath odmítne path traversal, absolutní cesty a .git", () => {
  for (const bad of [
    "../etc/passwd",
    "src/../../secret",
    "src/..",
    "/etc/passwd",
    "C:\\Windows\\system32",
    "\\\\server\\share\\file",
    "~/.ssh/id_rsa",
    ".git/config",
    "src/.git/hooks/pre-commit",
    "",
    "   ",
    "src/\u0000evil",
    "a/".repeat(30) + "b",
  ]) {
    const res = normalizeWorkspacePath(bad);
    assert.equal(res.ok, false, `měl odmítnout: ${JSON.stringify(bad)}`);
  }
});

test("isPathInsideRoot respektuje hranici adresáře (ne prefix řetězce)", () => {
  assert.equal(isPathInsideRoot("D:/vega2/Vega2/src/a.ts", "D:/vega2/Vega2"), true);
  assert.equal(isPathInsideRoot("D:\\vega2\\Vega2\\src\\a.ts", "D:/vega2/Vega2"), true);
  assert.equal(isPathInsideRoot("D:/vega2/Vega2", "D:/vega2/Vega2"), true);
  // prefix, ale jiný adresář
  assert.equal(isPathInsideRoot("D:/vega2/Vega2-evil/a.ts", "D:/vega2/Vega2"), false);
  assert.equal(isPathInsideRoot("D:/vega2/Vega20/a.ts", "D:/vega2/Vega2"), false);
  assert.equal(isPathInsideRoot("/etc/passwd", "D:/vega2/Vega2"), false);
  assert.equal(isPathInsideRoot("D:/vega2/Vega2/src", ""), false);
});

test("isAllowedBuildScript povolí jen známé skripty a nic dalšího", () => {
  for (const ok of ALLOWED_BUILD_SCRIPTS) assert.equal(isAllowedBuildScript(ok), true);
  for (const bad of ["", "build && rm -rf /", "postinstall", "build;ls", "dev", "../build"]) {
    assert.equal(isAllowedBuildScript(bad), false, `měl odmítnout: ${bad}`);
  }
});
