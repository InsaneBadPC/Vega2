# Systémový Todo List — Vega2

Ověření, doplnění a otestování všech 10 systémových oblastí + stereoskopického VR Boxu, gyroskopu a zakřiveného UI:
- `[x] OK` implementováno a ověřeno reálným testem (23 unit testů + Chromium E2E + nativní APK kontrakt)

---

- [x] **OK — 1. Propojení s Termuxem (`RUN_COMMAND` + `TermuxBridgePlugin`)**: Opraveno spouštění na Android 8+ přes `startForegroundService`, přidána diagnostika Termux spojení (`Otestovat Termux`), ověřeno v unit testech (`src/lib/termux.test.ts`) a v `W09` + `W07` Termux režimu.
- [x] **OK — 2. Systém připojení AI CLI agentů (`B08`–`B10`)**: Konfigurace binárek a šablon `{prompt}` + `cwd`, živá kontrola dostupnosti CLI nástrojů (`probeAgentCliBinaries`) v `B12` (`Ověřit CLI připojení`) a barevné stavové odznaky v `W06`.
- [x] **OK — 3. Systém spolupráce více agentů na jednom úkolu (Multi-Agent)**: Implementován 3-fázový pipeline (`Antigravity` Plán → `Kilo Code` Kód/Diff → `Freebuff CLI` Review/Test) s předáváním kontextu (`Tým 3×` v `W07`, ověřeno 4 unit testy v `src/lib/multiAgent.test.ts` i E2E v Chromiu).
- [x] **OK — 4. Grafické zobrazení práce agentů (`W05 — Tok práce agentů`)**: Živý interaktivní SVG graf (`AgentWorkflowGraph.tsx`) s uzly `Antigravity` (`09 PLÁN`), `Kilo Code` (`08 KÓD`), `Freebuff CLI` (`10 TEST`), `ORCH` a `DIFF`, animovaným přenosem dat a klikací inspekcí.
- [x] **OK — 5. Stav baterie, signál, rychlost sítě, CPU a RAM**: Nativní čtení z Android `BatteryManager`, `ConnectivityManager` (`downlink`/`uplink` Mb/s, síla signálu), `/proc/stat` CPU a `ActivityManager` RAM + prohlížečové Web Battery / Network Info API; živé zobrazení v horní telemetrii (`100%`, `↓ Mb/s · CPU % · RAM %`) i v `W04`.
- [x] **OK — 6. Správce souborů (`B14 — Soubory`)**: Vyhledávání/filtr, vytváření, úpravy se živým unified diffem v `W08`, vracení změn, mazání a synchronizace reálné složky (`Složka (APK / Disk)`).
- [x] **OK — 7. Klávesnice (`C17` virtuální VR klávesnice + fyzická)**: Přepínání cíle (`Chat` / `Termux` / `Terminál`), psaní znaků, `⇧` Shift, `⌫` Backspace, `␣` Mezerník, `↵` Odeslat a zavření bez překryvu.
- [x] **OK — 8. Hlasové ovládání a zadávání (`W11` & `C06`)**: Web Speech API (`cs-CZ`), diktování do chatu i Termuxu, hlasové příkazy včetně spuštění spolupráce více agentů (`spusť tým agentů`).
- [x] **OK — 9. Automatická aktualizace APK z GitHub Releases (OTA Auto-Update)**: Modul `src/lib/apkUpdater.ts` (4 unit testy) + kontrola při startu APK, porovnání verzí/buildů, stažení a nativní instalace APK přes Android `DownloadManager` + `FileProvider` (`TermuxBridgePlugin.java`, `file_paths.xml`).
- [x] **OK — 10. Automatické sestavení APK na GitHubu při každém `push`**: Připraven `capacitor.config.ts` a GitHub Actions workflow `.github/workflows/build-apk.yml` (unit testy + `tsc` lint + Vite build s `VITE_GITHUB_REPO` + Capacitor Android sync + Gradle APK build + publikace GitHub Release s `.apk` při každém `push`).
- [x] **OK — 11. Stereoskopický VR Box (`L|R`), gyroskop telefonu a zakřivené UI do oblouku**:
  - **Stereo VR Box (`L|R`)**: Plnohodnotné side-by-side rozdělení přes Three.js `StereoEffect` s nastavitelným IPD (`54–74 mm`) a 2 přepínatelnými režimy: `3D Model L|R` (reálný zakřivený 3D model `vr_cockpit.glb` + hands-free pohledové zaměření Gaze Dwell 1,2 s) a `Živé UI L|R` (živé stereoskopické zakřivené karty pro levé i pravé oko s binokulární paralaxou).
  - **Gyroskop telefonu**: Quaternion `DeviceOrientationControls` (`src/lib/vrGyro.ts`, 4 unit testy) s korekcí landscape VR Box orientace (`90°`/`-90°`) bez gimbal locku, kalibrací středu (`Kalibrovat střed`), ovládáním 3D kamery (yaw/pitch/roll) i natáčením/posunem zakřiveného HTML kokpitu.
  - **Zakřivené UI do oblouku**: Skutečný 3D válcový oblouk řízený proměnnou `--hud-curve` (výchozí `78 %`, nastavitelné `0–100 %` v Nastavení VR) pro levé, střední i pravé panely + originální zakřivený 3D model `vr_cockpit.glb`.
