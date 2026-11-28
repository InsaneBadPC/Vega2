# Security Summary

**Reviewed Files**: 68
**Issues Resolved**: 6

### Issues Resolved
| Area | File | Line | What Was Happening | Impact | Status | How It Was Fixed |
|---|---|---|---|---|---|---|
| Redirect & IPv6/Metadata SSRF Protection | `server.ts` / `src/lib/vegaDynamicTools.ts` | 763 / 143 | `/api/assistant/fetch-proxy` followed upstream HTTP redirects by default, and `isPublicHttpUrl` did not block IPv4-mapped IPv6 (`::ffff:127.0.0.1`), private IPv6 (`fc00::/7`, `fe80::/10`), or cloud metadata hosts (`metadata.google.internal`, `100.100.100.200`). | High | Fixed | Set `redirect: "error"` on outbound proxy fetches and expanded `isPublicHttpUrl` to block IPv6 loopback/private/mapped addresses, CGNAT, and cloud metadata hosts. |
| Server Path Confinement in Script Verification | `server.ts` | 228 | `/api/termux/verify-script` permitted arbitrary absolute paths (such as `/etc/passwd`) to be probed with `fs.access`, exposing file existence outside the workspace. | Medium | Fixed | Resolved non-bare paths against allowed roots (`process.cwd()`, `os.homedir()`, `agentHome`, `/data/data/com.termux/files`) and rejected paths outside those directories with a `400` response. |
| Skill Script Directory Confinement | `src/memory/markdownStore.ts` | 478 | `writeSkill` checked for `..` on raw script keys before `path.join` without normalizing backslashes or verifying the resolved path stayed inside the skill's `scripts/` directory. | Medium | Fixed | Normalized script keys and enforced `path.resolve(scriptsBaseDir, subPath).startsWith(scriptsBaseDir + path.sep)` before creating or writing files. |
| Cross-Origin Resource Sharing (CORS) Policy | `server.ts` | 140 | The `/api` middleware reflected any arbitrary `Origin` header (`Access-Control-Allow-Origin: origin || "*"`), allowing external websites to call local or preview API endpoints cross-origin. | Medium | Fixed | Restricted `Access-Control-Allow-Origin` to an explicit allowlist of Capacitor/Android/local origins (`https://localhost`, `capacitor://localhost`, `http://localhost:3000`, `http://127.0.0.1:3000`) and same-host origins. |
| Native Android APK Filename & Workdir Traversal | `android/java/cz/insanebadpc/vega2/TermuxBridgePlugin.java` | 182 / 317 | `downloadAndInstallApk` passed `fileName` directly to `new File(outDir, fileName)` without stripping path segments, and `normalizeWorkdir` concatenated relative `cwd` strings without canonical normalization. | Medium | Fixed | Stripped directory components from `fileName`, verified `targetFile.getCanonicalPath().startsWith(outDir.getCanonicalPath() + File.separator)`, canonicalized `normalizeWorkdir` within Termux home or `/storage/emulated/0`, bounded command output to 256 KB, and cleared `CALLS` in `handleOnDestroy()`. |
| Android Application Backup Flag | `android/AndroidManifest.xml` | 18 | `android:allowBackup="true"` allowed ADB backup extraction of application and WebView storage. | Low | Fixed | Set `android:allowBackup="false"` in `AndroidManifest.xml`. |

### Safeguards Verified
| Area | File | How It's Protected |
|---|---|---|
| API Keys & Secrets | `server.ts` / `src/lib/apiToolsConfig.ts` / `.env.example` | `GEMINI_API_KEY` and external API tokens (`GITHUB_TOKEN`) are read exclusively from server-side `process.env` and never exposed to the browser or saved in client storage. |
| Memory & Log Secret Scanning | `src/memory/secretGuard.ts` / `src/lib/assistantSecurity.ts` | Deterministic regex scanners block API keys, Bearer/JWT tokens, private keys, and password assignments before any memory item, episode, or audit entry is persisted. |
| Database Queries (SQLite FTS5) | `src/memory/sqliteIndex.ts` | All SQLite operations use prepared statements (`db.prepare(...).run/all(...)`) with parameterized placeholders (`?`), and FTS5 queries strip special operators via `sanitizeFtsQuery`. |
| Scripted Skill Approval Gate | `src/memory/skillLifecycle.ts` | Scripted skills start in `draft` status and cannot execute until explicitly approved by the user; any byte change on disk invalidates the pinned `SHA-256` hash and revokes active status. |
| Authoritative Risk Tiers & Prompt Injection Defense | `src/lib/assistantSecurity.ts` | Tool calls are classified into Risk Tiers 0–3 on the application side (destructive commands like `curl | sh` and `rm -rf /` are hard-blocked), and untrusted content is scanned and fenced against prompt injection. |

## PoC Verification

### 1. SSRF Protection via IPv6-Mapped Loopback, Cloud Metadata & Redirects

#### Summary
| Field | Value |
|---|---|
| Issue Type | Server-Side Request Forgery (SSRF) |
| Impact | High |
| Affected File | `src/lib/vegaDynamicTools.ts:143`, `server.ts:763` |
| Test Scenario | `POST /api/assistant/fetch-proxy` with `{"url": "http://[::ffff:127.0.0.1]:3000/api/memory/state"}` or `{"url": "http://metadata.google.internal/computeMetadata/v1/"}` |

#### How It Was Fixed
Expanded `isPublicHttpUrl` to block IPv6 loopback/private/IPv4-mapped addresses (`::ffff:...`, `fc00::/7`, `fe80::/10`), CGNAT (`100.64.0.0/10`), and cloud metadata hostnames (`metadata`, `metadata.google.internal`), and configured `fetch` in `/api/assistant/fetch-proxy` with `redirect: "error"` so public endpoints cannot redirect into internal services.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Test payload `{"url": "http://[::ffff:127.0.0.1]:3000/api/memory/state"}` arrives at `POST /api/assistant/fetch-proxy` (`server.ts:717`) | Input enters route handler |
| 2 | Handler calls `isPublicHttpUrl(url)` (`server.ts:733` -> `src/lib/vegaDynamicTools.ts:143`) | `host.startsWith("::ffff:")` matches at line 169 and returns `false` |
| 3 | Route immediately responds with HTTP `400` (`Nepovolená nebo neveřejná URL adresa.`) without performing any network request | **Handled Safely** |

#### Conclusion
**Fix Verified** - Direct and redirect-based SSRF attempts against loopback, private IPv4/IPv6, and cloud metadata endpoints are rejected before any internal response can be fetched.

---

### 2. Server Filesystem Confinement in `/api/termux/verify-script`

#### Summary
| Field | Value |
|---|---|
| Issue Type | Arbitrary File Existence Probing / Path Confinement |
| Impact | Medium |
| Affected File | `server.ts:228` |
| Test Scenario | `POST /api/termux/verify-script` with `{"scriptPath": "/etc/passwd"}` |

#### How It Was Fixed
Resolved non-bare script paths with `path.resolve` and verified that the target path resides within an allowlist of base directories (`process.cwd()`, `os.homedir()`, `memoryService.store.agentHome`, or `/data/data/com.termux/files`) using a trailing `path.sep` check before calling `which` or `fs.access`.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Request `{"scriptPath": "/etc/passwd"}` arrives at `POST /api/termux/verify-script` (`server.ts:207`) | Input enters handler |
| 2 | `rawTarget` resolves to `"/etc/passwd"` and is checked against `allowedRoots` (`server.ts:235-244`) | `isConfinedPath` evaluates to `false` |
| 3 | Handler returns HTTP `400` (`Cesta ke skriptu musí být uvnitř domovského adresáře, projektu nebo Termuxu.`) before `fs.access` is called | **Handled Safely** |

#### Conclusion
**Fix Verified** - Callers can no longer probe the existence or permissions of system files outside the application workspace and agent home directory.

---

### 3. Skill Script Path Traversal Confinement

#### Summary
| Field | Value |
|---|---|
| Issue Type | Path Traversal in Skill Script Persistence |
| Impact | Medium |
| Affected File | `src/memory/markdownStore.ts:478` |
| Test Scenario | `POST /api/skills/propose` with `scripts: { "..\\escape.sh": "#!/bin/sh\necho pwn" }` |

#### How It Was Fixed
Normalized backslashes to forward slashes, stripped leading slashes and `scripts/` prefixes, resolved the target path with `path.resolve(scriptsBaseDir, subPath)`, and enforced `fullScript.startsWith(scriptsBaseDir + path.sep)` before writing any file.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Input `scripts: { "..\\escape.sh": "..." }` reaches `MarkdownMemoryStore.writeSkill` (`src/memory/markdownStore.ts:477`) | Script entry loop begins |
| 2 | `normalizedRel` converts `..\\escape.sh` to `../escape.sh`, and both the `..` check and `fullScript.startsWith(scriptsBaseDir + path.sep)` guard at line 483–489 evaluate | Traversal entry is skipped |
| 3 | No file is written outside `<skillDir>/scripts/` (verified by unit test in `src/memory/memorySystem.test.ts:313`) | **Handled Safely** |

#### Conclusion
**Fix Verified** - Skill script files are strictly confined to the skill's `scripts/` subdirectory across all path separator formats.
