import { useState } from "react";
import { useFreshIds } from "../fresh.ts";
import { COURT_TURN, COURT_VIEW } from "../lib/court.ts";
import type { ChartShot } from "../lib/shots.ts";
import { CourtFloor } from "./CourtFloor.tsx";

// A cross spans 2R either way and its strokes read larger than a dot of the same size, so the dot is a little wider.
// In a dashboard panel the whole court is drawn small, so markers are larger.
const R = 11;
const PANEL_SCALE = 1.4;
const COLOR = { home: "var(--color-primary)", away: "var(--color-secondary)" } as const;

/** A made shot is a dot, a missed one a cross. A marker that mounts fresh drops onto the court once. */
function Marker({ shot, drop, big }: { shot: ChartShot; drop: boolean; big: boolean }) {
  const size = big ? R * PANEL_SCALE : R;
  const [enter] = useState(drop);
  const color = COLOR[shot.side];
  return (
    <g className={enter ? "shot-drop" : undefined}>
      {shot.made ? (
        <circle cx={shot.x} cy={shot.y} r={size * 1.3} fill={color} fillOpacity={0.85}>
          <title>{shot.label}</title>
        </circle>
      ) : (
        <path
          d={`M ${shot.x - size},${shot.y - size} L ${shot.x + size},${shot.y + size} M ${shot.x - size},${shot.y + size} L ${shot.x + size},${shot.y - size}`}
          stroke={color}
          strokeOpacity={0.85}
          strokeWidth={2.5}
          strokeLinecap="round"
          fill="none"
          vectorEffect="non-scaling-stroke"
        >
          <title>{shot.label}</title>
        </path>
      )}
    </g>
  );
}

/**
 * One team's shot chart. `fill` is the dashboard panel form, sized to its panel. `animate` drops in
 * shots that arrive after the first render of this `gameKey`, using the same freshness rule as the other live lists.
 * `turn` turns the court and its markers 180 degrees (the away court beside the home one); the markers are symmetric.
 */
export function ShotCourt({
  team,
  shots,
  fill = false,
  animate = false,
  gameKey = "",
  turn = false,
}: {
  team: string;
  shots: ChartShot[];
  fill?: boolean;
  animate?: boolean;
  gameKey?: string;
  turn?: boolean;
}) {
  const made = shots.filter((s) => s.made).length;
  const fresh = useFreshIds(
    shots.map((s) => s.id),
    gameKey,
  );
  return (
    <figure className={`relative min-w-0${fill ? " lg:h-full" : ""}`} data-testid="shot-court" data-turned={turn || undefined}>
      <svg
        viewBox={`${COURT_VIEW.x} ${COURT_VIEW.y} ${COURT_VIEW.w} ${COURT_VIEW.h}`}
        className={`block w-full rounded-field bg-base-100${fill ? " lg:h-full" : ""}`}
        role="img"
        aria-label={`${team} shot chart: ${made} of ${shots.length} made`}
      >
        <CourtFloor turn={turn} />
        <g transform={turn ? COURT_TURN : undefined}>
          <g data-testid="shot-markers">
            {shots.map((s) => (
              <Marker key={s.id} shot={s} drop={animate && fresh.has(s.id)} big={fill} />
            ))}
          </g>
        </g>
      </svg>
    </figure>
  );
}
