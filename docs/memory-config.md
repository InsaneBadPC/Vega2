# Konfigurace paměti, modelů, pluginů a API prostředí

## 1. Konfigurace modelů (`config/models.yaml`)

Systém je zcela model-agnostický. Veškeré mapování rolí, timeoutů a fallback řetězců je v souboru `config/models.yaml`:

```yaml
roles:
  chat:
    primary: gemini-4-hydrogen
    fallbacks:
      - gemini-4-neon
      - gemini-3.1-flash-lite
      - local-vega-offline
  extractor:
    primary: gemini-3.1-flash-lite
    fallbacks:
      - local-heuristic-extractor
  curator:
    primary: gemini-4-neon
    fallbacks:
      - gemini-3.1-flash-lite
      - local-heuristic-curator
```

### Přepnutí modelu za běhu bez zásahu do kódu
- Změnou `config/models.yaml` nebo přes API `POST /api/models/switch` (`{ "role": "chat", "profile": "gemini-4-neon" }`) se aktivní model okamžitě přepne i uprostřed relace.
- Paměťové vrstvy, FTS5 index ani schválené skilly nejsou na žádném konkrétním modelu závislé a pokračují beze ztráty kontextu.

## 2. Proměnné prostředí a Feature Flag

| Proměnná / nastavení | Význam | Výchozí hodnota |
| --- | --- | --- |
| `AGENT_HOME` | Kořenový adresář pro Markdown paměť, skilly a `index.db` | `.agent-data` (v Termuxu `$HOME/.agent`) |
| `GEMINI_API_KEY` | Serverový API klíč pro Gemini (nikdy se neukládá v klientovi ani v paměti) | *(volitelné, bez něj funguje lokální offline engine)* |
| `MEMORY_ENABLED` | Výchozí stav feature flagu paměti (lze kdykoli přepnout v UI `Paměť ZAP/VYP`) | `true` |

## 3. Plugin Management (vlastní skripty v okně `W01`)

V levém kompaktním okně asistenta Vega (`W01` → záložka **Pluginy** → **+ Skript / Plugin**) nebo v šuplíku **Paměť & API** může uživatel přidávat a upravovat vlastní nástroje pomocí cesty ke skriptu:

- **Název pluginu:** normalizuje se na bezpečný `snake_case` identifikátor (např. `deploy_apk`).
- **Cesta ke skriptu (`scriptPath`):** podporuje `~/...`, relativní cesty nebo cesty v Termux `$PREFIX` (zakazuje shell metaznaky a `..` traversal).
- **Interpret (`interpreter`):** `auto` (automatická detekce dle přípony `.py` → `python3`, `.js`/`.mjs` → `node`, `.ts` → `npx tsx`, `.sh` → `bash`), nebo explicitní `bash`, `sh`, `zsh`, `python3`, `node`, `tsx`, `direct`.
- **Šablona argumentů (`argsTemplate`):** podporuje `{{param}}`, hodnoty se automaticky escapují (`shellEscapeSingle`).

Asistent Vega tyto pluginy okamžitě vidí ve svém kontextu a může je spouštět přes `run_installed_tool` i registrovat/aktualizovat nové přes `install_tool` (`runner: "script"`).

## 4. Konfigurovatelné prostředí API nástrojů

V šuplíku **Paměť & API** → záložka **API Prostředí** lze definovat vlastní pojmenované HTTP integrace:

- **Base URL + Path šablona:** např. `https://api.github.com` + `/repos/{{repo}}/releases/latest`.
- **HTTP metoda:** `GET`, `POST`, `PUT`, `DELETE`.
- **Vlastní hlavičky:** např. `Accept: application/vnd.github+json` (surové `Authorization` / `x-api-key` hlavičky se v prohlížeči neukládají).
- **Serverový token (`authEnvVar`):** název proměnné prostředí na backendu (např. `GITHUB_TOKEN`). Proxy `/api/assistant/fetch-proxy` bezpečně doplní `Authorization: Bearer <env>` pouze na straně serveru a **vždy blokuje** přístup k `GEMINI_API_KEY` i SSRF cíle (`localhost`, `127.0.0.1`, privátní rozsahy).
- **Timeout a stav:** nastavitelný timeout (1–20 s), přepínač zapnuto/vypnuto a tlačítko **Test** pro okamžité ověření.

## 5. Spuštění sdíleného MCP serveru

CLI agenti podporující MCP (např. Kilo Code, Claude/Gemini CLI) se mohou připojit ke sdílené paměti spuštěním:

```bash
AGENT_HOME="$HOME/.agent" npx tsx src/memory/mcpServer.ts
```
