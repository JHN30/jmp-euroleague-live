import type { ReactNode } from "react";
import { COURT, COURT_TURN, FLOOR_TRANSFORM, STRIP_FROM, STRIP_TO, THREE_POINT_LINE, turned } from "../lib/court.ts";

const { halfWidth: W, baselineY: BASE, halfCourtY: HALF } = COURT;
const FT_R = COURT.freeThrowRadius;
const RA = COURT.restrictedRadius;
const CC_R = COURT.centerCircleRadius;

const line = {
  fill: "none",
  stroke: "var(--color-base-content)",
  strokeOpacity: 0.55,
  vectorEffect: "non-scaling-stroke",
} as const;

// The half-court floor in the landscape picture frame: `children` are drawn first, in the feed's frame (see
// `FLOOR_TRANSFORM`), so zone fills sit under the lines; then the backcourt strip (filled with `backcourtFill`) and
// the floor lines. Place it inside an `svg` whose viewBox is `COURT_VIEW`. `turn` turns the floor 180 degrees (basket on
// the right); the Backcourt label stays upright on the turned strip.
export function CourtFloor({ children, backcourtFill, turn = false }: { children?: ReactNode; backcourtFill?: string; turn?: boolean }) {
  const strip = (STRIP_FROM + STRIP_TO) / 2;
  const labelX = turn ? turned(strip, 0).x : strip;
  return (
    <>
      <g transform={turn ? COURT_TURN : undefined}>
      <g transform={FLOOR_TRANSFORM}>
        {children}

        {/* Backcourt strip beyond the half-court line. */}
        <rect
          x={-W}
          y={STRIP_FROM}
          width={2 * W}
          height={STRIP_TO - STRIP_FROM}
          style={{ fill: backcourtFill ?? "none" }}
        />

        {/* Floor lines. */}
        <rect x={-W} y={BASE} width={2 * W} height={HALF - BASE} {...line} strokeOpacity={0.9} strokeWidth={2} />
        <rect x={-COURT.laneHalfWidth} y={BASE} width={2 * COURT.laneHalfWidth} height={COURT.freeThrowY - BASE} {...line} />
        <path d={`M ${-FT_R},${COURT.freeThrowY} A ${FT_R} ${FT_R} 0 0 0 ${FT_R},${COURT.freeThrowY}`} {...line} />
        <path
          d={`M ${-FT_R},${COURT.freeThrowY} A ${FT_R} ${FT_R} 0 0 1 ${FT_R},${COURT.freeThrowY}`}
          {...line}
          strokeDasharray="6 5"
        />
        <path d={THREE_POINT_LINE} {...line} />
        <path d={`M ${-RA},${COURT.restrictedEndY} V 0 A ${RA} ${RA} 0 0 0 ${RA},0 V ${COURT.restrictedEndY}`} {...line} />
        <line
          x1={-COURT.backboardHalfWidth}
          y1={COURT.backboardY}
          x2={COURT.backboardHalfWidth}
          y2={COURT.backboardY}
          {...line}
          strokeWidth={2}
        />
        <circle r={COURT.rimRadius} {...line} />
        <path d={`M ${-CC_R},${HALF} A ${CC_R} ${CC_R} 0 0 1 ${CC_R},${HALF}`} {...line} />
        <rect x={-W} y={STRIP_FROM} width={2 * W} height={STRIP_TO - STRIP_FROM} {...line} strokeDasharray="8 6" />
      </g>
      </g>

      {/* Text stays upright in the picture frame. */}
      <text
        transform={`translate(${labelX + 12} ${-W + 40}) rotate(90)`}
        className="fill-base-content/60 text-[34px] font-bold tracking-[0.25em]"
        aria-hidden="true"
      >
        BACKCOURT
      </text>
    </>
  );
}
