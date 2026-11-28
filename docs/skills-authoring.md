# Tvorba a schvalování procedurálních skillů (`SKILL.md`)

Procedurální paměť je uložena jako sada čitelných složek v `$AGENT_HOME/skills/<nazev-skillu>/SKILL.md`.

## 1. Formát souboru `SKILL.md`

Každý skill má YAML frontmatter následovaný stručným procedurálním návodem (ideálně do 200 tokenů, aby se spolehlivě vešel do pre-turn rozpočtu):

```markdown
---
name: apk-release-verify
description: Ověří unit testy, lint a připravenost Android APK před vydáním
triggers:
  - apk
  - release
  - build
  - kontrola
status: active
has_scripts: false
permissions: []
approved_hash: null
created_at: 2026-05-01T10:00:00.000Z
updated_at: 2026-05-01T10:00:00.000Z
---

# Postup ověření APK vydání
1. Spusť unit testy (`npx tsx --test src/lib/*.test.ts src/memory/memorySystem.test.ts`).
2. Ověř TypeScript lint (`npm run lint`) a produkční sestavení (`npm run build`).
3. Zkontroluj, že `versionCode` a `APP_VERSION` se zvyšují v `.github/workflows/build-apk.yml`.
```

## 2. Pravidla routování a rozpočtu

- FTS5 router porovnává dotaz uživatele proti `name`, `description`, `triggers` a obsahu skillu.
- Do systémového promptu se v každém tahu vloží **maximálně 1 skill** (pouze pokud má stav `active` nebo `probation`, nikdy `draft` nebo `disabled`).
- Celý katalog skillů se nikdy do promptu nesype.

## 3. Bezpečnostní brána pro skriptované skilly (`has_scripts: true`)

Pokud skill obsahuje spustitelné soubory v podadresáři `scripts/` (např. `scripts/audit.sh`):

1. Frontmatter musí deklarovat `has_scripts: true` a explicitní seznam oprávnění v `permissions` (např. `["read_workspace", "run_shell"]`).
2. Nový nebo upravený skriptovaný skill má vždy stav **`draft`** a **nikdy se neaktivuje automaticky**.
3. Uživatel v UI (`Paměť & API` → **Skilly**) zkontroluje název, seznam oprávnění a vypočtený **SHA-256 otisk** obsahu adresáře `scripts/`.
4. Kliknutím na **Schválit skript** se aktuální SHA-256 otisk zapíše do `approved_hash` a stav se přepne na `active`.
5. **Ochrana proti podvržení (tamper detection):** Před každým spuštěním funkce `verifySkillExecutionGate()` přepočítá SHA-256 ze všech souborů v `scripts/`. Pokud se hash neshoduje s `approved_hash`, skill je **okamžitě zablokován a ponížen zpět na `draft`**, dokud jej uživatel znovu neschválí.

## 4. Automatické návrhy a životní cyklus textových skillů

- **Návrh (`skill_propose` nebo detektor vzorců):** Pokud se podobná sekvence akcí zopakuje ≥ 3× (nebo úspěšný úkol vyžadoval ≥ 5 kroků), kurátor vytvoří návrh `SKILL.md` v režimu `probation` (pro čistě textový skill) nebo `draft` (pokud má skripty).
- **Povýšení:** Po 3 úspěšných použitích bez selhání přechází textový skill z `probation` → `active`.
- **Automatické vypnutí:** Při ≥ 2 selháních a chybovosti ≥ 50 % se skill přepne na `disabled`. Uživatel jej může kdykoli ručně zapnout/vypnout v záložce **Skilly**.
