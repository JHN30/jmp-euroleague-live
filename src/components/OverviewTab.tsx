import type { ReactNode } from "react";
import type { GameState, Header, Play } from "../../shared/model.ts";
import { teamStatGroups } from "../lib/boxstats.ts";
import { fullName } from "../lib/events.ts";
import { startText } from "../lib/format.ts";
import { displayPeriod, gameStatus, type GameStatus } from "../lib/moments.ts";
import { crowd, headerDate, readable } from "../lib/overview.ts";
import { periodRows } from "../lib/quarters.ts";
import { currentPeriod, currentScore, reconcileBox } from "../lib/scoring.ts";
import { statusTone } from "../lib/styles.ts";
import { sideCodes } from "../lib/teams.ts";
import { Compare } from "./charts.tsx";
import { Dot, Empty, Panel, PanelTitle } from "./ui.tsx";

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
    <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-2.5 text-sm">
      {rows.map(([label, value]) => (
        <div key={label} className="contents">
          <dt className="micro-label self-center">{label}</dt>
          <dd className="min-w-0 font-semibold wrap-anywhere">{value === "" || value === null ? "—" : value}</dd>
        </div>
      ))}
    </dl>
  );
}

function GamePanel({ game, h, plays }: { game: GameState; h: Header; plays: Play[] }) {
  const s = status(game, h, plays);
  const tipOff = game.schedule
    ? startText(game.schedule)
    : h.date && `${headerDate(h.date)}${h.hour ? ` · ${h.hour} Central European time` : ""}`;
  const people = crowd(h.attendance, game.schedule?.capacity);
  return (
    <Facts
      rows={[
        [
          "Status",
          <span
            className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[0.7rem] font-extrabold uppercase tracking-wider ${statusTone[s.tone]}`}
            data-testid="overview-status"
          >
            {game.phase === "in-progress" && s.tone === "live" && <Dot tone="live" />}
            {s.label}
          </span>,
        ],
        ["Competition", readable(h.competition)],
        ["Phase", [readable(h.phase), h.round && `Round ${h.round}`].filter(Boolean).join(" · ")],
        ["Tip-off", tipOff],
        ["Arena", readable(h.venue)],
        [
          "Attendance",
          <span className="block" data-testid="overview-crowd">
            {people.text}
            {people.share !== null && (
              <span className="mt-1.5 block h-1.5 max-w-60 overflow-hidden rounded-full bg-base-300" aria-hidden="true">
                <i className="block h-full rounded-full bg-primary" style={{ width: `${people.share * 100}%` }} />
              </span>
            )}
          </span>,
        ],
      ]}
    />
  );
}

/** Timeouts taken as filled pips: five per game, more once overtime adds them. */
function Timeouts({ taken, tone }: { taken: number; tone: string }) {
  const pips = Math.max(5, taken);
  return (
    <span className="inline-flex items-center gap-1" aria-label={`${taken} timeouts taken`}>
      {Array.from({ length: pips }, (_, i) => (
        <i key={i} className={`size-2.5 rounded-full ${i < taken ? tone : "border border-base-content/30"}`} />
      ))}
      <span className="ml-1.5 tabular-nums">{taken}</span>
    </span>
  );
}

function TeamsPanel({ h }: { h: Header }) {
  const teams = [
    { name: h.home, code: sideCodes(h)[0], text: "text-primary", fill: "bg-primary", edge: "border-primary" },
    { name: h.away, code: sideCodes(h)[1], text: "text-secondary", fill: "bg-secondary", edge: "border-secondary" },
  ];
  return (
    <div className="grid gap-5">
      <div className="grid gap-4 sm:grid-cols-2">
        {teams.map((t, i) => (
          <div key={i} className={`min-w-0 border-l-4 pl-3 ${t.edge}`} data-testid="overview-team">
            <p className={`text-sm font-black ${t.text}`}>{readable(t.name)}</p>
            <p className="mb-3 text-xs font-bold text-base-content/65">{t.code}</p>
            <Facts
              rows={[
                ["Head coach", fullName(h.coaches[i])],
                ["Timeouts", <Timeouts taken={h.timeouts[i]} tone={t.fill} />],
                ["Team fouls*", h.fouls[i] ?? "—"],
              ]}
            />
          </div>
        ))}
      </div>
      <div>
        <p className="micro-label mb-2">Referees</p>
        {h.referees.length ? (
          <ul className="flex flex-wrap gap-2" data-testid="referees">
            {h.referees.map((r, i) => (
              <li key={r} className="rounded-field border border-base-300 px-2.5 py-1 text-sm font-semibold">
                <span className="mr-1.5 text-xs text-base-content/60">{i + 1}</span>
                {fullName(r)}
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-base-content/60">Not announced yet</p>
        )}
      </div>
      <p className="text-xs leading-relaxed text-base-content/60">
        * Includes technical and unsportsmanlike fouls, which the box score leaves out.
      </p>
    </div>
  );
}

/** The game at a glance: Header's game facts, teams, and officials, then period scores and team statistics. */
export function OverviewTab({ game, plays }: { game: GameState; plays: Play[] }) {
  const h = game.data.header;
  const box = reconcileBox(game.data.boxscore, currentScore(game.data), currentPeriod(game.data));
  const groups = teamStatGroups(game.data.boxscore, h);
  return (
    // Two columns on desktop that end level: the game facts stacked on the left, whose last panel takes up any
    // difference, and team stats alone on the right, stretched by the grid.
    <div className="grid gap-2 lg:grid-cols-2" data-testid="overview">
      <div className="flex min-w-0 flex-col gap-2">
        <Panel>
          <PanelTitle title="Game" />
          {h ? <GamePanel game={game} h={h} plays={plays} /> : <Empty text="Waiting for the game header." />}
        </Panel>
        <Panel>
          <PanelTitle title="Score by quarter" note="Points in each period, with the score after it" />
          {box?.length ? <Compare rows={periodRows(box)} /> : <Empty text="Waiting for period scores." />}
        </Panel>
        <Panel className="flex-1">
          <PanelTitle title="Teams and officials" note="Timeouts taken and team fouls for the whole game" />
          {h ? <TeamsPanel h={h} /> : <Empty text="Waiting for the game header." />}
        </Panel>
      </div>
      <Panel>
        <PanelTitle title="Team stats" note="Box score totals; team fouls from Header" />
        {groups.length ? (
          <div className="grid gap-6" data-testid="team-stats">
            {groups.map((g) => (
              <section key={g.title}>
                <h4 className="micro-label mb-3">{g.title}</h4>
                <Compare rows={g.rows} />
              </section>
            ))}
            <p className="text-xs leading-relaxed text-base-content/60">
              * Includes technical and unsportsmanlike fouls, which the box score leaves out.
            </p>
          </div>
        ) : (
          <Empty text="Waiting for box score data." />
        )}
      </Panel>
    </div>
  );
}
