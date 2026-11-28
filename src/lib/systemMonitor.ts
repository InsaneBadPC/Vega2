export type SystemMetrics = {
  cpu: number;
  ram: number;
  gpu: number;
};

export type MetricChannel = keyof SystemMetrics;

export type LoadLevel = "nominal" | "elevated" | "high";

export type MonitorTickResult = {
  metrics: SystemMetrics;
  deltas: SystemMetrics;
  composite: number;
  spiking: Record<MetricChannel, boolean>;
};

export type MonitorStepOptions = {
  /** Phase counter (monotonically increasing tick index) for organic wave drift */
  tick: number;
  /** Optional random source in [0, 1); defaults to Math.random */
  rng?: () => number;
  /** Optional momentary workload burst (e.g. when dispatching an AI agent task) */
  burst?: number;
};

const BOUNDS: Record<MetricChannel, { min: number; max: number; baseline: number; volatility: number }> = {
  cpu: { min: 10, max: 94, baseline: 38, volatility: 9.5 },
  ram: { min: 32, max: 89, baseline: 64, volatility: 3.2 },
  gpu: { min: 14, max: 92, baseline: 48, volatility: 8.5 },
};

function clampInt(value: number, min: number, max: number): number {
  return Math.round(Math.min(max, Math.max(min, value)));
}

/**
 * Computes the next real-time simulated CPU/RAM/GPU telemetry snapshot.
 * Combines smooth sinusoidal workload waves, mean reversion toward realistic
 * baselines, stochastic micro-fluctuations, and optional agent burst spikes.
 */
export function stepSystemMetrics(
  prev: SystemMetrics,
  options: MonitorStepOptions
): MonitorTickResult {
  const rng = options.rng ?? Math.random;
  const tick = options.tick;
  const burst = Math.max(0, Math.min(35, options.burst ?? 0));

  const nextMetric = (
    channel: MetricChannel,
    waveFreq: number,
    waveAmp: number,
    burstWeight: number
  ): number => {
    const { min, max, baseline, volatility } = BOUNDS[channel];
    const target =
      baseline + Math.sin(tick * waveFreq) * waveAmp + burst * burstWeight;
    const pull = (target - prev[channel]) * 0.28;
    const noise = (rng() * 2 - 1) * volatility;
    // Occasional realistic micro-spike for CPU/GPU (~12% chance)
    const microSpike =
      channel !== "ram" && rng() > 0.88 ? (rng() * 10 + 4) : 0;

    return clampInt(prev[channel] + pull + noise + microSpike, min, max);
  };

  const cpu = nextMetric("cpu", 0.42, 14, 1.0);
  const ram = nextMetric("ram", 0.16, 7, 0.35);
  const gpu = nextMetric("gpu", 0.31, 16, 0.85);

  const metrics: SystemMetrics = { cpu, ram, gpu };
  const deltas: SystemMetrics = {
    cpu: cpu - prev.cpu,
    ram: ram - prev.ram,
    gpu: gpu - prev.gpu,
  };

  const composite = clampInt(cpu * 0.45 + gpu * 0.35 + ram * 0.2, 8, 98);

  return {
    metrics,
    deltas,
    composite,
    spiking: {
      cpu: deltas.cpu >= 6 || cpu >= 75,
      ram: deltas.ram >= 3 || ram >= 82,
      gpu: deltas.gpu >= 6 || gpu >= 75,
    },
  };
}

export type SystemLoadSummary = {
  percent: number;
  level: LoadLevel;
  statusLabel: "Nominal" | "Elevated" | "High Load";
  peakChannel: "CPU" | "RAM" | "GPU";
};

export function classifyLoadLevel(percent: number): LoadLevel {
  if (percent >= 78) return "high";
  if (percent >= 52) return "elevated";
  return "nominal";
}

/**
 * Derives a unified System Load summary from the live CPU, RAM, and GPU
 * simulation values shown in `.desk-bar-fill`.
 */
export function computeSystemLoad(metrics: SystemMetrics): SystemLoadSummary {
  const cpu = clampInt(metrics.cpu, 0, 100);
  const ram = clampInt(metrics.ram, 0, 100);
  const gpu = clampInt(metrics.gpu, 0, 100);
  const percent = clampInt(cpu * 0.45 + gpu * 0.35 + ram * 0.2, 0, 100);
  const level = classifyLoadLevel(percent);
  const statusLabel =
    level === "high" ? "High Load" : level === "elevated" ? "Elevated" : "Nominal";

  let peakChannel: "CPU" | "RAM" | "GPU" = "CPU";
  if (gpu > cpu && gpu >= ram) {
    peakChannel = "GPU";
  } else if (ram > cpu && ram > gpu) {
    peakChannel = "RAM";
  }

  return { percent, level, statusLabel, peakChannel };
}

export function appendWaveHistory(
  history: number[],
  value: number,
  maxLength = 18
): number[] {
  const clamped = clampInt(value, 6, 98);
  const next = [...history, clamped];
  if (next.length > maxLength) {
    return next.slice(next.length - maxLength);
  }
  return next;
}
