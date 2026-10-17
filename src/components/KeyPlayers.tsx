import { useState } from "react";
import type { TeamBox } from "../../shared/model.ts";
import { initials, playerName } from "../lib/events.ts";
import { topPerformers, type Leader } from "../lib/performers.ts";

const shown = [
  { key: "points", label: "Points" },
  { key: "rebounds", label: "Rebounds" },
  { key: "assists", label: "Assists" },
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
    <b key={bumps} className={`text-2xl font-black leading-none tabular-nums${bumps ? " stat-bump" : ""}`}>
      {value ?? "—"}
    </b>
  );
}

function Row({ label, leader, side }: { label: string; leader: Leader | null; side: "home" | "away" }) {
  const first = leader?.players[0];
  const more = leader ? leader.players.length - 1 : 0;
  return (
    <div className="flex min-w-0 items-center gap-3" data-testid="leader-row">
      <span
        className={`grid size-9 shrink-0 place-items-center rounded-full text-xs font-extrabold ${first ? (side === "home" ? "bg-primary/15 text-primary" : "bg-secondary/15 text-secondary") : "bg-base-300/60 text-base-content/60"}`}
        aria-hidden="true"
      >
        {first ? initials(first.name) : "—"}
      </span>
      <div className="min-w-0 flex-1">
        <p className="micro-label">{label}</p>
        <p className="truncate text-sm font-semibold">
          {first ? playerName(first.name) : "—"}
          {more > 0 && <span className="ml-1 text-xs font-bold text-base-content/60">+{more}</span>}
        </p>
      </div>
      <StatValue value={leader?.value ?? null} />
    </div>
  );
}

/** One team's points, rebounds, and assists leaders, from the box score. */
export function KeyPlayers({ boxscore, side }: { boxscore: TeamBox[] | undefined; side: "home" | "away" }) {
  const performers = topPerformers(boxscore);
  return (
    <div className="flex min-h-0 flex-1 flex-col justify-around gap-2 overflow-y-auto pt-3" data-testid="key-players">
      {shown.map(({ key, label }) => (
        <Row
          key={key}
          label={label}
          side={side}
          leader={performers.find((p) => p.key === key)?.teams[side === "home" ? 0 : 1] ?? null}
        />
      ))}
    </div>
  );
}
