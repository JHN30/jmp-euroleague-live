import { useState } from "react";
import type { TeamBox } from "../../../shared/model.ts";
import { teamAhead, teamLine } from "../lib/boxstats.ts";
import { playerName } from "../lib/events.ts";
import { topPerformers, type Leader } from "../lib/performers.ts";

const shown = [
  { key: "points", label: "PTS" },
  { key: "rebounds", label: "REB" },
  { key: "assists", label: "AST" },
];

/** The team colour for a totals value when its team (0 home, 1 away) is ahead on that stat. */
const ahead = (label: string, side: number, mine: string, theirs: string) => {
  const leader = teamAhead(label, side === 0 ? mine : theirs, side === 0 ? theirs : mine);
  return leader === side ? (side === 0 ? "text-primary" : "text-secondary") : "";
};

/** The value flashes when it changes after the first render, not when the panel first shows it. */
function StatValue({ value }: { value: number | null }) {
  const [seen, setSeen] = useState(value);
  const [bumps, setBumps] = useState(0);
  // Adjusting state during render is React's pattern for reacting to a changed prop; StrictMode replays it safely.
  if (seen !== value) {
    setSeen(value);
    if (seen !== null && value !== null) setBumps(bumps + 1);
  }
  return (
    <b key={bumps} className={`stat-value text-lg leading-tight${bumps ? " stat-bump" : ""}`}>
      {value ?? <span title="No leader yet">-</span>}
    </b>
  );
}

function Cell({ label, leader }: { label: string; leader: Leader | null }) {
  const first = leader?.players[0];
  const others = leader?.players.slice(1) ?? [];
  return (
    <div className="flex min-w-0 flex-col items-center text-center" data-testid="leader-row">
      <p className="micro-label">{label}</p>
      <StatValue value={leader?.value ?? null} />
      <p className="max-w-full truncate text-xs font-semibold" title={leader?.players.map((p) => playerName(p.name)).join(", ")}>
        {first ? playerName(first.name) : <span title="No leader yet">-</span>}
        {others.length > 0 && (
          <span className="ml-1 font-bold text-base-content/60" title={`Tied with ${others.map((p) => playerName(p.name)).join(", ")}`}>
            +{others.length}
            <span className="sr-only"> tied with {others.length} more</span>
          </span>
        )}
      </p>
    </div>
  );
}

/** One team's points, rebounds, and assists leaders side by side, then the team's own totals, from the box score. */
export function KeyPlayers({ boxscore, side }: { boxscore: TeamBox[] | undefined; side: "home" | "away" }) {
  const performers = topPerformers(boxscore);
  const i = side === "home" ? 0 : 1;
  const leaders = shown.map(({ key }) => performers.find((p) => p.key === key)?.teams[i] ?? null);
  const line = teamLine(boxscore?.[i]?.totals);
  const other = teamLine(boxscore?.[1 - i]?.totals);
  return (
    <div className="pt-2" data-testid="key-players">
      <div className="grid grid-cols-3 gap-1">
        {shown.map(({ key, label }, i) => (
          <Cell key={key} label={label} leader={leaders[i]} />
        ))}
      </div>
      {/* Labels over values, at a readable size: the team's seven totals in one small table. */}
      <table className="mx-auto mt-1 text-xs" data-testid="team-line">
        <caption className="sr-only">Team totals</caption>
        <thead>
          <tr className="micro-label text-[0.6rem]">
            {line.map(({ label }) => (
              <th key={label} scope="col" className="px-1 text-center xl:px-2">
                {label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          <tr>
            {line.map(({ label, value }, k) => (
              <td key={label} className={`px-1 text-center font-bold tabular-nums xl:px-2 ${ahead(label, i, value, other[k].value)}`}>
                {value}
              </td>
            ))}
          </tr>
        </tbody>
      </table>
    </div>
  );
}

/** One side of a Leaders row: the leader's name, with `+n` for a tie, beside the value; the away side reads mirrored. */
function LeaderSide({ leader, away }: { leader: Leader | null; away: boolean }) {
  const first = leader?.players[0];
  const others = leader?.players.slice(1) ?? [];
  return (
    <div className={`flex min-w-0 items-center gap-2 ${away ? "flex-row-reverse text-left" : "text-right"}`}>
      {/* The name wraps rather than cutting off, so the longest names stay whole at 320 px. */}
      <p className="min-w-0 flex-1 text-xs leading-tight font-semibold break-words" title={leader?.players.map((p) => playerName(p.name)).join(", ")}>
        {/* Without a leader the value's dash alone says so. */}
        {first && playerName(first.name)}
        {others.length > 0 && (
          <span className="ml-1 font-bold text-base-content/60" title={`Tied with ${others.map((p) => playerName(p.name)).join(", ")}`}>
            +{others.length}
            <span className="sr-only"> tied with {others.length} more</span>
          </span>
        )}
      </p>
      <StatValue value={leader?.value ?? null} />
    </div>
  );
}

/**
 * The phone dashboard's leaders: points, rebounds, and assists, home leader on the left and away on the right, then both
 * teams' totals in one small table.
 */
export function Leaders({ boxscore, codes }: { boxscore: TeamBox[] | undefined; codes: [string, string] }) {
  const performers = topPerformers(boxscore);
  const lines = [0, 1].map((i) => teamLine(boxscore?.[i]?.totals));
  const cell = "px-1.5 py-0.5 text-center tabular-nums";
  return (
    <div className="pt-2" data-testid="leaders">
      {shown.map(({ key, label }) => {
        const teams = performers.find((p) => p.key === key)?.teams;
        return (
          <div key={key} className="grid grid-cols-[minmax(0,1fr)_2.5rem_minmax(0,1fr)] items-center gap-2 py-1" data-testid="leader-row">
            <LeaderSide leader={teams?.[0] ?? null} away={false} />
            <p className="micro-label text-center">{label}</p>
            <LeaderSide leader={teams?.[1] ?? null} away />
          </div>
        );
      })}
      <div className="mt-2 overflow-x-auto border-t border-base-300 pt-2">
        <table className="data-table-sticky mx-auto text-[0.7rem]" data-testid="team-line">
          <caption className="sr-only">Team totals</caption>
          <thead>
            <tr className="micro-label text-[0.6rem]">
              <th scope="col" className={cell}>
                <span className="sr-only">Team</span>
              </th>
              {lines[0].map(({ label }) => (
                <th key={label} scope="col" className={cell}>
                  {label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {lines.map((line, i) => (
              <tr key={i}>
                <th scope="row" className={`${cell} text-left font-extrabold tracking-wide ${i === 0 ? "text-primary" : "text-secondary"}`}>
                  {codes[i]}
                </th>
                {line.map(({ label, value }, k) => (
                  <td key={label} className={`${cell} font-bold ${ahead(label, i, value, lines[1 - i][k].value)}`}>
                    {value}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
