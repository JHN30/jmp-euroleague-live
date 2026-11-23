import type { Play } from "../../../shared/model.ts";
import { keyMoments } from "./moments.ts";

/**
 * A team's peak lead or best run: its size and the play that reached it (period, clock, and the score after it). A run
 * also has `from`, the game time of its first basket.
 */
export type FlowMoment = { team: 0 | 1; size: number; period: string; clock: string; score: [number, number]; seconds: number; from?: number };

export type GameFlow = {
  changes: number;
  ties: number;
  leads: [FlowMoment | null, FlowMoment | null];
  runs: [FlowMoment | null, FlowMoment | null];
  /** The longer run; the earlier one when both are as long. */
  longest: FlowMoment | null;
  /** Seconds each team led and the seconds tied, from 0:00 to `end`. */
  leading: { home: number; away: number; tied: number };
  /** The margin (home minus away) from each scoring play on, starting at 0 at 0:00. */
  points: { seconds: number; margin: number }[];
  /** The game time the flow runs to: the latest play's, or the end of the last period once the game is final. */
  end: number;
  /** Regulation, or the end of the last overtime played: the chart's width. */
  length: number;
};

/** A period's start and length in seconds: 10-minute quarters, then 5-minute overtimes. */
function period(label: string) {
  const m = /^(Q|OT)(\d+)$/.exec(label);
  if (!m) return undefined;
  const n = Number(m[2]);
  return m[1] === "OT" ? { start: 2400 + (n - 1) * 300, length: 300 } : { start: (n - 1) * 600, length: 600 };
}

/** Game time in seconds at the play, from its period and the clock's time remaining in it. */
export function elapsedSeconds(play: Pick<Play, "period" | "clock">) {
  const p = period(play.period),
    clock = /^(\d+):(\d\d)$/.exec(play.clock);
  if (!p || !clock) return undefined;
  const remaining = Number(clock[1]) * 60 + Number(clock[2]);
  return p.start + Math.max(0, p.length - remaining);
}

/**
 * How far the game has run: `end` is the latest play's game time, or the end of the last period once the game is
 * final; `length` is regulation or the end of the last overtime played.
 */
export function gameSpan(plays: Play[], final: boolean) {
  let latest = 0,
    length = 2400;
  for (const play of plays) {
    const seconds = elapsedSeconds(play);
    if (seconds === undefined) continue;
    latest = Math.max(latest, seconds);
    const p = period(play.period)!;
    length = Math.max(length, p.start + p.length);
  }
  return { end: final ? length : latest, length };
}

/**
 * Lead changes and ties (counted as Key moments counts them), each team's peak lead and best run, time leading, and the
 * margin over time, all from the scoring plays. A run is consecutive points, free throws included, before the other
 * team scores; the first lead or run to reach a size keeps it.
 */
export function gameFlow(plays: Play[], final: boolean): GameFlow {
  const moments = keyMoments(plays).filter((m) => m.kind === "lead");
  const leads: GameFlow["leads"] = [null, null],
    runs: GameFlow["runs"] = [null, null];
  const leading = { home: 0, away: 0, tied: 0 };
  const points = [{ seconds: 0, margin: 0 }];
  let prev: [number, number] = [0, 0],
    run = { team: -1, size: 0, from: 0 },
    at = 0,
    margin = 0;
  const hold = (until: number) => {
    const span = Math.max(0, until - at);
    if (margin > 0) leading.home += span;
    else if (margin < 0) leading.away += span;
    else leading.tied += span;
    at = Math.max(at, until);
  };
  for (const play of plays) {
    const seconds = elapsedSeconds(play);
    if (seconds === undefined) continue;
    if (!play.score) continue;
    const moment = (team: 0 | 1, size: number): FlowMoment => ({
      team,
      size,
      period: play.period,
      clock: play.clock,
      score: play.score!,
      seconds,
    });
    for (const team of [0, 1] as const) {
      const gained = play.score[team] - prev[team];
      if (gained <= 0) continue;
      run = run.team === team ? { ...run, size: run.size + gained } : { team, size: gained, from: seconds };
      if (run.size > (runs[team]?.size ?? 0)) runs[team] = { ...moment(team, run.size), from: run.from };
    }
    hold(seconds);
    margin = play.score[0] - play.score[1];
    const leader = margin > 0 ? 0 : 1;
    if (margin !== 0 && Math.abs(margin) > (leads[leader]?.size ?? 0)) leads[leader] = moment(leader, Math.abs(margin));
    points.push({ seconds, margin });
    prev = play.score;
  }
  const { end, length } = gameSpan(plays, final);
  hold(end);
  const [home, away] = runs;
  const longest = !home || !away ? (home ?? away) : away.size > home.size || (away.size === home.size && away.seconds < home.seconds) ? away : home;
  return {
    changes: moments.filter((m) => m.title === "Lead change").length,
    ties: moments.filter((m) => m.title === "Tied").length,
    leads,
    runs,
    longest,
    leading,
    points,
    end,
    length,
  };
}

/**
 * The lead tracker's margin axis: gridlines every `step` points (10 once either lead passes 20, else 5), running up to
 * the home team's biggest lead and down to the away team's, each rounded up to a gridline and at least one gridline.
 */
export function flowAxis(leads: GameFlow["leads"]) {
  const [home, away] = leads.map((l) => l?.size ?? 0);
  const step = Math.max(home, away) > 20 ? 10 : 5;
  const side = (size: number) => Math.max(step, Math.ceil(size / step) * step);
  return { step, top: side(home), bottom: side(away) };
}

type Span = { from: number; to: number };

/**
 * Which side of its bar each run label goes, in drawing units: right of the bar's end, unless that runs past `max` or
 * onto another bar or a label already placed (earlier runs first); then left of its start when that fits.
 */
export function runLabelSides(bars: (Span & { width: number })[], min: number, max: number, gap: number) {
  const taken: Span[] = [...bars];
  const sides: ("right" | "left")[] = bars.map(() => "right");
  const fits = (s: Span) => s.from >= min && s.to <= max && taken.every((t) => s.to <= t.from || s.from >= t.to);
  for (const i of bars.map((_, i) => i).sort((a, b) => bars[a].from - bars[b].from)) {
    const b = bars[i];
    const right = { from: b.to + gap, to: b.to + gap + b.width },
      left = { from: b.from - gap - b.width, to: b.from - gap };
    sides[i] = fits(right) || !fits(left) ? "right" : "left";
    taken.push(sides[i] === "right" ? right : left);
  }
  return sides;
}
