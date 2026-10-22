import type { GameState } from "../../shared/model.ts";
import { advancedStats, shots } from "../lib/boxstats.ts";
import { readable } from "../lib/overview.ts";
import { sideCodes } from "../lib/teams.ts";

const badges = ["bg-primary/15 text-primary", "bg-secondary/15 text-secondary"] as const;

/** "23-43 (53.5%)" from the box score's "23/43"; a shot type never tried reads "0-0 (—)". */
function line(pair: string) {
  const { made, attempted } = shots(pair);
  return `${made}-${attempted} (${attempted ? `${((100 * made) / attempted).toFixed(1)}%` : "—"})`;
}

/** A team's name over its court, then 2PT, 3PT, and eFG% from the box score totals, once there are any. */
export function TeamShooting({ game, side }: { game: GameState; side: 0 | 1 }) {
  const h = game.data.header;
  const totals = game.data.boxscore?.[side]?.totals;
  const efg = totals && advancedStats(totals).efgPct;
  return (
    <div className="mb-3" data-testid="team-shooting">
      <div className="flex min-w-0 items-center gap-2">
        <span className={`rounded-full px-2 py-0.5 text-[0.7rem] font-black ${badges[side]}`}>{sideCodes(h)[side]}</span>
        <h4 className="truncate text-sm font-bold tracking-tight">{h ? readable(side ? h.away : h.home) : ""}</h4>
      </div>
      {totals && (
        <dl className="mt-2 grid grid-cols-3 gap-2 text-center tabular-nums">
          {(
            [
              ["2PT", line(totals.two)],
              ["3PT", line(totals.three)],
              ["eFG%", efg === "—" ? "—" : `${efg}%`],
            ] as const
          ).map(([label, value]) => (
            <div key={label}>
              <dt className="text-[0.65rem] font-extrabold uppercase tracking-[0.15em] text-primary">{label}</dt>
              <dd className="text-sm font-semibold" data-stat={label}>
                {value}
              </dd>
            </div>
          ))}
        </dl>
      )}
    </div>
  );
}
