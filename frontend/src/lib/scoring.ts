import { periodLabel, type EndpointData, type GameState, type Play, type TeamBox } from "../../../shared/model.ts";
import { periodColumns, periodNumber } from "./quarters.ts";
import type { Series } from "./tween.ts";

export type Score = [number, number];
export type Gains = [number | null, number | null];

/**
 * Header owns the final score. While the game is in progress, use the most advanced score any feed reports.
 * The feeds come through a CDN cache of varying age, and in the recorded games
 * each of them is sometimes alone ahead (BoxScore most often), so the highest total wins; on equal totals BoxScore,
 * then Play-by-Play, then Header, then Evolution, so a corrected split from the freshest feed shows.
 */
export function currentScore(data: Partial<EndpointData>, phase?: GameState["phase"]): Score | undefined {
  if (phase === "final" && data.header) return data.header.score;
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
 * Extend the live series when the score is ahead. Once final, reconcile the last point to the final score.
 */
export function extendEvolution(e: Series | undefined, score: Score | undefined, minute: number | undefined, final = false) {
  if (!e?.minutes.length || !score) return e;
  const i = e.minutes.length - 1;
  const [home, away] = [e.home[i], e.away[i]];
  const update = final ? score[0] !== home || score[1] !== away : score[0] + score[1] > (home ?? 0) + (away ?? 0);
  if (!update) return e;
  if (minute !== undefined && minute > e.minutes[i])
    return { minutes: [...e.minutes, minute], home: [...e.home, score[0]], away: [...e.away, score[1]] };
  return { minutes: e.minutes, home: [...e.home.slice(0, i), score[0]], away: [...e.away.slice(0, i), score[1]] };
}

/** Unanswered points that make a run worth showing: from 5–0. */
export const RUN_POINTS = 5;
/** One side's unanswered points: 0 is home, 1 is away. */
export type Run = { side: 0 | 1; points: number };

/** The run after the score moves from `prev` to `next`; the same run when neither side gained. */
export function extendRun(run: Run | null, prev: Score, next: Score): Run | null {
  const side = next[0] > prev[0] ? 0 : next[1] > prev[1] ? 1 : undefined;
  if (side === undefined) return run;
  return { side, points: (run?.side === side ? run.points : 0) + next[side] - prev[side] };
}

/** The run the game is in after `plays`; null before the first basket. */
export function currentRun(plays: Play[]): Run | null {
  let run: Run | null = null,
    score: Score = [0, 0];
  for (const p of plays) {
    if (!p.score) continue;
    run = extendRun(run, score, p.score);
    score = p.score;
  }
  return run;
}

export type Lead = { margin: number; minute: number; points: number };

/**
 * Each team's biggest lead (home first), from every scored play: the largest margin it led by, the game minute of the
 * first play that reached it, and the team's points to draw it at (the chart's value at that minute when the series has
 * one, so the marker sits on the line); null when the team never led. Taken from plays, not the per-minute series: a
 * lead within a minute is gone from the series once the other team scores in the same minute.
 */
export function biggestLeads(plays: Play[] | undefined, e: Series | undefined): [Lead | null, Lead | null] {
  const leads: [Lead | null, Lead | null] = [null, null];
  for (const p of plays ?? []) {
    const minute = playMinute(p);
    if (!p.score || minute === undefined) continue;
    const margin = p.score[0] - p.score[1];
    const side = margin > 0 ? 0 : 1;
    if (margin === 0 || Math.abs(margin) <= (leads[side]?.margin ?? 0)) continue;
    const i = e?.minutes.indexOf(minute) ?? -1;
    const points = i >= 0 ? ((side ? e!.away : e!.home)[i] ?? p.score[side]) : p.score[side];
    leads[side] = { margin: Math.abs(margin), minute, points };
  }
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
