import type { GameState } from "../../shared/model.ts";
import { sideCodes } from "../lib/teams.ts";
import { chartShots } from "../lib/shots.ts";
import { countWithoutLocation, isFieldGoal } from "../lib/zones.ts";
import { ShotCourt } from "./ShotCourt.tsx";
import { Empty, Panel, PanelTitle } from "./ui.tsx";

const COLOR = { home: "var(--color-primary)", away: "var(--color-secondary)" } as const;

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
  const [home, away] = sideCodes(h);
  return (
    <Panel className="lg:col-span-2">
      <PanelTitle title="Shot chart" note={note} />
      {h && shots.length ? (
        <div data-testid="shot-chart">
          <div className="grid gap-4 md:grid-cols-2">
            <ShotCourt team={home} shots={shots.filter((s) => s.side === "home")} />
            <ShotCourt team={away} shots={shots.filter((s) => s.side === "away")} />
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
