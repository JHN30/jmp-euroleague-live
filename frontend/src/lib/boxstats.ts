import type { Header, Player, TeamBox } from "../../../shared/model.ts";

export const boxViews = ["Traditional", "Advanced"] as const;
export type BoxView = (typeof boxViews)[number];

/** A box score line's derived shooting and usage figures, formatted for the table; "-" where the inputs give nothing to divide by. */
export type AdvancedStats = { fg: string; fgPct: string; efgPct: string; tsPct: string; usgPct: string; astTo: string };

/** Made and attempted from the adapter's "made/attempted" text. */
export function shots(pair: string) {
  const [made, attempted] = pair.split("/").map(Number);
  return { made: made || 0, attempted: attempted || 0 };
}

/** Minutes played from the feed's "mm:ss"; 0 for "DNP", "-", the feed's "—", or anything else. */
export function minutesPlayed(minutes: string) {
  const m = minutes.match(/^(\d+):(\d{2})$/);
  return m ? Number(m[1]) + Number(m[2]) / 60 : 0;
}

const percent = (part: number, whole: number) => (whole > 0 ? ((100 * part) / whole).toFixed(1) : "-");

/** Field goals, free-throw attempts, and turnovers: the inputs every usage and efficiency figure shares. */
export function totals(p: Player) {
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
 * Which team is ahead on one of `teamLine`'s stats, given both teams' shown values: 0 home, 1 away, null for a tie or a
 * value that is not a number ("-"). Turnovers: fewer is better.
 */
export function teamAhead(label: string, home: string, away: string): 0 | 1 | null {
  const a = Number.parseFloat(home),
    b = Number.parseFloat(away);
  if (!Number.isFinite(a) || !Number.isFinite(b) || a === b) return null;
  return (label === "TO" ? a < b : a > b) ? 0 : 1;
}

/** A player the feed lists as not having played: the minutes column reads "DNP". */
export const didNotPlay = (p: Player) => p.minutes === "DNP";

/**
 * A team's players for the box score: the starters, then the bench, each in the feed's order, then those who did not
 * play.
 */
export const boxOrder = (players: Player[]) => {
  const played = players.filter((p) => !didNotPlay(p));
  return [...played.filter((p) => p.starter), ...played.filter((p) => !p.starter), ...players.filter(didNotPlay)];
};

/**
 * A box score value as a number to sort by, highest first: a count as it is, made/attempted by made then attempted,
 * minutes "mm:ss" as seconds, a percentage or ratio as its number; "-" (and the feed's "—") and blanks below everything.
 */
export function sortKey(value: string | number): number {
  if (typeof value === "number") return value;
  let m = /^(\d+)\/(\d+)$/.exec(value);
  if (m) return Number(m[1]) * 1000 + Number(m[2]);
  m = /^(\d+):(\d{2})$/.exec(value);
  if (m) return Number(m[1]) * 60 + Number(m[2]);
  const n = Number(value);
  return value.trim() !== "" && Number.isFinite(n) ? n : Number.NEGATIVE_INFINITY;
}

/** The box score's players sorted by one column, highest first; ties keep `boxOrder`, and who did not play stays last. */
export function sortedBy(players: Player[], value: (p: Player) => string | number) {
  const ordered = boxOrder(players);
  const played = ordered.filter((p) => !didNotPlay(p));
  return [...played.sort((a, b) => sortKey(value(b)) - sortKey(value(a))), ...ordered.filter(didNotPlay)];
}

/** The counting columns whose team leader the box score marks. */
export const leaderStats = ["points", "rebounds", "assists", "steals", "blocks", "pir"] as const;
export type LeaderStat = (typeof leaderStats)[number];

/** Each counting column's highest value among a team's players, when it is above zero; tied players all hold it. */
export function columnLeaders(players: Player[]): Partial<Record<LeaderStat, number>> {
  const leaders: Partial<Record<LeaderStat, number>> = {};
  for (const stat of leaderStats) {
    const best = Math.max(0, ...players.map((p) => p[stat]));
    if (best > 0) leaders[stat] = best;
  }
  return leaders;
}

/** A team at a glance for the dashboard, from its totals row: whole-number shooting percentages, then counting totals. */
export function teamLine(team: Player | undefined): { label: string; value: string }[] {
  const pct = ({ made, attempted }: { made: number; attempted: number }) =>
    attempted > 0 ? `${Math.round((100 * made) / attempted)}%` : "-";
  const own = team && totals(team);
  return [
    { label: "FG", value: own ? pct({ made: own.fgm, attempted: own.fga }) : "-" },
    { label: "3P", value: team ? pct(shots(team.three)) : "-" },
    ...(
      [
        ["REB", "rebounds"],
        ["AST", "assists"],
        ["STL", "steals"],
        ["BLK", "blocks"],
        ["TO", "turnovers"],
      ] as const
    ).map(([label, key]) => ({ label, value: team ? String(team[key]) : "-" })),
  ];
}

/**
 * FG, FG%, eFG%, TS%, USG%, and AST/TO for one line. `team` is the team's totals row; without it (the totals row itself)
 * usage is "-". USG% = 100 · (FGA + 0.44·FTA + TO) · (team minutes / 5) / (minutes · (team FGA + 0.44·team FTA + team TO)).
 */
export function advancedStats(p: Player, team?: Player): AdvancedStats {
  const own = totals(p);
  const possessions = own.fga + 0.44 * own.fta + p.turnovers;
  let usgPct = "-";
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
    astTo: p.turnovers > 0 ? (p.assists / p.turnovers).toFixed(1) : "-",
  };
}

/**
 * A side-by-side team statistic; null where there is nothing to show. `decimals` fixes how many the value shows,
 * `detail` is small text beside each side's value (made/attempted), `note` and `hint` are explanations behind an
 * asterisk on the label. `better` marks the side with the higher or lower value, `display` replaces the shown values,
 * and a `shared` row is one game-wide value (`home`) shown beside its label without a share bar.
 */
export type StatRow = {
  label: string;
  home: number | null;
  away: number | null;
  decimals?: number;
  detail?: [string, string];
  note?: string;
  better?: "high" | "low";
  display?: [string, string];
  shared?: true;
  hint?: string;
  /** Each team's top players for the stat ("C. Jones 7 · A. Lakic 6"), shown when the row is opened. */
  leaders?: [string, string];
  /** A shorter label for phones ("Off. rebounds"). */
  short?: string;
};

/** Why Header's team fouls differ from the box score's: shown once, on the row's asterisk. */
export const TEAM_FOULS_HINT = "Includes technical and unsportsmanlike fouls, which the box score leaves out.";
export type StatGroup = { title: string; rows: StatRow[] };

const ratio = (made: number, attempted: number) => (attempted > 0 ? Math.round((1000 * made) / attempted) / 10 : null);

/**
 * The Overview's headline team statistics in groups, from the box score totals plus Header's team fouls once it reports
 * them; each row says which side is better (fewer turnovers and team fouls). Header's team fouls also count technical
 * and unsportsmanlike fouls, which the box score leaves out.
 */
export function teamStatGroups(box: TeamBox[] | undefined, header: Header | undefined): StatGroup[] {
  if (!box || box.length < 2) return [];
  const [home, away] = box.map((t) => t.totals);
  const count = (label: string, value: (p: Player) => number, better: "high" | "low" = "high"): StatRow => ({
    label,
    home: value(home),
    away: value(away),
    better,
  });
  const pct = (label: string, value: (p: Player) => { made: number; attempted: number }): StatRow => {
    const [a, b] = [home, away].map(value);
    return {
      label,
      home: ratio(a.made, a.attempted),
      away: ratio(b.made, b.attempted),
      decimals: 1,
      detail: [`${a.made}/${a.attempted}`, `${b.made}/${b.attempted}`],
      better: "high",
    };
  };
  const split = (p: Player) => `${p.offRebounds} off, ${p.defRebounds} def`;
  const fouls = header?.fouls;
  return [
    {
      title: "Shooting",
      rows: [
        pct("Field goals %", (p) => {
          const t = totals(p);
          return { made: t.fgm, attempted: t.fga };
        }),
        pct("Two-pointers %", (p) => shots(p.two)),
        pct("Three-pointers %", (p) => shots(p.three)),
        pct("Free throws %", (p) => shots(p.ft)),
      ],
    },
    {
      title: "Rebounds",
      rows: [{ ...count("Rebounds", (p) => p.rebounds), detail: [split(home), split(away)] }],
    },
    {
      title: "Playmaking and defense",
      rows: [
        count("Assists", (p) => p.assists),
        count("Steals", (p) => p.steals),
        count("Blocks", (p) => p.blocks),
        count("Turnovers", (p) => p.turnovers, "low"),
      ],
    },
    {
      title: "Fouls and PIR",
      rows: [
        ...(fouls && (fouls[0] !== null || fouls[1] !== null)
          ? [{ label: "Team fouls", home: fouls[0], away: fouls[1], better: "low" as const, hint: TEAM_FOULS_HINT }]
          : []),
        count("PIR", (p) => p.pir),
      ],
    },
  ];
}
