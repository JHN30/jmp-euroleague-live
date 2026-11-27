import { useEffect, useId, useState } from "react";
import { useCountUp } from "../count-up.ts";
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
  turned,
} from "../lib/court.ts";
import { CourtFloor } from "./CourtFloor.tsx";
import { SHOT_ZONES, type ShotZone, type ZoneRow } from "../lib/zones.ts";
import { zoneFill } from "../lib/zoneFill.ts";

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
  "Right corner mid-range": [-450, 150],
  "Left corner mid-range": [450, 150],
  "Right wing mid-range": [-285, 385],
  "Left wing mid-range": [285, 385],
  "Central mid-range": [0, 560],
  "Right corner 3": [-615, 60],
  "Left corner 3": [615, 60],
  "Right wing 3": [-460, 630],
  "Left wing 3": [460, 630],
  "Top of the key 3": [0, 790],
  "Deep 3": [0, 1060],
  Backcourt: [0, (STRIP_FROM + STRIP_TO) / 2],
};

// The team's colour, stronger the better the zone's percentage; an empty zone is the floor.
const fillFor = (row: ZoneRow, away: boolean) => (row.attempts ? zoneFill((100 * row.made) / row.attempts, away) : "var(--color-base-200)");

const percent = (row: ZoneRow) => `${Math.round((100 * row.made) / row.attempts)}%`;

const outline = { paintOrder: "stroke", stroke: "var(--color-base-100)", strokeWidth: 6 } as const;

// Zone edges, drawn over the fills so neighbouring zones read apart and no coloured seam shows where they meet.
const edge = {
  fill: "none",
  stroke: "var(--color-base-content)",
  strokeOpacity: 0.45,
  strokeWidth: 1.5,
  vectorEffect: "non-scaling-stroke",
} as const;
const rays = (deg: number) => ([-1, 1] as const).map((s) => `M 0,0 L ${points(ray(deg, s))}`).join(" ");

/** One zone's made/attempted and percent. With `animate` the numbers count up, and a zone that first appears fades in. */
function ZoneLabel({ row, animate, settled, large, turn }: { row: ZoneRow; animate: boolean; settled: boolean; large: boolean; turn: boolean }) {
  const [fade] = useState(animate && settled);
  const made = useCountUp(row.made, animate);
  const attempts = useCountUp(row.attempts, animate);
  const share = useCountUp(Math.round((100 * row.made) / row.attempts), animate);
  const [fx, fy] = anchors[row.zone];
  const backcourt = row.zone === "Backcourt";
  // On a turned court the label moves with its zone but stays upright.
  const at = toScreen(fx, fy);
  const { x, y } = turn ? turned(at.x, backcourt ? 80 : at.y) : { x: at.x, y: backcourt ? 80 : at.y };
  // The backcourt strip is narrow: its label stays small.
  const big = large && !backcourt;
  return (
    <g
      transform={`translate(${x} ${y})`}
      textAnchor="middle"
      aria-hidden="true"
      className={fade ? "zone-fade" : undefined}
    >
      {/* The Shooting tab's labels are drawn half as large again (the dashboard's panel courts already use the large size). */}
      <g className={big || backcourt ? undefined : "scale-150"}>
        <text y={backcourt ? 0 : big ? -14 : -10} className={`fill-base-content ${big ? "text-[58px] font-semibold" : "text-[38px]"}`} style={outline}>
          {made}/{attempts}
        </text>
        <text y={backcourt ? 40 : big ? 52 : 34} className={`fill-base-content stat-value ${big ? "text-[68px]" : "text-[44px]"}`} style={outline}>
          {share}%
        </text>
      </g>
    </g>
  );
}

/**
 * One team's zone heat map. `fill` is the dashboard panel form (larger numbers); `animate` counts
 * zone numbers up and fades in new zones. Nothing animates on the first render. `turn` turns the court 180 degrees (the
 * away court beside the home one), with its labels upright.
 */
export function ZoneCourt({
  team,
  rows,
  fill: fillSpace = false,
  animate = false,
  turn = false,
  away = false,
}: {
  team: string;
  rows: ZoneRow[];
  fill?: boolean;
  animate?: boolean;
  turn?: boolean;
  /** The away team's court: its zones use the away colour. */
  away?: boolean;
}) {
  const [settled, setSettled] = useState(false);
  useEffect(() => setSettled(true), []);
  const id = useId().replace(/:/g, "");
  const byZone = new Map(rows.map((r) => [r.zone, r]));
  const fill = (zone: ShotZone) => fillFor(byZone.get(zone) ?? { zone, attempts: 0, made: 0 }, away);
  const labelled = SHOT_ZONES.map((zone) => byZone.get(zone)).filter((r): r is ZoneRow => !!r && r.attempts > 0);
  const total = labelled.reduce((n, r) => ({ made: n.made + r.made, attempts: n.attempts + r.attempts }), {
    made: 0,
    attempts: 0,
  });
  const inside = `${id}-in`;
  const outside = `${id}-out`;
  const deep = `${id}-deep`;

  return (
    <figure className={`relative min-w-0${fillSpace ? " lg:h-full" : ""}`} data-testid="zone-court" data-turned={turn || undefined}>
      <svg
        viewBox={`${COURT_VIEW.x} ${COURT_VIEW.y} ${COURT_VIEW.w} ${COURT_VIEW.h}`}
        className={`block w-full rounded-field bg-base-100${fillSpace ? " lg:h-full" : ""}`}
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

        <CourtFloor backcourtFill={fill("Backcourt")} turn={turn}>
          {/* Three-point zones: deep, then top of the key, wings and corners painted over it. */}
          <g clipPath={`url(#${outside})`}>
            <rect x={-W} y={BASE} width={2 * W} height={HALF - BASE} style={{ fill: fill("Deep 3") }} />
            <g clipPath={`url(#${deep})`}>
              <rect x={-W} y={BASE} width={2 * W} height={HALF - BASE} style={{ fill: fill("Top of the key 3") }} />
              {([-1, 1] as const).map((s) => (
                <polygon
                  key={s}
                  points={points([0, 0], [s * BIG, 0], ray(WING_ANGLE, s))}
                  style={{ fill: fill(s < 0 ? "Right wing 3" : "Left wing 3") }}
                />
              ))}
              {([-1, 1] as const).map((s) => (
                <rect
                  key={s}
                  x={s < 0 ? -W : 0}
                  y={BASE}
                  width={W}
                  height={CMAX - BASE}
                  style={{ fill: fill(s < 0 ? "Right corner 3" : "Left corner 3") }}
                />
              ))}
              <path d={`${rays(WING_ANGLE)} M ${-BIG},${CMAX} H ${BIG}`} {...edge} />
            </g>
            <circle r={DEEP_THREE_DISTANCE} {...edge} />
          </g>

          {/* Two-point zones inside the line: central, wings, corners, then the paint and restricted area. */}
          <g clipPath={`url(#${inside})`}>
            <rect x={-W} y={BASE} width={2 * W} height={HALF - BASE} style={{ fill: fill("Central mid-range") }} />
            {([-1, 1] as const).map((s) => (
              <polygon
                key={s}
                points={points([0, 0], ray(CORNER_ANGLE, s), ray(WING_ANGLE, s))}
                style={{ fill: fill(s < 0 ? "Right wing mid-range" : "Left wing mid-range") }}
              />
            ))}
            {([-1, 1] as const).map((s) => (
              <polygon
                key={s}
                points={points([0, -BIG], [s * BIG, -BIG], ray(CORNER_ANGLE, s), [0, 0])}
                style={{ fill: fill(s < 0 ? "Right corner mid-range" : "Left corner mid-range") }}
              />
            ))}
            {/* The paint and restricted area, drawn next, hide these edges where they cross them. */}
            <path d={`${rays(CORNER_ANGLE)} ${rays(WING_ANGLE)}`} {...edge} />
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
        {labelled.map((row) => (
          <ZoneLabel key={row.zone} row={row} animate={animate} settled={settled} large={fillSpace} turn={turn} />
        ))}
      </svg>
      <div className="sr-only">
      <table>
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
      </div>
    </figure>
  );
}
