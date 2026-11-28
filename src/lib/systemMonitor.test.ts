import test from "node:test";
import assert from "node:assert/strict";
import {
  appendWaveHistory,
  classifyLoadLevel,
  computeSystemLoad,
  stepSystemMetrics,
  type SystemMetrics,
} from "./systemMonitor";

test("stepSystemMetrics stays strictly within hardware percentage bounds under extreme RNG", () => {
  const initial: SystemMetrics = { cpu: 32, ram: 68, gpu: 47 };

  let low = initial;
  let high = initial;
  for (let i = 0; i < 40; i++) {
    low = stepSystemMetrics(low, { tick: i, rng: () => 0 }).metrics;
    high = stepSystemMetrics(high, { tick: i, rng: () => 0.999, burst: 35 }).metrics;

    assert.ok(low.cpu >= 10 && low.cpu <= 94);
    assert.ok(low.ram >= 32 && low.ram <= 89);
    assert.ok(low.gpu >= 14 && low.gpu <= 92);

    assert.ok(high.cpu >= 10 && high.cpu <= 94);
    assert.ok(high.ram >= 32 && high.ram <= 89);
    assert.ok(high.gpu >= 14 && high.gpu <= 92);
  }
});

test("stepSystemMetrics produces continuous real-time fluctuations over sequential ticks", () => {
  let state: SystemMetrics = { cpu: 32, ram: 68, gpu: 47 };
  let seed = 0.13;
  const deterministicRng = () => {
    seed = (seed * 9301 + 49297) % 233280;
    return seed / 233280;
  };

  const cpuSeries = new Set<number>([state.cpu]);
  const gpuSeries = new Set<number>([state.gpu]);

  for (let tick = 1; tick <= 12; tick++) {
    const result = stepSystemMetrics(state, { tick, rng: deterministicRng });
    state = result.metrics;
    cpuSeries.add(state.cpu);
    gpuSeries.add(state.gpu);
    assert.ok(Number.isInteger(result.composite));
  }

  assert.ok(cpuSeries.size >= 5, `expected CPU to fluctuate, saw ${cpuSeries.size} unique values`);
  assert.ok(gpuSeries.size >= 5, `expected GPU to fluctuate, saw ${gpuSeries.size} unique values`);
});

test("stepSystemMetrics burst elevates CPU/GPU load and flags spike", () => {
  const base: SystemMetrics = { cpu: 30, ram: 60, gpu: 35 };
  const calm = stepSystemMetrics(base, { tick: 2, rng: () => 0.5, burst: 0 });
  const boosted = stepSystemMetrics(base, { tick: 2, rng: () => 0.5, burst: 30 });

  assert.ok(boosted.metrics.cpu > calm.metrics.cpu);
  assert.ok(boosted.metrics.gpu > calm.metrics.gpu);
  assert.equal(boosted.spiking.cpu, true);
});

test("appendWaveHistory preserves sliding window length and clamps values", () => {
  let history = [20, 30, 40];
  for (let i = 0; i < 20; i++) {
    history = appendWaveHistory(history, i * 10, 12);
  }
  assert.equal(history.length, 12);
  assert.equal(history[history.length - 1], 98);
  assert.ok(history.every((v) => v >= 6 && v <= 98));
});

test("classifyLoadLevel maps thresholds accurately", () => {
  assert.equal(classifyLoadLevel(25), "nominal");
  assert.equal(classifyLoadLevel(60), "elevated");
  assert.equal(classifyLoadLevel(84), "high");
});

test("computeSystemLoad reflects weighted CPU/RAM/GPU values, level, and peak channel", () => {
  const nominal = computeSystemLoad({ cpu: 30, ram: 50, gpu: 20 });
  // 30*0.45 + 20*0.35 + 50*0.2 = 13.5 + 7 + 10 = 30.5 -> 31
  assert.equal(nominal.percent, 31);
  assert.equal(nominal.level, "nominal");
  assert.equal(nominal.statusLabel, "Nominal");
  assert.equal(nominal.peakChannel, "RAM");

  const elevated = computeSystemLoad({ cpu: 60, ram: 65, gpu: 70 });
  // 60*0.45 + 70*0.35 + 65*0.2 = 27 + 24.5 + 13 = 64.5 -> 65
  assert.equal(elevated.percent, 65);
  assert.equal(elevated.level, "elevated");
  assert.equal(elevated.statusLabel, "Elevated");
  assert.equal(elevated.peakChannel, "GPU");

  const high = computeSystemLoad({ cpu: 92, ram: 78, gpu: 82 });
  // 92*0.45 + 82*0.35 + 78*0.2 = 41.4 + 28.7 + 15.6 = 85.7 -> 86
  assert.equal(high.percent, 86);
  assert.equal(high.level, "high");
  assert.equal(high.statusLabel, "High Load");
  assert.equal(high.peakChannel, "CPU");
});
