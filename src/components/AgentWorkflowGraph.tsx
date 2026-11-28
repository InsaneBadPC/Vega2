import type { MultiAgentRun, MultiAgentStep } from "@/lib/multiAgent";
import { getIdleMultiAgentSteps } from "@/lib/multiAgent";

type AgentWorkflowGraphProps = {
  run: MultiAgentRun | null;
  activeAgentId: string;
  activeAgentName: string;
  flowPulse: boolean;
  onSelectAgentId: (agentId: string) => void;
};

const NODE_POSITIONS: Record<
  "B09" | "B08" | "B10",
  { x: number; y: number; shortLabel: string; tag: string }
> = {
  B09: { x: 34, y: 24, shortLabel: "Antigravity", tag: "PLÁN" },
  B08: { x: 110, y: 20, shortLabel: "Kilo Code", tag: "KÓD" },
  B10: { x: 186, y: 24, shortLabel: "Freebuff", tag: "TEST" },
};

export default function AgentWorkflowGraph({
  run,
  activeAgentId,
  activeAgentName,
  flowPulse,
  onSelectAgentId,
}: AgentWorkflowGraphProps) {
  const steps: MultiAgentStep[] = run?.steps ?? getIdleMultiAgentSteps();
  const isRunning = run?.status === "running";
  const doneCount = steps.filter((s) => s.status === "done").length;

  const isEdgeActive = (edge: MultiAgentRun["activeEdge"]) =>
    isRunning && run?.activeEdge === edge;

  const caption =
    run && run.status === "running"
      ? `Spolupráce (${doneCount}/3): ${steps[run.activeStepIndex]?.agentName} · ${steps[run.activeStepIndex]?.roleLabel}`
      : run && run.status === "done"
        ? `Tým dokončil (3/3): Antigravity → Kilo Code → Freebuff`
        : `${activeAgentName} → orchestrátor → diff`;

  return (
    <div
      className={`flow-graph-wrap ${flowPulse || isRunning ? "pulsing" : ""}`}
      data-testid="agent-workflow-graph"
      data-collab-status={run?.status ?? "idle"}
    >
      <svg viewBox="0 0 220 92" className="flow-graph-svg" role="img" aria-label="Graf práce agentů">
        {/* Background connecting graph */}
        <g className="flow-edges">
          <line
            x1="34"
            y1="24"
            x2="110"
            y2="58"
            className={isEdgeActive("plan-to-orch") ? "edge-active" : ""}
          />
          <line
            x1="34"
            y1="24"
            x2="110"
            y2="20"
            className={isEdgeActive("orch-to-code") ? "edge-active" : ""}
          />
          <line
            x1="110"
            y1="58"
            x2="110"
            y2="20"
            className={isEdgeActive("orch-to-code") ? "edge-active" : ""}
          />
          <line
            x1="110"
            y1="20"
            x2="186"
            y2="24"
            className={isEdgeActive("code-to-review") ? "edge-active" : ""}
          />
          <line
            x1="110"
            y1="58"
            x2="186"
            y2="24"
            className={isEdgeActive("code-to-review") ? "edge-active" : ""}
          />
          <line
            x1="186"
            y1="24"
            x2="186"
            y2="68"
            className={isEdgeActive("review-to-diff") || run?.status === "done" ? "edge-active" : ""}
          />
          <line
            x1="110"
            y1="58"
            x2="186"
            y2="68"
            className={run?.status === "done" ? "edge-active" : ""}
          />
        </g>

        {/* Central Orchestrator Cube */}
        <g className={`flow-cube-node ${isRunning ? "node-running" : ""}`}>
          <polygon points="110,45 123,52 123,66 110,73 97,66 97,52" />
          <polyline points="97,52 110,59 123,52" />
          <line x1="110" y1="59" x2="110" y2="73" />
          <text x="110" y="84" textAnchor="middle" className="flow-node-label">
            ORCH
          </text>
        </g>

        {/* Diff / Output Target Node */}
        <g className={`flow-diff-node ${run?.status === "done" ? "node-done" : ""}`}>
          <circle cx="186" cy="68" r="6" />
          <text x="186" y="84" textAnchor="middle" className="flow-node-label">
            DIFF
          </text>
        </g>

        {/* 3 Collaborating Agent Nodes */}
        {steps.map((step) => {
          const pos = NODE_POSITIONS[step.agentId];
          const isSelected = activeAgentId === step.agentId;
          return (
            <g
              key={step.agentId}
              className={`flow-agent-node status-${step.status} ${isSelected ? "is-selected" : ""}`}
              style={{ cursor: "pointer" }}
              onClick={(e) => {
                e.stopPropagation();
                onSelectAgentId(step.agentId);
              }}
            >
              <title>{`${step.agentName} (${step.roleLabel}): ${step.summary}`}</title>
              {step.status === "running" && (
                <circle cx={pos.x} cy={pos.y} r="12" className="flow-node-halo" />
              )}
              <circle
                cx={pos.x}
                cy={pos.y}
                r="7.5"
                stroke={step.color}
                className="flow-agent-circle"
              />
              <text x={pos.x} y={pos.y + 2.5} textAnchor="middle" className="flow-node-code">
                {step.status === "done" ? "✓" : step.agentId.slice(1)}
              </text>
              <text x={pos.x} y={pos.y - 10} textAnchor="middle" className="flow-node-tag">
                {pos.tag}
              </text>
            </g>
          );
        })}
      </svg>
      <small className="flow-caption">{caption}</small>
    </div>
  );
}
