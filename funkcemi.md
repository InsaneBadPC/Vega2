# Todolist funkcí a položek UI — Vega2 (49 ID z legendy)

Stav ověření každé položky v běžící aplikaci (`http://localhost:3000` v reálném Chromium prohlížeči + ověření nativního Android APK `Capacitor.Plugins.TermuxBridge` kontraktu):
- **Celkový výsledek: 49 / 49 OK** (`0` selhání, `0` chyb a varování v konzoli, `10 / 10` unit testů prošlo, `tsc --noEmit` + Vite build čistý)
- **Nativní Android APK bridge (`TermuxBridgePlugin.java` + `src/lib/termux.ts`)**: ověřeno přepnutí shellu `Zsh` z `C08` → `TermuxBridge.runCommand`, spuštění CLI agenta (`B08`–`B10` + `B16`) → `kilocode 'zkontroluj projekt'`, parsování `git diff --no-color` přímo do `W08`, i čtení `TermuxBridge.getSystemInfo()` (`RAM 61%`, síť, displej) do `W04`/`C01`–`C04`.

---

## Okna a panely (`W01`–`W11`)

- [x] **OK — W01 — AI Agenti v akci**: Stav agentů: přepíná aktivitu aktivního agenta (orb tlačítko `Kilo Code` ↔ `Žádní agenti neaktivní`), reaguje na výběr `B08`–`B10` a pulzuje při výběru `B07`.
- [x] **OK — W02 — Průběh úkolů**: Graf průběhu úkolů (SVG křivka + čítač dokončených úkolů); živě se aktualizuje při změně úkolů v `W03` i při aktivitě agentů.
- [x] **OK — W03 — Aktivní úkoly**: Seznam aktivních úkolů s kruhovými indikátory; opraveno přidávání nových úkolů přímým tlačítkem `+` v hlavičce panelu i přepínání stavu řádků s uložením do `localStorage`.
- [x] **OK — W04 — Využití systému**: Monitor CPU, RAM a GPU s průběžnou aktualizací v reálném čase; v nativní Android APK napojeno na reálnou RAM z `TermuxBridge.getSystemInfo()`.
- [x] **OK — W05 — Tok práce agentů**: Síťový SVG diagram toku práce s pulzací při událostech a živým popiskem aktivního agenta (`Kilo Code` / `Antigravity` / `Freebuff CLI`).
- [x] **OK — W06 — AGENTI & SESSIONS**: Panel seznamu agentů a relací (`5` interaktivních řádků + hlavička `+`); cílený z horní i spodní navigace (`B03`, `B18`).
- [x] **OK — W07 — Chat & Stream**: Hlavní chat a stream výstupu agenta s automatickým posunem na nejnovější zprávu, přepínačem `Chat / Termux` a kontextovými šuplíky (`B12`–`B14`).
- [x] **OK — W08 — CODE DIFF**: Zobrazuje živé rozdíly ze změn v editoru (`B14`) i z patche agenta (`B16`); v Android APK vykresluje reálný `git diff --no-color` přes `parseUnifiedDiff`.
- [x] **OK — W09 — TERMINÁL**: Integrovaný terminál s auto-scrollem výstupu, historií příkazů (`↑`/`↓`) a spouštěním; v Android APK posílá příkazy přímo do Termuxu se zvoleným shellem z `C08`.
- [x] **OK — W10 — 3D prostředí**: Přepínač prostorového 3D ovládání myší (`Přináší ovládání myší` ↔ `Statický HUD`), řídí parallax HUD i 3D kamery.
- [x] **OK — W11 — Hlasové ovládání**: Spouští a zastavuje `Web Speech API` (`cs-CZ`) s okamžitou zpětnou vazbou ve stavovém toastu i HUD liště a směrováním na Termux/chat.

## Tlačítka (`B01`–`B22`)

- [x] **OK — B01 — Přehled**: Opraveno — obnoví všechny zavřené panely přehledu (`W01`–`W11`), zruší případný detailní zoom i otevřený šuplík a vrátí hlavní přehled dashboardu.
- [x] **OK — B02 — Projekty (horní lišta)**: Otevře editor projektových souborů přímo v `W07` a zvýrazní pracovní panel.
- [x] **OK — B03 — Agenti (horní lišta)**: Opraveno — zavře případný překryv, otevře a vizuálně zvýrazní (`.panel-targeted`) panel `W06`.
- [x] **OK — B04 — Terminál (horní lišta)**: Opraveno — otevře a zvýrazní `W09` a ihned zaměří vstup příkazů `#C19`.
- [x] **OK — B05 — Nastavení (horní lišta)**: Otevře modální dialog Nastavení VR 3D / Stereo / Android APK (`cz.insanebadpc.vega2`) s funkčním zavíráním.
- [x] **OK — B06 — Nová relace (+)**: Vytvoří novou pracovní relaci pro aktuálního agenta, uloží ji do seznamu relací a navýší čítač v `B07`.
- [x] **OK — B07 — Aktivní agent**: Opraveno — aktivuje výchozího agenta, přepne `W07` do chatu, zaměří vstup `#C07`, zabliká `W01` a zobrazí potvrzovací hlášku.
- [x] **OK — B08 — Kilo Code**: Přepne aktivního agenta na `Kilo Code` (`W01`, `W05`, `W06`); v Android APK spouští CLI `kilocode` přes `TermuxBridge`.
- [x] **OK — B09 — Antigravity**: Přepne aktivního agenta na `Antigravity` (`W01`, `W05`, `W06`); v Android APK spouští CLI `antigravity` přes `TermuxBridge`.
- [x] **OK — B10 — Freebuff CLI**: Přepne aktivního agenta na `Freebuff CLI` (`W01`, `W05`, `W06`); v Android APK spouští CLI `freebuff` přes `TermuxBridge`.
- [x] **OK — B11 — Historie sessions**: Opraveno — otevírá neuseknutý interní překryv historie relací uvnitř `W06` s počtem relací, přepnutím relace a zavřením.
- [x] **OK — B12 — Nástroje**: Opraveno (odstraněn duplicitní popisek `CLI CLI` u `B10`) — rozbalí nástroje včetně úpravy `Termux projekt (cwd)` a CLI příkazů pro `B08`–`B10`.
- [x] **OK — B13 — Git**: Otevře Git přehled změn s funkčními akcemi `Commit snapshot` a `Reset změn` (v APK přes `git add/commit` a `git checkout -- .` v Termuxu).
- [x] **OK — B14 — Soubory**: Otevře živý editor kódu s vytvářením souborů, vracením změn i tlačítkem `Složka (APK / Disk)` pro synchronizaci reálné složky.
- [x] **OK — B15 — Terminál (kontext)**: Opraveno — z kontextu chatu zvýrazní `W09` a ihned zaměří terminálový vstup `#C19`.
- [x] **OK — B16 — Odeslat zprávu**: Odešle zprávu z `#C07` a vypíše odpověď aktivního agenta (ve web preview sandbox odpověď / patch, v Android APK reálný výstup CLI agenta z Termuxu).
- [x] **OK — B17 — Projekty (spodní lišta)**: Přepíná editor souborů projektu v `W07` a zvýrazní aktivní kartu spodního doku.
- [x] **OK — B18 — Agenti (spodní lišta)**: Opraveno — přepne spodní dok na `Agenti` a vizuálně zacílí panel `W06`.
- [x] **OK — B19 — Chat (spodní lišta)**: Opraveno — zavře případný šuplík, přepne `W07` na chat a ihned zaměří vstup `#C07`.
- [x] **OK — B20 — Diffy (spodní lišta)**: Opraveno — znovu otevře (pokud byl zavřený) a vizuálně zvýrazní panel `W08` (`CODE DIFF`).
- [x] **OK — B21 — Terminál (spodní lišta)**: Opraveno — synchronně i asynchronně zaměří `#C19` a vizuálně zvýrazní `W09`.
- [x] **OK — B22 — Nastavení VR**: Otevře a zavře modální dialog Nastavení VR 3D (Stereo `L|R`, IPD, FOV, 3D myš, gyroskop, WebXR, ruce, APK build).

## Ovládací prvky (`C01`–`C16`)

- [x] **OK — C01 — Online / stav připojení**: Živě reaguje na události `online` / `offline` (`Online · Připraven` ↔ `Offline · Lokální režim`) a po kliknutí vypíše detail připojení.
- [x] **OK — C02 — Wi-Fi stav**: Po kliknutí zobrazí aktuální stav síťového připojení (typ sítě / RTT na webu, Android `ConnectivityManager` + RAM + baterie v APK).
- [x] **OK — C03 — Monitor / displej**: Opraveno — vypíše reálné rozlišení připojeného displeje (`1440×810` na webu / Android `DisplayMetrics` v APK) a přepne do 3D zobrazení scény s možností návratu.
- [x] **OK — C04 — Síla signálu**: Po kliknutí zobrazí latenci a diagnostiku signálu / transportu sítě.
- [x] **OK — C05 — Výběr streamu**: Přepíná mezi kanály `Hlavní stream` → `Agent logy` → `Build výstup` → `Hlavní stream` a mění obsah panelu `W07`.
- [x] **OK — C06 — Hlasový vstup / mikrofon**: Opraveno (stabilizován 3D náklon při najetí na interaktivní prvky, doplněna zpětná vazba při zastavení) — spolehlivě aktivuje a zastavuje `Web Speech API` ze vstupní lišty `W07`.
- [x] **OK — C07 — Textové vstupní pole**: Přijímá text příkazu / zprávy, reaguje na `Enter`, podporuje prefix `!` pro přímý Termux příkaz i virtuální klávesnici.
- [x] **OK — C08 — Shell / Bash výběr**: Přepíná shell `Bash` → `Zsh` → `Sh` → `Bash`, zapisuje změnu do terminálu a v Android APK předává zvolený shell (`bash`/`zsh`/`sh`) do `TermuxBridge.runCommand`.
- [x] **OK — C09 — Čas a datum**: Zobrazuje živý lokální čas a datum (`cs-CZ`) s periodickou aktualizací.
- [x] **OK — C10 — Počasí / teplota**: Načítá živou teplotu pro Milovice z Open-Meteo API a kliknutím přepíná jednotky `°C` ↔ `°F`.
- [x] **OK — C11 — Zavřít okno W01**: Zavře panel `W01` (s možností znovu otevřít přes `B01` nebo lištu zavřených panelů).
- [x] **OK — C12 — Zavřít okno W02**: Zavře panel `W02`.
- [x] **OK — C13 — Zavřít okno W03**: Zavře panel `W03`.
- [x] **OK — C14 — Zavřít okno W04**: Zavře panel `W04`.
- [x] **OK — C15 — Zavřít okno W05**: Zavře panel `W05`.
- [x] **OK — C16 — Zavřít okno W08**: Zavře panel `W08`.
