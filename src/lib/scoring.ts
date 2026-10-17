export type Score = [number, number];
export type Gains = [number | null, number | null];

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
