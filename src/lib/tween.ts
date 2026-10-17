/** The whole number shown `progress` (0 to 1) of the way from `from` up to `to`, easing out. A falling `to` is shown at once. */
export function countUpValue(from: number, to: number, progress: number) {
  if (to <= from) return to;
  const t = Math.min(1, Math.max(0, progress));
  return Math.round(from + (to - from) * (1 - (1 - t) ** 3));
}

/** Cumulative score per game minute, as the Evolution feed reports it. */
export type Series = { minutes: number[]; home: number[]; away: number[] };
const keys = ["minutes", "home", "away"] as const;
const MAX_NEW_POINTS = 3;

/**
 * Whether going from the series now drawn to a reported one is a normal advance worth animating: points appended (at
 * most three) and the newest point updated in place, with every earlier point unchanged. A shorter series, a changed
 * earlier point (a correction or a seek backward) or a long jump (joining late, seeking forward) is shown at once.
 */
export function canAnimateSeries(from: Series, to: Series) {
  const added = to.minutes.length - from.minutes.length;
  if (added < 0 || added > MAX_NEW_POINTS) return false;
  let changed = false;
  for (const key of keys) {
    const a = from[key],
      b = to[key];
    const extra = b.length - a.length;
    if (extra < 0 || extra > MAX_NEW_POINTS) return false;
    if (extra > 0) changed = true;
    for (let i = 0; i < a.length; i++) {
      if (a[i] === b[i]) continue;
      if (i < a.length - 1) return false;
      changed = true;
    }
  }
  return changed;
}

/**
 * The series drawn `progress` (0 to 1) of the way from `from` to `to`, easing out. A point `from` lacks starts from
 * `from`'s last point, so a new point grows out of the end of the line. At 1 it is exactly `to`. Inputs are not changed.
 */
export function blendSeries(from: Series, to: Series, progress: number): Series {
  const t = Math.min(1, Math.max(0, progress));
  const e = 1 - (1 - t) ** 3;
  const out = { minutes: [] as number[], home: [] as number[], away: [] as number[] };
  for (const key of keys) {
    const a = from[key],
      b = to[key];
    out[key] = b.map((target, i) => {
      if (t >= 1) return target;
      const base = i < a.length ? a[i] : (a.at(-1) ?? target);
      return base + (target - base) * e;
    });
  }
  return out;
}
