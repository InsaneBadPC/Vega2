import test from "node:test";
import assert from "node:assert/strict";
import {
  DEFAULT_APK_BACKEND_URL,
  buildAssistantEndpoint,
  checkAssistantBackendHealth,
  normalizeBackendUrl,
  resolveAssistantBaseUrl,
} from "./assistantApi.ts";

test("normalizeBackendUrl accepts https, local LAN http, strips trailing slash, and rejects garbage", () => {
  assert.equal(normalizeBackendUrl(""), "");
  assert.equal(
    normalizeBackendUrl("https://my-backend.run.app///"),
    "https://my-backend.run.app"
  );
  assert.equal(
    normalizeBackendUrl("my-backend.run.app/"),
    "https://my-backend.run.app"
  );
  assert.equal(
    normalizeBackendUrl("192.168.1.42:3000/"),
    "http://192.168.1.42:3000"
  );
  assert.equal(normalizeBackendUrl("ftp://invalid.host"), null);
  assert.equal(normalizeBackendUrl("not a valid url :::"), null);
});

test("resolveAssistantBaseUrl routes web to same-origin and native APK to hosted Gemini backend", () => {
  assert.equal(
    resolveAssistantBaseUrl({ isNativeApp: false, customUrl: "", envBackendUrl: "" }),
    ""
  );
  assert.equal(
    resolveAssistantBaseUrl({ isNativeApp: true, customUrl: "", envBackendUrl: "" }),
    DEFAULT_APK_BACKEND_URL
  );
  assert.equal(
    resolveAssistantBaseUrl({
      isNativeApp: true,
      customUrl: "",
      envBackendUrl: "https://custom-apk-api.example.com/",
    }),
    "https://custom-apk-api.example.com"
  );
  assert.equal(
    resolveAssistantBaseUrl({
      isNativeApp: false,
      customUrl: "https://override.example.com/",
      envBackendUrl: "https://ignored.example.com",
    }),
    "https://override.example.com"
  );
});

test("buildAssistantEndpoint joins API paths accurately for web and APK", () => {
  assert.equal(
    buildAssistantEndpoint("/api/assistant/chat", { isNativeApp: false }),
    "/api/assistant/chat"
  );
  assert.equal(
    buildAssistantEndpoint("/api/assistant/transcribe", {
      isNativeApp: true,
      envBackendUrl: "https://api.insanevr.app",
    }),
    "https://api.insanevr.app/api/assistant/transcribe"
  );
});

test("checkAssistantBackendHealth reports Gemini readiness and detects non-JSON auth/error pages", async () => {
  const okHealth = await checkAssistantBackendHealth("https://api.insanevr.app", async () => {
    return new Response(
      JSON.stringify({
        ok: true,
        provider: "Google Gemini",
        hasGeminiKey: true,
        models: { chat: "gemini-4-hydrogen", tts: "gemini-3.8-flash-lite-tts" },
        toolsCount: 14,
      }),
      { status: 200, headers: { "content-type": "application/json" } }
    );
  });
  assert.equal(okHealth.ok, true);
  assert.equal(okHealth.hasGeminiKey, true);
  assert.equal(okHealth.toolsCount, 14);
  assert.equal(okHealth.models?.chat, "gemini-4-hydrogen");

  const htmlLoginHealth = await checkAssistantBackendHealth("https://private.run.app", async () => {
    return new Response("<html>Sign in</html>", {
      status: 200,
      headers: { "content-type": "text/html" },
    });
  });
  assert.equal(htmlLoginHealth.ok, false);
  assert.match(htmlLoginHealth.error ?? "", /JSON/i);
});
