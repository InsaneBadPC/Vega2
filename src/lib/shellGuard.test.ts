import test from "node:test";
import assert from "node:assert/strict";
import {
  MAX_TERMUX_COMMAND_LENGTH,
  isAllowedAuthEnvVar,
  validateTermuxCommand,
} from "./shellGuard.ts";

test("validateTermuxCommand allows ordinary project commands", () => {
  for (const command of [
    "ls -la",
    "npm run build",
    "git status --short",
    "rm -rf ./dist",
    "rm -rf node_modules && npm install",
    "rm -rf build/",
    "echo hello > /tmp/x.txt",
    "pkg install -y nodejs",
  ]) {
    assert.deepEqual(validateTermuxCommand(command), { ok: true }, command);
  }
});

test("validateTermuxCommand blocks destructive filesystem commands", () => {
  for (const command of [
    "rm -rf /",
    "rm -rf /*",
    "rm -rf ~",
    "rm -rf ~/",
    "rm -rf ~/*",
    "rm -rf $HOME",
    'rm -rf "$HOME"',
    "rm -rf $(echo ~)",
    "rm -rf `echo ~`",
    "rm -rf $TMPDIR/../..",
    "rm -r -f /data",
    "rm --recursive --force /",
    "sudo rm -rf /etc",
    "mkfs.ext4 /dev/block/sda1",
    "dd if=/dev/zero of=/dev/block/mmcblk0",
    ":(){ :|:& };:",
    "chmod -R 777 /",
  ]) {
    const result = validateTermuxCommand(command);
    assert.equal(result.ok, false, `should block: ${command}`);
  }
});

test("validateTermuxCommand rejects empty and oversized commands", () => {
  assert.equal(validateTermuxCommand("   ").ok, false);
  const long = `echo ${"a".repeat(MAX_TERMUX_COMMAND_LENGTH)}`;
  assert.equal(validateTermuxCommand(long).ok, false);
});

test("isAllowedAuthEnvVar only permits credential-shaped names", () => {
  assert.equal(isAllowedAuthEnvVar("GITHUB_TOKEN"), true);
  assert.equal(isAllowedAuthEnvVar("OPENAI_API_KEY"), true);
  assert.equal(isAllowedAuthEnvVar("STRIPE_SECRET"), true);
  assert.equal(isAllowedAuthEnvVar("HOME"), false);
  assert.equal(isAllowedAuthEnvVar("PATH"), false);
  assert.equal(isAllowedAuthEnvVar("PWD"), false);
  assert.equal(isAllowedAuthEnvVar("GEMINI_API_KEY"), false);
  assert.equal(isAllowedAuthEnvVar("ANDROID_KEYSTORE_PASSWORD"), false);
  assert.equal(isAllowedAuthEnvVar("VEGA_API_TOKEN"), false);
  assert.equal(isAllowedAuthEnvVar("RANDOM_ENV"), false);
  assert.equal(isAllowedAuthEnvVar(""), false);
});
