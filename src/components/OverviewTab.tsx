import type { ReactNode } from "react";
import type { GameState } from "../../shared/model.ts";
import { useFreshIds } from "../fresh.ts";
import type { RevealedPlays } from "../reveal.ts";
import { Compare, Evolution, EvolutionLegend, QuarterTable } from "./charts.tsx";
import { eventRows } from "../lib/events.ts";
import { keyMoments, momentRow } from "../lib/moments.ts";
import { EventRow } from "./events.tsx";
import { Empty, Panel, PanelTitle } from "./ui.tsx";
import { TopPerformers } from "./TopPerformers.tsx";
import { ShotZones } from "./ShotZones.tsx";
import { ShotChart } from "./ShotChart.tsx";

// A labelled group of panels. The heading names the group for navigation by heading.
function Group({ title, className = "", children }: { title: string; className?: string; children: ReactNode }) {
  return (
    <section className="flex min-w-0 flex-col gap-3" aria-label={title} data-testid="overview-group">
      <h3 className="micro-label" data-testid="overview-group-title">
        {title}
      </h3>
      <div className={className}>{children}</div>
    </section>
  );
}

export function OverviewTab({ game, revealed }: { game: GameState; revealed: RevealedPlays }) {
  const h = game.data.header;
  const plays = revealed.plays;
  // Key moments are few and matter at once, so they follow the latest plays, not the gradual reveal.
  const moments = keyMoments(game.data.playbyplay?.plays ?? []);
  const freshMoments = useFreshIds(
    moments.map((m) => m.id),
    game.key,
  );
  return (
    <div className="flex flex-col gap-6 lg:gap-8">
      <Group title="Game flow" className="grid gap-4 lg:grid-cols-[1.25fr_1fr] lg:gap-5">
        <Panel>
          <PanelTitle title="Score evolution" note="Cumulative points by feed minute" />
          <Evolution game={game} />
          <EvolutionLegend game={game} />
        </Panel>
        <Panel>
          <PanelTitle title="Key moments" note="Baskets, period ends, timeouts, fouling out, lead changes" />
          <div data-testid="key-moments">
            {moments
              .slice(-6)
              .reverse()
              .map((m) => (
                <EventRow key={m.id} row={momentRow(m)} header={h} fresh={freshMoments.has(m.id)} />
              ))}
            {!moments.length && <Empty text="No key moments yet." />}
          </div>
        </Panel>
        <Panel>
          <PanelTitle title="Quarter by quarter" note="Reported period totals" />
          <QuarterTable box={game.data.boxscore} />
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
      </Group>
      <div className="grid gap-6 lg:grid-cols-2 lg:gap-5">
        <Group title="Players" className="flex flex-col gap-4">
          <Panel>
            <PanelTitle title="Top performers" note="Team leaders from the box score" />
            <TopPerformers game={game} />
          </Panel>
        </Group>
        <Group title="Team stats" className="flex flex-col gap-4">
          <Panel>
            <PanelTitle title="Team comparison" note="Independent feeds can update at different times" />
            <Compare rows={[...(game.data.comparison ?? []), ...(game.data.shootinggraphic ?? [])]} />
          </Panel>
        </Group>
      </div>
      <Group title="Shooting" className="flex flex-col gap-4 lg:gap-5">
        <ShotZones game={game} />
        <ShotChart game={game} />
      </Group>
    </div>
  );
}
