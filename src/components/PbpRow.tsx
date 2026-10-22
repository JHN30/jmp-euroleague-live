import { useState } from "react";
import type { Header } from "../../shared/model.ts";
import type { PbpRow as Row, PeriodDivider } from "../lib/pbp.ts";
import { shortClock } from "../lib/pbp.ts";
import { sideCodes, tvCode } from "../lib/teams.ts";

const tones = {
  home: { bar: "bg-primary", text: "text-primary", chip: "bg-primary/15 text-primary" },
  away: { bar: "bg-secondary", text: "text-secondary", chip: "bg-secondary/15 text-secondary" },
} as const;

/**
 * One readable play-by-play row. Scoring plays carry a team bar, the score, and the points they added; key moments a
 * tag and a faint tint; routine plays are quieter. Fresh rows were just revealed and slide in when mounted fresh.
 */
export function PbpRow({ row, header, fresh = false }: { row: Row; header?: Header; fresh?: boolean }) {
  const [enter] = useState(fresh);
  const side = row.team === "" ? undefined : row.team === header?.homeCode ? "home" : "away";
  const tone = side && tones[side];
  const quiet = row.level === "routine";
  const bar = tone && (row.level === "score" || row.level === "moment");
  return (
    <div
      className={`event-row${enter ? " event-enter" : ""} relative grid grid-cols-[2.75rem_minmax(0,1fr)_auto] items-center gap-3 border-b border-base-300/60 py-2.5 last:border-b-0 ${
        row.level === "moment" ? "bg-base-200/60" : ""
      }`}
      data-fresh={fresh || undefined}
      data-level={row.level}
      data-testid="pbp-row"
    >
      {bar && <i className={`absolute inset-y-2 left-0 w-[3px] rounded-full ${tone.bar}`} aria-hidden="true" />}
      <time className="text-xs font-semibold tabular-nums text-base-content/60">
        <span className="sr-only">{row.period} </span>
        {shortClock(row.clock) || "—"}
      </time>
      <div className="flex min-w-0 items-start gap-2">
        {tone && (
          <span className={`mt-px shrink-0 rounded px-1.5 py-px text-[0.65rem] font-extrabold tracking-wider ${tone.chip}`}>
            {tvCode(header, row.team)}
          </span>
        )}
        <div className="min-w-0">
          <p
            className={
              row.level === "game"
                ? "text-sm font-bold"
                : quiet
                  ? "text-[0.8rem] text-base-content/70"
                  : "text-sm text-base-content"
            }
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
                className="ml-2 inline-block rounded-full bg-warning/15 px-2 py-px align-middle text-[0.65rem] font-extrabold uppercase tracking-wider text-warning"
                data-testid="pbp-tag"
              >
                {t}
              </span>
            ))}
          </p>
          {row.detail && <p className="mt-0.5 text-xs text-base-content/55">{row.detail}</p>}
        </div>
      </div>
      <div className="text-right tabular-nums">
        {row.level === "score" && row.score ? (
          <>
            <strong className="text-sm font-black">{row.score.join("–")}</strong>
            {row.gained > 0 && tone && <span className={`ml-1.5 text-xs font-extrabold ${tone.text}`}>+{row.gained}</span>}
          </>
        ) : (
          <span className="text-xs text-base-content/50">{row.score?.join("–") ?? ""}</span>
        )}
      </div>
    </div>
  );
}

/** A period's heading in the list: its points by team, who won it once it ended, and the score after it. */
export function PeriodHeading({ d, header }: { d: PeriodDivider; header?: Header }) {
  const [home, away] = sideCodes(header);
  const margin = d.points[0] - d.points[1];
  const won = !d.ended ? "so far" : margin > 0 ? `${home} +${margin}` : margin < 0 ? `${away} +${-margin}` : "level";
  return (
    <div
      className="-mx-2 mt-3 flex flex-wrap items-center justify-between gap-x-4 gap-y-1 rounded-field bg-base-200 px-3 py-2 first:mt-0"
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
