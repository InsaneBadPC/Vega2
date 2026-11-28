# UI/UX audit pro telefon — Vega AI Agent VR (Vega2)

**Datum:** 2026-11-28 · **Rozsah:** `_src/src` (React 19 + Tailwind 4 + Capacitor 8 shell) · **Čteno pouze, nic nezměněno.**

### Metoda a důkazní úrovně

| Značka | Význam |
|---|---|
| **[O]** ověřeno | Přečteno v kódu (soubor:řádek) nebo spočítáno z konkrétních hodnot v kódu. |
| **[I]** inferováno | Odvozeno z architektury (např. chování WebView), nelze v tomto snapshotu spustit. |
| **[N]** neověřeno | Chybí podklad (nativní `build.gradle`/`styles.xml` nejsou ve snapshotu). |

Snapshot neobsahuje `android/app/build.gradle`, `res/values/styles.xml` ani `node_modules`; `_src/android` má jen `AndroidManifest.xml`, `build.gradle` (root), `variables.gradle`, `java/`, `res/xml/`. **Nebyl spuštěn build ani emulátor** — vše je statická analýza kódu, žádné měření na zařízení.

---

## Design systém dnes

### Paleta (konkrétní hodnoty z kódu)

| Role | Hodnota | Kde |
|---|---|---|
| Pozadí dokumentu | `#01050d`, `:root` `#030916`, Capacitor `backgroundColor` `#020815` | `index.css:4-30`, `capacitor.config.json` |
| Pozadí stage / gradients | `radial-gradient(#071933 → #020813 → #01040a)`, `#020815` | `index.css:52-63`, `.vr-stage` |
| Panel — výplň | `rgba(3,12,26,0.44)` + 4-vrstvý gradient `rgba(6,24,52,.52) → rgba(2,9,21,.42)` | `index.css:6961-7002` |
| Panel — obrys | `rgba(82,224,255,0.44)`, horní hrana `rgba(154,244,255,0.85)` | tamtéž |
| Akcent cyan (primární) | `#55ddff` (focus), `#4ae8ff` (graf), `#4ee4ff` (brand VR), `#72f0ff`, `#84f4ff` (reticle) | `index.css:40-45, 306, 1998` |
| Akcent green (asistent / OK) | `#4ade80`, `#69f0ae`, `#6df2b4` | `index.css:429, 442, 1030` |
| Akcent amber (thinking / warning) | `#fbbf24`, `#fb923c`, `#ff7a18` | `index.css:265, 1034` |
| Danger | `#fb7185`, `#e11d48`, `#9f1239` | `index.css:1354, 1602, 1947` |
| Text | `#e9f6ff` (základ), `#f4fdff` (nadpisy), `#8cb2cb`/`#84a8c3`/`#7ca2bd` (muted) | `index.css:4-9, 257, 515, 2281` |

**Kontrast [O, spočteno]:** text na reprezentativním pozadí panelu `#040f24` vychází **7,0–17,4 : 1** (`#7ca2bd` 7,06 · `#84a8c3` 7,62 · `#8cb2cb` 8,50 · `#e9f6ff` 17,37). Skutečné pozadí je ale poloprůhledný gradient přes WebGL scénu, takže reálný poměr kolísá podle toho, co je pod panelem. Kontrast tedy **není** hlavní problém — tím je velikost písma (viz níže). Jediné slabší místo je `rgba(140,218,250,0.62)` u `.icon-button` (efektivně ≈ 5,3 : 1) — pro ikony (3 : 1) vyhovuje.

### Fonty

| Token | Rodina | Řezy | Definice |
|---|---|---|---|
| `--font-display` | Space Grotesk → Plus Jakarta Sans | 600, 700 | `index.css:6455` |
| `--font-sans` | Plus Jakarta Sans | 400–700 | `index.css:6456`, `index.css:5` |
| `--font-mono` | JetBrains Mono | 500–700 | `index.css:6457` |

Načtení: **Google Fonts přes síť** (`index.html:14-17`), 3 rodiny / 9 řezů, žádné lokální `@font-face`, žádný `font-display` override, žádné self-hosting. **[O]** V APK bez sítě (nebo při prvním startu offline) padá UI na `system-ui` → jiné metriky, jiné zlomy řádků.

**Škála:** 248 deklarací `font-size` v rozsahu **6,9 px – 20 px**. Většina je psaná na desktopový kokpit 1440×810:

`6,9` `.vega-ltm-vec` · `7,2` `.vega-script-status` · `7,5` `.vega-tool-kind`, `.vega-risk-badge` · `7,8` `.vega-ltm-chunk-text`, `.vega-tab-btn` · `8` `.vega-tool-info small` · `8,5` `.vega-stage-pill` · `9,5` `.vr-rail-btn`, `.vega-command-bar input` · `9,8` `.brand-subtitle` · `11,5` `.topnav button` · `19` `.brand-title`

Devět `clamp()` s `cqw` (`0.7–0.85cqw`) váže velikost na šířku stage — na 390px stage je `0.82cqw ≈ 3,2 px`, takže **vždy vyhraje spodní mez** (`9,5 px`). `cqw` škálování je na telefonu fakticky mrtvé.

### Spacing, rádiusy, kompozice

- **Žádná spacing škála.** 1899 výskytů `px` hodnot, ručně volené: 2, 3, 4, 5, 6, 7, 8, 9, 10, 12, 14 px. Padding panelu `4px 9px`, hlavička `8px 12px 10px`, dock `2px 6px`.
- **Rádiusy:** 3–16 px + `999px` (pilly); `.panel` 10 px se `clip-path` zkosením 9 px (chamfer).
- **Obrysy:** 1 px a 1,5 px; každý panel má 3 vrstvy `box-shadow` (inset highlight + inset glow + vnější glow) + `::after` se 8 gradienty na rohové reticle značky (`index.css:7003-7020`).
- **Akcentní systémy:** `.chip`/`.select-chip` (28 px), `.vr-rail-btn` (22 px), `.mobile-panel-pill` (30 px), `.panel-code-tag` (8,5 px mono ID).

### Identita

Cyan holografický kokpit s aerospace HUD slovíčkem: zkosené panely, rohové zaměřovače, uppercase Space Grotesk v hlavičkách, infinite-gradient logo, mono telemetrie, jemný `holoBorderPulse` na W01/W07. Amber/oranžová je sekundární (VR, varování, „thinking"). Identita je **výrazná a konzistentní v duchu**, ale rozpadá se na dvou místech: (a) ErrorBoundary je celý v angličtině a v jiném vizuálním jazyce (Tailwind `rounded-2xl`, `bg-gradient-to-b`), (b) 3D zakřivení panelů (`rotateY(±6/13°)`, `perspective`) je globálně vypnuté `transform: none !important` (`index.css:6944-6958`) — „curved cockpit" existuje jen ve WebGL pozadí.

### Systémový dluh [O]

| Metrika | Hodnota |
|---|---|
| `index.css` | 7 593 řádků, 152,5 kB |
| Unikátní barvy | **342 hex + 689 rgba = 1 031** |
| CSS custom properties pro barvy | **0** (jen `--font-*`, `--hud-curve`, `--vr-ui-scale`, `--holo-depth`) |
| `@media` queries | **1** — `prefers-reduced-motion` (`index.css:4770`) |
| Responzivní logika | 100 % přes JS třídy `.is-portrait` / `.is-landscape` |
| `env(safe-area-inset-*)` | **0 výskytů v celém `_src`** |

---

## Nálezy portrait

Telefon na výšku = `.is-portrait` (rozdáváno z `Home.tsx:799-813`: při `w ≤ 640` je `hudScale = 1`, `hudLogicalSize = {w, h}`). To je **správné rozhodnutí** — portrait se neškáluje a běží 1 : 1. Zbytek níže jsou důsledky toho, že desktopové hodnoty zůstaly.

| ID | Závažnost | Soubor:řádek | Problém | Oprava |
|---|---|---|---|---|
| P01 | **kritická** | `index.html:5-8` | `maximum-scale=1.0, user-scalable=no` zakazuje zoom; v Capacitor WebView (`MainActivity.java` nenastavuje `setSupportZoom` ani `setBuiltInZoomControls`) to znamená, že si uživatel **nemůže přiblížit** 7–9 px text z P03. Porušuje WCAG 1.4.4. | `content="width=device-width, initial-scale=1.0, viewport-fit=cover"` — oba zákazy smazat. `viewport-fit=cover` je zároveň podmínka, aby `env(safe-area-inset-*)` vracelo nenulové hodnoty. |
| P02 | **kritická** | `index.css` (0 výskytů) + `MainActivity.java · enableImmersiveFullscreen()` | `setDecorFitsSystemWindows(false)` + skryté status/nav bary = obsah kreslí **pod notch a pod gesture bar**. Layout má ale jen `padding: 8px 10px 10px` (`index.css:6552`). Horní řádek (brand, hodiny) leží v pásu kamery, spodní `bottom-nav` v pásu systémových gest. Pro `targetSdk 36` je edge-to-edge navíc výchozí stav platformy. | Do `.vr-viewport-shell` a `.cockpit-hud-layer` vložit `padding-top: max(8px, env(safe-area-inset-top)); padding-bottom: max(10px, env(safe-area-inset-bottom)); padding-left/right: max(10px, env(safe-area-inset-left/right))`. `bottom-nav` posunout o `env(safe-area-inset-bottom)` nahoru. |
| P03 | **kritická** | `index.css:1508, 1247, 1112, 1294` | Panel W01 v portraitu **nezvětšil** text záložek Pluginy / Paměť / Audit: `.vega-ltm-chunk-text` 7,8 px, `.vega-ltm-vec` 6,9 px, `.vega-tool-info small` 8 px, `.vega-compact-meta` 8 px, `.vega-script-status` 7,2 px. Portrait override pokrývá jen 11 selektorů (`index.css:6841-6892`). Při `scale = 1` je 7 px text nečitelný. | Doplnit portrait blok: minimum **12 px** pro sekundární a **13 px** pro tělo; `.vega-ltm-vec` zrušit nebo zkrátit na 6 znaků. Zavést `--fs-body/--fs-meta/--fs-micro` a v portraitu je přemapovat. |
| P04 | **vysoká** | `index.css:6884-6892` vs `VegaVoicePanel.tsx:1112` | **Mrtvé CSS.** Portrait override cílí `.vega-input-row input/button`, ale komponenta renderuje `.vega-command-bar` (input `height: 22px`, `font-size: 9,5px`; mic/send `22×22 px`, `index.css:1908-1924`). Na mobilu tedy zůstává 22px vstup a **22px mikrofon** — primární ovládání hlasu. | Přejmenovat selektory na `.vega-command-bar input { height: 44px; font-size: 15px }` a `.vega-mic-btn, .vega-send-btn { width: 44px; height: 44px }`. |
| P05 | **vysoká** | `index.css:6718-6730` | `.mobile-panel-pill` má `height: 30px`. Jediný přepínač panelů na mobilu má 30 px — pod 44 px (Android 48 dp). | `height: 44px; padding: 0 14px; font-size: 13px`, `min-width: 44px`. |
| P06 | **vysoká** | `index.css:753-763` | `.icon-button` 22×22 px se používá jako **zavírací tlačítko modalů** (`AgentOsWorkspace.tsx:1081`, `GestureGuideModal.tsx:171`) a zoom panelu. 22 px v rohu je pro palec mimo. | Zavírací tlačítko modalu zvětšit na 44×44 s `margin: -10px` (vizuálně zůstane malé, hit area velká), nebo `::before` s `inset: -11px`. |
| P07 | **vysoká** | `Home.tsx:4235-4243` + `index.css:117-126` | `.hud-scale-root` má v CSS `width: 1440px; height: 810px`, v portraitu je ale přepsán inline na `{w, h}` (390×844) **jen v HUD režimu**. `VrDeskWorkspace` (řádek 4187-4190) dostane pouze `transform`, ne width/height → `.desk-hud-layer` zůstává **1440×810 px** (`index.css:3873-3882`) při `scale = 1`. Na 390px displeji je vidět levých 27 % stolu, zbytek odříznut `overflow: hidden`. | Doplnit desk wrapperu `width/height` ze `hudLogicalSize` jako v HUD větvi, nebo `.desk-hud-layer` v portraitu překlopit na `width: 100%; height: auto; flex-direction: column`. |
| P08 | **střední** | `index.css:2974-3001, 6895-6912` | Portrait `bottom-dock` je 2×2 grid: `bottom-nav` (6 tlačítek) + 2 `dock-wing`. Tlačítka `bottom-nav` mají `padding: 5px 2px`, `font-size: 9,5px` a popisek se zkracuje `text-overflow: ellipsis` → „Terminál" může být „Term…". Výška ≈ 40 px. | 6 položek je na 390 px moc. Snížit na 5 (Přehled, Agenti, Chat, Terminál, Více) s `min-height: 48px`, `font-size: 10px` a **ikonou nad textem** (už je `flex-direction: column`), text nezalamovat. |
| P09 | **střední** | `Home.tsx:4529-4560` | `role="tablist"` + `role="tab"` bez `aria-controls`, bez `tabpanel`, bez Arrow-key navigace. `aria-selected` je, ale chybí `id`/`aria-labelledby` pár. Čtečka ohlásí „tab 1 z 6" a nebude vědět, co ovládá. | Buď doplnit plný tab pattern (`id`, `aria-controls`, `tabIndex` roving, Arrow/Home/End), nebo — jednodušší a pro 6 filtrů vhodnější — `role="group"` + `aria-pressed`. |
| P10 | **střední** | `index.css:6594-6608` | `.topnav` v portraitu `repeat(5, minmax(0,1fr))`, ale `font-size` zůstává 11,5 px a `white-space: nowrap`. Na 360 px: 360 − 20 (padding layer) − 8 (padding topnav) − 20 (4× gap 5) = 312 → track **62 px**; ikona 13 + „Terminál" ≈ 50 px = **66 px** → text přetéká ~4 px do sousední buňky. **[O, spočteno]** | V portraitu `font-size: 10px`, `gap: 2px`, ikony `size={14}`, nebo skrýt text a nechat jen ikony s `aria-label` (5 ikon se vejde komfortně). |
| P11 | **střední** | `Home.tsx:288-295` | Celý `<section class="panel">` má `onClick` = „maximalizuj panel", bez `role`, `tabIndex` a bez rozlišení tap vs. scroll. Na mobilu stačí, aby tap skončil na panelu (např. po scrollu v seznamu), a panel se rozbalí přes celou obrazovku. | Omezit zoom na explicitní affordance v `.panel-header` (44×44 tlačítko „rozbalit"), nebo `onPointerUp` s prahem pohybu < 8 px. `section` dostat `tabIndex={0}` + `role="region"` + `aria-label`. |
| P12 | **nízká** | `index.html:2` (`lang="cs"` OK) vs `ErrorBoundary.tsx:234-296` | ErrorBoundary mluví anglicky („Something went wrong in this view", „Try Again", „Reset App State") a používá jiný vizuál (`rounded-2xl`, `bg-gradient-to-b`, `ring-cyan`) než zbytek appky. Uživatel ve failu dostane cizí obrazovku. | Přeložit do češtiny a přepsat na `.panel`/`.vr-settings-card` tokeny. Texty držet v `cs`. |
| P13 | **nízká** | `index.css:6549-6555` | Portrait hlavička je `flex-direction: column` se 4 bloky (brand, topnav, levý slot, pravý slot s railem) → součet ~**180–200 px** z 844 px výšky, tj. ~22–24 % displeje na chrome. `hud-telemetry-strip` (↓ Mb/s · CPU · RAM) zabírá dalších ~14 px. | Sloučit: hodiny + počasí + Online do jednoho 32px řádku; telemetrii schovat do rozbalovacího sheetu; pravý rail zkrátit na 3 ikony + „⋯". Cíl: **≤ 96 px** celé horní chrome. |
| P14 | **nízká** | `index.css:6764-6812` | Portrait skládá všech 9 panelů pod sebe s `min-height` 360/410/370/290/270/230/175/195/225 px = **2 525 px** dokumentu. Scroll je funkční, ale uživatel nikdy nevidí víc než 1–1,5 panelu a nemá ponětí, co je pod ním. | Zobrazovat **jeden panel** (dle `mobileActivePanel`) + `display: none` na ostatní; switcher jako segmented control. Ušetří to i reflow (viz Výkon). |

### Co v portraitu funguje [O]

- `100dvh` s `100vh` fallbackem (`index.css:21-22, 56-57, 86-87`) — správné pořadí.
- Portrait scroll kontejner `.dashboard { overflow-y: auto; -webkit-overflow-scrolling: touch }` (`index.css:6745-6756`) a `focusOrOpenPanel` dělá `scrollTo({top:0})` (`Home.tsx:1194-1196`).
- `display: contents` na `.overview-grid` / `.workspace-columns` / `.right-stack` (`index.css:6758-6762`) je čistý způsob, jak zrušit desktop grid bez duplikace DOM.
- `aria-label` na ikonových tlačítkách v hlavičce (např. `Home.tsx:4520` „Baterie … procent") a `aria-live` na notifikacích.

---

## Nálezy landscape

Landscape **není** responzivní režim. `Home.tsx:817-830` vezme `s = min(w/1440, h/810)` a celý desktopový kokpit **zmenší**. Na telefonu je `s` dáno výškou:

| Zařízení (landscape) | `s = min(w/1440, h/810)` | 12 px text | 44 px cíl | 22 px tlačítko |
|---|---|---|---|---|
| 800 × 360 | **0,444** | 5,3 px | 19,5 px | 9,8 px |
| 844 × 390 | **0,482** | 5,8 px | 21,2 px | 10,6 px |
| 915 × 412 | **0,509** | 6,1 px | 22,4 px | 11,2 px |

`.is-landscape` (`index.css:6518-6546`) mění **jen** hlavičku (`grid-template-columns: auto 1fr auto`, sloupce v `hud-left/right-slot`). Grid `overview-grid` zůstává **5 sloupců** `1.12fr 0.94fr 0.9fr 0.94fr 1.12fr` (`index.css:573`) a `workspace-columns` **3 sloupce** (`index.css:582`).

| ID | Závažnost | Soubor:řádek | Problém | Oprava |
|---|---|---|---|---|
| L01 | **kritická** | `Home.tsx:817-830` + `index.css:573, 582` | Uniformní downscale na 0,44–0,51×. Všechno textové spadne na **5–6 px**, tap targety na **10–22 px**. Není to „malé UI", je to nečitelné a neovladatelné. Zároveň `Math.max(baseW, w/s)` roztáhne logickou šířku na 1 800–1 880 px, takže panely jsou široké a nízké. | Zavést **tvrdý floor**: když `s < 0,75`, nepoužít scale a přepnout na `is-landscape-phone` (reálné px). Pod 0,75× se kokpit nemá zmenšovat, má se překlopit do jiné kompozice. |
| L02 | **kritická** | `index.css:453-462, 141-152` | Při 810 logických px výšky a `s ≈ 0,48` zbývá na dashboard ~640 logických px = **~307 fyzických px**. Hlavička (dvě řady: wing 34 + rail 28) sežere ~90 logických px, dock ~50. Řádky `0.34fr / 0.66fr` → panely **~95–110 px a ~185–210 px fyzicky** včetně 14px hlavičky panelu. W04 s 54px ringem = 26 fyzických px. | V `is-landscape-phone`: hlavička **jeden řádek 44 px**, `dashboard` **jednosloupcový** s jedním aktivním panelem, žádný `bottom-dock` (nav jde do levého railu). |
| L03 | **střední** | `index.css:68-71` (`.vr-stage`) + `index.css:470-490` | Modaly (`.vr-settings-backdrop`) jsou `position: absolute` vůči `.vr-stage`, který má **`overflow: hidden`**. V režimu `aspect16x9` je stage letterbox — na 390×844 jen **390×219 px** — takže se Nastavení / Agent OS / Drive ořežou na 219 px a `max-height: 90%` z toho udělá **197 px**. V `stage-full` (default) jsou modaly v pořádku co do velikosti, ale nemají `safe-area` padding a jejich obsah (`.vr-settings-grid` s `minmax(210px, 1fr)`) padá do jednoho sloupce → dlouhý scroll v ~320 px. | Backdrop přesunout z `.vr-stage` do `.vr-viewport-shell` (`position: fixed; inset: 0; z-index: 120`), `max-height: calc(100dvh - 24px)`, `overflow-y: auto` na těle, hlavička `sticky`, padding `max(16px, env(safe-area-inset-*))`. |
| L04 | **vysoká** | `index.css:5294-5306, 7401-7412` | Stereo VR: `.stereo-live-eye-viewport { inset: 56px 10px 38px }` a karty s `min-height: 112px` (top) + `158px` (main) + `gap: 12px` + `padding: 20px` = **≈ 302 px** obsahu do **266 px** okna na 360px výšce (360 − 56 − 38). Spodní řada karet se odřízne (`overflow: hidden`). | V landscape-phone zmenšit `inset` na `36px 8px 24px`, `min-height` na 84/112 px a `gap` na 8 px; případně 2 sloupce místo 3 (`index.css:7424`). |
| L05 | **vysoká** | `index.css:182-197` | `.vr-quick-rail` má v landscape **10 tlačítek + update** (fullscreen, orientace, Ctrl+K, zasedačka, Drive, Stůl, VR L\|R, 3D, ruka, gesta) ve `flex-wrap`; některá mají text („Celá obrazovka", „Spustit zasedačku"). V `hud-right-slot` jako `column-reverse` se rail zalomí do **2+ řad** a sám o sobě je vyšší než celý zbytek hlavičky. Tap target 22 px. | Na telefonu rail přesunout do „⋯" sheetu; v řádku nechat max 4 ikony 40×40. `vr-rail-btn` v landscape-phone: `height: 40px; padding: 0 10px; font-size: 12px`. |
| L06 | **střední** | `index.css:3648-3651` | `.gesture-modal { max-height: min(88vh, 760px) }` — `vh`, ne `dvh`. Na 360 px výšky = 317 px, hlavička + live bar + 6 karet (grid) + footer se nevejdou a `overflow: hidden` na modalu odřízne footer s „Rozumím". | `max-height: calc(100dvh - 24px)`, `overflow: hidden` nechat, ale `.gesture-grid` dostat `overflow-y: auto; min-height: 0`, footer `position: sticky; bottom: 0`. |
| L07 | **střední** | `index.css:3873-3882, 3940, 4485, 4795` | VR Stůl je **pevných 1440×810** s `grid-template-columns: 445px 1fr 415px`, klávesnicí `repeat(5, 86px)` a footerem `270px 1fr 122px 210px`. Při `s ≈ 0,48` je klávesa **41 px** široká (86 × 0,482) a text 13,5 px → 6,5 px. | Stůl na telefonu neuvažovat jako 1440×810. Buď `overflow-x: auto` se `scroll-snap` po sloupcích, nebo portrait/landscape-phone varianta bez klávesnice (klávesnici otevírat jako sheet). |
| L08 | **nízká** | `index.css:150` + `Home.tsx` (fixed 16:9) | Volitelný `aspect16x9` (`Home.tsx:632`, default `false`) dělá na výšku z 390×844 stage **390×219 px** letterbox s `scale = 1` a `hudLogicalSize = {390, 219}`. Celý kokpit se vmáčkne do 219 px. | V portraitu `aspect16x9` ignorovat (`disabled` v UI s tooltipem „jen na šířku / desktop"). |

---

## Návrh nového rozložení

### Princip

Dnes: **jedna kompozice 1440×810, která se transformuje**. Navrhuji: **tři kompozice, transform jen jako poslední záchrana**.

Pravidlo: `s = min(w/1440, h/810)`; pokud `s < 0,72` → **nepoužívat scale**, přepnout na `is-landscape-phone` / `is-portrait` s reálnými px. Tím zmizí celá třída chyb L01–L05.

### Breakpointy (konkrétně)

| Breakpoint | Media query | Režim | Transform |
|---|---|---|---|
| Phone portrait | `(max-width: 640px) and (orientation: portrait)` | `is-portrait` — 1 sloupec, 1 panel | `scale(1)` — beze změny |
| **Phone landscape** *(nový)* | `(max-height: 500px) and (orientation: landscape)` | `is-landscape-phone` — rail + 1–2 panely | `scale(1)`, žádný transform |
| Tablet / malý desktop | `(min-width: 641px) and (min-height: 501px)` | `is-tablet` — 2 sloupce, bez curvature | `scale(1)` |
| Cockpit | `(min-width: 1100px) and (min-height: 700px)` | `is-landscape` — stávající 5/3 grid | `s`, ale **min 0,72** |

Zavést `--hud-scale` jako CSS proměnnou místo inline `transform`, aby šel breakpointovat v CSS a nemuselo se to řešit jen v JS.

### Phone portrait — rozměry

```
┌──────────────────────────────┐ 0
│ ▓ safe-top (env)             │
│ Vega  ● Online      84%  ⋯   │ 52 px  header (brand 15px/700, status 12px)
├──────────────────────────────┤
│ [🤖 Vega][💬][👥][⌨️][</>]   │ 44 px  pills, h-scroll, 44px tap
├──────────────────────────────┤
│                              │
│   AKTIVNÍ PANEL (1 z 9)      │ flex: 1, overflow-y: auto
│   padding 12 px              │ body 13 px / 1.45
│   panel header 40 px sticky  │ meta 12 px, micro 11 px (jen uppercase labely)
│                              │
├──────────────────────────────┤
│ composer: [______] [🎤][➤]   │ 52 px  input 44, mic/send 44×44
├──────────────────────────────┤
│  ⌂     👥     💬     ⌨️    ⋯  │ 56 px  5×56 tap
│ ▓ safe-bottom (env)          │
└──────────────────────────────┘ 844
```

- **Header 52 px** místo ~190 px: hodiny+počasí+Online do jednoho řádku, telemetrie do sheetu „⋯".
- **Jedna karta = jeden panel.** `display: none` na neaktivní (ne jen `order`). Switcher zůstává `sticky`.
- **Composer fixní** nad bottom barem, ne uvnitř scrollu — řeší klávesnici (`adjustResize`).
- **Bottom bar 5 položek** 56×56 s ikonou 22 px + label 10 px.
- **Font floor:** body 13, meta 12, micro 11 (jen `text-transform: uppercase` labely). Žádné 7–9 px.
- **Padding:** `12px` + `max(0px, env(safe-area-inset-*))`.

### Phone landscape — rozměry

```
┌───────────────────────────────────────────────┐
│ ◀ Vega   ●        [🔍] [⋯]                    │ 44 px header
├──────┬────────────────────────────────────────┤
│  ⌂   │                                        │
│  👥  │   AKTIVNÍ PANEL                        │ 1 sloupec (Chat/Agenti)
│  💬  │   nebo 280 px list + 1fr detail        │ nebo 2 sloupce
│  ⌨️  │                                        │
│  </> │                                        │
│  ⚙️  │                                        │
│ 64px │                                        │
├──────┴────────────────────────────────────────┤
│ ▓ safe-bottom                                 │
└───────────────────────────────────────────────┘
```

- **Levý rail 64 px**, ikony 48×48, 6 položek, `overflow-y: auto`. Navigace jde z bottom baru sem — bottom bar v landscape **zmizí** (zabírá 56 z 360 px = 16 %).
- **Header 44 px**, jeden řádek; brand zkrácen na „Vega"; telemetrie a rail v „⋯".
- **Obsah:** `grid-template-columns: 280px 1fr` pro Chat/Agenti/Soubory, jinak 1 sloupec. Výška `calc(100dvh - 44px)`.
- **Klávesnice:** composer 44 px na spodku obsahu, `padding-bottom: env(safe-area-inset-bottom)`; při focusu `scrollIntoView({block:'center'})`.
- **Modaly:** `position: fixed`, `width: min(560px, calc(100vw - 32px))`, `max-height: calc(100dvh - 24px)`, hlavička sticky, `overflow-y: auto` na těle. **Nikdy** uvnitř `.hud-scale-root`.

### Co konkrétně přepsat

1. `index.html` — `viewport-fit=cover`, pryč `user-scalable=no` a `maximum-scale`.
2. `index.css:15-30` — `width: 100%` místo `100vw` (přesnější se scrollbarem), `height: 100dvh` bez `100vh`.
3. `index.css:117-138` — `.hud-scale-root` / `.cockpit-hud-layer` z `1440px` na `width: 100%; height: 100%` a 1440×810 nechat jen v `is-landscape` (desktop).
4. Nový blok `is-landscape-phone` (cca 120 řádků) — nahradí `is-landscape` na `max-height: 500px`.
5. `index.css:6884-6892` — opravit selektory na `.vega-command-bar` (P04).
6. `index.css:6718` — pill 30 → 44 px; `.icon-button` 22 → 44 px hit area.
7. Portrait: `display: none` na neaktivní panely + `aria-hidden` (P14).
8. `Home.tsx:817-830` — floor 0,72 a větev `is-landscape-phone`.
9. `Home.tsx:4187` — doplnit `width/height` na desk wrapper (P07).
10. Zavést tokeny: `--v-bg-0..3`, `--v-cyan`, `--v-green`, `--v-amber`, `--v-rose`, `--v-text-1..3`, `--v-space-1..8` (4/8/12/16/24/32), `--v-radius-s/m/l`, `--v-fs-body/meta/micro`. Cíl: z 1 031 barev na **≤ 40** a z 248 `font-size` na **≤ 12** hodnot.

---

## Přístupnost a výkon

### Přístupnost

| Nález | Důkaz | Dopad |
|---|---|---|
| Zoom zakázán | `index.html:5-8` | WCAG 1.4.4 fail; nedá se přečíst 7px text |
| **0×** `safe-area-inset` | grep celého `_src` | obsah pod notchem a gesture barem (P02) |
| Chybí focus management v modalech | `AgentOsWorkspace.tsx:1051-1060`, `GoogleDriveCloudModal.tsx:407-415` — žádný `role="dialog"`, `aria-modal`, focus trap, `Escape` | klávesnice i TalkBack „propadnou" do kokpitu pod modalem |
| `role="dialog"` jen 2× | `GestureGuideModal.tsx:161`, `VrOverlaysAndModals.tsx:243` | 2 z ~6 overlayů |
| `aria-pressed` 1×, `aria-expanded` **0×**, `aria-current` **0×** | `Home.tsx` | 126 tlačítek, ale přepínače nehlásí stav (rail, panely, filtry, toggly) |
| `tabIndex` **0×** v `Home.tsx` i `VrOverlaysAndModals.tsx` | tamtéž | panely a `onClick` divy nejsou dosažitelné klávesnicí |
| 86 tlačítek vs 6 `aria-label` | `VrOverlaysAndModals.tsx` | ikonová tlačítka spoléhají na `title` (na dotyku se nezobrazí) |
| `prefers-reduced-motion` pokrývá jen 3 selektory | `index.css:4770-4776` | zbylých ~17 animací (včetně `holoBorderPulse` a orb pulsu) běží i při „reduce" |
| Error screen v angličtině | `ErrorBoundary.tsx:234-296` | jazyková nekonzistence (`lang="cs"`) |
| Skip-link / landmarky | `Home.tsx` — `<header>`, `<main>`, `<footer>` použity správně | ✔ v pořadí |

**Dobré zprávy [O]:** kontrast textu 7,0–17,4 : 1 (AA/AAA), `:focus-visible` outline 2 px `#55ddff` (`index.css:40-45`), `lang="cs"`, `aria-live` na notifikacích (3×), `aria-selected` na obou tablistech, `aria-label` u ikon v hlavičce.

### Výkon

| Nález | Důkaz | Proč to bolí na telefonu |
|---|---|---|
| **Celý kokpit re-renderuje každých 1,1 s** | `Home.tsx:990-1004` — `setMetrics` + `setNetworkSpeed` v `setInterval(…, 1100)`, stav je v rootu `Home` | 126 tlačítek + 9 panelů + WebGL se rekoncilují 55× za minutu, i když se změní dva `<span>`. Řešení: telemetrii vytáhnout do `<TelemetryStrip/>` s vlastním stavem (`useSyncExternalStore`) a mimo strom panelů. |
| **Všech 11 panelů je namontováno** | `Home.tsx:419-430` (vše `true`), v portraitu vidět 1 | 2 525 px DOMu + seznamy bez virtualizace. V portraitu `display:none` na neaktivní (P14). |
| **WebGL běží nonstop** | `VrCockpitCanvas.tsx:1450` `requestAnimationFrame(tick)` bez idle throttlingu; `setPixelRatio(min(dpr,2))` řádek 614 | `dpr 3` telefon kreslí 2× → 4× fragmentů. Zvážit `min(dpr, 1.5)` a pauzu při `document.hidden` / `IntersectionObserver`. |
| **3× `backdrop-filter`** | `index.css:5376` `blur(4px)`, `index.css:5543` `blur(8px)` | drahý compositing na střední třídě; na overlay je levnější `rgba` + `box-shadow`. |
| **20 animací, 16 `@keyframes`, některé infinite** | `holoBorderPulse` na W01/W07, `vega-orbit-spin`, `desk-bar-pulse-*` | `box-shadow` animace nutí repaint celého panelu. Animovat `opacity`/`transform` na pseudo-elementu. |
| **Fonty ze sítě** | `index.html:14-17` — 3 rodiny, 9 řezů, Google Fonts | offline start = fallback + reflow; ~250–350 kB navíc. Self-host přes `@fontsource` + `font-display: swap`. |
| **`Home.tsx` 255,9 kB / ~6 000 řádků, `idProps`/`actionProps` na ~50 místech** | `Home.tsx:288-295` a dál | jeden komponent = jeden bundle chunk; splitnout panely `React.lazy` (W02–W09) sníží TTI. |
| **`framer-motion` v závislostech** | `package.json` | pokud se používá jen na 2 přechody, je to ~40 kB zbytečně. |

---

## Co nešlo ověřit [N] a mimo rozsah

- **`targetSdk` chování edge-to-edge** — `variables.gradle` říká 36, ale `styles.xml` a `app/build.gradle` ve snapshotu nejsou. Zda WebView dostane insety, nebo je dostane až `setDecorFitsSystemWindows(false)`, plyne z `MainActivity.java`; reálné chování jsem na zařízení neměřil.
- **Skutečné FPS, TTI, velikost APK** — bez buildu a emulátoru.
- **`windowSoftInputMode`** není v manifestu; spoléhá na default Capacitoru. Doporučuji explicitně `android:windowSoftInputMode="adjustResize"` na `<activity>`.
- **Mimo rozsah (jen poznámka):** `usesCleartextTraffic`/`network_security_config` a `RUN_COMMAND` permission pro Termux — bezpečnostní téma, ne UI. Rebrand „Vega2" se v UI neprojevil: `index.html:10` a `capacitor.config.json` stále „Vega AI Agent VR" / `ai.insane.agentvr`.
