# Vega2 — AI Agent Cockpit VR

Android aplikace (Capacitor + React) a webový kokpit pro práci s AI agenty: hlasový
asistent **Vega**, terminál přes Termux, git diff, správa sessions, paměť se skilly
a stereoskopický režim pro telefon vložený do VR boxu.

| | |
|---|---|
| **Název** | Vega2 |
| **Android balíček** | `cz.insanebadpc.vega2` |
| **Verze** | 2.0.0 (`versionCode` 200000 + build number v CI) |
| **Platformy** | Android 7.0+ (minSdk 24), web (Vite), Termux bridge |
| **Stack** | React 19, TypeScript, Vite 6, Tailwind 4, three.js, Firebase, Express (`server.ts`), Capacitor 8 |
| **Repozitář** | `InsaneBadPC/Vega2` |

---

## Co je v 2.0 nového

Vega2 nevznikla přejmenováním — zdrojový kód prošel auditem a cílenými opravami.
Kompletní nálezy jsou v [`docs/AUDIT-*.md`](docs), tady je souhrn toho, co se změnilo:

### Rebrand (kompletní, ne jen titulek)
- aplikace `Vega AI Agent VR` → **Vega2**, balíček `ai.insane.agentvr` → **`cz.insanebadpc.vega2`**,
- Java balíčky přesunuty na `cz/insanebadpc/vega2`, `namespace` i `applicationId` sjednoceny,
- nová ikona: vlastní vektorová značka (V-krystal + dvojitá orbita + sparkle + kometa)
  v adaptivní variantě (`foreground` / `background` / `monochrome`), legacy mipmapách
  48–192 px, splash screen pro portrait i landscape a web faviconě,
- generátor ikony je v repu: `python tools/icon/make_icon.py .` (Pillow, 4× supersampling).

### Stereoskopické VR pro VR box (největší technická změna)
Původní stereo bylo „dvě zkopírované DOM půlky + `StereoEffect` z three.js“, což do
čoček posílá obraz bez optické korekce. Nově:

- **`src/vr/stereo.ts`** — vlastní `StereoLensRenderer`: dvě per-eye render targety,
  korektní off-axis projekce (bez toe-in, `focus = ∞`), a **GPU warp** (Brownowský
  model `k1`/`k2`), chromatická aberace a vignette v shaderu. `StereoEffect` už se
  nepoužívá.
- **FOV se odvozuje z čočky, ne z konstanty**: `vFov = 2·atan(tan(FOV_čočky/2) / a_půlky)`,
  takže obraz sedí na šířku i na výšku displeje a nemění se s aspectem.
- **Disparita HUD je fyzikální**: `dx = f_px · (IPD/2) / z_ui`, žádný odhad
  `(ipd − 64) · 1.35 px` a žádné `scale()` na textu (to dřív rozostřovalo písmo a
  rozbíjelo geometrii).
- **Interakce ve stereu funguje**: overlay měl `pointer-events: none`, takže tažení
  hlavou ani tap na kartu nebyly možné. Nyní `auto` + `touch-action`.
- **Landscape lock + wake lock** při vstupu do stereo režimu (`screen.orientation.lock`,
  `navigator.wakeLock`), s fallbackem: na výšku se zobrazí brána „Otoč telefon na šířku“
  místo nečitelného 180px sloupce.
- **Čitelnost**: karty ve stereo půlce mají min. 84/112 px výšky, text 11–13,5 px
  (dřív 8,5–9,5 px), neprůhledné pozadí a 1px tmavý divider místo svítícího pruhu.

### UI na telefonu
- **Bezpečné zóny**: `env(safe-area-inset-*)` v shellu, HUD, docku i modalech — dřív
  v celém CSS nebyl ani jeden výskyt, přitom `MainActivity` kreslí edge-to-edge.
- **Režim telefon na šířku (`is-landscape-phone`)**: 1440×810 se na 390 px výšky
  zmenšovalo na ~0,48× (text 5–6 px, tap targety 10–22 px). Nově se pod 1024×620 px
  kompozice překlopí (jeden sloupec, aktivní okno nahoře, hlavička na řádek) a kreslí
  se v reálných pixelech.
- **Dotykové cíle**: příkazová lišta, mikrofon, přepínač panelů a zavírací tlačítka
  mají ≥ 40 px (`@media (pointer: coarse)`).
- **Opravené mrtvé selektory**: portrait override cílil `.vega-input-row`, ale
  komponenta renderuje `.vega-command-bar` — doplněno.
- **Zoom povolen** ve viewport meta (`viewport-fit=cover`), aby šel malý text přiblížit.

### Build & release
- Plný Android projekt je **součástí repa** (dřív se v CI generoval přes `npx cap add
  android` a překrýval `sed`-patchy). Build je teď reprodukovatelný a lokálně spustitelný.
- Podpis se bere z `ANDROID_KEYSTORE_PATH` / `ANDROID_KEYSTORE_PASSWORD` /
  `ANDROID_KEY_ALIAS`; CI je plní z GitHub Secrets, takže OTA aktualizace drží stejný
  podpis napříč buildy.
- `.github/workflows/build-apk.yml`: typecheck → testy → build → `cap sync` → podepsané
  `assembleRelease` → `apksigner verify` → artefakt + GitHub Release
  `vega2-2.0.<run>.apk`.

---

## Rychlý start (vývoj)

```bash
npm ci
npm run dev        # Express backend + Vite middleware na http://localhost:3000
npm run build      # produkční web bundle do dist/public
npm run lint       # tsc --noEmit
npx tsx --test $(find src -name "*.test.ts")   # unit testy
```

## Android APK

```bash
npm run build
npx cap sync android
cd android && ./gradlew assembleDebug      # debug (bez podpisu)
cd android && ./gradlew assembleRelease    # release (vyžaduje keystore)
```

Release podpis lokálně:

```bash
export ANDROID_KEYSTORE_PATH="$HOME/.android/release.keystore"
export ANDROID_KEYSTORE_PASSWORD="…"
export ANDROID_KEY_ALIAS="vega2"
```

CI používá secrets `ANDROID_KEYSTORE_BASE64`, `ANDROID_KEYSTORE_PASSWORD`,
`ANDROID_KEY_ALIAS`. Bez nich se build záměrně zastaví — nepodepsané APK by rozbilo
aktualizace u uživatelů.

## VR box — jak to nastavit

1. V aplikaci otevři **Nastavení → VR & Stereo** a vyber profil čočky (`VR Box 2.0`,
   `Cardboard v2`, `Destek V5`) — profil určuje FOV a koeficienty warpingu.
2. Nastav **IPD** (54–74 mm, výchozí 64) podle své mezizornicové vzdálenosti.
3. Vstup do **Stereo VR (L|R)** — aplikace zamkne orientaci na šířku, zapne wake lock
   a zobrazí dva obrazy s optickou korekcí.
4. Kalibrace: zapni mřížku (`showCalibrationGrid`), posuvníky `offsetX/offsetY` srovnej
   optické středy na střed čoček, pak teprve řeš IPD (to mění jen projekci).
5. Telefon vlož do boxu **na šířku**, střed obrazovky = střed nosu.

## Architektura

```
src/
  pages/Home.tsx             kokpit, 49 UI ID (W/B/C), režimy hud | desk | stereo | scene3d
  components/VrCockpitCanvas.tsx   3D scéna (GLB), gyroskop, gaze, WebXR
  components/VrDeskWorkspace.tsx   „VR stůl" (DOM)
  vr/stereo.ts              stereo matematika + StereoLensRenderer (GPU warp)
  lib/                      agent OS, nástroje, Termux bridge, paměť, security
  memory/                   long-term paměť, SQLite index, skilly, MCP server
  hooks/useVegaAssistant.ts hlasový asistent (Web Speech + LLM)
server.ts                   Express API (auth, rate limit, SSRF guard, fetch proxy)
android/                    plný Capacitor projekt, balíček cz.insanebadpc.vega2
tools/icon/make_icon.py     reprodukovatelný generátor ikon
docs/AUDIT-*.md             audity: backend, jádro, UI, VR
```

## Známé limity

- WebGL scéna má 109 meshů / 27 materiálů — bez merge by materiálů je to ~218 draw
  callů na snímek ve stereu (viz `docs/AUDIT-vr.md`, sekce Výkon).
- Gyroskop používá `deviceorientation` (relativní k magnetometru) — dlouhé sessions
  mohou driftovat; řešení (`deviceorientationabsolute` + fúze) je v auditu popsané.
- Backend (`server.ts`) běží primárně na telefonu/desktopu; cloud deployment vyžaduje
  nastavit `ASSISTANT_BACKEND_URL` a povolit CORS pro svou doménu.
