import type { GameState } from "../../shared/model.ts";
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

/** Each team's points as one bar split into twos, threes, and free throws, scaled to the higher score. */
function PointsBars({ split, codes }: { split: [PointsSplit, PointsSplit]; codes: [string, string] }) {
  const top = Math.max(split[0].total, split[1].total, 1);
  return (
    <div className="mb-6 grid gap-3" data-testid="points-split">
      {split.map((s, side) => (
        <div key={side} className="grid grid-cols-[3rem_1fr] items-center gap-3">
          <span className={`text-sm font-black ${side ? "text-secondary" : "text-primary"}`}>{codes[side]}</span>
          <div>
            <div className="flex h-3 gap-0.5 overflow-hidden rounded-full" style={{ width: `${(s.total / top) * 100}%` }}>
              {parts.map(([k], i) => (
                <i key={k} className={`rounded-full ${shades[side][i]}`} style={{ flexGrow: s[k] }} title={`${parts[i][1]} ${s[k]}`} />
              ))}
            </div>
            <p className="mt-1 flex flex-wrap gap-x-3 text-[0.7rem] font-semibold text-base-content/70 tabular-nums">
              {parts.map(([k, label], i) => (
                <span key={k} className="inline-flex items-center gap-1">
                  <i className={`size-2 rounded-full ${shades[side][i]}`} aria-hidden="true" />
                  {label} {s[k]}
                  {s.total > 0 && <span className="text-base-content/50">({Math.round((100 * s[k]) / s.total)}%)</span>}
                </span>
              ))}
              <span className="ml-auto font-bold text-base-content/80">{s.total} pts</span>
            </p>
          </div>
        </div>
      ))}
    </div>
  );
}

const notes: Record<string, string> = {
  "Where the points came from": "Twos, threes, and free throws, then where the points were scored",
  "Four factors": "Shooting, turnovers, offensive rebounding, and free throws: the four things that decide most games",
  Efficiency: "Possessions estimated from the box score; points per 100 of them",
  "Rebounds and ball control": "Box score totals; a dot marks the better side",
  "Starters vs bench": "From the box score's starters; team turnovers are left out of both",
  "Game control": "Leads and runs from play-by-play; fouls from the box score",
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
  return (
    <div className="grid gap-2" data-testid="team-comparison">
      <div className="px-1">
        <p className="eyebrow">Team comparison</p>
        <h2 className="text-base font-bold tracking-tight">
          {h ? `${h.tvCodes[0]} vs ${h.tvCodes[1]}` : "Head to head"}
        </h2>
      </div>
      {data && h ? (
        <div className="grid gap-2 lg:grid-cols-2">
          {data.groups.map((g, i) => (
            <Panel key={g.title}>
              <div data-testid="comparison-group">
                <PanelTitle title={g.title} note={notes[g.title]} />
                {i === 0 && <PointsBars split={data.split} codes={h.tvCodes} />}
                <Compare rows={g.rows} />
                {g.rows.some((r) => r.label === "Team fouls*") && (
                  <p className="mt-4 text-xs leading-relaxed text-base-content/60">
                    * Includes technical and unsportsmanlike fouls, which the box score leaves out.
                  </p>
                )}
              </div>
            </Panel>
          ))}
        </div>
      ) : (
        <Panel>
          <Empty text="Waiting for box score data." />
        </Panel>
      )}
    </div>
  );
}
