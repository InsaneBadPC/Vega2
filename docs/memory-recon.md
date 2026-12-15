# Fáze 0 — Průzkum prostředí a repozitáře (Recon)

Tento dokument shrnuje zjištění před implementací víceúrovňové paměti, systému skillů, plugin managementu (cesty ke skriptům) a konfigurovatelného prostředí API nástrojů v projektu **Insane AI Agent VR**.

## 1. Jazyk, runtime a struktura projektu

- **Frontend**: React 19 + TypeScript 5.8 + Vite 6 + Three.js (`src/pages/Home.tsx`, `src/components/*`, `src/hooks/*`, `src/lib/*`).
- **Backend**: Express 5 spouštěný přes `tsx server.ts` na portu `3000` (v dev režimu s připojenými `vite.middlewares`, v produkci servíruje `dist/public`).
- **Mobilní Android vrstva**: Capacitor (`ai.insane.agentvr`) s nativním pluginem `android/java/ai/insane/agentvr/TermuxBridgePlugin.java` a `TermuxResultReceiver.java`.
- **AI SDK**: `@google/genai` (`^3.6.1`) volané výhradně ze serveru (`server.ts`) s hlavičkou `User-Agent: aistudio-build`.
- **Node.js runtime**: `v22.23.2` — **obsahuje nativní vestavěný modul `node:sqlite` (`DatabaseSync`) s podporou FTS5 a BM25!** Díky tomu není nutná nativní C++ kompilace (`better-sqlite3`), což výrazně zvyšuje přenositelnost jak na Linux serveru, tak v Android Termuxu (aarch64).

## 2. Existující AI asistent (Vega) a CLI agenti

- **Hlavní asistent `Vega`** žije striktně v kompaktním levém panelu `W01` (`src/components/VegaVoicePanel.tsx`, `src/hooks/useVegaAssistant.ts`) a nikdy nesmí zakrývat celé UI.
- **Aktuální modely**: `gemini-4-hydrogen` (hlavní chat), `gemini-4-neon` (fallback), `gemini-3.1-flash-lite` (vhodný pro rychlý a levný background `extractor`), `gemini-3.8-flash-lite-tts` (hlas), `gemini-3.5-transcribe` (přepis).
- **Dynamické nástroje Vegy**: `src/lib/vegaDynamicTools.ts` dosud podporuje `js`, `http`, `shell` a `package`. Chybí přímý **Plugin Management** pro vlastní cesty ke skriptům (`runner: "script"`), konfigurovatelné prostředí API nástrojů a přímý nástroj `send_agent_prompt` pro zadávání promptů Termux CLI agentům.
- **CLI agenti**: `Kilo Code` (`kilocode`), `Antigravity` (`antigravity`) a `Freebuff CLI` (`freebuff`) jsou definovaní v `src/lib/termux.ts` a spouštěni přes `TermuxBridgePlugin.java` (`com.termux.RUN_COMMAND`).

## 3. Audit Termux CLI mostu (možnost instalovat nástroje)

Provedli jsme audit `android/java/ai/insane/agentvr/TermuxBridgePlugin.java`, `TermuxResultReceiver.java`, `android/AndroidManifest.xml` a `src/lib/termux.ts`:
- `AndroidManifest.xml` správně deklaruje `<uses-permission android:name="com.termux.permission.RUN_COMMAND" />` a `<queries><package android:name="com.termux" /></queries>`.
- `TermuxBridgePlugin.java` **nemá žádný omezující allowlist** — spouští příkazy přes `/data/data/com.termux/files/usr/bin/<shell> -lc <command>`, takže CLI agenti technicky mohou spouštět `pkg`, `apt`, `npm`, `pip`, `cargo` i skripty.
- **Nalezené nedostatky k opravě**:
  1. Při běhu `RUN_COMMAND` na pozadí nemusí být v `PATH` uživatelské binárky (`~/.local/bin`, `~/.npm-global/bin`, `~/.cargo/bin`) a může chybět `DEBIAN_FRONTEND=noninteractive`, což způsobuje zamrznutí `pkg install` / `apt` na interaktivních dotazech.
  2. Chybí export `AGENT_HOME="$HOME/.agent"` pro jednotné sdílení paměti a skillů mezi GUI backendem a CLI agenty v Termuxu.
  3. Ukázkový soubor `android/TermuxBridgePlugin.java` v `src/lib/workspaceStore.ts` stále obsahoval zastaralou ukázku s `ALLOWED_PREFIXES`, která neodpovídala reálnému neomezenému pluginu.

## 4. Dostupnost zdrojů a omezení

- **SQLite FTS5**: ověřeno v Node `v22.23.2` (`CREATE VIRTUAL TABLE ... USING fts5(...)` + `bm25(...)` funguje s `node:sqlite`; nutno vždy používat parametrizované dotazy `?` nebo jednoduché uvozovky `'...'`, nikoliv dvojité uvozovky pro literály).
- **Souborový systém pro `~/.agent`**: konfigurovatelné přes `AGENT_HOME` (výchozí `path.join(os.homedir(), ".agent")` s fallbackem do `.agent-data` při nedostupnosti `$HOME`, testy izolované v `os.tmpdir()`).
- **Android baterie a nabíjení**: `TermuxBridgePlugin.getSystemInfo()` už vrací `batteryCharging`, což přímo využijeme pro bezpečnostní podmínku `charging && idle` u konsolidačního jobu.
- **Zabezpečení**: Žádné tajné klíče nesmí být uloženy v paměti, logách ani v repozitáři; `GEMINI_API_KEY` zůstává výhradně na serveru.
