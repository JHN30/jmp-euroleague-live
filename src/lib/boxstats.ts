import type { Player } from "../../shared/model.ts";

export const boxViews = ["Traditional", "Advanced"] as const;
export type BoxView = (typeof boxViews)[number];

/** A box score line's derived shooting and usage figures, formatted for the table; "—" where the inputs give nothing to divide by. */
export type AdvancedStats = { fg: string; fgPct: string; efgPct: string; tsPct: string; usgPct: string; astTo: string };

/** Made and attempted from the adapter's "made/attempted" text. */
function shots(pair: string) {
  const [made, attempted] = pair.split("/").map(Number);
  return { made: made || 0, attempted: attempted || 0 };
}

/** Minutes played from the feed's "mm:ss"; 0 for "DNP", "—", or anything else. */
export function minutesPlayed(minutes: string) {
  const m = minutes.match(/^(\d+):(\d{2})$/);
  return m ? Number(m[1]) + Number(m[2]) / 60 : 0;
}

const percent = (part: number, whole: number) => (whole > 0 ? ((100 * part) / whole).toFixed(1) : "—");

/** Field goals, free-throw attempts, and turnovers: the inputs every usage and efficiency figure shares. */
function totals(p: Player) {
  const two = shots(p.two),
    three = shots(p.three);
  return {
    fgm: two.made + three.made,
    fga: two.attempted + three.attempted,
    threes: three.made,
    fta: shots(p.ft).attempted,
  };
}

/**
 * FG, FG%, eFG%, TS%, USG%, and AST/TO for one line. `team` is the team's totals row; without it (the totals row itself)
 * usage is "—". USG% = 100 · (FGA + 0.44·FTA + TO) · (team minutes / 5) / (minutes · (team FGA + 0.44·team FTA + team TO)).
 */
export function advancedStats(p: Player, team?: Player): AdvancedStats {
  const own = totals(p);
  const possessions = own.fga + 0.44 * own.fta + p.turnovers;
  let usgPct = "—";
  const minutes = minutesPlayed(p.minutes);
  if (team && minutes > 0) {
    const t = totals(team);
    usgPct = percent(possessions * (minutesPlayed(team.minutes) / 5), minutes * (t.fga + 0.44 * t.fta + team.turnovers));
  }
  return {
    fg: `${own.fgm}/${own.fga}`,
    fgPct: percent(own.fgm, own.fga),
    efgPct: percent(own.fgm + 0.5 * own.threes, own.fga),
    tsPct: percent(p.points, 2 * (own.fga + 0.44 * own.fta)),
    usgPct,
    astTo: p.turnovers > 0 ? (p.assists / p.turnovers).toFixed(1) : "—",
  };
}
