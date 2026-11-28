import { useEffect, useState } from "react";
import {
  Activity,
  AlertTriangle,
  Bot,
  Brain,
  Check,
  CheckCircle2,
  Cpu,
  FileCode2,
  FolderGit2,
  Layers,
  Maximize2,
  Minimize2,
  Play,
  Plus,
  RefreshCw,
  RotateCcw,
  Save,
  Send,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  TerminalSquare,
  Trash2,
  Users,
  X,
  Zap,
} from "lucide-react";
import {
  BOARDROOM_ROLE_PRESETS,
  DEFAULT_GLOBAL_AGENTS_MD,
  DEFAULT_MODULAR_SKILLS,
  DEFAULT_ROLE_MODEL_ROUTING,
  buildStructuredPlanForBoardroom,
  compressBoardroomContext,
  createAgentBoardroom,
  createStepCheckpoint,
  evaluateCriticValidation,
  getDefaultParticipantForAgent,
  matchModularSkillForTask,
  parseModularSkillMarkdown,
  routeAgentOsModelCall,
  synthesizeSkillFromCompletedRun,
  type AgentBoardroom,
  type AgentOsModularSkill,
  type AgentOsPlanStep,
  type BoardroomAgentParticipant,
  type BoardroomAgentRole,
  type DedicatedAgentWindowState,
  type RoleModelRoutingTable,
} from "@/lib/agentOs";
import {
  buildAgentShellCommand,
  isTermuxBridgeAvailable,
  runTermuxCommand,
  type AgentCliConfig,
} from "@/lib/termux";
import { FREE_CLOUD_MODELS, type FreeCloudModelId } from "@/lib/freeCloudLlm";

const STORAGE_KEY_AGENT_OS_ROOMS = "insane-vr-agent-os-rooms-v1";
const STORAGE_KEY_AGENT_OS_SKILLS = "insane-vr-agent-os-skills-v1";
const STORAGE_KEY_GLOBAL_AGENTS_MD = "insane-vr-global-agents-md-v1";
const STORAGE_KEY_AGENT_WINDOWS = "insane-vr-dedicated-agent-windows-v1";

export interface AgentDirectoryEntry {
  id: string;
  name: string;
  role: string;
  cliTemplate: string;
  color: string;
}

export function AgentOsWorkspace({
  open,
  initialSubTab = "boardrooms",
  initialFocusedAgentId,
  agentCliMap,
  projectCwd,
  projectFiles,
  onClose,
  onSaveSkillToBackend,
  onNotice,
}: {
  open: boolean;
  initialSubTab?: "boardrooms" | "agent-windows" | "layers";
  initialFocusedAgentId?: string | null;
  agentCliMap: AgentCliConfig;
  projectCwd: string;
  projectFiles: string[];
  onClose: () => void;
  onSaveSkillToBackend?: (skill: AgentOsModularSkill) => void;
  onNotice?: (msg: string) => void;
}) {
  const [activeTab, setActiveTab] = useState<"boardrooms" | "agent-windows" | "layers">(
    initialSubTab
  );
  const [splitBoardroomsView, setSplitBoardroomsView] = useState(true);

  // Build full list of available CLI & AI agents (built-in + custom from agentCliMap)
  const allAgents: AgentDirectoryEntry[] = [
    {
      id: "B09",
      name: "Antigravity",
      role: "Planner & Orchestrátor",
      cliTemplate: agentCliMap.B09 || "antigravity {prompt}",
      color: "#ffb85c",
    },
    {
      id: "B08",
      name: "Kilo Code",
      role: "Executor & Code Implementer",
      cliTemplate: agentCliMap.B08 || "kilocode {prompt}",
      color: "#38e0ff",
    },
    {
      id: "B10",
      name: "Freebuff CLI",
      role: "Critic, Validator & Tester",
      cliTemplate: agentCliMap.B10 || "freebuff {prompt}",
      color: "#6df2b4",
    },
    ...Object.entries(agentCliMap)
      .filter(([id]) => id !== "B08" && id !== "B09" && id !== "B10")
      .map(([id, cmd]) => ({
        id,
        name: id,
        role: "Vlastní Termux CLI Agent",
        cliTemplate: cmd,
        color: "#c084fc",
      })),
  ];

  // 1. Dedicated CLI Agent Windows State (each CLI agent has its own independent window!)
  const [agentWindows, setAgentWindows] = useState<DedicatedAgentWindowState[]>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY_AGENT_WINDOWS);
      if (saved) {
        const parsed = JSON.parse(saved) as DedicatedAgentWindowState[];
        if (Array.isArray(parsed) && parsed.length > 0) return parsed;
      }
    } catch {
      /* ignore */
    }
    return [
      {
        windowId: "win-B08",
        agentId: "B08",
        agentName: "Kilo Code",
        cliCommandTemplate: agentCliMap.B08 || "kilocode {prompt}",
        projectCwd,
        status: "idle",
        promptInput: "Zkontroluj soubory projektu a navrhni optimalizaci",
        logs: [
          {
            id: "init-b08",
            time: new Date().toLocaleTimeString("cs-CZ"),
            type: "stdout",
            text: `Dedikované okno CLI agenta Kilo Code připraveno (${projectCwd}).`,
          },
        ],
        minimized: false,
      },
      {
        windowId: "win-B09",
        agentId: "B09",
        agentName: "Antigravity",
        cliCommandTemplate: agentCliMap.B09 || "antigravity {prompt}",
        projectCwd,
        status: "idle",
        promptInput: "Vytvoř architekturu a rozložení úkolů pro modul",
        logs: [
          {
            id: "init-b09",
            time: new Date().toLocaleTimeString("cs-CZ"),
            type: "stdout",
            text: `Dedikované okno CLI agenta Antigravity připraveno (${projectCwd}).`,
          },
        ],
        minimized: false,
      },
      {
        windowId: "win-B10",
        agentId: "B10",
        agentName: "Freebuff CLI",
        cliCommandTemplate: agentCliMap.B10 || "freebuff {prompt}",
        projectCwd,
        status: "idle",
        promptInput: "Spusť kontrolu kvality, diff a testy",
        logs: [
          {
            id: "init-b10",
            time: new Date().toLocaleTimeString("cs-CZ"),
            type: "stdout",
            text: `Dedikované okno CLI agenta Freebuff CLI připraveno (${projectCwd}).`,
          },
        ],
        minimized: false,
      },
    ];
  });

  // 2. Multi-Instance Boardrooms ("Zasedací místnosti" — multiple concurrent rooms supported)
  const [boardrooms, setBoardrooms] = useState<AgentBoardroom[]>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY_AGENT_OS_ROOMS);
      if (saved) {
        const parsed = JSON.parse(saved) as AgentBoardroom[];
        if (Array.isArray(parsed) && parsed.length > 0) return parsed;
      }
    } catch {
      /* ignore */
    }
    return [
      createAgentBoardroom({
        id: "room-main",
        title: "Zasedačka #1 · Hlavní vývoj & Architektura",
        projectId: "insane-vr-main",
        projectCwd: projectCwd || "~/InsaneServis",
        invitedAgentIds: ["B09", "B08", "B10"],
        initialTask: "implementuj funkci a ověř testy pro napojení Termux bridge",
      }),
      createAgentBoardroom({
        id: "room-audit",
        title: "Zasedačka #2 · Bezpečnostní audit & Nabídka",
        projectId: "insane-vr-audit",
        projectCwd: "~/InsaneServis/docs",
        invitedAgentIds: ["B09", "B10"],
        initialTask: "vytvoř nabídku pro klienta",
      }),
    ];
  });

  const [activeRoomId, setActiveRoomId] = useState<string>("room-main");
  const [newRoomTitle, setNewRoomTitle] = useState("");
  const [newRoomCwd, setNewRoomCwd] = useState(projectCwd || "~/InsaneServis");
  const [invitePickerRoomId, setInvitePickerRoomId] = useState<string | null>(null);
  const [inviteSelectedAgentId, setInviteSelectedAgentId] = useState<string>("B08");
  const [inviteSelectedRole, setInviteSelectedRole] = useState<BoardroomAgentRole>("executor");
  const [inviteCustomBrief, setInviteCustomBrief] = useState<string>("");
  const [invitePermissionPolicy, setInvitePermissionPolicy] = useState<"AUTO_ALLOW" | "ASK_USER">(
    "ASK_USER"
  );

  // 3. Skills Registry State (Layer 2)
  const [skillsRegistry, setSkillsRegistry] = useState<AgentOsModularSkill[]>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY_AGENT_OS_SKILLS);
      if (saved) {
        const parsed = JSON.parse(saved) as AgentOsModularSkill[];
        if (Array.isArray(parsed) && parsed.length > 0) return parsed;
      }
    } catch {
      /* ignore */
    }
    return DEFAULT_MODULAR_SKILLS;
  });
  const [newSkillMarkdown, setNewSkillMarkdown] = useState(
    DEFAULT_MODULAR_SKILLS[0].rawMarkdown
  );

  // 4. Global AGENTS.md Rules (Layer 3)
  const [globalAgentsMd, setGlobalAgentsMd] = useState<string>(() => {
    try {
      return localStorage.getItem(STORAGE_KEY_GLOBAL_AGENTS_MD) || DEFAULT_GLOBAL_AGENTS_MD;
    } catch {
      return DEFAULT_GLOBAL_AGENTS_MD;
    }
  });

  // 5. Role-Based Model Router Table (Layer 5)
  const [routingTable, setRoutingTable] = useState<RoleModelRoutingTable>(
    DEFAULT_ROLE_MODEL_ROUTING
  );
  const [runningRoomId, setRunningRoomId] = useState<string | null>(null);

  useEffect(() => {
    if (open && initialSubTab) {
      setActiveTab(initialSubTab);
    }
  }, [open, initialSubTab]);

  useEffect(() => {
    if (open && initialFocusedAgentId) {
      setActiveTab("agent-windows");
      const exists = agentWindows.some((w) => w.agentId === initialFocusedAgentId);
      if (!exists) {
        const found = allAgents.find((a) => a.id === initialFocusedAgentId);
        if (found) {
          openDedicatedAgentWindow(found);
        }
      }
    }
  }, [open, initialFocusedAgentId]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY_AGENT_OS_ROOMS, JSON.stringify(boardrooms));
    } catch {
      /* ignore */
    }
  }, [boardrooms]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY_AGENT_OS_SKILLS, JSON.stringify(skillsRegistry));
    } catch {
      /* ignore */
    }
  }, [skillsRegistry]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY_GLOBAL_AGENTS_MD, globalAgentsMd);
    } catch {
      /* ignore */
    }
  }, [globalAgentsMd]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY_AGENT_WINDOWS, JSON.stringify(agentWindows));
    } catch {
      /* ignore */
    }
  }, [agentWindows]);

  if (!open) return null;

  // --------------------------------------------------------------------------
  // DEDICATED CLI AGENT WINDOW ACTIONS
  // --------------------------------------------------------------------------

  const openDedicatedAgentWindow = (agent: AgentDirectoryEntry) => {
    setAgentWindows((prev) => {
      const existing = prev.find((w) => w.agentId === agent.id);
      if (existing) {
        return prev.map((w) =>
          w.agentId === agent.id ? { ...w, minimized: false } : w
        );
      }
      return [
        ...prev,
        {
          windowId: `win-${agent.id}-${Date.now()}`,
          agentId: agent.id,
          agentName: agent.name,
          cliCommandTemplate: agent.cliTemplate,
          projectCwd,
          status: "idle",
          promptInput: "",
          logs: [
            {
              id: `log-${Date.now()}`,
              time: new Date().toLocaleTimeString("cs-CZ"),
              type: "stdout",
              text: `Otevřeno samostatné okno pro ${agent.name} (${agent.cliTemplate}).`,
            },
          ],
          minimized: false,
        },
      ];
    });
  };

  const runPromptInAgentWindow = async (win: DedicatedAgentWindowState) => {
    const prompt = win.promptInput.trim();
    if (!prompt) return;

    const shellCmd = buildAgentShellCommand(win.agentId, prompt, {
      ...agentCliMap,
      [win.agentId]: win.cliCommandTemplate,
    });
    const nowTime = new Date().toLocaleTimeString("cs-CZ");

    setAgentWindows((prev) =>
      prev.map((w) =>
        w.windowId === win.windowId
          ? {
              ...w,
              status: "running",
              logs: [
                ...w.logs,
                {
                  id: `p-${Date.now()}`,
                  time: nowTime,
                  type: "prompt",
                  text: `$ ${shellCmd}`,
                },
              ],
            }
          : w
      )
    );

    if (isTermuxBridgeAvailable()) {
      const termuxRes = await runTermuxCommand(shellCmd, win.projectCwd, "Bash");
      setAgentWindows((prev) =>
        prev.map((w) =>
          w.windowId === win.windowId
            ? {
                ...w,
                status: termuxRes.ok ? "done" : "error",
                logs: [
                  ...w.logs,
                  {
                    id: `o-${Date.now()}`,
                    time: new Date().toLocaleTimeString("cs-CZ"),
                    type: termuxRes.ok ? "stdout" : "stderr",
                    text:
                      termuxRes.stdout ||
                      termuxRes.stderr ||
                      `Příkaz dokončen (exit ${termuxRes.code ?? 0}).`,
                  },
                ],
              }
            : w
        )
      );
      return;
    }

    // Cloud Free LLM + Agent OS Model Router execution when in Web mode
    const routed = await routeAgentOsModelCall({
      role: win.agentId === "B09" ? "planner" : win.agentId === "B10" ? "critic" : "executor",
      systemInstruction: `${globalAgentsMd}\nJsi specializovaný CLI agent ${win.agentName} (${win.cliCommandTemplate}) pracující v adresáři ${win.projectCwd}. Odpověz stručně a technicky česky.`,
      userPrompt: prompt,
      routingTable,
      deterministicFallback: () =>
        `[${win.agentName} · ${win.projectCwd}] Úkol „${prompt}“ zpracován nad soubory (${projectFiles.slice(0, 3).join(", ")}). V APK/Termuxu spouští: ${shellCmd}`,
    });

    setAgentWindows((prev) =>
      prev.map((w) =>
        w.windowId === win.windowId
          ? {
              ...w,
              status: "done",
              logs: [
                ...w.logs,
                {
                  id: `o-${Date.now()}`,
                  time: new Date().toLocaleTimeString("cs-CZ"),
                  type: "stdout",
                  text: `[${routed.event.actualModel} · ${routed.event.latencyMs} ms]: ${routed.text}`,
                },
              ],
            }
          : w
      )
    );
  };

  // --------------------------------------------------------------------------
  // BOARDROOM & AGENT OS STATE MACHINE ACTIONS
  // --------------------------------------------------------------------------

  const updateRoom = (roomId: string, updater: (r: AgentBoardroom) => AgentBoardroom) => {
    setBoardrooms((prev) =>
      prev.map((r) => (r.id === roomId ? updater(r) : r))
    );
  };

  const addNewBoardroom = () => {
    const title =
      newRoomTitle.trim() || `Zasedačka #${boardrooms.length + 1} · Multi-Agent Projekt`;
    const targetCwd = newRoomCwd.trim() || projectCwd || "~/InsaneServis";
    const room = createAgentBoardroom({
      id: `room-${Date.now()}`,
      title,
      projectId: `proj-${boardrooms.length + 1}`,
      projectCwd: targetCwd,
      invitedAgentIds: ["B09", "B08", "B10"],
      initialTask: "Navrhni architekturu, implementuj změny a ověř kvalitu",
    });
    setBoardrooms((prev) => [...prev, room]);
    setActiveRoomId(room.id);
    setNewRoomTitle("");
    onNotice?.(`Spuštěna nová zasedačka „${title}“ ve složce ${targetCwd}`);
  };

  const getRoomParticipants = (room: AgentBoardroom): BoardroomAgentParticipant[] => {
    if (Array.isArray(room.agentParticipants) && room.agentParticipants.length > 0) {
      return room.agentParticipants.map((p) => {
        const found = allAgents.find((a) => a.id === p.agentId);
        return {
          ...p,
          agentName: found ? found.name : p.agentName,
          cliTemplate: found ? found.cliTemplate : p.cliTemplate,
          cwd: room.projectCwd,
        };
      });
    }
    return room.invitedAgentIds.map((id) => {
      const found = allAgents.find((a) => a.id === id);
      return getDefaultParticipantForAgent(
        id,
        room.projectCwd,
        found?.cliTemplate,
        found?.name
      );
    });
  };

  const inviteCliAgentToBoardroom = (
    roomId: string,
    agentId: string,
    role: BoardroomAgentRole,
    customBrief: string,
    permissionPolicy: "AUTO_ALLOW" | "ASK_USER"
  ) => {
    const agentMeta = allAgents.find((a) => a.id === agentId);
    const preset =
      BOARDROOM_ROLE_PRESETS.find((p) => p.role === role) ?? BOARDROOM_ROLE_PRESETS[1];
    updateRoom(roomId, (room) => {
      const current = getRoomParticipants(room);
      const newParticipant: BoardroomAgentParticipant = {
        agentId,
        agentName: agentMeta?.name || agentId,
        cliTemplate: agentMeta?.cliTemplate || `${agentId} {prompt}`,
        role,
        roleTitle: preset.title,
        customBrief: customBrief.trim() || preset.defaultBrief,
        permissionPolicy,
        cwd: room.projectCwd,
        status: "ready",
        lastTerminalCommand: `cd ${room.projectCwd} && ${(
          agentMeta?.cliTemplate || `${agentId} {prompt}`
        ).replace("{prompt}", `"[Role: ${preset.title}] ${room.activeTask}"`)}`,
      };
      const existsIdx = current.findIndex((p) => p.agentId === agentId);
      const nextParticipants =
        existsIdx >= 0
          ? current.map((p, idx) => (idx === existsIdx ? newParticipant : p))
          : [...current, newParticipant];

      return {
        ...room,
        invitedAgentIds: nextParticipants.map((p) => p.agentId),
        agentParticipants: nextParticipants,
        messages: [
          ...room.messages,
          {
            id: `msg-invite-${Date.now()}`,
            timestamp: new Date().toLocaleTimeString("cs-CZ"),
            senderId: agentId,
            senderName: `${newParticipant.agentName} [${newParticipant.roleTitle}]`,
            role: "system",
            phase: room.phase,
            text: `👋 CLI agent ${newParticipant.agentName} (${newParticipant.cliTemplate}) byl přizván do zasedačky ve složce ${room.projectCwd}.\n• Určená role: ${newParticipant.roleTitle}\n• Úkol/instrukce role: ${newParticipant.customBrief}`,
          },
        ],
        updatedAt: new Date().toISOString(),
      };
    });
    setInvitePickerRoomId(null);
    onNotice?.(
      `Agent ${agentMeta?.name || agentId} přizván do zasedačky s rolí ${preset.title}`
    );
  };

  const updateParticipantInRoom = (
    roomId: string,
    agentId: string,
    patch: Partial<BoardroomAgentParticipant>
  ) => {
    updateRoom(roomId, (room) => {
      const current = getRoomParticipants(room);
      const nextParticipants = current.map((p) => {
        if (p.agentId !== agentId) return p;
        const nextRole = patch.role ?? p.role;
        const preset = BOARDROOM_ROLE_PRESETS.find((r) => r.role === nextRole);
        return {
          ...p,
          ...patch,
          roleTitle:
            patch.role && !patch.roleTitle && preset ? preset.title : patch.roleTitle ?? p.roleTitle,
          customBrief:
            patch.role && !patch.customBrief && preset
              ? preset.defaultBrief
              : patch.customBrief ?? p.customBrief,
          cwd: room.projectCwd,
        };
      });
      return {
        ...room,
        agentParticipants: nextParticipants,
        updatedAt: new Date().toISOString(),
      };
    });
  };

  const removeParticipantFromRoom = (roomId: string, agentId: string) => {
    updateRoom(roomId, (room) => {
      const current = getRoomParticipants(room);
      if (current.length <= 1) {
        onNotice?.("V zasedačce musí zůstat alespoň jeden CLI agent.");
        return room;
      }
      const nextParticipants = current.filter((p) => p.agentId !== agentId);
      return {
        ...room,
        invitedAgentIds: nextParticipants.map((p) => p.agentId),
        agentParticipants: nextParticipants,
        updatedAt: new Date().toISOString(),
      };
    });
  };

  const launchParticipantInTermuxCwd = async (
    room: AgentBoardroom,
    participant: BoardroomAgentParticipant
  ) => {
    const rolePrompt = `[Zasedačka: ${room.title}] [Složka: ${room.projectCwd}] [Role: ${participant.roleTitle} — ${participant.customBrief}] Společný úkol: ${room.activeTask}`;
    const shellCmd = buildAgentShellCommand(participant.agentId, rolePrompt, {
      ...agentCliMap,
      [participant.agentId]: participant.cliTemplate,
    });
    const fullCmdWithCwd = `cd ${room.projectCwd} && ${shellCmd}`;

    updateParticipantInRoom(room.id, participant.agentId, {
      status: "running",
      lastTerminalCommand: fullCmdWithCwd,
    });

    if (isTermuxBridgeAvailable()) {
      const res = await runTermuxCommand(shellCmd, room.projectCwd, "Bash");
      const out =
        res.stdout || res.stderr || `Spuštěno v Termuxu (${room.projectCwd}, exit ${res.code ?? 0}).`;
      updateParticipantInRoom(room.id, participant.agentId, {
        status: res.ok ? "done" : "error",
        lastTerminalCommand: fullCmdWithCwd,
        lastOutput: out,
      });
      updateRoom(room.id, (r) => ({
        ...r,
        messages: [
          ...r.messages,
          {
            id: `msg-cli-${Date.now()}`,
            timestamp: new Date().toLocaleTimeString("cs-CZ"),
            senderId: participant.agentId,
            senderName: `${participant.agentName} [${participant.roleTitle}]`,
            role:
              participant.role === "planner"
                ? "planner"
                : participant.role === "critic"
                  ? "critic"
                  : "executor",
            phase: r.phase,
            text: `$ ${fullCmdWithCwd}\n${out}`,
          },
        ],
      }));
      return;
    }

    const routed = await routeAgentOsModelCall({
      role:
        participant.role === "planner"
          ? "planner"
          : participant.role === "critic"
            ? "critic"
            : "executor",
      systemInstruction: `${globalAgentsMd}\nJsi spárovaný Termux CLI agent ${participant.agentName} (${participant.cliTemplate}) pozvaný do zasedačky „${room.title}“ ve složce ${room.projectCwd}.\nTvoje určená role v týmu: ${participant.roleTitle}\nTvoje instrukce role: ${participant.customBrief}`,
      userPrompt: `Společný úkol projektu: ${room.activeTask}\nSoubory ve složce ${room.projectCwd}: ${projectFiles.slice(0, 5).join(", ")}`,
      routingTable,
      deterministicFallback: () =>
        `[${participant.agentName} · Role: ${participant.roleTitle} · Složka: ${room.projectCwd}] Proveden příkaz \`${fullCmdWithCwd}\` podle instrukce role (${participant.customBrief}).`,
    });

    updateParticipantInRoom(room.id, participant.agentId, {
      status: "done",
      lastTerminalCommand: fullCmdWithCwd,
      lastOutput: routed.text,
    });

    updateRoom(room.id, (r) => ({
      ...r,
      messages: [
        ...r.messages,
        {
          id: `msg-cli-${Date.now()}`,
          timestamp: new Date().toLocaleTimeString("cs-CZ"),
          senderId: participant.agentId,
          senderName: `${participant.agentName} [${participant.roleTitle}]`,
          role:
            participant.role === "planner"
              ? "planner"
              : participant.role === "critic"
                ? "critic"
                : "executor",
          phase: r.phase,
          modelBadge: routed.event.actualModel,
          text: `$ ${fullCmdWithCwd}\n${routed.text}`,
        },
      ],
    }));
  };

  /**
   * STEP 1 OF STATE MACHINE: PLANNER
   */
  const runPlannerPhase = async (room: AgentBoardroom): Promise<AgentBoardroom> => {
    const matchedSkill = matchModularSkillForTask(room.activeTask, skillsRegistry);
    const participants = getRoomParticipants(room);
    const invitedAgents = participants.map((p) => ({
      id: p.agentId,
      name: p.agentName,
      role: p.role,
      roleTitle: p.roleTitle,
      customBrief: p.customBrief,
      permissionPolicy: p.permissionPolicy,
    }));

    const plannedSteps = buildStructuredPlanForBoardroom({
      task: room.activeTask,
      invitedAgents,
      matchedSkill,
      projectFiles,
    });

    const plannerCall = await routeAgentOsModelCall({
      role: "planner",
      systemInstruction: `${globalAgentsMd}\n[ROLE: PLANNER] Rozlož zadání na strukturovaný plán pro přizvané agenty (${invitedAgents.map((a) => a.name).join(", ")}).`,
      userPrompt: `Zadání: ${room.activeTask}\nNalezený skill: ${matchedSkill ? matchedSkill.name : "žádný (obecný plán)"}`,
      routingTable,
      deterministicFallback: () =>
        `Plán sestaven (${plannedSteps.length} kroků). ${
          matchedSkill
            ? `Aktivován modulární skill „${matchedSkill.name}“ z Skills Registry.`
            : "Rozděleno mezi Planner, Executor a Critic."
        }`,
    });

    const msg = {
      id: `msg-plan-${Date.now()}`,
      timestamp: new Date().toLocaleTimeString("cs-CZ"),
      senderId: invitedAgents[0]?.id ?? "B09",
      senderName: `${invitedAgents[0]?.name ?? "Antigravity"} (Planner)`,
      role: "planner" as const,
      phase: "PLANNER" as const,
      modelBadge: plannerCall.event.actualModel,
      text: `${plannerCall.text}\n• Kroků v DAG plánu: ${plannedSteps.length}${
        matchedSkill ? ` · Skill: ${matchedSkill.name}` : ""
      }`,
    };

    const nextRoom: AgentBoardroom = {
      ...room,
      phase: "EXECUTOR",
      activeStepIndex: 0,
      steps: plannedSteps,
      matchedSkillName: matchedSkill?.name,
      messages: [...room.messages, msg],
      routerEvents: [plannerCall.event, ...room.routerEvents].slice(0, 25),
      pendingPermissionStepId: undefined,
      updatedAt: new Date().toISOString(),
    };
    updateRoom(room.id, () => nextRoom);
    return nextRoom;
  };

  /**
   * STEP 2, 3, 4 OF STATE MACHINE: EXECUTOR -> CRITIC -> CHECKPOINT for `activeStepIndex`
   */
  const runNextStepInRoom = async (
    room: AgentBoardroom,
    options?: { forceApprovePermission?: boolean; simulateCriticDefectOnce?: boolean }
  ): Promise<AgentBoardroom> => {
    let currentRoom = room;
    if (currentRoom.steps.length === 0 || currentRoom.phase === "IDLE") {
      currentRoom = await runPlannerPhase(currentRoom);
    }

    const idx = currentRoom.activeStepIndex;
    const step = currentRoom.steps[idx];
    if (!step) {
      const doneRoom: AgentBoardroom = {
        ...currentRoom,
        phase: "COMPLETED",
        updatedAt: new Date().toISOString(),
      };
      updateRoom(currentRoom.id, () => doneRoom);
      return doneRoom;
    }

    // LAYER 4: PERMISSION GATE CHECK (`AUTO_ALLOW` | `ASK_USER` | `BLOCKED`)
    if (step.permissionLevel === "BLOCKED") {
      const blockedMsg = {
        id: `msg-block-${Date.now()}`,
        timestamp: new Date().toLocaleTimeString("cs-CZ"),
        senderId: "PERMISSION_GATE",
        senderName: "Permission Gate (Layer 4)",
        role: "system" as const,
        phase: "FAILED" as const,
        stepId: step.id,
        text: `⛔ BLOCKED: Krok „${step.title}“ obsahuje zakázanou destruktivní operaci a byl zablokován bezpečnostní bránou.`,
      };
      const failedRoom: AgentBoardroom = {
        ...currentRoom,
        phase: "FAILED",
        messages: [...currentRoom.messages, blockedMsg],
        updatedAt: new Date().toISOString(),
      };
      updateRoom(currentRoom.id, () => failedRoom);
      return failedRoom;
    }

    if (
      step.permissionLevel === "ASK_USER" &&
      !currentRoom.autoApproveAskTier &&
      !options?.forceApprovePermission
    ) {
      const askRoom: AgentBoardroom = {
        ...currentRoom,
        phase: "AWAITING_PERMISSION",
        pendingPermissionStepId: step.id,
        steps: currentRoom.steps.map((s, i) =>
          i === idx ? { ...s, status: "awaiting_permission" } : s
        ),
        messages: [
          ...currentRoom.messages,
          {
            id: `msg-ask-${Date.now()}`,
            timestamp: new Date().toLocaleTimeString("cs-CZ"),
            senderId: "PERMISSION_GATE",
            senderName: "Permission Gate (ASK_USER)",
            role: "system",
            phase: "AWAITING_PERMISSION",
            stepId: step.id,
            text: `🔒 Krok „${step.title}“ (${step.assignedAgentName}) vyžaduje nástroje [${step.requiredTools.join(", ")}] v režimu ASK_USER. Potvrď spuštění.`,
          },
        ],
        updatedAt: new Date().toISOString(),
      };
      updateRoom(currentRoom.id, () => askRoom);
      return askRoom;
    }

    // PHASE 2: EXECUTOR
    const execCall = await routeAgentOsModelCall({
      role: "executor",
      systemInstruction: `${globalAgentsMd}\n[ROLE: EXECUTOR · ${step.assignedAgentName}] Proveď krok plánu: ${step.title}. Nástroje: ${step.requiredTools.join(", ")}.`,
      userPrompt: `Krok: ${step.description}\nKritéria: ${step.acceptanceCriteria.join("; ")}${
        step.criticFeedback ? `\nOPRAVA DLE CRITICA: ${step.criticFeedback}` : ""
      }`,
      routingTable,
      deterministicFallback: () =>
        `[${step.assignedAgentName}] Proveden krok „${step.title}“ pomocí [${step.requiredTools.join(", ")}] v ${currentRoom.projectCwd}. Výstup splňuje kritéria (${step.acceptanceCriteria.join(" / ")}).`,
    });

    const rawExecOutput =
      options?.simulateCriticDefectOnce && step.retryCount === 0
        ? `${execCall.text} [SIMULATE_CRITIC_REJECT] TODO_PLACEHOLDER`
        : execCall.text;

    const execMsg = {
      id: `msg-exec-${Date.now()}`,
      timestamp: new Date().toLocaleTimeString("cs-CZ"),
      senderId: step.assignedAgentId,
      senderName: `${step.assignedAgentName} (Executor)`,
      role: "executor" as const,
      phase: "EXECUTOR" as const,
      modelBadge: execCall.event.actualModel,
      stepId: step.id,
      text: rawExecOutput,
    };

    // PHASE 3: CRITIC (VALIDATOR) — Second model instance with distinct system prompt
    const deterministicValidation = evaluateCriticValidation({
      step,
      executorOutput: rawExecOutput,
      globalAgentsMd,
    });

    const criticCall = await routeAgentOsModelCall({
      role: "critic",
      systemInstruction: `${globalAgentsMd}\n[ROLE: CRITIC / VALIDATOR] Jsi nezávislá validační instance. Zkontroluj výstup Executoru proti zadání, pravidlům AGENTS.md a kritériím kvality.`,
      userPrompt: `Krok: ${step.title}\nVýstup Executoru: ${rawExecOutput}\nKritéria: ${step.acceptanceCriteria.join("; ")}`,
      routingTable,
      deterministicFallback: () => deterministicValidation.feedback,
    });

    const finalVerdict =
      deterministicValidation.verdict === "REJECT" ? "REJECT" : "APPROVE";
    const criticText =
      finalVerdict === "REJECT"
        ? `❌ CRITIC ZAMÍTL VÝSTUP (vráceno zpět Executoru k opravě #${step.retryCount + 1}): ${deterministicValidation.feedback}`
        : `✅ CRITIC SCHVÁLIL VÝSTUP: ${deterministicValidation.feedback} (${criticCall.text.slice(0, 140)})`;

    const criticMsg = {
      id: `msg-critic-${Date.now()}`,
      timestamp: new Date().toLocaleTimeString("cs-CZ"),
      senderId: "CRITIC",
      senderName: "Critic (Validator)",
      role: "critic" as const,
      phase: "CRITIC" as const,
      modelBadge: criticCall.event.actualModel,
      stepId: step.id,
      text: criticText,
    };

    // If Critic rejects, loop back to EXECUTOR with exact fix instruction!
    if (finalVerdict === "REJECT") {
      const rejectedStep: AgentOsPlanStep = {
        ...step,
        status: "rejected_by_critic",
        executorOutput: rawExecOutput,
        criticVerdict: "REJECT",
        criticFeedback: deterministicValidation.feedback,
        retryCount: step.retryCount + 1,
        modelUsed: execCall.event.actualModel,
      };
      const retryRoom: AgentBoardroom = {
        ...currentRoom,
        phase: "EXECUTOR",
        pendingPermissionStepId: undefined,
        steps: currentRoom.steps.map((s, i) => (i === idx ? rejectedStep : s)),
        messages: [...currentRoom.messages, execMsg, criticMsg],
        routerEvents: [criticCall.event, execCall.event, ...currentRoom.routerEvents].slice(0, 25),
        updatedAt: new Date().toISOString(),
      };
      updateRoom(currentRoom.id, () => retryRoom);
      return retryRoom;
    }

    // PHASE 4: CHECKPOINT (Save persistent state after Critic approval)
    const approvedStep: AgentOsPlanStep = {
      ...step,
      status: "checkpointed",
      executorOutput: rawExecOutput,
      criticVerdict: "APPROVE",
      criticFeedback: deterministicValidation.feedback,
      checkpointedAt: new Date().toLocaleTimeString("cs-CZ"),
      modelUsed: execCall.event.actualModel,
    };

    const cp = createStepCheckpoint(currentRoom, approvedStep);
    approvedStep.checkpointHash = cp.checkpointId;

    const cpMsg = {
      id: `msg-cp-${Date.now()}`,
      timestamp: cp.timestamp,
      senderId: "CHECKPOINT",
      senderName: "Checkpoint Engine",
      role: "checkpoint" as const,
      phase: "CHECKPOINT" as const,
      stepId: step.id,
      text: `💾 CHECKPOINT ULOŽEN [${cp.checkpointId}]: ${cp.stateSummary}`,
    };

    const allMessages = [...currentRoom.messages, execMsg, criticMsg, cpMsg];
    const allCheckpoints = [...currentRoom.checkpoints, cp];

    // LAYER 3: Automatic Context Compression when messages grow
    const comp = compressBoardroomContext(allMessages, allCheckpoints, 900);

    const isLastStep = idx >= currentRoom.steps.length - 1;
    const nextRoom: AgentBoardroom = {
      ...currentRoom,
      phase: isLastStep ? "COMPLETED" : "EXECUTOR",
      activeStepIndex: isLastStep ? idx : idx + 1,
      pendingPermissionStepId: undefined,
      steps: currentRoom.steps.map((s, i) => (i === idx ? approvedStep : s)),
      checkpoints: allCheckpoints,
      messages: allMessages,
      routerEvents: [criticCall.event, execCall.event, ...currentRoom.routerEvents].slice(0, 25),
      compressedContextSummary: comp.compressed
        ? comp.compressedSummary
        : currentRoom.compressedContextSummary,
      tokensBeforeCompression: comp.tokensBefore,
      tokensAfterCompression: comp.tokensAfter,
      updatedAt: new Date().toISOString(),
    };

    updateRoom(currentRoom.id, () => nextRoom);
    return nextRoom;
  };

  /**
   * Runs the entire State Machine loop until completion or until paused by an `ASK_USER` Permission Gate.
   */
  const runFullStateMachineLoop = async (
    room: AgentBoardroom,
    forceApproveCurrent = false
  ) => {
    setRunningRoomId(room.id);
    try {
      let curr = room;
      if (curr.phase === "IDLE" || curr.phase === "COMPLETED" || curr.steps.length === 0) {
        curr = await runPlannerPhase(curr);
      }
      for (let guard = 0; guard < 8; guard++) {
        if (curr.phase === "COMPLETED" || curr.phase === "FAILED") break;
        curr = await runNextStepInRoom(curr, {
          forceApprovePermission: forceApproveCurrent && guard === 0,
        });
        if (curr.phase === "AWAITING_PERMISSION") {
          break;
        }
      }
    } finally {
      setRunningRoomId(null);
    }
  };

  /**
   * Simulates an HTTP 429 rate-limit on the primary model to demonstrate zero-downtime failover in Layer 5.
   */
  const triggerLiveFailoverTest = async (room: AgentBoardroom) => {
    const res = await routeAgentOsModelCall({
      role: "executor",
      systemInstruction: globalAgentsMd,
      userPrompt: "Test automatického failoveru při HTTP 429",
      routingTable,
      customFetcher: async (modelId) => {
        if (modelId === routingTable.executor[0]) {
          throw new Error("HTTP 429 Rate Limit Exceeded (Primary Endpoint)");
        }
        const meta = FREE_CLOUD_MODELS.find((m) => m.id === modelId);
        return `Záložní model ${meta?.label ?? modelId} okamžitě převzal úkol bez výpadku.`;
      },
      deterministicFallback: () => "Lokální failover aktivní.",
    });

    updateRoom(room.id, (r) => ({
      ...r,
      routerEvents: [res.event, ...r.routerEvents].slice(0, 25),
      messages: [
        ...r.messages,
        {
          id: `msg-failover-${Date.now()}`,
          timestamp: res.event.timestamp,
          senderId: "MODEL_ROUTER",
          senderName: "Model Router (Layer 5)",
          role: "system",
          phase: r.phase,
          modelBadge: res.event.actualModel,
          text: `⚡ AUTO-FAILOVER TEST: Primární model (${res.event.requestedModel}) vrátil HTTP 429 → bez přerušení přepnuto na ${res.event.actualModel} (${res.event.latencyMs} ms).`,
        },
      ],
    }));
    onNotice?.(`Model Router: HTTP 429 failover → ${res.event.actualModel}`);
  };

  const roomsToRender = splitBoardroomsView
    ? boardrooms
    : boardrooms.filter((r) => r.id === activeRoomId);

  return (
    <div
      className="vr-settings-backdrop"
      onClick={onClose}
      data-testid="agent-os-workspace-modal"
    >
      <section
        className="vr-settings-card"
        onClick={(e) => e.stopPropagation()}
        style={{
          width: "min(1260px, 99vw)",
          maxHeight: "95dvh",
          display: "flex",
          flexDirection: "column",
          gap: 10,
        }}
      >
        {/* Top Header */}
        <div className="vr-settings-head">
          <div>
            <strong>
              Vega Agent OS · Zasedací místnosti (Multi-Agent War Rooms), Samostatná okna CLI agentů & 5-vrstvé jádro
            </strong>
            <span>
              1. State Machine (<code>Planner → Executor → Critic → Checkpoint</code>) · 2. Skills Registry (<code>YAML + Postup + Kontrola</code>) · 3. Context Manager (<code>AGENTS.md + Komprese</code>) · 4. Permission Gate (<code>Auto / Ask / Blocked</code>) · 5. Model Router (<code>Role + 429 Failover</code>)
            </span>
          </div>
          <div style={{ display: "flex", gap: 6, alignItems: "center" }}>
            <button
              type="button"
              className="icon-button"
              onClick={onClose}
              aria-label="Zavřít Agent OS"
              data-testid="close-agent-os-btn"
            >
              <X size={15} />
            </button>
          </div>
        </div>

        {/* Navigation Tabs */}
        <div
          className="vr-mode-row"
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            flexWrap: "wrap",
            gap: 8,
            marginBottom: 2,
          }}
        >
          <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
            <button
              type="button"
              className={`select-chip ${activeTab === "boardrooms" ? "active" : ""}`}
              onClick={() => setActiveTab("boardrooms")}
              data-testid="agent-os-tab-boardrooms"
            >
              <Users size={13} /> Zasedací místnosti ({boardrooms.length} paralelní místnosti)
            </button>
            <button
              type="button"
              className={`select-chip ${activeTab === "agent-windows" ? "active" : ""}`}
              onClick={() => setActiveTab("agent-windows")}
              data-testid="agent-os-tab-agent-windows"
            >
              <TerminalSquare size={13} /> Samostatná okna CLI agentů ({agentWindows.length} oken)
            </button>
            <button
              type="button"
              className={`select-chip ${activeTab === "layers" ? "active" : ""}`}
              onClick={() => setActiveTab("layers")}
              data-testid="agent-os-tab-layers"
            >
              <Layers size={13} /> 5 vrstev Agent OS (Skills Registry, AGENTS.md, Permission Gate & Model Router)
            </button>
          </div>

          {activeTab === "boardrooms" && (
            <div style={{ display: "flex", gap: 6, alignItems: "center", flexWrap: "wrap" }}>
              <button
                type="button"
                className={`select-chip ${splitBoardroomsView ? "active" : ""}`}
                onClick={() => setSplitBoardroomsView((v) => !v)}
                data-testid="toggle-split-boardrooms-btn"
              >
                <Maximize2 size={12} />{" "}
                {splitBoardroomsView
                  ? "Více oken zasedaček vedle sebe (Multi-Window)"
                  : "1 aktivní okno zasedačky"}
              </button>
              <input
                type="text"
                value={newRoomTitle}
                onChange={(e) => setNewRoomTitle(e.target.value)}
                placeholder="Název zasedačky (např. Zasedačka #3 · Backend)"
                style={{
                  padding: "4px 8px",
                  borderRadius: 7,
                  background: "rgba(3, 14, 30, 0.9)",
                  border: "1px solid rgba(64, 202, 255, 0.35)",
                  color: "#e9f8ff",
                  fontSize: 11,
                  width: 210,
                }}
                data-testid="new-boardroom-title-input"
              />
              <input
                type="text"
                value={newRoomCwd}
                onChange={(e) => setNewRoomCwd(e.target.value)}
                placeholder="Složka v Termuxu (např. ~/InsaneServis)"
                style={{
                  padding: "4px 8px",
                  borderRadius: 7,
                  background: "rgba(3, 14, 30, 0.9)",
                  border: "1px solid rgba(64, 202, 255, 0.35)",
                  color: "#6df2b4",
                  fontFamily: "var(--font-mono, monospace)",
                  fontSize: 11,
                  width: 195,
                }}
                data-testid="new-boardroom-cwd-input"
              />
              <button
                type="button"
                className="select-chip active"
                onClick={addNewBoardroom}
                data-testid="create-boardroom-btn"
              >
                <Plus size={12} /> + Spustit další zasedačku ve složce
              </button>
            </div>
          )}
        </div>

        {/* ================================================================= */}
        {/* TAB 1: ZASEDACÍ MÍSTNOSTI (MULTI-WINDOW AGENT BOARDROOMS)         */}
        {/* ================================================================= */}
        {activeTab === "boardrooms" && (
          <div style={{ display: "grid", gap: 10, overflowY: "auto", paddingRight: 4 }}>
            {/* Room switcher pills */}
            <div style={{ display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center" }}>
              <span style={{ fontSize: 11, color: "#8cb5cf" }}>Otevřená okna zasedaček:</span>
              {boardrooms.map((r) => {
                const count = getRoomParticipants(r).length;
                return (
                  <button
                    key={r.id}
                    type="button"
                    className={`select-chip ${activeRoomId === r.id ? "active" : ""}`}
                    onClick={() => setActiveRoomId(r.id)}
                    data-testid={`select-boardroom-${r.id}`}
                  >
                    <Users size={11} /> {r.title} · <code>{r.projectCwd}</code> ·{" "}
                    <code>{count} CLI agentů</code> ·{" "}
                    <strong style={{ color: "#6df2b4" }}>{r.phase}</strong>
                  </button>
                );
              })}
            </div>

            {/* Grid of concurrent Boardroom Windows */}
            <div
              style={{
                display: "grid",
                gridTemplateColumns:
                  splitBoardroomsView && roomsToRender.length > 1
                    ? "repeat(auto-fit, minmax(540px, 1fr))"
                    : "1fr",
                gap: 12,
              }}
            >
              {roomsToRender.map((room) => {
                const isRunning = runningRoomId === room.id;
                const lastCheckpoint =
                  room.checkpoints[room.checkpoints.length - 1] ?? null;
                const participants = getRoomParticipants(room);
                const isInviteOpen = invitePickerRoomId === room.id;

                return (
                  <div
                    key={room.id}
                    data-testid={`boardroom-window-${room.id}`}
                    style={{
                      borderRadius: 14,
                      border:
                        activeRoomId === room.id
                          ? "1px solid rgba(56, 224, 255, 0.75)"
                          : "1px solid rgba(64, 202, 255, 0.3)",
                      background: "rgba(4, 16, 36, 0.92)",
                      padding: 12,
                      display: "grid",
                      gap: 9,
                      boxShadow: "0 8px 28px rgba(0, 0, 0, 0.45)",
                    }}
                    onClick={() => setActiveRoomId(room.id)}
                  >
                    {/* Boardroom Window Header with Editable Project Folder (CWD) */}
                    <div
                      style={{
                        display: "flex",
                        justifyContent: "space-between",
                        alignItems: "center",
                        flexWrap: "wrap",
                        gap: 8,
                        borderBottom: "1px solid rgba(64, 202, 255, 0.2)",
                        paddingBottom: 8,
                      }}
                    >
                      <div style={{ display: "grid", gap: 4 }}>
                        <strong
                          style={{
                            fontSize: 13.5,
                            color: "#eafbff",
                            display: "flex",
                            alignItems: "center",
                            gap: 6,
                          }}
                        >
                          <Users size={14} color="#38e0ff" /> {room.title}
                        </strong>
                        <div
                          style={{
                            display: "flex",
                            alignItems: "center",
                            flexWrap: "wrap",
                            gap: 6,
                            fontSize: 10.5,
                            color: "#8cb5cf",
                          }}
                        >
                          <FolderGit2 size={12} color="#6df2b4" />
                          <span>Složka zasedačky v Termuxu (všichni pozvaní CLI agenti se spouští zde):</span>
                          <input
                            type="text"
                            value={room.projectCwd}
                            onChange={(e) =>
                              updateRoom(room.id, (r) => ({
                                ...r,
                                projectCwd: e.target.value,
                                agentParticipants: getRoomParticipants(r).map((p) => ({
                                  ...p,
                                  cwd: e.target.value,
                                })),
                              }))
                            }
                            style={{
                              padding: "2px 7px",
                              borderRadius: 6,
                              background: "rgba(2, 10, 24, 0.95)",
                              border: "1px solid rgba(109, 242, 180, 0.45)",
                              color: "#6df2b4",
                              fontFamily: "var(--font-mono, monospace)",
                              fontSize: 10.5,
                              width: 190,
                            }}
                            data-testid={`room-${room.id}-cwd-input`}
                          />
                          <span>
                            · Fáze:{" "}
                            <code style={{ color: "#6df2b4", fontWeight: 700 }}>{room.phase}</code>
                          </span>
                          {room.matchedSkillName && (
                            <span>
                              · Skill: <code style={{ color: "#fde047" }}>{room.matchedSkillName}</code>
                            </span>
                          )}
                        </div>
                      </div>
                      <div style={{ display: "flex", gap: 5, alignItems: "center", flexWrap: "wrap" }}>
                        <button
                          type="button"
                          className="select-chip active"
                          onClick={() => {
                            if (isInviteOpen) {
                              setInvitePickerRoomId(null);
                            } else {
                              setInvitePickerRoomId(room.id);
                              const firstUninvited =
                                allAgents.find(
                                  (a) => !participants.some((p) => p.agentId === a.id)
                                ) ?? allAgents[0];
                              if (firstUninvited) {
                                setInviteSelectedAgentId(firstUninvited.id);
                              }
                            }
                          }}
                          data-testid={`room-${room.id}-invite-agent-btn`}
                          style={{
                            borderColor: "rgba(109, 242, 180, 0.7)",
                            background: "rgba(16, 85, 64, 0.55)",
                            color: "#d1fae5",
                            fontWeight: 700,
                          }}
                        >
                          <Plus size={12} /> + Pozvat agenta (Termux CLI)
                        </button>
                        <button
                          type="button"
                          className={`select-chip ${room.autoApproveAskTier ? "active" : ""}`}
                          onClick={() =>
                            updateRoom(room.id, (r) => ({
                              ...r,
                              autoApproveAskTier: !r.autoApproveAskTier,
                            }))
                          }
                          title="Pokud je zapnuto, kroky úrovně ASK_USER se v této zasedačce provedou bez zastavení."
                        >
                          <ShieldCheck size={11} /> Auto-allow ASK_USER:{" "}
                          {room.autoApproveAskTier ? "ZAP" : "VYP"}
                        </button>
                        {boardrooms.length > 1 && (
                          <button
                            type="button"
                            className="select-chip danger"
                            onClick={() =>
                              setBoardrooms((prev) => prev.filter((x) => x.id !== room.id))
                            }
                            title="Zavřít tuto zasedací místnost"
                          >
                            <Trash2 size={11} />
                          </button>
                        )}
                      </div>
                    </div>

                    {/* ========================================================= */}
                    {/* MODAL / DRAWER: "+ POZVAT AGENTA" DO ZASEDAČKY            */}
                    {/* ========================================================= */}
                    {isInviteOpen && (
                      <div
                        data-testid={`room-${room.id}-invite-picker-panel`}
                        style={{
                          padding: 11,
                          borderRadius: 11,
                          border: "1px solid rgba(109, 242, 180, 0.65)",
                          background: "rgba(5, 24, 38, 0.96)",
                          display: "grid",
                          gap: 9,
                        }}
                      >
                        <div
                          style={{
                            display: "flex",
                            justifyContent: "space-between",
                            alignItems: "center",
                          }}
                        >
                          <strong style={{ fontSize: 12, color: "#6df2b4" }}>
                            Pozvat spárovaného Termux CLI agenta do zasedačky ({room.projectCwd})
                          </strong>
                          <button
                            type="button"
                            className="select-chip"
                            onClick={() => setInvitePickerRoomId(null)}
                          >
                            <X size={11} /> Zavřít výběr
                          </button>
                        </div>

                        {/* 1. Pick from paired Termux CLI agents */}
                        <div style={{ display: "grid", gap: 5 }}>
                          <span style={{ fontSize: 10.5, color: "#8cb5cf" }}>
                            1. Vyber ze spárovaných (přidaných) CLI agentů v Termuxu:
                          </span>
                          <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
                            {allAgents.map((ag) => {
                              const alreadyInRoom = participants.some((p) => p.agentId === ag.id);
                              const isSelected = inviteSelectedAgentId === ag.id;
                              return (
                                <button
                                  key={ag.id}
                                  type="button"
                                  className={`select-chip ${isSelected ? "active" : ""}`}
                                  onClick={() => {
                                    setInviteSelectedAgentId(ag.id);
                                    if (ag.id === "B09") setInviteSelectedRole("planner");
                                    else if (ag.id === "B10") setInviteSelectedRole("critic");
                                    else setInviteSelectedRole("executor");
                                  }}
                                  data-testid={`invite-select-cli-agent-${ag.id}`}
                                >
                                  <TerminalSquare size={11} />
                                  <strong>{ag.name}</strong> (<code>{ag.cliTemplate}</code>)
                                  {alreadyInRoom ? " · [Už v místnosti — upraví roli]" : ""}
                                </button>
                              );
                            })}
                          </div>
                        </div>

                        {/* 2. Choose Role for this CLI Agent in the Boardroom */}
                        <div style={{ display: "grid", gap: 5 }}>
                          <span style={{ fontSize: 10.5, color: "#8cb5cf" }}>
                            2. Urči roli tohoto agenta v projektu:
                          </span>
                          <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
                            {BOARDROOM_ROLE_PRESETS.map((preset) => (
                              <button
                                key={preset.role}
                                type="button"
                                className={`select-chip ${
                                  inviteSelectedRole === preset.role ? "active" : ""
                                }`}
                                onClick={() => {
                                  setInviteSelectedRole(preset.role);
                                  if (!inviteCustomBrief.trim()) {
                                    setInviteCustomBrief(preset.defaultBrief);
                                  }
                                }}
                                data-testid={`invite-select-role-${preset.role}`}
                              >
                                {preset.title}
                              </button>
                            ))}
                          </div>
                        </div>

                        {/* 3. Custom role instructions & permission policy */}
                        <div
                          style={{
                            display: "grid",
                            gridTemplateColumns: "1fr auto auto",
                            gap: 6,
                            alignItems: "center",
                          }}
                        >
                          <input
                            type="text"
                            value={inviteCustomBrief}
                            onChange={(e) => setInviteCustomBrief(e.target.value)}
                            placeholder="Specifické zadání / zodpovědnost této role v této zasedačce (např. Kontroluj bezpečnost a testy)…"
                            style={{
                              padding: "6px 9px",
                              borderRadius: 7,
                              background: "rgba(2, 11, 24, 0.95)",
                              border: "1px solid rgba(64, 202, 255, 0.38)",
                              color: "#eafbff",
                              fontSize: 11,
                            }}
                            data-testid={`room-${room.id}-invite-brief-input`}
                          />
                          <select
                            value={invitePermissionPolicy}
                            onChange={(e) =>
                              setInvitePermissionPolicy(
                                e.target.value as "AUTO_ALLOW" | "ASK_USER"
                              )
                            }
                            style={{
                              padding: "6px 8px",
                              borderRadius: 7,
                              background: "rgba(2, 11, 24, 0.95)",
                              border: "1px solid rgba(64, 202, 255, 0.38)",
                              color: "#eafbff",
                              fontSize: 11,
                            }}
                          >
                            <option value="AUTO_ALLOW">Oprávnění: AUTO_ALLOW</option>
                            <option value="ASK_USER">Oprávnění: ASK_USER</option>
                          </select>
                          <button
                            type="button"
                            className="select-chip active"
                            onClick={() =>
                              inviteCliAgentToBoardroom(
                                room.id,
                                inviteSelectedAgentId,
                                inviteSelectedRole,
                                inviteCustomBrief,
                                invitePermissionPolicy
                              )
                            }
                            data-testid={`room-${room.id}-confirm-invite-btn`}
                          >
                            <Check size={12} /> Přizvat do zasedačky ({room.projectCwd})
                          </button>
                        </div>
                      </div>
                    )}

                    {/* ========================================================= */}
                    {/* PŘIZVANÍ CLI AGENTI V ZASEDAČCE, JEJICH ROLE A CWD        */}
                    {/* ========================================================= */}
                    <div style={{ display: "grid", gap: 6 }}>
                      <div
                        style={{
                          display: "flex",
                          justifyContent: "space-between",
                          alignItems: "center",
                          fontSize: 10.5,
                          color: "#8cb5cf",
                        }}
                      >
                        <span>
                          Přizvaní CLI agenti pracující společně ve složce{" "}
                          <code style={{ color: "#6df2b4" }}>{room.projectCwd}</code> (každému můžeš určit roli, instrukce a rovnou ho spustit):
                        </span>
                        <span>{participants.length} aktivních agentů v týmu</span>
                      </div>

                      <div
                        style={{
                          display: "grid",
                          gridTemplateColumns: "repeat(auto-fit, minmax(245px, 1fr))",
                          gap: 7,
                        }}
                      >
                        {participants.map((p) => {
                          const previewCmd = `cd ${room.projectCwd} && ${p.cliTemplate.replace(
                            "{prompt}",
                            `"[Role: ${p.roleTitle}] ${room.activeTask.slice(0, 36)}…"`
                          )}`;
                          return (
                            <div
                              key={p.agentId}
                              data-testid={`room-${room.id}-participant-${p.agentId}`}
                              style={{
                                padding: "8px 10px",
                                borderRadius: 10,
                                border: "1px solid rgba(56, 224, 255, 0.35)",
                                background: "rgba(3, 12, 28, 0.9)",
                                display: "grid",
                                gap: 6,
                                fontSize: 10.5,
                              }}
                            >
                              <div
                                style={{
                                  display: "flex",
                                  justifyContent: "space-between",
                                  alignItems: "center",
                                  gap: 6,
                                }}
                              >
                                <strong style={{ color: "#eafbff", fontSize: 11.5 }}>
                                  <TerminalSquare
                                    size={11}
                                    style={{ display: "inline", marginRight: 4, color: "#38e0ff" }}
                                  />
                                  {p.agentName} (<code>{p.agentId}</code>)
                                </strong>
                                <div style={{ display: "flex", gap: 4 }}>
                                  <button
                                    type="button"
                                    className="select-chip active"
                                    onClick={() => void launchParticipantInTermuxCwd(room, p)}
                                    title={`Spustit CLI agenta ${p.agentName} s jeho rolí přímo ve složce ${room.projectCwd}`}
                                    data-testid={`room-${room.id}-run-agent-${p.agentId}`}
                                  >
                                    <Play size={10} /> Spustit v CWD
                                  </button>
                                  {participants.length > 1 && (
                                    <button
                                      type="button"
                                      className="select-chip danger"
                                      onClick={() => removeParticipantFromRoom(room.id, p.agentId)}
                                      title="Odebrat agenta ze zasedačky"
                                    >
                                      <X size={10} />
                                    </button>
                                  )}
                                </div>
                              </div>

                              {/* Role selector dropdown + Permission tier selector */}
                              <div style={{ display: "grid", gridTemplateColumns: "1fr auto", gap: 5 }}>
                                <select
                                  value={p.role}
                                  onChange={(e) => {
                                    const nextRole = e.target.value as BoardroomAgentRole;
                                    const preset = BOARDROOM_ROLE_PRESETS.find(
                                      (r) => r.role === nextRole
                                    );
                                    updateParticipantInRoom(room.id, p.agentId, {
                                      role: nextRole,
                                      roleTitle: preset?.title ?? nextRole,
                                      customBrief: preset?.defaultBrief ?? p.customBrief,
                                    });
                                  }}
                                  aria-label={`Role pro ${p.agentName}`}
                                  data-testid={`room-${room.id}-role-select-${p.agentId}`}
                                  style={{
                                    padding: "4px 6px",
                                    borderRadius: 6,
                                    background: "rgba(2, 10, 23, 0.95)",
                                    border: "1px solid rgba(64, 202, 255, 0.35)",
                                    color: "#fde047",
                                    fontSize: 10.5,
                                    fontWeight: 600,
                                  }}
                                >
                                  {BOARDROOM_ROLE_PRESETS.map((preset) => (
                                    <option key={preset.role} value={preset.role}>
                                      Role: {preset.title}
                                    </option>
                                  ))}
                                </select>
                                <select
                                  value={p.permissionPolicy}
                                  onChange={(e) =>
                                    updateParticipantInRoom(room.id, p.agentId, {
                                      permissionPolicy: e.target.value as "AUTO_ALLOW" | "ASK_USER",
                                    })
                                  }
                                  aria-label={`Oprávnění pro ${p.agentName}`}
                                  style={{
                                    padding: "4px 6px",
                                    borderRadius: 6,
                                    background: "rgba(2, 10, 23, 0.95)",
                                    border: "1px solid rgba(64, 202, 255, 0.3)",
                                    color: "#93c5fd",
                                    fontSize: 10,
                                  }}
                                >
                                  <option value="AUTO_ALLOW">AUTO_ALLOW</option>
                                  <option value="ASK_USER">ASK_USER</option>
                                </select>
                              </div>

                              {/* Editable Role Instructions / Brief */}
                              <input
                                type="text"
                                value={p.customBrief}
                                onChange={(e) =>
                                  updateParticipantInRoom(room.id, p.agentId, {
                                    customBrief: e.target.value,
                                  })
                                }
                                placeholder="Úkol a zodpovědnost této role…"
                                data-testid={`room-${room.id}-brief-input-${p.agentId}`}
                                style={{
                                  padding: "4px 7px",
                                  borderRadius: 6,
                                  background: "rgba(2, 9, 20, 0.95)",
                                  border: "1px solid rgba(64, 202, 255, 0.22)",
                                  color: "#d9f4ff",
                                  fontSize: 10,
                                }}
                              />

                              {/* Exact Termux CLI command with CWD binding */}
                              <div
                                style={{
                                  fontSize: 9.5,
                                  color: "#6df2b4",
                                  fontFamily: "var(--font-mono, monospace)",
                                  whiteSpace: "nowrap",
                                  overflow: "hidden",
                                  textOverflow: "ellipsis",
                                }}
                                title={p.lastTerminalCommand || previewCmd}
                              >
                                $ {p.lastTerminalCommand || previewCmd}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>

                    {/* Task Input & State Machine Controls */}
                    <div style={{ display: "grid", gap: 6 }}>
                      <div style={{ display: "grid", gridTemplateColumns: "1fr auto", gap: 6 }}>
                        <input
                          type="text"
                          value={room.activeTask}
                          onChange={(e) =>
                            updateRoom(room.id, (r) => ({ ...r, activeTask: e.target.value }))
                          }
                          placeholder="Zadej společný úkol pro agenty v zasedací místnosti…"
                          style={{
                            padding: "6px 10px",
                            borderRadius: 8,
                            background: "rgba(3, 14, 30, 0.95)",
                            border: "1px solid rgba(64, 202, 255, 0.4)",
                            color: "#eafbff",
                            fontSize: 11.5,
                          }}
                          data-testid={`room-${room.id}-task-input`}
                        />
                        <button
                          type="button"
                          className="select-chip active"
                          disabled={isRunning}
                          onClick={() => void runFullStateMachineLoop(room)}
                          data-testid={`room-${room.id}-run-state-machine-btn`}
                        >
                          <Play size={12} />{" "}
                          {isRunning
                            ? "Běží State Machine…"
                            : "Spustit Agent OS smyčku (Planner → Executor → Critic → Checkpoint)"}
                        </button>
                      </div>

                      {/* Step-by-step & Self-healing / Checkpoint controls */}
                      <div style={{ display: "flex", flexWrap: "wrap", gap: 5 }}>
                        <button
                          type="button"
                          className="select-chip"
                          disabled={isRunning}
                          onClick={() => void runPlannerPhase(room)}
                          data-testid={`room-${room.id}-step-planner-btn`}
                        >
                          1. Planner (Sestavit DAG plán)
                        </button>
                        <button
                          type="button"
                          className="select-chip"
                          disabled={isRunning}
                          onClick={() => void runNextStepInRoom(room)}
                          data-testid={`room-${room.id}-step-next-btn`}
                        >
                          2. Další krok (Executor → Critic → Checkpoint)
                        </button>
                        <button
                          type="button"
                          className="select-chip"
                          disabled={isRunning}
                          onClick={() =>
                            void runNextStepInRoom(room, {
                              forceApprovePermission: true,
                              simulateCriticDefectOnce: true,
                            })
                          }
                          title="Nasimuluje chybu ve výstupu Executoru, kterou Critic (Validator) zachytí a vrátí zpět Executoru s přesným popisem opravy."
                          data-testid={`room-${room.id}-simulate-critic-reject-btn`}
                        >
                          <AlertTriangle size={11} /> Otestovat Critic vrácení k opravě (Self-Heal)
                        </button>
                        <button
                          type="button"
                          className="select-chip"
                          onClick={() => void triggerLiveFailoverTest(room)}
                          title="Nasimuluje HTTP 429 Rate Limit na primárním modelu a ukáže okamžitý přechod na záložní model bez přerušení úkolu."
                          data-testid={`room-${room.id}-test-failover-btn`}
                        >
                          <Zap size={11} /> Otestovat HTTP 429 Model Failover
                        </button>
                        {lastCheckpoint && room.phase !== "COMPLETED" && (
                          <button
                            type="button"
                            className="select-chip active"
                            onClick={() =>
                              void runFullStateMachineLoop(room, true)
                            }
                            data-testid={`room-${room.id}-resume-checkpoint-btn`}
                          >
                            <RotateCcw size={11} /> Navázat na Checkpoint ({lastCheckpoint.checkpointId})
                          </button>
                        )}
                        {room.steps.length > 0 && (
                          <button
                            type="button"
                            className="select-chip"
                            onClick={() => {
                              const synth = synthesizeSkillFromCompletedRun(room);
                              setSkillsRegistry((prev) => [
                                synth,
                                ...prev.filter((s) => s.name !== synth.name),
                              ]);
                              onSaveSkillToBackend?.(synth);
                              onNotice?.(
                                `Nový modulární Skill „${synth.name}“ vygenerován a uložen do Skills Registry!`
                              );
                            }}
                            data-testid={`room-${room.id}-synthesize-skill-btn`}
                          >
                            <Sparkles size={11} /> Uložit postup jako nový Skill do Skills Registry
                          </button>
                        )}
                      </div>
                    </div>

                    {/* Permission Gate Interactive Prompt when paused in AWAITING_PERMISSION */}
                    {room.phase === "AWAITING_PERMISSION" && (
                      <div
                        data-testid={`room-${room.id}-permission-gate-banner`}
                        style={{
                          padding: "8px 10px",
                          borderRadius: 10,
                          border: "1px solid rgba(250, 204, 21, 0.75)",
                          background: "rgba(66, 38, 6, 0.85)",
                          display: "flex",
                          justifyContent: "space-between",
                          alignItems: "center",
                          flexWrap: "wrap",
                          gap: 8,
                        }}
                      >
                        <span style={{ fontSize: 11, color: "#fef08a" }}>
                          <ShieldAlert size={13} style={{ display: "inline", marginRight: 5 }} />
                          <strong>Permission Gate (ASK_USER):</strong> Krok #
                          {room.activeStepIndex + 1} (
                          {room.steps[room.activeStepIndex]?.title}) vyžaduje zápis/spuštění nástrojů{" "}
                          <code>
                            [{room.steps[room.activeStepIndex]?.requiredTools.join(", ")}]
                          </code>
                          .
                        </span>
                        <div style={{ display: "flex", gap: 6 }}>
                          <button
                            type="button"
                            className="select-chip active"
                            onClick={() =>
                              void runNextStepInRoom(room, { forceApprovePermission: true })
                            }
                            data-testid={`room-${room.id}-approve-permission-btn`}
                          >
                            <Check size={11} /> Schválit a provést krok
                          </button>
                          <button
                            type="button"
                            className="select-chip"
                            onClick={() => void runFullStateMachineLoop(room, true)}
                          >
                            Schválit a dokončit smyčku
                          </button>
                        </div>
                      </div>
                    )}

                    {/* State Machine Steps DAG Visualization */}
                    {room.steps.length > 0 && (
                      <div style={{ display: "grid", gap: 5 }}>
                        <div
                          style={{
                            display: "flex",
                            justifyContent: "space-between",
                            alignItems: "center",
                            fontSize: 10.5,
                            color: "#8cb5cf",
                          }}
                        >
                          <span>
                            Stavový automat úkolu ({room.steps.filter((s) => s.status === "checkpointed").length}/
                            {room.steps.length} checkpointů uloženo)
                          </span>
                          {room.tokensBeforeCompression > 0 && (
                            <span>
                              Komprese kontextu:{" "}
                              <code>
                                {room.tokensBeforeCompression} → {room.tokensAfterCompression} tokenů
                              </code>
                            </span>
                          )}
                        </div>
                        <div
                          style={{
                            display: "grid",
                            gridTemplateColumns: "repeat(auto-fit, minmax(175px, 1fr))",
                            gap: 6,
                          }}
                        >
                          {room.steps.map((st) => (
                            <div
                              key={st.id}
                              style={{
                                padding: "7px 9px",
                                borderRadius: 9,
                                border:
                                  st.status === "checkpointed"
                                    ? "1px solid rgba(109, 242, 180, 0.65)"
                                    : st.status === "rejected_by_critic"
                                      ? "1px solid rgba(251, 113, 133, 0.8)"
                                      : st.status === "awaiting_permission"
                                        ? "1px solid rgba(250, 204, 21, 0.8)"
                                        : "1px solid rgba(64, 202, 255, 0.28)",
                                background: "rgba(3, 12, 27, 0.88)",
                                fontSize: 10.5,
                                display: "grid",
                                gap: 3,
                              }}
                            >
                              <div style={{ display: "flex", justifyContent: "space-between", gap: 4 }}>
                                <strong style={{ color: "#eafbff" }}>{st.title}</strong>
                                <code>{st.permissionLevel}</code>
                              </div>
                              <span style={{ color: "#93c5fd" }}>
                                Agent: <strong>{st.assignedAgentName}</strong>
                                {st.retryCount > 0 ? ` · Oprava #${st.retryCount}` : ""}
                              </span>
                              <span style={{ color: "#8cb5cf" }}>
                                Nástroje: <code>{st.requiredTools.join(", ")}</code>
                              </span>
                              {st.criticVerdict && (
                                <span
                                  style={{
                                    color:
                                      st.criticVerdict === "APPROVE" ? "#6df2b4" : "#fda4af",
                                    fontWeight: 600,
                                  }}
                                >
                                  Critic: {st.criticVerdict}{" "}
                                  {st.checkpointHash ? `(${st.checkpointHash})` : ""}
                                </span>
                              )}
                            </div>
                          ))}
                        </div>
                      </div>
                    )}

                    {/* Context Compression Digest Banner (Layer 3) */}
                    {room.compressedContextSummary && (
                      <div
                        style={{
                          padding: "6px 9px",
                          borderRadius: 8,
                          background: "rgba(8, 33, 64, 0.72)",
                          border: "1px dashed rgba(56, 224, 255, 0.35)",
                          fontSize: 10.5,
                          color: "#bae6fd",
                        }}
                      >
                        <strong>Komprese kontextu (Layer 3):</strong> {room.compressedContextSummary}
                      </div>
                    )}

                    {/* Live Boardroom Transcript Stream */}
                    <div
                      style={{
                        maxHeight: 185,
                        overflowY: "auto",
                        borderRadius: 9,
                        background: "rgba(2, 9, 22, 0.92)",
                        border: "1px solid rgba(64, 202, 255, 0.22)",
                        padding: 8,
                        display: "grid",
                        gap: 5,
                        fontSize: 11,
                      }}
                    >
                      {room.messages.slice(-10).map((m) => (
                        <div
                          key={m.id}
                          style={{
                            padding: "4px 7px",
                            borderRadius: 6,
                            background:
                              m.role === "critic"
                                ? "rgba(16, 52, 46, 0.55)"
                                : m.role === "checkpoint"
                                  ? "rgba(20, 42, 82, 0.55)"
                                  : "rgba(7, 22, 46, 0.65)",
                            borderLeft:
                              m.role === "planner"
                                ? "3px solid #ffb85c"
                                : m.role === "executor"
                                  ? "3px solid #38e0ff"
                                  : m.role === "critic"
                                    ? "3px solid #6df2b4"
                                    : m.role === "checkpoint"
                                      ? "3px solid #c084fc"
                                      : "3px solid #94a3b8",
                          }}
                        >
                          <div style={{ display: "flex", justifyContent: "space-between", fontSize: 10, color: "#8cb5cf" }}>
                            <strong>
                              [{m.phase}] {m.senderName}
                            </strong>
                            <span>
                              {m.modelBadge ? <code>{m.modelBadge}</code> : null} {m.timestamp}
                            </span>
                          </div>
                          <div style={{ color: "#eafbff", marginTop: 2, whiteSpace: "pre-wrap" }}>
                            {m.text}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* ================================================================= */}
        {/* TAB 2: SAMOSTATNÁ OKNA PRO KAŽDÉHO CLI AGENTA                     */}
        {/* ================================================================= */}
        {activeTab === "agent-windows" && (
          <div style={{ display: "grid", gap: 10, overflowY: "auto", paddingRight: 4 }}>
            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                flexWrap: "wrap",
                gap: 6,
              }}
            >
              <span style={{ fontSize: 11, color: "#8cb5cf" }}>
                Každý CLI agent má své vlastní nezávislé okno s vlastním terminálem, historií a stavem. Kliknutím otevřeš nebo fokusuješ okno agenta:
              </span>
              <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                {allAgents.map((ag) => {
                  const isOpen = agentWindows.some((w) => w.agentId === ag.id);
                  return (
                    <button
                      key={ag.id}
                      type="button"
                      className={`select-chip ${isOpen ? "active" : ""}`}
                      onClick={() => openDedicatedAgentWindow(ag)}
                      data-testid={`open-agent-window-${ag.id}`}
                    >
                      <TerminalSquare size={11} /> {isOpen ? "Otevřeno:" : "+ Otevřít okno:"}{" "}
                      {ag.name} ({ag.id})
                    </button>
                  );
                })}
              </div>
            </div>

            <div
              style={{
                display: "grid",
                gridTemplateColumns: "repeat(auto-fit, minmax(360px, 1fr))",
                gap: 10,
              }}
            >
              {agentWindows.map((win) => (
                <div
                  key={win.windowId}
                  data-testid={`dedicated-agent-window-${win.agentId}`}
                  style={{
                    borderRadius: 12,
                    border: "1px solid rgba(56, 224, 255, 0.45)",
                    background: "rgba(4, 15, 34, 0.94)",
                    padding: 10,
                    display: "grid",
                    gap: 8,
                  }}
                >
                  <div
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      alignItems: "center",
                      borderBottom: "1px solid rgba(64, 202, 255, 0.2)",
                      paddingBottom: 6,
                    }}
                  >
                    <div>
                      <strong style={{ fontSize: 12.5, color: "#eafbff" }}>
                        {win.agentName} ({win.agentId})
                      </strong>
                      <span style={{ fontSize: 10, color: "#8cb5cf", display: "block" }}>
                        CLI: <code>{win.cliCommandTemplate}</code> · CWD:{" "}
                        <code>{win.projectCwd}</code> · Stav:{" "}
                        <code style={{ color: "#6df2b4" }}>{win.status.toUpperCase()}</code>
                      </span>
                    </div>
                    <div style={{ display: "flex", gap: 4 }}>
                      <button
                        type="button"
                        className="select-chip"
                        onClick={() =>
                          setAgentWindows((prev) =>
                            prev.map((w) =>
                              w.windowId === win.windowId
                                ? { ...w, minimized: !w.minimized }
                                : w
                            )
                          )
                        }
                      >
                        {win.minimized ? <Maximize2 size={11} /> : <Minimize2 size={11} />}
                      </button>
                      <button
                        type="button"
                        className="select-chip danger"
                        onClick={() =>
                          setAgentWindows((prev) =>
                            prev.filter((w) => w.windowId !== win.windowId)
                          )
                        }
                      >
                        <X size={11} />
                      </button>
                    </div>
                  </div>

                  {!win.minimized && (
                    <>
                      <div
                        style={{
                          height: 150,
                          overflowY: "auto",
                          borderRadius: 8,
                          background: "rgba(2, 8, 19, 0.95)",
                          border: "1px solid rgba(64, 202, 255, 0.2)",
                          padding: 8,
                          fontFamily: "var(--font-mono, monospace)",
                          fontSize: 10.5,
                          display: "grid",
                          gap: 4,
                        }}
                      >
                        {win.logs.map((l) => (
                          <div
                            key={l.id}
                            style={{
                              color:
                                l.type === "prompt"
                                  ? "#38e0ff"
                                  : l.type === "stderr"
                                    ? "#fda4af"
                                    : "#d9f4ff",
                            }}
                          >
                            <span style={{ color: "#64748b" }}>[{l.time}] </span>
                            {l.text}
                          </div>
                        ))}
                      </div>

                      <div style={{ display: "grid", gridTemplateColumns: "1fr auto", gap: 6 }}>
                        <input
                          type="text"
                          value={win.promptInput}
                          onChange={(e) =>
                            setAgentWindows((prev) =>
                              prev.map((w) =>
                                w.windowId === win.windowId
                                  ? { ...w, promptInput: e.target.value }
                                  : w
                              )
                            )
                          }
                          onKeyDown={(e) => {
                            if (e.key === "Enter") {
                              void runPromptInAgentWindow(win);
                            }
                          }}
                          placeholder={`Prompt pro ${win.agentName}…`}
                          style={{
                            padding: "5px 8px",
                            borderRadius: 7,
                            background: "rgba(3, 14, 30, 0.9)",
                            border: "1px solid rgba(64, 202, 255, 0.35)",
                            color: "#e9f8ff",
                            fontSize: 11,
                          }}
                          data-testid={`agent-window-input-${win.agentId}`}
                        />
                        <button
                          type="button"
                          className="select-chip active"
                          disabled={win.status === "running"}
                          onClick={() => void runPromptInAgentWindow(win)}
                          data-testid={`agent-window-send-${win.agentId}`}
                        >
                          <Send size={11} /> Odeslat
                        </button>
                      </div>
                    </>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}

        {/* ================================================================= */}
        {/* TAB 3: 5 VRSTEV AGENT OS (SKILLS, AGENTS.MD, ROUTER & GATE)       */}
        {/* ================================================================= */}
        {activeTab === "layers" && (
          <div
            style={{
              display: "grid",
              gridTemplateColumns: "repeat(auto-fit, minmax(380px, 1fr))",
              gap: 12,
              overflowY: "auto",
              paddingRight: 4,
            }}
          >
            {/* Vrstva 2: Skills Registry */}
            <div
              style={{
                padding: 12,
                borderRadius: 12,
                border: "1px solid rgba(64, 202, 255, 0.35)",
                background: "rgba(4, 16, 36, 0.9)",
                display: "grid",
                gap: 8,
              }}
            >
              <strong style={{ fontSize: 12.5, color: "#eafbff" }}>
                Vrstva 2 · Skills Registry (YAML + # Postup + # Kontrola kvality)
              </strong>
              <span style={{ fontSize: 10.5, color: "#8cb5cf" }}>
                Modulární Markdown dovednosti, které si Planner automaticky vyhledá podle <code>trigger</code> a Critic podle <code># Kontrola kvality</code> validuje.
              </span>
              <div style={{ display: "flex", flexWrap: "wrap", gap: 5 }}>
                {skillsRegistry.map((sk) => (
                  <button
                    key={sk.name}
                    type="button"
                    className="select-chip"
                    onClick={() => setNewSkillMarkdown(sk.rawMarkdown)}
                  >
                    <code>{sk.name}</code> ({sk.requiredTools.join(", ")})
                  </button>
                ))}
              </div>
              <textarea
                rows={9}
                value={newSkillMarkdown}
                onChange={(e) => setNewSkillMarkdown(e.target.value)}
                style={{
                  width: "100%",
                  padding: 8,
                  borderRadius: 8,
                  background: "rgba(2, 9, 22, 0.95)",
                  border: "1px solid rgba(64, 202, 255, 0.3)",
                  color: "#e9f8ff",
                  fontFamily: "var(--font-mono, monospace)",
                  fontSize: 10.5,
                }}
                data-testid="agent-os-skill-editor"
              />
              <button
                type="button"
                className="select-chip active"
                onClick={() => {
                  const parsed = parseModularSkillMarkdown(newSkillMarkdown);
                  setSkillsRegistry((prev) => [
                    parsed,
                    ...prev.filter((s) => s.name !== parsed.name),
                  ]);
                  onSaveSkillToBackend?.(parsed);
                  onNotice?.(`Skill „${parsed.name}“ uložen do Skills Registry.`);
                }}
                data-testid="save-modular-skill-btn"
              >
                <Save size={12} /> Uložit / aktualizovat Skill v Skills Registry
              </button>
            </div>

            {/* Vrstva 3: Workspace & Paměť (Globální AGENTS.md) */}
            <div
              style={{
                padding: 12,
                borderRadius: 12,
                border: "1px solid rgba(64, 202, 255, 0.35)",
                background: "rgba(4, 16, 36, 0.9)",
                display: "grid",
                gap: 8,
              }}
            >
              <strong style={{ fontSize: 12.5, color: "#eafbff" }}>
                Vrstva 3 · Workspace & Context Manager (Globální pravidla AGENTS.md)
              </strong>
              <span style={{ fontSize: 10.5, color: "#8cb5cf" }}>
                Trvalé instrukce platné pro celou aplikaci (styl, omezení, Permission Gate, pravidla pro Critic). Automaticky se vkládají do všech zasedacích místností i oken agentů.
              </span>
              <textarea
                rows={11}
                value={globalAgentsMd}
                onChange={(e) => setGlobalAgentsMd(e.target.value)}
                style={{
                  width: "100%",
                  padding: 8,
                  borderRadius: 8,
                  background: "rgba(2, 9, 22, 0.95)",
                  border: "1px solid rgba(64, 202, 255, 0.3)",
                  color: "#e9f8ff",
                  fontFamily: "var(--font-mono, monospace)",
                  fontSize: 10.5,
                }}
                data-testid="global-agents-md-textarea"
              />
              <button
                type="button"
                className="select-chip"
                onClick={() => setGlobalAgentsMd(DEFAULT_GLOBAL_AGENTS_MD)}
              >
                <RotateCcw size={11} /> Obnovit výchozí AGENTS.md
              </button>
            </div>

            {/* Vrstva 4 & 5: Permission Gate & Role-Based Model Router */}
            <div
              style={{
                padding: 12,
                borderRadius: 12,
                border: "1px solid rgba(64, 202, 255, 0.35)",
                background: "rgba(4, 16, 36, 0.9)",
                display: "grid",
                gap: 8,
              }}
            >
              <strong style={{ fontSize: 12.5, color: "#eafbff" }}>
                Vrstva 5 · Model Router (Rozdělení podle role & Auto-Failover 429)
              </strong>
              <span style={{ fontSize: 10.5, color: "#8cb5cf" }}>
                Každá fáze stavového automatu používá specializovaný model se záložním řetězcem při HTTP 429 / výpadku:
              </span>
              {(["planner", "executor", "critic"] as const).map((roleKey) => (
                <div
                  key={roleKey}
                  style={{
                    display: "grid",
                    gridTemplateColumns: "130px 1fr",
                    alignItems: "center",
                    gap: 6,
                    fontSize: 11,
                  }}
                >
                  <strong style={{ color: "#bde8ff", textTransform: "uppercase" }}>
                    {roleKey}:
                  </strong>
                  <div style={{ display: "flex", flexWrap: "wrap", gap: 4 }}>
                    {FREE_CLOUD_MODELS.map((m) => {
                      const isPrimary = routingTable[roleKey][0] === m.id;
                      return (
                        <button
                          key={m.id}
                          type="button"
                          className={`select-chip ${isPrimary ? "active" : ""}`}
                          onClick={() =>
                            setRoutingTable((prev) => ({
                              ...prev,
                              [roleKey]: [
                                m.id,
                                ...prev[roleKey].filter((x) => x !== m.id),
                              ] as FreeCloudModelId[],
                            }))
                          }
                        >
                          {m.shortLabel}
                        </button>
                      );
                    })}
                  </div>
                </div>
              ))}

              <div
                style={{
                  borderTop: "1px solid rgba(64, 202, 255, 0.2)",
                  paddingTop: 8,
                  fontSize: 10.5,
                  color: "#8cb5cf",
                  display: "grid",
                  gap: 4,
                }}
              >
                <strong style={{ color: "#eafbff" }}>
                  Vrstva 4 · Permission Gate (3 úrovně oprávnění nástrojů):
                </strong>
                <div>
                  • <code style={{ color: "#6df2b4" }}>AUTO_ALLOW</code>: <code>read_files</code>,{" "}
                  <code>search_code</code>, <code>git_status</code>, <code>git_diff</code>,{" "}
                  <code>memory_search</code>
                </div>
                <div>
                  • <code style={{ color: "#fde047" }}>ASK_USER</code>: <code>write_file</code>,{" "}
                  <code>delete_file</code>, <code>run_termux_cmd</code>, <code>install_tool</code>,{" "}
                  <code>http_post</code>
                </div>
                <div>
                  • <code style={{ color: "#fda4af" }}>BLOCKED</code>: <code>rm -rf /</code>,{" "}
                  <code>mkfs</code>, <code>dd if=</code>, exfiltrace privátních klíčů
                </div>
              </div>
            </div>
          </div>
        )}
      </section>
    </div>
  );
}
