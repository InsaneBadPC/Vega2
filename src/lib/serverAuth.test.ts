import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import {
  API_TOKEN_FILE_NAME,
  authorizeRequest,
  extractRequestToken,
  isLoopbackAddress,
  loadApiToken,
  safeCompare,
} from "./serverAuth.ts";

test("isLoopbackAddress recognizes loopback forms and rejects LAN addresses", () => {
  assert.equal(isLoopbackAddress(undefined), true);
  assert.equal(isLoopbackAddress("127.0.0.1"), true);
  assert.equal(isLoopbackAddress("127.8.9.10"), true);
  assert.equal(isLoopbackAddress("::1"), true);
  assert.equal(isLoopbackAddress("::ffff:127.0.0.1"), true);
  assert.equal(isLoopbackAddress("192.168.1.5"), false);
  assert.equal(isLoopbackAddress("10.0.0.2"), false);
  assert.equal(isLoopbackAddress("2001:db8::1"), false);
});

test("authorizeRequest allows loopback, requires a matching token for remote callers", () => {
  assert.deepEqual(
    authorizeRequest({ clientIp: "127.0.0.1", configuredToken: "", presentedToken: "" }),
    { allowed: true, reason: "loopback" }
  );
  assert.deepEqual(
    authorizeRequest({ clientIp: "192.168.1.5", configuredToken: "", presentedToken: "" }),
    { allowed: false, reason: "no_token_configured" }
  );
  assert.deepEqual(
    authorizeRequest({ clientIp: "192.168.1.5", configuredToken: "secret", presentedToken: "nope" }),
    { allowed: false, reason: "invalid_token" }
  );
  assert.deepEqual(
    authorizeRequest({ clientIp: "192.168.1.5", configuredToken: "secret", presentedToken: "secret" }),
    { allowed: true, reason: "token" }
  );
});

test("safeCompare rejects empty and differently sized tokens", () => {
  assert.equal(safeCompare("", ""), false);
  assert.equal(safeCompare("abc", "abcd"), false);
  assert.equal(safeCompare("abc", "abc"), true);
  assert.equal(safeCompare("abc", "abd"), false);
});

test("extractRequestToken accepts header, bearer authorization, and query token", () => {
  assert.equal(extractRequestToken({ headerToken: " h1 " }), "h1");
  assert.equal(extractRequestToken({ authorization: "Bearer abc123" }), "abc123");
  assert.equal(extractRequestToken({ queryToken: "q1" }), "q1");
  assert.equal(extractRequestToken({}), "");
});

test("loadApiToken prefers env, then the file, then generates and chmods one", async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "vega-auth-"));

  const generated = await loadApiToken(dir);
  assert.equal(generated.source, "generated");
  assert.ok(generated.token.length >= 24);
  const onDisk = (await fs.readFile(path.join(dir, API_TOKEN_FILE_NAME), "utf8")).trim();
  assert.equal(onDisk, generated.token);
  if (process.platform !== "win32") {
    const stat = await fs.stat(path.join(dir, API_TOKEN_FILE_NAME));
    assert.equal(stat.mode & 0o777, 0o600);
  }

  const fromFile = await loadApiToken(dir);
  assert.equal(fromFile.source, "file");
  assert.equal(fromFile.token, generated.token);

  process.env.VEGA_API_TOKEN = "env-token-value-1234567890";
  try {
    const fromEnv = await loadApiToken(dir);
    assert.equal(fromEnv.source, "env");
    assert.equal(fromEnv.token, "env-token-value-1234567890");
  } finally {
    delete process.env.VEGA_API_TOKEN;
  }

  await fs.rm(dir, { recursive: true, force: true });
});
