import type { GameState } from "../../shared/model.ts";
import type { RevealedPlays } from "../reveal.ts";
import { Compare, Evolution, QuarterTable } from "./charts.tsx";
import { eventRows } from "../lib/events.ts";
import { EventRow } from "./events.tsx";
import { Empty, Panel, PanelTitle } from "./ui.tsx";

export function OverviewTab({ game, revealed }: { game: GameState; revealed: RevealedPlays }) {
  const h = game.data.header;
  const plays = revealed.plays;
  return (
    <div className="grid gap-4 lg:grid-cols-[1.25fr_1fr] lg:gap-5">
      <Panel>
        <PanelTitle title="Score evolution" note="Cumulative points by feed minute" />
        <Evolution game={game} />
        <div className="mt-3 flex justify-center gap-5 text-xs font-semibold text-base-content/70">
          <span className="flex items-center gap-1.5">
            <i className="inline-block h-0.5 w-4 rounded bg-primary" aria-hidden="true" />
            {h?.homeCode || "Home"}
          </span>
          <span className="flex items-center gap-1.5">
            <i className="inline-block h-0.5 w-4 rounded bg-secondary" aria-hidden="true" />
            {h?.awayCode || "Away"}
          </span>
        </div>
      </Panel>
      <Panel>
        <PanelTitle title="Quarter by quarter" note="Reported period totals" />
        <QuarterTable box={game.data.boxscore} />
      </Panel>
      <Panel>
        <PanelTitle title="Team comparison" note="Independent feeds can update at different times" />
        <Compare rows={[...(game.data.comparison ?? []), ...(game.data.shootinggraphic ?? [])]} />
      </Panel>
      <Panel>
        <PanelTitle title="Latest possessions" note={`${plays.length} events recorded`} />
        <div>
          {eventRows(plays)
            .slice(-6)
            .reverse()
            .map((r) => (
              <EventRow key={r.id} row={r} header={h} fresh={r.plays.some((p) => revealed.fresh.has(p.id))} />
            ))}
          {!plays.length && <Empty text="Play-by-play will appear when the feed initializes." />}
        </div>
      </Panel>
    </div>
  );
}
