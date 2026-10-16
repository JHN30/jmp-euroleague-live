import type { GameState, Play } from "../../shared/model.ts";
import { clockAge, phaseLabels, stamp, startLabel } from "../lib/format.ts";
import { gameStatus, type StatusTone } from "../lib/moments.ts";
import { Dot } from "./ui.tsx";

function Team({ side, code, name }: { side: "home" | "away"; code?: string; name?: string }) {
  const home = side === "home";
  return (
    <div
      className={`flex min-w-0 flex-col items-center gap-2 text-center sm:gap-4 ${home ? "sm:flex-row sm:text-left" : "sm:flex-row-reverse sm:text-right"}`}
    >
      <div
        className={`grid size-12 shrink-0 place-items-center rounded-box border text-sm font-black tracking-wide sm:size-16 sm:text-lg ${home ? "border-primary/40 bg-primary/10 text-primary" : "border-secondary/40 bg-secondary/10 text-secondary"}`}
      >
        {code || (home ? "A" : "B")}
      </div>
      <div className="min-w-0">
        <span className="micro-label">{home ? "Home" : "Away"}</span>
        <h2 className="mt-1 text-sm font-bold leading-tight sm:text-lg">{name || (home ? "Home team" : "Away team")}</h2>
      </div>
    </div>
  );
}

const statusTone: Record<StatusTone, string> = {
  live: "bg-success/15 text-success",
  pause: "bg-warning/15 text-warning",
  end: "bg-base-300 text-base-content/80",
};

export function Scoreboard({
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
  const h = game.data.header;
  const latestValid =
    Object.values(game.sources)
      .map((s) => s.validAt)
      .filter((x): x is string => !!x)
      .sort()
      .at(-1) ?? null;
  const live = game.phase === "in-progress";
  const status = gameStatus(game.phase, h, plays);
  // Before the first data, a game with a known start reads as scheduled, not as a missing feed.
  const waiting = game.phase === "waiting" || game.phase === "pregame";
  const start = waiting ? startLabel(game.schedule, reference) : null;
  const phaseLabel = game.phase === "waiting" && start?.opens ? "Scheduled" : phaseLabels[game.phase];
  return (
    <section className="panel overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-base-300 px-4 py-3 sm:px-5">
        <span
          className={`inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-[0.65rem] font-extrabold uppercase tracking-wider ${live ? "bg-success/15 text-success" : game.phase === "final" ? "bg-base-300 text-base-content/80" : "bg-primary/15 text-primary"}`}
        >
          {live && <Dot tone="live" />}
          {phaseLabel}
        </span>
        <span className="micro-label text-[0.65rem]">
          Round {h?.round || "—"} · Game {game.game}
          {h?.date ? ` · ${h.date}` : ""}
        </span>
      </div>
      <div className="grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-2 px-3 py-6 sm:gap-6 sm:px-6 sm:py-8">
        <Team side="home" code={h?.homeCode} name={h?.home} />
        <div className="text-center" data-testid="score">
          <strong className="block whitespace-nowrap text-4xl font-black leading-none tracking-tight tabular-nums sm:text-6xl">
            {h?.score[0] ?? "—"}
            <span className="px-1.5 text-2xl font-normal text-base-content/40 sm:px-3 sm:text-4xl">:</span>
            {h?.score[1] ?? "—"}
          </strong>
          <div className="mt-3 text-xs font-bold text-primary sm:text-sm">
            {game.phase === "final" ? "FINAL" : h?.period || phaseLabel}
            {h?.clock && game.phase !== "final" ? ` · ${h.clock}` : ""}
          </div>
          {start && (
            <div className="mt-2 text-xs font-semibold text-base-content/80 sm:text-sm" data-testid="starts-at">
              {start.starts}
            </div>
          )}
          {status && (
            <span
              className={`mt-2 inline-block rounded-full px-2.5 py-0.5 text-[0.7rem] font-extrabold uppercase tracking-wider ${statusTone[status.tone]}`}
              title="Derived from the latest play-by-play event. A stoppage shows until the next event arrives, because the feed records no end."
              data-testid="game-status"
            >
              {status.label}
            </span>
          )}
          <small className="mt-1 block text-[0.65rem] text-base-content/60 sm:text-xs">
            {game.mode === "live" ? "Clock as reported" : "Recorded clock"}
            {stale && <span className="text-warning"> · Feed delayed</span>}
          </small>
        </div>
        <Team side="away" code={h?.awayCode} name={h?.away} />
      </div>
      <div className="flex flex-col gap-1 border-t border-base-300 bg-base-200/50 px-4 py-3 text-xs text-base-content/65 sm:flex-row sm:justify-between sm:px-5">
        <span>{h?.venue || start?.opens || "Waiting for the live feed to initialize"}</span>
        {game.mode === "playback" ? (
          <span>
            Recorded at <b className="font-semibold text-base-content">{stamp(game.sourceTime)}</b>
          </span>
        ) : (
          <span>
            Last valid response <b className="font-semibold text-base-content">{stamp(latestValid)}</b>
            {game.mode === "live" ? ` · ${clockAge(latestValid, reference)}` : ""}
          </span>
        )}
      </div>
    </section>
  );
}
