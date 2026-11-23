import { useState } from "react";
import type { Header } from "../../../shared/model.ts";
import type { PbpRow as Row, PeriodDivider } from "../lib/pbp.ts";
import { shortClock } from "../lib/pbp.ts";
import { sideCodes, tvCode } from "../lib/teams.ts";

const tones = {
  home: { bar: "bg-primary", text: "text-primary", chip: "bg-primary/15 text-primary" },
  away: { bar: "bg-secondary", text: "text-secondary", chip: "bg-secondary/15 text-secondary" },
} as const;

/** The play-by-play's columns from `lg`: home plays, the clock and score, away plays. Shared with the period heading. */
export const pbpSides = "lg:grid-cols-[minmax(0,1fr)_6.5rem_minmax(0,1fr)]";

/**
 * One play-by-play line. Below `lg`: clock, team chip and sentence with its detail, score. From `lg`: home plays end at
 * the centre column (clock and score), away plays start after it, and game events sit across both sides. The detail is
 * cut before the sentence, which wraps rather than being cut. Scoring plays carry a team bar, the score with the scoring
 * team's number in its colour, and the points they added; key moments a tag and a faint tint; routine plays are quieter.
 * Fresh rows were just revealed and slide in when mounted fresh.
 */
export function PbpRow({ row, header, fresh = false }: { row: Row; header?: Header; fresh?: boolean }) {
  const [enter] = useState(fresh);
  const side = row.team === "" ? undefined : row.team === header?.homeCode ? "home" : "away";
  const tone = side && tones[side];
  const quiet = row.level === "routine";
  const bar = tone && (row.level === "score" || row.level === "moment");
  // From lg: which column holds the sentence, and how it lines up against the centre. A game event is one centred
  // line instead: clock, sentence, score.
  const place = side === "home" ? "lg:col-start-1 lg:row-start-1 lg:justify-end lg:text-right" : side === "away" ? "lg:col-start-3 lg:row-start-1" : "";
  const scored = row.level === "score" && row.score;
  return (
    <div
      className={`event-row${enter ? " event-enter" : ""} relative grid grid-cols-[2.75rem_minmax(0,1fr)_auto] items-center gap-x-3 lg:gap-x-2 border-b border-base-300/60 py-[3px] leading-5 last:border-b-0 ${side ? pbpSides : "lg:flex lg:items-baseline lg:justify-center lg:gap-3"} ${
        row.level === "moment" ? "bg-base-200/60" : ""
      }`}
      data-fresh={fresh || undefined}
      data-level={row.level}
      data-side={side ?? "game"}
      data-testid="pbp-row"
    >
      {bar && (
        <i
          className={`absolute inset-y-1 w-[3px] rounded-full ${tone.bar} ${side === "away" ? "left-0 lg:left-auto lg:right-0" : "left-0"}`}
          aria-hidden="true"
        />
      )}
      <div className={`order-2 flex min-w-0 items-baseline gap-2 ${place}`}>
        {tone && (
          <span className={`shrink-0 rounded px-1.5 text-[0.65rem] font-extrabold leading-4 tracking-wider lg:hidden ${tone.chip}`} data-testid="pbp-chip">
            {tvCode(header, row.team)}
          </span>
        )}
        <p
          className={`min-w-0 ${
            row.level === "game" ? "text-sm font-bold" : quiet ? "text-xs tracking-[-0.01em] text-base-content/70" : "text-sm text-base-content"
          }`}
          data-testid="pbp-text"
        >
          {row.parts.map((p, i) =>
            typeof p === "string" ? (
              <span key={i}>{p}</span>
            ) : (
              <b key={i} className={quiet ? "font-semibold" : "font-bold"}>
                {p.name}
              </b>
            ),
          )}
          {row.tags.map((t) => (
            <span
              key={t}
              className="ml-2 inline-block rounded-full bg-warning/15 px-2 align-middle text-[0.65rem] font-extrabold uppercase leading-4 tracking-wider text-warning"
              data-testid="pbp-tag"
            >
              {t}
            </span>
          ))}
        </p>
        {row.detail && (
          <span className="min-w-0 shrink-[9999] truncate text-xs text-base-content/60" title={row.detail}>
            {row.detail}
          </span>
        )}
      </div>
      {/* Below lg (and on a game event) its two children are the row's first and last cells; from lg it is the centre column. */}
      <div data-testid="pbp-centre" className={`contents ${side ? "lg:col-start-2 lg:row-start-1 lg:flex lg:items-baseline lg:justify-center lg:gap-1.5" : ""}`}>
        <time className="order-1 text-xs font-semibold tabular-nums text-base-content/60">
          <span className="sr-only">{row.period} </span>
          {shortClock(row.clock) || "—"}
        </time>
        <span className="order-3 whitespace-nowrap text-right tabular-nums">
          {scored ? (
            <>
              <strong className="text-sm font-extrabold">
                <span className={side === "home" ? tones.home.text : ""}>{scored[0]}</span>–
                <span className={side === "away" ? tones.away.text : ""}>{scored[1]}</span>
              </strong>
              {row.gained > 0 && tone && <span className={`ml-1.5 text-xs font-extrabold ${tone.text}`}>+{row.gained}</span>}
            </>
          ) : (
            <span className="text-xs text-base-content/60">{row.score?.join("–") ?? ""}</span>
          )}
        </span>
      </div>
    </div>
  );
}

/**
 * A period's heading in the list, on one line: its points by team, who won it once it ended, and the score after it.
 * `top` sticks it under the play-by-play toolbar from `lg`.
 */
export function PeriodHeading({ d, header, top }: { d: PeriodDivider; header?: Header; top?: number }) {
  const [home, away] = sideCodes(header);
  const margin = d.points[0] - d.points[1];
  const won = !d.ended ? "so far" : margin > 0 ? `${home} +${margin}` : margin < 0 ? `${away} +${-margin}` : "level";
  return (
    <div
      className="-mx-2 flex flex-wrap items-center justify-between gap-x-4 rounded-field bg-base-200 px-3 py-1 leading-5 lg:sticky lg:z-10"
      style={top === undefined ? undefined : { top }}
      data-testid="pbp-period"
    >
      <p className="text-sm font-bold">
        <span className="mr-2 text-primary">{d.period}</span>
        <span className="tabular-nums">
          {home} {d.points[0]}–{d.points[1]} {away}
        </span>
        <span className="ml-2 text-xs font-semibold text-base-content/60">{won}</span>
      </p>
      <p className="text-xs font-semibold tabular-nums text-base-content/60">
        {d.ended ? "Score after" : "Score now"} {d.end.join("–")}
      </p>
    </div>
  );
}
