import { useState } from "react";
import type { GameState, Player } from "../../shared/model.ts";
import { advancedStats, boxViews, type AdvancedStats, type BoxView } from "../lib/boxstats.ts";
import { compactTdClass, compactThClass, tableClass } from "../lib/styles.ts";
import { sideCodes } from "../lib/teams.ts";
import { Empty, Panel, PanelTitle } from "./ui.tsx";

/** `clock`: the value moves with the game clock (minutes and what depends on them), so a change is not highlighted. */
type Column = {
  label: string;
  title?: string;
  value: (p: Player, a: AdvancedStats) => string | number;
  strong?: boolean;
  clock?: boolean;
};

const minutes: Column = { label: "MIN", title: "Minutes", value: (p) => p.minutes, clock: true };
const pir: Column = { label: "PIR", title: "Performance index rating", value: (p) => p.pir };

const columns: Record<BoxView, Column[]> = {
  Traditional: [
    minutes,
    { label: "PTS", title: "Points", value: (p) => p.points, strong: true },
    { label: "2PT", title: "Two-pointers made/attempted", value: (p) => p.two },
    { label: "3PT", title: "Three-pointers made/attempted", value: (p) => p.three },
    { label: "FT", title: "Free throws made/attempted", value: (p) => p.ft },
    { label: "OREB", title: "Offensive rebounds", value: (p) => p.offRebounds },
    { label: "DREB", title: "Defensive rebounds", value: (p) => p.defRebounds },
    { label: "REB", title: "Total rebounds", value: (p) => p.rebounds },
    { label: "AST", title: "Assists", value: (p) => p.assists },
    { label: "STL", title: "Steals", value: (p) => p.steals },
    { label: "BLK", title: "Blocks", value: (p) => p.blocks },
    { label: "BLKA", title: "Blocks against", value: (p) => p.blocksAgainst },
    { label: "TO", title: "Turnovers", value: (p) => p.turnovers },
    { label: "PF", title: "Fouls committed", value: (p) => p.foulsCommitted },
    { label: "FD", title: "Fouls drawn", value: (p) => p.foulsDrawn },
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
    pir,
  ],
};

const legends: Record<BoxView, string> = {
  Traditional: "● On court · * Starter · Team totals include team rebounds. Flags can remain set after the game.",
  Advanced:
    "eFG% counts a three as 1.5 field goals · TS% adds free throws (0.44 of a possession each) · USG% is the share of team possessions a player used while on court · — nothing to divide by.",
};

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

function PlayerRow({ p, view, team, total = false }: { p: Player; view: BoxView; team: Player; total?: boolean }) {
  const advanced = advancedStats(p, total ? undefined : team);
  const cell = total ? `${compactTdClass} border-t-2 border-t-base-300 font-bold` : compactTdClass;
  return (
    <tr className="hover:bg-base-200/60">
      <td className={`${cell} min-w-44`}>
        <span className="inline-block w-6 text-[0.7rem] text-base-content/60">{p.number}</span>
        {p.playing && (
          <i className="mr-1.5 inline-block size-1.5 rounded-full bg-success align-middle" aria-label="On court" />
        )}
        {p.name}
        {p.starter ? " *" : ""}
      </td>
      {columns[view].map((c) => (
        <StatCell
          key={c.label}
          value={total && c === minutes ? "" : c.value(p, advanced)}
          className={c.strong ? `${cell} font-black text-primary` : cell}
          still={c.clock}
        />
      ))}
    </tr>
  );
}

const toggleClass = "tab focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary";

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
  return (
    <Panel>
      <PanelTitle title="Player statistics">
        <div className="flex flex-wrap gap-x-4 gap-y-2">
          <div className="tab-strip tab-level-2 border-b-0" role="group" aria-label="Statistics">
            {boxViews.map((v) => (
              <button className={toggleClass} aria-pressed={view === v} key={v} onClick={() => onView(v)}>
                {v}
              </button>
            ))}
          </div>
          <div className="tab-strip tab-level-2 border-b-0" role="group" aria-label="Team">
            {[0, 1].map((i) => (
              <button className={toggleClass} aria-pressed={team === i} key={i} onClick={() => onTeam(i)}>
                {sideCodes(h)[i]}
              </button>
            ))}
          </div>
        </div>
      </PanelTitle>
      {box?.[team] ? (
        <>
          <h4 className="micro-label mb-2">{box[team].name}</h4>
          <div className="overflow-x-auto">
            <table className={`${tableClass} data-table-sticky`} data-testid="box-table">
              <thead>
                <tr>
                  <th className={compactThClass}>Player</th>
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
                {box[team].players.map((p, i) => (
                  <PlayerRow key={p.id || i} p={p} view={view} team={box[team].totals} />
                ))}
              </tbody>
              <tfoot>
                <PlayerRow key={`${game.key}:${team}`} p={box[team].totals} view={view} team={box[team].totals} total />
              </tfoot>
            </table>
          </div>
          <p className="mt-2 text-xs leading-relaxed text-base-content/60">{legends[view]}</p>
        </>
      ) : (
        <Empty text="Waiting for box score data. Last valid statistics are retained during interruptions." />
      )}
    </Panel>
  );
}
