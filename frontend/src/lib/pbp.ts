import type { Play } from "../../../shared/model.ts";
import { gameCounts, ordinal, playerName } from "./events.ts";
import type { Moment } from "./moments.ts";
import { extendRun, RUN_POINTS, type Run } from "./scoring.ts";

/** A sentence piece: plain text, or a player's name (shown bold). */
export type Part = string | { name: string };
/** Game events, scoring plays, other key moments, then everything else, quieter. */
export type PbpLevel = "game" | "score" | "moment" | "routine";
export type PbpRow = {
  /** The first play's id, so a row keeps its identity when its partner play arrives a poll later. */
  id: string;
  plays: Play[];
  period: string;
  clock: string;
  /** Club code; empty for game events. */
  team: string;
  level: PbpLevel;
  parts: Part[];
  detail: string;
  score: [number, number] | null;
  /** Points the row added to its team's score. */
  gained: number;
  tags: string[];
};
export type PeriodDivider = { period: string; points: [number, number]; end: [number, number]; ended: boolean };

/** Two plays recorded for one action sit next to each other, in the same period, at most this far apart on the clock. */
export const PAIR_SECONDS = 4;

const madeFieldGoal = new Set(["2FGM", "3FGM"]);
const missedFieldGoal = new Set(["2FGA", "3FGA"]);
const fouls = new Set(["CM", "OF", "CMU_DI", "CMU_FL", "CMT1", "CMT2"]);
const personalFouls = new Set(["CM", "OF"]);
const isSub = (p: Play) => p.type === "IN" || p.type === "OUT";
const seconds = (clock: string) => {
  const m = /^(\d+):(\d{2})$/.exec(clock);
  return m ? Number(m[1]) * 60 + Number(m[2]) : NaN;
};

/** "04:42" → "4:42"; anything else as recorded. */
export const shortClock = (clock: string) => clock.replace(/^0(\d):/, "$1:");

/** Whether `b` is recorded for the same action as `a`: adjacent, same period, within `PAIR_SECONDS`, and the team relation. */
function pairs(a: Play | undefined, b: Play | undefined, sameTeam: boolean) {
  if (!a || !b || a.period !== b.period) return false;
  if ((a.team === b.team) !== sameTeam) return false;
  return Math.abs(seconds(a.clock) - seconds(b.clock)) <= PAIR_SECONDS;
}

const name = (p: Play): Part => ({ name: playerName(p.player) });
const count = (p: Play) => Number(p.description.match(/\((\d+)\)\s*$/)?.[1]) || 0;
const nth = (p: Play, noun: string) => (count(p) ? `${ordinal(count(p))} ${noun}` : "");
const join = (...parts: string[]) => parts.filter(Boolean).join(" · ");
/** "15 pts · 3/6 3PT" from the shot counter "(3/6 - 15 pt)". */
function shotDetail(p: Play) {
  const m = p.description.match(/\((\d+)\/(\d+)\s*-\s*(\d+)\s*pt\)\s*$/);
  const kind = p.type.startsWith("3") ? "3PT" : p.type.startsWith("2") ? "2PT" : "FT";
  return m ? `${m[3]} pts · ${m[1]}/${m[2]} ${kind}` : "";
}
const shotWords: Record<string, string> = {
  "2FGM": "hits a two",
  "3FGM": "hits a three",
  "2FGA": "misses a two",
  "3FGA": "misses a three",
  FTM: "makes a free throw",
  FTA: "misses a free throw",
};
const foulWords: Record<string, [string, string]> = {
  CM: ["fouls", "commits a foul"],
  OF: ["commits an offensive foul on", "commits an offensive foul"],
  CMU_DI: ["commits a disruptive foul on", "commits a disruptive foul"],
  CMU_FL: ["commits a flagrant foul on", "commits a flagrant foul"],
  CMT1: ["gets a technical foul", "gets a technical foul"],
  CMT2: ["gets a second technical foul", "gets a second technical foul"],
};
function foulDetail(p: Play) {
  const n = count(p);
  if (!n) return "";
  return join(`${ordinal(n)} foul`, personalFouls.has(p.type) && n === 5 ? "fouled out" : "");
}
const titles: Record<string, string> = {
  TOUT: "Timeout",
  TOUT_TV: "TV timeout",
  CCH: "Coach's challenge",
  JB: "Jump ball",
  B: "Bench technical foul",
  C: "Coach technical foul",
  EG: "End of game",
};
/** Every play type `pbpRows` names; any other type is shown as its description with "code X". */
export const NAMED_PLAY_TYPES: ReadonlySet<string> = new Set([
  ...Object.keys(shotWords),
  ...Object.keys(foulWords),
  ...Object.keys(titles),
  ...["IN", "OUT", "AG", "FV", "RV", "TO", "ST", "D", "O", "AS", "BP", "EP"],
]);

/** `actor` is the play whose player leads the sentence (the fouler, stealer, blocker, or shooter); its team owns the row. */
type Built = { plays: Play[]; parts: Part[]; detail: string; actor?: Play };

/** One action from the play at `i`, taking along the plays recorded with it; `used` marks plays already shown. */
function build(plays: Play[], i: number, used: Set<number>, counts: Map<string, number>): Built {
  const p = plays[i];
  const next = (k = 1) => (used.has(i + k) ? undefined : plays[i + k]);
  const take = (...ks: number[]) => ks.forEach((k) => used.add(i + k));
  const t = p.type;

  if (isSub(p)) {
    const group = [p];
    let k = 1;
    for (; plays[i + k] && isSub(plays[i + k]) && plays[i + k].team === p.team && plays[i + k].period === p.period && plays[i + k].clock === p.clock; k++)
      group.push(plays[i + k]);
    take(...Array.from({ length: k - 1 }, (_, j) => j + 1));
    const ins = group.filter((g) => g.type === "IN"),
      outs = group.filter((g) => g.type === "OUT");
    if (ins.length === 1 && outs.length === 1) return { plays: group, parts: [name(ins[0]), " in for ", name(outs[0])], detail: "" };
    const list = (label: string, ps: Play[]): Part[] =>
      ps.length ? [label, ...ps.flatMap((x, j) => (j ? [", ", name(x)] : [name(x)]))] : [];
    return { plays: group, parts: [...list("In: ", ins), ...(ins.length && outs.length ? ["; "] : []), ...list("Out: ", outs)], detail: "" };
  }

  if (madeFieldGoal.has(t)) {
    const a = next();
    if (a?.type === "AS" && pairs(p, a, true)) {
      take(1);
      return { plays: [p, a], parts: [name(p), ` ${shotWords[t]} · assist `, name(a)], detail: join(shotDetail(p), nth(a, "assist")) };
    }
  }
  if (shotWords[t]) {
    // A missed shot with its block: the shooter's "shot blocked" and the blocker's "block", in either order.
    const ag = next();
    if (missedFieldGoal.has(t) && ag?.type === "AG" && ag.playerId === p.playerId && pairs(p, ag, true)) {
      const fv = next(2);
      if (fv?.type === "FV" && pairs(ag, fv, false)) {
        take(1, 2);
        return { plays: [p, ag, fv], actor: fv, parts: [name(fv), " blocks ", name(p), t === "3FGA" ? "'s three" : "'s two"], detail: nth(fv, "block") };
      }
      take(1);
      return { plays: [p, ag], parts: [name(p), "'s ", t === "3FGA" ? "three" : "two", " is blocked"], detail: shotDetail(p) };
    }
    return { plays: [p], parts: [name(p), ` ${shotWords[t]}`], detail: shotDetail(p) };
  }
  if (t === "AG" || t === "FV") {
    const o = next();
    if (o && o.type === (t === "AG" ? "FV" : "AG") && pairs(p, o, false)) {
      take(1);
      const [shooter, blocker] = t === "AG" ? [p, o] : [o, p];
      return { plays: [p, o], actor: blocker, parts: [name(blocker), " blocks ", name(shooter)], detail: nth(blocker, "block") };
    }
    return t === "FV"
      ? { plays: [p], parts: [name(p), " blocks a shot"], detail: nth(p, "block") }
      : { plays: [p], parts: [name(p), "'s shot is blocked"], detail: "" };
  }

  if (fouls.has(t) || t === "RV") {
    const o = next();
    const foul = fouls.has(t) ? p : o && fouls.has(o.type) ? o : undefined;
    const drawn = t === "RV" ? p : o?.type === "RV" ? o : undefined;
    if (foul && drawn && o && pairs(p, o, false)) {
      take(1);
      return { plays: [p, o], actor: foul, parts: [name(foul), ` ${foulWords[foul.type][0]} `, name(drawn)], detail: foulDetail(foul) };
    }
    if (t === "RV") return { plays: [p], parts: [name(p), " draws a foul"], detail: nth(p, "foul drawn") };
    return { plays: [p], parts: [name(p), ` ${foulWords[t][1]}`], detail: foulDetail(p) };
  }

  if (t === "TO" || t === "ST") {
    const o = next();
    const turnover = t === "TO" ? p : o?.type === "TO" ? o : undefined;
    const steal = t === "ST" ? p : o?.type === "ST" ? o : undefined;
    if (turnover && steal && o && pairs(p, o, false)) {
      take(1);
      const from: Part[] = turnover.player ? [" steals it from ", name(turnover)] : [" steals it"];
      return { plays: [p, o], actor: steal, parts: [name(steal), ...from], detail: nth(steal, "steal") };
    }
    if (t === "ST") return { plays: [p], parts: [name(p), " steals the ball"], detail: nth(p, "steal") };
    return { plays: [p], parts: p.player ? [name(p), " turns it over"] : ["Team turnover"], detail: nth(p, "turnover") };
  }

  if (t === "D" || t === "O") {
    const kind = t === "O" ? "offensive rebound" : "defensive rebound";
    if (!p.player) return { plays: [p], parts: [t === "O" ? "Team offensive rebound" : "Team rebound"], detail: "" };
    return { plays: [p], parts: [name(p), t === "O" ? " grabs an offensive rebound" : " grabs the rebound"], detail: nth(p, kind) };
  }
  if (t === "AS") return { plays: [p], parts: ["Assist by ", name(p)], detail: nth(p, "assist") };
  if (t === "BP") return { plays: [p], parts: [`Start of ${p.period}`], detail: "" };
  if (t === "EP") return { plays: [p], parts: [`End of ${p.period}${p.period === "Q2" ? " · Halftime" : ""}`], detail: "" };
  if (titles[t]) {
    const n = counts.get(p.id) ?? count(p);
    const detail = (t === "TOUT" || t === "CCH") && n ? `${ordinal(n)} ${t === "TOUT" ? "timeout" : "challenge"}` : "";
    return { plays: [p], parts: p.player && (t === "JB" || t === "B") ? [titles[t], " · ", name(p)] : [titles[t]], detail };
  }
  return { plays: [p], parts: [p.description || "Game event"], detail: p.type ? `code ${p.type}` : "" };
}

const tagFor: Partial<Record<Moment["kind"], (m: Moment) => string>> = {
  lead: (m) => m.title,
  foulout: () => "Fouled out",
  technical: () => "Technical",
  timeout: (m) => (m.play.type === "TOUT_TV" ? "" : "Timeout"),
  challenge: () => "Challenge",
};

/**
 * Plays as readable rows in play order: plays recorded for one action share a row (a basket and its assist, a foul and
 * the foul drawn, a turnover and the steal, a missed shot and its block, a substitution's ins and outs). Every play is
 * in exactly one row. `moments` (from `keyMoments` over the same game) tag their rows; a team's unanswered points
 * reaching `RUN_POINTS` add a run tag. Timeouts and challenges are numbered from `counts`, built from the whole game so
 * a one-period list still reads game totals.
 */
export function pbpRows(plays: Play[], moments: Moment[], counts = gameCounts(plays)): PbpRow[] {
  const tags = new Map<string, string[]>();
  for (const m of moments) {
    const tag = tagFor[m.kind]?.(m);
    if (tag) tags.set(m.play.id, [...(tags.get(m.play.id) ?? []), tag]);
  }
  const rows: PbpRow[] = [];
  const used = new Set<number>();
  let score: [number, number] = [0, 0];
  let run: Run | null = null;
  for (let i = 0; i < plays.length; i++) {
    if (used.has(i)) continue;
    used.add(i);
    const b = build(plays, i, used, counts);
    const main = b.plays[0];
    const actor = b.actor ?? main;
    const rowTags = b.plays.flatMap((p) => tags.get(p.id) ?? []);
    const scored = [...b.plays].reverse().find((p) => p.score)?.score ?? null;
    let gained = 0;
    if (scored) {
      const next = extendRun(run, score, scored);
      if (next && next !== run) {
        gained = scored[next.side] - score[next.side];
        if (next.points - gained < RUN_POINTS && next.points >= RUN_POINTS) rowTags.push(`${next.points}–0 run`);
        run = next;
      }
      score = scored;
    }
    const game = !main.team && ["BP", "EP", "EG"].includes(main.type);
    rows.push({
      id: main.id,
      plays: b.plays,
      period: main.period,
      clock: main.clock,
      team: actor.team,
      level: game ? "game" : gained > 0 ? "score" : rowTags.length ? "moment" : "routine",
      parts: b.parts,
      detail: b.detail,
      score: scored,
      gained,
      tags: [...new Set(rowTags)],
    });
  }
  return rows;
}

/** A key moment (for the "Key moments" choice) as a readable row; its texts already carry TV codes. */
export function momentPbpRow(m: Moment): PbpRow {
  return {
    id: m.id,
    plays: [m.play],
    period: m.play.period,
    clock: m.play.clock,
    team: m.kind === "lead" ? "" : m.play.team,
    level: m.kind === "period" ? "game" : m.kind === "score" ? "score" : "moment",
    parts: [m.title],
    detail: m.detail,
    score: m.score,
    gained: 0,
    tags: [],
  };
}

/**
 * Each period's points (from the running score), the score after its last scoring play, and whether it has ended, in
 * order of first appearance. The feed sometimes records a play after the next period has begun, so periods are keyed
 * by name, not by runs of plays.
 */
export function periodDividers(plays: Play[]): PeriodDivider[] {
  const byPeriod = new Map<string, PeriodDivider>();
  let score: [number, number] = [0, 0];
  for (const p of plays) {
    let d = byPeriod.get(p.period);
    if (!d) {
      d = { period: p.period, points: [0, 0], end: [...score], ended: false };
      byPeriod.set(p.period, d);
    }
    if (p.score) {
      d.points = [d.points[0] + p.score[0] - score[0], d.points[1] + p.score[1] - score[1]];
      score = p.score;
      d.end = [...score];
    }
    if (p.type === "EP" || p.type === "EG") d.ended = true;
  }
  return [...byPeriod.values()];
}

/** The play-by-play's Show choices, one at a time. "Key moments" rows come from `momentPbpRow`, so here it keeps all. */
export const PBP_SHOWS = ["All", "Key moments", "Scoring", "Shots", "Fouls", "Turnovers"] as const;
export type PbpShow = (typeof PBP_SHOWS)[number];
const shotTypes = new Set([...madeFieldGoal, ...missedFieldGoal, "FTM", "FTA", "AG", "FV"]);
const foulTypes = new Set([...fouls, "RV", "B", "C"]);
const turnoverTypes = new Set(["TO", "ST"]);
const kindOf: Partial<Record<PbpShow, (r: PbpRow) => boolean>> = {
  Scoring: (r) => r.level === "score",
  Shots: (r) => r.plays.some((p) => shotTypes.has(p.type)),
  Fouls: (r) => r.plays.some((p) => foulTypes.has(p.type)),
  Turnovers: (r) => r.plays.some((p) => turnoverTypes.has(p.type)),
};
/** A row's readable text, for search: its sentence and detail. */
export const pbpText = (r: PbpRow) => `${r.parts.map((p) => (typeof p === "string" ? p : p.name)).join("")} ${r.detail}`;

/**
 * The newest play as one line for the pinned score bar, "Q4 · 3:12 · RMB · Llull 3PT made · 15 pts": the last readable
 * row (so a basket and its assist read as one), its period, short clock, team (shown through `team`, for TV codes),
 * and text. Null before the first play.
 */
export function latestPlayText(plays: Play[], team: (club: string) => string): string | null {
  const r = pbpRows(plays, []).at(-1);
  if (!r) return null;
  const sentence = r.parts.map((p) => (typeof p === "string" ? p : p.name)).join("");
  return [r.period, shortClock(r.clock), r.team && team(r.team), sentence, r.detail].filter(Boolean).join(" · ");
}

/**
 * Rows kept by a Show choice, a team (club code; empty for both, and game events with no team always stay), and a
 * search over sentence and detail, ignoring case. No choice keeps every row.
 */
export function filterPbpRows(rows: PbpRow[], { show = "All", team = "", search = "" }: { show?: PbpShow; team?: string; search?: string }) {
  const kind = kindOf[show];
  const needle = search.trim().toLowerCase();
  return rows.filter(
    (r) =>
      (!kind || kind(r)) &&
      (!team || r.team === "" || r.team === team) &&
      (!needle || pbpText(r).toLowerCase().includes(needle)),
  );
}

/** The Play-by-play tab's choices: a period (null for all), Show, team (club code, empty for both), search, and order. */
export type PbpFilter = { period: string | null; show: PbpShow; team: string; search: string; oldest: boolean };
/** The tab's starting choices: key moments of the whole game, both teams, newest first (most readers want the key moments). */
export const NO_PBP_FILTER: PbpFilter = { period: null, show: "Key moments", team: "", search: "", oldest: false };
