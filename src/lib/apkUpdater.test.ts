import test from "node:test";
import assert from "node:assert/strict";
import {
  checkForGitHubApkUpdate,
  compareVersions,
  normalizeGitHubRepo,
  parseGitHubReleaseApk,
} from "./apkUpdater";

test("compareVersions compares semantic and CI build versions accurately", () => {
  assert.ok(compareVersions("1.0.1", "1.0.0") > 0);
  assert.ok(compareVersions("v1.0.12", "1.0.2") > 0);
  assert.equal(compareVersions("v1.0.0", "1.0.0"), 0);
  assert.ok(compareVersions("1.0.0", "1.1.0") < 0);
});

test("normalizeGitHubRepo accepts owner/repo and full GitHub URLs", () => {
  assert.equal(normalizeGitHubRepo("insanebad/Insane-AI-Agent-VR"), "insanebad/Insane-AI-Agent-VR");
  assert.equal(
    normalizeGitHubRepo("https://github.com/insanebad/Insane-AI-Agent-VR.git"),
    "insanebad/Insane-AI-Agent-VR"
  );
  assert.equal(normalizeGitHubRepo("invalid repo"), null);
});

test("parseGitHubReleaseApk extracts .apk asset metadata", () => {
  const parsed = parseGitHubReleaseApk({
    tag_name: "v1.0.9",
    name: "Build #9",
    body: "Nový multi-agent orchestrátor",
    published_at: "2026-11-19T10:00:00Z",
    assets: [
      { name: "checksums.txt", browser_download_url: "https://example.com/c.txt", size: 120 },
      {
        name: "insane-ai-agent-vr-v1.0.9.apk",
        browser_download_url: "https://example.com/app.apk",
        size: 18_400_000,
      },
    ],
  });
  assert.ok(parsed);
  assert.equal(parsed.version, "1.0.9");
  assert.equal(parsed.apkName, "insane-ai-agent-vr-v1.0.9.apk");
  assert.equal(parsed.apkUrl, "https://example.com/app.apk");
});

test("checkForGitHubApkUpdate detects newer APK build from GitHub Releases API", async () => {
  const mockFetch = (async () =>
    new Response(
      JSON.stringify({
        tag_name: "v1.0.15",
        name: "Auto APK #15",
        body: "Automatický build z push",
        published_at: "2026-11-19T12:00:00Z",
        html_url: "https://github.com/insanebad/agent-vr/releases/tag/v1.0.15",
        assets: [
          {
            name: "insane-ai-agent-vr-1.0.15.apk",
            browser_download_url:
              "https://github.com/insanebad/agent-vr/releases/download/v1.0.15/insane-ai-agent-vr-1.0.15.apk",
            size: 15_200_000,
          },
        ],
      }),
      { status: 200, headers: { "content-type": "application/json" } }
    )) as unknown as typeof fetch;

  const res = await checkForGitHubApkUpdate("insanebad/agent-vr", "1.0.0", mockFetch);
  assert.equal(res.status, "update-available");
  assert.equal(res.latest?.tagName, "v1.0.15");
  assert.match(res.latest?.apkUrl ?? "", /\.apk$/);

  const upToDate = await checkForGitHubApkUpdate("insanebad/agent-vr", "1.0.15", mockFetch);
  assert.equal(upToDate.status, "up-to-date");
});
