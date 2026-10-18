import { useState } from "react";
import type { TeamBox } from "../../shared/model.ts";
import { playerName } from "../lib/events.ts";
import { topPerformers, type Leader } from "../lib/performers.ts";

const shown = [
  { key: "points", label: "PTS" },
  { key: "rebounds", label: "REB" },
  { key: "assists", label: "AST" },
];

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
    <b key={bumps} className={`text-lg font-black leading-tight tabular-nums${bumps ? " stat-bump" : ""}`}>
      {value ?? <span title="No leader yet">—</span>}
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
        {first ? playerName(first.name) : <span title="No leader yet">—</span>}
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

/** One team's points, rebounds, and assists leaders side by side, from the box score; a note explains "+N" when tied. */
export function KeyPlayers({ boxscore, side }: { boxscore: TeamBox[] | undefined; side: "home" | "away" }) {
  const performers = topPerformers(boxscore);
  const leaders = shown.map(({ key }) => performers.find((p) => p.key === key)?.teams[side === "home" ? 0 : 1] ?? null);
  const tied = leaders.some((l) => (l?.players.length ?? 0) > 1);
  return (
    <div className="pt-2" data-testid="key-players">
      <div className="grid grid-cols-3 gap-1">
        {shown.map(({ key, label }, i) => (
          <Cell key={key} label={label} leader={leaders[i]} />
        ))}
      </div>
      {/* Its line is kept without a tie, so both teams' columns line up and nothing moves when a tie comes or goes. */}
      <p className={`mt-1 text-center text-[0.65rem] text-base-content/60${tied ? "" : " invisible"}`} data-testid="tie-note" aria-hidden={!tied}>
        +N: players tied for the lead
      </p>
    </div>
  );
}
