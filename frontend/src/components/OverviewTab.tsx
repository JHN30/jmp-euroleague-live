import { Fragment, type ReactNode } from "react";
import type { GameSchedule, GameState, Header, Play, TeamBox } from "../../../shared/model.ts";
import { teamStatGroups } from "../lib/boxstats.ts";
import { fullName } from "../lib/events.ts";
import { startText } from "../lib/format.ts";
import { displayPeriod, gameStatus, type GameStatus } from "../lib/moments.ts";
import { crowd, headerDate, readable } from "../lib/overview.ts";
import { periodColumns, periodNumber, periodPlayed, runningScores, timeoutsTaken, type TimeoutBlock } from "../lib/quarters.ts";
import { currentPeriod, currentScore, reconcileBox } from "../lib/scoring.ts";
import { focusRing, statusTone } from "../lib/styles.ts";
import { shortName, sideCodes } from "../lib/teams.ts";
import { Compare } from "./charts.tsx";
import { Dot, Empty, Panel, PanelTitle, TeamName } from "./ui.tsx";

/** The status chip: the scoreboard's tones, with the period and clock while play is on. */
function status(game: GameState, h: Header, plays: Play[]): GameStatus {
  switch (game.phase) {
    case "final":
      return { label: "Final", tone: "end" };
    case "finalizing":
      return { label: "Finalizing", tone: "end" };
    case "in-progress": {
      const s = gameStatus(game.phase, h, plays) ?? { label: "Play on", tone: "live" };
      // A period break says it all; otherwise the period and clock, then what stopped play, if anything.
      if (/^(End of|Halftime)/.test(s.label)) return s;
      const shown = s.label === "Play on" ? undefined : s.label;
      return { label: [displayPeriod(h, plays), h.clock, shown].filter(Boolean).join(" · ") || "In progress", tone: s.tone };
    }
    default:
      return { label: "Not started", tone: "end" };
  }
}

function Facts({ rows }: { rows: [string, ReactNode][] }) {
  return (
    <dl className="grid grid-cols-[auto_1fr] content-start gap-x-4 gap-y-1.5 text-sm">
      {rows.map(([label, value]) => (
        <div key={label} className="contents">
          <dt className="micro-label self-center">{label}</dt>
          <dd className="min-w-0 font-semibold wrap-anywhere">{value === "" || value === null ? "—" : value}</dd>
        </div>
      ))}
    </dl>
  );
}

/**
 * The game in one line above the facts: who won and how, or who leads (or "Tied") while it is on, with the leading
 * team's name in its colour. No line before tip-off or before any score.
 */
function Result({ game, h }: { game: GameState; h: Header }) {
  const score = currentScore(game.data);
  const on = game.phase === "in-progress" || game.phase === "finalizing";
  if (!score || (game.phase !== "final" && !on) || (on && score[0] + score[1] === 0)) return null;
  const [a, b] = score;
  const side: 0 | 1 = a >= b ? 0 : 1;
  const shown = `${Math.max(a, b)}–${Math.min(a, b)}`;
  const overtimes = periodColumns(game.data.boxscore).filter((c) => c.n > 4 && periodPlayed(game.data.boxscore ?? [], c.key, c.n, periodNumber(currentPeriod(game.data)))).length;
  const extra = overtimes === 1 ? " in overtime" : overtimes > 1 ? ` after ${overtimes} overtimes` : "";
  const name = (
    <span className={side === 0 ? "text-primary" : "text-secondary"}>
      <TeamName full={readable(side === 0 ? h.home : h.away)} short={shortName(game.schedule, side)} />
    </span>
  );
  return (
    <p className="text-base font-extrabold sm:col-span-2" data-testid="overview-result">
      {a === b && game.phase !== "final" ? (
        `Tied ${a}–${b}`
      ) : game.phase === "final" ? (
        <>
          {name} won {shown}
          {extra}
        </>
      ) : (
        <>
          {name} lead {shown}
        </>
      )}
    </p>
  );
}

/** The game facts in two columns from `sm` up: status, competition, and phase; then tip-off, arena, and attendance. */
function GamePanel({ game, h, plays }: { game: GameState; h: Header; plays: Play[] }) {
  const s = status(game, h, plays);
  const tipOff = game.schedule
    ? startText(game.schedule)
    : h.date && `${headerDate(h.date)}${h.hour ? ` · ${h.hour} Central European time` : ""}`;
  const people = crowd(h.attendance, game.schedule?.capacity);
  return (
    <div className="grid gap-x-6 gap-y-1.5 sm:grid-cols-2">
      <Result game={game} h={h} />
      <Facts
        rows={[
          [
            "Status",
            <span
              key="status"
              className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[0.7rem] font-extrabold uppercase tracking-wider ${statusTone[s.tone]}`}
              data-testid="overview-status"
            >
              {game.phase === "in-progress" && s.tone === "live" && <Dot tone="live" />}
              {s.label}
            </span>,
          ],
          ["Competition", readable(h.competition)],
          ["Phase", [readable(h.phase), h.round && `Round ${h.round}`].filter(Boolean).join(" · ")],
        ]}
      />
      <Facts
        rows={[
          ["Tip-off", tipOff],
          ["Arena", readable(h.venue)],
          [
            "Attendance",
            <span key="attendance" className="block" data-testid="overview-crowd">
              {people.text}
              {people.share !== null && (
                <span className="mt-1 block h-1 max-w-60 overflow-hidden rounded-full bg-base-300" aria-hidden="true">
                  <i className="block h-full rounded-full bg-primary" style={{ width: `${people.share * 100}%` }} />
                </span>
              )}
            </span>,
          ],
        ]}
      />
    </div>
  );
}

/**
 * Points per period for both teams with the total, then the score after each period. Every regulation period shows
 * from the start; one not played yet reads "–" (the feed reports 0 for it).
 */
function PeriodTable({ box, codes, period }: { box: TeamBox[]; codes: [string, string]; period: number }) {
  const columns = periodColumns(box);
  const after = runningScores(box, columns.map((c) => c.key));
  // Tight cells and a smaller Score row on phones, so one overtime still fits 320 px without scrolling.
  const cell = "px-0.5 py-1 text-right tabular-nums first:text-left min-[400px]:px-1.5 sm:px-2";
  // The team that scored more in a played period shows that value in its colour; ties stay plain.
  const won = (key: string, i: number) => {
    const [a, b] = box.slice(0, 2).map((t) => t.quarters[key] ?? 0);
    return i === 0 ? a > b : b > a;
  };
  const line = "border-b border-base-300/60";
  const dash = <span className="text-base-content/60">–</span>;
  return (
    <div className="overflow-x-auto">
      <table className="data-table-sticky w-full border-collapse whitespace-nowrap text-sm" data-testid="overview-periods">
        <caption className="sr-only">Points by period and the score after each</caption>
        <thead>
          <tr className="text-[0.7rem] font-extrabold uppercase tracking-wider text-base-content/60">
            <th scope="col" className={`${cell} ${line}`}>
              <span className="sr-only">Team</span>
            </th>
            {columns.map(({ key, label }) => (
              <th key={key} scope="col" className={`${cell} ${line}`}>
                {label}
              </th>
            ))}
            <th scope="col" className={`${cell} ${line}`}>
              TOT
            </th>
          </tr>
        </thead>
        <tbody>
          {box.slice(0, 2).map((t, i) => (
            <tr key={i}>
              <th
                scope="row"
                className={`${cell} ${line} font-extrabold tracking-wide ${i === 0 ? "text-primary" : "text-secondary"}`}
                title={readable(t.name)}
              >
                {codes[i] || readable(t.name)}
              </th>
              {columns.map(({ key, n }) => (
                <td
                  key={key}
                  className={`${cell} ${line} ${periodPlayed(box, key, n, period) && won(key, i) ? `font-extrabold ${i === 0 ? "text-primary" : "text-secondary"}` : ""}`}
                  data-won={periodPlayed(box, key, n, period) && won(key, i) ? "" : undefined}
                >
                  {periodPlayed(box, key, n, period) ? (t.quarters[key] ?? "–") : dash}
                </td>
              ))}
              <td className={`${cell} ${line} font-extrabold`}>{t.totals.points}</td>
            </tr>
          ))}
          <tr className="text-[0.7rem] text-base-content/70 sm:text-xs" data-testid="running-scores">
            <th scope="row" className={`${cell} font-semibold`}>
              Score
            </th>
            {columns.map(({ key, n }, i) => (
              <td key={key} className={cell}>
                {after[i] && periodPlayed(box, key, n, period) ? `${after[i]![0]}–${after[i]![1]}` : dash}
              </td>
            ))}
            <td className={cell} />
          </tr>
        </tbody>
      </table>
    </div>
  );
}

/** A team's timeouts taken of each block's limit: "1st half 1/2 · 2nd half 1/3 · OT 0/1". */
function Timeouts({ blocks, side }: { blocks: TimeoutBlock[]; side: 0 | 1 }) {
  return (
    <span className="tabular-nums" data-testid="overview-timeouts">
      {/* Each block stays whole; the line wraps between blocks. */}
      {blocks.map((b, i) => (
        <Fragment key={b.label}>
          {i > 0 && <span className="text-base-content/50"> · </span>}
          <span className="whitespace-nowrap">
            <span className="text-base-content/70">{b.label}</span>{" "}
            <span className="font-semibold">
              {b.taken[side]}
              <span className="text-base-content/60">/{b.limit}</span>
            </span>
          </span>
        </Fragment>
      ))}
    </span>
  );
}

/** Per team its name and code, its coach, then its timeouts per half and overtime; the referees on one line under both. */
function TeamsPanel({ h, plays, schedule }: { h: Header; plays: Play[]; schedule: GameSchedule | undefined }) {
  const teams = [
    { name: h.home, code: sideCodes(h)[0], text: "text-primary", edge: "border-primary" },
    { name: h.away, code: sideCodes(h)[1], text: "text-secondary", edge: "border-secondary" },
  ];
  const timeouts = timeoutsTaken(plays, [h.homeCode, h.awayCode]);
  return (
    <div className="grid gap-3">
      <div className="grid gap-3 sm:grid-cols-2">
        {teams.map((t, i) => (
          <div key={i} className={`min-w-0 border-l-4 pl-3 ${t.edge}`} data-testid="overview-team">
            <p className="text-sm font-extrabold">
              <span className={t.text}>
                <TeamName full={readable(t.name)} short={shortName(schedule, i as 0 | 1)} />
              </span>{" "}
              <span className="text-xs font-bold text-base-content/65">{t.code}</span>
            </p>
            <p className="mt-1 text-sm">
              <span className="micro-label mr-1.5">Coach</span>
              <span className="font-semibold" data-testid="overview-coach">
                {fullName(h.coaches[i]) || "—"}
              </span>
            </p>
            <p className="mt-1 text-sm">
              <span className="micro-label mr-1.5">Timeouts</span>
              <Timeouts blocks={timeouts} side={i as 0 | 1} />
            </p>
          </div>
        ))}
      </div>
      <p className="text-sm">
        <span className="micro-label mr-1.5">Referees</span>
        {h.referees.length ? (
          <span className="font-semibold" role="list" data-testid="referees">
            {h.referees.map((r, i) => (
              <span key={r} role="listitem">
                {i > 0 && <span className="text-base-content/50"> · </span>}
                <span className="whitespace-nowrap">{fullName(r)}</span>
              </span>
            ))}
          </span>
        ) : (
          <span className="text-base-content/60">Not announced yet</span>
        )}
      </p>
    </div>
  );
}

/**
 * The game at a glance: Header's game facts, period scores, teams, and officials, then the headline team statistics,
 * with a way to the full comparison.
 */
export function OverviewTab({ game, plays, onCompare }: { game: GameState; plays: Play[]; onCompare: () => void }) {
  const h = game.data.header;
  const period = currentPeriod(game.data);
  const box = reconcileBox(game.data.boxscore, currentScore(game.data), period);
  const groups = teamStatGroups(game.data.boxscore, h);
  const codes: [string, string] = h ? sideCodes(h) : ["", ""];
  return (
    // Two columns on desktop that end level: the game facts stacked on the left, whose last panel takes up any
    // difference, and team stats alone on the right, stretched by the grid.
    <div className="grid gap-2 lg:grid-cols-2" data-testid="overview">
      <div className="flex min-w-0 flex-col gap-2">
        <Panel>
          <PanelTitle title="Game" />
          {h ? <GamePanel game={game} h={h} plays={plays} /> : <Empty text="Not available yet." />}
        </Panel>
        <Panel>
          <PanelTitle title="Score by quarter" note="Points in each period; the Score row is the score after it" />
          {box && box.length > 1 ? (
            <PeriodTable box={box} codes={codes} period={periodNumber(period)} />
          ) : (
            <Empty text="Not available yet." />
          )}
        </Panel>
        <Panel className="flex-1">
          <PanelTitle title="Teams and officials" note="Timeouts taken of each half's or overtime's limit" />
          {h ? <TeamsPanel h={h} plays={plays} schedule={game.schedule} /> : <Empty text="Not available yet." />}
        </Panel>
      </div>
      <Panel>
        <PanelTitle title="Team stats" note="A dot marks the better side" />
        {groups.length ? (
          <div className="grid gap-3" data-testid="team-stats">
            {groups.map((g) => (
              <section key={g.title}>
                <h4 className="micro-label mb-1.5">{g.title}</h4>
                <Compare rows={g.rows} />
              </section>
            ))}
            <button
              type="button"
              onClick={onCompare}
              className={`min-h-10 justify-self-center rounded-field border border-base-300 px-3 py-1 text-xs font-bold text-base-content/70 hover:border-primary/60 hover:text-primary ${focusRing}`}
              data-testid="full-comparison"
            >
              Full comparison ›
            </button>
          </div>
        ) : (
          <Empty text="Appears once the game starts." />
        )}
      </Panel>
    </div>
  );
}
