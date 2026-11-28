import test from "node:test";
import assert from "node:assert/strict";
import {
  buildPackageInstallCommand,
  buildScriptPluginCommand,
  detectScriptInterpreter,
  executeJsTool,
  interpolateTemplate,
  isPublicHttpUrl,
  normalizeInstalledTool,
  sanitizeScriptPath,
  sanitizeToolName,
  upsertInstalledTool,
} from "./vegaDynamicTools.ts";

test("sanitizeToolName normalizes Czech diacritics and punctuation into safe snake_case", () => {
  assert.equal(sanitizeToolName("Výpočet DPH 21%!"), "vypocet_dph_21");
  assert.equal(sanitizeToolName("  FFmpeg / Video "), "ffmpeg_video");
});

test("buildPackageInstallCommand builds safe commands and rejects shell injection", () => {
  assert.equal(buildPackageInstallCommand("pkg", "ffmpeg"), "pkg install -y ffmpeg");
  assert.equal(buildPackageInstallCommand("npm", "@biomejs/biome"), "npm install -g @biomejs/biome");
  assert.equal(buildPackageInstallCommand("pip", "yt-dlp"), "pip install --upgrade yt-dlp");
  assert.equal(buildPackageInstallCommand("pkg", "ffmpeg; rm -rf /"), null);
  assert.equal(buildPackageInstallCommand("npm", "--evil-flag"), null);
});

test("isPublicHttpUrl permits public APIs and blocks loopback/private SSRF hosts", () => {
  assert.equal(isPublicHttpUrl("https://api.frankfurter.app/latest?from=EUR&to=CZK"), true);
  assert.equal(isPublicHttpUrl("http://127.0.0.1:3000/api/health"), false);
  assert.equal(isPublicHttpUrl("http://localhost:8080"), false);
  assert.equal(isPublicHttpUrl("http://169.254.169.254/latest/meta-data"), false);
  assert.equal(isPublicHttpUrl("http://100.100.100.200/latest/meta-data"), false);
  assert.equal(isPublicHttpUrl("http://metadata.google.internal/computeMetadata/v1/"), false);
  assert.equal(isPublicHttpUrl("http://[::ffff:127.0.0.1]:3000/api/health"), false);
  assert.equal(isPublicHttpUrl("http://[fd00::1]:8080/"), false);
  assert.equal(isPublicHttpUrl("http://192.168.1.1/admin"), false);
  assert.equal(isPublicHttpUrl("file:///etc/passwd"), false);
});

test("interpolateTemplate supports raw, URL-encoded, and shell-escaped interpolation", () => {
  assert.equal(
    interpolateTemplate("https://wttr.in/{{city}}?format=3", { city: "Nové Město" }, "url"),
    "https://wttr.in/Nov%C3%A9%20M%C4%9Bsto?format=3"
  );
  assert.equal(
    interpolateTemplate("echo {{msg}}", { msg: "ahoj 'svete'" }, "shell"),
    "echo 'ahoj '\\''svete'\\'''"
  );
});

test("executeJsTool runs dynamic JS skills safely and shadows browser globals", () => {
  const res = executeJsTool(
    `const base = Number(args.amount || 0); const rate = Number(args.rate || 21); const vat = base * rate / 100; return base + vat;`,
    { amount: "1000", rate: "21" }
  );
  assert.equal(res.ok, true);
  assert.equal(res.output, "1210");

  const sandboxCheck = executeJsTool(`return typeof window + ":" + typeof fetch;`, {});
  assert.equal(sandboxCheck.ok, true);
  assert.equal(sandboxCheck.output, "undefined:undefined");
});

test("normalizeInstalledTool validates package, js, http, shell, and script-path plugin definitions", () => {
  const pkgTool = normalizeInstalledTool({
    runner: "package",
    packageManager: "pkg",
    packageName: "jq",
    description: "JSON procesor pro terminál",
  });
  assert.ok(pkgTool);
  assert.equal(pkgTool.commandTemplate, "pkg install -y jq");

  const badHttp = normalizeInstalledTool({
    runner: "http",
    name: "ssrf",
    urlTemplate: "http://127.0.0.1/secret",
  });
  assert.equal(badHttp, null);

  assert.equal(sanitizeScriptPath("~/scripts/deploy.sh"), "~/scripts/deploy.sh");
  assert.equal(sanitizeScriptPath("../etc/passwd"), null);
  assert.equal(sanitizeScriptPath("~/scripts/run.sh; rm -rf /"), null);
  assert.equal(detectScriptInterpreter("~/scripts/audit.py"), "python3");
  assert.equal(detectScriptInterpreter("~/scripts/build.ts"), "tsx");

  const scriptPlugin = normalizeInstalledTool({
    runner: "script",
    name: "deploy_apk",
    title: "Deploy APK",
    description: "Spustí lokální deploy skript",
    scriptPath: "~/scripts/deploy.sh",
    interpreter: "auto",
    argsTemplate: "--env {{env}}",
  });
  assert.ok(scriptPlugin);
  assert.equal(scriptPlugin.runner, "script");
  assert.equal(scriptPlugin.scriptPath, "~/scripts/deploy.sh");
  assert.equal(
    buildScriptPluginCommand(
      scriptPlugin.scriptPath!,
      scriptPlugin.interpreter,
      scriptPlugin.argsTemplate,
      { env: "prod" }
    ),
    'bash "$HOME/scripts/deploy.sh" --env \'prod\''
  );

  const list1 = upsertInstalledTool([], scriptPlugin);
  assert.equal(list1.next.length, 1);
  assert.ok(list1.saved);
  const list2 = upsertInstalledTool(list1.next, { ...scriptPlugin, scriptPath: "~/scripts/deploy-v2.sh" });
  assert.equal(list2.next.length, 1);
  assert.equal(list2.next[0].scriptPath, "~/scripts/deploy-v2.sh");
});

