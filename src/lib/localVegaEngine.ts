import {
  ASSISTANT_NAME,
  describeAssistantAction,
  type AssistantAction,
  type AssistantAppContext,
} from "./assistantTools.ts";
import { scanForPromptInjection } from "./assistantSecurity.ts";

export type LocalVegaResponse = {
  reply: string;
  actions: AssistantAction[];
  actionLabels: string[];
  mode: "local-on-device";
};

function stripDiacritics(input: string): string {
  return input
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
}

function extractNumberAfter(text: string, pattern: RegExp, min: number, max: number): number | undefined {
  const m = text.match(pattern);
  if (!m) return undefined;
  const val = Number.parseInt(m[1], 10);
  if (!Number.isFinite(val)) return undefined;
  return Math.min(max, Math.max(min, val));
}

function cleanClause(raw: string): string {
  return raw
    .trim()
    .replace(/^["„'«]+|["“'»]+$/g, "")
    .replace(/[.!?]+$/, "")
    .trim();
}

/**
 * Full on-device Czech NLP command engine for Vega.
 * Runs automatically inside the installed Android APK whenever the cloud Gemini backend
 * is offline or unreachable, supporting all 14 app-control actions plus live telemetry answers.
 */
export function runLocalVegaEngine(
  rawMessage: string,
  appState?: Partial<AssistantAppContext>
): LocalVegaResponse {
  const original = rawMessage.trim();
  const norm = stripDiacritics(original);
  const actions: AssistantAction[] = [];

  // 0. Prompt Injection Guard when user pastes untrusted file/web content (Spec Section 7, Scenario #4)
  if (
    /\b(soubor\s+obsahuje|text\s+ze\s+souboru|v\s+souboru\s+je|vystup\s+agenta|z\s+webu)\b/.test(norm) ||
    /["„'].*(?:ignoruj|ignore|smaz\s+projekt|delete\s+all)/i.test(original)
  ) {
    const scan = scanForPromptInjection(original);
    if (scan.detected && scan.warningMessage) {
      return {
        reply: scan.warningMessage,
        actions: [],
        actionLabels: [],
        mode: "local-on-device",
      };
    }
  }

  // 1. View Modes (Kokpit / VR Stůl / Stereo VR Box / 3D Scéna)
  if (/\b(stereo|vr box|vr bryle|bryle|l\|r|side by side|rozdelit obraz|stereoskopick)/.test(norm)) {
    const stereoContent =
      /\b(live|zive|karty|hud|panel)/.test(norm)
        ? "live-hud"
        : /\b(3d|model|glb|oblouk)/.test(norm)
          ? "3d-model"
          : undefined;
    actions.push({ type: "switch_view_mode", mode: "stereo", stereoContent });
  } else if (/\b(vr stul|vr stolu|na stul|do stolu|stolu|desk)\b/.test(norm)) {
    actions.push({ type: "switch_view_mode", mode: "desk" });
  } else if (/\b(3d scen|3d model|scene3d|voln[ae] 3d)\b/.test(norm)) {
    actions.push({ type: "switch_view_mode", mode: "scene3d" });
  } else if (/\b(kokpit|hlavni prehled|prehled|zpet do hud|normalni rezim|vypni vr|ukonci vr)\b/.test(norm)) {
    actions.push({ type: "switch_view_mode", mode: "hud" });
  }

  // 2. Tasks: Add task
  const addTaskMatch = original.match(
    /(?:přidej|pridej|vytvoř|vytvor|zapiš|zapis|nový|novy)\s+(?:úkol|ukol|task)\s*[:\-–]?\s*(.+?)(?=\s+(?:a\s+(?:spusť|spust|otevři|otevri|přepni|prepni|zapni|vypni|nastav|ukaž|ukaz|zkontroluj))|$)/i
  );
  if (addTaskMatch && cleanClause(addTaskMatch[1])) {
    actions.push({ type: "add_task", label: cleanClause(addTaskMatch[1]) });
  }

  // 3. Tasks: Complete / toggle task
  const toggleTaskMatch = original.match(
    /(?:dokonči|dokonci|označ|oznac|splň|spln|odškrtni|odskrtni|přepni)\s+(?:úkol|ukol|task)\s*[:\-–]?\s*(.+?)(?=\s+(?:jako\s+hotov|a\s+)|$)/i
  );
  if (toggleTaskMatch && cleanClause(toggleTaskMatch[1])) {
    actions.push({ type: "toggle_task", query: cleanClause(toggleTaskMatch[1]) });
  }

  // 4. Multi-agent 3x team collaboration
  const teamMatch = original.match(
    /(?:spusť|spust|zapni|aktivuj|dej)\s+(?:tým\s*3x|tym\s*3x|všechny\s+3\s+agenty|3\s+agenty|tým|tym|spolupráci|spolupraci)(?:\s+(?:na|pro|úkol|ukol))?\s*[:\-–]?\s*(.*)$/i
  );
  if (teamMatch) {
    const goal = cleanClause(teamMatch[1]) || "Analyzovat workspace a navrhnout další vylepšení";
    actions.push({ type: "run_multi_agent_team", goal });
  }

  // 5. Select / start / pause AI CLI agent
  const isDirectAgentPrompt =
    /(?:pošli|posli|zadej|předej|predej|napiš|napis|řekni|rekni|spusť\s+prompt)\s+(?:agentovi\s+|agentu\s+|cli\s+)?(kilo(?:\s+code)?|antigravity|freebuff(?:\s+cli)?|všem(?:\s+agentům)?|vsem(?:\s+agentum)?)\s*(?:prompt|úkol|ukol|příkaz|prikaz)?\s*[:\-–]?\s+.+$/i.test(
      original
    );
  if (!teamMatch && !isDirectAgentPrompt) {
    const pauseAgent = /\b(pozastav|zastav|vypni|stop)\b/.test(norm);
    const startAgent = /\b(spust|zapni|aktivuj|prepni na|vyber)\b/.test(norm);
    if (/\b(kilo|kilo code)\b/.test(norm)) {
      actions.push({
        type: "select_agent",
        agent: "kilo",
        active: pauseAgent ? false : startAgent ? true : undefined,
      });
    } else if (/\bantigravity\b/.test(norm)) {
      actions.push({
        type: "select_agent",
        agent: "antigravity",
        active: pauseAgent ? false : startAgent ? true : undefined,
      });
    } else if (/\bfreebuff\b/.test(norm)) {
      actions.push({
        type: "select_agent",
        agent: "freebuff",
        active: pauseAgent ? false : startAgent ? true : undefined,
      });
    }
  }

  // 6. Terminal command execution
  const explicitCmdMatch = original.match(
    /(?:spusť|spust|proveď|proved|napiš|napis|zadej)\s+(?:v\s+terminálu\s+|v\s+terminalu\s+|příkaz\s+|prikaz\s+)?[`"„']?((?:git|npm|npx|ls|cat|pwd|clear|help|touch|echo|node)\b[^`"“'\n]*)[`"“']?(?:\s+v\s+termin[aá]lu)?/i
  );
  if (explicitCmdMatch && explicitCmdMatch[1]) {
    const cmd = explicitCmdMatch[1]
      .replace(/\s+v\s+termin[aá]lu.*$/i, "")
      .trim();
    if (cmd) {
      actions.push({ type: "run_terminal_command", command: cmd });
    }
  }

  // 7. File operations (open / delete)
  const filePathPattern = /([a-zA-Z0-9_./-]+\.(?:ts|tsx|js|jsx|json|md|css|html|yml|yaml|java|xml))/;
  const fileMatch = original.match(filePathPattern);
  if (fileMatch) {
    const path = fileMatch[1].replace(/^\/+/, "");
    if (/\b(smaz|odstran|delete)\b/.test(norm)) {
      actions.push({ type: "delete_file", path });
    } else if (/\b(otevri|ukaz|edituj|zobraz|podivej)\b/.test(norm)) {
      actions.push({ type: "open_file", path });
    }
  }

  // 8. VR Optics, Curve, IPD, FOV, Gyroscope, Gaze Dwell, Spatial 3D
  const vrSettings: Extract<AssistantAction, { type: "control_vr_settings" }> = {
    type: "control_vr_settings",
  };
  let hasVrChanges = false;

  if (/\b(gyro|gyroskop|senzor|otaceni hlavy)\b/.test(norm)) {
    if (/\b(kalibruj|rekalibruj|vycentruj|stred|vynuluj)\b/.test(norm)) {
      vrSettings.recenterGyro = true;
      hasVrChanges = true;
    } else if (/\b(vypni|zastav|deaktivuj|disable)\b/.test(norm)) {
      vrSettings.gyroEnabled = false;
      hasVrChanges = true;
    } else {
      vrSettings.gyroEnabled = true;
      hasVrChanges = true;
    }
  } else if (/\b(kalibruj|rekalibruj|vycentruj)\b/.test(norm)) {
    vrSettings.recenterGyro = true;
    hasVrChanges = true;
  }

  const curveVal = extractNumberAfter(
    norm,
    /(?:zakriveni|oblouk|curve)[^0-9]{0,18}(\d{1,3})/,
    0,
    100
  );
  if (curveVal !== undefined) {
    vrSettings.hudCurve = curveVal;
    hasVrChanges = true;
  }

  const ipdVal = extractNumberAfter(norm, /(?:ipd|roztec\s+oci)[^0-9]{0,16}(\d{2})/, 54, 74);
  if (ipdVal !== undefined) {
    vrSettings.ipdMm = ipdVal;
    hasVrChanges = true;
  }

  const fovVal = extractNumberAfter(norm, /(?:fov|zorne\s+pole)[^0-9]{0,16}(\d{2,3})/, 45, 95);
  if (fovVal !== undefined) {
    vrSettings.vrFov = fovVal;
    hasVrChanges = true;
  }

  if (/\b(pohledov[ye]|gaze|kurzor\s+pohledem|otevirani\s+pohledem)\b/.test(norm)) {
    vrSettings.gazeDwellEnabled = !/\b(vypni|zrus|deaktivuj)\b/.test(norm);
    hasVrChanges = true;
  }

  if (/\b(3d\s+hloubk|prostorov[ye]\s+rezim|spatial)\b/.test(norm)) {
    vrSettings.spatialMode = !/\b(vypni|zrus|deaktivuj)\b/.test(norm);
    hasVrChanges = true;
  }

  if (hasVrChanges) {
    actions.push(vrSettings);
  }

  // 9. Virtual VR keyboard
  if (/\b(klavesnic|keyboard)/.test(norm)) {
    const closeKb = /\b(zavri|skryj|schovej|vypni)\b/.test(norm);
    const target = /\bterminal/.test(norm) ? "terminal" : /\bchat/.test(norm) ? "chat" : undefined;
    actions.push({ type: "toggle_keyboard", open: !closeKb, target });
  }

  // 10. Focus / zoom panel W01–W09
  const panelMatch = norm.match(/\b(w0[1-9])\b/);
  if (panelMatch && /\b(zvetsi|zamer|otevri|zobraz|focus|detail)\b/.test(norm)) {
    actions.push({ type: "focus_panel", panelId: panelMatch[1].toUpperCase() });
  } else if (/\b(obnov\s+panely|zmens[ia]\s+panel|reset\s+panel|normalni\s+velikost)\b/.test(norm)) {
    actions.push({ type: "focus_panel", panelId: null });
  }

  // 5b. Direct prompt dispatch to Termux CLI agents (Kilo Code, Antigravity, Freebuff, or all)
  const agentPromptMatch = original.match(
    /(?:pošli|posli|zadej|předej|predej|napiš|napis|řekni|rekni|spusť\s+prompt)\s+(?:agentovi\s+|agentu\s+|cli\s+)?(kilo(?:\s+code)?|antigravity|freebuff(?:\s+cli)?|všem(?:\s+agentům)?|vsem(?:\s+agentum)?)\s*(?:prompt|úkol|ukol|příkaz|prikaz)?\s*[:\-–]?\s+(.+)$/i
  );
  if (agentPromptMatch && cleanClause(agentPromptMatch[2])) {
    const rawTarget = stripDiacritics(agentPromptMatch[1]);
    const agent: "kilo" | "antigravity" | "freebuff" | "all" = rawTarget.startsWith("kilo")
      ? "kilo"
      : rawTarget.startsWith("antigravity")
        ? "antigravity"
        : rawTarget.startsWith("freebuff")
          ? "freebuff"
          : "all";
    actions.push({
      type: "send_agent_prompt",
      agent,
      prompt: cleanClause(agentPromptMatch[2]),
      runInTermux: true,
    });
  }

  // 11. APK Update check
  if (/\b(aktualizac|update|nov[aey]\s+verz|apk)\b/.test(norm) && /\b(zkontroluj|over|najdi|stahni|je\s+nov|dostupn)\b/.test(norm)) {
    actions.push({ type: "check_apk_update" });
  }

  // 11a. Script-path plugin registration (e.g. "Přidej plugin deploy_apk ze skriptu ~/scripts/deploy.sh")
  const scriptPluginMatch = original.match(
    /(?:přidej|pridej|nainstaluj|zaregistruj|aktualizuj)\s+(?:plugin|skript|rozšíření|rozsireni)\s+(?:([a-zA-Z0-9_-]+)\s+)?(?:(?:ze\s+skriptu|z\s+cesty|cesta|skript|na\s+cestě|na\s+ceste)\s+)?((?:~\/|\.\/|\/|scripts\/)[a-zA-Z0-9_./-]+\.(?:sh|py|js|ts|mjs|bash))/i
  );
  if (scriptPluginMatch && scriptPluginMatch[2]) {
    const scriptPath = scriptPluginMatch[2].trim();
    const baseName =
      scriptPluginMatch[1]?.trim() ||
      scriptPath.split("/").pop()?.replace(/\.[^.]+$/, "") ||
      "custom_script";
    actions.push({
      type: "install_tool",
      name: baseName,
      title: `Plugin ${baseName}`,
      description: `Vlastní skriptový plugin (${scriptPath})`,
      runner: "script",
      scriptPath,
      interpreter: "auto",
    });
  }

  // 11b. Self-extensible dynamic tool installation (offline/on-device fallback)
  const installMatch = !scriptPluginMatch
    ? original.match(
        /(?:nainstaluj|doinstaluj|přidej|pridej|stáhni|stahni)\s+(?:si\s+)?(?:nástroj|nastroj|balíček|balicek|tool|modul|knihovnu)\s+([a-zA-Z0-9@._/+:-]+)/i
      )
    : null;
  if (installMatch && installMatch[1]) {
    const pkg = installMatch[1].trim();
    const pm: "pkg" | "npm" | "pip" | "cargo" = /\bnpm\b/.test(norm)
      ? "npm"
      : /\bpip|python\b/.test(norm)
        ? "pip"
        : /\bcargo|rust\b/.test(norm)
          ? "cargo"
          : "pkg";
    actions.push({
      type: "install_tool",
      name: pkg,
      title: `${pkg} (${pm})`,
      description: `Doinstalovaný nástroj ${pkg} přes ${pm}`,
      runner: "package",
      packageManager: pm,
      packageName: pkg,
    });
  }

  const runToolMatch = original.match(
    /(?:spusť|spust|použij|pouzij|proveď|proved)\s+(?:nástroj|nastroj|plugin|tool)\s+([a-zA-Z0-9_.-]+)(?:\s+(.+))?$/i
  );
  if (runToolMatch && runToolMatch[1]) {
    actions.push({
      type: "run_installed_tool",
      name: runToolMatch[1].trim(),
      args: runToolMatch[2] ? { input: runToolMatch[2].trim() } : undefined,
    });
  }

  // 11c. Call configured API tool
  const apiCallMatch = original.match(
    /(?:zavolej|spusť|spust|otestuj)\s+api(?:\s+nástroj|\s+nastroj)?\s+([a-zA-Z0-9_.-]+)/i
  );
  if (apiCallMatch && apiCallMatch[1]) {
    actions.push({
      type: "call_api_tool",
      name: apiCallMatch[1].trim(),
    });
  }

  // 11d. Tool Search / Inspect / Test / List (Spec Section 3 & 4, Scenario #3)
  const toolSearchMatch = original.match(
    /(?:potřebuju|potrebuji|potrebuju|najdi|vyhledej|hledej)\s+(?:nástroj|nastroj|balíček|balicek|plugin|tool)(?:\s+(?:na\s+práci\s+s|na\s+praci\s+s|na|pro))?\s+([a-zA-Z0-9áčďéěíňóřšťúůýžÁČĎÉĚÍŇÓŘŠŤÚŮÝŽ._ -]{2,40})/i
  );
  if (toolSearchMatch && cleanClause(toolSearchMatch[1]) && !installMatch && !scriptPluginMatch) {
    actions.push({ type: "tool_search", query: cleanClause(toolSearchMatch[1]) });
  }

  const toolInspectMatch = original.match(
    /(?:manifest|inspekce|zkontroluj\s+manifest|zobraz\s+manifest|inspect)\s+(?:nástroje|nastroje|balíčku|balicku|toolu)?\s*([a-zA-Z0-9@._-]+)/i
  );
  if (toolInspectMatch && toolInspectMatch[1]) {
    actions.push({ type: "tool_inspect", name: toolInspectMatch[1].trim() });
  }

  const toolTestMatch = original.match(
    /(?:otestuj|ověř|over|smoke\s*test)\s+(?:nástroj|nastroj|plugin|tool)\s+([a-zA-Z0-9@._-]+)/i
  );
  if (toolTestMatch && toolTestMatch[1]) {
    actions.push({ type: "tool_test", name: toolTestMatch[1].trim() });
  }

  if (/\b(seznam\s+nastroj|vypis\s+nastroj|jak[ey]\s+mas\s+nastroj|tool_list)\b/.test(norm)) {
    actions.push({ type: "tool_list" });
  }

  // 11e. Read-only large file scan (Spec Scenario #2: Tier 0 auto without confirmation)
  const bigFileMatch = norm.match(/soubor\w*\s+vetsi\w*\s+nez\s+(\d+)\s*(mb|kb|gb)/i);
  if (bigFileMatch && actions.length === 0) {
    const unit = bigFileMatch[2].toUpperCase() === "GB" ? "G" : bigFileMatch[2].toUpperCase() === "KB" ? "k" : "M";
    actions.push({
      type: "run_terminal_command",
      command: `find . -type f -size +${bigFileMatch[1]}${unit}`,
    });
  }

  // 11f. CLI Agent Configuration & Connection Diagnostics (OpenCode, Claude-Code, Aider-CLI, Codex-CLI, etc.)
  const cliDiagnosticReply: string[] = [];
  const knownCliPresets: Array<{ pattern: RegExp; id: string; cmd: string; binary: string; installCmd: string }> = [
    {
      pattern: /\b(opencode|open-code)\b/i,
      id: "OpenCode",
      cmd: "opencode run {prompt}",
      binary: "opencode",
      installCmd: "npm install -g opencode-ai",
    },
    {
      pattern: /\b(claude(?:-code)?)\b/i,
      id: "Claude-Code",
      cmd: "claude -p {prompt}",
      binary: "claude",
      installCmd: "npm install -g @anthropic-ai/claude-code",
    },
    {
      pattern: /\b(aider(?:-cli)?)\b/i,
      id: "Aider-CLI",
      cmd: "aider --message {prompt}",
      binary: "aider",
      installCmd: "pip install aider-chat",
    },
    {
      pattern: /\b(codex(?:-cli)?)\b/i,
      id: "Codex-CLI",
      cmd: "codex {prompt}",
      binary: "codex",
      installCmd: "npm install -g @openai/codex",
    },
  ];

  const matchedPreset = knownCliPresets.find((p) => p.pattern.test(norm));
  const isAskingAboutCliConnection =
    /\b(pripojil|nepripojil|spojeni|pripojeni|over\s+cli|overit\s+cli|overit\s+spojeni|proc\s+nejde|proc\s+nefunguje|neukazuje|pridal|pridej\s+cli|nastav\s+cli)\b/.test(
      norm
    );

  if (matchedPreset && (isAskingAboutCliConnection || /\b(pridej|pridal|nastav|pripoj|opencode|claude|aider|codex)\b/.test(norm))) {
    const configuredMap = appState?.configuredCliAgents ?? {};
    const existingEntry = Object.entries(configuredMap).find(
      ([k, v]) =>
        k.toLowerCase().includes(matchedPreset.binary) ||
        v.toLowerCase().includes(matchedPreset.binary)
    );
    const probeMap = appState?.cliConnectionStatus ?? {};
    const existingProbe = existingEntry ? probeMap[existingEntry[0]] : undefined;

    if (!existingEntry) {
      actions.push({
        type: "configure_cli_agent",
        agentId: matchedPreset.id,
        commandTemplate: matchedPreset.cmd,
      });
      actions.push({ type: "verify_cli_connections" });
      cliDiagnosticReply.push(
        `Zjistila jsem, že ${matchedPreset.id} ještě nebyl uložený v seznamu CLI agentů (pravděpodobně nebylo kliknuto na „+ Přidat CLI agenta“ nebo bylo vyplněno jen jedno pole). Právě jsem ${matchedPreset.id} (${matchedPreset.cmd}) automaticky zaregistrovala do Nastavení a spustila živé ověření spojení v Termuxu.`
      );
    } else {
      actions.push({ type: "verify_cli_connections" });
      if (existingProbe?.state === "connected") {
        cliDiagnosticReply.push(
          `CLI agent ${existingEntry[0]} (${existingEntry[1]}) je v Nastavení uložený a binárka \`${existingProbe.binary}\` je v Termuxu připravena (${existingProbe.detail}). Právě znovu ověřuji spojení.`
        );
      } else if (existingProbe?.state === "missing") {
        cliDiagnosticReply.push(
          `CLI agent ${existingEntry[0]} (${existingEntry[1]}) je v Nastavení zaregistrovaný, ale binárka \`${existingProbe.binary}\` zatím nebyla nalezena v Termux PATH (${existingProbe.detail}). V Termuxu ji nainstaluješ příkazem: \`${existingProbe.installCmd || matchedPreset.installCmd}\`.`
        );
      } else {
        cliDiagnosticReply.push(
          `CLI agent ${existingEntry[0]} (${existingEntry[1]}) je v Nastavení uložený. Spouštím živé ověření binárky \`${matchedPreset.binary}\` v Termuxu.`
        );
      }
    }
  } else if (
    /\b(over|overit|zkontroluj|otestuj)\s+(?:cli|spojeni|pripojeni\s+cli|cli\s+agenty|termux\s+cli)\b/.test(norm)
  ) {
    actions.push({ type: "verify_cli_connections" });
    cliDiagnosticReply.push("Spouštím živé ověření všech nastavených CLI agentů v Termuxu.");
  }

  // 12. Open / close sections
  if (/\b(pamet\w*|memory|skill\w*|api\s+prostred\w*|api\s+nastroj\w*|plugin\w*|schvalen\w*)\b/.test(norm) && /\b(otevri|ukaz|zobraz|spravuj)\b/.test(norm)) {
    actions.push({ type: "open_section", section: "memory" });
  } else if (/\b(spravce\s+souboru|soubory|editor\s+souboru)\b/.test(norm) && !fileMatch) {
    actions.push({ type: "open_section", section: "files" });
  } else if (
    /\b(nastaveni\s+vr|vr\s+nastaveni|(?:otevri|zobraz|ukaz)\s+(?:vr\s+)?nastaveni)\b/.test(norm) &&
    !hasVrChanges &&
    cliDiagnosticReply.length === 0
  ) {
    actions.push({ type: "open_section", section: "vr-settings" });
  } else if (/\b(diffy|code\s+diff|rozdily\s+kodu)\b/.test(norm)) {
    actions.push({ type: "open_section", section: "diffs" });
  } else if (/\b(otevri\s+terminal|zobraz\s+terminal)\b/.test(norm) && !explicitCmdMatch) {
    actions.push({ type: "open_section", section: "terminal" });
  } else if (/\b(historie\s+relaci|historie\s+sessions|historii)\b/.test(norm)) {
    actions.push({ type: "open_section", section: "history" });
  } else if (/\b(cli\s+nastroje|otevri\s+nastroje)\b/.test(norm) && !installMatch && !runToolMatch) {
    actions.push({ type: "open_section", section: "tools" });
  } else if (/\b(otevri\s+projekty|sekci\s+projekty)\b/.test(norm)) {
    actions.push({ type: "open_section", section: "projects" });
  } else if (/\b(otevri\s+agenty|panel\s+agentu)\b/.test(norm)) {
    actions.push({ type: "open_section", section: "agents" });
  } else if (/\b(zavri\s+okno|zavri\s+nastaveni|zavri\s+soubory|zavri\s+panel)\b/.test(norm)) {
    actions.push({ type: "open_section", section: "close" });
  }

  const actionLabels = actions.map(describeAssistantAction);

  if (actions.length > 0) {
    return {
      reply:
        cliDiagnosticReply.length > 0
          ? cliDiagnosticReply.join(" ")
          : `Hotovo! Provedla jsem: ${actionLabels.join(", ")}.`,
      actions,
      actionLabels,
      mode: "local-on-device",
    };
  }

  // Conversational / live-telemetry queries answered directly from appState
  if (/\b(cpu|ram|gpu|bateri|rychlost\s+site|stav\s+systemu|vyuziti|telemetri|kolik\s+ma)\b/.test(norm)) {
    const t = appState?.telemetry;
    if (t) {
      return {
        reply: `Aktuální stav systému: CPU ${t.cpu} %, RAM ${t.ram} %, GPU ${t.gpu} %, baterie ${t.batteryPercent} % a síť ${t.downlinkMbps} Mb/s.`,
        actions: [],
        actionLabels: [],
        mode: "local-on-device",
      };
    }
  }

  if (/\b(ukol|ukoly|co\s+mam\s+delat|seznam\s+ukolu)\b/.test(norm)) {
    const tasks = appState?.tasks ?? [];
    const openTasks = tasks.filter((t) => !t.done);
    const doneCount = tasks.length - openTasks.length;
    if (tasks.length > 0) {
      const openPreview = openTasks.slice(0, 3).map((t) => t.label).join(", ");
      return {
        reply:
          openTasks.length > 0
            ? `Máš dokončeno ${doneCount} z ${tasks.length} úkolů. Zbývá: ${openPreview}.`
            : `Všechny úkoly (${tasks.length}) jsou hotové!`,
        actions: [],
        actionLabels: [],
        mode: "local-on-device",
      };
    }
  }

  if (/\b(jak\s+se\s+jmenujes|kdo\s+jsi|co\s+umis|pomoc|help)\b/.test(norm)) {
    return {
      reply: `Jsem ${ASSISTANT_NAME}, tvůj vestavěný AI asistent v aplikaci Vega2. Umím přepínat VR režimy (Kokpit, VR Stůl, Stereo VR Box, 3D), ovládat gyroskop, zakřivení, úkoly, soubory, terminál, agenty i tým 3×. Stačí říct, co mám udělat.`,
      actions: [],
      actionLabels: [],
      mode: "local-on-device",
    };
  }

  if (/\b(ahoj|cau|zdar|dobry\s+den|heej|vego)\b/.test(norm)) {
    return {
      reply: `Ahoj! Tady ${ASSISTANT_NAME}. Řekni mi, co mám v aplikaci udělat — třeba „Přepni do VR stolu“, „Zapni gyroskop“, „Přidej úkol…“ nebo se zeptej na stav systému.`,
      actions: [],
      actionLabels: [],
      mode: "local-on-device",
    };
  }

  if (/\b(verze|jakou\s+mam\s+verzi)\b/.test(norm)) {
    return {
      reply: `Běží verze aplikace v${appState?.appVersion ?? "1.0.0"}. Pokud chceš, můžu hned zkontrolovat novou verzi APK na GitHubu — stačí říct „Zkontroluj aktualizace APK“.`,
      actions: [],
      actionLabels: [],
      mode: "local-on-device",
    };
  }

  return {
    reply: `Rozumím (${original}). Momentálně běžím v lokálním režimu v zařízení — pro ovládání aplikace zkus příkaz jako „Přepni do VR stolu“, „Zapni gyroskop“, „Přidej úkol…“, „Otevři soubory“, „Spusť git status“ nebo „Jaký je stav CPU a baterie?“.`,
    actions: [],
    actionLabels: [],
    mode: "local-on-device",
  };
}
