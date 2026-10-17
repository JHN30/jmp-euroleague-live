/** The whole number shown `progress` (0 to 1) of the way from `from` up to `to`, easing out. A falling `to` is shown at once. */
export function countUpValue(from: number, to: number, progress: number) {
  if (to <= from) return to;
  const t = Math.min(1, Math.max(0, progress));
  return Math.round(from + (to - from) * (1 - (1 - t) ** 3));
}
