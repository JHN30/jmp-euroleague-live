import { useState } from "react";
import type { GameState, Player, TeamBox } from "../../../shared/model.ts";
import {
  advancedStats,
  boxOrder,
  boxViews,
  columnLeaders,
  didNotPlay,
  type AdvancedStats,
  type BoxView,
  type LeaderStat,
} from "../lib/boxstats.ts";
import { fullName, playerName } from "../lib/events.ts";
import { boxTableClass, compactTdClass, compactThClass, toggleClass } from "../lib/styles.ts";
import { sideCodes, teamName } from "../lib/teams.ts";
import { Empty, Panel, PanelTitle } from "./ui.tsx";

/**
 * `clock`: the value moves with the game clock (minutes and what depends on them), so a change is not highlighted.
 * `leader`: the counting statistic whose team-high cell is marked in the team colour.
 */
type Column = {
  label: string;
  title?: string;
  value: (p: Player, a: AdvancedStats) => string | number;
  strong?: boolean;
  clock?: boolean;
  leader?: LeaderStat;
};

const minutes: Column = { label: "MIN", title: "Minutes", value: (p) => p.minutes, clock: true };
const pir: Column = { label: "PIR", title: "Performance index rating", value: (p) => p.pir, leader: "pir" };

const columns: Record<BoxView, Column[]> = {
  Traditional: [
    minutes,
    { label: "PTS", title: "Points", value: (p) => p.points, leader: "points" },
    { label: "2PT", title: "Two-pointers made/attempted", value: (p) => p.two },
    { label: "3PT", title: "Three-pointers made/attempted", value: (p) => p.three },
    { label: "FT", title: "Free throws made/attempted", value: (p) => p.ft },
    { label: "OREB", title: "Offensive rebounds", value: (p) => p.offRebounds },
    { label: "DREB", title: "Defensive rebounds", value: (p) => p.defRebounds },
    { label: "REB", title: "Total rebounds", value: (p) => p.rebounds, leader: "rebounds" },
    { label: "AST", title: "Assists", value: (p) => p.assists, leader: "assists" },
    { label: "STL", title: "Steals", value: (p) => p.steals, leader: "steals" },
    { label: "BLK", title: "Blocks", value: (p) => p.blocks, leader: "blocks" },
    { label: "TO", title: "Turnovers", value: (p) => p.turnovers },
    { label: "PF", title: "Fouls committed", value: (p) => p.foulsCommitted },
    pir,
    { label: "+/−", title: "Plus-minus", value: (p) => p.plusMinus ?? "—" },
  ],
  Advanced: [
    minutes,
    { label: "FG", title: "Field goals made/attempted", value: (_, a) => a.fg },
    { label: "FG%", title: "Field goal percentage", value: (_, a) => a.fgPct, strong: true },
    { label: "eFG%", title: "Effective field goal percentage", value: (_, a) => a.efgPct },
    { label: "TS%", title: "True shooting percentage", value: (_, a) => a.tsPct },
    { label: "USG%", title: "Usage rate", value: (_, a) => a.usgPct, clock: true },
    { label: "AST/TO", title: "Assists per turnover", value: (_, a) => a.astTo },
    { label: "BLKA", title: "Blocks against", value: (p) => p.blocksAgainst },
    { label: "FD", title: "Fouls drawn", value: (p) => p.foulsDrawn },
    pir,
  ],
};

const legends: Record<BoxView, string> = {
  Traditional:
    "● On court · * Starter · The team's highest points, rebounds, assists, steals, blocks, and PIR are marked in its colour, ties included · Team totals include team rebounds. Flags can remain set after the game.",
  Advanced:
    "eFG% counts a three as 1.5 field goals · TS% adds free throws (0.44 of a possession each) · USG% is the share of team possessions a player used while on court · — nothing to divide by.",
};

/** Each side's colour: home in the primary colour, away in the secondary, as across the app. */
const sideText = ["text-primary", "text-secondary"];

/** A zero, or nothing made from nothing attempted: shown muted so real values stand out. */
const isZero = (value: string | number) => value === 0 || value === "0/0";

/** A stat cell that tints and fades when its value changes after the first render, not when it first shows. */
function StatCell({ value, className, still = false }: { value: string | number; className: string; still?: boolean }) {
  const [seen, setSeen] = useState(value);
  const [flashes, setFlashes] = useState(0);
  // Adjusting state during render is React's pattern for reacting to a changed prop; StrictMode replays it safely.
  if (seen !== value) {
    setSeen(value);
    if (!still) setFlashes(flashes + 1);
  }
  return (
    <td key={flashes} className={flashes ? `${className} cell-flash` : className} data-changed={flashes ? "" : undefined}>
      {value}
    </td>
  );
}

function PlayerRow({
  p,
  view,
  team,
  side,
  leaders = {},
  total = false,
}: {
  p: Player;
  view: BoxView;
  team: Player;
  side: number;
  leaders?: Partial<Record<LeaderStat, number>>;
  total?: boolean;
}) {
  const advanced = advancedStats(p, total ? undefined : team);
  const dnp = !total && didNotPlay(p);
  const cell = total ? `${compactTdClass} border-t-2 border-t-base-300 font-bold` : compactTdClass;
  const tone = (c: Column, value: string | number) => {
    if (!total && c.leader && value === leaders[c.leader]) return `font-bold ${sideText[side]}`;
    if (c.strong) return "font-extrabold text-primary";
    return isZero(value) || value === "DNP" ? "text-base-content/45" : "";
  };
  return (
    <tr className="hover:bg-base-200/60">
      <td className={cell}>
        <span className="inline-block w-5 text-[0.7rem] text-base-content/60">{p.number}</span>
        {p.playing && (
          <i className="mr-1 inline-block size-1.5 rounded-full bg-success align-middle" aria-label="On court" />
        )}
        {total ? p.name : <span title={fullName(p.name)}>{playerName(p.name)}</span>}
        {p.starter ? " *" : ""}
      </td>
      {columns[view].map((c) => {
        const value = total && c === minutes ? "" : dnp ? (c === minutes ? "DNP" : "") : c.value(p, advanced);
        return <StatCell key={c.label} value={value} className={`${cell} ${tone(c, value)}`} still={c.clock} />;
      })}
    </tr>
  );
}

/** One team's box score, headed by its TV code in the team colour. */
function TeamTable({ game, box, side, code, view }: { game: GameState; box: TeamBox; side: number; code: string; view: BoxView }) {
  const leaders = columnLeaders(box.players);
  return (
    <div className="overflow-x-auto">
      <table className={`${boxTableClass} data-table-sticky`} data-testid="box-table" aria-label={`${teamName(box.name)} box score`}>
        <thead>
          <tr>
            <th className={compactThClass}>
              <abbr title={teamName(box.name)} className={`cursor-help no-underline ${sideText[side]}`}>
                {code}
              </abbr>
            </th>
            {columns[view].map((c) => (
              <th key={c.label} className={compactThClass}>
                <abbr title={c.title} className="cursor-help no-underline">
                  {c.label}
                </abbr>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {boxOrder(box.players).map((p, i) => (
            <PlayerRow key={p.id || i} p={p} view={view} team={box.totals} side={side} leaders={leaders} />
          ))}
        </tbody>
        <tfoot>
          <PlayerRow key={`${game.key}:${side}`} p={box.totals} view={view} team={box.totals} side={side} total />
        </tfoot>
      </table>
    </div>
  );
}

/**
 * Both teams' box scores, home then away: stacked from `lg`, side by side from `2xl`. Below `lg` one team shows at a time,
 * chosen with the team switch; the other table stays mounted (hidden), so its change highlights keep their state.
 */
export function BoxScoreTab({
  game,
  team,
  onTeam,
  view,
  onView,
}: {
  game: GameState;
  team: number;
  onTeam: (team: number) => void;
  view: BoxView;
  onView: (view: BoxView) => void;
}) {
  const h = game.data.header;
  const box = game.data.boxscore;
  const codes = sideCodes(h);
  return (
    <Panel>
      <PanelTitle title="Player statistics" note={legends[view]}>
        <div className="flex flex-wrap gap-x-4 gap-y-2">
          <div className="tab-strip tab-level-2 border-b-0" role="group" aria-label="Statistics">
            {boxViews.map((v) => (
              <button className={toggleClass} aria-pressed={view === v} key={v} onClick={() => onView(v)}>
                {v}
              </button>
            ))}
          </div>
          <div className="tab-strip tab-level-2 border-b-0 lg:hidden" role="group" aria-label="Team">
            {[0, 1].map((i) => (
              <button className={toggleClass} aria-pressed={team === i} key={i} onClick={() => onTeam(i)}>
                {codes[i]}
              </button>
            ))}
          </div>
        </div>
      </PanelTitle>
      {box?.[0] || box?.[1] ? (
        <div className="grid gap-x-6 gap-y-3 2xl:grid-cols-2">
          {[0, 1].map(
            (i) =>
              box[i] && (
                <div key={i} className={`min-w-0 ${i === team ? "" : "max-lg:hidden"}`}>
                  <TeamTable game={game} box={box[i]} side={i} code={codes[i]} view={view} />
                </div>
              ),
          )}
        </div>
      ) : (
        <Empty text="Waiting for box score data. Last valid statistics are retained during interruptions." />
      )}
    </Panel>
  );
}
