import { Fragment } from "react";
import type { GameState } from "../../shared/model.ts";
import { useFreshIds } from "../fresh.ts";
import type { RevealedPlays } from "../reveal.ts";
import { selectClass } from "../lib/styles.ts";
import { gameCounts } from "../lib/events.ts";
import { keyMoments } from "../lib/moments.ts";
import { momentPbpRow, pbpRows, periodDividers } from "../lib/pbp.ts";
import { PbpRow, PeriodHeading } from "./PbpRow.tsx";
import { Empty, Panel, PanelTitle } from "./ui.tsx";

export function PlayByPlayTab({
  game,
  revealed,
  period,
  onPeriod,
  scoring,
  onScoring,
  moments,
  onMoments,
}: {
  game: GameState;
  revealed: RevealedPlays;
  period: string;
  onPeriod: (period: string) => void;
  scoring: boolean;
  onScoring: (scoring: boolean) => void;
  moments: boolean;
  onMoments: (moments: boolean) => void;
}) {
  const h = game.data.header;
  const plays = revealed.plays;
  // Rows are built from the period's plays, so a merged row never spans a filtered-out play; newest first.
  const inPeriod = (p: { period: string }) => period === "All periods" || p.period === period;
  const allMoments = keyMoments(game.data.playbyplay?.plays ?? [], false, game.data.header);
  const freshMoments = useFreshIds(
    allMoments.map((m) => m.id),
    game.key,
  );
  const timeline = (
    moments
      ? allMoments.filter((m) => inPeriod(m.play)).map(momentPbpRow)
      : pbpRows(plays.filter(inPeriod), allMoments, gameCounts(plays)).filter((r) => !scoring || r.level === "score")
  ).reverse();
  // Each period's heading sits above its newest row.
  const dividers = new Map(periodDividers(plays).map((d) => [d.period, d]));
  const headed = new Set<string>();
  const periods = [...new Set(plays.map((p) => p.period))];
  return (
    <Panel>
      <PanelTitle
        title={
          <>
            Play-by-play{" "}
            <span
              className="ml-1 rounded bg-base-300 px-1.5 py-px align-middle text-[0.7rem] font-bold text-base-content/70"
              data-testid="pbp-count"
            >
              {timeline.length}
            </span>
            {revealed.pending > 0 && (
              <span
                className="ml-1.5 rounded bg-primary/15 px-1.5 py-px align-middle text-[0.7rem] font-bold text-primary"
                data-testid="pbp-pending"
                title="New events still appearing"
              >
                +{revealed.pending}
              </span>
            )}
            <span className="sr-only" aria-live="polite">
              {revealed.burst > 1 ? `${revealed.burst} new events` : ""}
            </span>
          </>
        }
      >
        <div className="flex flex-wrap items-center gap-3">
          <label className="sr-only" htmlFor="period">
            Period
          </label>
          <select id="period" className={selectClass} value={period} onChange={(e) => onPeriod(e.target.value)}>
            <option>All periods</option>
            {periods.map((p) => (
              <option key={p}>{p}</option>
            ))}
          </select>
          <label className="flex cursor-pointer items-center gap-2 text-sm text-base-content/70">
            <input
              type="checkbox"
              className="size-4 accent-primary"
              checked={moments}
              onChange={(e) => onMoments(e.target.checked)}
            />
            Key moments only
          </label>
          <label
            className={`flex items-center gap-2 text-sm text-base-content/70 ${moments ? "opacity-50" : "cursor-pointer"}`}
          >
            <input
              type="checkbox"
              className="size-4 accent-primary"
              checked={scoring && !moments}
              disabled={moments}
              onChange={(e) => onScoring(e.target.checked)}
            />
            Scoring only
          </label>
        </div>
      </PanelTitle>
      <div>
        {timeline.map((r) => {
          const d = !headed.has(r.period) && dividers.get(r.period);
          headed.add(r.period);
          return (
            <Fragment key={r.id}>
              {d && <PeriodHeading d={d} header={h} />}
              <PbpRow
                row={r}
                header={h}
                fresh={moments ? freshMoments.has(r.id) : r.plays.some((p) => revealed.fresh.has(p.id))}
              />
            </Fragment>
          );
        })}
        {!timeline.length && <Empty text={moments ? "No key moments for this selection yet." : "No events for this selection yet."} />}
      </div>
    </Panel>
  );
}
