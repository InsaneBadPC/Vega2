import test from "node:test";
import assert from "node:assert/strict";
import {
  computeRelativeHeadPose,
  mapHeadPoseToHudTransform,
  wrapAngleRad,
  type GyroCalibration,
} from "./vrGyro";

test("wrapAngleRad normalizes angles smoothly across +-PI seam", () => {
  assert.ok(Math.abs(wrapAngleRad(Math.PI * 2) - 0) < 1e-6);
  assert.ok(Math.abs(wrapAngleRad(Math.PI + 0.2) - (-Math.PI + 0.2)) < 1e-6);
  assert.ok(Math.abs(wrapAngleRad(-Math.PI - 0.3) - (Math.PI - 0.3)) < 1e-6);
});

test("computeRelativeHeadPose calibrates first reading to center (0, 0) in landscape VR Box", () => {
  const uncalibrated: GyroCalibration = { zeroYaw: 0, zeroPitch: 0, calibrated: false };
  // Typical upright landscape phone in VR Box: alpha=90, beta=0, gamma=-90, screenAngle=90
  const first = computeRelativeHeadPose(90, 0, -90, 90, uncalibrated);
  assert.equal(first.calibration.calibrated, true);
  assert.ok(Math.abs(first.pose.yaw) < 1e-5);
  assert.ok(Math.abs(first.pose.pitch) < 1e-5);

  // Turn head 30 degrees to the right (alpha decreases by 30 deg -> 60 deg)
  const turnedRight = computeRelativeHeadPose(60, 0, -90, 90, first.calibration);
  assert.ok(
    turnedRight.pose.yaw > 0.45 && turnedRight.pose.yaw < 0.6,
    `Expected ~+0.52 rad right yaw, got ${turnedRight.pose.yaw}`
  );
  assert.ok(Math.abs(turnedRight.pose.pitch) < 0.05);

  // Turn head 30 degrees to the left (alpha increases by 30 deg -> 120 deg)
  const turnedLeft = computeRelativeHeadPose(120, 0, -90, 90, first.calibration);
  assert.ok(
    turnedLeft.pose.yaw < -0.45 && turnedLeft.pose.yaw > -0.6,
    `Expected ~-0.52 rad left yaw, got ${turnedLeft.pose.yaw}`
  );
});

test("computeRelativeHeadPose tracks pitch up/down accurately in landscape VR Box", () => {
  const init = computeRelativeHeadPose(180, 0, -90, 90, {
    zeroYaw: 0,
    zeroPitch: 0,
    calibrated: false,
  });
  // Tilt phone upward by 20 degrees in landscape (gamma moves toward -70)
  const lookUp = computeRelativeHeadPose(180, 0, -70, 90, init.calibration);
  assert.ok(Math.abs(lookUp.pose.pitch) > 0.25, `Expected pitch change, got ${lookUp.pose.pitch}`);
  assert.ok(Math.abs(lookUp.pose.yaw) < 0.08);
});

test("mapHeadPoseToHudTransform maps head turn to opposite HUD pan and scales with hudCurve", () => {
  const flat = mapHeadPoseToHudTransform({ yaw: 0.5, pitch: 0.2 }, 0);
  const curved = mapHeadPoseToHudTransform({ yaw: 0.5, pitch: 0.2 }, 100);

  // Turning head right (+yaw) pans the wrap-around HUD left (-panXPx) so right panels move to center
  assert.ok(curved.panXPx < flat.panXPx);
  assert.ok(curved.panXPx < -40);
  assert.ok(curved.rotateYDeg < 0);
  assert.ok(curved.rotateXDeg > 0);
});
