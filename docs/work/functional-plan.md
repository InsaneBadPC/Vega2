> **Stav:** implementováno v commitu „workspace API“ — viz `docs/VERIFICATION.md` (reálný build + reálný zápis). Plán je původní návrh, detaily se mohou lišit.

# Funkční plán: nahrazení simulací skutečnými operacemi

**Repozitář:** `D:/vega2/Vega2`
**Datum:** 2026-11-29
**Rozsah:** backend (`server.ts`), datová vrstva workspace, klientské přepojení (`Home.tsx`, `workspaceStore.ts`), testy.
**Zásada:** tento dokument je návrh. V této analýze nebyl změněn žádný zdrojový soubor.

---

## 0. Jak vznikla diagnóza (co bylo skutečně spuštěno)

Vše níže je ověřené čtením souborů nebo spuštěním příkazu v tomto pracovním adresáři. Co jsem nespustil, je označeno jako **návrh** nebo **neověřeno**.

| # | Příkaz / úkon | Výsledek |
|---|---|---|
| 1 | `Get-Content src\lib\workspaceStore.ts` | 404 řádků, simulovaný build na `workspaceStore.ts:401-412` |
| 2 | čtení `server.ts` (1249 řádků) | `express.json({limit:"12mb"})` na `server.ts:155`, rate limit na `server.ts:170-181`, `/api/termux/exec` na `server.ts:1140-1276`, `/api` 404 na `server.ts:1280-1282`, SPA fallback až za tím |
| 3 | `node -v` | `v24.20.0` (CI má Node 22 – `.github/workflows/build-apk.yml`, `NODE_VERSION: "22"`) |
| 4 | `node -e "require('./node_modules/express/package.json').version"` | `5.3.0`; `body-parser` `2.4.0` |
| 5 | čtení `node_modules/body-parser/lib/read.js:46-50` | `if (onFinished.isFinished(req)) { debug('body already parsed'); next(); return }` – druhý JSON parser na téže cestě tělo **znovu neparsuje** |
| 6 | `node -e` test `path.resolve` + prefix | `D:/vega2/Vega2evil/x` → `naivePrefix=true`, `separatorPrefix=false`; `C:/Windows/...` je absolutní a přebije root; `.git/config` zůstane uvnitř rootu |
| 7 | `node -e` test atomického zápisu v `os.tmpdir()` | `writeFile(tmp)` + `rename(tmp, target)` přepsal existující soubor: `content= new tmpExists= false` |
| 8 | `node -e` spuštění npm bez shellu | `execFile(process.execPath, [npm-cli.js, '--version'])` → `code 0`, `11.19.0`; `npm run test` → `code 1`, `npm error Missing script: "test"` |
| 9 | `node -e` prototyp validátoru cest a allowlistu | 18 případů cest + 11 skriptů, výsledky v § 9 |
| 10 | `npx tsx --test src/lib/rateLimit.test.ts` | `pass 3`, `fail 0` – runner pro nový test funguje |
| 11 | `npx tsx -e "import('./src/lib/termux.ts')..."` | import `termux.ts` i `assistantApi.ts` v Node projde bez side-effectů (`buildAssistantEndpoint('/api/health')` → `/api/health`) |
| 12 | `git rev-parse --abbrev-ref HEAD` / `git status --porcelain=v1 -b` | `main`; první řádek `## main...origin/main`, 7 untracked položek (`.audit/`, `public/_*.js`) |

**Neověřeno v této analýze:** chování zařízení s Android APK, reálné HTTP volání nových endpointů (ještě neexistují), chování `fs.realpath` na symlinku uvnitř rootu (na Windows zde není čím testovat bez vytvoření symlinku).

---

## 1. Diagnóza: co je dnes simulace a co není

Zadání popisuje tři vady. Dvě platí doslova, jedna platí jen v části případů. Uvádím to tak, jak to v kódu skutečně je – bez toho by plán „opravoval“ něco, co už funguje, a minul místo, kde simulace skutečně přežívá.

### 1.1 Simulovaný build – potvrzeno

`src/lib/workspaceStore.ts:401-412`:

```ts
if (lower === "npm run build" || lower === "vite build") {
  return {
    output: [
      "> vega2@1.0.0 build",
      "> vite build",
      "✓ modules transformed.",
      "dist/public/index.html   0.62 kB",
      "dist/public/assets/index.js  (Three.js + React bundle)",
      "✓ built → připraveno pro Capacitor APK",
    ],
  };
}
```

Funkce nic nespouští, vrací natvrdo text. Navíc `workspaceStore.ts:311` v nápovědě (`help`) tvrdí „Simuluje produkční build“, takže simulace je v UI dokonce přiznaná – ale jen v nápovědě, ne ve výstupu.

**Kde je tento kód reálně dosažitelný:** `executeSandboxCommand` se volá ze tří míst:

- `Home.tsx:2171` `runShellCommand` – ale jen když `isTermuxBridgeAvailable()` vrátí `false` (`Home.tsx:2178`). Ve webu vrací `true`, protože `getTermuxHttpBridgeUrl()` (`termux.ts:367-378`) defaultně vrací `"/api/termux"` a `isTermuxBridgeAvailable()` (`termux.ts:449-455`) testuje neprázdnost URL. **Terminál v prohlížeči tedy dnes reálně posílá příkazy na `/api/termux/exec`.**
- `Home.tsx:2142` `sendMessage` – větev `else if (lower.includes("build"))`, dosažitelná jen když bridge není dostupný (`Home.tsx:2111` vrací early).
- `Home.tsx:2017` multi-agent pipeline – větev `else` když `native === false` (`Home.tsx:1981`).

**Důsledek:** falešné „✓ built“ se zobrazí v offline režimu (bridge `disabled`) a v testech/SSR. Není to tedy hlavní cesta, ale je to jediná cesta, jak dnes „build“ dopadne, když backend neodpovídá – a vydává se za úspěch.

### 1.2 Simulované zápisy – potvrzeno pro AI, částečně pro editor

**AI cesta je čistá simulace.** `Home.tsx:2525-2556`, akce `create_or_edit_file`:

```ts
setFiles((prev) => { /* … */ });
setSelectedFilePath(action.path);
setOpenPanels((p) => ({ ...p, W08: true }));
logAgentEvent(`AI Asistent upravil soubor: ${action.path}`);
```

Nikde není zápis na disk. Jediná perzistence je `localStorage` (`Home.tsx:917`, klíč `insane-vr-files-v1` z `Home.tsx:201`). AI tedy „upraví soubor“, který existuje jen v paměti prohlížeče.

**Editor zapisuje, ale přes shell string, ne přes FS API.** `Home.tsx:1444-1455`:

```ts
const updateSelectedFile = (newContent: string) => {
  setFiles(/* … */);
  if (isTermuxBridgeAvailable()) {
    void writeTermuxFile(termuxCwd, selectedFile.path, newContent).then(() =>
      fetchTermuxGitDiff(termuxCwd).then((diffs) => { if (diffs) setNativeGitDiffs(diffs); })
    );
  }
};
```

`writeTermuxFile` (`termux.ts:646-657`) skládá shell příkaz:

```ts
const cmd = `printf %s ${shellEscapeSingle(b64)} | base64 -d > ${shellEscapeSingle(relPath)}`;
```

To je zápis přes `/api/termux/exec` (`server.ts:1140`), nikoli přes souborové API. Konkrétní důsledky, které plán řeší:

- **bez záruky atomicity** – přerušený zápis nechá půlku souboru;
- **bez limitů** – celý soubor base64 → argv shellu na každý stisk klávesy;
- **bez validace cesty** – ochrana je jen `shellEscapeSingle`, takže `../../x` projde;
- **chyba se zahazuje** – `.then()` bez `catch`, výsledek `TermuxResult` se nekontroluje;
- **tichý fallback cwd** – `server.ts:1178-1190`: pokud `cwd` neexistuje, `targetDir` zůstane `__dirname` a relativní cesta se zapíše do kořene repa, ne do očekávané složky;
- **write amplification** – zápis celého souboru na každý znak.

### 1.3 Terminálové příkazy vs. souborové operace – potvrzeno s upřesněním

Terminálové příkazy jdou přes `/api/termux/exec` (`server.ts:1140-1276`) – to je pravda a je to v pořádku. Souborové operace (`ls`, `cat`, `touch`, `git status`) jdou také tam, ale jako **shellové stringy**, ne jako API s kontraktem:

- `listTermuxProjectFiles` (`termux.ts:625-637`) posílá `find . -maxdepth 3 -type f … | sed … | head -n 40`;
- `readTermuxFile` (`termux.ts:639-644`) posílá `cat -- <path>`;
- `deleteTermuxFile` (`termux.ts:659-661`) posílá `rm -f -- <path>`.

To znamená: žádné strukturované chyby, žádný limit velikosti, žádná ochrana proti cestě mimo workspace, žádná možnost odlišit „soubor neexistuje“ od „shell selhal“.

### 1.4 Souhrnná tabulka

| Vada | Soubor:řádek | Dnešní chování | Stav dle zadání |
|---|---|---|---|
| Simulovaný build | `workspaceStore.ts:401-412` | natvrdo `✓ built`, nic se nespustí | potvrzeno (fallback větev) |
| Build volaný z AI intentu | `Home.tsx:2142-2151`, `Home.tsx:2017-2026` | `executeSandboxCommand("npm run build")` bez backendu | potvrzeno |
| AI zápis souboru | `Home.tsx:2525-2556` | jen React state + localStorage | potvrzeno |
| Editor zápis | `Home.tsx:1444-1455` → `termux.ts:646-657` | reálný zápis přes shell string, chyby zahozené | **upřesněno**: zapisuje, ale mimo FS API a bez záruk |
| FS operace v terminálu | `termux.ts:625-661` → `server.ts:1140` | shell stringy místo API | potvrzeno |
| Git stav | `Home.tsx:697-701` | natvrdo `["main","feat/vega-vr","fix/termux-bridge"]` | potvrzeno |

---

## 2. Cílový stav

```
Prohlížeč (Home.tsx)
   │
   ├─ src/lib/workspaceFs.ts ──► fetch ──► server.ts /api/workspace/*
   │      │                                   │
   │      └─ při {ok:false, code:"network"} ──┴─► simulace (jasně označená)
   │
   └─ nativní APK: TermuxBridge (beze změny)

server.ts
   ├─ /api/workspace/list    GET
   ├─ /api/workspace/file    GET / PUT (atomicky)
   ├─ /api/workspace/build   POST (allowlist, timeout, reálný exitCode)
   └─ /api/workspace/status  GET (git)
        │
        └─ src/lib/workspaceServer.ts  (Node-only: resolve, IO, npm, git)
             └─ src/lib/workspaceFs.ts (browser-safe: validátory cest a skriptů, sdílené s klientem)
```

Pravidlo, které drží celý návrh: **validátory jsou jedny** (`src/lib/workspaceFs.ts`, bez Node importů) a používají je klient i server. Klient tak odmítne cestu ještě před síťovým voláním a server je.authorita.

---

## 3. Nové a měněné soubory

| Soubor | Typ | Odpovědnost |
|---|---|---|
| `src/lib/workspaceFs.ts` | nový | čisté validátory (`normalizeWorkspacePath`, `isAllowedBuildScript`), typy, 5 klientských funkcí, fallback `{ok:false}` |
| `src/lib/workspaceServer.ts` | nový | Node-only: `resolveWorkspacePath`, `listDirectory`, `readTextFile`, `writeTextFileAtomic`, `runPackageScript`, `readGitStatus` |
| `src/lib/rateLimit.ts` | měněný | 3 nové buckety + `classifyApiPath(path, method)` |
| `server.ts` | měněný | konstanta `WORKSPACE_ROOT`, body guard, 5 routek, import |
| `src/lib/workspaceFs.test.ts` | nový | testy validátorů, bez sítě |
| `src/lib/workspaceStore.ts` | měněný | extrakce simulace do pojmenované funkce + parsery příkazů |
| `src/pages/Home.tsx` | měněný | přepojení 10 míst (§ 8) |
| `package.json` | měněný (volitelné P0.5) | chybějící skripty `test` a `typecheck` |

---

## 4. API kontrakt

### 4.1 Společné konvence

- Všechny route pod `/api/workspace` **dědí** existující auth (`server.ts:243-278`) i CORS (`server.ts:198-235`). Nic nového se nezavádí.
- Odpověď je vždy JSON. Chyba má tvar `{ ok:false, code, error, status? }`, úspěch `{ ok:true, ... }`.
- `code` je strojový identifikátor (klient se podle něj rozhoduje o fallbacku), `error` je česká věta pro UI.
- Časy jsou `mtimeMs` (number, epoch ms), hashe `sha256` (hex).

Tabulka kódů:

| code | HTTP | Kdy |
|---|---|---|
| `empty` / `invalid_type` / `too_long` / `nul_byte` / `tilde` / `absolute` / `traversal` / `git_dir` / `protected` | 400 | validace cesty nebo vstupu |
| `outside_root` | 403 | cesta prošla validací, ale `resolve` skončil mimo root (symlink, jiný drive) |
| `not_found` | 404 | soubor/adresář neexistuje |
| `is_directory` | 400 | `GET file` na adresář, `PUT` na adresář |
| `too_large` | 413 | obsah nebo soubor nad limit |
| `binary` | 415 | soubor obsahuje NUL byte |
| `script_not_allowed` | 400 | skript není v allowlistu |
| `script_not_defined` | 400 | skript není v `package.json` |
| `build_in_progress` | 409 | jiný build běží |
| `remote_write_blocked` | 403 | vzdálený klient bez `VEGA_ALLOW_REMOTE_FS=1` |
| `git_unavailable` / `not_a_repo` | 200 + `ok:false` | git chybí / složka není repo (klient použije simulaci) |
| `network` | – | pouze klient: backend neodpovídá |

### 4.2 `GET /api/workspace/list?path=...`

`path` je relativní k `WORKSPACE_ROOT`, prázdný = root. Nikdy nevrací rekurzivně.

```json
{
  "ok": true,
  "path": "src/lib",
  "entries": [
    { "name": "workspaceFs.ts", "path": "src/lib/workspaceFs.ts", "type": "file", "size": 8123, "mtimeMs": 1764400000000 },
    { "name": "hooks", "path": "src/lib/hooks", "type": "dir", "size": 0, "mtimeMs": 1764400000000 }
  ],
  "truncated": false
}
```

- `type`: `"file" | "dir" | "symlink"`.
- Skryté položky: `.git`, `node_modules`, `dist`, `.gradle`, `build`, `.turbo` se přeskakují (konstanta `WORKSPACE_HIDDEN_NAMES`).
- Limit `WORKSPACE_MAX_LIST_ENTRIES = 1000`; při překročení `truncated: true`.
- Řazení: adresáře první, pak abecedně.

### 4.3 `GET /api/workspace/file?path=...`

```json
{ "ok": true, "path": "src/agent/worker.ts", "content": "…", "size": 421, "mtimeMs": 1764400000000, "sha256": "9f2c…" }
```

- `size > WORKSPACE_MAX_READ_BYTES` (1 MiB) → 413 `too_large`.
- NUL byte v prvních 8192 B → 415 `binary`.
- Adresář → 400 `is_directory`.
- Čtení je povoleno i vzdáleným klientům s tokenem (read-only), **kromě** `PROTECTED_READ` (`.env`, `.env.local`, `.env.production`) → 403 `protected`.

### 4.4 `PUT /api/workspace/file`

```json
{ "path": "src/agent/worker.ts", "content": "export const x = 1;\n" }
```

```json
{ "ok": true, "path": "src/agent/worker.ts", "size": 21, "sha256": "…", "mtimeMs": 1764400000123, "created": false }
```

- Tělo max 1 MiB (`WORKSPACE_MAX_WRITE_BYTES`), kontrola **dvakrát**: hlavička `Content-Length` před čtením těla, pak přesná délka `Buffer.byteLength(content, "utf8")`.
- Zápis je atomický: tmp soubor ve stejném adresáři → `rename`. Ověřeno v tomto prostředí (§ 0, řádek 7).
- Zachovává se právo existujícího souboru (`stat().mode & 0o777`), nový soubor `0o644`. Bez toho by přepsání skriptu shodilo `+x`.
- `created: true`, pokud soubor před zápisem neexistoval.
- Rodičovské adresáře se vytvoří (`mkdir -p`), ale jen uvnitř rootu.

### 4.5 `POST /api/workspace/build`

```json
{ "script": "build" }
```

```json
{
  "ok": false,
  "script": "build",
  "command": "npm run build",
  "exitCode": 2,
  "stdout": "> vega2@1.0.0 build\n> vite build\n…",
  "stderr": "error during build: …",
  "durationMs": 8421,
  "timedOut": false,
  "truncated": false
}
```

- Allowlist: `build`, `lint`, `test`, `typecheck` (`ALLOWED_BUILD_SCRIPTS`).
- Před spuštěním se čte `package.json` a ověří `scripts[script]`. **Dnes `test` a `typecheck` v `package.json` nejsou** (`package.json:6-12` obsahuje jen `dev`, `start`, `build`, `lint`, `preview`) → vrací 400 `script_not_defined` s polem `available`. To je správné chování, ne chyba endpointu.
- Spouští se **bez shellu**: `execFile(process.execPath, [npm-cli.js, "run", script])`. Ověřeno (§ 0, řádek 8).
- Timeout `VEGA_BUILD_TIMEOUT_MS`, default 180 000 ms, clamp 10 000–600 000. Při překročení `timedOut: true`, `exitCode: 124`.
- `maxBuffer` 4 MiB; do odpovědi jde max 200 000 znaků z každého streamu, pak `truncated: true`.
- Single-flight: dokud běží build, další požadavek dostane 409 `build_in_progress` (dva souběžné buildy si rozbijí `dist/`).
- HTTP 200 i při nenulovém `exitCode` – příkaz proběhl, klient potřebuje skutečný kód. 400/403/409/500 jen pro odmítnutí nebo selhání infrastruktury.

### 4.6 `GET /api/workspace/status`

```json
{
  "ok": true,
  "branch": "main",
  "upstream": "origin/main",
  "ahead": 0,
  "behind": 0,
  "clean": false,
  "changes": [
    { "status": "??", "path": ".audit/" },
    { "status": "??", "path": "public/_modals.js" }
  ],
  "counts": { "modified": 0, "added": 0, "deleted": 0, "untracked": 7 }
}
```

- Zdroj: `git status --porcelain=v1 -b`, timeout 5 000 ms, `maxBuffer` 1 MiB.
- První řádek `## main...origin/main`; parsuje se `## <branch>[..<upstream>][ [ahead N, behind M]]`.
- Rename `R  starý -> nový` → `path` = nová cesta.
- Git chybí → `{ok:false, code:"git_unavailable"}` s HTTP 200, aby klient mohl přejít na simulaci bez výjimky.

---

## 5. Bezpečnostní pravidla (konkrétně, po jednom)

### S1 – `WORKSPACE_ROOT` je jediný kořen

```ts
// server.ts, za řádkem 62 (const __dirname = …)
const WORKSPACE_ROOT = path.resolve(process.env.VEGA_WORKSPACE_ROOT || __dirname);
```

- `__dirname` je složka `server.ts`, tedy kořen repa (`server.ts:62`). V dev i prod je to stejné.
- Přepsat lze jen env proměnnou `VEGA_WORKSPACE_ROOT` – vědomé rozhodnutí správce, ne vstup z requestu.

### S2 – zákaz absolutních cest a UNC

```ts
if (path.isAbsolute(raw) || /^[a-zA-Z]:/.test(raw)) return { ok: false, code: "absolute" };
```

`path.isAbsolute` na Windows vrací `true` pro `/etc/passwd`, `C:/x`, `C:\x`, `\\srv\share\x` i `//srv/share/x` – ověřeno (§ 0, řádek 9). Regex na drive letter je pojistka pro POSIX, kde `C:/x` absolutní není.

### S3 – zákaz `..` jako segmentu (před resolverem)

```ts
const parts = raw.split(/[\\/]+/).filter((p) => p !== "" && p !== ".");
if (parts.some((p) => p === "..")) return { ok: false, code: "traversal" };
```

Kontrola je na segmenty, ne na substring – `src/muj..soubor.ts` projde, `src/../../x` ne.

### S4 – prefix check se separátorem (ne `startsWith(root)`)

```ts
const abs = path.resolve(root, parts.join("/"));
const rootWithSep = root.endsWith(path.sep) ? root : root + path.sep;
if (abs !== root && !abs.startsWith(rootWithSep)) return { ok: false, code: "outside_root" };
```

`startsWith(root)` bez separátoru je reálná díra: `D:/vega2/Vega2evil/x` vrací `true`, se separátorem `false` – ověřeno (§ 0, řádek 6). Toto je jediné místo, kde se rozhoduje o úniku z rootu, a musí být po `path.resolve`, ne před ním.

### S5 – zákaz `.git` (a dalších spouštěcích ploch)

```ts
if (parts.some((p) => p.toLowerCase() === ".git")) return { ok: false, code: "git_dir" };
const PROTECTED_WRITE = [/^package-lock\.json$/, /^\.github\/workflows\//];
```

- `.git` je zakázaný pro čtení i zápis – jinak lze přepsat hooky a `config`.
- `package-lock.json` a `.github/workflows/**` jsou zakázané pro zápis: nejsou kryté allowlistem build skriptů, ale spouštějí kód (lockfile pinuje `postinstall`, workflow spouští CI). Čtení povoleno.
- `PROTECTED_READ = [".env", ".env.local", ".env.production"]` – čtení 403, aby token vzdáleného klienta nevytáhl secrety.

### S6 – NUL byte a řídicí znaky

```ts
if (typeof raw !== "string") return { ok: false, code: "invalid_type" };
if (raw.length > WORKSPACE_MAX_PATH_LENGTH) return { ok: false, code: "too_long" };
if (raw.includes("\u0000")) return { ok: false, code: "nul_byte" };
if (/[\u0000-\u001f]/.test(raw)) return { ok: false, code: "control_chars" };
```

NUL je klasický truncation vektoru v C rozhraních; řídicí znaky nemají v cestě co dělat (a rozbily by logy).

### S7 – `~` se neexpanduje

```ts
if (raw.trim().startsWith("~")) return { ok: false, code: "tilde" };
```

`/api/termux/exec` `~` expanduje (`server.ts:1172`), souborové API ne. Dva různé kontrakty na jedné cestě by byly zdroj zmatku.

### S8 – symlink nesmí vytáhnout zápis ven

```ts
async function assertInsideRoot(root: string, abs: string): Promise<boolean> {
  try {
    const real = await fs.realpath(abs);
    return real === root || real.startsWith(root.endsWith(path.sep) ? root : root + path.sep);
  } catch {
    return true; // cíl ještě neexistuje → rozhoduje realpath rodiče
  }
}
```

- Pro `GET` se ověřuje `realpath` cíle, pro `PUT` `realpath` rodiče **po** `mkdir` a znovu před `rename`.
- **Neověřeno v této analýze** (na Windows zde není symlink k dispozici); je to obrana do hloubky, primární je S4.

### S9 – limity velikosti

| Konstanta | Hodnota | Kde se vynucuje |
|---|---|---|
| `WORKSPACE_MAX_PATH_LENGTH` | 512 znaků | S6, klient i server |
| `WORKSPACE_MAX_WRITE_BYTES` | 1 048 576 (1 MiB) | `Content-Length` guard + `Buffer.byteLength` |
| `WORKSPACE_MAX_READ_BYTES` | 1 048 576 | `stat().size` před `readFile` |
| `WORKSPACE_MAX_BODY_BYTES` | 1 048 576 + 65 536 | guard na hlavičku |
| `WORKSPACE_MAX_LIST_ENTRIES` | 1 000 | `list` |
| build `maxBuffer` | 4 MiB | `execFile` |
| build timeout | 180 s (clamp 10–600 s) | `execFile` |

Guard na hlavičku se registruje **před** `express.json` na `server.ts:155`:

```ts
// vložit před řádek 155
app.use("/api/workspace", (req, res, next) => {
  const declared = Number(req.headers["content-length"] ?? 0);
  if (Number.isFinite(declared) && declared > WORKSPACE_MAX_BODY_BYTES) {
    res.status(413).json({ ok: false, code: "too_large", error: `Tělo požadavku přesahuje ${WORKSPACE_MAX_WRITE_BYTES} B.` });
    return;
  }
  next();
});
```

**Proč ne vlastní `express.json({limit:"1mb"})` pro tuto cestu:** `body-parser@2.4.0` v `lib/read.js:46-50` zkontroluje `onFinished.isFinished(req)` a pokud už byl stream přečten, jen zavolá `next()`. Parser vložený za řádek 155 by tedy tělo **už neparsoval** a limit by tiše neplatil. Parser vložený před řádek 155 by naopak četl těla před auth a rate limitem. Header guard je levný, bez bufferingu a bez závislosti na vnitřnostech body-parseru; přesná délka se pak kontroluje ještě jednou v handleru.

### S10 – sanitizace názvu skriptu

```ts
export function normalizeBuildScript(raw: unknown): WorkspaceBuildScript | null {
  if (typeof raw !== "string") return null;
  if (raw !== raw.trim()) return null;                 // žádné mezery/newline
  if (!/^[a-z][a-z0-9:-]{0,31}$/.test(raw)) return null;
  return ALLOWED_BUILD_SCRIPTS.has(raw) ? (raw as WorkspaceBuildScript) : null;
}
```

Tři vrstvy: přesný tvar, přesná shoda s allowlistem, a **žádná interpolace do shellu** – argument se předává jako prvek pole `execFile`. Allowlist sám o sobě by nestačil, kdyby se skript lepil do stringu.

### S11 – rate limit

`src/lib/rateLimit.ts` – nové buckety a rozšíření klasifikátoru o metodu (zpětně kompatibilní, stávající testy volají `classifyApiPath(path)`):

```ts
export const API_RATE_LIMITS: Record<string, RateLimitRule> = {
  /* … stávající … */
  "workspace-read":   { limit: 600, windowMs: 60_000 },
  "workspace-write":  { limit: 120, windowMs: 60_000 },
  "workspace-build":  { limit: 6,   windowMs: 60_000 },
  "workspace-status": { limit: 60,  windowMs: 60_000 },
};

export function classifyApiPath(apiPath: string, method = "GET"): string {
  /* … stávající … */
  if (apiPath.startsWith("/workspace/build")) return "workspace-build";
  if (apiPath.startsWith("/workspace/status")) return "workspace-status";
  if (apiPath === "/workspace/file") return method === "PUT" ? "workspace-write" : "workspace-read";
  if (apiPath.startsWith("/workspace/list")) return "workspace-read";
  return "default";
}
```

V `server.ts:173` se volání změní na `classifyApiPath(req.path, req.method)`.

### S12 – zápis a build jen z loopbacku (nebo explicitně povolené)

```ts
function isLoopback(req: express.Request): boolean {
  const addr = req.socket.remoteAddress ?? "";
  return !addr || addr === "127.0.0.1" || addr === "::1" || addr === "::ffff:127.0.0.1";
}
const REMOTE_FS_ALLOWED = process.env.VEGA_ALLOW_REMOTE_FS === "1";
```

- `PUT /file` a `POST /build` vrací 403 `remote_write_blocked`, pokud klient není loopback a env není `1`.
- Důvod: APK klient s tokenem by jinak mohl přepsat zdrojáky **serveru** a spustit `npm run build`, což je RCE na hostiteli. `/api/termux/exec` má obdobnou, ale slabší pojistku (`VEGA_DISABLE_REMOTE_EXEC`, `server.ts:1204-1214`).
- `GET` endpointy zůstávají dostupné vzdáleně (jen čtení, s S5 omezeními).

### S13 – audit

Každý zápis a build loguje jeden řádek, stejný formát jako `[exec-audit]` (`server.ts:1243-1247`):

```
[fs-audit] ip=127.0.0.1 op=write path=src/agent/worker.ts bytes=421 sha256=9f2c1a… mode=atomic durationMs=3
[fs-audit] ip=127.0.0.1 op=build script=build exitCode=0 durationMs=8421
```

---

## 6. Implementace serveru

### 6.1 `src/lib/workspaceFs.ts` – čistá část (bez Node importů)

```ts
export const ALLOWED_BUILD_SCRIPTS = ["build", "lint", "test", "typecheck"] as const;
export type WorkspaceBuildScript = (typeof ALLOWED_BUILD_SCRIPTS)[number];

export const WORKSPACE_MAX_PATH_LENGTH = 512;
export const WORKSPACE_MAX_WRITE_BYTES = 1_048_576;
export const WORKSPACE_MAX_READ_BYTES = 1_048_576;
export const WORKSPACE_MAX_LIST_ENTRIES = 1_000;

export const WORKSPACE_HIDDEN_NAMES = new Set([".git", "node_modules", "dist", ".gradle", "build", ".turbo"]);

export type WorkspacePathErrorCode =
  | "invalid_type" | "empty" | "too_long" | "nul_byte" | "control_chars"
  | "tilde" | "absolute" | "traversal" | "git_dir" | "protected" | "outside_root";

export type WorkspacePathResult =
  | { ok: true; path: string }
  | { ok: false; code: WorkspacePathErrorCode };

const PROTECTED_WRITE: RegExp[] = [/^package-lock\.json$/, /^\.github\/workflows\//];

export function normalizeWorkspacePath(raw: unknown): WorkspacePathResult {
  if (typeof raw !== "string") return { ok: false, code: "invalid_type" };
  const value = raw.trim();
  if (!value) return { ok: false, code: "empty" };
  if (value.length > WORKSPACE_MAX_PATH_LENGTH) return { ok: false, code: "too_long" };
  if (value.includes("\u0000")) return { ok: false, code: "nul_byte" };
  if (/[\u0000-\u001f]/.test(value)) return { ok: false, code: "control_chars" };
  if (value.startsWith("~")) return { ok: false, code: "tilde" };
  if (value.startsWith("/") || value.startsWith("\\") || /^[a-zA-Z]:/.test(value)) {
    return { ok: false, code: "absolute" };
  }
  const parts = value.split(/[\\/]+/).filter((p) => p !== "" && p !== ".");
  if (parts.some((p) => p === "..")) return { ok: false, code: "traversal" };
  if (parts.some((p) => p.toLowerCase() === ".git")) return { ok: false, code: "git_dir" };
  const normalized = parts.join("/");
  if (PROTECTED_WRITE.some((re) => re.test(normalized))) return { ok: false, code: "protected" };
  return { ok: true, path: normalized };
}

export function normalizeBuildScript(raw: unknown): WorkspaceBuildScript | null {
  if (typeof raw !== "string" || raw !== raw.trim()) return null;
  if (!/^[a-z][a-z0-9:-]{0,31}$/.test(raw)) return null;
  return (ALLOWED_BUILD_SCRIPTS as readonly string[]).includes(raw)
    ? (raw as WorkspaceBuildScript)
    : null;
}

export function isAllowedBuildScript(raw: unknown): raw is WorkspaceBuildScript {
  return normalizeBuildScript(raw) !== null;
}
```

Poznámka: `normalizeWorkspacePath("")` vrací `empty`, ale `GET /list` bez parametru potřebuje root. Proto route volá `normalizeWorkspacePath(raw === "" ? "." : raw)`; `"."` projde na prázdný seznam segmentů → `path: ""`.

### 6.2 `src/lib/workspaceServer.ts` – Node-only

```ts
import { execFile } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import fsSync from "node:fs";
import fs from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";
import {
  normalizeBuildScript,
  normalizeWorkspacePath,
  type WorkspaceBuildScript,
} from "./workspaceFs.ts";

const execFileAsync = promisify(execFile);
```

**Resolver (S1–S7):**

```ts
export type ResolvedPath =
  | { ok: true; abs: string; rel: string }
  | { ok: false; code: string; message: string };

export function resolveWorkspacePath(root: string, raw: unknown): ResolvedPath {
  const normalized = normalizeWorkspacePath(raw);
  if (!normalized.ok) return { ok: false, code: normalized.code, message: codeMessage(normalized.code) };
  const abs = path.resolve(root, normalized.path);
  const rootWithSep = root.endsWith(path.sep) ? root : root + path.sep;
  if (abs !== root && !abs.startsWith(rootWithSep)) {
    return { ok: false, code: "outside_root", message: "Cesta vede mimo pracovní prostor." };
  }
  return { ok: true, abs, rel: normalized.path };
}
```

**Atomický zápis (S8, S9):**

```ts
export async function writeTextFileAtomic(root: string, abs: string, content: string) {
  const dir = path.dirname(abs);
  await fs.mkdir(dir, { recursive: true });
  if (!(await assertInsideRoot(root, dir))) throw Object.assign(new Error("symlink_escape"), { code: "outside_root" });

  let mode = 0o644;
  let created = true;
  try {
    const st = await fs.stat(abs);
    if (st.isDirectory()) throw Object.assign(new Error("is_directory"), { code: "is_directory" });
    mode = st.mode & 0o777;
    created = false;
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== "ENOENT") throw err;
  }

  const tmp = path.join(dir, `.${path.basename(abs)}.${randomUUID()}.tmp`);
  try {
    await fs.writeFile(tmp, content, { encoding: "utf8", mode, flag: "wx" });
    await fs.chmod(tmp, mode);
    await fs.rename(tmp, abs);           // atomický replace, ověřeno na tomto prostředí
  } catch (err) {
    await fs.rm(tmp, { force: true }).catch(() => {});
    throw err;
  }
  const st = await fs.stat(abs);
  return { created, size: Buffer.byteLength(content, "utf8"), mtimeMs: st.mtimeMs,
           sha256: createHash("sha256").update(content, "utf8").digest("hex") };
}
```

**Spouštěč npm (S10):**

```ts
function resolveNpmRunner(): { file: string; args: string[] } {
  const cli = path.join(path.dirname(process.execPath), "node_modules", "npm", "bin", "npm-cli.js");
  if (fsSync.existsSync(cli)) return { file: process.execPath, args: [cli] };
  return { file: process.platform === "win32" ? "npm.cmd" : "npm", args: [] };
}

export async function runPackageScript(root: string, script: WorkspaceBuildScript, timeoutMs: number) {
  const pkgRaw = await fs.readFile(path.join(root, "package.json"), "utf8");
  const pkg = JSON.parse(pkgRaw) as { scripts?: Record<string, string> };
  const available = Object.keys(pkg.scripts ?? {});
  if (!pkg.scripts || typeof pkg.scripts[script] !== "string") {
    return { ok: false as const, code: "script_not_defined", available,
             error: `Skript "${script}" není v package.json. Dostupné: ${available.join(", ")}` };
  }
  const runner = resolveNpmRunner();
  const started = Date.now();
  try {
    const { stdout, stderr } = await execFileAsync(runner.file, [...runner.args, "run", script], {
      cwd: root,
      env: buildSafeExecEnv(),
      timeout: timeoutMs,
      maxBuffer: 4 * 1024 * 1024,
      windowsHide: true,
    });
    return { ok: true as const, exitCode: 0, stdout, stderr, durationMs: Date.now() - started, timedOut: false };
  } catch (err) {
    const e = err as { code?: number | string; killed?: boolean; stdout?: string; stderr?: string; message?: string };
    const timedOut = e.killed === true;
    return {
      ok: false as const,
      exitCode: timedOut ? 124 : typeof e.code === "number" ? e.code : 1,
      stdout: String(e.stdout ?? ""),
      stderr: String(e.stderr ?? e.message ?? ""),
      durationMs: Date.now() - started,
      timedOut,
    };
  }
}
```

`buildSafeExecEnv()` kopíruje allowlist z `server.ts:1222-1245` (PATH, HOME, LANG, TERMUX_*, …), přidá `CI=1`, `NO_COLOR=1`, `FORCE_COLOR=0`. Secrety (`GEMINI_API_KEY`) se nepředávají, pokud nejsou v `VEGA_EXEC_ENV_ALLOW` – build je nepotřebuje.

**Git status:**

```ts
export async function readGitStatus(root: string) {
  try {
    const [branchOut, statusOut] = await Promise.all([
      execFileAsync("git", ["rev-parse", "--abbrev-ref", "HEAD"], { cwd: root, timeout: 5000 }),
      execFileAsync("git", ["status", "--porcelain=v1", "-b"], { cwd: root, timeout: 5000, maxBuffer: 1024 * 1024 }),
    ]);
    /* parsování dle § 4.6 */
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return { ok: false as const, code: /not a git repository/i.test(message) ? "not_a_repo" : "git_unavailable", error: message };
  }
}
```

### 6.3 `server.ts` – vsuvky

| Místo | Co vložit |
|---|---|
| za `server.ts:50` | `import { resolveWorkspacePath, writeTextFileAtomic, runPackageScript, readGitStatus, listDirectory, readTextFile } from "./src/lib/workspaceServer.ts";` + `import { ALLOWED_BUILD_SCRIPTS, normalizeBuildScript, normalizeWorkspacePath, WORKSPACE_MAX_* } from "./src/lib/workspaceFs.ts";` |
| za `server.ts:62` | `const WORKSPACE_ROOT = path.resolve(process.env.VEGA_WORKSPACE_ROOT \|\| __dirname);` a konstanty limitů |
| před `server.ts:155` | body guard z S9 |
| `server.ts:173` | `classifyApiPath(req.path, req.method)` |
| za `server.ts:1276` (před komentář na 1278) | 5 routek níže |

`GET /api/workspace/list`:

```ts
app.get("/api/workspace/list", async (req, res) => {
  const provided = typeof req.query.path === "string" ? req.query.path : "";
  const raw = provided.trim() === "" ? "." : provided;   // "?path=" i vynechaný parametr = root
  const resolved = resolveWorkspacePath(WORKSPACE_ROOT, raw);
  if (!resolved.ok) { res.status(400).json({ ok: false, code: resolved.code, error: resolved.message }); return; }
  try {
    const dirents = await fs.readdir(resolved.abs, { withFileTypes: true });
    const entries: Array<{ name: string; path: string; type: string; size: number; mtimeMs: number }> = [];
    let truncated = false;
    for (const dirent of dirents) {
      if (WORKSPACE_HIDDEN_NAMES.has(dirent.name)) continue;
      if (entries.length >= WORKSPACE_MAX_LIST_ENTRIES) { truncated = true; break; }
      const childAbs = path.join(resolved.abs, dirent.name);
      const childRel = resolved.rel ? `${resolved.rel}/${dirent.name}` : dirent.name;
      let size = 0, mtimeMs = 0;
      try { const st = await fs.lstat(childAbs); size = st.size; mtimeMs = st.mtimeMs; } catch { /* skip */ }
      entries.push({ name: dirent.name, path: childRel,
        type: dirent.isDirectory() ? "dir" : dirent.isSymbolicLink() ? "symlink" : "file", size, mtimeMs });
    }
    entries.sort((a, b) => (a.type === b.type ? a.name.localeCompare(b.name) : a.type === "dir" ? -1 : 1));
    res.json({ ok: true, path: resolved.rel, entries, truncated });
  } catch (err) {
    const code = (err as NodeJS.ErrnoException).code;
    res.status(code === "ENOENT" ? 404 : 400).json({ ok: false, code: code === "ENOENT" ? "not_found" : "list_failed", error: String(err) });
  }
});
```

`PUT /api/workspace/file`:

```ts
app.put("/api/workspace/file", async (req, res) => {
  if (!isLoopback(req) && !REMOTE_FS_ALLOWED) {
    res.status(403).json({ ok: false, code: "remote_write_blocked", error: "Zápis do workspace je povolen jen z localhostu." });
    return;
  }
  const body = (req.body ?? {}) as { path?: unknown; content?: unknown };
  if (typeof body.content !== "string") {
    res.status(400).json({ ok: false, code: "invalid_type", error: "Pole content musí být string." });
    return;
  }
  const bytes = Buffer.byteLength(body.content, "utf8");
  if (bytes > WORKSPACE_MAX_WRITE_BYTES) {
    res.status(413).json({ ok: false, code: "too_large", error: `Max ${WORKSPACE_MAX_WRITE_BYTES} B.`, limitBytes: WORKSPACE_MAX_WRITE_BYTES });
    return;
  }
  if (body.content.includes("\u0000")) {
    res.status(400).json({ ok: false, code: "nul_byte", error: "Binární obsah nelze zapsat." });
    return;
  }
  const resolved = resolveWorkspacePath(WORKSPACE_ROOT, body.path);
  if (!resolved.ok) { res.status(resolved.code === "outside_root" ? 403 : 400).json({ ok: false, code: resolved.code, error: resolved.message }); return; }
  if (resolved.rel === "") { res.status(400).json({ ok: false, code: "is_directory", error: "Nelze zapsat do kořene workspace." }); return; }
  try {
    const result = await writeTextFileAtomic(WORKSPACE_ROOT, resolved.abs, body.content);
    console.log(`[fs-audit] ip=${req.socket.remoteAddress ?? "?"} op=write path=${resolved.rel} bytes=${bytes} sha256=${result.sha256.slice(0, 12)} durationMs=0`);
    res.json({ ok: true, path: resolved.rel, ...result });
  } catch (err) {
    const code = (err as NodeJS.ErrnoException).code ?? "write_failed";
    res.status(code === "is_directory" ? 400 : code === "outside_root" ? 403 : 500)
       .json({ ok: false, code, error: err instanceof Error ? err.message : String(err) });
  }
});
```

`POST /api/workspace/build`:

```ts
let activeBuild: { script: string; startedAt: number } | null = null;

app.post("/api/workspace/build", async (req, res) => {
  if (!isLoopback(req) && !REMOTE_FS_ALLOWED) {
    res.status(403).json({ ok: false, code: "remote_write_blocked", error: "Build je povolen jen z localhostu." });
    return;
  }
  const script = normalizeBuildScript((req.body as { script?: unknown })?.script);
  if (!script) {
    res.status(400).json({ ok: false, code: "script_not_allowed", error: "Povolené skripty: build, lint, test, typecheck.", allowed: ALLOWED_BUILD_SCRIPTS });
    return;
  }
  if (activeBuild) {
    res.status(409).json({ ok: false, code: "build_in_progress", error: `Běží ${activeBuild.script}.`, running: activeBuild });
    return;
  }
  activeBuild = { script, startedAt: Date.now() };
  try {
    const timeoutMs = Math.min(600_000, Math.max(10_000, Number(process.env.VEGA_BUILD_TIMEOUT_MS) || 180_000));
    const result = await runPackageScript(WORKSPACE_ROOT, script, timeoutMs);
    if ("code" in result && result.code === "script_not_defined") {
      res.status(400).json({ ok: false, ...result });
      return;
    }
    const capped = (text: string) => ({ text: text.slice(0, 200_000), truncated: text.length > 200_000 });
    const out = capped(String((result as { stdout?: string }).stdout ?? ""));
    const errOut = capped(String((result as { stderr?: string }).stderr ?? ""));
    console.log(`[fs-audit] ip=${req.socket.remoteAddress ?? "?"} op=build script=${script} exitCode=${(result as { exitCode: number }).exitCode} durationMs=${(result as { durationMs: number }).durationMs}`);
    res.json({
      ok: (result as { exitCode: number }).exitCode === 0,
      script,
      command: `npm run ${script}`,
      exitCode: (result as { exitCode: number }).exitCode,
      stdout: out.text,
      stderr: errOut.text,
      truncated: out.truncated || errOut.truncated,
      timedOut: (result as { timedOut?: boolean }).timedOut === true,
      durationMs: (result as { durationMs: number }).durationMs,
    });
  } finally {
    activeBuild = null;
  }
});
```

`GET /api/workspace/status` je tenký obal nad `readGitStatus(WORKSPACE_ROOT)` s `res.json(result)` – i při `ok:false` HTTP 200, aby klient mohl přejít na simulaci.

---

## 7. Klientský modul `src/lib/workspaceFs.ts`

Signatury (zbytek souboru je čistá část z § 6.1):

```ts
export type WorkspaceFsFailure = { ok: false; code: string; error: string; status?: number };

export type WorkspaceEntry = { name: string; path: string; type: "file" | "dir" | "symlink"; size: number; mtimeMs: number };
export type WorkspaceListResult = { ok: true; path: string; entries: WorkspaceEntry[]; truncated: boolean } | WorkspaceFsFailure;
export type WorkspaceFileReadResult = { ok: true; path: string; content: string; size: number; mtimeMs: number; sha256: string } | WorkspaceFsFailure;
export type WorkspaceFileWriteResult = { ok: true; path: string; size: number; sha256: string; mtimeMs: number; created: boolean } | WorkspaceFsFailure;
export type WorkspaceBuildResult = { ok: true; script: string; exitCode: number; stdout: string; stderr: string; durationMs: number; timedOut: boolean; truncated: boolean } | WorkspaceFsFailure;
export type WorkspaceStatusResult = { ok: true; branch: string; upstream?: string; ahead: number; behind: number; clean: boolean; changes: Array<{ status: string; path: string }>; counts: Record<string, number> } | WorkspaceFsFailure;

export async function listWorkspace(path = ""): Promise<WorkspaceListResult>;
export async function readWorkspaceFile(path: string): Promise<WorkspaceFileReadResult>;
export async function writeWorkspaceFile(path: string, content: string): Promise<WorkspaceFileWriteResult>;
export async function runWorkspaceBuild(script: WorkspaceBuildScript, opts?: { timeoutMs?: number }): Promise<WorkspaceBuildResult>;
export async function workspaceStatus(): Promise<WorkspaceStatusResult>;
export async function isWorkspaceBackendAvailable(force?: boolean): Promise<boolean>;
```

Chování:

- `buildAssistantEndpoint("/api/workspace/…")` (`assistantApi.ts:140-146`) – respektuje backend URL z APK i z Nastavení.
- Hlavička `x-vega-token` z `getVegaApiToken()` (`termux.ts:16`) – bez ní vzdálený backend vrátí 401 (`server.ts:262-276`).
- Timeout: 8 s pro list/read/write/status, 300 s pro build (`AbortController`).
- **Nikdy nevyhazuje.** Každá chyba → `{ ok:false, code, error }`. `code: "network"` znamená „backend nedostupný“ a je to jediný signál, na který se volající rozhoduje o simulaci.
- `writeWorkspaceFile` validuje cestu i velikost **před** fetchem (`TextEncoder().encode(content).length`), takže `too_large` a `traversal` přijdou bez síťového round-tripu.
- `isWorkspaceBackendAvailable()` memoizuje výsledek 30 s (úspěch) / 10 s (selhání), aby editor neposílal sondu na každý stisk klávesy. Implementace: `GET /api/workspace/list?path=.` s krátkým timeoutem 2,5 s.
- `listWorkspace` při `path === ""` posílá `?path=.` (viz poznámka v § 6.1).

---

## 8. Přepojení v aplikaci

### 8.1 `src/lib/workspaceStore.ts`

| # | Řádky | Změna |
|---|---|---|
| R1 | 308–313 | Text nápovědy `"npm run build      Simuluje produkční build → dist/public"` přepsat na `"npm run build      Spustí reálný build (offline: simulace)"` a doplnit `npm run lint`, `npm run test`, `npm run typecheck`. |
| R2 | 401–412 | Vytáhnout literál do `export function buildSimulationOutput(script: string): string[]` a v obsluze ho jen vrátit. Tím je simulace pojmenovaná a testovatelná, volající ji může označit. |
| R3 | nové, za `executeSandboxCommand` | `export function parseBuildCommand(cmd: string): WorkspaceBuildScript \| null` – mapuje `npm run build`/`vite build` → `build`, `npm run lint` → `lint`, `npm test`/`npm run test` → `test`, `npm run typecheck`/`tsc --noEmit` → `typecheck`. |
| R4 | nové | `export type FsCommand = {kind:"list"} \| {kind:"read";path:string} \| {kind:"status"} \| {kind:"touch";path:string}` a `export function parseFsCommand(cmd: string): FsCommand \| null` pro `ls`, `ls -la`, `cat <p>`, `git status`, `touch <p>`. |
| R5 | 314–420 | `executeSandboxCommand` zůstává pro `help`, `clear`, `pwd`, `whoami`, `uname -a`, `date`, `echo`, `status`, `npx cap`, `git diff`, `git commit`, `git reset`. Větve `ls`/`cat`/`touch`/`git status`/`npm run build` se už nikdy nesmí použít jako první volba – volající je přesměruje dřív (R7). |

### 8.2 `src/pages/Home.tsx`

| # | Řádky | Co změnit |
|---|---|---|
| R6 | 2171–2183 | Do `runShellCommand` vložit před `if (isTermuxBridgeAvailable())` routing: `const buildScript = parseBuildCommand(cmd); const fsCmd = parseFsCommand(cmd); const nativeApk = isRunningInNativeApk();` – když `!nativeApk && buildScript`, zavolat `void runRealBuild(buildScript, cmd)` a `return`; když `!nativeApk && fsCmd`, `void runRealFsCommand(fsCmd, cmd)` a `return`. Nativní APK jde dál stávající Termux cestou. |
| R7 | nová funkce za `runShellCommand` | `runRealBuild(script, rawCmd)`: vypíše `$ npm run <script>`, `setIsStreamingCmd(true)`, `await runWorkspaceBuild(script)`. Při `ok:true` vypíše `stdout`/`stderr` a `exit code <n>`; při `code:"script_not_defined"` vypíše `available`; při `code:"network"` / `"remote_write_blocked"` / `"unauthorized"` zobecní na simulaci **s prefixem `[simulace]`** a použije `buildSimulationOutput(script)`. Po úspěšném buildu `void refreshWorkspaceStatus()`. |
| R8 | nová funkce | `runRealFsCommand(fsCmd, rawCmd)`: `list` → `listWorkspace(path)` a formát `dir/`, `file  size B`; `read` → `readWorkspaceFile`, výpis prvních 200 řádků; `status` → `workspaceStatus()` a výpis `## branch` + changes; `touch` → `writeWorkspaceFile(path, "")`. Při `ok:false` vypíše `chyba (<code>): <error>` – **žádný tichý fallback**, protože terminál má ukázat pravdu. |
| R9 | 1444–1455 | `updateSelectedFile`: zavést `pendingWritesRef = useRef<Map<string, number>>` a debounce 400 ms na cestu. Nativní APK → `writeTermuxFile` (beze změny). Web → `writeWorkspaceFile(selectedFile.path, content)`; výsledek uložit do `diskSync` stavu (`"pending" \| "synced" \| "error"` + `diskError`). Při `ok:false` neměnit `originalContent`. |
| R10 | 5390 | `onChange` nechat na `updateSelectedFile`, přidat `onBlur={() => flushPendingWrite(selectedFile.path)}`. |
| R11 | 5409–5412 | Do `drawer-footer` přidat badge: `Uloženo na disk` / `Ukládám…` / `Neuloženo: <error>` podle `diskSync`. Dnes footer ukazuje jen `{termuxCwd}`, což je zavádějící. |
| R12 | 1457–1525 | `syncRealWorkspaceFolder`: ve webu zkusit nejdřív `listWorkspace("")` + `readWorkspaceFile` pro prvních 12 souborů (`.ts`, `.tsx`, `.json`, `.md`, `.css`); `showDirectoryPicker` nechat jako fallback, když backend vrátí `network`. Tím se „načíst skutečná složka“ přestane ptát uživatele na disk a načte repo, které server skutečně vidí. |
| R13 | 1529–1550 | `createNewFile`: po `setFiles` zavolat `void writeWorkspaceFile(path, created.content)`; při chybě `showNotice("Soubor vytvořen jen v prohlížeči: " + error)`. |
| R14 | 1552–1577 | `deleteProjectFile`: **kontrakt nemá DELETE** (§ 11). Nechat state-only, ale změnit hlášku na `Soubor přesunut do koše v aplikaci – na disku zůstává.`, aby UI nelhalo. |
| R15 | 2525–2556 | `create_or_edit_file`: po `setFiles` spustit `void writeWorkspaceFile(action.path, action.content).then((r) => { if (!r.ok) { setDiskSync(...); showNotice(...); } })`. Do vraceného objektu přidat `warning: "Zápis na disk selhal: …"`, když `ok:false` – `AssistantActionResult` pole `warning` podporuje (`useVegaAssistant.ts:98-108`) a hook ho zobrazí. `executeAssistantAction` zůstává synchronní (`useVegaAssistant.ts:109`),proto fire-and-forget; await by vyžadoval rozšířit typ a `await` na `useVegaAssistant.ts:1037` (volitelné P2). |
| R16 | 2017–2026 | Multi-agent reviewer: místo `executeSandboxCommand` použít `const res = await runWorkspaceBuild("build")` a `stepOutput` sestavit z `res.exitCode`/`res.stderr`. Dnes se `stepOutput` tváří jako úspěch vždy. |
| R17 | 2141–2151 | `sendMessage` fallback: `reply` nesmí tvrdit „Build simulace dokončena“, dokud build neproběhl. Zavolat `void runRealBuild("build", "npm run build")` a `reply` nastavit na `Build spuštěn – výsledek je v TERMINÁLU (W09).`; text „simulace“ použít jen ve větvi, kde backend skutečně neodpověděl. |
| R18 | 697–701, 5452 | `gitBranches` inicializovat z `workspaceStatus()` (`branch` + `upstream`), statický seznam nechat jako fallback. `gitBranch` startovat na `""` a naplnit z backendu, aby UI nehlásilo `main`, když repo je na jiné větvi. |
| R19 | 1708–1748 | `commitAllChanges` / `resetAllChanges`: po dokončení volat `refreshWorkspaceStatus()` a `listWorkspace` pro obnovu `originalContent`. Samotný commit/reset zůstává na `/api/termux/exec` (mimo kontrakt, § 11) – ale UI musí stav brát z `status`, ne z lokálního `setFiles`. |

Nové pomocné funkce v `Home.tsx` (nebo lépe v `src/hooks/useWorkspaceSync.ts`, pokud má zůstat `Home.tsx` čitelný):

```ts
const refreshWorkspaceStatus = async () => {
  const res = await workspaceStatus();
  if (res.ok) { setGitBranch(res.branch); setWorkspaceChanges(res.changes); setWorkspaceClean(res.clean); }
};
```

---

## 9. Testy

### 9.1 `src/lib/workspaceFs.test.ts`

Čisté funkce, žádná síť, žádný filesystem. Styl shodný s `src/lib/rateLimit.test.ts:1-3` (`node:test` + `node:assert/strict`).

```ts
import test from "node:test";
import assert from "node:assert/strict";
import {
  ALLOWED_BUILD_SCRIPTS,
  normalizeBuildScript,
  normalizeWorkspacePath,
  isAllowedBuildScript,
  WORKSPACE_MAX_PATH_LENGTH,
  WORKSPACE_MAX_WRITE_BYTES,
} from "./workspaceFs";

test("normalizeWorkspacePath přijme relativní cesty a sjednotí separátory", () => {
  assert.deepEqual(normalizeWorkspacePath("src/a.ts"), { ok: true, path: "src/a.ts" });
  assert.deepEqual(normalizeWorkspacePath("./src//a.ts"), { ok: true, path: "src/a.ts" });
  assert.deepEqual(normalizeWorkspacePath("src\\lib\\b.ts"), { ok: true, path: "src/lib/b.ts" });
  assert.deepEqual(normalizeWorkspacePath("docs/work/functional-plan.md"), { ok: true, path: "docs/work/functional-plan.md" });
});

test("normalizeWorkspacePath odmítne absolutní cesty, UNC i jiný drive", () => {
  for (const bad of ["/etc/passwd", "C:/Windows/x", "C:\\Windows\\x", "\\\\srv\\share\\x", "//srv/share/x"]) {
    assert.deepEqual(normalizeWorkspacePath(bad), { ok: false, code: "absolute" }, bad);
  }
});

test("normalizeWorkspacePath odmítne traversal, .git, ~, NUL a dlouhé cesty", () => {
  assert.deepEqual(normalizeWorkspacePath(".."), { ok: false, code: "traversal" });
  assert.deepEqual(normalizeWorkspacePath("src/../../x"), { ok: false, code: "traversal" });
  assert.deepEqual(normalizeWorkspacePath("src\\..\\..\\x"), { ok: false, code: "traversal" });
  assert.deepEqual(normalizeWorkspacePath(".git/config"), { ok: false, code: "git_dir" });
  assert.deepEqual(normalizeWorkspacePath("src/.git/hooks/pre-commit"), { ok: false, code: "git_dir" });
  assert.deepEqual(normalizeWorkspacePath("~/.ssh/id_rsa"), { ok: false, code: "tilde" });
  assert.deepEqual(normalizeWorkspacePath("a\u0000b"), { ok: false, code: "nul_byte" });
  assert.deepEqual(normalizeWorkspacePath("x".repeat(WORKSPACE_MAX_PATH_LENGTH + 1)), { ok: false, code: "too_long" });
  assert.deepEqual(normalizeWorkspacePath(""), { ok: false, code: "empty" });
  assert.deepEqual(normalizeWorkspacePath(null), { ok: false, code: "invalid_type" });
  assert.deepEqual(normalizeWorkspacePath(42), { ok: false, code: "invalid_type" });
});

test("normalizeWorkspacePath chrání lockfile a CI workflows", () => {
  assert.deepEqual(normalizeWorkspacePath("package-lock.json"), { ok: false, code: "protected" });
  assert.deepEqual(normalizeWorkspacePath(".github/workflows/build-apk.yml"), { ok: false, code: "protected" });
});

test("normalizeBuildScript povolí jen čtyři přesné názvy", () => {
  for (const good of ALLOWED_BUILD_SCRIPTS) assert.equal(normalizeBuildScript(good), good);
  for (const bad of ["postinstall", "BUILD", " build ", "build\n", "build;id", "build && echo x", "../../x", "", null, 42]) {
    assert.equal(normalizeBuildScript(bad), null, String(bad));
    assert.equal(isAllowedBuildScript(bad), false, String(bad));
  }
});

test("limity jsou konzistentní", () => {
  assert.equal(WORKSPACE_MAX_WRITE_BYTES, 1_048_576);
  assert.equal(new TextEncoder().encode("x".repeat(WORKSPACE_MAX_WRITE_BYTES)).length, WORKSPACE_MAX_WRITE_BYTES);
});
```

Spuštění (stejná forma, jakou používá CI pro všechny `src/**/*.test.ts` – `.github/workflows/build-apk.yml`, krok „Typecheck & unit tests“):

```
npx tsx --test src/lib/workspaceFs.test.ts
```

**Stav:** tento soubor v této analýze **nebyl vytvořen ani spuštěn** (zadání zakazuje měnit zdrojové soubory). Ověřena byla pouze stejná forma příkazu na `src/lib/rateLimit.test.ts` (`pass 3, fail 0`) a prototyp validátoru na 18 cestách a 11 skriptech (§ 0, řádky 9 a 11).

### 9.2 Co testovat na serveru (P1, volitelné)

`src/lib/workspaceServer.test.ts` s dočasným rootem v `os.tmpdir()`:

- `resolveWorkspacePath(tmp, "../x")` → `traversal`;
- `resolveWorkspacePath(tmp, tmp + "/x")` → `absolute`;
- `writeTextFileAtomic` dvakrát na stejnou cestu → druhý `created:false`, obsah je druhý zápis, žádný `.tmp` nezůstal;
- `writeTextFileAtomic` na cestu v podadresáři, který neexistuje → adresář vznikne;
- `runPackageScript(tmp, "build", 5000)` s `package.json` bez skriptu → `code:"script_not_defined"` a `available` obsahuje existující skripty.

Tyto testy sahají na filesystem, proto patří do samostatného souboru, ne do `workspaceFs.test.ts` (zadání chce čisté funkce bez sítě).

---

## 10. Fázování

### P0 – backend + klient + testy (1 PR)

1. `src/lib/workspaceFs.ts` – čistá část + 5 klientských funkcí (§ 6.1, § 7).
2. `src/lib/workspaceServer.ts` – resolver, IO, npm, git (§ 6.2).
3. `src/lib/rateLimit.ts` – buckety + `classifyApiPath(path, method)` (§ S11).
4. `server.ts` – import, `WORKSPACE_ROOT`, body guard, `classifyApiPath` s metodou, 5 routek (§ 6.3).
5. `src/lib/workspaceFs.test.ts` + `npx tsx --test src/lib/workspaceFs.test.ts`.
6. `npm run lint` (`tsc --noEmit`) – nové soubory musí projít; `server.ts` je v `tsconfig.json` `include`.

### P0.5 – doplnit chybějící skripty (volitelné, ale doporučené)

`package.json:6-12` nemá `test` ani `typecheck`, takže dvě položky allowlistu vrací `script_not_defined`. Doplnit:

```json
"typecheck": "tsc --noEmit",
"test": "tsx --test \"src/**/*.test.ts\""
```

`test` vyžaduje Node ≥ 22.6 (glob vzory v `node --test`); CI má Node 22 (`.github/workflows/build-apk.yml`, `NODE_VERSION: "22"`), lokálně Node 24. Alternativa bez závislosti na globu: ponechat `test` jako nedefinovaný a v UI ho skrýt.

### P1 – přepojení UI (1 PR)

R1–R19 v pořadí: nejdřív terminál (R6–R8), pak editor (R9–R11), pak AI zápis (R15), pak build v AI intentu (R16–R17), nakonec git stav (R18–R19).

### P2 – mimo zadání

`DELETE /api/workspace/file`, `POST /api/workspace/git/commit`, `GET /api/workspace/diff`, awaited `executeAssistantAction`.

---

## 11. Co tento plán neuzavírá (a nesmí to tvrdit)

1. **Mazání souborů.** Kontrakt v zadání nemá DELETE. `deleteProjectFile` (`Home.tsx:1552`) tedy zůstane jen v aplikaci a UI to musí přiznat (R14). Návrh na P2: `DELETE /api/workspace/file?path=…` se stejnou validací, přesun do `.trash/<timestamp>/<path>` místo `unlink`.
2. **Git commit/reset/diff.** `GET /status` je jen čtení. `commitAllChanges` (`Home.tsx:1708`) a `resetAllChanges` (`Home.tsx:1740`) dál volají `git` přes `/api/termux/exec`, což je shell – mimo nový kontrakt. Do P2 by patřilo `POST /api/workspace/git` s allowlistem `status|diff|add|commit|checkout`, ale to je samostatné rozhodnutí (zápis do historie).
3. **`npx cap sync`.** `workspaceStore.ts:413-420` vrací fake výstup. Není součástí allowlistu (spouští Gradle) – zůstává simulace, dokud se nepřidá explicitní endpoint s vlastním timeoutem.
4. **Vzdálený zápis.** S12 ho blokuje záměrně. Pokud má APK zapisovat do repa na telefonu, musí být backend na telefonu (loopback), ne vzdálený.
5. **`git diff` v panelu W08.** `computeFileDiffs` (`workspaceStore.ts:157-215`) počítá diff z `originalContent`, ne z HEAD. Reálný diff by vyžadoval `git show HEAD:<path>` nebo nový endpoint.

---

## 12. Rizika

| Riziko | Dopad | Opatření |
|---|---|---|
| Windows: `npm.cmd` nejde spustit bez shellu (Node ≥ 20) | build endpoint selže `EINVAL` | primární cesta `process.execPath` + `npm-cli.js` (ověřeno, že cesta existuje); fallback `npm.cmd` jen když soubor chybí |
| Dva buildy současně rozbijí `dist/` | poškozený výstup, zmatek v UI | single-flight 409 `build_in_progress` |
| Debounce 400 ms ztratí poslední zápis při zavření panelu | neuložená změna | `onBlur` flush (R10) + flush před buildem a commitem |
| `rename` na Windows selže, pokud cíl drží jiný proces (antivirus, editor) | zápis skončí chybou `EPERM` | jeden retry po 50 ms, pak `{ok:false, code:"write_failed"}`; tmp se uklidí |
| `mode` se při atomic replace ztratí | skript ztratí `+x` | převzít `stat().mode & 0o777` z existujícího souboru (S9/§ 6.2) |
| Klient posílá PUT na každý znak | 120 req/min vyčerpáno, UI blokované | debounce + `workspace-write` limit; `isWorkspaceBackendAvailable()` memoizace |
| `Home.tsx` je 6159 řádků a přepojení 10 míst | konfliktní diff, regrese | nová logika do `src/hooks/useWorkspaceSync.ts`, v `Home.tsx` jen volání |
| `tsconfig.json` vylučuje `**/*.test.ts` | testovací soubor neprojde `tsc --noEmit`, chyba se projeví až v `tsx --test` | spouštět oba příkazy v CI i lokálně |
| Backend běží na jiném stroji než repo, které uživatel vidí v editoru | PUT přepíše špatný soubor | `WORKSPACE_ROOT` je explicitní; `GET /status` ukáže branch, který uživatel pozná; S12 blokuje vzdálené zápisy |

---

## 13. Akceptační protokol (návrh, v této analýze neprovedeno)

Backend na `http://127.0.0.1:3000`, `npm run dev`.

1. `GET /api/workspace/status` → `branch: "main"`, `counts.untracked: 7` (odpovídá `git status --porcelain=v1 -b` naměřenému v § 0).
2. `GET /api/workspace/list?path=src/lib` → obsahuje `workspaceFs.ts` až po vytvoření; před ním jen stávající soubory.
3. `PUT /api/workspace/file` s `{"path":"../x","content":"a"}` → 400 `traversal`, soubor nevznikne.
4. `PUT` s 2 MiB obsahu → 413 `too_large` **před** přečtením těla (rychlá odpověď, žádné zpomalení).
5. `POST /api/workspace/build` s `{"script":"build && calc"}` → 400 `script_not_allowed`.
6. `POST /api/workspace/build` s `{"script":"test"}` → 400 `script_not_defined`, `available` bez `test` (dokud není P0.5).
7. `POST /api/workspace/build` s `{"script":"build"}` → `exitCode: 0`, `stdout` obsahuje `vite build`, `durationMs > 0`; `dist/public/index.html` má nový `mtime`.
8. Terminál v UI: `npm run build` vypíše reálný výstup; po zastavení serveru se objeví `[simulace]` a původní text – simulace je přiznaná, ne vydávaná za build.
9. Editor: úprava souboru → badge `Uloženo na disk`, `git status` v terminálu ukáže ` M <path>`.
10. AI: „vytvoř src/agent/test.ts“ → soubor existuje na disku (`Get-Item src\agent\test.ts`), ne jen v localStorage.

Poslední tři body vyžadují běžící aplikaci – v této analýze jsem je nespustil.
