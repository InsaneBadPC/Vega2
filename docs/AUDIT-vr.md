# Vega2 — audit stereoskopického VR zobrazení a čitelnosti UI

**Datum:** 2026-11-28 · **Rozsah:** `_src/src/components/VrCockpitCanvas.tsx`, `VrDeskWorkspace.tsx`, `VrOverlaysAndModals.tsx`, `HandTrackerOverlay.tsx`, `_src/src/lib/vrGyro.ts`, `holoGlobeMotion.ts`, `powerFeatures.ts`, `appSettings.ts`, `agentOs.ts`, `_src/src/pages/Home.tsx`, `_src/src/index.css`, `android/AndroidManifest.xml`, `capacitor.config.json`.

**Metoda:** statická analýza kódu + výpočty projekce. Chování `StereoEffect` a `StereoCamera` je ověřené ve zdroji three r187, optické požadavky v dokumentaci Google Cardboard pro výrobce viewerů (Brownův model, pincushion čočky).

**Předpoklady výpočtů (pokud není u konkrétního bodu uvedeno jinak):** CSS viewport na šířku 800 × 360 px (typický 1080 × 2400 px telefon @ DPR 2,75), horizontální FOV čočky 90° na oko, IPD 64 mm. Všechny vzorce jsou uvedené, takže pro jiné zařízení se hodnoty přepočítají.

---

## Jak je stereo dnes implementováno

Aplikace má **dvě zcela nezávislé stereo vrstvy**, které se potkávají jen na obrazovce, ale nesdílejí ani kameru, ani projekci, ani kalibraci:

| Vrstva | Technologie | Kdo řídí stereo | Soubor |
|---|---|---|---|
| 3D kokpit (GLB) | WebGL / three.js + `StereoEffect` | scissor + viewport na půlky, `StereoCamera` | `VrCockpitCanvas.tsx` |
| HUD / 6 oken | DOM + CSS grid `1fr 1fr` | ruční translate/scale každé půlky | `Home.tsx` + `index.css` |

### 1) WebGL část (`VrCockpitCanvas.tsx`)

- Renderer: `antialias` jen když není softwarový GL, `ACESFilmicToneMapping`, expozice 1,04, sRGB výstup, `setPixelRatio(min(dpr, 2))`, `shadowMap.enabled = true`, ale **žádný mesh nemá `castShadow`** (`VrCockpitCanvas.tsx:980-981`), takže shadow mapy se nikdy nepočítají.
- Kamera: `PerspectiveCamera(vrFov, w/h, 0.05, 180)`, pozice `(0, 1.54, 1.15)` (`:630-636`).
- Stereo: `new StereoEffect(renderer)`, `setEyeSeparation(ipdMm / 1000)`, `setSize(w, h)` (`:622-625`). V `three` r187 je `StereoEffect` pouze:
  1. `renderer.clear()`,
  2. `setScissor(0, 0, w/2, h)` + `setViewport(0, 0, w/2, h)` → render `cameraL`,
  3. `setScissor(w/2, 0, w/2, h)` + `setViewport(w/2, 0, w/2, h)` → render `cameraR`,
  4. `setScissorTest(false)`.
  **Žádný post-processing, žádná warp pasáž, žádná korekce čoček.**
- Per-eye projekce: `StereoCamera.update()` používá off-axis frustum (Paul Bourke) s `eyeSepHalf = eyeSep/2` a `eyeSepOnProjection = eyeSepHalf * near / focus`; eye kamery dědí `camera.matrixWorld` a posouvají se ±`eyeSep/2` po lokální X. `camera.focus` se v celém projektu **nikde nenastavuje**, takže platí výchozí `focus = 10 m`.
- Stereo FOV: `targetFov = min(88, vrFov + 14)`, plynule dampované 7 s⁻¹ (`:1257-1260`); kamera se ve stereu posouvá na `baseZ = 2.28` (`:1307`), kokpit je tedy 3,1–3,6 m daleko.
- Vykreslení: `stereoEffect.render(scene, camera)` (`:1428`), jinak mono větev se `setScissorTest(false)` a plným viewportem (`:1431-1433`).

### 2) DOM část (`Home.tsx` + `index.css`)

- `.stereo-overlay` je `position:absolute; inset:0; display:grid; grid-template-columns:1fr 1fr; pointer-events:none` (`index.css:3160-3167`), nad canvasem (`z-index:15`).
- Pro každé oko se volá `computeStereoEyeCalibrationTransform(eye, ipdMm, lensProfile, stereoCalibration)` (`Home.tsx:3506-3511`, implementace `powerFeatures.ts:120-152`). Výsledkem je:
  - `totalOffsetX = (ipdMm − 64) * 1.35 * eyeSign + lensOffsetXPx * eyeSign`,
  - `totalOffsetY`, `effectiveScale = barrelScale * barrelZoomPct/100`, `uiScaleFactor`, `holoDepthFactor`, `borderRadiusPct`, `vignetteStrength`, `chromaticPx`.
- Na půlku se aplikuje `transform: translate3d(offset) scale(effectiveScale)`, `border-radius`, `overflow:hidden`, inset `box-shadow` (vignette) a `text-shadow` s ±1,2–1,8 px RGB posunem jako „chromatická aberace" (`Home.tsx:3524-3539`).
- Obsah (`Home.tsx:3615-3617`): `.stereo-live-eye-viewport` (inset 56/10/38 px) → `.stereo-world-canvas` (96 %, max 720 px) → 2 řady × 3 karty W01…W09 s pevnými `min-height` 112 px a 158 px (`index.css:7410-7434`).
- Pohyb HUD: `mapHeadPoseToHudTransform()` (`vrGyro.ts:105-121`) dává `panXPx = −yaw * 220 * scale`, `panYPx = pitch * 125 * scale`, plus `stereoLookOffset` (4,5 px/°) a `ipdParallaxPx = ((ipdMm − 64) * 0.45 + 7) * eyeSign` (`Home.tsx:3512-3515`).
- V každém oku je navíc `stereo-eye-meta` („L OKO · IPD · UI · Pohled") a reticle s dwell ringem (`Home.tsx:3717+`).

### 3) Gyroskop (`vrGyro.ts`)

- `deviceorientation` → kvaternion podle W3C/`DeviceOrientationControls` (`euler.set(beta, alpha, −gamma, "YXZ")`, `× q1` = −90° X, `× q0` = −screenAngle) (`:62-77`) → Euler `YXZ` → `yaw = −y`, `pitch = x`, `roll = z` (`:79-100`).
- První vzorek uloží `zeroYaw/zeroPitch`; další se odečítají v Eulerových úhlech a clampují na ±1,35 rad (77°), ±0,75 rad (43°), roll ±0,45 rad (26°).
- Callback do Reactu je throttlovaný na 36 ms (≈28 Hz), kamera pak dampuje 6,5 s⁻¹ (`VrCockpitCanvas.tsx:1192-1206`, `:1259`).
- iOS permission je řešená správně: `DeviceOrientationEvent.requestPermission()` z uživatelského gesta (`vrGyro.ts:143+`).

### 4) Interakce

- Gaze: raycast na NDC `(0,0)` každých 65 ms, dwell 1,2 s, práh progresu 0,04 (`:1329-1360`).
- Pointer: přepočet na půlku `eyeX = relX >= 0.5 ? (relX−0.5)*2 : relX*2` a raycast **mono** kamerou (`:1104-1106`).
- Ruce: `HandTrackerOverlay` (MediaPipe HandLandmarker, 640×480) dává normalizované `x,y` vůči **celé obrazovce**; `Home` z nich dělá `document.elementFromPoint(x*innerWidth, y*innerHeight)` (`Home.tsx:2930-2955`, `:2968-2975`).

### 5) Kde jsou nastavení

- `appSettings.ts` **žádné VR nastavení neobsahuje** — nejsou tam IPD, FOV ani stereo. VR prefs jsou v `Home.tsx` pod klíčem `insane-vr-prefs-v2` (`Home.tsx:205`, `:608-624`) a optika v `powerFeatures.ts:12-78`.
- Profily čoček (`powerFeatures.ts:23-56`): `none`, `vr-box-2` (scale 0,94; radius 18 %; CA 1,2 px; vignette 0,45), `cardboard-v2` (0,90; 24 %; 1,8 px; 0,58), `destek-v5` (0,95; 14 %; 0,9 px; 0,35).
- Důsledek: VR nastavení neprochází `normalizeAppSettings`, nejsou v exportu/backupu a `ipdMm`/`vrFov` se z localStorage načítají **bez clampu** (`Home.tsx:643-646`).

### 6) Režimy a okolní komponenty

- `stereoContentMode` = `live-hud` (výchozí, 6 DOM karet) nebo `3d-model` (GLB kokpit + gaze). `enterStereoVrBox()` vždy resetuje na `live-hud` (`Home.tsx:750-762`).
- `VrDeskWorkspace.tsx` je čistě DOM/CSS „stůl" bez WebGL a **bez stereo varianty**; přepínač `onSwitchView("stereo")` pouze opouští stůl.
- `holoGlobeMotion.ts` jsou framer-motion keyframes pro 2D glóbus ve stolu — se stereem nesouvisí (jediný import je `VrDeskWorkspace.tsx`).
- `agentOs.ts` stereem nedotčen (žádný výskyt `stereo`, `fov`, `ipd`, `gyro`; 974 řádků).
- WebXR je volitelný (`enterWebXr`), ale `optionalFeatures` neobsahuje `dom-overlay` (`VrCockpitCanvas.tsx:535-537`), takže v immersive režimu HUD zmizí.

### Co je naopak správně

- Dělení na půlky přes `setScissor`/`setViewport` je správné a `WebGLRenderer` sám násobí souřadnice `pixelRatio` — půlky tedy sedí na device pixely.
- Per-eye aspect `0.5 * (w/h)` je správně (three `StereoCamera.aspect = 0.5`).
- `setEyeSeparation(ipdMm / 1000)` je správně v metrech a `StereoCamera` dělí dvěma.
- Kvaternionový převod `alpha/beta/gamma` + screen angle odpovídá referenčnímu `DeviceOrientationControls`.
- iOS permission, gaze dwell, `renderer.compile()`, `THREE.Cache`, disposal geometrií/materiálů a `visibilitychange`-safe delta clamp jsou v pořádku.

---

## Geometrické a optické chyby

| ID | Závažnost | Soubor:řádek | Problém | Oprava (konkrétní vzorec / hodnota) |
|---|---|---|---|---|
| G-01 | **Blokující** | `VrCockpitCanvas.tsx:1428` + three `StereoEffect` | 3D scéna jde do čoček **bez pre-distortion**. `StereoEffect` umí jen dva scissor viewporty. Čočky mobilních VR boxů mívají pincushion zkreslení, takže se rovné hrany kokpitu v headsetu prohnou a barvy se rozjedou. | Per-eye `WebGLRenderTarget` + fullscreen warp: `vec2 d = uv*2.0-1.0; float r2 = dot(d,d); vec2 suv = 0.5 + 0.5*d*(1.0 + k1*r2 + k2*r2*r2);` s `k1 ≈ 0.34`, `k2 ≈ 0.08` (kalibrovat na mřížce), render s FOV ×1,20–1,25, aby warp měl odkud brát. |
| G-02 | **Blokující** | `Home.tsx:3524-3539`, `index.css:5259-5268` | „Korekce čoček" je pouze afinní `scale()` + `border-radius` + inset shadow. Afinní transformace **nemění radiální zkreslení** — rovné čáry zůstanou rovné, jen se zmenší. `scale < 1` navíc odhalí okraje půlky (černý rám) a posune i vignette masku. | Zrušit `transform` na půlce; škálovat obsah (font/layout), masku nechat pevně 50 %. Veškerou optiku řešit v G-01, ne v CSS. |
| G-03 | **Vysoká** | `VrCockpitCanvas.tsx:1215`, `:1257` | `vFov` ve stereu je `min(88, vrFov + 14)` bez vazby na aspect půlky. `hFov = 2·atan(tan(vFov/2)·a_half)`: při 800×360 je `a=1,11` → **81,9°**; při 640×360 (16:9 stage) je `a=0,89` → **69,6°**; na výšku 360×800 je `a=0,225` → **19,9°**. | `vFov = 2·atan(tan(FOV_lens/2) / a_half)`, clamp 60–110°. Pro `FOV_lens = 90°` a `a=1,11` vychází 84,0°; pro `a=0,89` 96,7°. FOV labelovat jako **vertikální** a zobrazit i vypočtený horizontální. |
| G-04 | **Vysoká** | `Home.tsx:714`, `AndroidManifest.xml:26`, `capacitor.config.json` | Žádný zámek orientace ani „gate". Stereo overlay je vždy 2 sloupce, takže na výšku vznikne půlka 180×800 px. V manifestu není `android:screenOrientation`, `@capacitor/screen-orientation` není v závislostech. | Při vstupu do sterea `screen.orientation.lock('landscape')` (Capacitor plugin), při odchodu unlock; pokud lock selže, zobrazit blokující hlášení „otoč telefon na šířku". `configChanges` už `orientation` řeší, takže WebView se nerecreatuje. |
| G-05 | **Vysoká** | three `StereoCamera`, `VrCockpitCanvas.tsx` (nikde `camera.focus`) | `focus` zůstává 10 m → konvergenční plána 10 m. Off-axis posun `eyeSepOnProjection = eyeSep/2 · near/focus` sníží disparitu kokpitu na 3,1 m z 1,18° na 0,82° (**−31 %**), takže kokpit vychází ~4,5 m místo 3,1 m. | Pro geometrickou správnost `focus = ∞` (paralelní kamery, `eyeSepOnProjection = 0`) a kompenzovat optikou (G-03/G-06). Pokud FOV sladit nelze: `setEyeSeparation((ipdMm/1000) / M)`, kde `M = tan(FOV_lens/2) / tan(hFov/2)`. |
| G-06 | **Vysoká** | `Home.tsx:3512` vs `VrCockpitCanvas.tsx:1255` | IPD vstupuje **dvakrát a nekompatibilně**: 3D dostane `ipd/1000 m`, DOM dostane `(ipd−64)·1,35 px` + konstantu 7 px. Uživatel, který si „srovná" HUD posuvníkem IPD, tím rozbije 3D geometrii. | Jeden model. Pro HUD ve vzdálenosti `z_ui`: `dx_px = f_px · (IPD/2) / z_ui`, `f_px = (halfW/2)/tan(hFov/2)`. Pro `halfW=400`, `hFov=81,9°`, `z_ui=2,5 m`, IPD 64 mm → `f_px=230,4`, `dx=±2,95 px` (celkem 5,9 px), ne 14 px. |
| G-07 | **Vysoká** | `index.css:3164`, `:7407`, `Home.tsx:3477-3501` | `.stereo-overlay` má `pointer-events: none` a žádné dítě nemá `auto`. `onPointerDown/Move/Up` na overlayi tedy **nikdy nejsou cílem** — tažení hlavou/prstem ani klik na kartu ve stereu nefunguje. V `live-hud` režimu není interaktivní ani canvas (`interactive3d=false`). | `pointer-events: auto` na overlay a dětí; hit-test překlopit podle poloviny (`relX < 0.5`), ne podle celé obrazovky. Dopsat test, který ověří drag i klik v obou půlkách. |
| G-08 | **Vysoká** | `Home.tsx:3436`, `:3465`, `:3771+` | Všechna mono chrome je **jeden element přes celou šířku**: hand cursor (`position:fixed`), model-loading pill, plovoucí VR lišta, toasty. V headsetu je vidí obě oči na různých místech → rozseknuté dividerem, binokulární rivalita. | Každý prvek renderovat per-eye (dva elementy s offsetem) nebo přesunout do HUD textury (sekce Návrh architektury — `HudRasterizer`). Plovoucí lištu ve stereu zdvojit jako dvě zrcadlové poloviny. |
| G-09 | **Vysoká** | `index.css:7410-7434`, `:7445` | 6 oken v půlce 400 px: karta ~**100 px** šířky, text 9,5 px → ~**9–11 znaků na řádek**. `min-height` 112 + 158 px + gap 12 + padding 20 = **302 px**, ale viewport má `H − 94` = **266 px** při H=360 → obsah přeteče o 36 px a `overflow:hidden` ořízne horní i dolní řadu. | Všechny výšky `clamp()`/`vh`, žádné fixní px. Ve stereu 1–2 karty na půlku (ne 3), šířka ≥ 200 px, nebo plná šířka půlky pro jednu kartu. |
| G-10 | **Vysoká** | `vrGyro.ts:79-100` | Recentering odečítá **Eulerovy úhly** (`rawYaw − zeroYaw`) místo kvaternionu. Při náklonu hlavy/rollu se yaw a pitch rozjíždějí (Eulerova algebra není aditivní). Clamp ±77°/±43° navíc vytváří tvrdý doraz. | `q_rel = q_zero.clone().invert().multiply(q_now)`, potom `new Euler().setFromQuaternion(q_rel, "YXZ")`. Clamp řešit až na úrovni aplikace (soft limit), ne v geometrii. |
| G-11 | **Vysoká** | `VrCockpitCanvas.tsx:1259` | Damping `λ = 6,5 s⁻¹` znamená `τ = 1/λ = 154 ms`; 95 % kroku za 460 ms. Motion-to-photon cíl pro pohodlné VR je < 20 ms. Zpoždění světa za hlavou je nejčastější příčina nevolnosti. | Pro gyro použít **přímo** pose bez dampu (nebo filtr 5–10 ms); damp nechat jen pro pointer/zoom. Případně slew-limit 720 °/s. |
| G-12 | Střední | `vrGyro.ts:131-140`, `VrCockpitCanvas.tsx:1192` | `alpha` z `deviceorientation` je na Androidu relativní k magnetometru a **driftuje**; chybí `deviceorientationabsolute` i `AbsoluteOrientationSensor` a fúze s gyroskopem. | Preferovat `deviceorientationabsolute`; jinak `AbsoluteOrientationSensor({frequency:60})` s complementary filtrem (gyro na krátké, magnetometr na dlouhé časy). Přidat indikaci driftu a rychlé re-centrování. |
| G-13 | Střední | `vrGyro.ts:79-100`, `:131-140` | `zeroYaw/zeroPitch` se zachytí při první vzorku. Po otočení telefonu na šířku (`screen.orientation.angle` 0 → 90) zůstane kalibrace z portraitu → skok ~90°. | Na `screen.orientation.change` (a `orientationchange`) resetovat `calibrated = false` a znovu zachytit střed; případně kompenzovat rozdílem úhlů. |
| G-14 | Střední | `VrCockpitCanvas.tsx:1309-1325` | Head yaw se mapuje na **translaci** kamery (`position.x = yaw * 0.68`, až ±0,65 m) a `lookAt`, ne na rotaci. Vzniká orbit, jehož stereo disparita neodpovídá rotaci hlavy. | Pro sezení rotovat in-place: `camera.quaternion.copy(poseQuat)`; translaci použít jen pro pointer/zoom. |
| G-15 | Střední | `VrCockpitCanvas.tsx:614` | `setPixelRatio(min(dpr, 2))`. Na 1080p telefonu s DPR 2,75 je buffer 1746 px vs 2400 fyzických; na oko 873 vs 1200 → **−27 %** lineárního rozlišení. Text v DOM je ostrý, WebGL ne. | Ve stereu `min(dpr, 3)` nebo per-eye RT v nativním rozlišení (`screen.width/2`), případně dynamický resolution scale s cílem 60 fps. |
| G-16 | Střední | `Home.tsx:643-646` | `ipdMm` a `vrFov` z `localStorage` jdou bez clampu (slider 54–74 / 50–95). Poškozená hodnota → `NaN` v projekci nebo nesmyslný eyeSep. `stereoCalibration` se clampuje, tyto ne. | `normalizeVrPrefs()` s `clamp` na 54–74 / 50–95 / 0–100 už při načtení i v setteru; validovat i `lensProfile`. |
| G-17 | Střední | `Home.tsx:3526`, `powerFeatures.ts:136`, `Home.tsx:3534-3537` | `scale(0,738–1,015)` na textu → non-integer resampling, rozostření. `text-shadow` s ±1,2–1,8 px RGB posunem jako „chromatická aberace" text zdvojuje a zhoršuje čitelnost. | Škálovat layoutem/font-size, ne `transform`. CA řešit jen v optickém passu (G-01), ne na textu. |
| G-18 | Střední | `VrCockpitCanvas.tsx:535-537` | WebXR `requestSession("immersive-vr", {optionalFeatures:["local-floor","bounded-floor","hand-tracking"]})` bez `dom-overlay` → v immersive režimu HUD úplně zmizí. | Přidat `dom-overlay` a `domOverlay: { root: stageEl }`, nebo HUD vykreslovat do textury (sekce Návrh architektury). |
| G-19 | Střední | `Home.tsx:662`, `:3388` | `setGyroPose` 28×/s re-rendruje celou `Home` (6 081 řádků) a s ní celý stereo HUD. To je hlavní zdroj janku při pohybu hlavou. | Pose držet v `ref` a psát do CSS proměnných (`--pan-x`, `--pan-y`) nebo `useSyncExternalStore`; React aktualizovat jen při změně stavů, ne každý vzorek. |
| G-20 | Nízká | `index.css:3169-3183` | Svítící 2px divider s glow prochází oběma očima; v headsetu je to jasný svislý pruh u nosu, který ruší fúzi. | 1 px, tmavý (`#0a1a2a`), bez `box-shadow`; volitelně skrýt v `3d-model`. |
| G-21 | Nízká | `index.css:5259-5268` | Vignette je statická elipsa 86 %, nezávislá na profilu čočky; na 3D scénu dopadá jen proto, že leží nad canvasem. | Přesunout do optického passu, sílu brát z profilu (`vignetteStrength`), použít `smoothstep` na radiální souřadnici. |
| G-22 | Nízká | `Home.tsx:3717+` | `stereo-eye-meta` (L OKO / IPD / UI / Pohled) je debug text v každém oku, 10 px, navíc s čísly měnícími se 28×/s. | V produkci skrýt, nebo jen v levém oku a bez úhlů. |
| G-23 | Střední | `Home.tsx:750-762` | `enterStereoVrBox` vždy resetuje `stereoContentMode` na `live-hud` a vypíše dvě notifikace (gyro + stereo). | Persistovat zvolený režim; jedna notifikace. |
| G-24 | Střední | — | Chybí věci pro pohodlný režim: Wake Lock (displej v boxu usne), per-eye tlačítko „recentrovat" (je jen v mono liště), varování při vložení bez kalibrace, indikace slabé baterie. | `navigator.wakeLock.request('screen')` při vstupu do sterea, uvolnit při odchodu; recenter tlačítko duplikovat per-eye; kalibrační flow vynutit při prvním vstupu. |

---

## Čitelnost UI ve VR

### Co je dnes

- Nejmenší text: `8,5 px` (`small`), `8,8 px` (`code`), `9,5 px` (tělo), `10 px` (`strong`, meta). Zdroj: `index.css:7469-7498`, `:7519`.
- Karta ve stereo půlce je ~100 px široká (3 sloupce v 380 px), takže i krátký údaj („Relací: 3 · Tým 3×: ZAP") se láme do 3 řádků a `overflow:hidden` ho ořízne.
- Fixní výšky 112/158 px + pevné insety 56/10/38 px neadaptují na výšku displeje (G-09).
- `transform: scale(0,738–1,015)` na celé půlce rozostřuje text; `text-shadow` CA ho zdvojuje.
- `.stereo-live-card` je poloprůhledná (0,78–0,88) nad jasnou 3D scénou, kterou navíc překrývá `rgba(2,8,22,0.62)`; kontrast tedy kolísá podle scény.
- V headsetu chybí jakýkoli „safe area" pro okraje: obsah sahá až do 10 px od hrany půlky, kde je největší vignette a největší optická aberace.

### Výpočet úhlové velikosti

Pro šířku půlky `halfW` a horizontální FOV `hFov`:

```
px_per_deg = halfW / hFov
```

Při 800×360 (půlka 400 px, `hFov = 81,9°`) je to **4,88 px/°**:

| Prvek | CSS px | Úhlová výška | Poznámka |
|---|---|---|---|
| Karta – tělo | 9,5 | 1,95° | ~9–11 znaků/řádek |
| Karta – small | 8,5 | 1,74° | pod komfortní hranicí |
| Karta – code | 8,8 | 1,80° | mono, dlouhé příkazy se ellipsují |
| Karta – strong | 10 | 2,05° | OK |
| Meta chip | 10 | 2,05° | debug, zbytečný |
| Plovoucí lišta | 11 | 2,25° | mono, rozseknutá dividerem |

**Závěr:** velikost písma sama není hlavní problém — 9,5 px ≈ 1,9° em je na hraně použitelnosti. Hlavní problémy jsou **šířka karty (9–11 znaků/řádek), fixní výšky, optické transformace a mono chrome, které není per-eye**.

### Doporučená typografická stupnice pro stereo půlku

| Role | CSS px | Úhlová výška @ 4,88 px/° | Pravidlo |
|---|---|---|---|
| Nadpis karty | 18–20 | 3,7–4,1° | weight 700, `letter-spacing: .02em` |
| Hodnota / číslo | 16 | 3,3° | tabular-nums, weight 700 |
| Tělo | 13–14 | 2,7–2,9° | line-height 1,45, weight 500–600 |
| Sekundární | 11–12 | 2,3–2,5° | weight 600, kontrast ≥ 7:1 |
| Mono (příkazy) | 12 | 2,5° | max 32 znaků, jinak wrap |

Dále:

- Minimální šířka karty **200 px** (nebo 1 karta na půlku), max **38 znaků** na řádek.
- Žádný `transform: scale()` na textu; škálovat `font-size` a layout.
- Žádný `text-shadow`; CA jen v optickém passu.
- Pozadí karty neprůhledné (`rgba(3,12,26,0.94)`), aby kontrast nezávisel na scéně.
- Bezpečný inset od hrany půlky **≥ 24 px** (mimo vignette).
- `-webkit-font-smoothing: antialiased`, `text-rendering: optimizeLegibility`, `font-variant-numeric: tabular-nums`.
- `prefers-reduced-motion` už je řešený globálně (`index.css:4770`) — pro VR vypnout pulzování a rotující reticle, snižuje to flicker.

---

## Výkon

### Naměřená/odvozená čísla

| Co | Hodnota | Důsledek |
|---|---|---|
| `vr_cockpit.glb` | 4,81 MB, 153 nodů, **109 meshů / 109 primitiv**, 90 014 trojúhelníků, 27 materiálů, 4 PNG (1,15 MB) | 109 draw callů na pass, žádné merging/instancing |
| Stereo | 2 passy | **218 draw callů / frame**, při 60 fps 13 080 DC/s |
| Světla | 3× PointLight + DirectionalLight + HemisphereLight | per-fragment, ale bez stínů (`castShadow=false`) |
| Stíny | `shadowMap.enabled = true`, ale žádný caster | zbytečný stav, nulová cena |
| Post-processing | **žádný** (no bloom, no composer) | dobře; ACES tone mapping stačí |
| DOM HUD | 2× 6 karet, gradienty, `box-shadow`, `text-shadow` | 2× layout/paint při každém re-renderu |
| React | `setGyroPose` 28×/s v `Home` (6 081 řádků) | hlavní jank, viz G-19 |
| DPR | cap 2 | −27 % lineárního rozlišení na 1080p (G-15) |
| Softwarový GL | `fenceSync` + `setTimeout(80)` | ~12 fps cap, `antialias:false`, DPR 1 |
| Live-hud režim | 3D scéna se **stále renderuje** pod 62% overlayem | zbytečná polovina GPU práce |

### Co s tím

1. **Zamrazit 3D ve `live-hud`**: scénu renderovat jen při vstupu nebo 10–15 fps (nebo nahradit statickým gradientem). Ušetří ~50 % GPU.
2. **Sloučit meshe podle materiálu**: 27 materiálů → ~5; 109 meshů → 5–10; nebo `InstancedMesh` pro opakované segmenty. Cíl < 40 DC/pass.
3. **HUD vykreslovat do textury** (sekce Návrh architektury — `HudRasterizer`): jedna `CanvasTexture` 2048×1024 pro obě oči, update 10–15 Hz, text ostrý v device rozlišení, žádný React re-render na každý gyro vzorek.
4. **Dekódovat pose mimo React** (ref + CSS proměnné) — odstraní 28 Hz re-render.
5. **Dynamický resolution scale**: měřit `renderer.info.render.calls` a frame time, škálovat `setPixelRatio` mezi 1,5–3.
6. **Vypnout `shadowMap`** úplně, když nic necachuje; ušetří stav a uniformy.
7. **Zkrátit `afterDraw` softwarovou větev**: 80 ms timeout je 12,5 fps; na SwiftShaderu je lepší scénu zjednodušit (méně světel, bez env mapy) než ji jen zpomalit.

---

## Návrh cílové architektury stereo rendereru (komponenty, uniformy, matematika)

### Komponenty

```
src/vr/
  VrStereoRenderer.ts   – vlastní WebGLRenderer + 2 RenderTargety + swap
  StereoRig.ts          – explicitní off-axis projekce pro L/R
  LensPass.ts           – fullscreen warp (barrel + CA + vignette) na půlku
  HudRasterizer.ts      – DOM HUD → CanvasTexture (device resolution)
  HudQuad.ts            – texturovaný quad ve scéně (2,5 m), sdílený oběma očima
  VrSession.ts          – orientation lock, wake lock, gyro zdroj, kalibrace
  vrMath.ts             – čisté funkce: fov, projekce, px/deg, parallax
```

### Tok snímku

1. `VrSession` drží pose (kvaternion) a `ipd`, `lensProfile`, `FOV_lens`.
2. `StereoRig.update()` postaví `cameraL/R` s **explicitní** projekcí (žádné `StereoCamera` s `focus`).
3. `HudRasterizer` vykreslí HUD do 2D canvasu (device px), nahraje `CanvasTexture` (jen při změně dat, max 15 Hz).
4. `HudQuad` je součást scény ve vzdálenosti `z_ui = 2,5 m`; obě oči ho vidí přes svou kameru → **skutečná stereo disparita**, ne fake pan.
5. Scéna + HUD se renderují do `rtL`, `rtR` (nativní per-eye rozlišení).
6. `LensPass` vezme `rtL` → půlka 0, `rtR` → půlka 1, aplikuje warp, CA a vignette.
7. `renderer.setViewport` na plnou obrazovku, `blit`.

### Uniformy `LensPass`

| Uniform | Význam | Výchozí |
|---|---|---|
| `uTex` | per-eye render target | — |
| `uEye` | 0 = L, 1 = R | — |
| `uK1`, `uK2` | Brownovy koeficienty (pincushion čočky) | 0,34 / 0,08 |
| `uChroma` | radiální rozestup R/B kanálů | 0,004 |
| `uVignette` | síla okrajového ztmavení | 0,45 |
| `uZoom` | celkové měřítko (1,0 = bez změny) | 1,0 |
| `uHalfAspect` | `(w/2)/h` | dle stage |
| `uLensFov` | FOV čočky (z profilu) | 90° |
| `uIpd` | IPD v metrech | 0,064 |

### Matematika

**1) Per-eye horizontální FOV**

```
hFov = 2 · atan( tan(vFov/2) · a_half ),   a_half = (w/2) / h
```

**2) Požadovaný vertikální FOV z čočky**

```
vFov = 2 · atan( tan(FOV_lens/2) / a_half )
```

Pro `FOV_lens = 90°`, `a_half = 1,11` → **84,0°**; pro `a_half = 0,89` → **96,7°**; pro `a_half = 0,225` (portrait) → **154,6°** → **portrait je geometricky nepoužitelný, musí se blokovat**.

**3) Off-axis projekce (bez toe-in)**

```
top    = near · tan(vFov/2)
bottom = -top
shift  = (IPD/2) · near / focus        // focus = ∞ → shift = 0
left   = -top · a_half + shift
right  =  top · a_half + shift
P = makePerspective(left, right, bottom, top, near, far)
```

**4) Disparita a vnímaná hloubka**

```
Δpx = f_px · IPD / z,      f_px = (halfW/2) / tan(hFov/2)
```

**5) Depth gain optiky a korekce**

```
M = tan(FOV_lens/2) / tan(hFov/2)
eyeSep_corr = IPD / M
```

Pro 90° čočku a `hFov = 81,9°` je `M = 1,15` → stačí `eyeSep = 56 mm` místo 64 mm, pokud se FOV nesladí. Pro `hFov = 69,6°` (16:9) je `M = 1,44` → `eyeSep = 44 mm`. **Proto je sladění FOV (bod 2) lepší než „oprava" IPD.**

**6) Warp (Brownův model, inverzní mapování)**

```
vec2 d   = uv * 2.0 - 1.0;
float r2 = dot(d, d);
float r4 = r2 * r2;
vec2 suv = 0.5 + 0.5 * d * (1.0 + uK1 * r2 + uK2 * r4);
// CA: stejný výpočet s (1 + uChroma), (1 - uChroma) pro R/B
```

Podmínka správnosti (Google): po průchodu čočkou musí být **rovné čáry rovné a pravé úhly pravé**, a to i v periferii.

**7) Kalibrační flow**

1. Zobrazit mřížku 20×20 + kružnice v obou očích (už existuje `stereoCalibration.showCalibrationGrid`).
2. Uživatel šteluje `k1`, `k2`, dokud nejsou čáry rovné.
3. Posuvníky `offsetX`, `offsetY`, `leftEyeDeltaY` pro optické středy čoček (fyzicky dané boxem, ne IPD).
4. `IPD` mění **jen** projekci, nikdy pozici půlky.
5. Uložit jako pojmenovaný profil (`vr-box-2`, `cardboard-v2`, `custom`) do `vr-prefs-v3`.

### Migrace (od nejmenšího zásahu)

| Fáze | Co | Dopad |
|---|---|---|
| P0 (hodiny) | Zrušit `scale()` na půlkách, `pointer-events:auto`, `focus = ∞`, `vFov` z `a_half`, lock landscape, skrýt debug meta | Odstraní nejhorší geometrické a UX chyby bez nového kódu |
| P1 (dny) | `LensPass` + 2 RT + kalibrace `k1/k2`, CA a vignette v shaderu | Skutečná optická korekce, čitelné hrany |
| P2 (týden) | HUD do `CanvasTexture` + `HudQuad` ve scéně, pose mimo React | Skutečné stereo UI, konzistentní hloubka, výkon |
| P3 | WebXR `dom-overlay`, wake lock, absolutní orientace, dynamický resolution scale | Plnohodnotný VR režim |

---

## Poznámky k ověřenosti

- **Ověřeno čtením kódu:** všechny odkazy `soubor:řádek`, počty meshů/materiálů z GLB (parsování JSON chunku), nepřítomnost `camera.focus`, `castShadow`, `@media` (v `index.css` je jediný, `prefers-reduced-motion`), nepřítomnost VR klíčů v `appSettings.ts`, nepřítomnost orientation locku.
- **Ověřeno ve zdroji three r187:** `StereoEffect` (dva scissor viewporty, žádný warp) a `StereoCamera` (off-axis, `focus`, `eyeSepOnProjection`).
- **Ověřeno v dokumentaci Google:** čočky mobile VR mají pincushion zkreslení, korekce Brownovým modelem, kritérium rovných čar a pravých úhlů; viewer profile má screen-to-lens, inter-lens, tray-to-lens, `k1`, `k2`, FOV.
- **Výpočty, ne měření:** úhlové velikosti, `px/deg`, depth gain a přetečení HUD jsou spočtené z uvedených předpokladů (800×360, 90° čočka, IPD 64). Na konkrétním telefonu se čísla mohou lišit; vzorce jsou v reportu, aby šly přepočítat.
- **Neověřeno:** skutečný model telefonu a boxu, skutečná FOV konkrétní čočky, zda build opravdu resolvuje `three/examples/jsm/effects/StereoEffect.js` (lokální `node_modules/three` je v workspace ořezaný).
