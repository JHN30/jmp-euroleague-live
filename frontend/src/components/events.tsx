import { useState } from "react";
import type { Header } from "../../../shared/model.ts";
import { tvCode } from "../lib/teams.ts";
import type { EventRowData } from "../lib/events.ts";

/** One play-by-play row: team chip (absent for game events), plain title, detail, and score. Fresh rows were just revealed. */
export function EventRow({
  row,
  header,
  fresh = false,
  compact = false,
}: {
  row: EventRowData;
  header?: Header;
  fresh?: boolean;
  /** A fixed-height row without the team chip, for a list that already says whose plays it shows. */
  compact?: boolean;
}) {
  // Slide in only when mounted fresh; a row that turns fresh later (a growing substitution) is tinted without replaying it.
  const [enter] = useState(fresh);
  const home = row.team !== "" && row.team === header?.homeCode;
  const name = row.team === "" ? "" : home ? header?.home : row.team === header?.awayCode ? header?.away : row.team;
  return (
    <div
      className={`event-row${enter ? " event-enter" : ""} grid grid-cols-[3.25rem_minmax(0,1fr)_auto] items-center gap-3 border-b border-base-300/60 last:border-b-0 ${compact ? "min-h-12 py-1 sm:h-12 sm:py-0" : "py-3"}`}
      data-fresh={fresh || undefined}
      data-testid="event-row"
    >
      <time className="text-[0.7rem] font-semibold leading-tight text-base-content/60">
        {row.period}
        <br />
        {row.clock || "—"}
      </time>
      <div className="flex min-w-0 items-start gap-2">
        {row.team && !compact && (
          <span
            className={`mt-px shrink-0 rounded px-1.5 py-px text-[0.65rem] font-extrabold tracking-wider ${home ? "bg-primary/15 text-primary" : "bg-secondary/15 text-secondary"}`}
            title={name}
            data-testid="team-chip"
          >
            {tvCode(header, row.team)}
          </span>
        )}
        <div className="min-w-0">
          <b className="text-sm font-semibold">{row.title}</b>
          {row.detail && <p className="mt-0.5 text-xs text-base-content/65">{row.detail}</p>}
        </div>
      </div>
      <div className="flex flex-col items-end">
        <strong className="text-sm font-extrabold tabular-nums">{row.score?.join("–") ?? ""}</strong>
        {/* `w-min` breaks the label at its spaces, so it is never wider than the score above it. */}
        {!!row.tags?.length && (
          <span
            className="w-min text-right text-[0.6rem] font-extrabold uppercase leading-[1.1] tracking-wide text-warning"
            title={row.tags.join(" · ")}
            data-testid="event-tag"
          >
            {row.tags[0]}
          </span>
        )}
      </div>
    </div>
  );
}
