# Architektura víceúrovňové paměti a procedurálních skillů

Tento dokument popisuje kompletní implementaci 4úrovňové paměti, procedurálních skillů, sdíleného MCP serveru a napojení na lokální AI agenty v Termuxu (`kilocode`, `antigravity`, `freebuff`) i na hlavního asistenta Vega.

## 1. Zdroj pravdy vs. odvozený index

- **Zdroj pravdy (source-of-truth):** Čitelné a verzovatelné soubory Markdown s YAML frontmatterem v adresáři `AGENT_HOME` (výchozí `~/.agent`, lokální projektový fallback `.agent-data`):
  - `~/.agent/memory/global/*.md` — globální preference uživatele, obecná pravidla.
  - `~/.agent/memory/projects/<project>/*.md` — fakta a konvence konkrétního projektu.
  - `~/.agent/memory/agents/<agent>/*.md` — paměť specifická pro daného agenta (`vega`, `kilo`, `antigravity`, `freebuff`).
  - `~/.agent/skills/<skill-name>/SKILL.md` — procedurální skilly a případné skripty v `<skill-name>/scripts/`.
  - `~/.agent/episodes/episodes.jsonl` — deterministický zálohovaný log epizod pro bezztrátovou obnovu indexu.
- **Odvozený vyhledávací index:** SQLite databáze (`~/.agent/index.db`) postavená nad vestavěným modulem Node.js `node:sqlite` s virtuálními tabulkami **FTS5 + BM25** (`memory_fts`, `episodes_fts`, `skills_fts`) a tabulkou statistik (`skill_stats`).
- **Bezztrátová obnova:** Smazání `index.db` neznamená ztrátu dat. Funkce `rebuildIndex()` (dostupná i jedním kliknutím přes UI tlačítko **Přestavět index** nebo `POST /api/memory/rebuild`) plně znovu načte všechny `.md` soubory, `SKILL.md` i `episodes.jsonl`.

## 2. Čtyři vrstvy paměti

1. **Working memory (kontext aktuální relace):**
   - Funkce `compactWorkingHistory()` hlídá rozpočet kontextového okna. Při překročení **70 %** rozpočtu shrne starší tahy do deterministického bloku a udrží poslední aktuální tahy beze ztráty.
2. **Episodic memory (epizodické záznamy):**
   - Každý dokončený krok / příkaz agenta / spuštění pluginu se zapisuje **deterministicky bez volání LLM** (`recordEpisodeDeterministic`) do SQLite i `episodes.jsonl`.
   - Starší záznamy (> 30 dní) se během konsolidace shrnují do týdenního souhrnu a následně čistí.
3. **Semantic memory (strukturovaná fakta, preference, pravidla):**
   - Markdown soubory s YAML frontmatterem (`id`, `type`, `scope`, `scope_id`, `confidence`, `tags`, `updated_at`, `source_turns`, `content_hash`, `pinned`).
   - Precedence rozsahů při vyhledávání a řešení konfliktů: **`agent > project > global`**.
4. **Procedural memory (skilly v `SKILL.md`):**
   - Vybírá se maximálně **1 nejrelevantnější skill** pro aktuální dotaz pomocí FTS5 routeru (`routeTopSkill`), nikdy se nevkládá celý katalog skillů do systémového promptu.

## 3. Průběh tahu (Pre-turn & Post-turn)

### Pre-turn (deterministický, bez LLM, latence < 20 ms)
1. Sestavení stabilního systémového prefixu (cache-friendly, `≤ 300` tokenů).
2. FTS5/BM25 dotaz nad sémantickou a epizodickou pamětí s váhováním podle `scope` (`agent > project > global`) a `confidence` (rozpočet `≤ 600` tokenů).
3. FTS5 router vybere nejvýše 1 aktivní/probation skill (`max 1 skill`).
4. Celkový přidaný kontext je striktně zastropován na **≤ 900 tokenů** (v praxi typicky 150–450 tokenů).

### Post-turn (deterministická extrakce + bezpečnostní brána)
1. Deterministický zápis epizody (0 LLM volání).
2. Asynchronní extrakce kandidátů na paměťové položky přes roli `extractor` (nebo lokální heuristiku) s max 1 opakováním při nevalidním JSON.
3. **Bezpečnostní a kvalitativní brána (`secretGuard.ts`):**
   - Odmítá jakákoliv tajemství (Google `AIza...`, OpenAI `sk-...`, GitHub `ghp_...`, Bearer/JWT tokeny, privátní SSH/PEM klíče, hesla v textu).
   - Odmítá efemérní/dočasný šum (krátké pozdravy, dočasné stavové hlášky).
   - Deduplikuje podle SHA-256 `content_hash` i podle tokenové Jaccard podobnosti nad FTS výsledky.

## 4. Self-learning smyčka a životní cyklus skillů

- **Detekce vzorců (`detectReusablePatterns`):** Sleduje složité kroky (≥ 5 kroků) nebo opakované sekvence epizod (≥ 3×) a navrhne draft `SKILL.md`.
- **Textové skilly:** Začínají jako `draft` / `probation`. Po 3 úspěšných použitích bez selhání se automaticky povýší na `active`. Při opakovaných selháních (≥ 2 a chybovost ≥ 50 %) se přepnou na `disabled`.
- **Skriptované skilly (`has_scripts: true`):** **Nikdy** se neaktivují automaticky. Vyžadují explicitní schválení uživatelem v UI (se zobrazením seznamu oprávnění a SHA-256 otisku všech skriptů v `scripts/`). Jakákoliv změna souboru ve složce `scripts/` okamžitě zneplatní schválení a zablokuje spuštění, dokud uživatel novou revizi znovu neschválí.

## 5. Konsolidační úloha na pozadí

- Funkce `runBackgroundConsolidation()` je přísně podmíněna stavem zařízení **`isCharging && isIdle`** (připojeno k nabíječce a v nečinnosti).
- Provádí: deduplikaci sémantické paměti, časový rozpad nepoužívaných položek, povýšení opakujících se epizod, týdenní souhrn a pročištění epizod starších 30 dní a kontrolu integrity SQLite databáze (`PRAGMA integrity_check`).

## 6. Sdílení napříč CLI agenty přes MCP a Termux

- Spustitelný stdio MCP server `src/memory/mcpServer.ts` (JSON-RPC 2.0) vystavuje jednotné nástroje:
  - `memory_search`, `memory_read`, `memory_write`, `skill_list`, `skill_load`, `skill_propose`.
- Nativní Android bridge (`TermuxBridgePlugin.java`) i `src/lib/termux.ts` exportují plný `PATH` Termuxu (`$PREFIX/bin`, `~/.local/bin`, `~/.npm-global/bin`, `~/.cargo/bin`), `DEBIAN_FRONTEND=noninteractive`, `AGENT_HOME="$HOME/.agent"` a `TERMUX_ALLOW_TOOL_INSTALL=1`, takže CLI agenti (`kilocode`, `antigravity`, `freebuff`) mohou volně instalovat nástroje (`pkg`, `apt`, `npm`, `pip`, `cargo`) i sdílet stejný adresář `~/.agent`.
