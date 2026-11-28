import { useEffect, type ReactNode } from "react";
import { Camera, Glasses, Hand, RefreshCw, X } from "lucide-react";
import type { HandControlState } from "./VrCockpitCanvas";

type GestureItem = {
  id: string;
  matchGestures: HandControlState["gesture"][];
  title: string;
  trigger: string;
  action: string;
  diagram: ReactNode;
};

const GESTURES: GestureItem[] = [
  {
    id: "point",
    matchGestures: ["point"],
    title: "Ukazování (Point)",
    trigger: "Vztyčený ukazováček — najeď na tlačítko nebo klávesu",
    action: "Posouvá kurzor, zvýrazní prvek pod prstem a po krátkém podržení (Dwell ~0,6 s) přímo klikne nebo napíše znak.",
    diagram: (
      <svg viewBox="0 0 80 80" className="gesture-svg" aria-hidden="true">
        <circle cx="40" cy="64" r="5" className="node-base" />
        <path d="M40 64 L25 52 L19 42" className="bone" />
        <path d="M40 64 L36 44 L36 16" className="bone active" />
        <path d="M40 64 L44 45 L46 39" className="bone" />
        <path d="M40 64 L52 47 L53 42" className="bone" />
        <path d="M40 64 L59 51 L58 46" className="bone" />
        <circle cx="36" cy="16" r="5.5" className="node-tip" />
        <circle cx="36" cy="16" r="10" className="node-halo" />
      </svg>
    ),
  },
  {
    id: "tap",
    matchGestures: ["tap"],
    title: "Ťuknutí prstem (Air-Tap)",
    trigger: "Krátký pohyb ukazováčku dopředu ke kameře",
    action: "Okamžité kliknutí na UI prvek nebo klávesu virtuální klávesnice bez nutnosti štípnutí.",
    diagram: (
      <svg viewBox="0 0 80 80" className="gesture-svg" aria-hidden="true">
        <circle cx="40" cy="64" r="5" className="node-base" />
        <path d="M40 64 L37 44 L37 22" className="bone active" />
        <circle cx="37" cy="22" r="5.5" className="node-pinch" />
        <circle cx="37" cy="22" r="11" className="node-halo pinch" />
        <circle cx="37" cy="22" r="17" className="node-halo" />
      </svg>
    ),
  },
  {
    id: "pinch",
    matchGestures: ["pinch"],
    title: "Štípnutí (Pinch)",
    trigger: "Spojení špičky palce a ukazováčku k sobě",
    action: "Provede klik na tlačítko nebo panel pod kurzorem a dočasně zrychlí otáčení 3D jádra.",
    diagram: (
      <svg viewBox="0 0 80 80" className="gesture-svg" aria-hidden="true">
        <circle cx="40" cy="65" r="5" className="node-base" />
        <path d="M40 65 L24 52 L28 32 L36 24" className="bone active" />
        <path d="M40 65 L40 45 L37 24" className="bone active" />
        <path d="M40 65 L48 45 L51 30" className="bone" />
        <path d="M40 65 L56 48 L59 35" className="bone" />
        <circle cx="36.5" cy="23.5" r="6" className="node-pinch" />
        <circle cx="36.5" cy="23.5" r="12" className="node-halo pinch" />
      </svg>
    ),
  },
  {
    id: "swipe",
    matchGestures: ["swipe-left", "swipe-right"],
    title: "Mávnutí do strany (Swipe)",
    trigger: "Rychlý plynulý pohyb ruky vlevo nebo vpravo před kamerou",
    action: "Přepíná sekce spodní navigace (Projekty ↔ Agenti ↔ Chat ↔ Diffy ↔ Terminál).",
    diagram: (
      <svg viewBox="0 0 80 80" className="gesture-svg" aria-hidden="true">
        <path d="M16 20 L64 20" className="swipe-track" />
        <path d="M23 14 L15 20 L23 26" className="swipe-arrow" />
        <path d="M57 14 L65 20 L57 26" className="swipe-arrow" />
        <circle cx="40" cy="64" r="5" className="node-base" />
        <path d="M40 64 L27 50 L25 36" className="bone" />
        <path d="M40 64 L34 45 L33 30" className="bone active" />
        <path d="M40 64 L41 44 L41 28" className="bone active" />
        <path d="M40 64 L49 46 L50 31" className="bone active" />
        <path d="M40 64 L56 50 L58 37" className="bone" />
      </svg>
    ),
  },
  {
    id: "palm",
    matchGestures: ["palm"],
    title: "Otevřená dlaň (Open Palm)",
    trigger: "Všech pět prstů roztažených směrem ke kameře",
    action: "Plynulé prostorové rozhlížení po VR kokpitu podle polohy ruky bez klikání.",
    diagram: (
      <svg viewBox="0 0 80 80" className="gesture-svg" aria-hidden="true">
        <circle cx="40" cy="64" r="5" className="node-base" />
        <path d="M40 64 L22 50 L15 37" className="bone active" />
        <path d="M40 64 L31 44 L26 20" className="bone active" />
        <path d="M40 64 L40 42 L40 15" className="bone active" />
        <path d="M40 64 L49 44 L54 20" className="bone active" />
        <path d="M40 64 L57 49 L65 34" className="bone active" />
        <circle cx="15" cy="37" r="3.5" className="node-tip" />
        <circle cx="26" cy="20" r="3.5" className="node-tip" />
        <circle cx="40" cy="15" r="3.5" className="node-tip" />
        <circle cx="54" cy="20" r="3.5" className="node-tip" />
        <circle cx="65" cy="34" r="3.5" className="node-tip" />
      </svg>
    ),
  },
  {
    id: "fist",
    matchGestures: ["fist"],
    title: "Zavřená pěst (Fist / Hold)",
    trigger: "Všechny prsty sevřené do dlaně",
    action: "Bezpečný klidový stav — zastaví detekci swipu a chrání před nechtěnými kliky.",
    diagram: (
      <svg viewBox="0 0 80 80" className="gesture-svg" aria-hidden="true">
        <circle cx="40" cy="64" r="5" className="node-base" />
        <rect x="24" y="32" width="32" height="24" rx="10" className="fist-box" />
        <path d="M29 40 H51 M29 47 H51" className="bone" />
      </svg>
    ),
  },
];

type GestureGuideModalProps = {
  open: boolean;
  handTrackingEnabled: boolean;
  facingMode: "environment" | "user";
  handControl: HandControlState | null;
  onClose: () => void;
  onToggleTracking: () => void;
  onToggleFacing: () => void;
};

export default function GestureGuideModal({
  open,
  handTrackingEnabled,
  facingMode,
  handControl,
  onClose,
  onToggleTracking,
  onToggleFacing,
}: GestureGuideModalProps) {
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const activeGesture = handControl?.active ? handControl.gesture : "none";

  return (
    <div
      className="gesture-modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="gesture-guide-title"
      onClick={onClose}
    >
      <div className="gesture-modal" onClick={(e) => e.stopPropagation()}>
        <header className="gesture-modal-head">
          <div>
            <h2 id="gesture-guide-title">
              <Hand size={18} /> Průvodce gesty VR prostředí
            </h2>
            <p>
              Rozpoznávání 21 bodů ruky přes kameru telefonu ({facingMode === "environment" ? "zadní kamera pro VR brýle" : "přední kamera"})
            </p>
          </div>
          <button
            type="button"
            className="icon-button"
            onClick={onClose}
            aria-label="Zavřít průvodce gesty"
          >
            <X size={16} />
          </button>
        </header>

        <div className="gesture-live-bar">
          <div className="gesture-live-status">
            <span className={`online-dot ${handTrackingEnabled ? "" : "offline"}`} />
            <span>
              {!handTrackingEnabled
                ? "Kamera rukou je vypnutá"
                : activeGesture === "none"
                  ? "Kamera běží — ukaž ruku pro živé zvýraznění gesta"
                  : `Aktivní gesto: ${
                      GESTURES.find((g) => g.matchGestures.includes(activeGesture))?.title ??
                      activeGesture
                    }`}
            </span>
          </div>
          <div className="gesture-live-actions">
            <button
              type="button"
              className={`select-chip ${handTrackingEnabled ? "active" : ""}`}
              onClick={onToggleTracking}
            >
              <Camera size={13} /> {handTrackingEnabled ? "Vypnout kameru" : "Spustit kameru rukou"}
            </button>
            <button type="button" className="select-chip" onClick={onToggleFacing}>
              <RefreshCw size={13} /> {facingMode === "environment" ? "Zadní" : "Přední"}
            </button>
          </div>
        </div>

        <div className="gesture-grid">
          {GESTURES.map((item) => {
            const isActive =
              handTrackingEnabled && item.matchGestures.includes(activeGesture);
            return (
              <article
                key={item.id}
                className={`gesture-card ${isActive ? "detected" : ""}`}
              >
                <div className="gesture-diagram">{item.diagram}</div>
                <div className="gesture-copy">
                  <div className="gesture-title-row">
                    <h3>{item.title}</h3>
                    {isActive && <span className="gesture-active-tag">Rozpoznáno</span>}
                  </div>
                  <div className="gesture-trigger">{item.trigger}</div>
                  <p>{item.action}</p>
                </div>
              </article>
            );
          })}
        </div>

        <footer className="gesture-modal-foot">
          <div className="gesture-tip">
            <Glasses size={14} />
            <span>
              Tip pro telefon v VR brýlích: Zapni <strong>Stereo Split-Screen VR</strong> a nech{" "}
              <strong>Zadní kameru</strong>, aby brýle vykreslovaly 3D obraz a kamera zároveň snímala
              ruce před tebou.
            </span>
          </div>
          <button type="button" className="primary-chip" onClick={onClose}>
            Rozumím
          </button>
        </footer>
      </div>
    </div>
  );
}
