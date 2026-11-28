# Kompletní auditní report — Vega2 (`Vega2`)

**Datum auditu:** 26. 11. 2026  
**Verze projektu:** `1.0.0` (`cz.insanebadpc.vega2`)  
**Rozsah auditu:** Celý full-stack repozitář — React 19 + Three.js VR frontend (`src/`), Express 5 + Gemini API backend (`server.ts`), víceúrovňová Markdown + SQLite FTS5 paměť a MCP server (`src/memory/`), nativní Android Capacitor + Termux bridge (`android/`), CI/CD workflow (`.github/workflows/build-apk.yml`) a dokumentace (`docs/`).  
**Metoda:** Statická analýza kódu, bezpečnostní threat-modeling a revize vstupních bodů, opravné zabezpečení v témže kroku, exekuce všech 16 testovacích sad (`node:test` přes `tsx`), typová kontrola (`tsc --noEmit`), produkční Vite build (`vite build`) a živá inspekce v bezhlavém prohlížeči Chromium.

---

## 1. Exekutivní shrnutí (Executive Summary)

| Oblast | Stav po auditu | Hodnocení | Poznámka |
|---|---|---|---|
| **Sestavitelnost & TypeScript (`tsc` + `vite build`)** | ✅ Bez chyb | Výborné | Čistý `npm run lint` i produkční `npm run build` (`dist/public`). |
| **Jednotkové testy (`16` testovacích souborů)** | ✅ 100 % prochází | Výborné | Všech 16 testovacích sad (doménová logika, bezpečnost, paměť, VR gyro, Termux) prochází. |
| **Architektura asistenta Vega (`W01`)** | ✅ Plně dle specifikace | Výborné | Kompaktní okno `W01` vlevo, neutrální registr 22 nástrojů, dynamické routování `<= 10` nástrojů/tah. |
| **Víceúrovňová paměť, skilly & MCP (`src/memory/`)** | ✅ Ověřeno benchmarkem | Výborné | Latence `< 20 ms` (průměr `~1,8 ms`), rozpočet `<= 900` tokenů, 100% obnova SQLite z Markdownu, SHA-256 gate. |
| **Bezpečnost backendu a SSRF / Path Confinement** | ✅ Zabezpečeno v auditu | Výborné | Opraveno: CORS allowlist, zákaz HTTP redirectů ve `fetch-proxy`, rozšířená IPv6/metadata SSRF ochrana, confinement cest. |
| **Nativní Android & Termux Bridge (`android/`)** | ✅ Zabezpečeno v auditu | Výborné | Opraveno: kanonická kontrola `cwd` a názvu APK souboru, limit 256 KB na výstup, úklid `PluginCall`, `allowBackup="false"`. |
| **Dokumentace a konfigurace** | ✅ Sjednoceno | Výborné | Doplněn `.env.example`, aktualizován `docs/README.md`, opraveny cesty v `scripts/annotate_ui.py` a CI workflow. |

> **Poznámka k historii:** Původní `report.md` z 18. 11. 2026 popisoval raný neúplný export šablony (28 souborů bez `package.json`, `index.html` a `server.ts`). Všechny tehdejší blokátory (`R01`–`R15`) byly v mezidobí kompletně vyřešeny a nahrazeny plnohodnotnou architekturou **Vega2**.

---

## 2. Architektura a inventář modulů

### 2.1 Backend a paměťové jádro (`server.ts`, `src/memory/`, `config/models.yaml`)
- **`server.ts`**: Express 5 server na portu `3000` poskytující REST endpointy pro asistenta (`/api/assistant/chat`, `/api/assistant/transcribe`, `/api/assistant/tts`, `/api/assistant/fetch-proxy`), správu paměti a skillů (`/api/memory/*`, `/api/skills/*`, `/api/models/switch`) a ověření spustitelnosti skriptů přes `which` (`/api/termux/verify-script`).
- **`src/memory/markdownStore.ts` & `sqliteIndex.ts`**: Dvojvrstvé úložiště v `~/.agent` (s fallbackem do `.agent-data` / `os.tmpdir()`). Markdown soubory s YAML frontmatterem jsou jediným zdrojem pravdy; SQLite databáze `index.db` s FTS5 (`BM25`) tabulkami (`memory_items_fts`, `episodes_fts`, `skills_fts`) je plně odvozený a kdykoliv obnovitelný index.
- **`src/memory/retriever.ts`**: Deterministické sestavení kontextu před každým tahem bez volání LLM (`< 20 ms`, max `300` tokenů stabilní prefix, max `600` tokenů paměť + epizody, max `1` routovaný skill, automatická komprese historie nad `70 %` rozpočtu).
- **`src/memory/secretGuard.ts` & `skillLifecycle.ts`**: Deterministický skener tajemství (blokuje Google `AIza...`, OpenAI/Anthropic `sk-...`, GitHub `ghp_...`/`github_pat_...`, AWS `AKIA...`, Slack, Stripe, JWT/Bearer tokeny, privátní klíče a hesla), filtr pomíjivých frází a životní cyklus skillů (`draft` → `probation` → `active` / `disabled`) s povinným `SHA-256` schválením pro skriptované skilly.
- **`src/memory/mcpServer.ts`**: Sdílený stdio JSON-RPC 2.0 MCP server (`memory_search`, `memory_read`, `memory_write`, `skill_list`, `skill_load`, `skill_propose`), díky němuž CLI agenti v Termuxu sdílejí stejnou paměť jako GUI asistent Vega.

### 2.2 Doménová logika a bezpečnost asistenta (`src/lib/`)
- **`assistantToolRegistry.ts` & `assistantTools.ts`**: Neutrální registr 22 nástrojů s dynamickým task-based výběrem (`selectToolsForPrompt`) a meta-nástroji `tool_search`, `tool_inspect`, `tool_list`, `tool_test`.
- **`assistantSecurity.ts`**: Autoritativní klasifikace rizik na straně aplikace (`Úroveň 0` až `Úroveň 3`), redakce tajemství v reálných argumentech, detekce a oplocení prompt injection (`scanForPromptInjection`, `wrapUntrustedContent`), trvalý auditní log s `Undo` a obnovitelný koš smazaných souborů (`soft-delete trash`).
- **`vegaDynamicTools.ts` & `apiToolsConfig.ts`**: Správa dynamických pluginů (`js`, `http`, `shell`, `package`, `script`), sanitizace cest a balíčků, SSRF ochrana (`isPublicHttpUrl`) a konfigurovatelné API profily se server-side injekcí `process.env` tokenů.
- **`termux.ts` & `multiAgent.ts`**: Integrace s Capacitor `TermuxBridge`, živá kontrola `which` pro skriptové pluginy (`verifyScriptExecutableInTermux`), detekce CLI binárek (`kilocode`, `antigravity`, `freebuff`) a 3-fázová týmová spolupráce agentů (`Antigravity` Plán → `Kilo Code` Kód/Diff → `Freebuff CLI` Review/Test).
- **`vrGyro.ts`, `holoGlobeMotion.ts`, `systemMonitor.ts`, `apkUpdater.ts`, `powerFeatures.ts`**: Quaternion matematika gyroskopu pro VR Box, 60 FPS interpolace 3D glóbu, živá telemetrie zařízení, GitHub Releases OTA updater a hlasové makro-workflowy.

### 2.3 Frontend a 3D VR Kokpit (`src/components/`, `src/pages/Home.tsx`)
- **`Home.tsx` & `VrDeskWorkspace.tsx`**: Proporcionálně škálovaný `1440×810` (16:9) zakřivený kokpit s panely `W01`–`W11`, přepínačem režimů (`Přehled`, `Terminál`, `VR Kokpit`, `Stereo VR L|R`, `Kamerové AR`) a kontextovou virtuální klávesnicí `C17`.
- **`VegaVoicePanel.tsx`**: Kompaktní levý panel `W01` s hlasovým orbem, záložkami (`Chat`, `Schválení`, `Pluginy`, `API`, `Audit & Koš`), živým `which` odznakem spustitelnosti skriptů a nouzovým tlačítkem `STOP`.
- **`VrCockpitCanvas.tsx`**: Three.js WebGL scéna s reálným 3D modelem `vr_cockpit.glb`, stereoskopickým rozdělením `L|R` (`StereoEffect`, IPD `54–74 mm`) a Gaze Dwell zaměřovačem.
- **`MemorySkillsDrawer.tsx`**: Šuplík paměti, epizod, 16D vektorového indexu, schvalování skillů (`SHA-256`), správy skriptových pluginů a přepínání modelů za běhu.

---

## 3. Nálezy auditu a provedené bezpečnostní i kvalitativní opravy

Během auditu bylo identifikováno a **okamžitě v témže kroku opraveno 6 bezpečnostních a 4 konfigurační/dokumentační nálezy**:

### 3.1 Opravené bezpečnostní nálezy
1. **Ochrana proti přesměrování (Redirect SSRF) a IPv6/Metadata SSRF (`/server.ts`, `/src/lib/vegaDynamicTools.ts`)**:
   - *Stav před opravou*: Endpoint `POST /api/assistant/fetch-proxy` volal `fetch(url)` s výchozím `redirect: "follow"`, což by umožnilo veřejné URL přesměrovat požadavek (`302 Found`) na interní/loopback adresu. Validátor `isPublicHttpUrl` navíc neblokoval IPv4-mapped IPv6 (`::ffff:127.0.0.1`), privátní IPv6 (`fc00::/7`, `fe80::/10`) ani CGNAT/cloud metadata (`100.64.0.0/10`, `metadata.google.internal`).
   - *Oprava*: Ve `fetch-proxy` nastaveno `redirect: "error"` a `isPublicHttpUrl` rozšířeno o blokování všech IPv6 privátních/loopback/mapped rozsahů, CGNAT a cloud metadata hostů (ověřeno unit testy).
2. **Omezení zkoumání souborového systému v `/api/termux/verify-script` (`/server.ts`)**:
   - *Stav před opravou*: Endpoint povoloval absolutní cesty začínající `/`, takže volající mohl přes `fs.access` zjišťovat existenci systémových souborů na serveru mimo pracovní prostor (např. `/etc/passwd`).
   - *Oprava*: Kontrola `fs.access` je striktně omezena (`path.resolve` + kontrola prefixu s `path.sep`) na pracovní adresář projektu, domovský adresář uživatele, `AGENT_HOME` a Termux prefix `/data/data/com.termux/files`.
3. **Directory Confinement při ukládání skriptů skillu (`/src/memory/markdownStore.ts`)**:
   - *Stav před opravou*: Metoda `writeSkill` kontrolovala `..` v relativní cestě skriptu před `path.join`, ale nepoužívala normalizaci zpětných lomítek a `path.resolve` s kontrolou hranice `scriptsBaseDir + path.sep`.
   - *Oprava*: Všechny cesty skriptů jsou normalizovány přes `path.resolve(scriptsBaseDir, subPath)` a zapsány výhradně tehdy, pokud výsledná cesta začíná `scriptsBaseDir + path.sep` (ověřeno unit testem v `memorySystem.test.ts`).
4. **Zpřísnění CORS politiky na `/api/*` (`/server.ts`)**:
   - *Stav před opravou*: Middleware vracel `Access-Control-Allow-Origin: <origin || "*">` pro jakýkoliv `Origin`, což by umožnilo cizí webové stránce volat lokální/preview API.
   - *Oprava*: Cross-origin přístup je povolen pouze pro explicitní allowlist Capacitor/Android a lokálních originů (`https://localhost`, `http://localhost`, `capacitor://localhost`, `http://localhost:3000`, `http://127.0.0.1:3000`) a same-host originů.
5. **Kanonická sanitizace cest a limit výstupu v nativním Android pluginu (`/android/java/cz/insanebadpc/vega2/TermuxBridgePlugin.java`)**:
   - *Stav před opravou*: `downloadAndInstallApk` přijímalo `fileName` bez oříznutí adresářových složek (`new File(outDir, fileName)`), `normalizeWorkdir` nekanonizovalo `..` segmenty, `resolveCommand` neomezovalo velikost `stdout`/`stderr` a `CALLS` mapa nebyla čištěna v `handleOnDestroy()`.
   - *Oprava*: `fileName` je očištěno přes `new File(rawFileName).getName()` a ověřeno přes `getCanonicalPath().startsWith(outDir.getCanonicalPath() + File.separator)`, `normalizeWorkdir` kanonizuje cestu na Termux home nebo `/storage/emulated/0`, výstup je omezen na `256 KB` a `handleOnDestroy()` čistí `CALLS`.
6. **Zákaz ADB zálohy aplikačních dat (`/android/AndroidManifest.xml`)**:
   - *Oprava*: Přepnuto `android:allowBackup="false"`, aby nebylo možné extrahovat lokální úložiště WebView přes ADB backup.

### 3.2 Opravené konfigurační a dokumentační nálezy
1. **Vytvořen `/.env.example`**: Dokumentuje serverové proměnné `GEMINI_API_KEY=`, `GITHUB_TOKEN=` a `AGENT_HOME=` bez citlivých hodnot.
2. **Doplněn test `src/lib/powerFeatures.test.ts` do CI workflow (`.github/workflows/build-apk.yml`)**: GitHub Actions nyní spouští všech 16 testovacích souborů.
3. **Opraveny cesty ve skriptu `/scripts/annotate_ui.py`**: Nahrazeny hardcoded cesty `/home/ubuntu/...` relativními cestami vůči kořeni repozitáře.
4. **Aktualizován `/docs/README.md`**: Nahrazen zastaralý text z Expo šablony skutečnou dokumentací architektury Vega2.

---

## 4. Výsledky verifikace (Testy, Build, Prohlížeč)

- **Unit testy (`16` souborů, `69` testů)**:
  - `src/lib/termux.test.ts`, `src/lib/systemMonitor.test.ts`, `src/lib/multiAgent.test.ts`, `src/lib/apkUpdater.test.ts`, `src/lib/vrGyro.test.ts`, `src/lib/assistantTools.test.ts`, `src/lib/assistantApi.test.ts`, `src/lib/localVegaEngine.test.ts`, `src/lib/vegaDynamicTools.test.ts`, `src/lib/apiToolsConfig.test.ts`, `src/lib/assistantSecurity.test.ts`, `src/lib/vectorMemory.test.ts`, `src/lib/holoGlobeMotion.test.ts`, `src/lib/errorReporting.test.ts`, `src/lib/powerFeatures.test.ts`, `src/memory/memorySystem.test.ts` → **69/69 PASS (0 selhání)**.
- **Statická kontrola typů (`npm run lint` / `tsc --noEmit`)**: **PASS (0 chyb)**.
- **Produkční sestavení (`npm run build` / `vite build`)**: **PASS (`dist/public` vygenerováno čistě)**.
