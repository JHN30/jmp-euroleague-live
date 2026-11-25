import type { GameState } from "../../../shared/model.ts";
import { comparisonGroups, type PointsSplit } from "../lib/comparison.ts";
import { Compare } from "./charts.tsx";
import { Empty, Panel, PanelTitle } from "./ui.tsx";

const shades = [
  ["bg-primary", "bg-primary/60", "bg-primary/30"],
  ["bg-secondary", "bg-secondary/60", "bg-secondary/30"],
] as const;
const parts = [
  ["two", "2PT"],
  ["three", "3PT"],
  ["ft", "FT"],
] as const;

const inks = [
  ["text-primary-content", "text-base-content", "text-base-content"],
  ["text-secondary-content", "text-base-content", "text-base-content"],
] as const;

/**
 * Each team's points on one line: its code, one bar split into twos, threes, and free throws (scaled to the higher
 * score) with each part's points written inside, and the total. A part too narrow for its text keeps it in `title`.
 */
function PointsBars({ split, codes }: { split: [PointsSplit, PointsSplit]; codes: [string, string] }) {
  const top = Math.max(split[0].total, split[1].total, 1);
  return (
    <div className="mb-2 grid gap-1.5" data-testid="points-split">
      {split.map((s, side) => (
        <div key={side} className="grid grid-cols-[2.25rem_1fr_1.75rem] items-center gap-2">
          <span className={`text-sm/5 font-extrabold ${side ? "text-secondary" : "text-primary"}`}>{codes[side]}</span>
          <div className="flex h-5 gap-0.5 overflow-hidden rounded-field" style={{ width: `${(s.total / top) * 100}%` }}>
            {parts.map(([k, label], i) => (
              // The text wraps below the 1 px spacer, out of sight, when the part is narrower than it. Below 640 px the parts
              // are too narrow for any label, so only the colours show (the title and the table keep the numbers).
              <span
                key={k}
                className={`flex h-5 basis-0 flex-wrap overflow-hidden text-[0.7rem]/5 font-bold tabular-nums ${shades[side][i]} ${inks[side][i]}`}
                style={{ flexGrow: s[k] }}
                title={`${label} ${s[k]}${s.total > 0 ? ` (${Math.round((100 * s[k]) / s.total)}%)` : ""}`}
              >
                <i className="h-5 w-px shrink-0" aria-hidden="true" />
                <span className="hidden whitespace-nowrap px-1 sm:inline">
                  {label} {s[k]}
                </span>
              </span>
            ))}
          </div>
          <strong className="text-right text-sm/5 font-extrabold tabular-nums">{s.total}</strong>
        </div>
      ))}
    </div>
  );
}

const notes: Record<string, string> = {
  "Where the points came from": "Twos, threes, and free throws, then where the points were scored",
  "Four factors": "Shooting, turnovers, offensive rebounding, and free throws: the four things that decide most games",
  Efficiency: "Possessions estimated from the box score; points per 100 of them",
  "Rebounds, ball control, and fouls": "Box score totals; a dot marks the better side",
  "Starters vs bench": "From the box score's starters; team turnovers are left out of both",
  "Game control": "Leads, runs, and scoring droughts from play-by-play; period points from the box score",
};

/** The two teams side by side: points by source, the four factors, efficiency, rebounds and ball control, units, and game control. */
export function TeamComparisonTab({ game }: { game: GameState }) {
  const h = game.data.header;
  const data = comparisonGroups({
    box: game.data.boxscore,
    header: h,
    plays: game.data.playbyplay?.plays ?? [],
    points: game.data.points ?? [],
    feed: game.data.shootinggraphic,
    final: game.phase === "final",
  });
  // Three stacks of two panels from xl, the lower panel stretching so the columns end level; below that the six panels flow in this order through one grid.
  const columns = [
    [0, 2],
    [1, 3],
    [4, 5],
  ];
  return (
    <div className="grid gap-2" data-testid="team-comparison">
      {h && (
        <h2 className="px-1 text-sm/5 font-bold tracking-tight">
          <span className="font-extrabold text-primary">{h.tvCodes[0]}</span> vs{" "}
          <span className="font-extrabold text-secondary">{h.tvCodes[1]}</span>
        </h2>
      )}
      {data && h ? (
        <div className="grid gap-2 lg:grid-cols-2 xl:grid-cols-3">
          {columns.map((column) => (
            <div key={column[0]} className="contents xl:grid xl:grid-rows-[auto_1fr] xl:gap-2" data-testid="comparison-column">
              {column.map((i) => {
                const g = data.groups[i];
                return (
                  <Panel key={g.title}>
                    <div data-testid="comparison-group">
                      <PanelTitle title={g.title} note={notes[g.title]} />
                      {i === 0 && <PointsBars split={data.split} codes={h.tvCodes} />}
                      <Compare rows={g.rows} />
                    </div>
                  </Panel>
                );
              })}
            </div>
          ))}
        </div>
      ) : (
        <Panel>
          <Empty text="Appears once the game starts." />
        </Panel>
      )}
    </div>
  );
}
