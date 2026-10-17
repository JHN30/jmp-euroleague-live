import { useEffect, useRef, type ReactNode } from "react";
import type { GameState, Play } from "../../shared/model.ts";
import { Evolution, EvolutionLegend } from "./charts.tsx";
import { KeyPlayers } from "./KeyPlayers.tsx";
import { KeyPlays } from "./KeyPlays.tsx";
import { Scoreboard } from "./Scoreboard.tsx";

type Side = "home" | "away";

function DashPanel({ name, className = "", children }: { name: string; className?: string; children: ReactNode }) {
  return (
    <section
      className={`panel flex min-h-0 min-w-0 flex-col overflow-hidden p-4 ${className}`}
      data-testid="dashboard-panel"
      data-panel={name}
    >
      {children}
    </section>
  );
}

/** A team panel: its title and the team it belongs to, then its content, or an honest empty state while it has none. */
function TeamPanel({
  side,
  title,
  code,
  className,
  children,
}: {
  side: Side;
  title: string;
  code?: string;
  className: string;
  children?: ReactNode;
}) {
  const home = side === "home";
  return (
    <DashPanel name={`${side}-${title.toLowerCase().replace(/\W+/g, "-")}`} className={className}>
      <div className="flex items-center justify-between gap-3">
        <h3 className="text-sm font-bold tracking-tight">{title}</h3>
        <span
          className={`rounded-field border px-2 py-0.5 text-[0.65rem] font-extrabold tracking-wide ${home ? "border-primary/40 bg-primary/10 text-primary" : "border-secondary/40 bg-secondary/10 text-secondary"}`}
        >
          {code || (home ? "Home" : "Away")}
        </span>
      </div>
      {children ?? (
        <p className="grid flex-1 place-items-center py-4 text-center text-xs text-base-content/60">Coming soon</p>
      )}
    </DashPanel>
  );
}

/** One team's column, from the layout sketch: key players, key plays, then shooting. */
function TeamColumn({ side, game, plays }: { side: Side; game: GameState; plays: Play[] }) {
  const header = game.data.header;
  const code = side === "home" ? header?.homeCode : header?.awayCode;
  return (
    <div className="flex min-h-0 min-w-0 flex-col gap-4 lg:h-full">
      <TeamPanel side={side} title="Key players" code={code} className="lg:flex-30">
        <KeyPlayers boxscore={game.data.boxscore} side={side} />
      </TeamPanel>
      <TeamPanel side={side} title="Key plays" code={code} className="lg:flex-30">
        <KeyPlays plays={plays} code={code ?? ""} header={header} gameKey={game.key} />
      </TeamPanel>
      <TeamPanel side={side} title="Shooting" code={code} className="lg:flex-40" />
    </div>
  );
}

/**
 * The default view. On desktop the grid is exactly one screen tall and scrolls itself to the top of the window when it
 * opens, so only the panels show; the page header, playback controls, and tabs are a scroll up.
 */
export function DashboardTab({
  game,
  plays,
  reference,
  stale,
}: {
  game: GameState;
  plays: Play[];
  reference: number;
  stale: boolean;
}) {
  const grid = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (window.matchMedia("(min-width: 64rem)").matches) grid.current?.scrollIntoView({ block: "start" });
  }, []);
  return (
    <div
      ref={grid}
      className="grid scroll-mt-3 gap-4 lg:h-[calc(100dvh-1.5rem)] lg:min-h-144 lg:grid-cols-[minmax(0,1fr)_minmax(0,2fr)_minmax(0,1fr)] lg:grid-rows-[minmax(0,1fr)]"
      data-testid="dashboard"
    >
      <div className="order-first flex min-h-0 min-w-0 flex-col gap-4 lg:order-0 lg:col-start-2 lg:row-start-1">
        <div className="min-h-0 lg:flex-48" data-testid="dashboard-header">
          <Scoreboard game={game} plays={plays} reference={reference} stale={stale} fill />
        </div>
        <DashPanel name="score-evolution" className="lg:flex-52">
          <h3 className="mb-3 text-sm font-bold tracking-tight">Score evolution</h3>
          <Evolution game={game} fill />
          <EvolutionLegend game={game} />
        </DashPanel>
      </div>
      <div className="min-h-0 lg:col-start-1 lg:row-start-1">
        <TeamColumn side="home" game={game} plays={plays} />
      </div>
      <div className="min-h-0 lg:col-start-3 lg:row-start-1">
        <TeamColumn side="away" game={game} plays={plays} />
      </div>
    </div>
  );
}
