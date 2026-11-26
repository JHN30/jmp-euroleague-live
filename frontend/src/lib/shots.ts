import type { Header, Shot } from "../../../shared/model.ts";
import type { StatRow } from "./boxstats.ts";
import { plotPosition } from "./court.ts";
import { hasLocation, isFieldGoal, summarizeZones, type ShotZone, type ZoneRow } from "./zones.ts";

export type ChartShot = {
  id: string;
  side: "home" | "away";
  made: boolean;
  // Position in the landscape picture frame (see `toScreen`).
  x: number;
  y: number;
  label: string;
};

const kind = (action: string) => (action.startsWith("3") ? "3PT" : "2PT");

// The located field goals of both teams as chart markers. Free throws, shots without a location and shots of any
// other team code are left out.
export function chartShots(shots: Shot[], header: Pick<Header, "homeCode" | "awayCode">): ChartShot[] {
  const out: ChartShot[] = [];
  for (const s of shots) {
    if (!isFieldGoal(s) || !hasLocation(s)) continue;
    const side = s.team === header.homeCode ? "home" : s.team === header.awayCode ? "away" : null;
    if (!side) continue;
    const made = s.action.endsWith("M");
    const { x, y } = plotPosition(s.x!, s.y!);
    out.push({ id: s.id, side, made, x, y, label: `${s.player}, ${s.clock}, ${kind(s.action)} ${made ? "made" : "missed"}` });
  }
  return out;
}

// A game minute's period: minutes 1 to 10 are Q1, ..., 31 to 40 Q4, then five minutes per overtime (41 to 45 is OT1).
export function shotPeriod(minute: number): string {
  const m = Math.max(1, minute);
  return m <= 40 ? `Q${Math.ceil(m / 10)}` : `OT${Math.ceil((m - 40) / 5)}`;
}

const periodOrder = (label: string) => (label.startsWith("OT") ? 4 : 0) + Number(label.replace(/^\D+/, ""));

/** The periods with at least one shot, in game order. */
export const shotPeriods = (shots: Pick<Shot, "minute">[]) =>
  [...new Set(shots.map((s) => shotPeriod(s.minute)))].sort((a, b) => periodOrder(a) - periodOrder(b));

/** A team's shots in the chosen period (null for all) and of the chosen player (null for all). */
export const selectShots = (shots: Shot[], team: string, period: string | null, player: string | null) =>
  shots.filter((s) => s.team === team && (!period || shotPeriod(s.minute) === period) && (!player || s.player === player));

export type MadeAttempted = { made: number; attempted: number };
const made = (s: Pick<Shot, "action">) => s.action.endsWith("M");
const count = (shots: Pick<Shot, "action">[]): MadeAttempted => ({ made: shots.filter(made).length, attempted: shots.length });

export type Shooter = MadeAttempted & { player: string };

/**
 * Everyone on `team` who tried a field goal in the game, with their field goals in `period` (null for all), most
 * attempts first. A player without a shot in the period stays listed at 0/0.
 */
export function shooters(fieldGoals: Shot[], team: string, period: string | null): Shooter[] {
  const mine = fieldGoals.filter((s) => s.team === team);
  const names = [...new Set(mine.map((s) => s.player))];
  return names
    .map((player) => ({ player, ...count(selectShots(mine, team, period, player)) }))
    .sort((a, b) => b.attempted - a.attempted || b.made - a.made || a.player.localeCompare(b.player));
}

const AREAS: [string, ShotZone[]][] = [
  ["At the rim", ["Restricted area"]],
  ["Paint", ["In the paint"]],
  ["Mid-range", ["Left corner mid-range", "Left wing mid-range", "Central mid-range", "Right wing mid-range", "Right corner mid-range"]],
  ["Corner 3", ["Left corner 3", "Right corner 3"]],
  ["Above-the-break 3", ["Left wing 3", "Top of the key 3", "Right wing 3", "Deep 3"]],
];

const pct = ({ made, attempted }: MadeAttempted) => (attempted ? (100 * made) / attempted : null);

/** Five comparison rows from the zones of each team's located field goals: percentage, made/attempted, better side. */
export function areaRows(home: Shot[], away: Shot[]): StatRow[] {
  const [h, a] = [summarizeZones(home), summarizeZones(away)];
  const sum = (rows: ZoneRow[], zones: ShotZone[]): MadeAttempted =>
    rows.filter((r) => zones.includes(r.zone)).reduce((n, r) => ({ made: n.made + r.made, attempted: n.attempted + r.attempts }), { made: 0, attempted: 0 });
  return AREAS.map(([label, zones]) => {
    const sides = [sum(h, zones), sum(a, zones)] as const;
    const [hp, ap] = sides.map(pct);
    const text = (p: number | null) => (p === null ? "-" : `${p.toFixed(1)}%`);
    return {
      label,
      home: hp,
      away: ap,
      better: "high",
      display: [text(hp), text(ap)],
      detail: [`${sides[0].made}/${sides[0].attempted}`, `${sides[1].made}/${sides[1].attempted}`],
    };
  });
}

/** "26-38 (68.4%)"; a shot type never tried reads "0-0 (-)". */
export const shootingLine = ({ made, attempted }: MadeAttempted) =>
  `${made}-${attempted} (${attempted ? `${((100 * made) / attempted).toFixed(1)}%` : "-"})`;

/** 2PT and 3PT made/attempted and eFG% (one decimal, or "-") of a set of field goals. */
export function shootingFigures(fieldGoals: Pick<Shot, "action">[]) {
  const two = count(fieldGoals.filter((s) => s.action.startsWith("2")));
  const three = count(fieldGoals.filter((s) => s.action.startsWith("3")));
  const fga = two.attempted + three.attempted;
  const efg = fga ? ((100 * (two.made + 1.5 * three.made)) / fga).toFixed(1) : "-";
  return { two, three, efg };
}
