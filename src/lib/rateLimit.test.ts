import test from "node:test";
import assert from "node:assert/strict";
import { RateLimiter, classifyApiPath, type RateLimitRule } from "./rateLimit";

const rules: Record<string, RateLimitRule> = {
  default: { limit: 2, windowMs: 1000 },
  exec: { limit: 1, windowMs: 1000 },
};

test("rate limiter allows hits up to the bucket limit and then blocks", () => {
  let now = 0;
  const limiter = new RateLimiter(rules, () => now);
  assert.equal(limiter.hit("default", "1.2.3.4").allowed, true);
  assert.equal(limiter.hit("default", "1.2.3.4").allowed, true);
  const blocked = limiter.hit("default", "1.2.3.4");
  assert.equal(blocked.allowed, false);
  assert.equal(blocked.retryAfterSec, 1);

  // A different client has its own bucket.
  assert.equal(limiter.hit("default", "5.6.7.8").allowed, true);

  // Window slides: after 1s the old hits expire.
  now = 1001;
  assert.equal(limiter.hit("default", "1.2.3.4").allowed, true);
});

test("rate limiter keeps buckets independent", () => {
  let now = 0;
  const limiter = new RateLimiter(rules, () => now);
  assert.equal(limiter.hit("exec", "ip").allowed, true);
  assert.equal(limiter.hit("exec", "ip").allowed, false);
  assert.equal(limiter.hit("default", "ip").allowed, true);
  now = 2000;
  assert.equal(limiter.hit("exec", "ip").allowed, true);
});

test("classifyApiPath maps expensive routes to their own buckets", () => {
  assert.equal(classifyApiPath("/health"), "health");
  assert.equal(classifyApiPath("/assistant/chat"), "assistant-chat");
  assert.equal(classifyApiPath("/assistant/tts"), "assistant-tts");
  assert.equal(classifyApiPath("/assistant/transcribe"), "assistant-transcribe");
  assert.equal(classifyApiPath("/assistant/test-llm"), "assistant-test-llm");
  assert.equal(classifyApiPath("/fetch-proxy"), "fetch-proxy");
  assert.equal(classifyApiPath("/termux/exec"), "exec");
  assert.equal(classifyApiPath("/memory/state"), "default");
});
