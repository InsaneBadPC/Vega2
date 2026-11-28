import test from "node:test";
import assert from "node:assert/strict";
import {
  DEFAULT_API_TOOLS,
  normalizeApiToolProfile,
  resolveApiToolUrl,
  sanitizeEnvVarName,
  upsertApiTool,
} from "./apiToolsConfig";

test("sanitizeEnvVarName accepts valid uppercase env vars and blocks GEMINI_API_KEY or invalid names", () => {
  assert.equal(sanitizeEnvVarName("github_token"), "GITHUB_TOKEN");
  assert.equal(sanitizeEnvVarName("  MY_API_KEY_2 "), "MY_API_KEY_2");
  assert.equal(sanitizeEnvVarName("GEMINI_API_KEY"), undefined);
  assert.equal(sanitizeEnvVarName("123_INVALID"), undefined);
  assert.equal(sanitizeEnvVarName("BAD;RM"), undefined);
});

test("normalizeApiToolProfile validates public HTTPS URLs, strips secret headers, and blocks SSRF", () => {
  const valid = normalizeApiToolProfile({
    name: "GitHub Releases!",
    title: "GitHub Releases",
    description: "Získá nejnovější release",
    baseUrl: "https://api.github.com/",
    pathTemplate: "repos/{{repo}}/releases/latest",
    method: "GET",
    headers: {
      Accept: "application/vnd.github+json",
      Authorization: "Bearer super-secret-should-be-stripped",
      "X-API-Key": "secret-key",
    },
    authEnvVar: "github_token",
    timeoutMs: 999999,
  });

  assert.ok(valid);
  assert.equal(valid.name, "github_releases");
  assert.equal(valid.baseUrl, "https://api.github.com");
  assert.equal(valid.pathTemplate, "/repos/{{repo}}/releases/latest");
  assert.equal(valid.authEnvVar, "GITHUB_TOKEN");
  assert.equal(valid.timeoutMs, 20000);
  assert.deepEqual(valid.headers, { Accept: "application/vnd.github+json" });

  const ssrf = normalizeApiToolProfile({
    name: "internal_admin",
    baseUrl: "http://127.0.0.1:8080",
    pathTemplate: "/admin",
  });
  assert.equal(ssrf, null);
});

test("resolveApiToolUrl interpolates URL parameters safely and preserves baseUrl", () => {
  const profile = DEFAULT_API_TOOLS[0];
  assert.ok(profile);
  const url = resolveApiToolUrl(profile, { owner: "acme", repo: "my repo" });
  assert.equal(url, "https://api.github.com/repos/acme/my%20repo/releases/latest");
});

test("upsertApiTool inserts new API profiles and updates existing ones in place", () => {
  const base = [...DEFAULT_API_TOOLS];
  const inserted = upsertApiTool(base, {
    name: "custom_status",
    title: "Custom Status",
    description: "Health endpoint",
    baseUrl: "https://httpbin.org",
    pathTemplate: "/status/{{code}}",
    method: "GET",
  });
  assert.ok(inserted.saved);
  assert.equal(inserted.next.length, base.length + 1);
  assert.equal(inserted.next[0].name, "custom_status");

  const updated = upsertApiTool(inserted.next, {
    ...inserted.saved,
    description: "Updated health endpoint",
  });
  assert.ok(updated.saved);
  assert.equal(updated.next.length, inserted.next.length);
  assert.equal(updated.next[0].description, "Updated health endpoint");
});
