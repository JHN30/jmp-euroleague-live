import { useEffect, useRef, useState, type ReactNode } from "react";
import type { GameState, Play } from "../../../shared/model.ts";
import { Evolution, EvolutionLegend } from "./charts.tsx";
import { KeyPlayers, Leaders } from "./KeyPlayers.tsx";
import { KeyPlayFeed, KeyPlays } from "./KeyPlays.tsx";
import { tvCode } from "../lib/teams.ts";
import { ShootingPanel, type ShootingView } from "./ShootingPanel.tsx";
import { Scoreboard } from "./Scoreboard.tsx";
import { DetailsButton } from "./ui.tsx";
import type { DetailView } from "../lib/detail.ts";
import { lagNotes } from "../lib/lag.ts";
import { snapDelta } from "../lib/snap.ts";
import { useMediaQuery } from "../media.ts";

// How long the dashboard takes to glide back into place.
const GLIDE_MS = 250;

type Side = "home" | "away";
type Open = (view: DetailView, from: string) => void;
const SIDES = ["home", "away"] as const;

/** A choice that holds for one game: another game starts again from `initial`. */
function useGameChoice<T>(gameKey: string, initial: T) {
  const [choice, setChoice] = useState({ key: gameKey, value: initial });
  const value = choice.key === gameKey ? choice.value : initial;
  return [value, (next: T) => setChoice({ key: gameKey, value: next })] as const;
}

/** Chip buttons with one pressed. Transparent padding makes each a 40 px tap target without moving the row. */
function Chips<T extends string>({
  label,
  options,
  value,
  onChange,
  testid,
  className = "",
  children,
}: {
  label: string;
  options: { value: T; label: string }[];
  value: T;
  onChange: (value: T) => void;
  testid?: string;
  className?: string;
  /** Text before the chips. */
  children?: ReactNode;
}) {
  return (
    <div role="group" aria-label={label} data-testid={testid} className={`flex items-center gap-2 ${className}`}>
      {children}
      {options.map((o) => (
        <button key={o.value} type="button" aria-pressed={value === o.value} onClick={() => onChange(o.value)} className="-my-[7px] min-w-10 py-[7px]">
          <span className={`block rounded-field border px-2 py-1 ${value === o.value ? "border-primary text-primary" : "border-base-300"}`}>{o.label}</span>
        </button>
      ))}
    </div>
  );
}

const shootingViews: { value: ShootingView; label: string }[] = [
  { value: "zones", label: "Zones" },
  { value: "shots", label: "Shots" },
];

/** Shown while some feed is behind. Which one is a developer detail (Source health); fans only learn that figures are settling. */
function CatchingUp() {
  return (
    <div className="group relative" data-testid="catching-up">
      <button type="button" className="-my-3 py-3 text-warning" aria-label="Catching up: some stats are still updating">Catching up</button>
      <div role="tooltip" className="absolute right-0 bottom-full z-20 hidden w-64 max-w-[80vw] rounded-field border border-base-300 bg-base-100 p-3 text-xs shadow-lg group-hover:block group-focus-within:block">
        <p>Some stats are still updating</p>
      </div>
    </div>
  );
}

function EvolutionPanel({ game, onOpen }: { game: GameState; onOpen: Open }) {
  return (
    <DashPanel name="score-evolution" className="lg:flex-48">
      <div className="mb-3 flex items-center justify-between gap-3">
        <h3 className="text-sm font-bold tracking-tight">Score evolution</h3>
        <DetailsButton view="score-evolution" from="score-evolution" onOpen={onOpen} />
      </div>
      <Evolution game={game} fill animate />
      <EvolutionLegend game={game} />
    </DashPanel>
  );
}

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

function TeamPanel({
  side,
  title,
  view,
  onOpen,
  code,
  className,
  children,
}: {
  side: Side;
  title: string;
  view: DetailView;
  onOpen: Open;
  code?: string;
  className: string;
  children: ReactNode;
}) {
  const home = side === "home";
  const name = `${side}-${title.toLowerCase().replace(/\W+/g, "-")}`;
  return (
    <DashPanel name={name} className={className}>
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
        <h3 className="text-sm font-bold tracking-tight">{title}</h3>
        <span className="ml-auto flex items-center gap-2">
          <DetailsButton view={view} from={name} onOpen={onOpen} team={code || (home ? "Home" : "Away")} />
        </span>
      </div>
      {children}
    </DashPanel>
  );
}

/**
 * One team's column, from the layout sketch: key players, key plays, then shooting. On a desktop key plays keeps room
 * for three whole rows (padding, title, and 3 × 48 px); the shooting court gives way first.
 */
function TeamColumn({
  side,
  game,
  plays,
  shooting,
  onShooting,
  onOpen,
}: {
  side: Side;
  game: GameState;
  plays: Play[];
  shooting: ShootingView;
  onShooting: (view: ShootingView) => void;
  onOpen: Open;
}) {
  const header = game.data.header;
  // The club code matches plays and shots; the TV code is what the panels show.
  const code = side === "home" ? header?.homeCode : header?.awayCode;
  const label = code && tvCode(header, code);
  const i = side === "home" ? 0 : 1;
  return (
    <div className="flex min-h-0 min-w-0 flex-col gap-2 lg:h-full">
      {/* The scoreboard between the columns shows which team is which; the heading labels the column for screen readers. */}
      <h2 className="sr-only" data-testid="team-column-heading">
        {label || game.schedule?.tvCodes?.[i] || (side === "home" ? "Home" : "Away")}
      </h2>
      <TeamPanel side={side} title="Key players" view="players" onOpen={onOpen} code={label} className="lg:flex-none">
        <KeyPlayers boxscore={game.data.boxscore} side={side} />
      </TeamPanel>
      <TeamPanel
        side={side}
        title="Key plays"
        view="plays"
        onOpen={onOpen}
        code={label}
        className="lg:min-h-49 lg:flex-1"
      >
        <KeyPlays plays={plays} code={code ?? ""} header={header} gameKey={game.key} />
      </TeamPanel>
      <TeamPanel
        side={side}
        title="Shooting"
        view="shooting"
        onOpen={onOpen}
        code={label}
        className="lg:flex-initial"
      >
        <ShootingPanel game={game} side={side} view={shooting} onView={onShooting} />
      </TeamPanel>
    </div>
  );
}

/** A phone or tablet card: its title and Details button, then its content. */
function TopicPanel({ name, title, view, onOpen, children }: { name: string; title: string; view: DetailView; onOpen: Open; children: ReactNode }) {
  return (
    <DashPanel name={name}>
      <div className="flex items-center justify-between gap-3">
        <h3 className="text-sm font-bold tracking-tight">{title}</h3>
        <DetailsButton view={view} from={name} onOpen={onOpen} />
      </div>
      {children}
    </DashPanel>
  );
}

/**
 * Below a desktop, one card per topic with both teams in it, so the teams compare without scrolling between them:
 * leaders, key plays, shooting, then score evolution. On a phone Shooting shows one court with a team switch; from
 * 640 px both courts sit side by side.
 */
function TopicCards({
  game,
  plays,
  shooting,
  onShooting,
  onOpen,
}: {
  game: GameState;
  plays: Play[];
  shooting: ShootingView;
  onShooting: (view: ShootingView) => void;
  onOpen: Open;
}) {
  const [from, setFrom] = useGameChoice<"all" | Side>(game.key, "all");
  const [court, setCourt] = useGameChoice<Side>(game.key, "home");
  const header = game.data.header;
  // The club code matches plays and shots; the TV code is what the cards show.
  const codes = [header?.homeCode ?? "", header?.awayCode ?? ""];
  const labels = SIDES.map((side, i) => (codes[i] && tvCode(header, codes[i])) || game.schedule?.tvCodes?.[i] || (side === "home" ? "Home" : "Away")) as [string, string];
  const sideOptions = SIDES.map((side, i) => ({ value: side, label: labels[i] }));
  return (
    <>
      <TopicPanel name="leaders" title="Leaders" view="players" onOpen={onOpen}>
        <Leaders boxscore={game.data.boxscore} codes={labels} />
      </TopicPanel>
      <TopicPanel name="key-plays" title="Key plays" view="plays" onOpen={onOpen}>
        <Chips
          label="Key plays from"
          options={[{ value: "all", label: "All" }, ...sideOptions]}
          value={from}
          onChange={setFrom}
          testid="key-plays-filter"
          className="mt-2 text-xs"
        />
        <KeyPlayFeed
          plays={plays}
          codes={from === "all" ? codes : [codes[from === "home" ? 0 : 1]]}
          header={header}
          gameKey={game.key}
        />
      </TopicPanel>
      <TopicPanel name="shooting" title="Shooting" view="shooting" onOpen={onOpen}>
        <div className="mt-2 flex flex-wrap items-center justify-between gap-x-4 gap-y-2 text-xs">
          <Chips label="Shooting team" options={sideOptions} value={court} onChange={setCourt} testid="shooting-team" className="sm:hidden" />
          <Chips label="Shooting view for both teams" options={shootingViews} value={shooting} onChange={onShooting} testid="dashboard-shooting-switch" />
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          {SIDES.map((side, i) => (
            <div key={side} className={side === court ? "" : "hidden sm:block"} data-testid="shooting-side" data-side={side}>
              {/* On a phone the team switch names the court; side by side, each court is labelled. */}
              <h4 className={`mt-2 hidden text-xs font-extrabold tracking-wide sm:block ${i === 0 ? "text-primary" : "text-secondary"}`}>{labels[i]}</h4>
              <ShootingPanel game={game} side={side} view={shooting} onView={onShooting} />
            </div>
          ))}
        </div>
      </TopicPanel>
      <EvolutionPanel game={game} onOpen={onOpen} />
    </>
  );
}

/**
 * The default view. On desktop the grid is exactly one screen tall and scrolls itself to the top of the window when it
 * opens, so only the panels show; the page header, playback controls, and tabs are a scroll up. A scroll that stops
 * with the grid nearly in place settles it back.
 */
export function DashboardTab({
  game,
  plays,
  reference,
  stale,
  onOpen,
  restoreFocus,
  onScoreboardOut,
}: {
  game: GameState;
  plays: Play[];
  reference: number;
  stale: boolean;
  onOpen: Open;
  /** The panel whose Details button opened the view just closed; it gets focus back. */
  restoreFocus: string | null;
  /** Below a desktop: whether the scoreboard has scrolled away under the sticky page header. */
  onScoreboardOut: (out: boolean) => void;
}) {
  // Both Shooting panels show the same view; another game starts again from the heat map.
  const [shooting, setShooting] = useGameChoice<ShootingView>(game.key, "zones");
  const lag = lagNotes(game.data);
  const desktop = useMediaQuery("(min-width: 64rem)");
  const board = useRef<HTMLDivElement>(null);
  // Below a desktop the page header is sticky: the scoreboard is out once it is wholly above the header's bottom edge
  // (the mini score sits below the header, so the header's height does not change). On a desktop the header scrolls
  // away with the page, so it never is.
  useEffect(() => {
    const el = board.current;
    if (desktop || !el) return;
    const top = document.querySelector("header")?.offsetHeight ?? 0;
    const observer = new IntersectionObserver(
      ([entry]) => onScoreboardOut(!entry.isIntersecting && entry.boundingClientRect.top < top),
      { rootMargin: `-${top}px 0px 0px 0px` },
    );
    observer.observe(el);
    return () => {
      observer.disconnect();
      onScoreboardOut(false);
    };
  }, [desktop, onScoreboardOut]);
  const grid = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (window.matchMedia("(min-width: 64rem)").matches) grid.current?.scrollIntoView({ block: "start" });
    // Only when the dashboard opens: later renders must not steal focus.
    if (restoreFocus)
      grid.current
        ?.querySelector<HTMLElement>(`[data-testid=detail-open][data-from="${CSS.escape(restoreFocus)}"]`)
        ?.focus({ preventScroll: true });
  // oxlint-disable-next-line react-hooks/exhaustive-deps -- runs once when the dashboard opens; later renders must not move focus
  }, []);
  // On a desktop, a scroll that stops with at least 90% of the dashboard in view settles it back into place with a short
  // glide. Chrome cancels a smooth scrollBy that starts as a wheel scroll ends, so the glide is drawn here in instant
  // steps; its own scroll ends are ignored, and a wheel, touch, or key during it hands control back to the viewer.
  // Browsers without scrollend use a 150 ms scroll pause instead.
  useEffect(() => {
    const desktop = window.matchMedia("(min-width: 64rem)"),
      reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
    let frame = 0,
      pause = 0;
    const stop = () => {
      cancelAnimationFrame(frame);
      frame = 0;
    };
    const glide = (delta: number) => {
      const from = window.scrollY,
        started = performance.now();
      const step = (now: number) => {
        const t = Math.min(1, (now - started) / GLIDE_MS);
        window.scrollTo({ top: from + delta * (1 - (1 - t) ** 3), behavior: "instant" });
        frame = t < 1 ? requestAnimationFrame(step) : 0;
      };
      frame = requestAnimationFrame(step);
    };
    const settle = () => {
      if (frame) return;
      const box = grid.current?.getBoundingClientRect();
      const delta = box && desktop.matches ? snapDelta(box.top, box.height, window.innerHeight) : null;
      if (delta === null) return;
      if (reduced.matches) window.scrollBy({ top: delta, behavior: "instant" });
      else glide(delta);
    };
    const onScroll = () => {
      clearTimeout(pause);
      pause = window.setTimeout(settle, 150);
    };
    // The handler property is null where scrollend is supported and undefined where it is not.
    const ending = window.onscrollend !== undefined ? (["scrollend", settle] as const) : (["scroll", onScroll] as const);
    const interrupts = ["wheel", "touchstart", "keydown"] as const;
    window.addEventListener(ending[0], ending[1], { passive: true });
    for (const name of interrupts) window.addEventListener(name, stop, { passive: true });
    return () => {
      stop();
      clearTimeout(pause);
      window.removeEventListener(ending[0], ending[1]);
      for (const name of interrupts) window.removeEventListener(name, stop);
    };
  }, []);
  const header = (
    <div ref={board} className="min-h-0 lg:flex-48" data-testid="dashboard-header">
      <Scoreboard
        game={game}
        plays={plays}
        reference={reference}
        stale={stale}
        fill
        action={<DetailsButton view="game-summary" from="header" onOpen={onOpen} />}
      />
    </div>
  );
  if (!desktop)
    return (
      <div ref={grid} className="flex scroll-mt-3 flex-col gap-2" data-testid="dashboard" data-layout="cards">
        {header}
        {lag.length > 0 && (
          <div className="flex justify-end px-2 text-xs">
            <CatchingUp />
          </div>
        )}
        <TopicCards game={game} plays={plays} shooting={shooting} onShooting={setShooting} onOpen={onOpen} />
      </div>
    );
  return (
    <div
      ref={grid}
      className="grid scroll-mt-3 gap-2 lg:h-[calc(100dvh-1.5rem)] lg:min-h-168 lg:grid-cols-[minmax(0,1.25fr)_minmax(0,2fr)_minmax(0,1.25fr)] lg:grid-rows-[minmax(0,1fr)]"
      data-testid="dashboard"
    >
      <div className="order-first flex min-h-0 min-w-0 flex-col gap-2 lg:order-0 lg:col-start-2 lg:row-start-1">
        {header}
        <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 px-2 text-xs text-base-content/70">
          <Chips label="Shooting view for both teams" options={shootingViews} value={shooting} onChange={setShooting} testid="dashboard-shooting-switch">
            <span>Both courts</span>
          </Chips>
          {lag.length > 0 && <CatchingUp />}
        </div>
        <EvolutionPanel game={game} onOpen={onOpen} />
      </div>
      <div className="min-h-0 lg:col-start-1 lg:row-start-1">
        <TeamColumn side="home" game={game} plays={plays} shooting={shooting} onShooting={setShooting} onOpen={onOpen} />
      </div>
      <div className="min-h-0 lg:col-start-3 lg:row-start-1">
        <TeamColumn side="away" game={game} plays={plays} shooting={shooting} onShooting={setShooting} onOpen={onOpen} />
      </div>
    </div>
  );
}
