# Plán implementace — Paměť, Skilly, Plugin Management, API Prostředí & Termux Agenti

## 1. Architektonický záměr

Vybudovat lehkou, model-agnostickou a deterministickou vrstvu pro:
1. **Víceúrovňovou paměť a skilly (`src/memory/*`)** se zdrojem pravdy v Markdown souborech s YAML frontmatterem (`~/.agent/memory/...`, `~/.agent/skills/...`) a odvozeným SQLite FTS5 indexem (`~/.agent/index.db`) přes nativní `node:sqlite`.
2. **Sdílený MCP server (`src/memory/mcpServer.ts`)** využívající přesně stejnou knihovnu jako Express backend (`server.ts`), aby GUI asistent **Vega** i Termux CLI agenti (`kilocode`, `antigravity`, `freebuff`) sdíleli jedinou paměť a sadu skillů bez duplicitní logiky.
3. **Plugin Management v panelu asistenta `W01`** + detailní správce v neblokujícím panelu `W07` pro definici, instalaci a aktualizaci vlastních nástrojů a rozšíření pomocí **cest ke skriptům** (`runner: "script"`).
4. **Konfigurovatelné prostředí API nástrojů (`src/lib/apiToolsConfig.ts`)** pro definici externích API endpointů (Base URL, cesta, metoda, hlavičky, reference na env proměnnou auth bez ukládání tajemství, timeout, testovací volání) dostupných Veze i uživateli.
5. **Přímé zadávání promptů Termux CLI agentům (`send_agent_prompt`)** + vylepšený Termux environment bootstrap v `TermuxBridgePlugin.java` a `src/lib/termux.ts` zajišťující spolehlivou instalaci balíčků (`pkg`, `apt`, `npm`, `pip`, `cargo`) a přístup k `~/.agent`.

## 2. Rozdělení do fází

### Fáze 1 — MVP jádro paměti, model adaptér a MCP
- `config/models.yaml` + `src/memory/modelAdapter.ts`: definice modelových profilů (`context_budget`, `skill_cap`, `max_tools`, `caching`, `structured_output`) a rolí (`chat`, `extractor`, `curator`) s fallback řetězcem a přepínáním za běhu.
- `src/memory/markdownStore.ts`: čtení/zápis Markdown + YAML frontmatteru pro `global`, `projects/<x>`, `agents/<y>` a `skills/<name>/SKILL.md` + SHA-256 hashování skriptů.
- `src/memory/secretGuard.ts`: deterministická blokace tajemství (API klíče, JWT/Bearer tokeny, SSH klíče, hesla), efemérního šumu a validace schématu.
- `src/memory/sqliteIndex.ts`: tabulky `memory_items` (+ FTS5), `episodes` (+ FTS5), `skills` (+ FTS5), `skill_stats`, `meta` (schema verze, hashe souborů) + `rebuildIndex()`.
- `src/memory/retriever.ts`: deterministický pre-turn retrieval bez LLM (`< 20 ms`, rozpočet extra kontextu `≤ 900 tokenů`: stabilní prefix `≤ 300` + vyhledané položky `≤ 600` + nejvýše 1 skill přes FTS router), komprimace working paměti při ~70 %, měření metrik.
- `src/memory/writePipeline.ts`: post-turn background extractor (structured JSON, max 1 retry, secret/dedup filtr, zápis do Markdownu + index sync) + bez-LLM logování epizod.
- `src/memory/mcpServer.ts`: JSON-RPC 2.0 stdio MCP server s nástroji `memory_search`, `memory_read`, `memory_write`, `skill_list`, `skill_load`, `skill_propose`.

### Fáze 2 — Self-learning, bezpečnost skriptů, konsolidace a UI
- `src/memory/skillLifecycle.ts`: detektor opakovaných vzorů (`≥ N` kroků nebo sekvence `≥ 3×`) → návrh draft `SKILL.md` (`curator`), stavový automat `probation` → `active` / `disabled`, přísný zámek spuštění skriptovaných skillů (vyžaduje explicitní schválení manifestu oprávnění + SHA-256 hashe; změna skriptu schválení okamžitě ruší).
- `src/memory/consolidation.ts`: konsolidační job na pozadí spouštěný **pouze při `charging && idle`**, s dávkováním a časovým limitem (dedup, decay, povýšení opakovaných epizod, sumarizace a pročištění epizod > 30 dní, integrita indexu).
- `src/lib/vegaDynamicTools.ts` + `src/lib/apiToolsConfig.ts` + `src/lib/assistantTools.ts` + `src/lib/localVegaEngine.ts`: Plugin Management se skripty (`scriptPath`, interpret, argumenty), konfigurovatelné API prostředí a nástroj `send_agent_prompt`.
- `VegaVoicePanel.tsx` (`W01`, přísně kompaktní!) + `MemorySkillsDrawer.tsx` (`W07`, neblokující): kompletní česká správa paměti (ON/OFF feature flag, editace, přestavba indexu), skillů a schvalovací fronty, pluginů se skripty a API prostředí.

## 3. Plán ověření (Akceptační kritéria)

- Retrieval latence na testovací sadě: **< 20 ms**.
- Injektovaný kontext nad rámec konverzace: **≤ 900 tokenů** (prefix ≤ 300, paměť ≤ 600, max 1 skill).
- Smazání `index.db` + `rebuildIndex()` bez ztráty dat.
- Jednotkové testy (`node:test`): dedup, validace schématu, token rozpočty, FTS skill router, odmítnutí tajemství, blokace neschválených skriptů a zneplatnění při změně hashe, `charging && idle` stráž konsolidace, přepnutí modelu za běhu přes konfiguraci, MCP server nástroje, Plugin Management + API prostředí + `send_agent_prompt`.
- `compile_applet` + `lint_applet` bez chyb a vizuální verifikace v živém Chromium prohlížeči (`r20-*.png`).
