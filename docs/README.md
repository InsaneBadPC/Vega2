# Vega2 (`Vega2`)

3D VR AI agent kokpit s hlasovým a chatovým asistentem **Vega**, stereoskopickým **VR Box (`L|R`)** režimem, sledováním rukou (MediaPipe Hand Landmarker), gyroskopickým sledováním hlavy, víceúrovňovou Markdown + SQLite FTS5 pamětí, sdíleným MCP serverem a nativní **Android Capacitor + Termux (`RUN_COMMAND`)** integrací.

---

## 1. Architektura projektu

```text
├── android/                          # Nativní Android Capacitor vrstva (cz.insanebadpc.vega2)
│   ├── AndroidManifest.xml           # Oprávnění RUN_COMMAND, kamera, mikrofon, FileProvider
│   ├── build.gradle                  # Android Gradle konfigurace
│   └── java/cz/insanebadpc/vega2/
│       ├── MainActivity.java         # Registrace TermuxBridgePlugin
│       ├── TermuxBridgePlugin.java   # Termux RUN_COMMAND, Android telemetrie, OTA APK instalátor
│       └── TermuxResultReceiver.java # Přijímač stdout/stderr/exitCode z Termuxu
├── config/
│   └── models.yaml                   # Model-agnostické mapování rolí (chat, extractor, curator, fallback)
├── docs/                             # Architektura, specifikace asistenta, paměti, Termuxu a UI ID mapa
├── public/
│   ├── mediapipe/wasm/               # Lokální MediaPipe WASM pro sledování rukou
│   └── models/vr_cockpit.glb         # 3D model zakřiveného VR kokpitu
├── server.ts                         # Express 5 backend + Gemini proxy + Memory/Skills REST API + Vite middleware
├── src/
│   ├── components/                   # Modulární VR kokpit, W01 Vega panel, 3D plátno, šuplík paměti/skillů
│   ├── hooks/useVegaAssistant.ts     # Stavový automat asistenta Vega, hlasové STT/TTS, schvalování rizik
│   ├── lib/                          # Čistá doménová logika + unit testy (*.test.ts)
│   ├── memory/                       # Markdown zdroj pravdy + odvozený SQLite FTS5 index + MCP server
│   └── pages/Home.tsx                # Kořenová 16:9 VR scéna a HUD kokpitu (W01–W11)
└── .github/workflows/build-apk.yml   # CI/CD pipeline: unit testy -> lint -> Vite build -> podepsané APK Release
```

---

## 2. Hlavní funkční bloky

1. **Kompaktní asistent Vega (`W01`) & Hlasové ovládání (`W11`)**:
   - Kompaktní okno v levém slotu kokpitu (chat, přepis hlasu přes `gemini-3.5-transcribe`, syntéza řeči přes `gemini-3.8-flash-lite-tts` i Web Speech API fallback, lokální deterministický engine při výpadku sítě).
   - Dynamický výběr podmnožiny nástrojů pro každý dotaz (`selectToolsForPrompt` — max 10 nástrojů z neutrálního registru).
2. **Autoritativní bezpečnostní vrstva (`src/lib/assistantSecurity.ts`)**:
   - 4 úrovně rizika (`Úroveň 0 · Čtení`, `Úroveň 1 · Vratná změna s Undo`, `Úroveň 2 · Citlivá akce`, `Úroveň 3 · Kritická akce`).
   - Karty schválení zobrazují skutečné argumenty s redakcí tajemství, manifest oprávnění a volbu `Vždy povolit` (výhradně pro Úroveň 2).
   - Obrana proti prompt injection (`scanForPromptInjection`, `wrapUntrustedContent`), obnovitelný koš smazaných souborů a auditní log s `Undo`.
3. **Víceúrovňová paměť, skilly a MCP (`src/memory/`)**:
   - Čitelné Markdown soubory (`~/.agent/memory/`, `~/.agent/skills/`) jako jediný zdroj pravdy + plně obnovitelný SQLite FTS5 (`BM25`) index (`~/.agent/index.db`).
   - Deterministické sestavení kontextu před tahem (`< 20 ms`, `<= 900` extra tokenů, max 1 routovaný skill).
   - Skriptované skilly vyžadují explicitní schválení uživatele a kontrolu `SHA-256` hashe při každém načtení.
   - Sdílený stdio JSON-RPC 2.0 MCP server (`npx tsx src/memory/mcpServer.ts`) pro CLI agenty v Termuxu (`kilocode`, `antigravity`, `freebuff`).
4. **3D WebGL kokpit, Stereo VR Box (`L|R`) a Gyroskop (`VrCockpitCanvas.tsx`, `vrGyro.ts`)**:
   - Proporcionální `1440×810` HUD zakřivený do válcového oblouku (`--hud-curve`), stereoskopické zobrazení `L|R` s nastavitelným IPD (`54–74 mm`), quaternion gyroskop bez gimbal locku a Gaze Dwell (1,2 s) ovládání pohledem.

---

## 2b. Zabezpečení backendu

- `server.ts` poslouchá ve výchozím stavu jen na `127.0.0.1`. Vzdálené nasazení je nutné výslovně zapnout přes `HOST=0.0.0.0` (nebo `--host`).
- Všechny `/api` endpointy kromě `/api/health` vyžadují od vzdálených klientů API token v hlavičce `x-vega-token` (nebo `Authorization: Bearer …`). Token se bere z `VEGA_API_TOKEN`, jinak se vygeneruje do `$AGENT_HOME/api-token` s právy `0600`. Lokální požadavky z loopbacku token nepotřebují.
- `/api/termux/exec` prochází validací (`src/lib/shellGuard.ts`) a pracovní adresář zůstává v projektu, v `AGENT_HOME` nebo v domovském adresáři. Žádné fake CLI shimy se do `PATH` nepřidávají — chybějící agent se projeví jako chybějící binárka.
- Externí URL (fetch-proxy, custom LLM endpoint) se před voláním resolvují přes DNS a odmítnou se, pokud doména míří do loopbacku/LAN (`src/lib/ssrfGuard.ts`) — chrání proti DNS rebinding SSRF.
- `/api/assistant/fetch-proxy` doplní z env jen názvy odpovídající credentialům (`*_TOKEN`, `*_API_KEY`, `*_SECRET`, `*_PASSWORD`); `HOME`, `PATH` ani `ANDROID_KEYSTORE_PASSWORD` se neodesílají. Hlavičky `Host`, `Cookie`, `Content-Length`, `x-vega-*` a hop-by-hop hlavičky nelze přes proxy podstrčit.
- `/api/termux/exec` dědí jen bezpečný allowlist prostředí (PATH, HOME, TERM, TMPDIR, PREFIX, AGENT_HOME, certifikáty…). Tajné proměnné jako `GEMINI_API_KEY` se do shellu nepředávají, dokud je výslovně nepovolíš přes `VEGA_EXEC_ENV_ALLOW=GEMINI_API_KEY,OPENAI_API_KEY`. Každé spuštění se loguje jako `[exec-audit]` (IP, cwd, SHA-256 příkazu, doba běhu).
- Vzdálené spouštění lze úplně vypnout: `VEGA_DISABLE_REMOTE_EXEC=1` (loopback funguje dál).
- Rate limiting (`src/lib/rateLimit.ts`) chrání chat, TTS, přepis hlasu, test LLM, fetch-proxy i exec (HTTP 429 + `Retry-After`). Odpovědi nesou základní bezpečnostní hlavičky (`nosniff`, `SAMEORIGIN`, `Referrer-Policy`, `Permissions-Policy`).
- CORS povoluje hlavičku `x-vega-token` v preflightu, takže APK i web na jiném portu se s tokenem připojí.
- Zápisy do paměti odmítají obsah s prompt injection (HTTP 422) a mají limity velikosti. Přepis hlasu má limit ~10 MB base64 a přijímá jen `audio/*` / `video/*`.

## 2c. Připojení APK k backendu a CLI session

- APK má ve výchozím stavu backend `http://127.0.0.1:3000` (server v Termuxu na stejném telefonu). URL i API token lze změnit v **Nastavení → Systém → Backend & API token**, včetně tlačítka „Uložit & otestovat“ (ověří health i token proti `/api/memory/state`).
- Protože WebView běží na `https://localhost`, API volání jdou přes nativní `CapacitorHttp` (zapnuto v `capacitor.config.json`), takže mixed content neblokuje HTTP backend. Cleartext je v `network_security_config.xml` povolen kvůli backendu v LAN; při HTTP mimo loopback UI zobrazí varování.
- CLI agenti (B08/B09/B10 i vlastní) mají vlastní provider-agnostickou session (`src/lib/agentSessions.ts`): před dalším promptem se pošle omezený přepis předchozích zpráv, takže není potřeba hádat `--continue` flagy jednotlivých CLI. Session lze resetovat v **Nastavení → Systém**.
- CI podepisuje APK pouze klíčem z GitHub Secrets (`ANDROID_KEYSTORE_BASE64`, `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS`). Bez nich build záměrně selže, aby se nezměnil podpis a nerozbily OTA aktualizace. Samotný keystore už v repu není.

---

## 3. Lokální spuštění a testy

```bash
# 1. Instalace závislostí
npm install

# 2. Spuštění vývojového serveru (Express + Vite na portu 3000)
npm run dev

# 3. Spuštění všech unit testovacích sad (24 souborů, 112 testů)
npx tsx --test $(find src -name '*.test.ts' | sort)

# 4. Statická typová kontrola a produkční sestavení
npm run lint
npm run build
```
