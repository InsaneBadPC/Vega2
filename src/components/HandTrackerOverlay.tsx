import { useEffect, useRef, useState } from "react";
import { FilesetResolver, HandLandmarker } from "@mediapipe/tasks-vision";
import { Camera, Hand, HelpCircle, Keyboard, RefreshCw, Timer, X } from "lucide-react";
import type { HandControlState } from "./VrCockpitCanvas";

const HAND_MODEL_URL =
  "https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task";

const HAND_CONNECTIONS: Array<[number, number]> = [
  [0, 1], [1, 2], [2, 3], [3, 4],
  [0, 5], [5, 6], [6, 7], [7, 8],
  [5, 9], [9, 10], [10, 11], [11, 12],
  [9, 13], [13, 14], [14, 15], [15, 16],
  [13, 17], [17, 18], [18, 19], [19, 20],
  [0, 17],
];

type HandTrackerOverlayProps = {
  enabled: boolean;
  facingMode: "environment" | "user";
  dwellEnabled: boolean;
  keyboardOpen: boolean;
  onToggleFacing: () => void;
  onToggleDwell: () => void;
  onToggleKeyboard: () => void;
  onClose: () => void;
  onOpenGuide: () => void;
  onHandUpdate: (state: HandControlState) => void;
  onPinchClick: (clientX: number, clientY: number, source?: "pinch" | "tap" | "dwell") => void;
  onSwipe?: (direction: "left" | "right") => void;
};

/** Raw chyba z WASM/MediaPipe je pro uzivatele nesmysl — zkrati se na jednu vetu. */
function shortHandErrorMessage(raw: string | null): string {
  const text = String(raw || "");
  if (/wasm|webassembly|aborted/i.test(text)) {
    return "Sledování rukou se nepodařilo načíst (WebAssembly). Zavři panel a zkus to znovu, nebo použij dotyk.";
  }
  if (/permission|notallowed|denied/i.test(text)) {
    return "Kamera nemá oprávnění. Povol ji v Androidu v Nastavení → Aplikace → Vega2 → Oprávnění.";
  }
  if (/getuserinterrupted|notreadable|track/i.test(text)) {
    return "Kameru nelze otevřít (používá ji jiná aplikace?). Zavři ji a zkus znovu.";
  }
  return text.length > 140 ? text.slice(0, 137) + "…" : text || "Sledování rukou není dostupné.";
}

export default function HandTrackerOverlay({
  enabled,
  facingMode,
  dwellEnabled,
  keyboardOpen,
  onToggleFacing,
  onToggleDwell,
  onToggleKeyboard,
  onClose,
  onOpenGuide,
  onHandUpdate,
  onPinchClick,
  onSwipe,
}: HandTrackerOverlayProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [status, setStatus] = useState<"idle" | "loading" | "ready" | "error">("idle");
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [gestureLabel, setGestureLabel] = useState<string>("Čekám na ruku…");

  const callbacksRef = useRef({ onHandUpdate, onPinchClick, onSwipe });
  callbacksRef.current = { onHandUpdate, onPinchClick, onSwipe };

  useEffect(() => {
    if (!enabled) {
      setStatus("idle");
      callbacksRef.current.onHandUpdate({
        active: false,
        x: 0.5,
        y: 0.5,
        pinch: false,
        gesture: "none",
      });
      return;
    }

    let cancelled = false;
    let stream: MediaStream | null = null;
    let landmarker: HandLandmarker | null = null;
    let rafId = 0;

    let smoothX = 0.5;
    let smoothY = 0.5;
    let wasPinching = false;
    let lastClickAt = 0;
    let lastSwipeAt = 0;
    let activeSwipeUntil = 0;
    let activeSwipeDir: "swipe-left" | "swipe-right" | null = null;
    let activeTapUntil = 0;
    let lastVideoTime = -1;
    const motionTrail: Array<{ x: number; y: number; t: number }> = [];
    const depthTrail: Array<{ dz: number; x: number; y: number; t: number }> = [];

    async function init() {
      setStatus("loading");
      setErrorMsg(null);
      setGestureLabel("Spouštím kameru a model ruky…");

      if (!navigator.mediaDevices?.getUserMedia) {
        setStatus("error");
        setErrorMsg("Prohlížeč nepodporuje WebRTC kameru (getUserMedia).");
        return;
      }

      try {
        try {
          stream = await navigator.mediaDevices.getUserMedia({
            video: {
              facingMode: { ideal: facingMode },
              width: { ideal: 640 },
              height: { ideal: 480 },
            },
            audio: false,
          });
        } catch {
          stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
        }

        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }

        const video = videoRef.current;
        if (!video) return;
        video.srcObject = stream;
        await video.play();

        const vision = await FilesetResolver.forVisionTasks("/mediapipe/wasm");
        if (cancelled) return;

        landmarker = await HandLandmarker.createFromOptions(vision, {
          baseOptions: {
            modelAssetPath: HAND_MODEL_URL,
            delegate: "GPU",
          },
          runningMode: "VIDEO",
          numHands: 1,
          minHandDetectionConfidence: 0.5,
          minHandPresenceConfidence: 0.5,
          minTrackingConfidence: 0.5,
        });

        if (cancelled) {
          landmarker.close();
          return;
        }

        setStatus("ready");
        setGestureLabel("Ukaž ruku před kameru");

        const loop = () => {
          if (cancelled || !videoRef.current || !landmarker) return;
          const v = videoRef.current;
          const canvas = canvasRef.current;

          if (v.readyState >= 2 && v.currentTime !== lastVideoTime) {
            lastVideoTime = v.currentTime;
            const now = performance.now();
            const result = landmarker.detectForVideo(v, now);
            const landmarks = result.landmarks?.[0];

            if (canvas) {
              const ctx = canvas.getContext("2d");
              if (ctx) {
                if (canvas.width !== v.videoWidth || canvas.height !== v.videoHeight) {
                  canvas.width = v.videoWidth || 320;
                  canvas.height = v.videoHeight || 240;
                }
                ctx.clearRect(0, 0, canvas.width, canvas.height);

                if (landmarks && landmarks.length >= 21) {
                  const mirrorX = facingMode === "user";
                  const toPx = (lx: number, ly: number) => ({
                    x: (mirrorX ? 1 - lx : lx) * canvas.width,
                    y: ly * canvas.height,
                  });

                  ctx.strokeStyle = "#48e2ff";
                  ctx.lineWidth = 2;
                  for (const [a, b] of HAND_CONNECTIONS) {
                    const p1 = toPx(landmarks[a].x, landmarks[a].y);
                    const p2 = toPx(landmarks[b].x, landmarks[b].y);
                    ctx.beginPath();
                    ctx.moveTo(p1.x, p1.y);
                    ctx.lineTo(p2.x, p2.y);
                    ctx.stroke();
                  }

                  for (let i = 0; i < landmarks.length; i++) {
                    const pt = toPx(landmarks[i].x, landmarks[i].y);
                    ctx.beginPath();
                    ctx.arc(pt.x, pt.y, i === 8 || i === 4 ? 5 : 3, 0, Math.PI * 2);
                    ctx.fillStyle = i === 8 || i === 4 ? "#fb923c" : "#6ef2b4";
                    ctx.fill();
                  }
                }
              }
            }

            if (landmarks && landmarks.length >= 21) {
              const indexTip = landmarks[8];
              const indexPip = landmarks[6];
              const thumbTip = landmarks[4];
              const middleTip = landmarks[12];
              const ringTip = landmarks[16];
              const wrist = landmarks[0];

              const mirrorX = facingMode === "user";
              const rawX = mirrorX ? 1 - indexTip.x : indexTip.x;
              const rawY = indexTip.y;

              smoothX += (Math.min(0.98, Math.max(0.02, rawX)) - smoothX) * 0.34;
              smoothY += (Math.min(0.98, Math.max(0.02, rawY)) - smoothY) * 0.34;

              const pinchDist = Math.hypot(thumbTip.x - indexTip.x, thumbTip.y - indexTip.y);
              const isPinch = pinchDist < 0.055;
              const spreadDist = Math.hypot(middleTip.x - wrist.x, middleTip.y - wrist.y);
              const ringDist = Math.hypot(ringTip.x - wrist.x, ringTip.y - wrist.y);
              const isFist = spreadDist < 0.16 && ringDist < 0.16;
              const isIndexExtended =
                Math.hypot(indexTip.x - wrist.x, indexTip.y - wrist.y) >
                Math.hypot(indexPip.x - wrist.x, indexPip.y - wrist.y) * 1.1;

              // Track palm center trail for horizontal swipe detection
              const palmX = mirrorX ? 1 - landmarks[9].x : landmarks[9].x;
              const palmY = landmarks[9].y;
              motionTrail.push({ x: palmX, y: palmY, t: now });
              while (motionTrail.length > 0 && now - motionTrail[0].t > 320) {
                motionTrail.shift();
              }

              if (!isPinch && !isFist && motionTrail.length >= 4 && now - lastSwipeAt > 950) {
                const oldest = motionTrail[0];
                const dx = palmX - oldest.x;
                const dy = Math.abs(palmY - oldest.y);
                if (Math.abs(dx) > 0.24 && dy < 0.14) {
                  const dir = dx > 0 ? "right" : "left";
                  lastSwipeAt = now;
                  activeSwipeUntil = now + 700;
                  activeSwipeDir = dir === "right" ? "swipe-right" : "swipe-left";
                  motionTrail.length = 0;
                  callbacksRef.current.onSwipe?.(dir);
                }
              }

              // Track relative forward finger depth push for direct Air-Tap click
              const relDepth = (indexTip.z ?? 0) - (wrist.z ?? 0);
              depthTrail.push({ dz: relDepth, x: smoothX, y: smoothY, t: now });
              while (depthTrail.length > 0 && now - depthTrail[0].t > 220) {
                depthTrail.shift();
              }

              let isAirTap = false;
              if (
                !isPinch &&
                !isFist &&
                isIndexExtended &&
                depthTrail.length >= 4 &&
                now - lastClickAt > 550
              ) {
                const base = depthTrail[0];
                const forwardPush = base.dz - relDepth; // negative z means closer to camera
                const steadyXY = Math.hypot(smoothX - base.x, smoothY - base.y) < 0.06;
                if (forwardPush > 0.055 && steadyXY) {
                  isAirTap = true;
                  activeTapUntil = now + 350;
                  depthTrail.length = 0;
                }
              }

              let gesture: HandControlState["gesture"] = "point";
              if (now < activeSwipeUntil && activeSwipeDir) gesture = activeSwipeDir;
              else if (isAirTap || now < activeTapUntil) gesture = "tap";
              else if (isPinch) gesture = "pinch";
              else if (isFist) gesture = "fist";
              else if (spreadDist > 0.28 && ringDist > 0.26) gesture = "palm";

              setGestureLabel(
                gesture === "swipe-left"
                  ? "Swipe vlevo (Předchozí sekce)"
                  : gesture === "swipe-right"
                    ? "Swipe vpravo (Další sekce)"
                    : gesture === "tap"
                      ? "Ťuknutí prstem (Klik!)"
                      : gesture === "pinch"
                        ? "Štípnutí (Klik!)"
                        : gesture === "palm"
                          ? "Otevřená dlaň (VR pohled)"
                          : gesture === "fist"
                            ? "Pěst (Pauza)"
                            : "Ukazovák (Kurzor)"
              );

              callbacksRef.current.onHandUpdate({
                active: true,
                x: smoothX,
                y: smoothY,
                pinch: isPinch || isAirTap,
                gesture,
              });

              if (isAirTap) {
                lastClickAt = now;
                callbacksRef.current.onPinchClick(
                  smoothX * window.innerWidth,
                  smoothY * window.innerHeight,
                  "tap"
                );
              } else if (isPinch && !wasPinching && now - lastClickAt > 550) {
                lastClickAt = now;
                callbacksRef.current.onPinchClick(
                  smoothX * window.innerWidth,
                  smoothY * window.innerHeight,
                  "pinch"
                );
              }
              wasPinching = isPinch;
            } else {
              wasPinching = false;
              motionTrail.length = 0;
              depthTrail.length = 0;
              setGestureLabel("Hledám ruku v záběru…");
              callbacksRef.current.onHandUpdate({
                active: false,
                x: smoothX,
                y: smoothY,
                pinch: false,
                gesture: "none",
              });
            }
          }

          rafId = requestAnimationFrame(loop);
        };

        rafId = requestAnimationFrame(loop);
      } catch (err) {
        if (!cancelled) {
          setStatus("error");
          const msg = err instanceof Error ? err.message : "Kamera nebo model ruky selhal.";
          setErrorMsg(
            msg.includes("Permission") || msg.includes("NotAllowed")
              ? "Přístup ke kameře byl zamítnut — povol kameru v prohlížeči / oprávněních."
              : `Kamera/tracking nedostupný: ${msg}`
          );
        }
      }
    }

    void init();

    return () => {
      cancelled = true;
      cancelAnimationFrame(rafId);
      if (landmarker) {
        try {
          landmarker.close();
        } catch {
          /* ignore */
        }
      }
      if (stream) {
        stream.getTracks().forEach((track) => track.stop());
      }
    };
  }, [enabled, facingMode]);

  if (!enabled) return null;

  return (
    <aside
      className="hand-pip"
      aria-label="Sledování rukou kamerou"
      onClick={(e) => e.stopPropagation()}
    >
      <div className="hand-pip-head">
        <span className="hand-pip-title">
          <Hand size={13} /> Ruce ({facingMode === "environment" ? "Zadní" : "Přední"})
        </span>
        <div className="hand-pip-actions">
          <button
            type="button"
            className={`hand-pip-btn ${dwellEnabled ? "active" : ""}`}
            onClick={onToggleDwell}
            title="Podržení prstu = automatický klik (Dwell)"
            aria-label="Přepnout Dwell klik"
          >
            <Timer size={12} />
          </button>
          <button
            type="button"
            className={`hand-pip-btn ${keyboardOpen ? "active" : ""}`}
            onClick={onToggleKeyboard}
            title="Otevřít / zavřít virtuální klávesnici"
            aria-label="Virtuální klávesnice"
          >
            <Keyboard size={12} />
          </button>
          <button
            type="button"
            className="hand-pip-btn"
            onClick={onOpenGuide}
            title="Otevřít Průvodce gesty"
            aria-label="Průvodce gesty"
          >
            <HelpCircle size={12} />
          </button>
          <button
            type="button"
            className="hand-pip-btn"
            onClick={onToggleFacing}
            title="Přepnout přední / zadní kameru"
            aria-label="Přepnout kameru"
          >
            <RefreshCw size={12} />
          </button>
          <button
            type="button"
            className="hand-pip-btn"
            onClick={onClose}
            title="Vypnout ovládání rukama"
            aria-label="Vypnout kameru"
          >
            <X size={12} />
          </button>
        </div>
      </div>

      <div className="hand-pip-viewport">
        <video
          ref={videoRef}
          playsInline
          muted
          className={`hand-pip-video ${facingMode === "user" ? "mirrored" : ""}`}
        />
        <canvas ref={canvasRef} className="hand-pip-canvas" />
        {status === "loading" && (
          <div className="hand-pip-overlay-msg">
            <Camera size={16} />
            <span>Načítám MediaPipe Hands…</span>
          </div>
        )}
        {status === "error" && (
          <div className="hand-pip-overlay-msg error">
            <span>{shortHandErrorMessage(errorMsg)}</span>
          </div>
        )}
      </div>

      <div className="hand-pip-footer">
        <span>{gestureLabel}</span>
        <small>
          {dwellEnabled
            ? "Podrž prst (0,6 s) / ťukni / štípni = klik"
            : "Ťukni prstem / štípni = klik"}
        </small>
      </div>
    </aside>
  );
}
