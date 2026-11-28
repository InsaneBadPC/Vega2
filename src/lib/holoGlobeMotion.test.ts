import test from "node:test";
import assert from "node:assert/strict";
import {
  getHoloGlobeMotionSpec,
  HOLO_GLOBE_HEARTBEAT_DURATION_SEC,
  HOLO_GLOBE_HEARTBEAT_SCALE,
  HOLO_GLOBE_HEARTBEAT_TIMES,
} from "./holoGlobeMotion";

test("heartbeat keyframes produce a subtle lub-dub double pulse within gentle bounds", () => {
  const scales = [...HOLO_GLOBE_HEARTBEAT_SCALE];
  const times = [...HOLO_GLOBE_HEARTBEAT_TIMES];

  assert.equal(scales.length, times.length);
  assert.equal(scales[0], 1);
  assert.equal(scales[scales.length - 1], 1);

  // Subtle range: stays between 1.0 and 1.05
  for (const s of scales) {
    assert.ok(s >= 1 && s <= 1.05, `Expected subtle scale in [1, 1.05], got ${s}`);
  }

  // Primary beat > recoil < secondary beat > rest
  assert.ok(scales[1] > scales[0], "Primary beat should expand from rest");
  assert.ok(scales[2] < scales[1], "Recoil should dip after primary beat");
  assert.ok(scales[3] > scales[2] && scales[3] < scales[1], "Secondary beat should be softer than primary");
  assert.equal(scales[4], 1, "Should settle back to baseline before resting pause");

  // Times strictly monotonic from 0 to 1
  assert.equal(times[0], 0);
  assert.equal(times[times.length - 1], 1);
  for (let i = 1; i < times.length; i++) {
    assert.ok(times[i] > times[i - 1], `times[${i}] must be greater than times[${i - 1}]`);
  }
});

test("active motion spec loops infinitely with synchronized beam pulse", () => {
  const spec = getHoloGlobeMotionSpec(false);

  assert.deepEqual(spec.heartbeatAnimate.scale, [...HOLO_GLOBE_HEARTBEAT_SCALE]);
  assert.equal(spec.heartbeatTransition.repeat, Infinity);
  assert.equal(spec.heartbeatTransition.duration, HOLO_GLOBE_HEARTBEAT_DURATION_SEC);
  assert.equal(spec.floatTransition.repeat, Infinity);
  assert.equal(spec.beamTransition.repeat, Infinity);
  assert.equal(spec.beamTransition.duration, spec.heartbeatTransition.duration);
});

test("reduced motion disables heartbeat scaling and levitation", () => {
  const spec = getHoloGlobeMotionSpec(true);

  assert.equal(spec.heartbeatAnimate.scale, 1);
  assert.equal(spec.heartbeatTransition.duration, 0);
  assert.equal(spec.heartbeatTransition.repeat, undefined);
  assert.equal(spec.floatAnimate.y, 0);
  assert.equal(spec.beamTransition.repeat, undefined);
});
