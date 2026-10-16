import type { GameState } from "../../shared/model.ts";
import type { RevealedPlays } from "../reveal.ts";
import { selectClass } from "../lib/styles.ts";
import { eventRows } from "../lib/events.ts";
import { EventRow } from "./events.tsx";
import { Empty, Panel, PanelTitle } from "./ui.tsx";

export function PlayByPlayTab({
  game,
  revealed,
  period,
  onPeriod,
  scoring,
  onScoring,
}: {
  game: GameState;
  revealed: RevealedPlays;
  period: string;
  onPeriod: (period: string) => void;
  scoring: boolean;
  onScoring: (scoring: boolean) => void;
}) {
  const h = game.data.header;
  const plays = revealed.plays;
  // Rows are built after filtering, so a substitution never spans a filtered-out play; newest first.
  const timeline = eventRows(
    plays.filter((p) => (period === "All periods" || p.period === period) && (!scoring || p.score !== null)),
  ).reverse();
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
              checked={scoring}
              onChange={(e) => onScoring(e.target.checked)}
            />
            Scoring only
          </label>
        </div>
      </PanelTitle>
      <div>
        {timeline.map((r) => (
          <EventRow key={r.id} row={r} header={h} fresh={r.plays.some((p) => revealed.fresh.has(p.id))} />
        ))}
        {!timeline.length && <Empty text="No events for this selection yet." />}
      </div>
    </Panel>
  );
}
