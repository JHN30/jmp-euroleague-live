import { useId } from "react";
import {
  COURT,
  CORNER_ANGLE,
  CORNER_THREE_MAX_Y,
  DEEP_THREE_DISTANCE,
  WING_ANGLE,
  toScreen,
} from "../lib/court.ts";
import { SHOT_ZONES, type ShotZone, type ZoneRow } from "../lib/zones.ts";

// Everything on the floor is drawn in the feed's frame and turned a quarter into the landscape picture by one
// transform, so the zone shapes use the same numbers as the classifier.
const FLOOR = "matrix(0 -1 1 0 0 0)";
const BIG = 3000;
const rad = (deg: number) => (deg * Math.PI) / 180;
const ray = (deg: number, side: number): [number, number] => [side * BIG * Math.cos(rad(deg)), BIG * Math.sin(rad(deg))];
const points = (...p: [number, number][]) => p.map(([x, y]) => `${x},${y}`).join(" ");

const { halfWidth: W, baselineY: BASE, halfCourtY: HALF } = COURT;
const CMAX = CORNER_THREE_MAX_Y;
const FT_R = COURT.freeThrowRadius;
const RA = COURT.restrictedRadius;
const CC_R = COURT.centerCircleRadius;
const THREE_R = COURT.threePointRadius;
const SIDELINE = COURT.threePointSidelineX;
// The straight-and-arc outline of the three-point line, open toward the baseline.
const threeLine = `M ${-SIDELINE},${BASE} L ${-SIDELINE},${CMAX} A ${THREE_R} ${THREE_R} 0 0 0 ${SIDELINE},${CMAX} L ${SIDELINE},${BASE}`;

const STRIP_FROM = HALF + 30;
const STRIP_TO = HALF + 160;
const VIEW = { x: BASE - 10, y: -W - 10, w: STRIP_TO + 10 - (BASE - 10), h: 2 * W + 20 };

// Label anchors, in the feed's frame, one per zone.
const anchors: Record<ShotZone, [number, number]> = {
  "Restricted area": [0, 55],
  "In the paint": [0, 300],
  "Left corner mid-range": [-450, 150],
  "Right corner mid-range": [450, 150],
  "Left wing mid-range": [-285, 385],
  "Right wing mid-range": [285, 385],
  "Central mid-range": [0, 560],
  "Left corner 3": [-705, 40],
  "Right corner 3": [705, 40],
  "Left wing 3": [-460, 630],
  "Right wing 3": [460, 630],
  "Top of the key 3": [0, 790],
  "Deep 3": [0, 1060],
  Backcourt: [0, (STRIP_FROM + STRIP_TO) / 2],
};

const fillFor = (row: ZoneRow) =>
  row.attempts
    ? `color-mix(in oklab, var(--color-primary) ${Math.round(20 + 80 * (row.made / row.attempts))}%, var(--color-base-200))`
    : "var(--color-base-200)";

const percent = (row: ZoneRow) => `${Math.round((100 * row.made) / row.attempts)}%`;

export function ZoneCourt({ team, rows }: { team: string; rows: ZoneRow[] }) {
  const id = useId().replace(/:/g, "");
  const byZone = new Map(rows.map((r) => [r.zone, r]));
  const fill = (zone: ShotZone) => fillFor(byZone.get(zone) ?? { zone, attempts: 0, made: 0 });
  const labelled = SHOT_ZONES.map((zone) => byZone.get(zone)).filter((r): r is ZoneRow => !!r && r.attempts > 0);
  const total = labelled.reduce((n, r) => ({ made: n.made + r.made, attempts: n.attempts + r.attempts }), {
    made: 0,
    attempts: 0,
  });
  const inside = `${id}-in`;
  const outside = `${id}-out`;
  const deep = `${id}-deep`;
  const line = { fill: "none", stroke: "var(--color-base-content)", strokeOpacity: 0.55, vectorEffect: "non-scaling-stroke" } as const;

  return (
    <figure className="min-w-0" data-testid="zone-court">
      <figcaption className="micro-label mb-2">{team}</figcaption>
      <svg
        viewBox={`${VIEW.x} ${VIEW.y} ${VIEW.w} ${VIEW.h}`}
        className="block w-full rounded-field bg-base-100"
        role="img"
        aria-label={`${team} field goals by zone: ${total.made} of ${total.attempts} made`}
      >
        <defs>
          <clipPath id={inside}>
            <path d={`${threeLine} Z`} />
          </clipPath>
          <clipPath id={outside}>
            <path
              clipRule="evenodd"
              d={`M ${-W},${BASE} H ${W} V ${HALF} H ${-W} Z ${threeLine} Z`}
            />
          </clipPath>
          <clipPath id={deep}>
            <circle r={DEEP_THREE_DISTANCE} />
          </clipPath>
        </defs>

        <g transform={FLOOR}>
          {/* Three-point zones: deep, then top of the key, wings and corners painted over it. */}
          <g clipPath={`url(#${outside})`}>
            <rect x={-W} y={BASE} width={2 * W} height={HALF - BASE} style={{ fill: fill("Deep 3") }} />
            <g clipPath={`url(#${deep})`}>
              <rect x={-W} y={BASE} width={2 * W} height={HALF - BASE} style={{ fill: fill("Top of the key 3") }} />
              {([-1, 1] as const).map((s) => (
                <polygon
                  key={s}
                  points={points([0, 0], [s * BIG, 0], ray(WING_ANGLE, s))}
                  style={{ fill: fill(s < 0 ? "Left wing 3" : "Right wing 3") }}
                />
              ))}
              {([-1, 1] as const).map((s) => (
                <rect
                  key={s}
                  x={s < 0 ? -W : 0}
                  y={BASE}
                  width={W}
                  height={CMAX - BASE}
                  style={{ fill: fill(s < 0 ? "Left corner 3" : "Right corner 3") }}
                />
              ))}
            </g>
          </g>

          {/* Two-point zones inside the line: central, wings, corners, then the paint and restricted area. */}
          <g clipPath={`url(#${inside})`}>
            <rect x={-W} y={BASE} width={2 * W} height={HALF - BASE} style={{ fill: fill("Central mid-range") }} />
            {([-1, 1] as const).map((s) => (
              <polygon
                key={s}
                points={points([0, 0], ray(CORNER_ANGLE, s), ray(WING_ANGLE, s))}
                style={{ fill: fill(s < 0 ? "Left wing mid-range" : "Right wing mid-range") }}
              />
            ))}
            {([-1, 1] as const).map((s) => (
              <polygon
                key={s}
                points={points([0, -BIG], [s * BIG, -BIG], ray(CORNER_ANGLE, s), [0, 0])}
                style={{ fill: fill(s < 0 ? "Left corner mid-range" : "Right corner mid-range") }}
              />
            ))}
            <rect
              x={-COURT.laneHalfWidth}
              y={BASE}
              width={2 * COURT.laneHalfWidth}
              height={COURT.freeThrowY - BASE}
              style={{ fill: fill("In the paint") }}
            />
            <g style={{ fill: fill("Restricted area") }}>
              <circle r={COURT.restrictedRadius} />
              <rect x={-COURT.restrictedRadius} y={BASE} width={2 * COURT.restrictedRadius} height={-BASE} />
            </g>
          </g>

          {/* Backcourt strip beyond the half-court line. */}
          <rect x={-W} y={STRIP_FROM} width={2 * W} height={STRIP_TO - STRIP_FROM} style={{ fill: fill("Backcourt") }} />

          {/* Floor lines. */}
          <rect x={-W} y={BASE} width={2 * W} height={HALF - BASE} {...line} strokeOpacity={0.9} strokeWidth={2} />
          <rect x={-COURT.laneHalfWidth} y={BASE} width={2 * COURT.laneHalfWidth} height={COURT.freeThrowY - BASE} {...line} />
          <path d={`M ${-FT_R},${COURT.freeThrowY} A ${FT_R} ${FT_R} 0 0 0 ${FT_R},${COURT.freeThrowY}`} {...line} />
          <path d={`M ${-FT_R},${COURT.freeThrowY} A ${FT_R} ${FT_R} 0 0 1 ${FT_R},${COURT.freeThrowY}`} {...line} strokeDasharray="6 5" />
          <path d={threeLine} {...line} />
          <path d={`M ${-RA},${COURT.restrictedEndY} V 0 A ${RA} ${RA} 0 0 0 ${RA},0 V ${COURT.restrictedEndY}`} {...line} />
          <line x1={-COURT.backboardHalfWidth} y1={COURT.backboardY} x2={COURT.backboardHalfWidth} y2={COURT.backboardY} {...line} strokeWidth={2} />
          <circle r={COURT.rimRadius} {...line} />
          <path d={`M ${-CC_R},${HALF} A ${CC_R} ${CC_R} 0 0 1 ${CC_R},${HALF}`} {...line} />
          <rect x={-W} y={STRIP_FROM} width={2 * W} height={STRIP_TO - STRIP_FROM} {...line} strokeDasharray="8 6" />
        </g>

        {/* Text stays upright in the picture frame. */}
        <text
          transform={`translate(${(STRIP_FROM + STRIP_TO) / 2 + 12} ${-W + 40}) rotate(90)`}
          className="fill-base-content/60 text-[34px] font-bold tracking-[0.25em]"
          aria-hidden="true"
        >
          BACKCOURT
        </text>
        {labelled.map((row) => {
          const [fx, fy] = anchors[row.zone];
          const { x, y } = toScreen(fx, fy);
          const backcourt = row.zone === "Backcourt";
          return (
            <g key={row.zone} transform={`translate(${x} ${backcourt ? 80 : y})`} textAnchor="middle" aria-hidden="true">
              <text
                y={backcourt ? 0 : -10}
                className="fill-base-content text-[38px]"
                style={{ paintOrder: "stroke", stroke: "var(--color-base-100)", strokeWidth: 6 }}
              >
                {row.made}/{row.attempts}
              </text>
              <text
                y={backcourt ? 40 : 34}
                className="fill-base-content text-[44px] font-black"
                style={{ paintOrder: "stroke", stroke: "var(--color-base-100)", strokeWidth: 6 }}
              >
                {percent(row)}
              </text>
            </g>
          );
        })}
      </svg>
      <table className="sr-only">
        <caption>{team} field goals by zone</caption>
        <thead>
          <tr>
            <th>Zone</th>
            <th>Made/attempted</th>
            <th>Percent</th>
          </tr>
        </thead>
        <tbody>
          {labelled.map((row) => (
            <tr key={row.zone}>
              <td>{row.zone}</td>
              <td>
                {row.made}/{row.attempts}
              </td>
              <td>{percent(row)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </figure>
  );
}
