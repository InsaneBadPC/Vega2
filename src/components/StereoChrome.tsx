import type { ReactNode } from "react";

/**
 * Stereoskopický chrome.
 *
 * Ve VR režimu se veškeré 2D UI (lišta, modaly, klávesnice, ruce, hlášky)
 * vykresluje DVAKRÁT — jednou pro levé oko, jednou pro pravé. Každá kopie žije
 * v polovině displeje, takže ji čočka promítne do správného oka. Bez toho vidí
 * každé oko jinou část jedné široké vrstvy a UI je nepoužitelné.
 *
 * Mimo stereo režim vrací děti beze změny (jedna vrstva jako dřív).
 */
export default function StereoChrome({
  active,
  children,
  shiftPx = 5,
}: {
  active: boolean;
  children: ReactNode;
  /** Horizontální posun každého oka — simuluje rovinu UI v určité vzdálenosti. */
  shiftPx?: number;
}) {
  if (!active) return <>{children}</>;

  return (
    <div className="v2-stereo-chrome" data-testid="stereo-chrome">
      <div
        className="v2-eye v2-eye-left"
        style={{ ["--v2-eye-shift" as string]: `${shiftPx}px` }}
        aria-hidden="false"
      >
        {children}
      </div>
      <div
        className="v2-eye v2-eye-right"
        style={{ ["--v2-eye-shift" as string]: `${-shiftPx}px` }}
        aria-hidden="false"
      >
        {children}
      </div>
    </div>
  );
}
