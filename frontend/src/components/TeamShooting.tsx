import type { GameState } from "../../../shared/model.ts";
import { advancedStats, shots } from "../lib/boxstats.ts";
import { readable } from "../lib/overview.ts";
import { shootingLine, type MadeAttempted } from "../lib/shots.ts";
import { sideCodes } from "../lib/teams.ts";

const tones = ["text-primary", "text-secondary"] as const;

export type Figures = { two: MadeAttempted; three: MadeAttempted; ft: MadeAttempted; efg: string };

/**
 * "26-38 (68.4%)" on one line; under 22 rem the percentage moves under the count, smaller and without its brackets, so
 * the four figures stay one row.
 */
function Line({ value }: { value: MadeAttempted }) {
  const line = shootingLine(value);
  const at = line.indexOf(" (");
  return (
    <>
      {line.slice(0, at)}
      <span className="@max-[22rem]:hidden"> (</span>
      <span className="@max-[22rem]:block @max-[22rem]:text-[0.7rem]/4 @max-[22rem]:text-base-content/70">{line.slice(at + 2, -1)}</span>
      <span className="@max-[22rem]:hidden">)</span>
    </>
  );
}

/**
 * Over a team's court: 2PT, 3PT, FT, and eFG% in four centred columns spread across it (under 22 rem each percentage
 * under its count), each label in the team colour over its value ("26-38 (68.4%)"). The team code is for screen readers
 * (the label colour and the full name on hover say which team it is). Without `figures` they are the box score totals,
 * once there are any; with them, the figures of the chosen shots and free throws.
 */
export function TeamShooting({ game, side, figures }: { game: GameState; side: 0 | 1; figures?: Figures }) {
  const h = game.data.header;
  const totals = game.data.boxscore?.[side]?.totals;
  const shown: Figures | undefined =
    figures ??
    (totals && { two: shots(totals.two), three: shots(totals.three), ft: shots(totals.ft), efg: advancedStats(totals).efgPct });
  return (
    <div className="@container mb-2 min-w-0 tabular-nums" title={h ? readable(side ? h.away : h.home) : undefined} data-testid="team-shooting">
      <span className="sr-only" data-testid="team-shooting-code">
        {sideCodes(h)[side]}
      </span>
      {shown && (
        <dl className="grid grid-cols-[repeat(4,auto)] justify-around gap-x-2 text-center">
          {(
            [
              ["2PT", shown.two],
              ["3PT", shown.three],
              ["FT", shown.ft],
              ["eFG%", shown.efg === "-" ? "-" : `${shown.efg}%`],
            ] as const
          ).map(([label, value]) => (
            <div key={label} className="min-w-0">
              <dt className={`text-[0.65rem]/4 font-extrabold uppercase tracking-[0.1em] ${tones[side]}`}>{label}</dt>
              <dd className="text-[0.8rem]/5 font-semibold whitespace-nowrap" data-stat={label}>
                {typeof value === "string" ? value : <Line value={value} />}
              </dd>
            </div>
          ))}
        </dl>
      )}
    </div>
  );
}
