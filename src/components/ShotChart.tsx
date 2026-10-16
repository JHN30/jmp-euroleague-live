import type { GameState } from "../../shared/model.ts";
import { COURT_VIEW } from "../lib/court.ts";
import { chartShots, type ChartShot } from "../lib/shots.ts";
import { countWithoutLocation, isFieldGoal } from "../lib/zones.ts";
import { CourtFloor } from "./CourtFloor.tsx";
import { Empty, Panel, PanelTitle } from "./ui.tsx";

const R = 11;
const COLOR = { home: "var(--color-primary)", away: "var(--color-secondary)" } as const;

function Marker({ shot }: { shot: ChartShot }) {
  const color = COLOR[shot.side];
  return shot.made ? (
    <circle cx={shot.x} cy={shot.y} r={R} fill={color} fillOpacity={0.85}>
      <title>{shot.label}</title>
    </circle>
  ) : (
    <path
      d={`M ${shot.x - R},${shot.y - R} L ${shot.x + R},${shot.y + R} M ${shot.x - R},${shot.y + R} L ${shot.x + R},${shot.y - R}`}
      stroke={color}
      strokeOpacity={0.85}
      strokeWidth={2.5}
      strokeLinecap="round"
      fill="none"
      vectorEffect="non-scaling-stroke"
    >
      <title>{shot.label}</title>
    </path>
  );
}

function TeamCourt({ team, shots }: { team: string; shots: ChartShot[] }) {
  const made = shots.filter((s) => s.made).length;
  return (
    <figure className="min-w-0" data-testid="shot-court">
      <figcaption className="micro-label mb-2">{team}</figcaption>
      <svg
        viewBox={`${COURT_VIEW.x} ${COURT_VIEW.y} ${COURT_VIEW.w} ${COURT_VIEW.h}`}
        className="block w-full rounded-field bg-base-100"
        role="img"
        aria-label={`${team} shot chart: ${made} of ${shots.length} made`}
      >
        <CourtFloor />
        <g data-testid="shot-markers">
          {shots.map((s) => (
            <Marker key={s.id} shot={s} />
          ))}
        </g>
      </svg>
    </figure>
  );
}

function Legend({ code, color }: { code: string; color: string }) {
  return (
    <span className="flex items-center gap-1.5">
      <svg viewBox="0 0 12 12" className="size-3" aria-hidden="true">
        <circle cx="6" cy="6" r="4.5" fill={color} />
      </svg>
      <svg viewBox="0 0 12 12" className="size-3" aria-hidden="true">
        <path d="M 2,2 L 10,10 M 2,10 L 10,2" stroke={color} strokeWidth="1.8" strokeLinecap="round" />
      </svg>
      {code}
    </span>
  );
}

export function ShotChart({ game }: { game: GameState }) {
  const h = game.data.header;
  const points = game.data.points ?? [];
  const missing = countWithoutLocation(points.filter(isFieldGoal));
  const shots = h ? chartShots(points, h) : [];
  const note = `Field goals at their recorded position, free throws excluded${missing ? ` · ${missing} without a location not shown` : ""}`;
  const home = h?.homeCode || "Home";
  const away = h?.awayCode || "Away";
  return (
    <Panel className="lg:col-span-2">
      <PanelTitle title="Shot chart" note={note} />
      {h && shots.length ? (
        <div data-testid="shot-chart">
          <div className="grid gap-4 md:grid-cols-2">
            <TeamCourt team={home} shots={shots.filter((s) => s.side === "home")} />
            <TeamCourt team={away} shots={shots.filter((s) => s.side === "away")} />
          </div>
          <div className="mt-3 flex flex-wrap justify-center gap-x-6 gap-y-1 text-xs font-semibold text-base-content/70">
            <Legend code={home} color={COLOR.home} />
            <Legend code={away} color={COLOR.away} />
            <span>Dot made · Cross missed</span>
          </div>
        </div>
      ) : (
        <Empty text="The shot chart appears once shots are recorded." />
      )}
    </Panel>
  );
}
