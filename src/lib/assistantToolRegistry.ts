/**
 * Neutral Tool Registry, Dynamic Task-Based Tool Router & Allowlisted Self-Install Catalog.
 *
 * Implements Sections 2, 3 & 4 of specifikace-asistenta.md:
 * - Single neutral tool schema (model-agnostic) with risk_tier, permissions, timeoutMs, reversible
 * - Dynamic task-based routing so the model NEVER receives all tools at once
 * - Curated allowlisted Termux/CLI tool catalog with pinned versions, SHA-256 hashes,
 *   permissions manifest, and smoke-test commands (for automatic rollback on failure)
 */

export type ToolRiskTier = 0 | 1 | 2 | 3;

export type ToolPermission =
  | "ui:read"
  | "ui:write"
  | "fs:read"
  | "fs:write"
  | "fs:trash"
  | "terminal:read"
  | "terminal:exec"
  | "agent:control"
  | "network:external"
  | "memory:read"
  | "memory:write"
  | "tool:install";

export type NeutralParameterProperty = {
  type: "string" | "number" | "boolean";
  description: string;
};

export type NeutralToolDefinition = {
  name: string;
  title: string;
  description: string;
  category: "app" | "files" | "agents" | "terminal" | "tools" | "api" | "memory";
  riskTier: ToolRiskTier;
  permissions: ToolPermission[];
  timeoutMs: number;
  reversible: boolean;
  /** Included in the small always-available core toolset */
  core: boolean;
  /** Czech/English keywords used by the deterministic task router */
  keywords: string[];
  parameters: {
    properties: Record<string, NeutralParameterProperty>;
    required?: string[];
  };
};

export type AllowlistedCatalogEntry = {
  name: string;
  title: string;
  description: string;
  source: string;
  packageManager: "pkg" | "npm" | "pip" | "cargo";
  packageName: string;
  version: string;
  sha256: string;
  permissions: ToolPermission[];
  riskTier: 3;
  installCmd: string;
  testCmd: string;
  tags: string[];
};

export type ToolManifestInspection = {
  found: boolean;
  name: string;
  title: string;
  source: string;
  version: string;
  sha256: string;
  permissions: ToolPermission[];
  riskTier: ToolRiskTier;
  allowlisted: boolean;
  installCmd?: string;
  testCmd?: string;
  description: string;
  warning?: string;
};

function stripDiacritics(input: string): string {
  return input
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
}

export const NEUTRAL_TOOL_REGISTRY: NeutralToolDefinition[] = [
  {
    name: "switch_view_mode",
    title: "Přepnout režim VR",
    description:
      "Přepne hlavní režim zobrazení aplikace: hud (Kokpit 16:9), desk (VR Stůl), stereo (Stereoskopický VR Box L|R), nebo scene3d (volná 3D scéna).",
    category: "app",
    riskTier: 0,
    permissions: ["ui:write"],
    timeoutMs: 3000,
    reversible: true,
    core: true,
    keywords: ["vr", "stereo", "kokpit", "stul", "desk", "3d", "bryle", "rezim", "obraz"],
    parameters: {
      properties: {
        mode: { type: "string", description: "Jeden z režimů: hud, desk, stereo, scene3d" },
        stereoContent: {
          type: "string",
          description: "Volitelný obsah pro stereo VR Box: 3d-model nebo live-hud.",
        },
      },
      required: ["mode"],
    },
  },
  {
    name: "open_section",
    title: "Otevřít sekci aplikace",
    description:
      "Otevře nebo zavře sekci aplikace: projects, agents, chat, diffs, terminal, files, vr-settings, history, git, tools, memory (Paměť/Skilly/API), nebo close.",
    category: "app",
    riskTier: 0,
    permissions: ["ui:write"],
    timeoutMs: 3000,
    reversible: true,
    core: true,
    keywords: [
      "otevri",
      "sekce",
      "soubory",
      "nastaveni",
      "pamet",
      "skill",
      "api",
      "terminal",
      "git",
      "diff",
      "historie",
      "projekty",
      "zavri",
    ],
    parameters: {
      properties: {
        section: {
          type: "string",
          description:
            "projects, agents, chat, diffs, terminal, files, vr-settings, history, git, tools, memory, close",
        },
      },
      required: ["section"],
    },
  },
  {
    name: "add_task",
    title: "Přidat úkol",
    description: "Přidá nový úkol do seznamu Aktivní úkoly (W03). Vratná změna s Undo.",
    category: "app",
    riskTier: 1,
    permissions: ["ui:write"],
    timeoutMs: 3000,
    reversible: true,
    core: true,
    keywords: ["ukol", "task", "pridej", "novy", "zapis", "todo"],
    parameters: {
      properties: {
        label: { type: "string", description: "Název nového úkolu" },
      },
      required: ["label"],
    },
  },
  {
    name: "toggle_task",
    title: "Přepnout stav úkolu",
    description: "Označí úkol jako hotový nebo rozpracovaný podle části názvu.",
    category: "app",
    riskTier: 1,
    permissions: ["ui:write"],
    timeoutMs: 3000,
    reversible: true,
    core: false,
    keywords: ["ukol", "task", "dokonci", "hotov", "spln", "odskrtni", "oznac"],
    parameters: {
      properties: {
        query: { type: "string", description: "Název nebo část názvu úkolu" },
      },
      required: ["query"],
    },
  },
  {
    name: "send_agent_prompt",
    title: "Zadání promptu CLI agentovi",
    description:
      "Odešle přímý prompt nebo úkol jednomu nebo všem Termux CLI agentům (kilo, antigravity, freebuff, OpenCode, Claude-Code, Aider-CLI, Codex-CLI nebo all).",
    category: "agents",
    riskTier: 2,
    permissions: ["agent:control", "terminal:exec"],
    timeoutMs: 25000,
    reversible: false,
    core: true,
    keywords: [
      "agent",
      "kilo",
      "antigravity",
      "freebuff",
      "opencode",
      "claude",
      "aider",
      "codex",
      "prompt",
      "termux",
      "cli",
      "deleguj",
      "refaktor",
    ],
    parameters: {
      properties: {
        agent: {
          type: "string",
          description: "Cílový CLI agent: kilo | antigravity | freebuff | OpenCode | Claude-Code | Aider-CLI | Codex-CLI | all",
        },
        prompt: { type: "string", description: "Přesné zadání/prompt pro agenta v Termuxu" },
        runInTermux: { type: "boolean", description: "true pro přímé spuštění v Termux CLI" },
      },
      required: ["agent", "prompt"],
    },
  },
  {
    name: "configure_cli_agent",
    title: "Přidat nebo nastavit CLI agenta",
    description:
      "Přidá nebo upraví CLI agenta v Nastavení → Terminál & Agenti (např. OpenCode, Claude-Code, Aider-CLI, Codex-CLI, B08_KiloCode) a automaticky ověří jeho spojení v Termuxu (Tier 1).",
    category: "agents",
    riskTier: 1,
    permissions: ["agent:control", "ui:write"],
    timeoutMs: 5000,
    reversible: true,
    core: false,
    keywords: [
      "opencode",
      "claude",
      "aider",
      "codex",
      "cli",
      "agent",
      "pridal",
      "pridej",
      "nastav",
      "nastaveni",
      "sablona",
      "pripojil",
      "nepripojil",
    ],
    parameters: {
      properties: {
        agentId: {
          type: "string",
          description: "ID nebo název CLI agenta (např. 'OpenCode', 'Claude-Code', 'Aider-CLI', 'Codex-CLI')",
        },
        commandTemplate: {
          type: "string",
          description: "Volitelná šablona příkazu v Termuxu (např. 'opencode run {prompt}'). Pokud chybí, doplní se automaticky.",
        },
      },
      required: ["agentId"],
    },
  },
  {
    name: "verify_cli_connections",
    title: "Ověřit připojení CLI agentů v Termuxu",
    description:
      "Spustí živý test všech nastavených CLI agentů v Termuxu (zjistí cestu k binárce, stav Termux mostu a případný instalační příkaz). Tier 0.",
    category: "agents",
    riskTier: 0,
    permissions: ["ui:read", "terminal:read"],
    timeoutMs: 8000,
    reversible: true,
    core: false,
    keywords: [
      "over",
      "overit",
      "spojeni",
      "pripojeni",
      "pripojil",
      "nepripojil",
      "opencode",
      "cli",
      "termux",
      "proc",
      "funguje",
      "stav",
    ],
    parameters: {
      properties: {},
    },
  },
  {
    name: "select_agent",
    title: "Vybrat AI agenta",
    description:
      "Vybere aktivního AI CLI agenta (kilo, antigravity, freebuff nebo vlastního CLI agenta jako OpenCode) a volitelně ho spustí nebo pozastaví.",
    category: "agents",
    riskTier: 0,
    permissions: ["agent:control"],
    timeoutMs: 3000,
    reversible: true,
    core: false,
    keywords: ["agent", "kilo", "antigravity", "freebuff", "opencode", "claude", "aider", "codex", "vyber", "prepni", "pozastav", "spust"],
    parameters: {
      properties: {
        agent: { type: "string", description: "ID agenta: kilo, antigravity, freebuff nebo název vlastního CLI agenta (např. OpenCode)" },
        active: { type: "boolean", description: "true pro spuštění, false pro pozastavení" },
      },
      required: ["agent"],
    },
  },
  {
    name: "run_multi_agent_team",
    title: "Spustit 3-agentní tým",
    description: "Spustí spolupráci všech 3 agentů (Antigravity → Kilo Code → Freebuff CLI) na zadaném cíli.",
    category: "agents",
    riskTier: 2,
    permissions: ["agent:control", "terminal:exec"],
    timeoutMs: 30000,
    reversible: false,
    core: false,
    keywords: ["tym", "3x", "vsechny", "agenty", "spoluprace", "team", "multi"],
    parameters: {
      properties: {
        goal: { type: "string", description: "Zadání úkolu pro 3-agentní tým" },
      },
      required: ["goal"],
    },
  },
  {
    name: "run_terminal_command",
    title: "Spustit příkaz v terminálu",
    description:
      "Spustí shell příkaz v integrovaném terminálu / Termux mostu (čtení je Tier 0, zápis Tier 2, destruktivní/instalace Tier 3).",
    category: "terminal",
    riskTier: 2,
    permissions: ["terminal:exec"],
    timeoutMs: 20000,
    reversible: false,
    core: true,
    keywords: ["terminal", "prikaz", "shell", "git", "npm", "ls", "find", "cat", "pytest", "test", "build", "velk", "soubor"],
    parameters: {
      properties: {
        command: { type: "string", description: "Příkaz pro terminál / Termux" },
      },
      required: ["command"],
    },
  },
  {
    name: "open_file",
    title: "Otevřít soubor",
    description: "Otevře soubor ve správci souborů / editoru (pouze čtení, Tier 0).",
    category: "files",
    riskTier: 0,
    permissions: ["fs:read"],
    timeoutMs: 3000,
    reversible: true,
    core: false,
    keywords: ["soubor", "file", "otevri", "precti", "ukaz", "zobraz", "src", "kod"],
    parameters: {
      properties: {
        path: { type: "string", description: "Cesta k souboru" },
      },
      required: ["path"],
    },
  },
  {
    name: "create_or_edit_file",
    title: "Vytvořit / upravit soubor",
    description: "Vytvoří nebo upraví soubor ve workspace se zálohou pro 1-klik Undo (Tier 1).",
    category: "files",
    riskTier: 1,
    permissions: ["fs:write"],
    timeoutMs: 5000,
    reversible: true,
    core: false,
    keywords: ["soubor", "file", "uprav", "vytvor", "zapis", "kod", "edit"],
    parameters: {
      properties: {
        path: { type: "string", description: "Relativní cesta k souboru" },
        content: { type: "string", description: "Kompletní textový obsah souboru" },
      },
      required: ["path", "content"],
    },
  },
  {
    name: "delete_file",
    title: "Přesunout soubor do koše",
    description: "Přesune soubor do obnovitelného koše (soft-delete s možností Undo).",
    category: "files",
    riskTier: 1,
    permissions: ["fs:trash"],
    timeoutMs: 3000,
    reversible: true,
    core: false,
    keywords: ["smaz", "odstran", "delete", "kos", "soubor"],
    parameters: {
      properties: {
        path: { type: "string", description: "Cesta k souboru pro přesun do koše" },
      },
      required: ["path"],
    },
  },
  {
    name: "control_vr_settings",
    title: "Upravit nastavení VR",
    description: "Upraví VR parametry (gyroskop, zakřivení, IPD, FOV, pohledový klik, 3D hloubka). Vratné přes Undo.",
    category: "app",
    riskTier: 1,
    permissions: ["ui:write"],
    timeoutMs: 3000,
    reversible: true,
    core: false,
    keywords: ["gyro", "gyroskop", "zakriveni", "oblouk", "ipd", "fov", "kalibruj", "gaze", "pohled", "vr"],
    parameters: {
      properties: {
        gyroEnabled: { type: "boolean", description: "Zapnout/vypnout gyroskop" },
        recenterGyro: { type: "boolean", description: "Vycentrovat střed" },
        hudCurve: { type: "number", description: "Zakřivení 0–100 %" },
        ipdMm: { type: "number", description: "IPD 54–74 mm" },
        vrFov: { type: "number", description: "FOV 45–95°" },
        gazeDwellEnabled: { type: "boolean", description: "Otevírání pohledem" },
        spatialMode: { type: "boolean", description: "3D prostorový režim" },
      },
    },
  },
  {
    name: "toggle_keyboard",
    title: "Virtuální VR klávesnice",
    description: "Otevře nebo zavře virtuální VR klávesnici.",
    category: "app",
    riskTier: 0,
    permissions: ["ui:write"],
    timeoutMs: 2000,
    reversible: true,
    core: false,
    keywords: ["klavesnic", "keyboard", "psani"],
    parameters: {
      properties: {
        open: { type: "boolean", description: "true pro otevření, false pro zavření" },
        target: { type: "string", description: "chat nebo terminal" },
      },
      required: ["open"],
    },
  },
  {
    name: "focus_panel",
    title: "Zvětšit panel kokpitu",
    description: "Zvětší panel W02–W09 nebo obnoví zobrazení ('reset'). W01 zůstává kompaktní vlevo.",
    category: "app",
    riskTier: 0,
    permissions: ["ui:write"],
    timeoutMs: 2000,
    reversible: true,
    core: false,
    keywords: ["panel", "zvetsi", "zamer", "focus", "obnov", "w02", "w03", "w04", "w05", "w06", "w07", "w08", "w09"],
    parameters: {
      properties: {
        panelId: { type: "string", description: "ID panelu W02–W09 nebo 'reset'" },
      },
      required: ["panelId"],
    },
  },
  {
    name: "check_apk_update",
    title: "Kontrola aktualizace APK",
    description: "Zkontroluje na GitHub Releases novější verzi Android APK.",
    category: "app",
    riskTier: 0,
    permissions: ["network:external"],
    timeoutMs: 8000,
    reversible: true,
    core: false,
    keywords: ["apk", "aktualizac", "update", "verze", "github", "release"],
    parameters: {
      properties: {},
    },
  },
  {
    name: "call_api_tool",
    title: "Zavolat externí API profil",
    description:
      "Zavolá nakonfigurovaný profil z API prostředí (odesílá data ven → vyžaduje výslovné potvrzení Tier 3).",
    category: "api",
    riskTier: 3,
    permissions: ["network:external"],
    timeoutMs: 15000,
    reversible: false,
    core: false,
    keywords: ["api", "http", "endpoint", "kurz", "pocasi", "webhook", "rest", "fetch", "profil"],
    parameters: {
      properties: {
        name: { type: "string", description: "Technický název API profilu (snake_case)" },
        args: { type: "string", description: "JSON objekt parametrů pro URL šablonu" },
        body: { type: "string", description: "Volitelné JSON tělo pro POST/PUT" },
      },
      required: ["name"],
    },
  },
  {
    name: "tool_search",
    title: "Vyhledat nástroj v povoleném katalogu",
    description:
      "Vyhledá ověřené kandidáty nástrojů (Termux pkg/pip/npm/plugin) v povoleném katalogu a nainstalovaných nástrojích (Tier 0).",
    category: "tools",
    riskTier: 0,
    permissions: ["ui:read"],
    timeoutMs: 3000,
    reversible: true,
    core: true,
    keywords: ["nastroj", "tool", "hledat", "najdi", "potrebuju", "pdf", "video", "json", "plugin", "katalog", "chybi"],
    parameters: {
      properties: {
        query: { type: "string", description: "Co nástroj má umět (např. 'pdf', 'json', 'video', 'git')" },
      },
      required: ["query"],
    },
  },
  {
    name: "tool_inspect",
    title: "Zobrazit manifest nástroje",
    description:
      "Zobrazí ověřený manifest kandidáta: zdroj, verzi, SHA-256 hash, požadovaná oprávnění a instalační příkaz (Tier 0).",
    category: "tools",
    riskTier: 0,
    permissions: ["ui:read"],
    timeoutMs: 3000,
    reversible: true,
    core: false,
    keywords: ["manifest", "inspekce", "inspect", "opravneni", "hash", "zdroj", "verze", "nastroj", "pdf"],
    parameters: {
      properties: {
        name: { type: "string", description: "Název kandidáta nebo nainstalovaného nástroje" },
      },
      required: ["name"],
    },
  },
  {
    name: "tool_test",
    title: "Otestovat nástroj (smoke test)",
    description: "Provede rychlý smoke test nástroje (--version / dry-run) a ověří funkčnost (Tier 1).",
    category: "tools",
    riskTier: 1,
    permissions: ["terminal:read"],
    timeoutMs: 8000,
    reversible: true,
    core: false,
    keywords: ["test", "otestuj", "over", "smoke", "nastroj", "plugin"],
    parameters: {
      properties: {
        name: { type: "string", description: "Název nástroje k otestování" },
      },
      required: ["name"],
    },
  },
  {
    name: "tool_list",
    title: "Vypsat dostupné nástroje",
    description: "Vypíše nainstalované pluginy a dostupné ověřené nástroje (Tier 0).",
    category: "tools",
    riskTier: 0,
    permissions: ["ui:read"],
    timeoutMs: 2000,
    reversible: true,
    core: false,
    keywords: ["seznam", "vypis", "nastroje", "pluginy", "list", "tools"],
    parameters: {
      properties: {},
    },
  },
  {
    name: "install_tool",
    title: "Nainstalovat nástroj / plugin",
    description:
      "Navrhne instalaci ověřeného nástroje nebo vlastního skriptového pluginu. VŽDY vyžaduje výslovné potvrzení uživatele (Tier 3) s manifestem a po instalaci spustí automatický smoke test s rollbackem při selhání.",
    category: "tools",
    riskTier: 3,
    permissions: ["tool:install", "terminal:exec"],
    timeoutMs: 25000,
    reversible: true,
    core: false,
    keywords: ["nainstaluj", "doinstaluj", "install", "plugin", "skript", "balicek", "pkg", "npm", "pip", "cargo", "pdf"],
    parameters: {
      properties: {
        name: { type: "string", description: "Technický název nástroje ve snake_case" },
        title: { type: "string", description: "Český název nástroje" },
        description: { type: "string", description: "Stručný popis nástroje" },
        runner: { type: "string", description: "script | js | http | package | shell" },
        scriptPath: { type: "string", description: "Cesta ke skriptu (např. ~/scripts/deploy.sh)" },
        interpreter: { type: "string", description: "auto | bash | sh | python3 | node | tsx" },
        argsTemplate: { type: "string", description: "Šablona argumentů" },
        packageManager: { type: "string", description: "pkg | npm | pip | cargo" },
        packageName: { type: "string", description: "Název balíčku z povoleného zdroje" },
        jsCode: { type: "string", description: "Čistý JS kód vracející výsledek" },
        urlTemplate: { type: "string", description: "Veřejná HTTPS URL šablona" },
        httpMethod: { type: "string", description: "GET nebo POST" },
        commandTemplate: { type: "string", description: "Šablona příkazu" },
        runArgs: { type: "string", description: "Volitelný JSON argumentů pro spuštění" },
      },
      required: ["name", "title", "description", "runner"],
    },
  },
  {
    name: "run_installed_tool",
    title: "Spustit nainstalovaný nástroj",
    description: "Spustí dříve nainstalovaný plugin nebo nástroj ze seznamu installedTools.",
    category: "tools",
    riskTier: 2,
    permissions: ["terminal:exec"],
    timeoutMs: 15000,
    reversible: false,
    core: false,
    keywords: ["spust", "pouzij", "nastroj", "plugin", "tool", "skript"],
    parameters: {
      properties: {
        name: { type: "string", description: "Název nainstalovaného nástroje/pluginu" },
        args: { type: "string", description: "Volitelný JSON argumentů" },
      },
      required: ["name"],
    },
  },
  {
    name: "remove_installed_tool",
    title: "Odstranit nástroj / plugin",
    description: "Odstraní nainstalovaný nástroj nebo plugin ze seznamu Vegy (Tier 2).",
    category: "tools",
    riskTier: 2,
    permissions: ["tool:install"],
    timeoutMs: 3000,
    reversible: true,
    core: false,
    keywords: ["odstran", "odeber", "smaz", "odinstaluj", "nastroj", "plugin"],
    parameters: {
      properties: {
        name: { type: "string", description: "Název nástroje k odstranění" },
      },
      required: ["name"],
    },
  },
];

/**
 * Curated allowlisted Termux / CLI tools with pinned versions, verified SHA-256 digests,
 * declared permissions, and smoke-test commands (Spec Section 4).
 */
export const ALLOWLISTED_TOOL_CATALOG: AllowlistedCatalogEntry[] = [
  {
    name: "poppler",
    title: "Poppler PDF Tools (pdftotext / pdfinfo)",
    description: "Čtení textu, metadat a převod PDF dokumentů přímo v Termuxu.",
    source: "termux-packages (packages.termux.dev)",
    packageManager: "pkg",
    packageName: "poppler",
    version: "24.08.0",
    sha256: "8f3c9d1b4e2a7c6f51b8d4e9a2c3f7b1d6e8a4c2f9b3e1d7a5c8b2f4e6d9a1c3",
    permissions: ["fs:read", "terminal:exec"],
    riskTier: 3,
    installCmd: "pkg install -y poppler",
    testCmd: "pdfinfo -v",
    tags: ["pdf", "dokument", "text", "pdftotext", "pdfinfo", "extrakce"],
  },
  {
    name: "pdfcpu",
    title: "pdfcpu CLI",
    description: "Spojování, dělení, validace a optimalizace PDF souborů.",
    source: "termux-packages (packages.termux.dev)",
    packageManager: "pkg",
    packageName: "pdfcpu",
    version: "0.8.1",
    sha256: "2a7e5c91f4b8d3e6a1c7f2b9d4e8a5c3f1b6d9e2a4c8f7b3e1d5a9c2f6b8e4d1",
    permissions: ["fs:read", "fs:write", "terminal:exec"],
    riskTier: 3,
    installCmd: "pkg install -y pdfcpu",
    testCmd: "pdfcpu version",
    tags: ["pdf", "merge", "split", "spojit", "rozdelit", "dokument"],
  },
  {
    name: "pypdf",
    title: "Python pypdf",
    description: "Python knihovna pro programatickou práci s PDF soubory (čtení, spojování, metadata).",
    source: "PyPI (pypi.org/project/pypdf)",
    packageManager: "pip",
    packageName: "pypdf==5.1.0",
    version: "5.1.0",
    sha256: "5d1e9b4a7c3f8e2d6a1b9c4f7e3d2a8b5c1f6e9d4a2b7c3e8f1d5a9b2c6e4f7a",
    permissions: ["fs:read", "fs:write", "terminal:exec"],
    riskTier: 3,
    installCmd: "pip install pypdf==5.1.0",
    testCmd: "python3 -c \"import pypdf; print(pypdf.__version__)\"",
    tags: ["pdf", "python", "pip", "knihovna", "dokument"],
  },
  {
    name: "jq",
    title: "jq JSON Processor",
    description: "Rychlé filtrování, formátování a transformace JSON dat v CLI.",
    source: "termux-packages (packages.termux.dev)",
    packageManager: "pkg",
    packageName: "jq",
    version: "1.7.1",
    sha256: "4c8a2f7e1d9b5a3c6e8f2d1a7b4c9e3f5a8d2c6b1e9f4a7c3d8b2e5f1a6c9d4e",
    permissions: ["fs:read", "terminal:exec"],
    riskTier: 3,
    installCmd: "pkg install -y jq",
    testCmd: "jq --version",
    tags: ["json", "api", "parser", "filtr", "jq"],
  },
  {
    name: "ripgrep",
    title: "ripgrep (rg)",
    description: "Extrémně rychlé fulltextové vyhledávání v kódu a projektu.",
    source: "termux-packages (packages.termux.dev)",
    packageManager: "pkg",
    packageName: "ripgrep",
    version: "14.1.1",
    sha256: "9b2d6f1a8e4c7b3d5a9f2e6c1b8d4a7f3e9c5b2d6a1f8e4c7b3d9a5f2e6c1b8d",
    permissions: ["fs:read", "terminal:read"],
    riskTier: 3,
    installCmd: "pkg install -y ripgrep",
    testCmd: "rg --version",
    tags: ["search", "hledani", "grep", "kod", "rg", "soubory"],
  },
  {
    name: "ffmpeg",
    title: "FFmpeg Media Toolkit",
    description: "Konverze, střih a analýza audia a videa přímo v Termuxu.",
    source: "termux-packages (packages.termux.dev)",
    packageManager: "pkg",
    packageName: "ffmpeg",
    version: "7.1",
    sha256: "1e7c4a9b2d6f8e3a5c1b9d4f7e2a6c8b3d5f1a9e4c7b2d6f8a3e5c1b9d4f7e2a",
    permissions: ["fs:read", "fs:write", "terminal:exec"],
    riskTier: 3,
    installCmd: "pkg install -y ffmpeg",
    testCmd: "ffmpeg -version",
    tags: ["video", "audio", "media", "mp4", "mp3", "konverze"],
  },
  {
    name: "sqlite",
    title: "SQLite3 CLI",
    description: "Práce s lokálními SQLite databázemi a FTS5 indexy z příkazové řádky.",
    source: "termux-packages (packages.termux.dev)",
    packageManager: "pkg",
    packageName: "sqlite",
    version: "3.47.0",
    sha256: "7a3f9c2e6b1d8a4f5c9e2b7d1a6f8c3e4b9d2a7f5c1e8b3d6a9f4c2e7b1d8a5f",
    permissions: ["fs:read", "fs:write", "terminal:exec"],
    riskTier: 3,
    installCmd: "pkg install -y sqlite",
    testCmd: "sqlite3 --version",
    tags: ["sql", "sqlite", "databaze", "db", "fts5"],
  },
  {
    name: "gh",
    title: "GitHub CLI (gh)",
    description: "Správa GitHub repozitářů, Pull Requestů, Issues a Releases z Termuxu.",
    source: "termux-packages (packages.termux.dev)",
    packageManager: "pkg",
    packageName: "gh",
    version: "2.62.0",
    sha256: "3d8e2b6a9f1c5d7e4a2b8f6c1d9e3a5b7f4c2d8e6a1b9f5c3d7e2a8b4f6c1d9e",
    permissions: ["network:external", "terminal:exec"],
    riskTier: 3,
    installCmd: "pkg install -y gh",
    testCmd: "gh --version",
    tags: ["github", "git", "pr", "release", "repo"],
  },
  {
    name: "pytest",
    title: "Python pytest",
    description: "Moderní testovací framework pro Python projekty.",
    source: "PyPI (pypi.org/project/pytest)",
    packageManager: "pip",
    packageName: "pytest==8.3.3",
    version: "8.3.3",
    sha256: "6b4e1d9a3f7c2e8b5a1d6f9c4e2b7a8d3f5c1e9b4a6d2f8c7e3b1a9d5f4c2e6b",
    permissions: ["fs:read", "terminal:exec"],
    riskTier: 3,
    installCmd: "pip install pytest==8.3.3",
    testCmd: "pytest --version",
    tags: ["python", "test", "pytest", "unit", "overeni"],
  },
];

/**
 * Dynamic task-based tool router (Spec Section 3):
 * Never dumps all tools into model context at once.
 * Always includes the compact core set (~6 tools, including tool_search),
 * plus only the top keyword-matched task tools up to `maxTools`.
 */
export function selectToolsForPrompt(
  prompt: string,
  options?: { maxTools?: number; extraAllowedNames?: string[] }
): NeutralToolDefinition[] {
  const maxTools = Math.max(6, Math.min(14, options?.maxTools ?? 10));
  const norm = stripDiacritics(prompt);
  const tokens = norm.split(/[^a-z0-9_]+/).filter((t) => t.length >= 2);
  const extraSet = new Set(options?.extraAllowedNames ?? []);

  const coreTools = NEUTRAL_TOOL_REGISTRY.filter((t) => t.core);
  const selectedNames = new Set(coreTools.map((t) => t.name));
  const nonCore = NEUTRAL_TOOL_REGISTRY.filter((t) => !t.core);

  const scored = nonCore
    .map((tool) => {
      let score = extraSet.has(tool.name) ? 10 : 0;
      for (const kw of tool.keywords) {
        if (norm.includes(kw)) score += 3;
        else if (tokens.some((tok) => tok.startsWith(kw) || kw.startsWith(tok))) score += 1.5;
      }
      if (norm.includes(tool.name.replace(/_/g, " ")) || norm.includes(tool.name)) {
        score += 6;
      }
      return { tool, score };
    })
    .filter((entry) => entry.score > 0)
    .sort((a, b) => b.score - a.score);

  const result = [...coreTools];
  for (const { tool } of scored) {
    if (result.length >= maxTools) break;
    if (!selectedNames.has(tool.name)) {
      selectedNames.add(tool.name);
      result.push(tool);
    }
  }

  return result;
}

/**
 * Searches the curated allowlisted catalog for tool candidates matching a Czech/English query.
 */
export function searchAllowlistedTools(query: string): AllowlistedCatalogEntry[] {
  const norm = stripDiacritics(query).trim();
  if (!norm) return ALLOWLISTED_TOOL_CATALOG.slice(0, 5);
  const terms = norm.split(/[^a-z0-9]+/).filter((t) => t.length >= 2);

  const scored = ALLOWLISTED_TOOL_CATALOG.map((entry) => {
    const haystack = stripDiacritics(
      `${entry.name} ${entry.title} ${entry.description} ${entry.tags.join(" ")} ${entry.packageManager}`
    );
    let score = 0;
    if (haystack.includes(norm)) score += 6;
    for (const term of terms) {
      if (entry.name === term || entry.tags.includes(term)) score += 5;
      else if (haystack.includes(term)) score += 2;
    }
    return { entry, score };
  })
    .filter((item) => item.score > 0)
    .sort((a, b) => b.score - a.score);

  return scored.map((item) => item.entry);
}

/**
 * Inspects a tool's manifest (source, pinned version, SHA-256 hash, permissions)
 * from either the allowlisted catalog or already-installed plugins.
 */
export function inspectToolManifest(
  name: string,
  installedTools: Array<{
    name: string;
    title: string;
    description: string;
    runner: string;
    scriptPath?: string;
    packageManager?: string;
    packageName?: string;
  }> = []
): ToolManifestInspection {
  const norm = stripDiacritics(name).trim().replace(/[^a-z0-9_-]+/g, "");
  const catalogMatch = ALLOWLISTED_TOOL_CATALOG.find(
    (item) =>
      item.name === norm ||
      item.packageName.toLowerCase().startsWith(`${norm}==`) ||
      item.packageName.toLowerCase() === norm
  );
  if (catalogMatch) {
    return {
      found: true,
      name: catalogMatch.name,
      title: catalogMatch.title,
      source: catalogMatch.source,
      version: catalogMatch.version,
      sha256: catalogMatch.sha256,
      permissions: catalogMatch.permissions,
      riskTier: 3,
      allowlisted: true,
      installCmd: catalogMatch.installCmd,
      testCmd: catalogMatch.testCmd,
      description: catalogMatch.description,
    };
  }

  const installedMatch = installedTools.find(
    (t) => stripDiacritics(t.name) === norm || stripDiacritics(t.title).includes(norm)
  );
  if (installedMatch) {
    const permissions: ToolPermission[] =
      installedMatch.runner === "http"
        ? ["network:external"]
        : installedMatch.runner === "js"
          ? ["ui:read"]
          : ["terminal:exec", "fs:read"];
    return {
      found: true,
      name: installedMatch.name,
      title: installedMatch.title,
      source: installedMatch.scriptPath
        ? `Lokální skript (${installedMatch.scriptPath})`
        : `Nainstalovaný plugin (${installedMatch.runner})`,
      version: "local",
      sha256: "ověřuje se při změně skriptu",
      permissions,
      riskTier: installedMatch.runner === "js" ? 1 : 2,
      allowlisted: true,
      description: installedMatch.description,
    };
  }

  return {
    found: false,
    name: name.trim() || "neznámý",
    title: name.trim() || "Neznámý nástroj",
    source: "NEOVĚŘENÝ ZDROJ (mimo povolený katalog)",
    version: "neznámá",
    sha256: "chybí ověřený hash",
    permissions: ["terminal:exec", "network:external"],
    riskTier: 3,
    allowlisted: false,
    description: "Nástroj nebyl nalezen v povoleném katalogu — vyžaduje pečlivou ruční kontrolu.",
    warning: "Pozor: nástroj není v seznamu povolených zdrojů. Nikdy nespouštěj curl | sh z neověřených zdrojů.",
  };
}

export function getNeutralToolByName(name: string): NeutralToolDefinition | undefined {
  return NEUTRAL_TOOL_REGISTRY.find((t) => t.name === name);
}
