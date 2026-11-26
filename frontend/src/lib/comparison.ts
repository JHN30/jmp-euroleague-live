import type { Comparison, Header, Play, Player, Shot, TeamBox } from "../../../shared/model.ts";
import { shots, TEAM_FOULS_HINT, totals, type StatGroup, type StatRow } from "./boxstats.ts";
import { playerName } from "./events.ts";
import { gameFlow, type Drought, type FlowMoment } from "./flow.ts";
import { gameTime } from "./format.ts";
import { periodColumns } from "./quarters.ts";
import { hasLocation, shotZone } from "./zones.ts";

/** One team's points by shot type, for the stacked bar. */
export type PointsSplit = { two: number; three: number; ft: number; total: number };
/** One stat for the starters and the bench, each as [home, away]; `better` says whether more or fewer wins. */
export type UnitRow = { label: string; starters: [number, number]; bench: [number, number]; better: "high" | "low" };
/** One of the biggest point differences: the team ahead, what it is ("paint"), and both values, the leader's first. */
export type Edge = { team: 0 | 1; what: string; values: [number, number] };
export type TeamComparisonData = { groups: StatGroup[]; split: [PointsSplit, PointsSplit]; units: UnitRow[]; edges: Edge[] };

type Inputs = {
  box: TeamBox[] | undefined;
  header: Header | undefined;
  plays: Play[];
  points: Shot[];
  feed: Comparison | undefined;
  final: boolean;
};

const PAINT = new Set(["Restricted area", "In the paint"]);
const div = (part: number, whole: number, scale = 100) => (whole > 0 ? Math.round((10 * scale * part) / whole) / 10 : null);
const score = ([home, away]: [number, number]) => `${home}–${away}`;

/** Box score team totals in the shape every formula here uses. */
function team(p: Player) {
  const t = totals(p),
    ft = shots(p.ft),
    two = shots(p.two);
  return {
    ...t,
    twoMade: two.made,
    ftm: ft.made,
    fta: ft.attempted,
    possessions: t.fga + 0.44 * ft.attempted - p.offRebounds + p.turnovers,
  };
}

/** Where a run began: the same score with the running team's points taken back. */
function runSpan(run: FlowMoment | null) {
  if (!run) return "";
  const start: [number, number] = [...run.score];
  start[run.team] -= run.size;
  return `${score(start)} → ${score(run.score)}`;
}

/** Where a drought began, short enough to sit beside its length on a laptop: "from Q4 3:04". */
const droughtStart = (d: Drought | null) => (d ? `from ${d.from.period} ${d.from.clock.replace(/^0/, "")}` : "");

/** Each team's top two players for a stat, "C. Jones 7 · A. Lakic 6", leaving out zeros; ties keep box order. */
function leadersOf(sides: TeamBox[], value: (p: Player) => number): [string, string] {
  return sides.map((t) =>
    t.players
      .map((p) => ({ name: playerName(p.name), v: value(p) }))
      .filter((p) => p.v > 0)
      .sort((a, b) => b.v - a.v)
      .slice(0, 2)
      .map((p) => `${p.name} ${p.v}`)
      .join(" · "),
  ) as [string, string];
}

/** Each team's highest-scoring period: its points and the period's label; null before any period has points. */
function bestPeriods(box: TeamBox[]) {
  const columns = periodColumns(box);
  return box.slice(0, 2).map((t) => {
    let best: { points: number; label: string } | null = null;
    for (const { key, label } of columns) {
      const points = t.quarters[key] ?? 0;
      if (points > (best?.points ?? 0)) best = { points, label };
    }
    return best;
  });
}

/**
 * The Team comparison tab's groups, from box score totals and starter flags, Header's team fouls, made twos located in
 * the paint, the shooting graphic feed's rows, and the game flow. Starters vs bench leaves the team turnovers out of
 * both units (the Comparison feed adds them to the bench). Possessions = FGA + 0.44·FTA − OREB + TOV.
 */
export function comparisonGroups({ box, header, plays, points, feed, final }: Inputs): TeamComparisonData | null {
  if (!box || box.length < 2 || !header) return null;
  const sides = box.slice(0, 2);
  const [home, away] = sides.map((t) => t.totals);
  const [h, a] = [home, away].map(team);
  const both = <T,>(f: (p: Player, t: ReturnType<typeof team>, side: 0 | 1) => T): [T, T] => [f(home, h, 0), f(away, a, 1)];
  const row = (label: string, [hv, av]: [number | null, number | null], extra: Partial<StatRow> = {}): StatRow => ({
    label,
    home: hv,
    away: av,
    ...extra,
  });
  const pct = (label: string, f: (t: ReturnType<typeof team>, p: Player) => { made: number; attempted: number }) => {
    const [x, y] = both((p, t) => f(t, p));
    return row(label, [div(x.made, x.attempted), div(y.made, y.attempted)], {
      decimals: 1,
      better: "high",
      detail: [`${x.made}/${x.attempted}`, `${y.made}/${y.attempted}`],
    });
  };

  const codes = [header.homeCode, header.awayCode];
  const paint = codes.map(
    (code) => 2 * points.filter((s) => s.team === code && s.action === "2FGM" && PAINT.has(shotZone(s) ?? "")).length,
  ) as [number, number];
  const unplaced = points.filter((s) => s.action === "2FGM" && !hasLocation(s)).length;
  const fromFeed = (label: string): [number | null, number | null] => {
    const r = feed?.find((x) => x.label === label);
    return r ? [r.home, r.away] : [null, null];
  };
  const unit = (starter: boolean, value: (p: Player) => number) =>
    sides.map((t) => t.players.filter((p) => p.starter === starter).reduce((s, p) => s + value(p), 0)) as [number, number];

  const flow = gameFlow(plays, final);
  const droughts: [number, number] = [flow.droughts[0]?.seconds ?? 0, flow.droughts[1]?.seconds ?? 0];
  const periods = bestPeriods(box);
  const fouls = header.fouls;
  const split = both((p, t) => ({ two: 2 * t.twoMade, three: 3 * t.threes, ft: t.ftm, total: p.points }));
  const lead = (value: (p: Player) => number) => ({ leaders: leadersOf(sides, value) });
  const units = (
    [
      ["Points", (p: Player) => p.points, "high"],
      ["Rebounds", (p: Player) => p.rebounds, "high"],
      ["Assists", (p: Player) => p.assists, "high"],
      ["Steals", (p: Player) => p.steals, "high"],
      ["Turnovers", (p: Player) => p.turnovers, "low"],
    ] as const
  ).map(([label, value, better]): UnitRow => ({ label, starters: unit(true, value), bench: unit(false, value), better }));
  // The biggest point differences, largest first; a tie keeps this order, and a level one is left out.
  const edges = (
    [
      ["paint", paint],
      ["fast breaks", fromFeed("Fast-break points")],
      ["second chances", fromFeed("Second-chance points")],
      ["off turnovers", fromFeed("Points off turnovers")],
      ["bench", units[0].bench],
      ["threes", [split[0].three, split[1].three]],
      ["free throws", [split[0].ft, split[1].ft]],
    ] as [string, [number | null, number | null]][]
  )
    .flatMap(([what, [h, a]]) => (h === null || a === null || h === a ? [] : [{ what, h, a }]))
    .sort((x, y) => Math.abs(y.h - y.a) - Math.abs(x.h - x.a))
    .slice(0, 3)
    .map(({ what, h, a }): Edge => ({ team: h > a ? 0 : 1, what, values: h > a ? [h, a] : [a, h] }));
  const foulsDiffer = (fouls[0] !== null || fouls[1] !== null) && (fouls[0] !== home.foulsCommitted || fouls[1] !== away.foulsCommitted);

  return {
    split,
    units,
    edges,
    groups: [
      {
        title: "Where the points came from",
        rows: [
          row("Points in the paint", paint, {
            better: "high",
            note: unplaced ? `${unplaced} made ${unplaced === 1 ? "two" : "twos"} without a location left out` : undefined,
          }),
          row("Fast-break points", fromFeed("Fast-break points"), { better: "high" }),
          row("Second-chance points", fromFeed("Second-chance points"), { better: "high" }),
          row("Points off turnovers", fromFeed("Points off turnovers"), { better: "high" }),
        ],
      },
      {
        title: "Four factors",
        rows: [
          row("Effective FG %", both((_, t) => div(t.fgm + 0.5 * t.threes, t.fga)), { decimals: 1, better: "high" }),
          row("Turnover %", both((p, t) => div(p.turnovers, t.possessions)), { decimals: 1, better: "low" }),
          row(
            "Offensive rebound %",
            both((p, _, side) => div(p.offRebounds, p.offRebounds + (side ? home : away).defRebounds)),
            { decimals: 1, better: "high" },
          ),
          row("Free-throw rate", both((_, t) => div(t.fta, t.fga)), {
            decimals: 1,
            better: "high",
            note: "Free throws per 100 shots",
          }),
        ],
      },
      {
        title: "Efficiency",
        rows: [
          row("Possessions", both((_, t) => Math.round(t.possessions * 10) / 10), { decimals: 1 }),
          row("Points per 100 possessions", both((p, t) => div(p.points, t.possessions)), { decimals: 1, better: "high" }),
          row("True shooting %", both((p, t) => div(p.points, 2 * (t.fga + 0.44 * t.fta))), { decimals: 1, better: "high" }),
          pct("Field goals %", (t) => ({ made: t.fgm, attempted: t.fga })),
          pct("Two-pointers %", (_, p) => shots(p.two)),
          pct("Three-pointers %", (_, p) => shots(p.three)),
          pct("Free throws %", (_, p) => shots(p.ft)),
          row("Three-point attempt rate", both((p, t) => div(shots(p.three).attempted, t.fga)), {
            decimals: 1,
            note: "Share of field-goal attempts taken from three",
          }),
          row("PIR", both((p) => p.pir), { better: "high", ...lead((p) => p.pir) }),
        ],
      },
      {
        title: "Rebounds, ball control, and fouls",
        rows: [
          row("Offensive rebounds", both((p) => p.offRebounds), { better: "high", ...lead((p) => p.offRebounds) }),
          row("Defensive rebounds", both((p) => p.defRebounds), { better: "high", ...lead((p) => p.defRebounds) }),
          row("Total rebounds", both((p) => p.rebounds), { better: "high", ...lead((p) => p.rebounds) }),
          row("Assists", both((p) => p.assists), { better: "high", ...lead((p) => p.assists) }),
          row("Assists per turnover", both((p) => div(p.assists, p.turnovers, 1)), { decimals: 1, better: "high" }),
          row("Assisted field goals %", both((p, t) => div(p.assists, t.fgm)), { decimals: 1, better: "high" }),
          row("Steals", both((p) => p.steals), { better: "high", ...lead((p) => p.steals) }),
          row("Turnovers", both((p) => p.turnovers), { better: "low", ...lead((p) => p.turnovers) }),
          row("Blocks", both((p) => p.blocks), { better: "high", ...lead((p) => p.blocks) }),
          row("Fouls committed", both((p) => p.foulsCommitted), { better: "low", ...lead((p) => p.foulsCommitted) }),
          // Header's team fouls only when they differ from the box score's (technical and unsportsmanlike fouls).
          ...(foulsDiffer ? [row("Team fouls", fouls, { better: "low", hint: TEAM_FOULS_HINT })] : []),
        ],
      },
      {
        title: "Starters vs bench",
        rows: [],
      },
      {
        title: "Game control",
        rows: [
          row("Largest lead", [flow.leads[0]?.size ?? 0, flow.leads[1]?.size ?? 0], {
            better: "high",
            detail: [0, 1].map((i) => {
              const l = flow.leads[i];
              return l ? `${l.period} ${l.clock}` : "";
            }) as [string, string],
          }),
          row("Biggest run", [flow.runs[0]?.size ?? 0, flow.runs[1]?.size ?? 0], {
            better: "high",
            detail: [runSpan(flow.runs[0]), runSpan(flow.runs[1])],
          }),
          row("Time leading", [flow.leading.home, flow.leading.away], {
            better: "high",
            display: [gameTime(flow.leading.home), gameTime(flow.leading.away)],
          }),
          row("Lead changes", [flow.changes, null], { shared: true }),
          row("Ties", [flow.ties, null], { shared: true }),
          row("Longest drought", droughts, {
            better: "low",
            display: [gameTime(droughts[0]), gameTime(droughts[1])],
            detail: [droughtStart(flow.droughts[0]), droughtStart(flow.droughts[1])],
            note: "The longest stretch of game time without a point, and when it began",
          }),
          row("Best period", [periods[0]?.points ?? null, periods[1]?.points ?? null], {
            better: "high",
            detail: [periods[0]?.label ?? "", periods[1]?.label ?? ""],
          }),
          row("Timeouts taken", header.timeouts),
        ],
      },
    ],
  };
}
