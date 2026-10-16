import { useId } from "react";
import {
  COURT,
  COURT_VIEW,
  STRIP_FROM,
  STRIP_TO,
  THREE_POINT_LINE,
  CORNER_ANGLE,
  CORNER_THREE_MAX_Y,
  DEEP_THREE_DISTANCE,
  WING_ANGLE,
  toScreen,
} from "../lib/court.ts";
import { CourtFloor } from "./CourtFloor.tsx";
import { SHOT_ZONES, type ShotZone, type ZoneRow } from "../lib/zones.ts";

const BIG = 3000;
const rad = (deg: number) => (deg * Math.PI) / 180;
const ray = (deg: number, side: number): [number, number] => [side * BIG * Math.cos(rad(deg)), BIG * Math.sin(rad(deg))];
const points = (...p: [number, number][]) => p.map(([x, y]) => `${x},${y}`).join(" ");

const { halfWidth: W, baselineY: BASE, halfCourtY: HALF } = COURT;
const CMAX = CORNER_THREE_MAX_Y;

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

  return (
    <figure className="min-w-0" data-testid="zone-court">
      <figcaption className="micro-label mb-2">{team}</figcaption>
      <svg
        viewBox={`${COURT_VIEW.x} ${COURT_VIEW.y} ${COURT_VIEW.w} ${COURT_VIEW.h}`}
        className="block w-full rounded-field bg-base-100"
        role="img"
        aria-label={`${team} field goals by zone: ${total.made} of ${total.attempts} made`}
      >
        <defs>
          <clipPath id={inside}>
            <path d={`${THREE_POINT_LINE} Z`} />
          </clipPath>
          <clipPath id={outside}>
            <path
              clipRule="evenodd"
              d={`M ${-W},${BASE} H ${W} V ${HALF} H ${-W} Z ${THREE_POINT_LINE} Z`}
            />
          </clipPath>
          <clipPath id={deep}>
            <circle r={DEEP_THREE_DISTANCE} />
          </clipPath>
        </defs>

        <CourtFloor backcourtFill={fill("Backcourt")}>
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

        </CourtFloor>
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
