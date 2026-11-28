# Audit jádra a AI vrstvy — Vega2

Rozsah: `_src/src/lib` (agentOs, assistantTools, assistantToolRegistry, vegaDynamicTools, multiAgent, localVegaEngine, freeCloudLlm, assistantSecurity, termux, vectorMemory, apkUpdater, workspaceStore, appSettings, powerFeatures, systemMonitor), `_src/src/memory/*`, `_src/src/hooks/useVegaAssistant.ts`, existující `*.test.ts`.
Metoda: statické čtení + strojové ověření řádků (grep) + spuštění izolovaných regexů klasifikátoru v Node. Každý řádek v tabulce byl dohledán grepem v aktuálním stromu.

**Ověřené vs. odvozené:** nálezy C-01…C-04, H-01…H-20 jsou ověřené v kódu (u C-02 navíc spuštěním regexu). Odvozené (v kódu nedokazatelné) jsou výslovně označeny `[odvozeno]` — jde o dopad na běh, ne o existenci kódu.

---

## Mapa modulů

| Modul | Účel | Kvalita |
|---|---|---|
| `lib/agentOs.ts` | 5vrstvý engine: plán → exekuce → critic → checkpoint, skill registry, permission gate, model router. | Dobrá architektura, ale gate lze obejít politikou agenta a metrika komprese je zkreslená. |
| `lib/assistantTools.ts` | Kontrakt `AssistantAction`, validace FunctionCallů, český system prompt se stavem aplikace. | Nejlepší validace v projektu; rizikem je příliš široký union akcí. |
| `lib/assistantToolRegistry.ts` | 24 neutrálních nástrojů s risk tierem, allowlist katalogu, task-based router. | Návrh dobrý, ale „ověřené" SHA-256 jsou vyfabrikované. |
| `lib/vegaDynamicTools.ts` | 5 runnerů pluginů (js/http/shell/package/script), sanitizace cest a URL. | Sanitizace solidní; JS runner běží v hlavním vlákně bez timeoutu. |
| `lib/multiAgent.ts` | Čisté funkce pro 3agentní pipeline a auto-fix smyčku. | Deterministické, bez timerů, dobře testovatelné. |
| `lib/localVegaEngine.ts` | Offline české NLP, 14 akcí + telemetrické odpovědi. | Vysoké riziko: z volného textu generuje i destruktivní akce. |
| `lib/freeCloudLlm.ts` | Pollinations klient (OpenAI kompatibilní + text fallback) a parser akcí. | Funkční, ale „hybridní doplněk" přebíjí rozhodnutí modelu. |
| `lib/assistantSecurity.ts` | Risk tiering 0–3, injection scan, audit, undo, koš, redakce tajemství. | Centrální a čitelná, klasifikátor shellu má však průchozí díry. |
| `lib/termux.ts` | Termux bridge (native/HTTP/cloud), parser unified diff, `which` checky skriptů. | Inženýrsky dobré, cloudový fallback je bezpečnostní a privacy problém. |
| `lib/vectorMemory.ts` | 16dimenzionální hash-embedding, importance score, query ranking. | Prezentováno jako sémantické hledání; práh similarity je fakticky no-op. |
| `lib/apkUpdater.ts` | GitHub Releases check + nativní instalace APK. | Chybí timeout, rate-limit handling a verifikace artefaktu. |
| `lib/workspaceStore.ts` | Demo workspace, LCS diff, simulovaný sandbox shell, git stub. | Zdroj falešných tvrzení „build prošel" a falešné git historie. |
| `lib/appSettings.ts` | Typovaný config s normalizací a clampingem. | Kvalitní validace; chybí migrace storage klíčů. |
| `lib/powerFeatures.ts` | VR kalibrace, RAG chunker, command palette, workspace backup. | Užitečné, ale obsahuje fiktivní git commity. |
| `lib/systemMonitor.ts` | Simulace CPU/RAM/GPU (sinus + šum). | Čistá matematika, ale vystupuje jako živá telemetrie. |
| `hooks/useVegaAssistant.ts` | Orchestrátor: LLM → akce → approval → audit → TTS/STT. | Nejrizikovější soubor projektu (1 975 řádků, žádný test). |
| `memory/memoryService.ts` | Fasáda paměti, skillů, metrik a konsolidace. | Přehledná; `getMetrics` dělá full scan tabulek. |
| `memory/markdownStore.ts` | Markdown jako source of truth, frontmatter, skripty skillů. | Dobrý model, zápisy nejsou atomické. |
| `memory/sqliteIndex.ts` | FTS5/BM25 index, scope precedence, skill routing. | Solidní SQL; závislost na `node:sqlite` bez runtime guardu. |
| `memory/retriever.ts` | Pre-turn kontext s rozpočty 300/600/900 tokenů. | Deterministický, rychlý, nejlépe navržený modul paměti. |
| `memory/writePipeline.ts` | Extrakce kandidátů, secret gate, dedup, zápis. | Dobrý design, dedup porovnává špatný scope. |
| `memory/secretGuard.ts` | Detekce tajemství a validace kandidátů. | Kvalitní, ale duplikuje vzory z `assistantSecurity`. |
| `memory/skillLifecycle.ts` | draft → probation → active, hash gate skriptů. | Bezpečnostní gate je správný; zápisy na čtecí cestě. |
| `memory/consolidation.ts` | Background job (dedup, decay, promotion, prune). | Gating charging+idle správný, batch limity tiše zahazují data. |
| `memory/modelAdapter.ts` | Router modelů s failoverem a YAML configem. | Failover OK, obsahuje mrtvou větev a nemá timeout. |
| `memory/mcpServer.ts` | MCP stdio server pro Termux CLI agenty. | Jednoduchý, porušuje JSON-RPC notifikace. |

---

## Nálezy

| ID | Závažnost | soubor:řádek | Problém | Oprava |
|---|---|---|---|---|
| C-01 | Kritická | `lib/assistantSecurity.ts:109`, `:369` | Klasifikátor považuje `find . -exec rm -rf {} +`, `find . -type f -delete` i `git branch -D main` za read-only Tier 0 (`READ_ONLY_SHELL_RE` + test na `[;&\|`$\><]`). Ověřeno spuštěním regexu: všechny čtyři příkazy vrací Tier 0, tedy bez potvrzení. | Allowlist rozšířit o zákaz zapisujících přepínačů (`-exec`, `-delete`, `-fprint`, `--output`, `-D`, `--force`) nebo parsovat argv; přidat testy přesně na tyto tvary. |
| C-02 | Kritická | `lib/workspaceStore.ts:401`, `:391` | Simulovaný shell vrací hardcoded výstup `npm run build` („✓ built") a fake commit hash `9f4c2a1`. `pages/Home.tsx:1961` z něj skládá „Review & ověření OK… build prošel bez chyb" a uzavře úkol jako hotový. | Buď reálný `runTermuxCommand`, nebo návrat `ok:false`/`simulated:true`; text nikdy nesmí tvrdit „prošel", pokud se nic nespustilo. |
| C-03 | Kritická | `lib/assistantToolRegistry.ts:657`, `:777` | Devět hodnot `sha256` v allowlist katalogu je složených z cyklu `123456789abcdef` (64 znaků, ale zjevně vyfabrikované). `tool_inspect` je prezentuje jako „ověřený hash" a `assistantSecurity.test.ts:49` kontroluje jen `sha256.length >= 32`. | Hashe generovat při buildu z reálných artefaktů, jinak pole odstranit; test porovnávat s katalogem, ne s délkou. |
| C-04 | Kritická | `lib/termux.ts:358`, `:574` | Při nedostupném bridge se libovolný příkaz automaticky posílá na vzdálený `run.app` endpoint (`/exec`) bez souhlasu uživatele; příkazy mohou obsahovat tokeny a cesty. | Cloud fallback zapnout jen explicitním opt-in ve storage, jinak vrátit `reason: "no_bridge"`; nikdy neodesílat příkazy s tajemstvími. |
| H-01 | Vysoká | `hooks/useVegaAssistant.ts:1169` | `actions = Array.isArray(data.actions) ? data.actions : []` — akce z `/api/assistant/chat` jdou do exekuce jako type-cast bez `normalizeAssistantAction`; neznámý typ projde až k `executeAction`. | Každou akci protáhnout `normalizeAssistantAction` a nevalidní zahodit s auditem. |
| H-02 | Vysoká | `lib/freeCloudLlm.ts:233` | Když model nevrátí akci, spustí se `runLocalVegaEngine(userPrompt)` a jeho akce se přidají — i když model odpověděl konverzačně nebo odmítl. Test `freeCloudLlm.test.ts:36` to kodifikuje jako správné chování. | Hybrid zapnout jen pro explicitní imperativ na začátku věty a nikdy pro `delete_file`/`run_terminal_command`. |
| H-03 | Vysoká | `lib/freeCloudLlm.ts:191`, `:196` | `matchedToolBlock = true` se nastaví dřív, než je jasné, že akce prošla normalizací. Blok ```json``` s klíčem `name`/`type` se z odpovědi odstraní, i když žádná akce nevznikla (uživatel dostane osekanou odpověď). | `pushCandidateCall` ať vrací boolean; blok odstraňovat jen při skutečně přidané akci. |
| H-04 | Vysoká | `hooks/useVegaAssistant.ts:590`–`:595` | Smoke test `package` runneru jen zavolá `run_terminal_command` a vrátí `ok: true` („Smoke test spuštěn"). Rollback při selhání tedy nikdy nenastane, přestože UI tvrdí „automatický smoke test s rollbackem". | `await` reálný výsledek s timeoutem; `ok:false` při nenulovém exit kódu a rollback. |
| H-05 | Vysoká | `lib/agentOs.ts:850`, `:930` | `permissionLevel: gate.level === "BLOCKED" ? "BLOCKED" : assigned.permissionPolicy ?? gate.level` — politika agenta (`AUTO_ALLOW`) přebije vypočtený `ASK_USER` pro `write_file`/`run_termux_cmd`. | Bere minimum oprávnění: `BLOCKED` > `ASK_USER` > `AUTO_ALLOW`; politika agenta nesmí gate snižovat. |
| H-06 | Vysoká | `hooks/useVegaAssistant.ts:1268` | `autoApproveTier >= 2 && risk.tier <= 2` spouští Tier 2 (`run_terminal_command`, `send_agent_prompt`) bez karty. Jeden přepínač v nastavení tak zapne nepřihlížený shell pro LLM. | Per-tool opt-in; `run_terminal_command` nikdy automaticky, i při Tier 2. |
| H-07 | Vysoká | `lib/assistantSecurity.ts:580`, `:589` | `canUseAlwaysAllow` počítá riziko bez `installedToolRunner`; klíč je jen `run_installed_tool:<name>`. Po výměně runneru (skript → http/js) zůstane trvalý souhlas platný a obejde Tier 3. | Klíč vázat na `name:runner:hash` a při změně runneru/hashe souhlas invalidovat. |
| H-08 | Vysoká | `lib/vegaDynamicTools.ts:324`, `:332` | `executeJsTool` používá `new Function` v hlavním vlákně, bez timeoutu a s obejitelným „sandboxem" (`Function("return this")()`). `while(true)` zamrazí celé UI. | Spustit ve Web Workeru s `terminate()` po `timeoutMs`; `new Function` zablokovat CSP. |
| H-09 | Vysoká | `pages/Home.tsx:2460`–`:2495` | `create_or_edit_file` mění jen React state; `writeTermuxFile` se v této cestě nevolá (jen na `:1384`, `:1482`, `:1541`). Hlášení „Soubor uložen" je tedy nepravdivé a po reloadu se změna ztratí. | Po zápisu do state volat `writeTermuxFile` a výsledek promítnout do summary/auditu. |
| H-10 | Vysoká | `pages/Home.tsx:2499`, `:2515` | Mazání hledá soubor přes `includes(q)`: cesta `a.ts` matching `data.ts`, `app.tsx` matching `src/app.tsx`. AI může smazat jiný soubor, než uvedla. | Přesná shoda, případně unambiguous prefix; při více kandidátech vrátit chybu. |
| H-11 | Střední | `lib/systemMonitor.ts:46`, `:58` | Simulovaná telemetrie (`Math.random`) se posílá do promptu jako `telemetry` (`lib/assistantTools.ts:710`) a `localVegaEngine.ts:497` ji čte jako „Aktuální stav systému: CPU … %". Uživatel i model dostávají fiktivní data jako fakt. | Přidat `telemetrySource` s hodnotou `simulated`/`native` a v odpovědi to uvést; bez `getNativeSystemInfo` vracet „neznámé". |
| H-12 | Střední | `lib/termux.ts:539` | `timeoutPromise` vytváří `setTimeout` na až 30 min, který se po výhře `Promise.race` nikdy nečistí; drží closure i po dokončení příkazu. | Uložit handle a v `finally` volat `clearTimeout`. |
| H-13 | Střední | `lib/apkUpdater.ts:118`, `:126` | Dvě `fetch` volání bez `AbortController`/timeoutu; 403 rate-limit se hlásí jako obecná chyba. `triggerApkUpdateInstall` neověřuje hash ani podpis APK. | Timeout 8 s, ETag cache, kontrola `asset.digest` (sha256) před instalací. |
| H-14 | Střední | `memory/sqliteIndex.ts:3` | `import { DatabaseSync } from "node:sqlite"` bez runtime guardu; na Node < 22.5 spadne celý server/MCP při importu. | Dynamický import s fallbackem a explicitní chybou; pin `engines.node` v package.json. |
| H-15 | Střední | `memory/skillLifecycle.ts:346`, `:196` | `listSkillsWithStats` dělá `upsertSkill` pro každý skill při každém čtení; `verifySkillExecutionGate` zapisuje při každé kontrole. N zápisů na GET. | Synchronizovat jen při změně `contentHash`; gate číst, ne zapisovat. |
| H-16 | Střední | `lib/workspaceStore.ts:217` | LCS diff alokuje matici `(n+1)×(m+1)`; pro 2 000 řádků 4 M buněk na soubor, volané z render cesty (`git status`/`git diff`). | Myers diff nebo hash-based diff; limit velikosti souboru a memoizace. |
| H-17 | Střední | `memory/consolidation.ts:58`, `:88`, `memory/sqliteIndex.ts:155` | Dedup jen z prvních 40 pamětí, epizody jen z 120, rebuild zachová jen 500 epizod. Starší data se nikdy nezkonsolidují ani nesmažou, ale report tvrdí opak. | Stránkované cykly do vyčerpání `timeBudgetMs`; žádné `slice` bez doflagování. |
| H-18 | Střední | `memory/markdownStore.ts:415`, `:570` | `writeFileSync` přímo na cílový soubor bez tmp+rename; pád během zápisu rozbije Markdown, který je source of truth. | Zápis do `*.tmp` + `fs.renameSync`, případně `fsync`. |
| H-19 | Střední | `memory/mcpServer.ts:235`, `:240` | Na `notifications/initialized` (bez `id`) vrací `-32601`; `isMain` se detekuje přes `argv[1].endsWith(...)`, což je u `tsx` nespolehlivé. | Notifikace bez `id` ignorovat (žádná odpověď); main detekovat přes `import.meta.url` vs `process.argv[1]` resolve. |
| H-20 | Střední | `hooks/useVegaAssistant.ts:1297`, `:1372`, `:1403` | Fronta approvals se tiše ořeže na 10 (akce zmizí bez auditu); `approvePending` nemá `try/catch`, takže výjimka z `executeAction` ztratí akci i hlášku. | Při přetečení zapsat audit „dropped"; `approvePending` obalit try/catch s auditem `failed`. |
| H-21 | Vysoká | `lib/assistantSecurity.ts:270`, `lib/localVegaEngine.ts:157` | `delete_file` je Tier 1 s `requiresApproval: false`, takže ho AI provede bez karty. Lokální engine ho navíc generuje z věty typu „odstraň chybu v App.tsx" (regex `smaz` + jakákoli cesta k souboru). Test `assistantSecurity.test.ts:72`–`:74` to kodifikuje jako správné chování. | `delete_file` povýšit na Tier 2 s potvrzením a v lokálním engine ho nikdy neodvozovat z volného textu. |
| M-01 | Střední | `lib/vectorMemory.ts:308`, `:311` | `(cos+1)/2 >= 0.45` propustí prakticky vše (cos > −0,1); filtr similarity nic nefiltruje a UI tvrdí sémantické hledání. | Ponechat surové kosiny a práh ≥ 0,35; do UI dát reálné skóre. |
| M-02 | Střední | `memory/writePipeline.ts:84`–`:85` | Dedup volá `searchMemories(text, { projectId: scopeKey, agentId: scopeKey })`; pro `global` scope se projektové paměti vůbec neprohledají, takže duplicity mezi scopes projdou. | Předat skutečné `projectId`/`agentId` z defaults, ne `scopeKey`. |
| M-03 | Nízká | `lib/agentOs.ts:478`, `:482`, `:502` | `compressBoardroomContext` shrne jen poslední 3 starší zprávy, ale reportuje `Shrnuto N`; `tokensAfter = min(rawAfter, tokensBefore-1)` garantuje „úsporu" i když komprese zvětší text. Test `agentOs.test.ts:129` tím prochází. | Sumarizovat všechny starší zprávy nebo přiznat počet; `tokensAfter` počítat reálně. |
| M-04 | Nízká | `hooks/useVegaAssistant.ts:257` | `voiceActiveRef.current = voiceActive;` a další refs se zapisují během renderu (mimo efekt), což je u Concurrent Rendering nebezpečné. | Přesunout do `useEffect`/`useLayoutEffect`. |
| M-05 | Nízká | `memory/memoryService.ts:291`–`:292` | `getMetrics()` volá `listMemories()` bez limitu a `listEpisodes(500)` při každém dotazu. | `SELECT COUNT(*)` a agregace v SQL. |
| M-06 | Nízká | `lib/appSettings.ts:273` | Normalizace `autoApproveTier` mapuje cokoli jiného než `2` na `1`; storage klíč `v3` bez migrace z `v2` (změna schématu = tiché zahození nastavení). | Explicitní migrace klíčů a `schemaVersion` v payloadu. |
| M-07 | Střední | `lib/termux.ts:664` | `deleteTermuxFile` spouští `rm -f`, ale UI (`pages/Home.tsx:1511`–`:1514`) hlásí „přesunuto do koše". Koš je jen v paměti a obnovit lze pouze poslední položku (`:1517`), takže starší smazané soubory jsou z disku nevratně pryč. | Přesun do reálného `~/.vega-trash` (`mv`), nebo text změnit na „smazáno z disku" a rozsah undo jasně omezit. |
| L-01 | Nízká | `lib/agentOs.ts:946` | Parametr `globalAgentsMd` v `evaluateCriticValidation` se nikde v těle nepoužívá (jediný výskyt v souboru). Critic tedy pravidla AGENTS.md reálně nekontroluje. | Buď pravidla použít (`includes`/regex), nebo parametr odstranit a nedeklarovat kontrolu. |
| L-02 | Nízká | `memory/modelAdapter.ts:589` | `catch (err) { lastError = err; if (!isTransientError(err)) continue; continue; }` — obě větve dělají totéž, podmínka je mrtvá. | Sloučit na jediný `continue` (nebo přidat backoff pro transient). |
| L-03 | Nízká | `lib/agentOs.ts:530`, `:582` | `ASK_USER_TOOLS` je mrtvá množina: podmínka `ASK_USER_TOOLS.has(clean) \|\| !AUTO_ALLOW_TOOLS.has(clean)` je vždy splněna druhou částí. | Odstranit množinu nebo změnit sémantiku na „neznámý nástroj = BLOCKED". |

Poznámka k `L-01`: Critic v `evaluateCriticValidation` kontroluje jen délku výstupu a tři markery (`[SIMULATE_CRITIC_REJECT]`, `TODO_PLACEHOLDER`, `SYNTAX_ERROR`). To je pro „kontrolu kvality" nedostatečné a je to skutečný důvod, proč Agent OS vypadá, že validuje, ale nevaliduje.

---

## Duplicity a mrtvý kód

**Duplicity (stejná logika na více místech):**

1. **Dva registry skillů.** `lib/agentOs.ts` (`DEFAULT_MODULAR_SKILLS`, `matchModularSkillForTask` — token scoring) vs. `memory/skillLifecycle.ts` + `sqliteIndex.routeTopSkill` (FTS5, hash gate). Obě vrstvy tvrdí, že vybírají skill pro prompt; `server.ts` používá paměťovou, Agent OS svou.
2. **Dvě paměťové vrstvy.** `lib/vectorMemory.ts` (16dim hash-embedding) a `memory/sqliteIndex.ts` (FTS5/BM25). UI i `refreshVectorChunks` je míchají (`/api/memory/vectors` vs. lokální fallback z chat zpráv).
3. **Dvě implementace diffu.** `workspaceStore.computeFileDiffs` (LCS nad `ProjectFile`) vs. `termux.parseUnifiedDiff` (parser reálného `git diff`). Jiné formáty, jiné chování, dva zdroje pravdy pro W08.
4. **Dva terminálové modely.** `workspaceStore.executeSandboxCommand` (fake shell s hardcoded výstupy) a `termux.runTermuxCommand` (reálný bridge). Stejná obrazovka může ukazovat oba.
5. **Tři bezpečnostní scannery.** `assistantSecurity.scanForPromptInjection` + `SECRET_VALUE_PATTERNS`, `memory/secretGuard.ts` (`SECRET_PATTERNS`) a inline injection regex v `localVegaEngine.ts:54`. Vzory se rozejdou: `assistantSecurity` nezná `sk-ant-…`, `AKIA…` ani `xoxb-…`, které `secretGuard` chytá.
6. **Sedm definic agentů.** `workspaceStore.AGENTS`, `agentOs.getDefaultParticipantForAgent`, `multiAgent` kroky, `termux.DEFAULT_AGENT_CLI`, `termux.CLI_AGENT_PRESETS`, `assistantTools.AGENT_LABELS`, `localVegaEngine.knownCliPresets`. Přidání agenta vyžaduje sedm editací.
7. **Dva token estimatory.** `agentOs.estimateTokens` a `retriever.estimateTokens` (identické, každý v jiném modulu).
8. **Dva „vector" formáty.** `vectorMemory.buildVectorChunksFromMemories` vs. `powerFeatures.buildCodebaseRagChunks` (24 dims, jiný signature formát).

**Mrtvý kód:**

- `lib/agentOs.ts:530` `ASK_USER_TOOLS` — nikdy neovlivní výsledek (viz L-03).
- `lib/agentOs.ts:946` `globalAgentsMd` — nepoužitý parametr (L-01).
- `memory/modelAdapter.ts:589` — nedosažitelná větev (L-02).
- `lib/assistantToolRegistry.ts` `inspectToolManifest` vrací u nenalezeného nástroje `permissions: ["terminal:exec", "network:external"]` — tato hodnota se nikde nečte, takže „neověřený" manifest jen vypadá nebezpečně, ale nic neblokuje.
- `lib/workspaceStore.ts` `INITIAL_FILES`, `INITIAL_TASKS` a `lib/powerFeatures.ts:INITIAL_GIT_COMMITS` — demo/fiktivní data shipovaná v produkčním bundlu (falešné commity „dnes/včera").
- `lib/assistantSecurity.ts` `UndoPayload.kind = "remove_tool"` je sémanticky převrácený: undo instalace nástroj **odstraní** (`useVegaAssistant.ts:1461`), což je správně, ale název mate a brání rozšíření o skutečné „restore_tool".
- `lib/powerFeatures.ts:shouldRunPluginForTrigger` — obal nad `===`, používaný jen v UI; logiku triggerů reálně nikdo nespouští.
- `lib/multiAgent.ts` `getIdleMultiAgentSteps` je použito jen pro initial state; `advanceMultiAgentRun` edge `review-to-diff` se nikdy nevykreslí (poslední krok končí ve `done`).

---

## Test coverage mezery

**Moduly bez jakéhokoli testu:** `lib/assistantToolRegistry.ts` (proto prošly falešné hashe), `lib/workspaceStore.ts` (LCS i fake build), `hooks/useVegaAssistant.ts` (celý approval/abort/cleanup řetěz), `lib/memoryService` je krytý jen nepřímo přes `memorySystem.test.ts`.

**Kritické cesty bez testu:**

- `classifyActionRisk`: `find -exec rm`, `find -delete`, `git branch -D`, `git diff --output` (C-01). Testy kryjí jen `curl|sh` a `rm -rf /`.
- `delete_file` bez potvrzení je v testu **kodifikován** jako správné chování (`assistantSecurity.test.ts:72`), takže regresní test chybí ve směru bezpečnosti.
- `autoApproveTier = 2` a celá větev `needsUserCard` (`useVegaAssistant.ts:1268`).
- `canUseAlwaysAllow` po změně runneru (H-07).
- `pendingApprovals` > 10 a výjimka v `approvePending` (H-20).
- `parseFreeCloudResponseText` s ```json``` blokem, který nemá platný `name` (H-03), a s konverzační odpovědí + akčním slovem v promptu (H-02) — test `:36` testuje jen šťastnou cestu.
- `tool_inspect` musí odmítnout/označit neallowlisted nástroj — netestováno.
- `mcpServer`: notifikace bez `id`, neznámý tool, nevalidní JSON (kryto jen happy path v `memorySystem.test.ts`).
- `sqliteIndex` bez `node:sqlite` (H-14) a `rebuildFromMarkdown` při > 500 epizodách (H-17).
- `markdownStore` poškozený frontmatter a částečný zápis (H-18) — `readAllMemories` chyby tiše přeskakuje, což test neodliší od prázdné paměti.
- `vectorMemory` kvalita filtru (M-01): testy ověřují jen determinismus vektoru, ne relevanci.

**Testy, které dávají falešnou jistotu:** `assistantSecurity.test.ts:49` (`sha256.length >= 32`), `agentOs.test.ts:129` (ověřuje „reduces token count", což je zaručeno i zkresleným výpočtem), `assistantSecurity.test.ts:72` (Tier 1 delete bez potvrzení).
