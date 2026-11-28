import test from "node:test";
import assert from "node:assert/strict";
import { isPrivateAddress, isPublicResolvedUrl } from "./ssrfGuard";

test("isPrivateAddress blocks loopback, LAN, CGNAT and IPv6 local ranges", () => {
  for (const ip of [
    "127.0.0.1",
    "10.1.2.3",
    "172.20.0.1",
    "192.168.0.34",
    "169.254.169.254",
    "100.100.100.200",
    "0.0.0.0",
    "::1",
    "::ffff:127.0.0.1",
    "fd00::1",
    "fe80::1",
    "not-an-ip",
  ]) {
    assert.equal(isPrivateAddress(ip), true, ip);
  }
  assert.equal(isPrivateAddress("1.1.1.1"), false);
  assert.equal(isPrivateAddress("2606:4700:4700::1111"), false);
});

test("isPublicResolvedUrl rejects literal private URLs without DNS", async () => {
  assert.equal(await isPublicResolvedUrl("http://127.0.0.1:3000/api"), false);
  assert.equal(await isPublicResolvedUrl("http://192.168.0.34:3000"), false);
  assert.equal(await isPublicResolvedUrl("http://[::1]:3000"), false);
  assert.equal(await isPublicResolvedUrl("file:///etc/passwd"), false);
  assert.equal(await isPublicResolvedUrl("not a url"), false);
});
