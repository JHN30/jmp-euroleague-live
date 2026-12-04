import { useState, type ReactNode } from "react";
import type { GameState, Play } from "../../../shared/model.ts";
import { phaseLabels, startLabel } from "../lib/format.ts";
import { displayPeriod, gameStatus } from "../lib/moments.ts";
import { useScoreGains, type Gain } from "../score-gains.ts";
import { PENALTY_FOULS, periodColumns, periodFouls, periodNumber, periodPlayed, timeoutLimit, timeoutsLeft } from "../lib/quarters.ts";
import { currentPeriod, currentRun, currentScore, reconcileBox, RUN_POINTS } from "../lib/scoring.ts";
import { crestUrl, shortName, sideCodes, teamName } from "../lib/teams.ts";
import { focusRing, SCOREBOARD_ID, statusTone } from "../lib/styles.ts";
import { Dot } from "./ui.tsx";

/**
 * Points per period for both teams, as small as a table gets: team codes, one number per period, the total, then each
 * team's fouls this quarter (overtimes count with Q4; from the 4th the team is in the penalty) and timeouts left, both
 * from play-by-play.
 */
function PeriodScores({
  box,
  home,
  away,
  period,
  header,
  plays,
}: {
  box: NonNullable<GameState["data"]["boxscore"]>;
  home: string;
  away: string;
  period: string | undefined;
  header: GameState["data"]["header"];
  plays: Play[];
}) {
  const codes: [string, string] = [header?.homeCode ?? "", header?.awayCode ?? ""];
  const known = !!header && plays.length > 0;
  const fouls = known ? periodFouls(plays, codes, period) : null;
  const timeouts = known ? timeoutsLeft(plays, codes, period, header.clock) : null;
  const limit = timeoutLimit(period);
  // Every regulation period shows from the start; one not played yet reads "–" (the feed reports 0 for it). An overtime
  // shows only once it is played, so the table never carries an empty OT column and fits a phone without scrolling.
  const current = periodNumber(period);
  const columns = periodColumns(box).filter(({ key, n }) => n <= 4 || periodPlayed(box, key, n, current));
  const cell = "px-1 py-0.5 text-center tabular-nums min-[400px]:px-1.5 sm:px-3";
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
          <th scope="col" className={`${cell} border-l border-base-300`} title="Team fouls this quarter">
            FLS
          </th>
          <th scope="col" className={cell} title="Timeouts left, of the half's or overtime's limit">
            TOUT
          </th>
        </tr>
      </thead>
      <tbody>
        {box.slice(0, 2).map((t, i) => (
          <tr key={i}>
            <th scope="row" className={`${cell} text-left font-extrabold tracking-wide ${i === 0 ? "text-primary" : "text-secondary"}`}>
              {/* Before Header or the schedule name the codes, a short label: a full name would not fit. */}
              {(i === 0 ? home : away) || (i === 0 ? "Home" : "Away")}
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
              {!fouls ? (
                "–"
              ) : fouls[i] >= PENALTY_FOULS ? (
                // A pill, not only a colour, marks the penalty.
                <span
                  className="rounded-full bg-warning/20 px-1.5 font-bold text-warning"
                  title="In the penalty: every further foul gives free throws"
                  data-testid="penalty"
                >
                  {fouls[i]}
                  <span className="sr-only"> (in the penalty: every further foul gives free throws)</span>
                </span>
              ) : (
                fouls[i]
              )}
            </td>
            <td className={cell} data-testid="timeouts-left">
              {timeouts ? `${timeouts[i]}/${limit}` : "–"}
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
  short,
  crest,
  compact,
}: {
  side: "home" | "away";
  code?: string;
  name?: string;
  /** The clubs list's abbreviated name, shown from 640 px. */
  short: string | null;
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
          {/* The TV code always fits a phone; wider screens get the abbreviated name, or the full one without the clubs list. */}
          <span className="sm:hidden" data-testid="name-code">
            {code || (home ? "Home" : "Away")}
          </span>
          <span className="hidden sm:inline" data-testid="name-full">
            {short ?? (compact ? teamName(shown) : shown)}
          </span>
        </h2>
      </div>
    </div>
  );
}

const modeLabels: Record<GameState["mode"], string> = { live: "Live", playback: "Playback" };
/**
 * The pinned score below the page header on phones and tablets, shown on every tab once the scoreboard has scrolled
 * away: codes, score, and the period and clock, plus `latest` (the newest play) as a second line when given. A tap
 * brings the scoreboard back and focuses its Details button on the dashboard, else the scoreboard itself (this row then
 * goes away).
 */
export function MiniScore({ game, plays, latest = null }: { game: GameState; plays: Play[]; latest?: string | null }) {
  const h = game.data.header;
  const score = currentScore(game.data, game.phase);
  const codes = h ? sideCodes(h) : game.schedule?.tvCodes;
  const when = game.phase === "final" ? "Final" : [displayPeriod(h, plays), h?.clock].filter(Boolean).join(" · ");
  const back = () => {
    const board = document.getElementById(SCOREBOARD_ID);
    board?.scrollIntoView({ block: "start" });
    (board?.querySelector<HTMLElement>("[data-testid=detail-open]") ?? board)?.focus({ preventScroll: true });
  };
  return (
    <button
      type="button"
      onClick={back}
      className={`flex min-h-10 w-full flex-col items-center justify-center px-3 py-1 ${focusRing}`}
      aria-label={`Back to the scoreboard: ${codes?.[0] ?? "Home"} ${score?.[0] ?? "-"}, ${codes?.[1] ?? "Away"} ${score?.[1] ?? "-"}${when ? `, ${when}` : ""}${latest ? `. Latest: ${latest}` : ""}`}
      data-testid="mini-score"
    >
      <span className="flex items-center gap-2 text-sm font-extrabold tracking-wide">
        <span className="text-primary">{codes?.[0] ?? "Home"}</span>
        <span className="stat-value text-lg leading-none tabular-nums">
          {score?.[0] ?? "-"}–{score?.[1] ?? "-"}
        </span>
        <span className="text-secondary">{codes?.[1] ?? "Away"}</span>
        {when && <span className="text-xs font-bold tracking-normal text-base-content/70">· {when}</span>}
      </span>
      {latest && (
        <span className="w-full truncate text-center text-xs font-semibold text-base-content/70" data-testid="mini-latest">
          {latest}
        </span>
      )}
    </button>
  );
}

/** One team's score, with its +1/+2/+3 badge drawn beneath by `.score-gain::after` (outside the text content). */
function TeamScore({ value, gain, side }: { value?: number; gain: Gain | null; side: "home" | "away" }) {
  return (
    <span
      key={gain?.seq ?? 0}
      className={`score-gain ${side === "home" ? "[--gain-color:var(--color-primary)]" : "[--gain-color:var(--color-secondary)]"}`}
      data-gain={gain ? `+${gain.points}` : undefined}
      data-testid={gain ? "score-gain" : undefined}
    >
      {value ?? "-"}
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
  const score = currentScore(game.data, game.phase);
  const [homeGain, awayGain] = useScoreGains(score, game.key);
  const live = game.phase === "in-progress";
  const status = gameStatus(game.phase, h, plays);
  // Before the first data, a game with a known start reads as scheduled, not as a missing feed.
  const waiting = game.phase === "waiting" || game.phase === "pregame";
  const start = waiting ? startLabel(game.schedule) : null;
  // Before Header has data, the season schedule names the teams, round, and venue.
  const planned = game.schedule;
  const codes = h ? sideCodes(h) : planned?.tvCodes;
  // Before Header, the schedule's names, else the box score's (playback has no schedule).
  const box = game.data.boxscore;
  const names = h ? [h.home, h.away] : (planned?.names ?? (box?.length ? [box[0]?.name, box[1]?.name] : undefined));
  // Until collection opens (5 minutes before the start) a game with a known start is simply scheduled.
  const scheduled = game.phase === "waiting" && !!planned && reference < Date.parse(planned.opensAt);
  const phaseLabel = scheduled ? "Scheduled" : phaseLabels[game.phase];
  // During play the status chip already says what is happening, so the badge says whether this is live or a recording.
  const badgeLabel = live ? modeLabels[game.mode] : phaseLabel;
  const onAir = live && game.mode === "live";
  const latestRun = live ? currentRun(plays) : null;
  const run = latestRun && latestRun.points >= RUN_POINTS ? latestRun : null;
  const clockNote = stale && (
    <small className="block text-xs text-warning">Data delayed</small>
  );
  const statusChip = status && (
    <span
      className={`inline-block rounded-full px-2.5 py-0.5 text-[0.7rem] font-extrabold uppercase tracking-wider ${statusTone[status.tone]} ${fill ? "lg:whitespace-nowrap lg:px-2 lg:text-[0.65rem] 2xl:px-2.5 2xl:text-[0.7rem]" : "mt-2"}`}
      data-testid="game-status"
    >
      {status.label}
    </span>
  );
  return (
    <section
      id={SCOREBOARD_ID}
      tabIndex={-1}
      data-testid="scoreboard"
      data-game={game.game}
      className={`panel overflow-hidden outline-none ${fill ? "flex h-full scroll-mt-[4.5rem] flex-col lg:scroll-mt-0" : "scroll-mt-[4.5rem]"}`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-base-300 px-4 py-3 sm:px-5">
        <span
          className={`inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-[0.65rem] font-extrabold uppercase tracking-wider ${onAir ? "bg-success/15 text-success" : game.phase === "final" ? "bg-base-300 text-base-content/80" : "bg-primary/15 text-primary"}`}
        >
          {onAir && <Dot tone="live" />}
          {badgeLabel}
        </span>
        <span className="flex items-center gap-3">
          <span className="micro-label text-[0.65rem]">
            Round {h?.round || planned?.round || "-"}
            {h?.date ? ` · ${h.date}` : ""}
          </span>
          {action}
        </span>
      </div>
      <div
        className={`grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-2 px-3 py-6 sm:gap-6 sm:px-6 sm:py-8 ${fill ? "min-h-0 flex-1 lg:grid-cols-[minmax(5.5rem,1fr)_minmax(0,auto)_minmax(5.5rem,1fr)] lg:gap-4 lg:py-1 2xl:py-2" : ""}`}
      >
        <Team side="home" code={codes?.[0]} name={names?.[0]} short={shortName(game.schedule, 0)} crest={crestUrl(game.schedule, 0)} compact={fill} />
        {/* Capped on phones so a wrapping start line cannot widen the middle column over the teams. */}
        <div className="max-w-[10.5rem] text-center sm:max-w-none" data-testid="score">
          <strong
            className={`block whitespace-nowrap stat-value text-4xl leading-none tracking-tight sm:text-6xl ${fill ? "lg:text-5xl 2xl:text-6xl" : ""}`}
          >
            <TeamScore value={score?.[0]} gain={homeGain} side="home" />
            {/* Two dots in a box as tall as the digits' cap height (0.7em in Barlow Condensed), standing on the baseline, so
                they are centred on the digits at every size; the text keeps a ":" for screen readers and copying. The
                clip makes the box's bottom edge its baseline (otherwise its first dot's would be). */}
            <span className="mx-1.5 inline-block h-[0.7em] overflow-hidden align-baseline text-base-content/40 sm:mx-3" data-testid="score-colon">
              <span className="flex h-full flex-col items-center justify-center gap-[0.17em]" aria-hidden="true">
                <span className="block size-[0.11em] rounded-full bg-current" />
                <span className="block size-[0.11em] rounded-full bg-current" />
              </span>
              <span className="sr-only">:</span>
            </span>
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
                className="mt-1 text-xs font-semibold leading-4 text-balance text-base-content/80 lg:h-4 lg:truncate"
                title={start.starts}
                data-testid="starts-at"
              >
                {start.starts}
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
            <div className="mt-2 text-xs font-semibold text-balance text-base-content/80 sm:text-sm" data-testid="starts-at">
              {start.starts}
            </div>
          )}
          {!fill && statusChip}
          {!fill && clockNote}
        </div>
        <Team side="away" code={codes?.[1]} name={names?.[1]} short={shortName(game.schedule, 1)} crest={crestUrl(game.schedule, 1)} compact={fill} />
      </div>
      {fill && !!game.data.boxscore?.length && (
        <div className="border-t border-base-300 px-2 py-2 sm:px-3">
          {/* Points go to Play-by-Play's current period (a new period's first basket, F-08); which columns count as
              played follows the clock line, so a break does not show the next period as played. */}
          <PeriodScores
            box={reconcileBox(game.data.boxscore, score, currentPeriod(game.data))!}
            home={codes?.[0] ?? ""}
            away={codes?.[1] ?? ""}
            period={displayPeriod(h, plays)}
            header={h}
            plays={plays}
          />
        </div>
      )}
      <div
        className={`flex flex-col gap-1 border-t border-base-300 bg-base-200/50 px-4 py-3 text-xs text-base-content/65 sm:flex-row sm:justify-between sm:px-5 ${fill ? "sm:items-center lg:py-2" : ""}`}
      >
        <span>{h?.venue || planned?.venue || "Game details appear shortly before tip-off"}</span>
        {fill && clockNote}
      </div>
    </section>
  );
}
