import * as THREE from "three";

export type HeadPose = {
  /** Horizontal look angle in radians (+right, -left) relative to calibrated center */
  yaw: number;
  /** Vertical look angle in radians (+up, -down) relative to calibrated center */
  pitch: number;
  /** Head tilt in radians */
  roll: number;
};

export type GyroCalibration = {
  zeroYaw: number;
  zeroPitch: number;
  calibrated: boolean;
};

export type HudGyroTransform = {
  rotateXDeg: number;
  rotateYDeg: number;
  panXPx: number;
  panYPx: number;
};

const _euler = new THREE.Euler();
const _q0 = new THREE.Quaternion();
const _q1 = new THREE.Quaternion(-Math.sqrt(0.5), 0, 0, Math.sqrt(0.5)); // -PI/2 around X (camera looks out back of phone)
const _zee = new THREE.Vector3(0, 0, 1);
const _outQuat = new THREE.Quaternion();
const _outEuler = new THREE.Euler(0, 0, 0, "YXZ");

/**
 * Wraps an angle in radians into [-PI, PI].
 */
export function wrapAngleRad(angle: number): number {
  let a = angle;
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

/**
 * Converts W3C DeviceOrientationEvent (alpha, beta, gamma in degrees) + screen orientation angle
 * (0 portrait, 90 landscape-left, -90 / 270 landscape-right, 180 portrait-upside-down)
 * into a gimbal-lock-free Three.js camera Quaternion (identical to W3C DeviceOrientationControls).
 */
export function computeDeviceOrientationQuaternion(
  alphaDeg: number,
  betaDeg: number,
  gammaDeg: number,
  screenOrientationDeg = 0,
  target = new THREE.Quaternion()
): THREE.Quaternion {
  const alpha = THREE.MathUtils.degToRad(alphaDeg || 0);
  const beta = THREE.MathUtils.degToRad(betaDeg || 0);
  const gamma = THREE.MathUtils.degToRad(gammaDeg || 0);
  const orient = THREE.MathUtils.degToRad(screenOrientationDeg || 0);

  // 'ZXY' for the device, but 'YXZ' for Three.js camera
  _euler.set(beta, alpha, -gamma, "YXZ");
  target.setFromEuler(_euler);
  target.multiply(_q1); // orient camera out the back of the device (VR Box facing forward)
  target.multiply(_q0.setFromAxisAngle(_zee, -orient)); // adjust for landscape/portrait screen rotation
  return target;
}

/**
 * Extracts recentered yaw/pitch/roll angles (radians) from raw DeviceOrientationEvent angles.
 * Automatically captures initial center on first sample when `calibration.calibrated === false`.
 */
export function computeRelativeHeadPose(
  alphaDeg: number,
  betaDeg: number,
  gammaDeg: number,
  screenOrientationDeg: number,
  calibration: GyroCalibration
): { pose: HeadPose; calibration: GyroCalibration } {
  computeDeviceOrientationQuaternion(
    alphaDeg,
    betaDeg,
    gammaDeg,
    screenOrientationDeg,
    _outQuat
  );
  _outEuler.setFromQuaternion(_outQuat, "YXZ");

  // Three.js camera looking along -Z: positive Y rotation turns left, so negate for +right yaw
  const rawYaw = -_outEuler.y;
  const rawPitch = _outEuler.x;
  const rawRoll = _outEuler.z;

  const nextCal: GyroCalibration = calibration.calibrated
    ? calibration
    : {
        zeroYaw: rawYaw,
        zeroPitch: rawPitch,
        calibrated: true,
      };

  const yaw = THREE.MathUtils.clamp(wrapAngleRad(rawYaw - nextCal.zeroYaw), -1.35, 1.35);
  const pitch = THREE.MathUtils.clamp(wrapAngleRad(rawPitch - nextCal.zeroPitch), -0.75, 0.75);
  const roll = THREE.MathUtils.clamp(rawRoll, -0.45, 0.45);

  return {
    pose: { yaw, pitch, roll },
    calibration: nextCal,
  };
}

/**
 * Maps a head pose (yaw/pitch in radians) into smooth CSS 3D curved HUD rotation & pan offsets
 * so turning your head left/right inside a VR headset or tilting the phone pans across the arc UI.
 */
export function mapHeadPoseToHudTransform(
  pose: Pick<HeadPose, "yaw" | "pitch">,
  hudCurvePercent: number
): HudGyroTransform {
  const curveFactor = THREE.MathUtils.clamp(hudCurvePercent / 100, 0, 1);
  const scale = 0.72 + curveFactor * 0.58;
  return {
    rotateYDeg: Number(THREE.MathUtils.clamp(-pose.yaw * 5 * scale, -6, 6).toFixed(2)),
    rotateXDeg: Number(THREE.MathUtils.clamp(pose.pitch * 4 * scale, -5, 5).toFixed(2)),
    panXPx: Number(THREE.MathUtils.clamp(-pose.yaw * 220 * scale, -260, 260).toFixed(1)),
    panYPx: Number(THREE.MathUtils.clamp(pose.pitch * 125 * scale, -140, 140).toFixed(1)),
  };
}

/**
 * Reads current screen orientation angle (0, 90, -90, 180) safely across Android WebView, iOS, and desktop.
 */
export function getScreenOrientationAngle(): number {
  if (typeof window === "undefined") return 0;
  const angle = window.screen?.orientation?.angle;
  if (typeof angle === "number" && Number.isFinite(angle)) return angle;
  const legacy = (window as unknown as { orientation?: number }).orientation;
  return typeof legacy === "number" && Number.isFinite(legacy) ? legacy : 0;
}

/**
 * Requests DeviceOrientation permission where required (iOS 13+ Safari / WebKit).
 * On Android Chrome/Capacitor WebView, permission is granted directly.
 */
export async function requestGyroPermission(): Promise<"granted" | "denied" | "unsupported"> {
  if (typeof window === "undefined" || typeof DeviceOrientationEvent === "undefined") {
    return "unsupported";
  }
  const isIos =
    typeof navigator !== "undefined" &&
    (/iPhone|iPad|iPod/i.test(navigator.userAgent ?? "") ||
      (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1));
  const ctor = DeviceOrientationEvent as unknown as {
    requestPermission?: () => Promise<"granted" | "denied">;
  };
  if (isIos && typeof ctor.requestPermission === "function") {
    try {
      const res = await ctor.requestPermission();
      return res === "granted" ? "granted" : "denied";
    } catch {
      return "denied";
    }
  }
  return "granted";
}
