import { Fragment, useState } from "react";
import { useMediaQuery } from "../media.ts";
import type { GameState, Player, TeamBox } from "../../../shared/model.ts";
import {
  advancedStats,
  boxOrder,
  boxViews,
  columnLeaders,
  didNotPlay,
  sortedBy,
  type AdvancedStats,
  type BoxView,
  type LeaderStat,
} from "../lib/boxstats.ts";
import { fullName, playerName } from "../lib/events.ts";
import { foulIncidents, type FoulIncident } from "../lib/quarters.ts";
import { boxTableClass, compactTdClass, compactThClass, focusRing, toggleClass } from "../lib/styles.ts";
import { shortName, sideCodes, teamName } from "../lib/teams.ts";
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

/** Phones read the most-read columns first: MIN, PTS, REB, AST, then the rest in the desktop order (PIR before +/−). */
const phoneFirst = ["MIN", "PTS", "REB", "AST"];
const phoneColumns = (list: Column[]) => [
  ...phoneFirst.flatMap((label) => list.filter((c) => c.label === label)),
  ...list.filter((c) => !phoneFirst.includes(c.label)),
];

const legends: Record<BoxView, string> = {
  Traditional:
    "● On court · Starters, then the bench · PF in amber at 4 fouls, red once fouled out or ejected · Click a heading to sort, again to undo · The team's highest points, rebounds, assists, steals, blocks, and PIR are marked in its colour, ties included · Team totals include team rebounds.",
  Advanced:
    "eFG% counts a three as 1.5 field goals · TS% adds free throws (0.44 of a possession each) · USG% is the share of team possessions a player used while on court · A dash (-) means nothing to divide by.",
};

/** Each side's colour: home in the primary colour, away in the secondary, as across the app. */
const sideText = ["text-primary", "text-secondary"];

/** A zero, or nothing made from nothing attempted: shown muted so real values stand out. */
const isZero = (value: string | number) => value === 0 || value === "0/0";

/** A stat cell that tints and fades when its value changes after the first render, not when it first shows. */
function StatCell({
  value,
  className,
  still = false,
  title,
}: {
  value: string | number;
  className: string;
  still?: boolean;
  title?: string;
}) {
  const [seen, setSeen] = useState(value);
  const [flashes, setFlashes] = useState(0);
  // Adjusting state during render is React's pattern for reacting to a changed prop; StrictMode replays it safely.
  if (seen !== value) {
    setSeen(value);
    if (!still) setFlashes(flashes + 1);
  }
  return (
    <td
      key={flashes}
      className={flashes ? `${className} cell-flash` : className}
      data-changed={flashes ? "" : undefined}
      title={title}
    >
      {/* The shared helpers mark "nothing to divide by" (and no plus-minus) with "—"; the box score shows a plain "-". */}
      {value === "—" ? "-" : value}
    </td>
  );
}

/** PF at this many fouls shows in amber: one more and the player is out. */
const FOUL_TROUBLE = 4;

function PlayerRow({
  p,
  shown,
  team,
  side,
  leaders = {},
  total = false,
  over = false,
  out,
}: {
  p: Player;
  shown: Column[];
  team: Player;
  side: number;
  leaders?: Partial<Record<LeaderStat, number>>;
  total?: boolean;
  /** The game is over: nobody is on court, whatever the feed's last lineup says. */
  over?: boolean;
  /** The player's fouling out or ejection, if any. */
  out?: FoulIncident;
}) {
  const advanced = advancedStats(p, total ? undefined : team);
  const dnp = !total && didNotPlay(p);
  const cell = total ? `${compactTdClass} border-t-2 border-t-base-300 font-bold` : compactTdClass;
  const tone = (c: Column, value: string | number) => {
    if (!total && c.label === "PF" && !dnp) {
      if (out) return "font-bold text-error";
      if (p.foulsCommitted >= FOUL_TROUBLE) return "font-semibold text-warning";
    }
    if (!total && c.leader && value === leaders[c.leader]) return `font-bold ${sideText[side]}`;
    if (c.strong) return "font-extrabold text-primary";
    return isZero(value) || value === "DNP" ? "text-base-content/45" : "";
  };
  return (
    <tr className="hover:bg-base-200/60">
      <td className={cell}>
        <span className="inline-block w-5 text-[0.7rem] text-base-content/60">{p.number}</span>
        {p.playing && !over && (
          <i className="mr-1 inline-block size-1.5 rounded-full bg-success align-middle" aria-label="On court" />
        )}
        {total ? p.name : <span title={fullName(p.name)}>{playerName(p.name)}</span>}
      </td>
      {shown.map((c) => {
        const value = total && c === minutes ? "" : dnp ? (c === minutes ? "DNP" : "") : c.value(p, advanced);
        const title = c.label === "PF" && out ? (out.what === "ejected" ? "Ejected" : "Fouled out") : undefined;
        return <StatCell key={c.label} value={value} className={`${cell} ${tone(c, value)}`} still={c.clock} title={title} />;
      })}
    </tr>
  );
}

/**
 * One team's box score. The corner cell names the team by its TV code below `lg`, and by name and points in the team
 * colour from `lg`. Each stat heading sorts the table (see `BoxScoreTab`); unsorted, a "Bench" row parts the starters
 * from the bench.
 */
function TeamTable({
  game,
  box,
  side,
  code,
  shown,
  sort,
  onSort,
}: {
  game: GameState;
  box: TeamBox;
  side: number;
  code: string;
  shown: Column[];
  sort: string | null;
  onSort: (label: string) => void;
}) {
  const leaders = columnLeaders(box.players);
  const over = game.phase === "final" || game.phase === "finalizing";
  const h = game.data.header;
  const outs = h ? foulIncidents(game.data.playbyplay?.plays ?? [], [h.homeCode, h.awayCode])[side] : [];
  const out = (p: Player) => outs.find((x) => x.playerId === p.id && (x.what === "fouled out" || x.what === "ejected"));
  const sorted = shown.find((c) => c.label === sort);
  const rows = sorted ? sortedBy(box.players, (p) => sorted.value(p, advancedStats(p, box.totals))) : boxOrder(box.players);
  // Unsorted, the Bench row goes before the first bench player who played, when the starters are known.
  const bench = sorted || !rows.some((p) => p.starter) ? -1 : rows.findIndex((p) => !p.starter && !didNotPlay(p));
  const name = shortName(game.schedule, side as 0 | 1) ?? teamName(box.name);
  return (
    <div className="overflow-x-auto">
      <table
        className={`${boxTableClass} data-table-sticky lg:max-w-5xl 2xl:max-w-none`}
        data-testid="box-table"
        aria-label={`${teamName(box.name)} box score`}
      >
        <thead>
          <tr>
            <th className={`${compactThClass} lg:whitespace-normal`}>
              <abbr title={teamName(box.name)} className={`cursor-help no-underline lg:hidden ${sideText[side]}`}>
                {code}
              </abbr>
              <span className={`hidden lg:inline ${sideText[side]}`} data-testid="box-team">
                {name} · {box.totals.points}
              </span>
            </th>
            {shown.map((c) => (
              <th key={c.label} className={compactThClass} aria-sort={c.label === sort ? "descending" : undefined}>
                <button
                  type="button"
                  // A 40 px tap target below xl (phones, tablets, small laptops); compact on wider screens.
                  className={`inline-flex cursor-pointer items-center justify-end rounded-sm hover:text-base-content max-xl:min-h-10 max-xl:min-w-10 ${c.label === sort ? "text-base-content" : ""} ${focusRing}`}
                  onClick={() => onSort(c.label)}
                  title={`${c.title ?? c.label}: ${c.label === sort ? "back to the usual order" : "sort, highest first"}`}
                  data-testid="sort"
                >
                  {c.label}
                  {c.label === sort && <span aria-hidden="true"> ▼</span>}
                </button>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((p, i) => (
            <Fragment key={p.id || i}>
              {i === bench && (
                // The label sits in the name column, which stays put when the table scrolls sideways on a phone; a cell
                // spanning the whole table would scroll away with it.
                <tr data-testid="bench-row">
                  <td className="micro-label border-t border-base-300 px-1 pt-1.5 pb-0.5">Bench</td>
                  <td colSpan={shown.length} className="border-t border-base-300" />
                </tr>
              )}
              <PlayerRow p={p} shown={shown} team={box.totals} side={side} leaders={leaders} over={over} out={out(p)} />
            </Fragment>
          ))}
        </tbody>
        <tfoot>
          <PlayerRow key={`${game.key}:${side}`} p={box.totals} shown={shown} team={box.totals} side={side} total />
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
  const phone = !useMediaQuery("(min-width: 40rem)");
  const shown = phone && view === "Traditional" ? phoneColumns(columns[view]) : columns[view];
  // The sorted column belongs to the view it was chosen in: switching view returns to the usual order.
  const [sorting, setSorting] = useState<{ view: BoxView; label: string } | null>(null);
  const sort = sorting?.view === view ? sorting.label : null;
  const onSort = (label: string) => setSorting(sort === label ? null : { view, label });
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
                  <TeamTable game={game} box={box[i]} side={i} code={codes[i]} shown={shown} sort={sort} onSort={onSort} />
                </div>
              ),
          )}
        </div>
      ) : (
        <Empty text="Appears once the game starts." />
      )}
    </Panel>
  );
}
