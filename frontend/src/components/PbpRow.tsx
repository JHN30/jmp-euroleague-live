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

/** A key moment's tag ("LEAD CHANGE", "6–0 RUN"). */
function Tag({ text, className }: { text: string; className: string }) {
  return (
    <span
      className={`inline-block rounded-full bg-warning/15 px-2 align-middle text-[0.65rem] font-extrabold uppercase leading-4 tracking-wider text-warning ${className}`}
      data-testid="pbp-tag"
    >
      {text}
    </span>
  );
}

/**
 * One play-by-play line. Below `lg`: the clock with the team chip under it; the sentence, then the detail and tags on a
 * small line under it; the score on scoring rows. From `lg`: home plays end at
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
  const place =
    side === "home" ? "lg:col-start-1 lg:row-start-1 lg:justify-end lg:text-right" : side === "away" ? "lg:col-start-3 lg:row-start-1" : "";
  const scored = row.level === "score" && row.score;
  return (
    <div
      className={`event-row${enter ? " event-enter" : ""} relative grid grid-cols-[2.75rem_minmax(0,1fr)_auto] items-start gap-x-3 lg:gap-x-2 border-b border-base-300/60 py-[3px] leading-5 last:border-b-0 ${side ? `${pbpSides} lg:items-center` : "lg:flex lg:items-baseline lg:justify-center lg:gap-3"} ${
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
      <div className={`order-2 min-w-0 lg:flex lg:items-baseline lg:gap-2 ${place}`}>
        <p
          className={`min-w-0 ${
            row.level === "game"
              ? "text-sm font-bold"
              : quiet
                ? "text-xs tracking-[-0.01em] text-base-content/70"
                : "text-sm text-base-content"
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
            <Tag key={t} text={t} className="ml-2 max-lg:hidden" />
          ))}
        </p>
        {/* Below lg: a line of its own under the sentence, the tags after the detail. From lg: the detail beside the sentence. */}
        {(row.detail || row.tags.length > 0) && (
          <span
            className={`block min-w-0 break-words text-xs leading-4 text-base-content/60 lg:leading-5 ${row.detail ? "" : "lg:hidden"}`}
            data-testid="pbp-detail"
          >
            {row.detail}
            {row.tags.map((t, i) => (
              <Tag key={t} text={t} className={`lg:hidden ${row.detail || i ? "ml-2" : ""}`} />
            ))}
          </span>
        )}
      </div>
      {/* Below lg (and on a game event) its two children are the row's first and last cells; from lg it is the centre column. */}
      <div
        data-testid="pbp-centre"
        className={`contents ${side ? "lg:col-start-2 lg:row-start-1 lg:flex lg:items-baseline lg:justify-center lg:gap-1.5" : ""}`}
      >
        {/* Below lg the team chip sits under the time, so every sentence starts at one left edge with the full width. */}
        <span className="order-1">
          <time className="text-xs font-semibold tabular-nums text-base-content/60">
            <span className="sr-only">{row.period} </span>
            {shortClock(row.clock) || "-"}
          </time>
          {tone && (
            <span
              className={`block w-fit rounded px-1.5 text-[0.65rem] font-extrabold leading-4 tracking-wider lg:hidden ${tone.chip}`}
              data-testid="pbp-chip"
            >
              {tvCode(header, row.team)}
            </span>
          )}
        </span>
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
 * It sticks at `--pbp-head` (under the site header) below `lg` and at `--pbp-head-lg` (under the toolbar) from `lg`,
 * both set by the tab. From `lg` the home code sits at its left edge and the away code at its right, over their columns,
 * with the period's line centred between them.
 */
export function PeriodHeading({ d, header }: { d: PeriodDivider; header?: Header }) {
  const [home, away] = sideCodes(header);
  const margin = d.points[0] - d.points[1];
  const won = !d.ended ? "so far" : margin > 0 ? `${home} +${margin}` : margin < 0 ? `${away} +${-margin}` : "level";
  return (
    <div
      className="sticky top-(--pbp-head) z-10 -mx-2 flex flex-wrap items-center justify-between gap-x-4 rounded-field bg-base-200 px-3 py-1 leading-5 lg:top-(--pbp-head-lg) lg:grid lg:grid-cols-[1fr_auto_1fr]"
      data-testid="pbp-period"
    >
      {/* From lg the codes move to the edges; screen readers keep them in the line. */}
      <div className="contents lg:flex lg:items-baseline lg:gap-4">
        <p className="text-sm font-bold">
          <span className="mr-2 text-primary">{d.period}</span>
          <span className="tabular-nums">
            <span className="lg:sr-only">{home} </span>
            {d.points[0]}–{d.points[1]}
            <span className="lg:sr-only"> {away}</span>
          </span>
          <span className="ml-2 text-xs font-semibold text-base-content/60">{won}</span>
        </p>
        <p className="text-xs font-semibold tabular-nums text-base-content/60">
          {d.ended ? "Score after" : "Score now"} {d.end.join("–")}
        </p>
      </div>
      <span className="text-sm font-extrabold text-primary max-lg:hidden lg:order-first" aria-hidden="true" data-testid="pbp-period-home">
        {home}
      </span>
      <span
        className="justify-self-end text-sm font-extrabold text-secondary max-lg:hidden"
        aria-hidden="true"
        data-testid="pbp-period-away"
      >
        {away}
      </span>
    </div>
  );
}
