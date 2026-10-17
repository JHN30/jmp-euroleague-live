import { useEffect, useRef, useState } from "react";
import { scoreGains, type Score } from "./lib/scoring.ts";

/** How long a +1/+2/+3 badge shows under the score. Matches the `.score-gain` animation. */
export const GAIN_MS = 1600;

/** A team's badge: the points, and a sequence number so a repeated gain restarts the animation. */
export type Gain = { points: number; seq: number; at: number };
type Seen = { key: string; score: Score | null; seq: number; gains: [Gain | null, Gain | null] };

/**
 * The scoring badge per team for the reported score. Compared in a ref during render, like `useFreshIds`, so the
 * render that shows a new score already shows its badge. Reset on a new game key; one timer clears the next expiry.
 */
export function useScoreGains(score: Score | null | undefined, key: string): [Gain | null, Gain | null] {
  const seen = useRef<Seen | null>(null);
  const [, redraw] = useState(0);
  const now = Date.now();
  const next = score ?? null;
  if (!seen.current || seen.current.key !== key) seen.current = { key, score: next, seq: 0, gains: [null, null] };
  else if (next && (next[0] !== seen.current.score?.[0] || next[1] !== seen.current.score?.[1])) {
    const s = seen.current;
    scoreGains(s.score, next).forEach((points, i) => {
      if (points) s.gains[i] = { points, seq: ++s.seq, at: now };
    });
    s.score = next;
  }
  const gains = seen.current.gains.map((g) => (g && now - g.at < GAIN_MS ? g : null)) as [Gain | null, Gain | null];

  const expiry = Math.min(...gains.filter((g) => !!g).map((g) => g.at + GAIN_MS));
  useEffect(() => {
    if (!Number.isFinite(expiry)) return;
    const timer = setTimeout(() => redraw((n) => n + 1), Math.max(0, expiry - Date.now()) + 20);
    return () => clearTimeout(timer);
  }, [expiry]);
  return gains;
}
