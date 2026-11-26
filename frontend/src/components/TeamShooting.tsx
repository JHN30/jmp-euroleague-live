import type { GameState } from "../../../shared/model.ts";
import { advancedStats, shots } from "../lib/boxstats.ts";
import { readable } from "../lib/overview.ts";
import { shootingLine, type MadeAttempted } from "../lib/shots.ts";
import { sideCodes } from "../lib/teams.ts";

const tones = ["text-primary", "text-secondary"] as const;

export type Figures = { two: MadeAttempted; three: MadeAttempted; efg: string };

/**
 * One line over a team's court: its code in the team colour (the full name on hover), then 2PT, 3PT, and eFG. Without
 * `figures` they are the box score totals, once there are any; with them, the figures of the chosen shots.
 */
export function TeamShooting({ game, side, figures }: { game: GameState; side: 0 | 1; figures?: Figures }) {
  const h = game.data.header;
  const totals = game.data.boxscore?.[side]?.totals;
  const shown: Figures | undefined =
    figures ?? (totals && { two: shots(totals.two), three: shots(totals.three), efg: advancedStats(totals).efgPct });
  return (
    <div className="mb-2 flex min-w-0 flex-wrap items-baseline gap-x-3 gap-y-0.5 tabular-nums" data-testid="team-shooting">
      <span className={`text-sm font-extrabold ${tones[side]}`} title={h ? readable(side ? h.away : h.home) : undefined}>
        {sideCodes(h)[side]}
      </span>
      {shown && (
        <dl className="contents">
          {(
            [
              ["2PT", shootingLine(shown.two)],
              ["3PT", shootingLine(shown.three)],
              ["eFG", shown.efg === "-" ? "-" : `${shown.efg}%`],
            ] as const
          ).map(([label, value]) => (
            <div key={label} className="flex items-baseline gap-1">
              <dt className="text-[0.65rem] font-extrabold uppercase tracking-[0.1em] text-base-content/60">{label}</dt>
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
