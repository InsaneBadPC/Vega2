> **Stav:** implementováno jako `src/vega2-visual.css` (zkrácená verze plánu) — viz `docs/VERIFICATION.md`.

# Vega2 — vizuální plán: `src/vega2-visual.css`

**Role:** designér / CSS specialista. **Datum:** 2026-11-29.
**Rozsah:** pouze čtení zdrojáků + tento plán. Žádný zdroják nebyl upraven, žádný nový CSS soubor zatím nevznikl.

Cíl: třetí stylová vrstva, načtená **za** `index.css` (156 kB, 7594 řádků) a `vega2-responsive.css` (592 řádků), která sjednotí typografii, povrchy a stavy **bez přepisu** stávajícího CSS.

---

## 0. Co bylo přečteno (a odkud pochází tvrzení níže)

| Soubor | Co jsem z něj vzal |
|---|---|
| `src/index.css:141–260` | `.hud-header` (grid 1fr auto 1fr, `position: relative`), `.vr-rail-btn` 22 px / 9,5 px, `.hud-wing` 1,5 px border + radius 14 |
| `src/index.css:471–520` | `.vr-settings-backdrop` / `.vr-settings-card` (`max-height: 90%`, `overflow: auto`, radius 15) |
| `src/index.css:626–700` | `.panel` (1,5 px border .74, radius 14, 3vrstvý stín), `.panel-focused` |
| `src/index.css:707–770` | `.panel-header` 30 px, `.panel-title` `clamp(9.5px,.78cqw,11.5px)`, `.icon-button` 22×22 |
| `src/index.css:2396–2416` | `.select-chip` (1 px .35, radius 8) + **`active` a `hover` ve stejném selektoru** |
| `src/index.css:2974–3110` | `.bottom-dock`, `.dock-wing`, `.bottom-nav`, `.bottom-nav button` (tamtéž `active` = `hover`) |
| `src/index.css:5326–5365` | `.stereo-live-card` (radius 12, 10 px text) |
| `src/index.css:6718–6740` | `.mobile-panel-pill` 30 px + `active` = `hover` |
| `src/index.css:6960–7100` | druhá vlna: `.cockpit-hud-layer .panel` (alpha **0,44** na ř. 6976, clip-path, radius 10), `.panel::after`, `.panel-header`, `.hud-wing/.bottom-nav/.dock-wing` |
| `src/index.css:7246–7310` | třetí vlna: `.select-chip` (radius 6, gradient), `.bottom-nav button` (gradient) |
| `src/index.css:7437–7510` | čtvrtá vlna: `.stereo-card-head`, `.stereo-live-card` (radius 10, 4vrstvý stín) |
| `src/index.css:7556–7594` | témata `.theme-amber-tactical`, `.theme-violet-quantum`, `.theme-oled-contrast`, `.no-animations` |
| `src/vega2-responsive.css:11–21` | existující tokeny `--v2-safe-*`, `--v2-tap: 44px`, `--v2-stereo-safe` |
| `src/vega2-responsive.css:44–50` | `max-height` se safe-area pro **`.vr-settings-modal`** |
| `src/vega2-responsive.css:481–505` | stereo karta přebita na 0,94 / 13,5 px |
| `src/pages/Home.tsx:276–320` | struktura `section.panel > header.panel-header > .panel-title + .panel-header-actions` |
| `src/pages/Home.tsx:3712–3790` | `.stereo-card-head` = `span.panel-code-tag` + `strong` |
| `src/pages/Home.tsx:4328–4340`, `4550`, `4618–4650`, `6295–6314` | `header.hud-header`, `.mobile-panel-switcher`, `footer.bottom-dock`, `nav.bottom-nav` |
| `src/components/VrOverlaysAndModals.tsx:606–700` | `section.vr-settings-card.app-settings-center-card` + inline `maxHeight: "92dvh"`, `.vr-settings-head`, `.vr-mode-row` (taby), `.vr-settings-grid` |
| `src/main.tsx:3–4` | pořadí importů `./index.css` → `./vega2-responsive.css` |

---

## 1. Diagnóza — měřená, ne dojmová

Spuštěno v této session (Node 24.20.0; pomocné skripty jen čtou `src/index.css` a `src/vega2-responsive.css` a po změření byly smazány — repo nezůstalo znečištěné, metoda je popsaná na konci této sekce):

| Metrika | Naměřeno | Zdroj |
|---|---|---|
| Různých `border-radius` | **22** hodnot (7px 31×, 6px 30×, 8px 21×, 5px 18×, 10px 17×, 9px 11×, 4px 11×, 16px 8×, 12px 7×, 3px 5×, 11px 4×, 14px 3×, 15px 1×, 13px 1× …) | `tally.mjs` |
| Různých `border:` | **146** unikátních hodnot | `tally.mjs` |
| Šířek borderu | 1px 156×, 1,5px 25×, 2,5px 4×, **1,8px 1×**, 2px 1× | `rhythm.mjs` |
| Různých `rgba()` alf | **58** (0,02 → 0,98) | `rhythm.mjs` |
| `box-shadow` deklarací | **105** | `rhythm.mjs` |
| Definice `.panel` | **5** bloků (626, 642, 646, 685, 6961) | `rhythm.mjs` |
| Definice `.stereo-live-card` | **4** bloky (5326, 7445, + responsive 481) | `rhythm.mjs` |
| Definice `.vr-settings-card` | **4** bloky | `rhythm.mjs` |
| `:focus-visible` | **1** pravidlo pro celou appku (`index.css:40–42`) | `tally.mjs` |
| `:disabled` | **3** výskyty — `.vega-send-btn`, `.ota-install-btn`, `.ai-send-btn` | `tally.mjs` |
| `!important` | 20 řádků, z toho 6 v `transform`/`order` | `tally.mjs` |

**Čtyři konkrétní vady, které plán řeší:**

1. **`active` a `hover` jsou totožné.** `.select-chip.active` a `.select-chip:hover` sdílí jeden blok (`index.css:2414–2415`, znovu `7258–7259`); totéž `.vr-rail-btn` (`205–206`), `.bottom-nav button` (`3098–3099`, `7302–7303`), `.mobile-panel-pill` (`6736–6737`). Uživatel nepozná „vybráno“ od „přejetí myší“.
2. **Žádný `disabled` stav** u pěti ovládacích prvků z bodu 3 zadání — přesto `disabled={probingCli}` na `.select-chip` reálně existuje (`Home.tsx:5697–5698`).
3. **Panel je na 0,44 alfy** (`index.css:6976`). Při světlém 3D záběru za panelem vychází titulek panelu na **4,00 : 1** → neprojde ani AA. Pro 7 : 1 by panel potřeboval alfu ≥ 0,63, pro 4,5 : 1 alfu ≥ 0,49 (změřeno `leak.mjs`).
4. **`max-height` se safe-area je mrtvý selektor.** `vega2-responsive.css:44` cílí `.vr-settings-modal`, ale takový element v `src/` neexistuje (grep: jediný výskyt je v tom CSS). Skutečný modal je `.vr-settings-card`, kterému zůstává `max-height: 90%` (`index.css:479`).

**Vedlejší nález (kvůli bodu 1):** `.panel-title` má `clamp(9.5px, 0.78cqw, 11.5px)`. Kontejnerem je `.vr-stage` s `container-type: size` (`index.css:64–68`). Na telefonu (`.cockpit-hud-layer.is-portrait` je 100 % šířky, `index.css:6549–6551`) je 0,78 cqw ≈ **3 px** → titulek spadne na spodní mez **9,5 px**. Stejně `.bottom-nav button` `clamp(9px,…)` → **9 px** a `.hud-context-item small` v portraitu **8,5 px** (`vega2-responsive.css:520`).

---

## 2. Napojení a strategie kaskády (bez `!important`)

### 2.1 Import

`src/main.tsx` dnes:

```tsx
import "./index.css";
import "./vega2-responsive.css";
```

Přidá se **jako pátý řádek** (jediná změna, kterou plán vyžaduje mimo nový soubor):

```tsx
import "./vega2-visual.css";
```

### 2.2 Jak porazit existující pravidla bez `!important`

Nová vrstva má **stejnou specificitu + pozdější pořadí** = vyhrává. Kde to nestačí, zvedá se specificita `:is()`, ne `!important`:

| Konkurenční pravidlo | Specificita | Moje pravidlo | Specificita |
|---|---|---|---|
| `.cockpit-hud-layer .panel` (`index.css:6961`) | 0,2,0 | `.cockpit-hud-layer .panel` | 0,2,0 + později |
| `#W07.panel` (`index.css:7036`) | 1,1,0 | `.cockpit-hud-layer #W07.panel` | 1,2,0 |
| `.panel-focused` (`index.css:646`) | 0,1,0 | `.cockpit-hud-layer .panel.panel-focused` | 1,2,0 |
| `.theme-amber-tactical .panel` (`index.css:7558`) | 0,2,0 | řešeno **tokeny**, ne přebitím | — |
| `.cockpit-hud-layer.is-portrait .mobile-panel-pill` (`index.css:6726`) | 0,2,1 | `:is(.cockpit-hud-layer.is-portrait, .cockpit-hud-layer.is-landscape-phone) .mobile-panel-pill` | 0,3,0 |
| `.cockpit-hud-layer.is-landscape-phone .bottom-nav button` (`vega2-responsive.css:268`) | 0,3,1 | `:is(…) .bottom-nav button` | 0,3,1 + později |
| `.select-chip:hover` (`index.css:7259`) | 0,2,0 | `:is(.select-chip,.tool-button):hover:not(.active):not(:disabled)` | 0,4,0 |

> `:is()` bere specificitu **nejsilnějšího** argumentu — proto telefonní varianty píšu jako `:is(.cockpit-hud-layer.is-portrait, .cockpit-hud-layer.is-landscape-phone)`, což dá 0,2,0 a přebije původní 0,2,1 i 0,3,1 bez `!important`.

### 2.3 Témata musí přežít

`.theme-*` pravidla (`index.css:7556–7591`) barví `.panel`, `.hud-wing`, `.vr-settings-card`. Nová vrstva je pozdější, takže by je přebila. Řešení: témata **nepřebíjet, ale remapovat tokeny** (`--v2-accent`, `--v2-edge-*`, `--v2-glow`) v sekci A.3. Třída tématu je na `.vr-viewport-shell` (`Home.tsx:3413`), tedy nad vším — dědičnost tokenů funguje.

### 2.4 Co zůstává nedotčené

`transform: none !important` (`index.css:6957`), `.panel::after` s rohovými záměrnými značkami (`index.css:7003`), `clip-path` zkosení panelu, `.panel-targeted` s `!important`, `.no-animations` vypínač. Nová vrstva nesahá na `transform`, `width`, `height` ani `display` žádného z pěti ovládacích prvků → **44px tap targety zůstávají** (`--v2-tap`, `vega2-responsive.css:17`).

---

## 3. BLOK A — tokeny

**Cílový selektor:** `:root` (a `.theme-*` pro remap).

```css
/* ============================================================================
   vega2-visual.css — vrstva 3 (načtená za index.css a vega2-responsive.css)
   ========================================================================== */

/* A.1 — typografická škála: 7 stupňů místo dnešních 12+ */
:root {
  --v2-fs-2xs: 10px;   /* kódové tagy, mono meta */
  --v2-fs-xs: 11px;    /* mikro-popisky, labely navigace — spodní hranice */
  --v2-fs-sm: 12px;    /* titulky panelů, chipy, labely formulářů */
  --v2-fs-base: 14px;  /* kontext v hlavičce, nadpisy modalů */
  --v2-fs-md: 16px;    /* brand na telefonu */
  --v2-fs-lg: 19px;    /* brand na desktopu */
  --v2-lh-tight: 1.15;
  --v2-lh-snug: 1.3;
  --v2-lh-body: 1.45;
  --v2-track-caps: 0.055em;

  /* A.2 — spacing: báze 2 px, rytmus 4 px */
  --v2-space-1: 2px;
  --v2-space-2: 4px;
  --v2-space-3: 6px;
  --v2-space-4: 8px;
  --v2-space-5: 12px;
  --v2-space-6: 16px;
  --v2-space-7: 24px;

  /* A.3 — radius: 6 hodnot + pill (dnes 22 hodnot) */
  --v2-radius-xs: 4px;     /* tag, inline kód */
  --v2-radius-sm: 6px;     /* chip, ikonové tlačítko */
  --v2-radius-md: 8px;     /* nav tlačítko, karta */
  --v2-radius-lg: 10px;    /* panel (shodné s clip-path zkosením 9 px) */
  --v2-radius-xl: 12px;    /* křídlo, dock */
  --v2-radius-2xl: 16px;   /* modal */
  --v2-radius-pill: 999px;

  /* A.4 — text: hodnoty ověřené na všech čtyřech površích (viz §8) */
  --v2-text-hi: #eefcff;
  --v2-text: #c9e6f5;
  --v2-text-dim: #a6c6de;
  --v2-text-mute: #8fb3c7;

  /* A.5 — akcent a stavy */
  --v2-accent: #5ee6ff;
  --v2-accent-hi: #9bf2ff;
  --v2-accent-fill-1: #3ec8ff;
  --v2-accent-fill-2: #1a8fd0;
  --v2-on-accent: #001018;
  --v2-focus: #7df3ff;
  --v2-warm-fill-1: #f2a01a;
  --v2-warm-fill-2: #d97706;

  /* A.6 — tři úrovně povrchů + modal */
  --v2-surface-1: rgba(3, 14, 32, 0.84);   /* shell / chrome */
  --v2-surface-2: rgba(3, 12, 26, 0.72);   /* panel */
  --v2-surface-3: rgba(4, 18, 40, 0.94);   /* karta */
  --v2-surface-modal: rgba(5, 22, 46, 0.97);

  /* A.7 — hrany: jedna šířka (1 px), tři intenzity */
  --v2-edge-1: rgba(120, 226, 255, 0.34);
  --v2-edge-2: rgba(96, 218, 255, 0.50);
  --v2-edge-3: rgba(104, 232, 255, 0.62);
  --v2-edge-top: rgba(180, 248, 255, 0.72);
  --v2-hairline: rgba(86, 198, 240, 0.20);

  /* A.8 — stíny: tři úrovně + modal */
  --v2-glow: rgba(32, 198, 255, 0.16);
  --v2-shadow-1: inset 0 1px 0 rgba(190, 246, 255, 0.16),
                 0 4px 14px rgba(1, 5, 14, 0.42);
  --v2-shadow-2: inset 0 1px 0 rgba(200, 248, 255, 0.22),
                 0 10px 26px rgba(1, 5, 14, 0.60),
                 0 0 18px var(--v2-glow);
  --v2-shadow-3: inset 0 1px 0 rgba(214, 252, 255, 0.30),
                 0 14px 30px rgba(1, 5, 14, 0.68),
                 0 0 22px var(--v2-glow);
  --v2-shadow-modal: 0 28px 64px rgba(0, 0, 0, 0.72),
                     0 0 40px rgba(40, 200, 255, 0.18);
}

/* A.9 — remap témat: tokeny, ne přebíjení pravidel */
.theme-amber-tactical {
  --v2-accent: #fb923c;
  --v2-accent-hi: #fed7aa;
  --v2-accent-fill-1: #f59e0b;
  --v2-accent-fill-2: #c2410c;
  --v2-focus: #fbbf24;
  --v2-edge-1: rgba(251, 146, 60, 0.34);
  --v2-edge-2: rgba(251, 146, 60, 0.50);
  --v2-edge-3: rgba(251, 146, 60, 0.62);
  --v2-edge-top: rgba(254, 215, 170, 0.72);
  --v2-hairline: rgba(251, 146, 60, 0.20);
  --v2-glow: rgba(245, 158, 11, 0.18);
}

.theme-violet-quantum {
  --v2-accent: #a855f7;
  --v2-accent-hi: #d8b4fe;
  --v2-accent-fill-1: #a855f7;
  --v2-accent-fill-2: #6d28d9;
  --v2-focus: #c084fc;
  --v2-edge-1: rgba(168, 85, 247, 0.34);
  --v2-edge-2: rgba(168, 85, 247, 0.50);
  --v2-edge-3: rgba(168, 85, 247, 0.62);
  --v2-edge-top: rgba(233, 213, 255, 0.72);
  --v2-hairline: rgba(139, 92, 246, 0.22);
  --v2-glow: rgba(139, 92, 246, 0.20);
}

.theme-oled-contrast {
  --v2-surface-1: rgba(0, 0, 0, 0.92);
  --v2-surface-2: rgba(2, 4, 9, 0.96);
  --v2-surface-3: rgba(2, 5, 11, 0.98);
  --v2-surface-modal: rgba(0, 0, 0, 0.99);
  --v2-edge-1: rgba(126, 249, 255, 0.45);
  --v2-edge-2: rgba(126, 249, 255, 0.62);
  --v2-edge-3: rgba(126, 249, 255, 0.76);
}

/* A.10 — použití škály: panely */
.cockpit-hud-layer .panel-header {
  padding: var(--v2-space-2) var(--v2-space-4);
}

.cockpit-hud-layer .panel-title {
  font-size: var(--v2-fs-sm);
  line-height: var(--v2-lh-tight);
  letter-spacing: var(--v2-track-caps);
  gap: var(--v2-space-3);
}

.cockpit-hud-layer .panel-code-tag {
  padding: 1px var(--v2-space-2);
  border-radius: var(--v2-radius-xs);
  font-size: var(--v2-fs-2xs);
  line-height: var(--v2-lh-snug);
}

/* A.11 — hlavička HUD */
.hud-context-item strong {
  font-size: var(--v2-fs-base);
  line-height: var(--v2-lh-tight);
}

.hud-context-item small {
  font-size: var(--v2-fs-xs);
  line-height: var(--v2-lh-snug);
  color: var(--v2-text-dim);
}

.brand-title {
  font-size: var(--v2-fs-lg);
  line-height: var(--v2-lh-tight);
}

.brand-subtitle {
  font-size: var(--v2-fs-xs);
  letter-spacing: 0.09em;
  color: var(--v2-text-dim);
}

.topnav button {
  font-size: var(--v2-fs-sm);
  padding: var(--v2-space-1) var(--v2-space-4);
}

/* A.12 — dock a jeho navigace */
.dock-wing-copy strong {
  font-size: var(--v2-fs-sm);
  line-height: var(--v2-lh-tight);
}

.dock-wing-copy small {
  font-size: var(--v2-fs-xs);
  color: var(--v2-text-dim);
}

.bottom-nav button {
  font-size: var(--v2-fs-xs);
  line-height: var(--v2-lh-tight);
  letter-spacing: 0.02em;
}

/* A.13 — telefon: tvrdá podlaha 11 px tam, kde dnes padá na 8,5–9 px.
   :is() zvedá specificitu na 0,3,0 → přebije portrétní override z
   vega2-responsive.css:520 (0,2,0) i index.css:6930. */
:is(.cockpit-hud-layer.is-portrait, .cockpit-hud-layer.is-landscape-phone)
  :is(.hud-context-item small, .dock-wing-copy small, .status-online-group small, .brand-subtitle) {
  font-size: var(--v2-fs-xs);
  line-height: var(--v2-lh-snug);
}

/* A.14 — modaly */
.vr-settings-head strong {
  font-size: var(--v2-fs-base);
  line-height: var(--v2-lh-tight);
  color: var(--v2-text-hi);
}

.vr-settings-head span {
  font-size: var(--v2-fs-xs);
  line-height: var(--v2-lh-snug);
  color: var(--v2-text-dim);
}

.vr-settings-head code,
.vr-settings-grid code {
  font-family: var(--font-mono);
  font-size: var(--v2-fs-2xs);
  color: var(--v2-accent);
}
```

**Proč tyto hodnoty:** škála 10/11/12/14/16/19 nahrazuje 12 různých velikostí a hlavně zvedá spodní meze (9,5 → 12 u titulků panelu, 9 → 11 u navigace, 8,5 → 11 u meta na telefonu). 12 px je nejmenší velikost, kterou jsem ochoten pustit na titulek panelu; 11 px je podlaha pro sekundární text, protože pod ni už na 390px displeji padá rozlišení tahu.

---

## 4. BLOK B — hierarchie povrchů (3 úrovně + modal)

**Cílové selektory:** `:is(.hud-wing, .dock-wing, .bottom-nav, .vr-quick-rail, .topnav, .mobile-panel-pill)`, `.cockpit-hud-layer .panel`, `:is(.stereo-live-card, .ota-update-box, .apk-build-box)`, `.vr-settings-card`.

```css
/* B.1 — L1 SHELL: křídla hlavičky, dock, hlavní navigace, rail, přepínač oken */
:is(.hud-wing, .dock-wing, .bottom-nav, .vr-quick-rail, .topnav, .mobile-panel-pill) {
  background-color: var(--v2-surface-1);
  border-width: 1px;
  border-style: solid;
  border-color: var(--v2-edge-1);
  border-top-color: var(--v2-edge-top);
  box-shadow: var(--v2-shadow-1);
}

/* hlavní navigace je jediná vyvýšená L1 plocha (nese primární akci) */
.bottom-nav {
  box-shadow: var(--v2-shadow-2);
  border-radius: var(--v2-radius-xl);
}

.hud-wing,
.dock-wing {
  border-radius: var(--v2-radius-xl);
}

.vr-quick-rail,
.topnav {
  border-radius: var(--v2-radius-md);
}

/* B.2 — L2 PANEL */
.cockpit-hud-layer .panel {
  border-radius: var(--v2-radius-lg);
  border-color: var(--v2-edge-2);
  border-top-color: var(--v2-edge-top);
  background-color: var(--v2-surface-2);
  box-shadow: var(--v2-shadow-2);
  transition: border-color 0.18s ease, box-shadow 0.22s ease, background-color 0.18s ease;
}

/* W07 má dnes vlastní alpha 0,52 (index.css:7036) — sjednotit na L2.
   ID selektor + .cockpit-hud-layer = 1,2,0 > 1,1,0. */
.cockpit-hud-layer #W01.panel,
.cockpit-hud-layer #W07.panel {
  background-color: var(--v2-surface-2);
}

/* zaměřený panel si musí nechat svůj výraz (jinak ho 0,2,0 přebije) */
.cockpit-hud-layer .panel.panel-focused {
  border-color: var(--v2-accent-hi);
  box-shadow:
    0 0 0 9999px rgba(1, 6, 17, 0.78),
    0 0 34px rgba(26, 210, 255, 0.6);
}

/* B.3 — L3 KARTA */
:is(.stereo-live-card, .ota-update-box, .apk-build-box) {
  border-radius: var(--v2-radius-md);
  border-width: 1px;
  border-style: solid;
  border-color: var(--v2-edge-3);
  border-top: 1.5px solid var(--v2-edge-top);
  box-shadow: var(--v2-shadow-3);
}

/* B.4 — MODAL (nad L3) */
.vr-settings-card {
  border: 1px solid var(--v2-edge-3);
  border-top-color: var(--v2-edge-top);
  border-radius: var(--v2-radius-2xl);
  box-shadow: var(--v2-shadow-modal);
}
```

**Proč tyto alfy:** změřeno proti světlému 3D záběru (`#c8d6e0`) propuštěnému skrz vrstvu (`leak.mjs`):

| Povrch | Alfa dnes | Alfa plánu | Text | Kontrast dnes | Kontrast plánu |
|---|---|---|---|---|---|
| L2 panel | 0,44 | **0,72** | `--v2-text-hi` | **4,00 : 1** (FAIL) | **9,34 : 1** |
| L1 shell | 0,64 | **0,84** | `--v2-text-dim` | 2,98 : 1 (FAIL) | **7,67 : 1** |
| L3 karta | 0,94 | 0,94 | `--v2-text-dim` | 9,01 : 1 | **9,38 : 1** |
| Modal | 0,96 | 0,97 | `--v2-text-dim` | 7,14 : 1 | **9,59 : 1** |

Panel na 0,72 je kompromis: 7 : 1 vyžaduje ≥ 0,63, 4,5 : 1 stačí ≥ 0,49. 0,72 drží 7 : 1 i při světlém záběru a ještě nechá 28 % 3D scény prosvítat (což je záměr uvedený v `index.css:6960`). Kdo chce víc prosvítání, snižuje `--v2-surface-2` na 0,63 — pod tím už 7 : 1 neplatí.

---

## 5. BLOK C — stavy: hover / focus-visible / active / disabled

**Cílové selektory:** `.select-chip`, `.tool-button`, `.vr-rail-btn`, `.icon-button`, `.bottom-nav button`, `.mobile-panel-pill`.

### C.1 Focus — jednotný, kreslený dovnitř

```css
/* C.1 — jediný ring pro všech pět rodin. outline-offset: -2px kreslí ring
   DOVNITŘ, takže ho neuřízne clip-path panelu (index.css:6964) ani
   overflow: hidden na .bottom-dock / .panel. */
:is(.select-chip, .tool-button, .vr-rail-btn, .icon-button, .bottom-nav button, .mobile-panel-pill):focus-visible {
  outline: 2px solid var(--v2-focus);
  outline-offset: -2px;
  border-radius: inherit;
}

/* myší fokus nesvítí, jen klávesnicový */
:is(.select-chip, .tool-button, .vr-rail-btn, .icon-button, .bottom-nav button, .mobile-panel-pill):focus:not(:focus-visible) {
  outline: none;
}
```

Ring `#7df3ff` má na L2 panelu **7,54 : 1** a na L3 kartě **12,88 : 1** — požadavek na netextový kontrast je 3 : 1, splněno s rezervou (`verify.mjs`). `outline-offset: -2px` je záměr: `clip-path` na panelu a `overflow: hidden` na docku by ring s kladným offsetem uřízly (hlavička panelu je 30 px vysoká, tlačítko 22 px → na 2px ring s offsetem 2 px není místo).

### C.2 Hover — jen „světlejší, ne vybraný“

```css
:is(.select-chip, .tool-button):hover:not(.active):not(:disabled) {
  background: linear-gradient(180deg, rgba(20, 74, 110, 0.86), rgba(8, 38, 66, 0.90));
  border-color: var(--v2-edge-2);
  color: var(--v2-text-hi);
  box-shadow: inset 0 1px 0 rgba(190, 246, 255, 0.20);
}

.vr-rail-btn:hover:not(.active):not(:disabled) {
  background: rgba(16, 62, 100, 0.90);
  color: var(--v2-text-hi);
  box-shadow: inset 0 1px 0 rgba(190, 246, 255, 0.20);
}

.icon-button:hover:not(:disabled) {
  background: rgba(16, 108, 168, 0.55);
  color: var(--v2-text-hi);
}

.bottom-nav button:hover:not(.active):not(.active-amber):not(:disabled) {
  background: linear-gradient(180deg, rgba(18, 64, 104, 0.90), rgba(6, 26, 52, 0.92));
  border-color: var(--v2-edge-2);
  color: var(--v2-text-hi);
}

/* dvě varianty selektoru: první drží specificitu proti portrétnímu pravidlu
   (index.css:6726), druhá řeší desktop. Hodnoty jsou totožné. */
:is(.cockpit-hud-layer.is-portrait, .cockpit-hud-layer.is-landscape-phone) .mobile-panel-pill:hover:not(.active),
.mobile-panel-pill:hover:not(.active) {
  background: rgba(10, 48, 84, 0.90);
  border-color: var(--v2-edge-2);
  color: var(--v2-text-hi);
}
```

### C.3 Active / vybráno — plná výplň + tmavý inkoust

```css
/* C.3 — vybraný prvek je JEDINÝ, který má plnou výplň a tmavý text.
   Tím se 'active' vizuálně oddělí od 'hover' (dnes totožné). */
:is(.select-chip, .tool-button).active:not(:disabled),
.vr-rail-btn.active:not(.primary):not(:disabled) {
  background: linear-gradient(180deg, var(--v2-accent-fill-1), var(--v2-accent-fill-2));
  border-color: var(--v2-accent-hi);
  color: var(--v2-on-accent);
  box-shadow:
    inset 0 1px 0 rgba(255, 255, 255, 0.45),
    0 0 12px rgba(62, 218, 255, 0.30);
}

.bottom-nav button.active:not(:disabled) {
  background: linear-gradient(180deg, var(--v2-accent-fill-1), var(--v2-accent-fill-2));
  border-color: var(--v2-accent-hi);
  color: var(--v2-on-accent);
  box-shadow:
    inset 0 1px 0 rgba(255, 255, 255, 0.45),
    0 0 14px rgba(62, 218, 255, 0.35);
}

/* amber varianta zůstává amber (index.css:3105) */
.bottom-nav button.active-amber:not(:disabled) {
  background: linear-gradient(145deg, var(--v2-warm-fill-1), var(--v2-warm-fill-2));
  border-color: rgba(255, 210, 150, 0.85);
  color: #1a0d00;
  box-shadow: inset 0 1px 0 rgba(255, 240, 214, 0.55), 0 0 18px rgba(251, 146, 24, 0.45);
}

:is(.cockpit-hud-layer.is-portrait, .cockpit-hud-layer.is-landscape-phone) .mobile-panel-pill.active,
.mobile-panel-pill.active {
  background: linear-gradient(135deg, var(--v2-accent-fill-1), var(--v2-accent-fill-2));
  border-color: var(--v2-accent-hi);
  color: var(--v2-on-accent);
  box-shadow:
    inset 0 1px 0 rgba(255, 255, 255, 0.45),
    0 0 12px rgba(62, 218, 255, 0.35);
}

/* danger chip si drží červenou i po přejetí (0,5,0 > 0,4,0 hoveru) */
.select-chip.danger:not(.active) {
  border-color: rgba(248, 113, 113, 0.50);
  color: #fecaca;
}

.select-chip.danger:hover:not(.active):not(:disabled) {
  background: rgba(150, 30, 42, 0.85);
  border-color: rgba(248, 113, 113, 0.72);
  color: #fff5f5;
}
```

### C.4 Stisknuto (`:active`) — hmatový důkaz

```css
/* C.4 — stisk: vnořený stín, žádný posun geometrie (tap target se nemění) */
:is(.select-chip, .tool-button, .vr-rail-btn, .icon-button, .bottom-nav button, .mobile-panel-pill):active:not(:disabled) {
  box-shadow: inset 0 2px 6px rgba(0, 0, 0, 0.45);
  transition-duration: 0.05s;
}
```

### C.5 Disabled — dnes neexistuje

```css
/* C.5 — staví na tom, že disabled={probingCli} reálně existuje (Home.tsx:5698) */
:is(.select-chip, .tool-button, .vr-rail-btn, .icon-button, .bottom-nav button, .mobile-panel-pill):disabled {
  opacity: 0.45;
  cursor: not-allowed;
  filter: saturate(0.45);
  box-shadow: none;
}

:is(.select-chip, .tool-button, .vr-rail-btn, .icon-button, .bottom-nav button, .mobile-panel-pill):disabled:hover {
  background-color: var(--v2-surface-1);
  border-color: var(--v2-edge-1);
  color: var(--v2-text-mute);
}
```

Kontrast disabled textu (`#8fb3c7` na chip výplni) vychází **5,43 : 1** — WCAG 1.4.3 disabled prvky vyjímá, takže je to nad rámec požadavku a slouží jen čitelnosti.

**Kontrola 44 px:** žádné z pravidel C.1–C.5 nemění `width`, `height`, `min-height` ani `padding` — jen barvy, stíny a `outline`. `--v2-tap: 44px` z `vega2-responsive.css:17` zůstává jediným zdrojem Dotykových rozměrů.

---

## 6. BLOK D — modaly

**Cílové selektory:** `.vr-settings-backdrop`, `.vr-settings-card`, `.vr-settings-head`, `.vr-mode-row`, `.vr-settings-grid`, `.vr-control`.

```css
/* D.1 — backdrop: scroll nesmí utéct pod modal, padding respektuje safe-area */
.vr-settings-backdrop {
  overflow: hidden;
  padding: max(var(--v2-space-5), var(--v2-safe-top))
           max(var(--v2-space-5), var(--v2-safe-right))
           max(var(--v2-space-5), var(--v2-safe-bottom))
           max(var(--v2-space-5), var(--v2-safe-left));
}

/* D.2 — karta: dvh + safe-area, vnitřní scroll, žádné řetězení na HUD */
.vr-settings-card {
  width: min(920px, 100%);
  max-height: min(92dvh, calc(100dvh - var(--v2-safe-top) - var(--v2-safe-bottom) - 2 * var(--v2-space-5)));
  padding: 0 var(--v2-space-6) var(--v2-space-5);
  overflow-y: auto;
  overflow-x: hidden;
  overscroll-behavior: contain;
  -webkit-overflow-scrolling: touch;
  scrollbar-width: thin;
  scrollbar-color: var(--v2-edge-2) transparent;
}

/* D.3 — sticky hlavička: plná šířka karty, vlastní padding, oddělovací linka */
.vr-settings-head {
  position: sticky;
  top: 0;
  z-index: 3;
  align-items: center;
  gap: var(--v2-space-5);
  margin: 0 calc(-1 * var(--v2-space-6));
  padding: var(--v2-space-4) var(--v2-space-6);
  background: linear-gradient(180deg, rgba(7, 30, 60, 0.99) 0%, rgba(5, 22, 46, 0.97) 100%);
  border-bottom: 1px solid var(--v2-hairline);
  box-shadow: 0 6px 14px rgba(1, 5, 14, 0.45);
}

/* D.4 — pruh kategorií: na telefonu jeden řádek s horizontálním scrollem */
@media (max-width: 640px) {
  .vr-mode-row {
    flex-wrap: nowrap;
    overflow-x: auto;
    overflow-y: hidden;
    scrollbar-width: none;
    margin-bottom: var(--v2-space-4);
    padding-bottom: var(--v2-space-3);
  }

  .vr-mode-row::-webkit-scrollbar {
    display: none;
  }

  .vr-mode-row > .select-chip {
    flex: 0 0 auto;
  }
}

/* D.5 — mřížka nastavení: zarovnání na horní hranu, ne na střed */
.vr-settings-grid {
  grid-template-columns: repeat(auto-fit, minmax(min(100%, 210px), 1fr));
  gap: var(--v2-space-4) var(--v2-space-5);
  align-items: start;
  align-content: start;
}

/* D.6 — labely u sliderů: čitelné, s tabulkovými číslicemi */
.vr-control {
  min-width: 0;
  gap: var(--v2-space-2);
  font-size: var(--v2-fs-sm);
  line-height: var(--v2-lh-snug);
  color: var(--v2-text);
  font-variant-numeric: tabular-nums;
}

.vr-control > span {
  display: block;
  padding-bottom: var(--v2-space-1);
  font-size: var(--v2-fs-sm);
  font-weight: 600;
  letter-spacing: 0.01em;
  color: var(--v2-text);
}

.vr-control input[type="range"] {
  width: 100%;
  margin: 0;
  min-height: 28px;
  accent-color: var(--v2-accent);
  cursor: pointer;
}

@media (pointer: coarse) {
  .vr-control input[type="range"] {
    min-height: var(--v2-tap);
  }
}

/* D.7 — stejná pravidla pro příbuzné modaly z téhož souboru */
.gesture-modal,
.drive-modal,
.ota-popup-card {
  border-color: var(--v2-edge-3);
  box-shadow: var(--v2-shadow-modal);
}
```

**Proč:**
- `max-height` je dnes `90 %` (`index.css:479`) a `vega2-responsive.css:44` cílí neexistující `.vr-settings-modal`. Nově je to `min(92dvh, 100dvh − safe-top − safe-bottom − 24 px)` na skutečné třídě.
- Sticky hlavička je dnes jen u `.panel-focused .panel-header` (`index.css:668`), u modalu chybí. Karta má `overflow: auto`, takže `position: sticky` funguje bez zásahu do TSX.
- `align-items: center` na `.vr-settings-grid` (`index.css:527`) svisle centruje `label.vr-control` v řádku — když má soused vyšší obsah, labely přeskočí o pár pixelů. `align-items: start` je jediná správná hodnota pro formulářovou mřížku.
- `input[type=range]` má dnes jen `accent-color` (`index.css:539`) bez šířky → výchozí ~129 px v Chromiu. `width: 100%` + `min-height` s 44 px na dotyku drží tap target.

**Známé omezení (bez úpravy zdrojáku neřešitelné):** `VrOverlaysAndModals.tsx:610` má inline `style={{ maxHeight: "92dvh" }}`. Inline styl přebije jakékoli CSS, takže na *této jedné* kartě se odečtení safe-area neuplatní. Řešení by bylo odstranit inline `maxHeight` (1 řádek v TSX) — mimo rozsah tohoto zadání, uvádím jako doporučení.

---

## 7. BLOK E — stereo karty (≥ 7 : 1)

**Cílové selektory:** `.stereo-card-head`, `.stereo-card-head > strong`, `.stereo-live-card > span`, `.stereo-live-card p`, `.stereo-live-card small`, `.stereo-live-card code`, `.stereo-card-head .panel-code-tag`.

```css
/* E.1 — jednotná výška hlavičky: 2 řádky × 1,15 = 31,05 px na každé kartě.
   Jednořádkový titulek drží stejnou výšku, takže hlavičky W01…W08 lícují. */
.stereo-card-head {
  align-items: center;
  flex-wrap: nowrap;
  gap: var(--v2-space-3);
  padding-bottom: var(--v2-space-2);
  border-bottom: 1px solid var(--v2-hairline);
}

.stereo-card-head > strong {
  display: -webkit-box;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 2;
  overflow: hidden;
  height: 2.3em;               /* 2 × 1,15 — výška je tím pevná */
  min-width: 0;
  flex: 1 1 auto;
  font-family: var(--font-display);
  font-size: 13.5px;           /* ponecháno z vega2-responsive.css:492 */
  line-height: 1.15;
  letter-spacing: var(--v2-track-caps);
  color: var(--v2-text-hi);
}

.stereo-card-head .panel-code-tag {
  flex: 0 0 auto;
  font-size: var(--v2-fs-2xs);
}

/* E.2 — dlouhé texty: zalomit, ne přetéct a tiše uříznout */
.stereo-live-card > span,
.stereo-live-card p {
  min-width: 0;
  overflow-wrap: anywhere;
  font-size: var(--v2-fs-sm);
  line-height: var(--v2-lh-snug);
  color: var(--v2-text);
}

.stereo-live-card > span > em {
  color: var(--v2-accent-hi);
  font-style: normal;
  font-weight: 700;
}

.stereo-live-card small {
  font-size: var(--v2-fs-xs);
  line-height: var(--v2-lh-snug);
  color: var(--v2-text-dim);
}

.stereo-live-card code {
  max-width: 100%;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: #8df3ff;
}

.stereo-live-card strong {
  color: var(--v2-text-hi);
}
```

**Kontrast — měřeno proti nejhoršímu případu** (karta 0,94 nad světlým záběrem `#c8d6e0`, `verify.mjs`):

| Prvek | Barva | Kontrast | Požadavek |
|---|---|---|---|
| `strong` (titulek) | `#eefcff` | **15,97 : 1** | ≥ 7 ✔ |
| `span` / `p` (tělo) | `#c9e6f5` | **12,87 : 1** | ≥ 7 ✔ |
| `small` (meta) | `#a6c6de` | **9,38 : 1** | ≥ 7 ✔ |
| `code` | `#8df3ff` | **13,09 : 1** | ≥ 7 ✔ |

Poznámka k pozadí: `.stereo-live-card` má dnes `background` shorthand ve `vega2-responsive.css:481–486` (0,94 / 0,92). Ten **nepřepisuji** — měření ukazuje, že 0,94 už 7 : 1 drží i se světlým záběrem. Zásah do pozadí by jen zabil vrstvu mřížky, kterou tam drží `index.css:7453`.

---

## 8. BLOK F — jemné oživení (2 prvky, žádné blikání)

**Cílové selektory:** `.hud-header::after`, `.cockpit-hud-layer .panel::before`.

```css
/* F.1 — optická osa hlavičky: 1px linka mezi levým a pravým křídlem.
   Statická, mění se jen opacity. .hud-header má position: relative
   (index.css:142) a ::after je volný. */
.hud-header::after {
  content: "";
  position: absolute;
  left: var(--v2-space-5);
  right: var(--v2-space-5);
  bottom: -2px;
  height: 1px;
  background: linear-gradient(90deg, transparent 0%, var(--v2-edge-2) 18%, var(--v2-edge-2) 82%, transparent 100%);
  opacity: 0.45;
  pointer-events: none;
  transition: opacity 0.2s ease;
}

.cockpit-hud-layer:focus-within .hud-header::after {
  opacity: 0.95;
}

/* F.2 — horní linka panelu při focusu: ::before je volný (::after nese
   rohové značky, index.css:7003). Linka sedí mezi nimi, ne přes ně. */
.cockpit-hud-layer .panel::before {
  content: "";
  position: absolute;
  inset: 0 0 auto 0;
  height: 1.5px;
  background: linear-gradient(90deg, transparent 0%, var(--v2-accent) 22%, var(--v2-accent-hi) 50%, var(--v2-accent) 78%, transparent 100%);
  opacity: 0;
  pointer-events: none;
  transition: opacity 0.22s ease;
  z-index: 3;
}

.cockpit-hud-layer .panel:hover::before {
  opacity: 0.4;
}

.cockpit-hud-layer .panel:focus-within::before {
  opacity: 0.9;
}

/* F.3 — respekt k systémovému nastavení i k vypínači aplikace */
@media (prefers-reduced-motion: reduce) {
  .hud-header::after,
  .cockpit-hud-layer .panel::before {
    transition: none;
  }
}
```

`.no-animations *::before/::after` (`index.css:7578–7591`) už dneska transition na 0,001 ms sráží, takže vypínač animací v nastavení funguje i na tyto dva prvky bez dalšího pravidla. Žádný `@keyframes`, žádná smyčka — jen dvě `opacity` s přechodem ≤ 220 ms.

---

## 9. Mapa použití (rychlý přehled)

| Komponenta | Dnes | Po změně |
|---|---|---|
| `.panel` radius / border / stín | 14px → 10px (2×), 1,5px → 1px (2×), 3 stíny | `--v2-radius-lg`, 1px `--v2-edge-2` + `--v2-edge-top`, `--v2-shadow-2` |
| `.panel` alpha | 0,44 (`6976`) / 0,52 (`#W07`) | `--v2-surface-2` = 0,72 pro oba |
| `.panel-title` | `clamp(9.5px,…,11.5px)` | `--v2-fs-sm` 12px |
| `.panel-header` padding | 4px 9px (`715`) i 4px 9px (`7045`) | `--v2-space-2` `--v2-space-4` |
| `.hud-wing` | radius 14, border 1,5px, 3 stíny | `--v2-radius-xl`, 1px, `--v2-shadow-1` |
| `.bottom-nav` | radius 16, border 1,5px, glow 26px | `--v2-radius-xl`, 1px, `--v2-shadow-2` |
| `.select-chip` | radius 8 → 6, alpha .35/.38, `active`=`hover` | 6px, `--v2-edge-1`, 5 různých stavů |
| `.icon-button` | 22×22, jen hover | + focus ring, pressed, disabled, 36px na dotyku (beze změny) |
| `.mobile-panel-pill` | 30px, radius 999, `active`=`hover` | + 5 stavů, `--v2-surface-1` |
| `.vr-settings-card` | `max-height: 90%`, padding 14/16 | `dvh` + safe-area, sticky hlavička |
| `.vr-settings-grid` | `align-items: center` | `start` + `align-content: start` |
| `.stereo-live-card` | 4 bloky, hlavička bez výšky | 1 blok, hlavička 2,3em, 7 : 1 |

---

## 10. Verifikace — co bylo skutečně spuštěno

| # | Co bylo spuštěno | Výsledek |
|---|---|---|
| 1 | `node .audit/tally.mjs src/index.css src/vega2-responsive.css` | 22 různých `border-radius`, 146 různých `border:`, **3** řádky s `:focus-visible`, 3 s `:disabled`, 20× `!important`; `index.css` 156 185 B / 7594 řádků |
| 2 | `node .audit/rhythm.mjs` | 58 různých rgba alf; šířky borderu 1px×156, 1,5px×25, 2,5px×4, 1,8px×1, 2px×1; 105 `box-shadow`; `.panel` v 5 blocích, `.stereo-live-card` ve 4 |
| 3 | `node .audit/contrast.mjs` | stávající poměry na tmavých površích (všechny texty ≥ 7 : 1 — kontrast není problém na tmavém pozadí, ale na světlém 3D záběru) |
| 4 | `node .audit/leak.mjs` | `.panel` @0,44 na světlém záběru = **4,00 : 1** (FAIL); pro 7 : 1 je třeba alfa ≥ **0,63**, pro 4,5 : 1 ≥ **0,49**; `.hud-wing` small @0,64 = **2,98 : 1** (FAIL), třeba ≥ 0,95 pro 7 : 1 |
| 5 | `node .audit/verify.mjs` | navržená paleta na navržených alfách: **0 selhání** ze 16 kombinací × 3 záběry; nejtěsnější pár `active` chip **6,14 : 1** (po úpravě inkoustu z `#04121f` na `#001018`); stereo karty 15,97 / 12,87 / 9,38 / 13,09 : 1 |

Metoda (pro reprodukci): WCAG 2.x relativní luminance + alfa kompozice `src-over`, záběry `#020813`, `#071933` (gradient z `index.css:55`) a `#c8d6e0` (světlý 3D záběr). Pomocné skripty (`tally.mjs`, `rhythm.mjs`, `contrast.mjs`, `leak.mjs`, `verify.mjs`) byly po změření smazány; čísla výše jsou výstupem jejich běhu v této session, ne odhadem.

**Co jsem nespustil:** žádný build ani vizuální regresi — plán nebyl aplikován, `src/vega2-visual.css` zatím neexistuje, takže není co kompilovat. `npm run build` / `vite build` jsem v této session nespustil. Rovněž jsem nezměřil reálné vykreslení v prohlížeči (žádný headless screenshot).

---

## 11. Rizika a otevřené body

1. **Témata.** Nová vrstva je pozdější než `.theme-*` pravidla. Remap tokenů (A.9) to řeší jen pro vlastnosti, které nová vrstva kreslí z tokenů. Kde téma nastavuje něco jiného (např. `.theme-oled-contrast .panel { background: rgba(2,6,14,.94) }`, `index.css:7572`), hodnota z nové vrstvy vyhraje — ověřit pohledem u každého ze tří témat.
2. **`.vr-rail-btn` 9,5 → 11 px** zvětší každé tlačítko railu zhruba o 4–6 px na šířku. V portrétu je rail scrollovatelný (`vega2-responsive.css:531`), v desktopu je v pravém slotu s `min-width: 0` → riziko oříznutí posledního tlačítka. Ověřit na 1280 px šířky.
3. **Sticky hlavička modalu** počítá s `padding-top: 0` na kartě. Command palette (`VrOverlaysAndModals.tsx:2872`) má inline `padding: 14`, takže negativní margin hlavičky o 2 px přeteče; `overflow-x: hidden` to ořízne, ale je to vidět jako 2px šev. Alternativa: hlavičku u palety nechat bez negativního marginu.
4. **`max-height` u app-settings karty** nepůjde přebít kvůli inline `maxHeight: "92dvh"` (`VrOverlaysAndModals.tsx:610`) — viz §6.
5. **`.panel` alpha 0,44 → 0,72** je nejvýraznější vizuální změna v celém plánu. Je to záměr (měřené 4,00 : 1 → 9,34 : 1), ale jde proti komentáři „lets 3D WebGL cockpit shine through“ (`index.css:6960`). Doporučuji potvrdit pohledem; záložní hodnota 0,63 drží 7 : 1 a prosvítá víc.
6. **Neznámé:** `appSettings.themePreset` může nabývat i jiných hodnot než tři pojmenované třídy (`Home.tsx:3413` skládá `theme-${…}`); pro neznámou hodnotu platí výchozí cyan tokeny, což je bezpečný fallback.

## 12. Záměrně mimo rozsah

- Návrh nové kompozice HUD (přeskládání panelů) — zadání je vizuální doladění, ne redesign layoutu.
- Úklid 5 definic `.panel` v `index.css` — cílem je nepřepisovat 156 kB, ne ho refaktorovat.
- Oprava mrtvého selektoru `.vr-settings-modal` přímo ve `vega2-responsive.css` — nová vrstva ho obchází, ale zdroj zůstává.
