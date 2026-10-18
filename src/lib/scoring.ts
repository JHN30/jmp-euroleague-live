import { periodLabel, type EndpointData, type Play, type TeamBox } from "../../shared/model.ts";
import { periodColumns, periodNumber } from "./quarters.ts";
import type { Series } from "./tween.ts";

export type Score = [number, number];
export type Gains = [number | null, number | null];

/**
 * The most advanced score any feed reports. The feeds come through a CDN cache of varying age, and in the recorded games
 * each of them is sometimes alone ahead (BoxScore most often), so the highest total wins; on equal totals BoxScore,
 * then Play-by-Play, then Header, then Evolution, so a corrected split from the freshest feed shows.
 */
export function currentScore(data: Partial<EndpointData>): Score | undefined {
  const box = data.boxscore,
    evolution = data.evolution;
  const candidates = [
    box?.length === 2 ? ([box[0].totals.points, box[1].totals.points] as Score) : undefined,
    lastScoringPlay(data.playbyplay?.plays)?.score ?? undefined,
    data.header?.score,
    evolution?.minutes.length ? ([evolution.home.at(-1) ?? 0, evolution.away.at(-1) ?? 0] as Score) : undefined,
  ];
  let best: Score | undefined;
  for (const s of candidates) if (s && (!best || s[0] + s[1] > best[0] + best[1])) best = s;
  return best;
}

/**
 * The period the period tables count as current. Header reports none during breaks and, being the most cached feed,
 * keeps doing so for up to ~30 s after the next period starts, so Play-by-Play's current period fills in.
 */
export function currentPeriod(data: Partial<EndpointData>): string | undefined {
  if (data.header?.period) return data.header.period;
  const n = data.playbyplay?.actualPeriod ?? 0;
  return n > 0 ? periodLabel(n) : undefined;
}

/**
 * The box score as period tables show it next to `score`: each team's total is the score, and the current `period`
 * is the score minus the other periods. A faster feed can be ahead of the box score, and the box score's own period
 * points (ByQuarter) trail its team totals in about one snapshot in six, so the periods otherwise would not add up.
 */
export function reconcileBox(box: TeamBox[] | undefined, score: Score | undefined, period: string | undefined) {
  if (box?.length !== 2 || !score) return box;
  // Without any reported period, the latest period with points takes the difference, or Q1 for a first basket.
  const scored = periodColumns(box).filter(({ key }) => box.some((t) => (t.quarters[key] ?? 0) > 0));
  const n = periodNumber(period) || (scored.at(-1)?.n ?? (score[0] + score[1] > 0 ? 1 : 0)),
    key = n > 4 ? `Extra${n - 4}` : `Quarter${n}`;
  const teams = box.map((t, i) => {
    const others = Object.entries(t.quarters).reduce((sum, [k, v]) => (k === key ? sum : sum + v), 0);
    const current = score[i] - others;
    const quarters = n && current >= 0 && current !== t.quarters[key] ? { ...t.quarters, [key]: current } : t.quarters;
    if (quarters === t.quarters && t.totals.points === score[i]) return t;
    return { ...t, quarters, totals: { ...t.totals, points: score[i] } };
  });
  return teams.every((t, i) => t === box[i]) ? box : teams;
}

export function lastScoringPlay(plays: Play[] | undefined) {
  for (let i = (plays?.length ?? 0) - 1; i >= 0; i--) if (plays![i].score) return plays![i];
  return undefined;
}

/**
 * The play's 0-based game minute, as the Evolution feed counts them (10-minute quarters, 5-minute overtimes): minute k
 * is the span that ends at k + 1, so a play at exactly 19:00 elapsed is in minute 18. Matches all 642 scoring plays in
 * the recorded games.
 */
export function playMinute(play: Play): number | undefined {
  const period = /^(Q|OT)(\d+)$/.exec(play.period),
    clock = /^(\d+):(\d\d)$/.exec(play.clock);
  if (!period || !clock) return undefined;
  const n = Number(period[2]),
    overtime = period[1] === "OT";
  const start = overtime ? 40 + (n - 1) * 5 : (n - 1) * 10,
    length = overtime ? 5 : 10;
  const remaining = Number(clock[1]) + Number(clock[2]) / 60;
  return Math.max(start, Math.ceil(start + length - remaining) - 1);
}

/**
 * The Evolution feed with `score` added when that score is ahead of the feed's last point: a new point at `minute`
 * when it is past the last one, otherwise the last point raised. The feed's own data replaces it once it catches up.
 */
export function extendEvolution(e: Series | undefined, score: Score | undefined, minute: number | undefined) {
  if (!e?.minutes.length || !score) return e;
  const i = e.minutes.length - 1;
  if (score[0] + score[1] <= (e.home[i] ?? 0) + (e.away[i] ?? 0)) return e;
  if (minute !== undefined && minute > e.minutes[i])
    return { minutes: [...e.minutes, minute], home: [...e.home, score[0]], away: [...e.away, score[1]] };
  return { minutes: e.minutes, home: [...e.home.slice(0, i), score[0]], away: [...e.away.slice(0, i), score[1]] };
}

export type Lead = { margin: number; minute: number; points: number };

/**
 * Each team's biggest lead in a series (home first): the largest margin it led by, the first minute it reached it, and
 * its own points then; null when the team never led.
 */
export function biggestLeads(e: Series | undefined): [Lead | null, Lead | null] {
  const leads: [Lead | null, Lead | null] = [null, null];
  e?.minutes.forEach((minute, i) => {
    const margin = (e.home[i] ?? 0) - (e.away[i] ?? 0);
    const side = margin > 0 ? 0 : 1;
    const lead = Math.abs(margin);
    if (lead > 0 && lead > (leads[side]?.margin ?? 0)) leads[side] = { margin: lead, minute, points: (side ? e.away : e.home)[i] ?? 0 };
  });
  return leads;
}

/** Largest rise shown as a scoring badge: one basket. A bigger jump is joining late, seeking, or several baskets. */
export const MAX_GAIN = 3;

/** Per team, the points scored between two reported scores when that is one basket (1 to 3), else null. */
export function scoreGains(prev: Score | null | undefined, next: Score | null | undefined): Gains {
  if (!prev || !next) return [null, null];
  const gain = (i: 0 | 1) => {
    const d = next[i] - prev[i];
    return d >= 1 && d <= MAX_GAIN ? d : null;
  };
  return [gain(0), gain(1)];
}
