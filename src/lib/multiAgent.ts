export type AgentStepRole = "architect" | "coder" | "reviewer";

export type AgentNodeStatus = "idle" | "running" | "done" | "error";

export type MultiAgentStep = {
  index: number;
  agentId: "B09" | "B08" | "B10";
  agentName: string;
  role: AgentStepRole;
  roleLabel: string;
  color: string;
  status: AgentNodeStatus;
  summary: string;
  output?: string;
  startedAt?: number;
  finishedAt?: number;
};

export type MultiAgentRun = {
  id: string;
  task: string;
  status: "idle" | "running" | "done" | "error";
  activeStepIndex: number;
  activeEdge: "none" | "plan-to-orch" | "orch-to-code" | "code-to-review" | "review-to-diff";
  steps: MultiAgentStep[];
  startedAt: number;
  finishedAt?: number;
  autoFixAttempt?: number;
  lastErrorDiagnostic?: string;
};

/**
 * Creates the initial 3-agent collaborative pipeline for a single user task:
 * 1) Antigravity (B09) — Architect & task planner
 * 2) Kilo Code (B08) — Code implementer & diff generator
 * 3) Freebuff CLI (B10) — Reviewer, build & test verifier
 */
export function createMultiAgentRun(task: string, now = Date.now()): MultiAgentRun {
  const cleanTask = task.trim();
  return {
    id: `collab-${now}`,
    task: cleanTask,
    status: "running",
    activeStepIndex: 0,
    activeEdge: "plan-to-orch",
    startedAt: now,
    autoFixAttempt: 0,
    steps: [
      {
        index: 0,
        agentId: "B09",
        agentName: "Antigravity",
        role: "architect",
        roleLabel: "Plán & architektura",
        color: "#ffb85c",
        status: "running",
        summary: `Rozkládá úkol „${cleanTask.slice(0, 44)}“ na kroky…`,
        startedAt: now,
      },
      {
        index: 1,
        agentId: "B08",
        agentName: "Kilo Code",
        role: "coder",
        roleLabel: "Implementace & diff",
        color: "#8aa6ff",
        status: "idle",
        summary: "Čeká na plán od Antigravity",
      },
      {
        index: 2,
        agentId: "B10",
        agentName: "Freebuff CLI",
        role: "reviewer",
        roleLabel: "Review & ověření",
        color: "#69f0ae",
        status: "idle",
        summary: "Čeká na kód od Kilo Code",
      },
    ],
  };
}

/**
 * Builds the exact handoff prompt passed to each collaborating CLI agent,
 * forwarding previous agent outputs so all 3 agents work together on one task.
 */
export function buildCollaborationPrompt(
  role: AgentStepRole,
  task: string,
  previousOutputs: string[]
): string {
  const clean = task.trim();
  if (role === "architect") {
    return `[ROLE: ARCHITECT] Rozlož úkol na 3 konkrétní kroky a urči soubory k úpravě: ${clean}`;
  }
  if (role === "coder") {
    const plan = previousOutputs[0] ? ` Plán od Antigravity: ${previousOutputs[0].slice(0, 320)}` : "";
    return `[ROLE: CODER] Implementuj úkol podle plánu a připrav čistý diff: ${clean}.${plan}`;
  }
  const impl = previousOutputs[1] ? ` Změny od Kilo Code: ${previousOutputs[1].slice(0, 320)}` : "";
  return `[ROLE: REVIEWER] Zkontroluj diff, ověř build/testy a napiš finální verdikt pro úkol: ${clean}.${impl}`;
}

/**
 * Advances a multi-agent run cleanly when step `stepIndex` finishes (or errors),
 * updating node statuses, active data-flow edge, and overall run state.
 */
export function advanceMultiAgentRun(
  run: MultiAgentRun,
  stepIndex: number,
  output: string,
  ok = true,
  now = Date.now()
): MultiAgentRun {
  const nextSteps = run.steps.map((step) => {
    if (step.index === stepIndex) {
      return {
        ...step,
        status: (ok ? "done" : "error") as AgentNodeStatus,
        summary: ok ? output.slice(0, 84) : `Chyba: ${output.slice(0, 76)}`,
        output,
        finishedAt: now,
      };
    }
    if (ok && step.index === stepIndex + 1) {
      return {
        ...step,
        status: "running" as AgentNodeStatus,
        summary:
          step.role === "coder"
            ? "Převzal plán → upravuje soubory projektu…"
            : "Převzal diff → spouští kontrolu a testy…",
        startedAt: now,
      };
    }
    return step;
  });

  if (!ok) {
    return {
      ...run,
      status: "error",
      activeStepIndex: stepIndex,
      activeEdge: "none",
      steps: nextSteps,
      finishedAt: now,
    };
  }

  const isComplete = stepIndex >= run.steps.length - 1;
  const edgeMap: Record<number, MultiAgentRun["activeEdge"]> = {
    0: "orch-to-code",
    1: "code-to-review",
    2: "review-to-diff",
  };

  return {
    ...run,
    status: isComplete ? "done" : "running",
    activeStepIndex: isComplete ? stepIndex : stepIndex + 1,
    activeEdge: edgeMap[stepIndex] ?? "review-to-diff",
    steps: nextSteps,
    finishedAt: isComplete ? now : undefined,
  };
}

/**
 * Triggers an automatic self-healing loop (Auto-Fix Loop) when Freebuff CLI (step 2)
 * detects a build/test error, routing the error diagnostic back to Kilo Code (step 1).
 */
export function triggerAutoFixIteration(
  run: MultiAgentRun,
  errorDiagnostic: string,
  now = Date.now()
): MultiAgentRun {
  const attempt = (run.autoFixAttempt ?? 0) + 1;
  return {
    ...run,
    status: "running",
    activeStepIndex: 1,
    activeEdge: "orch-to-code",
    autoFixAttempt: attempt,
    lastErrorDiagnostic: errorDiagnostic,
    finishedAt: undefined,
    steps: run.steps.map((step) => {
      if (step.index === 1) {
        return {
          ...step,
          status: "running",
          summary: `[Auto-Fix #${attempt}] Opravuje chybu: ${errorDiagnostic.slice(0, 56)}`,
          startedAt: now,
          finishedAt: undefined,
        };
      }
      if (step.index === 2) {
        return {
          ...step,
          status: "idle",
          summary: `Čeká na Auto-Fix #${attempt} od Kilo Code`,
          finishedAt: undefined,
        };
      }
      return step;
    }),
  };
}

export function getIdleMultiAgentSteps(): MultiAgentStep[] {
  return [
    {
      index: 0,
      agentId: "B09",
      agentName: "Antigravity",
      role: "architect",
      roleLabel: "Plán & architektura",
      color: "#ffb85c",
      status: "idle",
      summary: "Připraven k rozkladu úkolu",
    },
    {
      index: 1,
      agentId: "B08",
      agentName: "Kilo Code",
      role: "coder",
      roleLabel: "Implementace & diff",
      color: "#8aa6ff",
      status: "idle",
      summary: "Připraven k úpravě kódu",
    },
    {
      index: 2,
      agentId: "B10",
      agentName: "Freebuff CLI",
      role: "reviewer",
      roleLabel: "Review & ověření",
      color: "#69f0ae",
      status: "idle",
      summary: "Připraven k ověření buildu",
    },
  ];
}

