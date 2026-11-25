import { useState, type ReactNode } from "react";
import type { GameState, Play } from "../../../shared/model.ts";
import { clockAge, phaseLabels, stamp, startLabel } from "../lib/format.ts";
import { displayPeriod, gameStatus } from "../lib/moments.ts";
import { useScoreGains, type Gain } from "../score-gains.ts";
import { periodColumns, periodNumber, periodPlayed } from "../lib/quarters.ts";
import { currentPeriod, currentRun, currentScore, reconcileBox, RUN_POINTS } from "../lib/scoring.ts";
import { crestUrl, sideCodes, teamName } from "../lib/teams.ts";
import { statusTone } from "../lib/styles.ts";
import { Dot } from "./ui.tsx";

/**
 * Points per period for both teams, as small as a table gets: team codes, one number per period, the total, then
 * Header's team fouls and timeouts taken (both for the whole game).
 */
function PeriodScores({
  box,
  home,
  away,
  period,
  header,
}: {
  box: NonNullable<GameState["data"]["boxscore"]>;
  home: string;
  away: string;
  period: string | undefined;
  header: GameState["data"]["header"];
}) {
  // Every regulation period shows from the start; one not played yet reads "–" (the feed reports 0 for it).
  const columns = periodColumns(box);
  const current = periodNumber(period);
  const cell = "px-2 py-0.5 text-center tabular-nums sm:px-3";
  return (
    <table className="mx-auto text-xs" data-testid="period-scores">
      <caption className="sr-only">Points by period</caption>
      <thead>
        <tr className="micro-label text-[0.65rem]">
          <th scope="col" className={cell}>
            <span className="sr-only">Team</span>
          </th>
          {columns.map(({ key, label }) => (
            <th key={key} scope="col" className={cell}>
              {label}
            </th>
          ))}
          <th scope="col" className={cell}>
            TOT
          </th>
          <th scope="col" className={`${cell} border-l border-base-300`} title="Team fouls, whole game">
            FLS
          </th>
          <th scope="col" className={cell} title="Timeouts taken">
            TOUT
          </th>
        </tr>
      </thead>
      <tbody>
        {box.slice(0, 2).map((t, i) => (
          <tr key={i}>
            <th scope="row" className={`${cell} text-left font-extrabold tracking-wide ${i === 0 ? "text-primary" : "text-secondary"}`}>
              {(i === 0 ? home : away) || t.name}
            </th>
            {columns.map(({ key, n }) => (
              <td key={key} className={cell}>
                {periodPlayed(box, key, n, current) ? (t.quarters[key] ?? "–") : <span className="text-base-content/60">–</span>}
              </td>
            ))}
            <td className={`${cell} font-extrabold`} data-testid="period-total">
              {t.totals.points}
            </td>
            <td className={`${cell} border-l border-base-300`} data-testid="team-fouls">
              {header?.fouls[i] ?? "–"}
            </td>
            <td className={cell} data-testid="timeouts-taken">
              {header?.timeouts[i] ?? "–"}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/**
 * `compact` keeps the dashboard header within its grid slot on desktop: there the badge sits above the name at every
 * width (beside it, it would narrow the name's column), and the name is title case (narrower than the feed's capitals),
 * small, at most three lines, and broken only between words, so the longest club names stay whole inside their slot.
 */
function Team({
  side,
  code,
  name,
  crest,
  compact,
}: {
  side: "home" | "away";
  code?: string;
  name?: string;
  crest?: string | null;
  compact: boolean;
}) {
  const home = side === "home";
  // The crest that failed to load; a different URL shows again, a failed one falls back to the code badge.
  const [failed, setFailed] = useState<string | null>(null);
  const showCrest = !!crest && failed !== crest;
  const shown = name || (home ? "Home team" : "Away team");
  return (
    <div
      className={`flex min-w-0 flex-col items-center gap-2 text-center sm:gap-4 ${home ? "sm:flex-row sm:text-left" : "sm:flex-row-reverse sm:text-right"} ${compact ? "lg:flex-col lg:gap-1 lg:text-center" : ""}`}
    >
      {/* A real crest sits straight on the card; the placeholder badge keeps its team-coloured frame. */}
      <div
        className={`grid size-12 shrink-0 place-items-center rounded-box text-sm font-extrabold tracking-wide sm:size-16 sm:text-lg ${compact ? "lg:size-10 lg:text-sm 2xl:size-14 2xl:text-base" : ""} ${showCrest ? "" : home ? "border border-primary/40 bg-primary/10 text-primary" : "border border-secondary/40 bg-secondary/10 text-secondary"}`}
        data-testid="team-badge"
      >
        {showCrest ? (
          <img
            src={crest}
            alt=""
            referrerPolicy="no-referrer"
            className="size-full object-contain p-1"
            data-testid="team-crest"
            onError={() => setFailed(crest)}
          />
        ) : (
          code || (home ? "A" : "B")
        )}
      </div>
      <div className="min-w-0">
        <span className="micro-label">{home ? "Home" : "Away"}</span>
        <h2
          className={`mt-1 text-sm font-bold leading-tight sm:text-lg ${compact ? "uppercase lg:line-clamp-3 lg:text-xs lg:normal-case xl:text-sm lg:text-balance lg:break-words" : ""}`}
          title={compact ? shown : undefined}
          data-testid={compact ? "team-name" : undefined}
        >
          {compact ? teamName(shown) : shown}
        </h2>
      </div>
    </div>
  );
}

const modeLabels: Record<GameState["mode"], string> = { live: "Live", playback: "Playback" };

/** One team's score, with its +1/+2/+3 badge drawn beneath by `.score-gain::after` (outside the text content). */
function TeamScore({ value, gain, side }: { value?: number; gain: Gain | null; side: "home" | "away" }) {
  return (
    <span
      key={gain?.seq ?? 0}
      className={`score-gain ${side === "home" ? "[--gain-color:var(--color-primary)]" : "[--gain-color:var(--color-secondary)]"}`}
      data-gain={gain ? `+${gain.points}` : undefined}
      data-testid={gain ? "score-gain" : undefined}
    >
      {value ?? "—"}
    </span>
  );
}

/** `fill` is the dashboard's header: it fills its grid slot and stays compact enough to fit it. */
export function Scoreboard({
  game,
  plays,
  reference,
  stale,
  fill = false,
  action,
}: {
  game: GameState;
  plays: Play[];
  reference: number;
  stale: boolean;
  fill?: boolean;
  /** Shown at the right of the top bar (the dashboard's Details button). */
  action?: ReactNode;
}) {
  const h = game.data.header;
  const score = currentScore(game.data);
  const [homeGain, awayGain] = useScoreGains(score, game.key);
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
  // Before Header has data, the season schedule names the teams, round, and venue.
  const planned = game.schedule;
  const codes = h ? sideCodes(h) : planned?.tvCodes;
  const names = h ? [h.home, h.away] : planned?.names;
  const phaseLabel = game.phase === "waiting" && start?.opens ? "Scheduled" : phaseLabels[game.phase];
  // During play the status chip already says what is happening, so the badge says whether this is live or a recording.
  const badgeLabel = live ? modeLabels[game.mode] : phaseLabel;
  const onAir = live && game.mode === "live";
  const latestRun = live ? currentRun(plays) : null;
  const run = latestRun && latestRun.points >= RUN_POINTS ? latestRun : null;
  const clockNote = stale && (
    <small className="block text-xs text-warning">Feed delayed</small>
  );
  const statusChip = status && (
    <span
      className={`inline-block rounded-full px-2.5 py-0.5 text-[0.7rem] font-extrabold uppercase tracking-wider ${statusTone[status.tone]} ${fill ? "lg:whitespace-nowrap lg:px-2 lg:text-[0.65rem] 2xl:px-2.5 2xl:text-[0.7rem]" : "mt-2"}`}
      title="Derived from the latest play-by-play event. A stoppage shows until the next event arrives, because the feed records no end."
      data-testid="game-status"
    >
      {status.label}
    </span>
  );
  return (
    <section className={`panel overflow-hidden ${fill ? "flex h-full flex-col" : ""}`}>
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-base-300 px-4 py-3 sm:px-5">
        <span
          className={`inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-[0.65rem] font-extrabold uppercase tracking-wider ${onAir ? "bg-success/15 text-success" : game.phase === "final" ? "bg-base-300 text-base-content/80" : "bg-primary/15 text-primary"}`}
        >
          {onAir && <Dot tone="live" />}
          {badgeLabel}
        </span>
        <span className="flex items-center gap-3">
          <span className="micro-label text-[0.65rem]">
            Round {h?.round || planned?.round || "—"} · Game {game.game}
            {h?.date ? ` · ${h.date}` : ""}
          </span>
          {action}
        </span>
      </div>
      <div
        className={`grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-2 px-3 py-6 sm:gap-6 sm:px-6 sm:py-8 ${fill ? "min-h-0 flex-1 lg:grid-cols-[minmax(5.5rem,1fr)_minmax(0,auto)_minmax(5.5rem,1fr)] lg:gap-4 lg:py-1 2xl:py-2" : ""}`}
      >
        <Team side="home" code={codes?.[0]} name={names?.[0]} crest={crestUrl(game.schedule, 0)} compact={fill} />
        <div className="text-center" data-testid="score">
          <strong
            className={`block whitespace-nowrap stat-value text-4xl leading-none tracking-tight sm:text-6xl ${fill ? "lg:text-5xl 2xl:text-6xl" : ""}`}
          >
            <TeamScore value={score?.[0]} gain={homeGain} side="home" />
            <span className="px-1.5 text-2xl font-normal text-base-content/40 sm:px-3 sm:text-4xl">:</span>
            <TeamScore value={score?.[1]} gain={awayGain} side="away" />
          </strong>
          {/* On the dashboard the clock and status share one row, so the header fits short screens. */}
          <div
            className={`text-xs font-bold text-primary sm:text-sm ${fill ? "mt-7 flex flex-wrap items-center justify-center gap-x-2 gap-y-1 lg:mt-6 2xl:mt-7" : "mt-3"}`}
          >
            {/* At the final whistle the status chip alone says Final. */}
            {game.phase !== "final" && (
              <span>
                {displayPeriod(h, plays) || phaseLabel}
                {h?.clock ? ` · ${h.clock}` : ""}
              </span>
            )}
            {fill && statusChip}
          </div>
          {/* Below the clock line, since the gap under the score is where the +2 badge rises. Its line is kept without a
              run, so nothing moves when one starts or ends. Before tip-off, when no run can show, the start time takes
              this line: the dashboard's score area has a fixed height, and in pregame the period table sits right below. */}
          {fill &&
            (start ? (
              <p
                className="mt-1 h-4 truncate text-xs font-semibold leading-4 text-base-content/80"
                title={start.starts}
                data-testid="starts-at"
              >
                {start.starts}
                {!h && planned?.venue ? ` · ${planned.venue}` : ""}
              </p>
            ) : (
              <p
                className={`mt-1 h-4 text-[0.7rem] font-extrabold uppercase leading-4 tracking-wider ${run?.side ? "text-secondary" : "text-primary"}`}
                data-testid="run-line"
              >
                {run && `${codes?.[run.side] ?? (run.side ? "Away" : "Home")} ${run.points}–0 run`}
              </p>
            ))}
          {start && !fill && (
            <div className="mt-2 text-xs font-semibold text-base-content/80 sm:text-sm" data-testid="starts-at">
              {start.starts}
              {!h && planned?.venue ? ` · ${planned.venue}` : ""}
            </div>
          )}
          {!fill && statusChip}
          {!fill && clockNote}
        </div>
        <Team side="away" code={codes?.[1]} name={names?.[1]} crest={crestUrl(game.schedule, 1)} compact={fill} />
      </div>
      {fill && !!game.data.boxscore?.length && (
        <div className="overflow-x-auto border-t border-base-300 px-3 py-2">
          {/* Points go to Play-by-Play's current period (a new period's first basket, F-08); which columns count as
              played follows the clock line, so a break does not show the next period as played. */}
          <PeriodScores
            box={reconcileBox(game.data.boxscore, score, currentPeriod(game.data))!}
            home={h ? sideCodes(h)[0] : ""}
            away={h ? sideCodes(h)[1] : ""}
            period={displayPeriod(h, plays)}
            header={h}
          />
        </div>
      )}
      <div
        className={`flex flex-col gap-1 border-t border-base-300 bg-base-200/50 px-4 py-3 text-xs text-base-content/65 sm:flex-row sm:justify-between sm:px-5 ${fill ? "sm:items-center lg:py-2" : ""}`}
      >
        <span>{h?.venue || start?.opens || "Waiting for the live feed to initialize"}</span>
        {fill && clockNote}
        {game.mode === "live" && (
          <span>
            Last valid response <b className="font-semibold text-base-content">{stamp(latestValid)}</b>
            {` \u00b7 ${clockAge(latestValid, reference)}`}
          </span>
        )}
      </div>
    </section>
  );
}
