# Vega2 — ověření funkcí (2026-11-29)

Ověřeno na běžícím backendu (`npm run dev`, `http://127.0.0.1:3000`) v Chromiu
s viewportem 438×676 (telefon na výšku) a simulovaným 760×360 (telefon na šířku).

## Backend — 25/25

| Test | Výsledek |
|---|---|
| `GET /api/health` | 200, vrací providera, modely, 25 nástrojů |
| `GET /api/memory/state`, `/vectors?q=` | 200 |
| `POST /api/memory/toggle`, `/items`, `/rebuild`, `/episode`, `/consolidate` | 200 |
| `POST /api/skills/propose`, `/:name/status`, `/:name/approve` | 200 |
| `POST /api/models/switch` (platný i neplatný profil) | 200 / 400 |
| `GET /api/termux/ping` | 200 |
| `POST /api/termux/exec` (`echo`, i blokovaný `rm -rf /`) | 200, blokace hlásí code 126 |
| `POST /api/termux/verify-script` | 400 s vysvětlením u neplatné cesty |
| `POST /api/assistant/fetch-proxy` (veřejná URL / loopback) | 200 / 400 (SSRF guard) |
| `POST /api/assistant/test-llm`, `/chat` | 200, odpověď z Free Cloud LLM |
| `POST /api/assistant/tts` bez klíče | **501** `tts_not_configured` + `fallback: browser-speech-synthesis` |
| `POST /api/assistant/transcribe` (prázdné audio) | 400 |
| `GET /api/neexistuje` | **404 JSON** (dřív vracel HTML SPA) |
| `GET /` | 200, SPA |

## UI — všech 49 ID

- Přítomno: **22/22 B**, **16/16 C**, **9/9 W** (`data-element-id`, `#W01`–`#W09`).
- Kliknuto: 38 akčních prvků, **0 výjimek, 0 chyb v konzoli**.
- Explicitně ověřené chování:
  - `B01` obnoví všech 9 panelů, `C11`–`C16` zavřou W01–W05 a W08 (počet panelů −1).
  - `B08/B09/B10` přepnou agenta (Kilo Code → Antigravity → Kilo Code).
  - `B06` nová relace: 3 → 4 uložené relace, badge se aktualizuje.
  - `B05/B22` otevřou modální nastavení; `B11` historii sessions.
  - `B12/B13/B14` otevřou Nástroje / Git / Soubory s očekávaným obsahem.
  - `B16` odešle zprávu z příkazové lišty.
  - `B17`–`B21` přepínají spodní dok (aktivní třída + `panel-targeted`).
  - `B04`, `B15` zaměří terminálový vstup `#C19`.
  - `C05` přepne stream, `C08` shell, `C10` °C/°F, `C06` mikrofon bez pádu.
  - `C01`–`C04` vypíšou detail sítě/displeje/signálu.

## Rozložení

| Režim | Naměřeno |
|---|---|
| Portrét 438×676 | hlavička 182 px, dashboard 333 px, dok 100 px, přepínač oken 44 px, scale 1 |
| Telefon na šířku 760×360 | `is-landscape-phone`, hlavička **44 px**, dashboard 189 px, dok **58 px**, scale 1 (dřív 0,48×) |

## VR stereo

- `StereoLensRenderer`: 2 render targety, warp shader, obě půlky se vykreslují.
  **Nalezena a opravena chyba:** `autoClear` při skládání mazal první polovinu →
  levé oko bylo černé.
- Výchozí režim po vstupu do stereo je `3d-model` (je vidět kokpit), lišta je sbalená,
  optika `vr-box-2` (dřív `none`).
- Gaze dwell už nevyskakuje z VR do HUD (dřív po 1,2 s otevřel panel a vrátil 2D UI).
- IPD se neaplikuje dvakrát: 64 mm → ±1,41 px disparita HUD; 74 mm → posun zůstává
  v jednotkách px (dřív ±11,9 px, protože se IPD sčítalo s optickým posunem).
- FOV je omezené na 118°; na výšku (aspect půlky 0,32) by jinak vyšlo 174°.

## Terminál a backend

- `echo vega2-live` zadané do W09 (`#C19`) se provede přes `POST /api/termux/exec`;
  server zapíše `[exec-audit] ... status=ok` a terminál vypíše `vega2-live`.
- Veřejný Cloud Run fallback (`...run.app/api/termux`), na který se dřív posílaly
  příkazy, když nebyl nativní bridge, je **odstraněn** — příkazy zůstávají na zařízení
  nebo na vlastním backendu.
- `ASSISTANT_BACKEND_URL` (repository variable) umí do APK zabudovat cloudový backend;
  bez ní APK míří na `http://127.0.0.1:3000` v Termuxu (cleartext na loopback povolen
  v `network_security_config.xml`).

## Reálný build a reálný zápis (2026-11-29, druhé kolo)

Nahrazeno simulaci:

| Co | Dřív | Teď | Důkaz |
|---|---|---|---|
| `npm run lint/build` v terminálu | natvrdo „✓ built“ | skutečný `npm run <skript>` na backendu | W09: `> vega2@2.0.0 lint` … `✓ lint hotov za 10526 ms`; API test: build exit 0 za 37,5 s |
| Přijetí diff hunk (W08 „Přijmout“) | jen React state | zápis na disk (`PUT /api/workspace/file`) | notice „Zapsáno na disk: src/agent/worker.ts (411 B)“, soubor na disku, log `[workspace] write` |
| AI patch (`applyAgentRefactorPatch`) | jen state | zápis na disk, fallback do `.vega2-sandbox/` | kód + API test zápisu/čtení |

Nové API (`server.ts`): `GET /api/workspace/list|file|status`, `PUT /api/workspace/file`,
`POST /api/workspace/build` (allowlist build/lint/test/typecheck, timeout 180 s, reálné
stdout/stderr/exitCode). Cesty se resolvují proti kořeni repa; `..`, absolutní cesty,
UNC, `.git`, `.ssh` a řídicí znaky jsou odmítnuté (testy: `src/lib/workspaceFs.test.ts`, 4/4).

## Modální obrazovky

| Modál | Ovládacích prvků | Výsledek |
|---|---|---|
| Nastavení (B05) | 66 (7 záložek, 5 témat, 7 přepínačů, 8 sliderů, export/import zálohy) | 41/47 tlačítek s měřitelnou reakcí; zbytek jsou akce bez DOM změny (IPD ±, reset kamery, kopírování do schránky) |
| VR nastavení (B22) | 49 | záložky, optika, kalibrace IPD +0,5 reagují |
| Drive & Sheets | 2 (zavřít, Sign in with Google) | modal se otevře; bez OAuth nelze dál ověřit |
| Průvodce gesty | otevře se, obsah 4 karet | tlačítka bez chyb |
| W01 záložky | Pluginy / Paměť / Audit / Chat / Hlas | každá vykreslí obsah |

## Co ověřit nešlo (chybí hardware)

- Gyroskop a `deviceorientation` (desktop bez senzoru), WebXR session (bez headsetu).
- Mikrofon a kameru se skutečným oprávněním v Androidu.
- Nativní `TermuxBridge` (RUN_COMMAND, instalace APK) — jen statická kontrola.
- Firebase / Google Drive (OAuth přihlášení) a end-to-end volání nástrojů LLM.
