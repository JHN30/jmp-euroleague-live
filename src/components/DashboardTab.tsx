import { useEffect, useRef, useState, type ReactNode } from "react";
import type { GameState, Play } from "../../shared/model.ts";
import { Evolution, EvolutionLegend } from "./charts.tsx";
import { KeyPlayers } from "./KeyPlayers.tsx";
import { KeyPlays } from "./KeyPlays.tsx";
import { ShootingPanel, type ShootingView } from "./ShootingPanel.tsx";
import { Scoreboard } from "./Scoreboard.tsx";

type Side = "home" | "away";

function DashPanel({ name, className = "", children }: { name: string; className?: string; children: ReactNode }) {
  return (
    <section
      className={`panel flex min-h-0 min-w-0 flex-col overflow-hidden p-3 ${className}`}
      data-testid="dashboard-panel"
      data-panel={name}
    >
      {children}
    </section>
  );
}

/** A team panel: its title and the team it belongs to, then its content. */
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
  children: ReactNode;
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
      {children}
    </DashPanel>
  );
}

/** One team's column, from the layout sketch: key players, key plays, then shooting. */
function TeamColumn({
  side,
  game,
  plays,
  shooting,
  onShooting,
}: {
  side: Side;
  game: GameState;
  plays: Play[];
  shooting: ShootingView;
  onShooting: (view: ShootingView) => void;
}) {
  const header = game.data.header;
  const code = side === "home" ? header?.homeCode : header?.awayCode;
  return (
    <div className="flex min-h-0 min-w-0 flex-col gap-2 lg:h-full">
      <TeamPanel side={side} title="Key players" code={code} className="lg:flex-none">
        <KeyPlayers boxscore={game.data.boxscore} side={side} />
      </TeamPanel>
      <TeamPanel side={side} title="Key plays" code={code} className="lg:min-h-0 lg:flex-1">
        <KeyPlays plays={plays} code={code ?? ""} header={header} gameKey={game.key} />
      </TeamPanel>
      <TeamPanel side={side} title="Shooting" code={code} className="lg:flex-none">
        <ShootingPanel game={game} side={side} view={shooting} onView={onShooting} />
      </TeamPanel>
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
  // Both Shooting panels show the same view; another game starts again from the heat map.
  const [choice, setChoice] = useState<{ key: string; view: ShootingView }>({ key: game.key, view: "zones" });
  const shooting = choice.key === game.key ? choice.view : "zones";
  const setShooting = (view: ShootingView) => setChoice({ key: game.key, view });
  const grid = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (window.matchMedia("(min-width: 64rem)").matches) grid.current?.scrollIntoView({ block: "start" });
  }, []);
  return (
    <div
      ref={grid}
      className="grid scroll-mt-3 gap-2 lg:h-[calc(100dvh-1.5rem)] lg:min-h-168 lg:grid-cols-[minmax(0,1.25fr)_minmax(0,2fr)_minmax(0,1.25fr)] lg:grid-rows-[minmax(0,1fr)]"
      data-testid="dashboard"
    >
      <div className="order-first flex min-h-0 min-w-0 flex-col gap-2 lg:order-0 lg:col-start-2 lg:row-start-1">
        <div className="min-h-0 lg:flex-48" data-testid="dashboard-header">
          <Scoreboard game={game} plays={plays} reference={reference} stale={stale} fill />
        </div>
        <DashPanel name="score-evolution" className="lg:flex-48">
          <h3 className="mb-3 text-sm font-bold tracking-tight">Score evolution</h3>
          <Evolution game={game} fill animate />
          <EvolutionLegend game={game} />
        </DashPanel>
      </div>
      <div className="min-h-0 lg:col-start-1 lg:row-start-1">
        <TeamColumn side="home" game={game} plays={plays} shooting={shooting} onShooting={setShooting} />
      </div>
      <div className="min-h-0 lg:col-start-3 lg:row-start-1">
        <TeamColumn side="away" game={game} plays={plays} shooting={shooting} onShooting={setShooting} />
      </div>
    </div>
  );
}
