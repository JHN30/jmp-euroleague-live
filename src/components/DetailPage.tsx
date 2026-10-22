import { useEffect, useRef } from "react";
import type { GameState } from "../../shared/model.ts";
import { useFreshIds } from "../fresh.ts";
import { detailViews, type DetailView } from "../lib/detail.ts";
import { eventRows } from "../lib/events.ts";
import { keyMoments, momentRow } from "../lib/moments.ts";
import { currentPeriod, currentScore, reconcileBox } from "../lib/scoring.ts";
import { focusRing, toggleClass } from "../lib/styles.ts";
import type { RevealedPlays } from "../reveal.ts";
import { Compare, Evolution, EvolutionLegend, QuarterTable } from "./charts.tsx";
import { EventRow } from "./events.tsx";
import { ShotChart } from "./ShotChart.tsx";
import { ShotZones } from "./ShotZones.tsx";
import { TopPerformers } from "./TopPerformers.tsx";
import { Empty, Panel, PanelTitle } from "./ui.tsx";

function GameSummary({ game }: { game: GameState }) {
  return (
    <div className="grid gap-2 lg:grid-cols-2">
      <Panel>
        <PanelTitle title="Quarter by quarter" note="Current period follows the latest reported score" />
        <QuarterTable box={reconcileBox(game.data.boxscore, currentScore(game.data), currentPeriod(game.data))} />
      </Panel>
      <TeamComparison game={game} />
    </div>
  );
}

/** Team statistics side by side from the Comparison and Shooting graphic feeds, for the Game summary detail. */
function TeamComparison({ game }: { game: GameState }) {
  return (
    <Panel>
      <PanelTitle title="Team comparison" note="Independent feeds can update at different times" />
      <Compare rows={[...(game.data.comparison ?? []), ...(game.data.shootinggraphic ?? [])]} />
    </Panel>
  );
}

function ScoreEvolution({ game }: { game: GameState }) {
  return (
    <Panel>
      <PanelTitle title="Score evolution" note="Cumulative points by minute, carried to the latest reported score" />
      <Evolution game={game} animate />
      <EvolutionLegend game={game} />
    </Panel>
  );
}

function Players({ game }: { game: GameState }) {
  return (
    <Panel>
      <PanelTitle title="Top performers" note="Team leaders from the box score" />
      <TopPerformers game={game} />
    </Panel>
  );
}

function Plays({ game, revealed }: { game: GameState; revealed: RevealedPlays }) {
  const h = game.data.header;
  const plays = revealed.plays;
  // Key moments are few and matter at once, so they follow the latest plays, not the gradual reveal.
  const moments = keyMoments(game.data.playbyplay?.plays ?? [], false, game.data.header);
  const freshMoments = useFreshIds(
    moments.map((m) => m.id),
    game.key,
  );
  return (
    <div className="grid gap-2 lg:grid-cols-2">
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

export const shootingViews = ["Zones", "Chart"] as const;
export type ShootingTabView = (typeof shootingViews)[number];

/** Zone heat maps or the shot chart, one at a time behind a switch; also the Shooting tab. */
export function Shooting({
  game,
  view,
  onView,
}: {
  game: GameState;
  view: ShootingTabView;
  onView: (view: ShootingTabView) => void;
}) {
  const controls = (
    <div className="tab-strip tab-level-2 border-b-0" role="group" aria-label="Shooting view" data-testid="shooting-switch">
      {shootingViews.map((v) => (
        <button className={toggleClass} aria-pressed={view === v} key={v} onClick={() => onView(v)}>
          {v}
        </button>
      ))}
    </div>
  );
  return view === "Zones" ? <ShotZones game={game} controls={controls} /> : <ShotChart game={game} controls={controls} />;
}

/**
 * One detail view of the dashboard: a back bar, then the panels that used to sit on the Overview tab. Opening it
 * scrolls the view to the top of the window (the page header and controls are a scroll up) and moves focus to its heading, so keyboard and screen-reader users land on the new page.
 */
export function DetailPage({
  view,
  game,
  revealed,
  onBack,
  shooting,
  onShooting,
}: {
  view: DetailView;
  game: GameState;
  revealed: RevealedPlays;
  onBack: () => void;
  shooting: ShootingTabView;
  onShooting: (view: ShootingTabView) => void;
}) {
  const page = useRef<HTMLDivElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    page.current?.scrollIntoView({ block: "start" });
    heading.current?.focus({ preventScroll: true });
  }, [view]);
  return (
    <div ref={page} className="flex scroll-mt-16 flex-col gap-2" data-testid="detail-page" data-detail={view}>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <button
          type="button"
          onClick={onBack}
          className={`rounded-field border border-base-300 px-3 py-1.5 text-sm font-bold hover:border-primary/60 hover:text-primary ${focusRing}`}
          data-testid="detail-back"
        >
          ← Dashboard
        </button>
        <h2 ref={heading} tabIndex={-1} className="text-xl font-black tracking-tight outline-none" data-testid="detail-title">
          {detailViews[view]}
        </h2>
      </div>
      {view === "game-summary" && <GameSummary game={game} />}
      {view === "score-evolution" && <ScoreEvolution game={game} />}
      {view === "players" && <Players game={game} />}
      {view === "plays" && <Plays game={game} revealed={revealed} />}
      {view === "shooting" && <Shooting game={game} view={shooting} onView={onShooting} />}
    </div>
  );
}
