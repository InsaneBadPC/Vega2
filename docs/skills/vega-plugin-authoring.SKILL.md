---
name: vega-plugin-authoring
title: Tvorba, ověřování a instalace pluginů a CLI agentů pro Vegu
description: Kompletní metodika a schéma pro vytváření, bezpečnostní kontrolu, smoke-testování a instalaci všech 5 typů dynamických pluginů (script, package, shell, http, js) a registraci vlastních CLI agentů v aplikaci Vega AI Agent VR.
triggers:
  - plugin
  - pluginy
  - vytvorit plugin
  - instalace nastroje
  - install_tool
  - skript
  - rozšíření
  - cli agent
status: active
has_scripts: false
permissions:
  fs_read:
    - ~/.agent/skills
  exec: []
---

# Tvorba a instalace pluginů pro Vegu (`vega-plugin-authoring`)

Vega disponuje vestavěným pluginovým enginem (`vegaDynamicTools.ts`), který umožňuje za běhu vytvářet, ověřovat a spouštět **5 typů dynamických pluginů** přímo v okně **W01 → Pluginy** nebo v centru **Paměť, Skilly & API → Skripty & Pluginy**.

## 1. Pět podporovaných typů pluginů (`runner`)

1. **`script` (Lokální skript v Termuxu — `.sh`, `.py`, `.js`, `.ts`)**
   - Spouští skript uložený v projektu nebo v Termuxu s automatickým výběrem interpretu (`auto`, `bash`, `sh`, `python3`, `node`, `tsx`).
   - Automaticky prochází kontrolou spustitelnosti přes Termux `which` / `command -v` a `test -x` (`buildScriptWhichCheckCommand`).
   - Příklad volání `install_tool`:
     ```json
     {
       "name": "install_tool",
       "args": {
         "name": "deploy_check",
         "title": "Kontrola Deploye",
         "description": "Ověří stav git větve a buildu pomocí lokálního bash skriptu",
         "runner": "script",
         "scriptPath": "./scripts/deploy-check.sh",
         "interpreter": "bash",
         "argsTemplate": "--env {{env_sh}}"
       }
     }
     ```

2. **`package` (Balíček v Termuxu — `pkg`, `npm`, `pip`, `cargo`)**
   - Nainstaluje ověřený CLI balíček přes zvolený správce balíčků (s ochranou proti shell injection) a zaregistruje šablonu příkazu.
   - Příklad volání `install_tool`:
     ```json
     {
       "name": "install_tool",
       "args": {
         "name": "ripgrep_search",
         "title": "Ripgrep Rychlé Hledání",
         "description": "Bleskové hledání v kódu přes rg",
         "runner": "package",
         "packageManager": "pkg",
         "packageName": "ripgrep",
         "commandTemplate": "rg -n {{query_sh}} ."
       }
     }
     ```

3. **`shell` (Šablona příkazu pro Termux / Sandbox terminál)**
   - Vytvoří znovupoužitelný příkaz s bezpečnou shell-escaped interpolací `{{param_sh}}`.
   - Příklad volání `install_tool`:
     ```json
     {
       "name": "install_tool",
       "args": {
         "name": "git_shortlog_stats",
         "title": "Git Statistika Autorů",
         "description": "Vypíše počet commitů podle autorů",
         "runner": "shell",
         "commandTemplate": "git shortlog -sn --no-merges"
       }
     }
     ```

4. **`http` (Veřejný REST API / Webhook plugin)**
   - Volá externí HTTPS/HTTP endpoint (`GET` nebo `POST`) s automatickou SSRF ochranou (`isPublicHttpUrl` blokuje privátní IP a localhost).
   - Příklad volání `install_tool`:
     ```json
     {
       "name": "install_tool",
       "args": {
         "name": "npm_pkg_info",
         "title": "NPM Registry Info",
         "description": "Načte metadata balíčku z registry.npmjs.org",
         "runner": "http",
         "httpMethod": "GET",
         "urlTemplate": "https://registry.npmjs.org/{{pkg_url}}/latest"
       }
     }
     ```

5. **`js` (Sandboxed JavaScript výpočetní plugin)**
   - Běží v izolovaném JS kontextu se zastíněnými globálními objekty (`window`, `document`, `localStorage`, `eval` jsou nedostupné).
   - Příklad volání `install_tool`:
     ```json
     {
       "name": "install_tool",
       "args": {
         "name": "json_formatter",
         "title": "JSON Validátor & Formátovač",
         "description": "Zvaliduje a naformátuje JSON řetězec",
         "runner": "js",
         "jsCode": "const parsed = JSON.parse(args.input || '{}'); return JSON.stringify(parsed, null, 2);"
       }
     }
     ```

## 2. Povinný 4-krokový bezpečnostní postup Vegy při tvorbě pluginu

1. **Vyhledání a návrh (`tool_search` & `tool_inspect`)**:
   - Nejprve zkontroluj, zda vhodný nástroj už není v katalogu (`tool_search`, `tool_inspect`, `tool_list`).
2. **Návrh instalace (`install_tool` — Riziko Úrovně 3)**:
   - Každý nový plugin prochází schvalovací kartou uživatele v okně **W01**, která zobrazuje přesný manifest, runner a příkaz/kód.
   - Nikdy nepoužívej `curl ... | sh` ani `wget ... | bash` (bezpečnostní brána je automaticky zablokuje).
3. **Automatický Smoke Test (`tool_test`) a Rollback**:
   - Ihned po schválení aplikace automaticky spustí `runPluginSmokeTest`. Pokud smoke test selže, plugin se automaticky odinstaluje (rollback) a ohlásí diagnostiku.
4. **Spouštění a automatické triggery (`run_installed_tool`)**:
   - Nainstalovaný plugin lze spouštět hlasem/chatem přes `run_installed_tool`, tlačítkem ▶ v okně W01 nebo navázat na automatickou událost (`on-commit`, `on-file-save`, `on-error`, `on-charge`, `interval-5m`).
