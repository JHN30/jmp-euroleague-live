import { Fragment } from "react";
import type { GameState } from "../../../shared/model.ts";
import { comparisonGroups, type Edge, type PointsSplit, type UnitRow } from "../lib/comparison.ts";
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
          {/* Phones: the parts as text, since the bar has no room for them. */}
          <p className="col-start-2 col-end-4 -mt-1 text-[0.7rem] font-semibold tabular-nums text-base-content/70 sm:hidden" data-testid="points-text">
            {parts.map(([k, label]) => `${label} ${s[k]}`).join(" · ")}
          </p>
        </div>
      ))}
    </div>
  );
}

/** The better of two values: 0 or 1, or -1 on a tie. */
const better = ([a, b]: [number, number], dir: "high" | "low") => (a === b ? -1 : (a > b) === (dir === "high") ? 0 : 1);

/**
 * Starters and bench side by side: Points, Rebounds, Assists, Steals, and Turnovers, each team's value under its code,
 * a dot on the better one of each pair.
 */
function UnitsTable({ units, codes }: { units: UnitRow[]; codes: [string, string] }) {
  const head = "micro-label px-1 text-center text-[0.65rem]";
  const pair = (values: [number, number], dir: "high" | "low", first: boolean) => {
    const best = better(values, dir);
    return values.map((v, side) => (
      <td key={side} className={`h-[23px] px-1 text-right text-sm font-extrabold ${side ? "text-secondary" : "text-primary"} ${first && side ? "pr-3" : ""}`}>
        {best === side && <i className="mr-1 inline-block size-1.5 rounded-full bg-current align-middle" data-testid="better" aria-label="better" />}
        {v}
      </td>
    ));
  };
  return (
    <table className="w-full tabular-nums" data-testid="units">
      <thead>
        <tr>
          <td />
          <th colSpan={2} className={`${head} pr-3`}>
            Starters
          </th>
          <th colSpan={2} className={head}>
            Bench
          </th>
        </tr>
        <tr className="text-right text-xs font-extrabold">
          <td />
          {[0, 1, 0, 1].map((side, i) => (
            <th key={i} className={`px-1 ${side ? "text-secondary" : "text-primary"} ${i === 1 ? "pr-3" : ""}`}>
              {codes[side]}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {units.map((u) => (
          <tr key={u.label} className="border-t border-base-300/60">
            <th className="text-left text-xs font-semibold text-base-content/70">{u.label}</th>
            {pair(u.starters, u.better, true)}
            {pair(u.bench, u.better, false)}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/** "PAR vs CZV · Biggest edges: CZV bench 57-42 · PAR paint 46-34 · …", each code in its team colour. */
function Heading({ codes, edges }: { codes: [string, string]; edges: Edge[] }) {
  const code = (side: number) => <span className={`font-extrabold ${side ? "text-secondary" : "text-primary"}`}>{codes[side]}</span>;
  return (
    <h2 className="px-1 text-sm/5 font-bold tracking-tight" data-testid="edges">
      {code(0)} vs {code(1)}
      {edges.length > 0 && (
        <span className="font-semibold text-base-content/80">
          <span className="text-base-content/50"> · </span>Biggest edges:{" "}
          {edges.map((e, i) => (
            <Fragment key={e.what}>
              {i > 0 && <span className="text-base-content/50"> · </span>}
              <span className="whitespace-nowrap">
                {code(e.team)} {e.what} <span className="tabular-nums">{e.values.join("-")}</span>
              </span>
            </Fragment>
          ))}
        </span>
      )}
    </h2>
  );
}

/** Below xl, by group: points, game control, four factors, efficiency, rebounds, then starters vs bench. */
const order = ["max-xl:order-1", "max-xl:order-3", "max-xl:order-4", "max-xl:order-5", "max-xl:order-6", "max-xl:order-2"];

const notes: Record<string, string> = {
  "Where the points came from": "Twos, threes, and free throws, then where the points were scored",
  "Four factors": "Shooting, turnovers, offensive rebounding, and free throws: the four things that decide most games",
  Efficiency: "Possessions estimated from the box score; points per 100 of them",
  "Rebounds, ball control, and fouls": "Box score totals; a dot marks the better side. Tap a stat for its top players",
  "Starters vs bench": "From the box score's starters; team rebounds and turnovers are left out of both",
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
  // Three stacks of two panels from xl, the lower panel stretching so the columns end level; below that the six panels
  // flow through one grid, points first and game control second (`order`).
  const columns = [
    [0, 2],
    [1, 3],
    [4, 5],
  ];
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-2" data-testid="team-comparison">
      {h && <Heading codes={h.tvCodes} edges={data?.edges ?? []} />}
      {data && h ? (
        <div className="grid gap-2 lg:grid-cols-2 xl:grid-cols-3">
          {columns.map((column) => (
            <div key={column[0]} className="contents xl:grid xl:grid-rows-[auto_1fr] xl:gap-2" data-testid="comparison-column">
              {column.map((i) => {
                const g = data.groups[i];
                return (
                  <Panel key={g.title} className={order[i]}>
                    <div data-testid="comparison-group">
                      <PanelTitle title={g.title} note={notes[g.title]} />
                      {i === 0 && <PointsBars split={data.split} codes={h.tvCodes} />}
                      {i === 4 ? <UnitsTable units={data.units} codes={h.tvCodes} /> : <Compare rows={g.rows} compact codes={h.tvCodes} />}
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
