import type { Comparison, Header, Play, Player, Shot, TeamBox } from "../../../shared/model.ts";
import { shots, TEAM_FOULS_HINT, totals, type StatGroup, type StatRow } from "./boxstats.ts";
import { elapsedSeconds, gameFlow, type FlowMoment } from "./flow.ts";
import { gameTime } from "./format.ts";
import { periodColumns } from "./quarters.ts";
import { hasLocation, shotZone } from "./zones.ts";

/** One team's points by shot type, for the stacked bar. */
export type PointsSplit = { two: number; three: number; ft: number; total: number };
export type TeamComparisonData = { groups: StatGroup[]; split: [PointsSplit, PointsSplit] };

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

/**
 * Each team's longest stretch of game time without scoring, in seconds: from the tip to its first points, between its
 * scoring plays, and from its last points to `end`.
 */
export function longestDroughts(plays: Play[], end: number): [number, number] {
  const longest: [number, number] = [0, 0],
    since: [number, number] = [0, 0];
  let prev: [number, number] = [0, 0];
  for (const play of plays) {
    const seconds = elapsedSeconds(play);
    if (!play.score || seconds === undefined) continue;
    for (const side of [0, 1] as const) {
      if (play.score[side] <= prev[side]) continue;
      longest[side] = Math.max(longest[side], seconds - since[side]);
      since[side] = seconds;
    }
    prev = play.score;
  }
  return [Math.max(longest[0], end - since[0]), Math.max(longest[1], end - since[1])];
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
  const droughts = longestDroughts(plays, flow.end);
  const periods = bestPeriods(box);
  const fouls = header.fouls;
  const split = both((p, t) => ({ two: 2 * t.twoMade, three: 3 * t.threes, ft: t.ftm, total: p.points }));

  return {
    split,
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
          row("PIR", both((p) => p.pir), { better: "high" }),
        ],
      },
      {
        title: "Rebounds, ball control, and fouls",
        rows: [
          row("Offensive rebounds", both((p) => p.offRebounds), { better: "high" }),
          row("Defensive rebounds", both((p) => p.defRebounds), { better: "high" }),
          row("Total rebounds", both((p) => p.rebounds), { better: "high" }),
          row("Assists", both((p) => p.assists), { better: "high" }),
          row("Assists per turnover", both((p) => div(p.assists, p.turnovers, 1)), { decimals: 1, better: "high" }),
          row("Assisted field goals %", both((p, t) => div(p.assists, t.fgm)), { decimals: 1, better: "high" }),
          row("Steals", both((p) => p.steals), { better: "high" }),
          row("Turnovers", both((p) => p.turnovers), { better: "low" }),
          row("Blocks", both((p) => p.blocks), { better: "high" }),
          row("Fouls committed", both((p) => p.foulsCommitted), { better: "low" }),
          ...(fouls[0] !== null || fouls[1] !== null ? [row("Team fouls", fouls, { better: "low", hint: TEAM_FOULS_HINT })] : []),
        ],
      },
      {
        title: "Starters vs bench",
        rows: (
          [
            ["points", (p: Player) => p.points, "high"],
            ["assists", (p: Player) => p.assists, "high"],
            ["steals", (p: Player) => p.steals, "high"],
            ["turnovers", (p: Player) => p.turnovers, "low"],
          ] as const
        ).flatMap(([stat, value, better]) => [
          row(`Starters' ${stat}`, unit(true, value), { better }),
          row(`Bench ${stat}`, unit(false, value), { better }),
        ]),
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
          row("Longest scoring drought", droughts, {
            better: "low",
            display: [gameTime(droughts[0]), gameTime(droughts[1])],
            note: "The longest stretch of game time without a point",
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
