import type { TargetAndTransition, Transition } from "framer-motion";

export type HoloGlobeMotionSpec = {
  heartbeatAnimate: TargetAndTransition;
  heartbeatTransition: Transition;
  floatAnimate: TargetAndTransition;
  floatTransition: Transition;
  beamAnimate: TargetAndTransition;
  beamTransition: Transition;
};

/**
 * Subtle organic double-beat ("lub-dub") heartbeat scaling keyframes.
 * Keeps peak expansion gentle (+4.2% primary beat, +2.6% secondary beat)
 * followed by a calm resting diastole pause so the globe feels alive
 * without distracting from surrounding telemetry controls.
 */
export const HOLO_GLOBE_HEARTBEAT_SCALE = [1, 1.042, 1.008, 1.026, 1, 1] as const;
export const HOLO_GLOBE_HEARTBEAT_TIMES = [0, 0.14, 0.27, 0.41, 0.62, 1] as const;
export const HOLO_GLOBE_HEARTBEAT_DURATION_SEC = 2.6;

export const HOLO_GLOBE_FLOAT_Y = [0, -6, 0] as const;
export const HOLO_GLOBE_FLOAT_DURATION_SEC = 5.4;

export const HOLO_GLOBE_BEAM_OPACITY = [0.82, 1, 0.88, 0.96, 0.82, 0.82] as const;

export function getHoloGlobeMotionSpec(prefersReducedMotion: boolean): HoloGlobeMotionSpec {
  if (prefersReducedMotion) {
    return {
      heartbeatAnimate: { scale: 1 },
      heartbeatTransition: { duration: 0 },
      floatAnimate: { y: 0 },
      floatTransition: { duration: 0 },
      beamAnimate: { opacity: 0.88 },
      beamTransition: { duration: 0 },
    };
  }

  return {
    heartbeatAnimate: {
      scale: [...HOLO_GLOBE_HEARTBEAT_SCALE],
    },
    heartbeatTransition: {
      duration: HOLO_GLOBE_HEARTBEAT_DURATION_SEC,
      times: [...HOLO_GLOBE_HEARTBEAT_TIMES],
      ease: "easeInOut",
      repeat: Infinity,
      repeatType: "loop",
    },
    floatAnimate: {
      y: [...HOLO_GLOBE_FLOAT_Y],
    },
    floatTransition: {
      duration: HOLO_GLOBE_FLOAT_DURATION_SEC,
      ease: "easeInOut",
      repeat: Infinity,
      repeatType: "loop",
    },
    beamAnimate: {
      opacity: [...HOLO_GLOBE_BEAM_OPACITY],
    },
    beamTransition: {
      duration: HOLO_GLOBE_HEARTBEAT_DURATION_SEC,
      times: [...HOLO_GLOBE_HEARTBEAT_TIMES],
      ease: "easeInOut",
      repeat: Infinity,
      repeatType: "loop",
    },
  };
}
