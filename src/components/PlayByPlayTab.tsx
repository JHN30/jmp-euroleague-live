import type { GameState } from "../../shared/model.ts";
import { selectClass } from "../lib/styles.ts";
import { EventRow } from "./events.tsx";
import { Empty, Panel, PanelTitle } from "./ui.tsx";

export function PlayByPlayTab({
  game,
  period,
  onPeriod,
  scoring,
  onScoring,
}: {
  game: GameState;
  period: string;
  onPeriod: (period: string) => void;
  scoring: boolean;
  onScoring: (scoring: boolean) => void;
}) {
  const h = game.data.header;
  const plays = game.data.playbyplay?.plays ?? [];
  const timeline = plays
    .filter((p) => (period === "All periods" || p.period === period) && (!scoring || p.score !== null))
    .slice()
    .reverse();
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
        {timeline.map((p) => (
          <EventRow key={p.id} play={p} homeCode={h?.homeCode} showTeam />
        ))}
        {!timeline.length && <Empty text="No events for this selection yet." />}
      </div>
    </Panel>
  );
}
