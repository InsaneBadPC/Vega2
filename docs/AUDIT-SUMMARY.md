# Vega2 — souhrn auditu a stav oprav

**Datum:** 2026-11-29 · **Rozsah auditu:** celý repozitář `InsaneBadPC/Vega` (před rebrandem)
**Metoda:** statická analýza zdrojáků (čtení kódu, měření v prohlížeči), výpočty projekce
pro VR, kontrola CI pipeline. Každý nález má v dílčích reportech odkaz `soubor:řádek`.

Dílčí reporty:

| Report | Co pokrývá | Nálezů |
|---|---|---|
| [`AUDIT-backend.md`](AUDIT-backend.md) | `server.ts`, auth, rate limit, SSRF/shell, Firestore rules, CI | 20 |
| [`AUDIT-core.md`](AUDIT-core.md) | agent OS, tool registry, Termux, paměť, skilly, testy | 35 |
| [`AUDIT-ui.md`](AUDIT-ui.md) | layout portrét/landscape, safe-area, tap targety, a11y, výkon | 22 |
| [`AUDIT-vr.md`](AUDIT-vr.md) | stereoskopie, optika čoček, gyroskop, čitelnost ve VR | 24 |

Celkem **101 nálezů** (6 kritických, 33 vysokých, 42 středních, 20 nízkých).

---

## Rozsah, pokrytí a limity

Audit běžel ve čtyřech paralelních nezávislých revizích (jeden běh = jeden report).
Všechny čtyři doběhly s použitelným výstupem a jejich texty jsou v tomto repu
**beze změny** (velikosti odpovídají výstupům: 16 083 / 22 039 / 29 419 / 28 678 B):

| Report | Kdo/co ho vytvořil | Pokrytý rozsah |
|---|---|---|
| `AUDIT-backend.md` | revize backendu a CI | `server.ts`, `serverAuth`, `ssrfGuard`, `shellGuard`, `rateLimit`, `errorReporting`, Firestore rules, `Dockerfile`, workflow |
| `AUDIT-core.md` | revize jádra a paměti | `agentOs`, tool registry, `termux`, `memory/*`, `useVegaAssistant`, existující testy |
| `AUDIT-ui.md` | revize UI/UX | `Home.tsx` (po částech), všech 9 komponent, `index.css`, `index.html`, `AndroidManifest.xml` |
| `AUDIT-vr.md` | revize stereoskopie | `VrCockpitCanvas`, `VrDeskWorkspace`, `VrOverlaysAndModals`, `vrGyro`, `powerFeatures` (optika), `index.css` (stereo vrstvy) |

**Co v auditu není pokryté** (a proč):
- **Žádné měření na skutečném VR boxu.** Optické parametry (`k1`, `k2`, FOV čočky) jsou
  odvozené z dokumentace výrobců a výpočtů, ne z měření konkrétní čočky. Kalibrace
  zůstává na uživateli (mřížka v aplikaci).
- **Žádný běh na fyzickém Android zařízení / v Termuxu.** Native bridge
  (`TermuxBridgePlugin`) byl kontrolovaný jen staticky; reálné chování `RUN_COMMAND`
  a oprávnění ověřené není.
- **`Home.tsx` (262 KB) nebyl čtený řádek po řádku** — revize ho procházela po
  oblastech (hlavička, dashboard, stereo, panely). Skryté chyby uvnitř jednotlivých
  panelů tedy možné jsou.
- **Žádný penetrační test ani licence/PR audit.** Bezpečnostní nálezy jsou z čtení kódu,
  ne z ověřeného exploitu.
- **Opraveno je ~25 z 101 nálezů** (viz tabulky níže). Zbytek je popsaný, ne opravený —
  seznam otevřených věcí je záměrně součástí tohoto dokumentu, ne slib, že je hotovo.

## Co je opravené ve verzi 2.0

### Stereoskopické VR (nejvyšší dopad)
| ID | Nález | Oprava |
|---|---|---|
| G-01 | 3D scéna jde do čoček bez pre-distortion (`StereoEffect` umí jen scissor) | `src/vr/stereo.ts` — `StereoLensRenderer` s per-eye render targety a Brownovým warpem (`k1`, `k2`), CA a vignette v shaderu |
| G-02 | „Korekce čoček“ je jen afinní `scale()` + `border-radius` | `scale()` z DOM půlek odstraněn; optiku řeší GPU, DOM má jen vignette masku |
| G-03 | FOV nezávisí na aspectu půlky (na výšku 19,9°) | `vFov = 2·atan(tan(FOV_čočky/2) / a_půlky)` |
| G-04 | Žádný zámek orientace, stereo funguje i na výšku | `screen.orientation.lock('landscape')` + brána „Otoč telefon na šířku“ |
| G-05 | `camera.focus = 10 m` → kokpit vychází o 31 % dál | off-axis projekce s `focus = ∞` (paralelní kamery) |
| G-06 | IPD se aplikuje dvakrát a nekompatibilně (3D vs. DOM +7 px) | `dx = f_px · (IPD/2) / z_ui` — jedna fyzikální jednotka |
| G-07 | `.stereo-overlay` měl `pointer-events: none` → drag ani tap nefungoval | `auto` + `touch-action` |
| G-09 | Karty 100 px, text 8,5–9,5 px, přetečení o 36 px | karty 2 na půlku, min. 84/112 px, text 11–13,5 px, inset `clamp()` |
| G-15 | `devicePixelRatio` cap 2 → −27 % rozlišení | per-eye RT v `min(dpr, 3)` |
| G-17 | `text-shadow` s RGB posunem jako „chromatická aberace“ rozostřuje text | CA jen v optickém passu |
| G-20 | 2px svítící divider uprostřed zorného pole | 1 px, tmavý, bez glow |
| G-22 | Debug popisky „L OKO · IPD · úhly“ v každém oku | skryto |
| G-24 | Displej v boxu usíná | `navigator.wakeLock` při vstupu do stereo režimu |

### UI na telefonu
| ID | Nález | Oprava |
|---|---|---|
| P01 | `user-scalable=no` (WCAG 1.4.4) | zoom povolen, `viewport-fit=cover` |
| P02 | 0× `safe-area-inset` při edge-to-edge | `env(safe-area-inset-*)` v shellu, HUD, docku, modalech |
| L01 | Landscape downscale 0,44–0,51× → text 5–6 px | režim `is-landscape-phone` (reálné pixely, kompozice překlopená) |
| L02 | Panely 95–110 px fyzicky | jednosloupcový dashboard, aktivní okno nahoře |
| P13 | Horní chrome 340 px (>50 % displeje) | 182 px v portrétu (rail na jeden řádek, telemetrie skrytá) |
| P04 | Mrtvé selektory `.vega-input-row` | doplněno `.vega-command-bar` (40 px, 15 px) |
| P05/P06 | 22–30 px tap targety | 40 px příkazová lišta, přepínač panelů, 44 px mobilní navigace |
| L04 | Stereo karty přetékají | viz G-09 |
| L06 | Modal `max-height: 88vh` | `calc(100dvh - …)` + safe-area |

### Rebrand a build
- `ai.insane.agentvr` → `cz.insanebadpc.vega2`, Java balíčky, `namespace`, `applicationId`.
- Nová ikona (adaptivní + monochrome + splash + favicony), generátor v `tools/icon/make_icon.py`.
- Plný Android projekt v repu, podpis z env proměnných, CI bez `cap add` a `sed` patchů.
- `versionCode` se odvozuje od `github.run_number` (monotónní, žádný downgrade).

---

## Co zůstává otevřené (roadmapa)

Seřazeno podle rizika. Detaily a konkrétní opravy jsou v dílčích reportech.

### Kritické — bezpečnost backendu
1. **B-01** `server.ts` — CORS povolí Origin, jehož host odpovídá hlavičce `Host`, a loopback
   je bez tokenu → DNS rebinding = RCE přes `/api/termux/exec`. Oprava: pevný allowlist
   originů + token i pro loopback.
2. **B-02** `server.ts` — za cloudflared/nginx je každý remote `127.0.0.1`, token se nikdy
   nevyžaduje. Oprava: `app.set("trust proxy", 1)` + důvěryhodný proxy allowlist.
3. **C-01** `assistantSecurity.ts` — `find . -exec rm -rf {} +`, `find -delete` a
   `git branch -D` projdou jako Tier 0 bez potvrzení. Oprava: rozšířit destruktivní matici.
4. **C-02** `workspaceStore.ts` — simulovaný `npm run build` vrací hardcoded „✓ built“
   a UI z toho uzavře úkol. Oprava: stavět na reálném výstupu Termuxu.

### Vysoké
5. **B-03** fetch-proxy pošle `GEMINI/OPENAI` klíč na URL klienta; `authHeaderName` bez validace.
6. **B-04** `freeCloudLlm.ts` — `fetch` bez `redirect: "error"` → SSRF obejde `isPublicResolvedUrl`.
7. **B-06** 12 MB JSON se parsuje před rate limiterem i auth.
8. **C-03** 9× „ověřený“ SHA-256 složený z cyklu `1..f`; test kontroluje jen délku.
9. **C-04** bez nativního bridge se každý příkaz posílá na cizí `run.app` `/exec`.
10. **G-10** recentering gyroskopu odečítá Eulerovy úhly místo kvaternionu (`q_zero⁻¹ · q_now`).
11. **G-11** damping gyra 154 ms (cíl < 20 ms) — nejčastější příčina nevolnosti ve VR.
12. **G-19** `setGyroPose` 28×/s re-renderuje celý `Home` (6 081 řádků) — pose patří do refu
    a CSS proměnných.

### Střední
13. **G-12** `deviceorientation` místo `deviceorientationabsolute` + fúze s gyroskopem (drift).
14. **G-13** kalibrace gyra se nezruší při otočení displeje → skok ~90°.
15. **G-14** head yaw mapován na translaci kamery, ne rotaci.
16. **G-18** WebXR bez `dom-overlay` → HUD v immersive režimu zmizí.
17. **G-08** mono chrome (hand cursor, toasty, lišta) není per-eye → binokulární rivalita.
18. **L03** modaly jsou `position: absolute` uvnitř `.vr-stage` s `overflow: hidden`.
19. **P11** celý panel má `onClick` = maximalizovat, bez rozlišení tap/scroll.
20. **P07** `VrDeskWorkspace` v portrétu dostane jen `transform`, ne width/height → 1440×810
    na 390px displeji.

### Nízké / dluh
21. **P03** drobné texty v panelech W01 (Pluginy/Paměť/Audit) 7–8 px i v portrétu.
22. **P12** `ErrorBoundary` mluví anglicky a používá jiný vizuál.
23. **P08/P10** 6 položek bottom-nav na 390 px je moc (text se ellipsuje).
24. **Výkon 3D**: 109 meshů / 27 materiálů → 218 draw callů ve stereu; chybí merge/instancing.
25. **Chybí testy pro `server.ts`** (0 testů na 1 300 řádků backendu).

---

## Doporučené pořadí další práce

1. **Bezpečnostní blok** (B-01, B-02, B-03, B-04, C-01, C-02) — jeden PR, doplnit testy.
2. **Pose mimo React + přímé gyro** (G-19, G-11) — největší dopad na pohodlí ve VR.
3. **Kvaternionový recentering + absolutní orientace** (G-10, G-12, G-13).
4. **Per-eye chrome a modaly** (G-08, L03) — dokončení VR režimu.
5. **Výkon scény** (merge podle materiálu, dynamický resolution scale).
