import type { GameState, Player } from "../../shared/model.ts";
import { tableClass, tdClass, thClass } from "../lib/styles.ts";
import { Empty, Panel, PanelTitle } from "./ui.tsx";

const columns = ["Player", "MIN", "PTS", "2PT", "3PT", "FT", "REB", "AST", "STL", "BLK", "TO", "PIR", "+/−"];

function PlayerRow({ p, total = false }: { p: Player; total?: boolean }) {
  const values = [
    p.minutes,
    p.points,
    p.two,
    p.three,
    p.ft,
    p.rebounds,
    p.assists,
    p.steals,
    p.blocks,
    p.turnovers,
    p.pir,
    p.plusMinus ?? "—",
  ];
  const cell = total ? `${tdClass} border-t-2 border-t-base-300 font-bold` : tdClass;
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
      {values.map((v, i) => (
        <td key={i} className={i === 1 ? `${cell} font-black text-primary` : cell}>
          {v}
        </td>
      ))}
    </tr>
  );
}

export function BoxScoreTab({
  game,
  team,
  onTeam,
}: {
  game: GameState;
  team: number;
  onTeam: (team: number) => void;
}) {
  const h = game.data.header;
  const box = game.data.boxscore;
  return (
    <Panel>
      <PanelTitle title="Player statistics">
        <div className="tab-strip tab-level-2 border-b-0" role="group" aria-label="Team">
          {[0, 1].map((i) => (
            <button
              className="tab focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary"
              aria-pressed={team === i}
              key={i}
              onClick={() => onTeam(i)}
            >
              {i === 0 ? h?.homeCode || "Home" : h?.awayCode || "Away"}
            </button>
          ))}
        </div>
      </PanelTitle>
      {box?.[team] ? (
        <>
          <h4 className="micro-label mb-3">{box[team].name}</h4>
          <div className="overflow-x-auto">
            <table className={`${tableClass} data-table-sticky`} data-testid="box-table">
              <thead>
                <tr>
                  {columns.map((c) => (
                    <th key={c} className={thClass}>
                      {c}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {box[team].players.map((p, i) => (
                  <PlayerRow key={p.id || i} p={p} />
                ))}
              </tbody>
              <tfoot>
                <PlayerRow p={box[team].totals} total />
              </tfoot>
            </table>
          </div>
          <p className="mt-4 text-xs leading-relaxed text-base-content/60">
            ● Feed IsPlaying flag · * Starter · Team totals include team rebounds. Flags can remain set after the game.
          </p>
        </>
      ) : (
        <Empty text="Waiting for box score data. Last valid statistics are retained during interruptions." />
      )}
    </Panel>
  );
}
