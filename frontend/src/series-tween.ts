import { useEffect, useRef, useState } from "react";
import { blendSeries, canAnimateSeries, type Series } from "./lib/tween.ts";

export const SERIES_MS = 700;
const reducedMotion = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;
const contentKey = (s: Series | undefined) => (s ? `${s.minutes.join()}|${s.home.join()}|${s.away.join()}` : "");

/**
 * The series to draw for a reported one. It is shown at once on the first render, for another `resetKey` (a game
 * change), when `enabled` is false, with reduced motion, or when the change is not a normal advance. Otherwise the drawn
 * series moves from what is drawn now to the reported one, so a change arriving mid-animation continues from where the
 * lines are instead of jumping.
 */
export function useSeriesTween(series: Series | undefined, resetKey: string, enabled: boolean) {
  const [drawn, setDrawn] = useState(series);
  const current = useRef(series);
  const lastReset = useRef(resetKey);
  const key = contentKey(series);
  useEffect(() => {
    const reset = lastReset.current !== resetKey;
    lastReset.current = resetKey;
    const from = current.current;
    if (!series || !from || reset || !enabled || reducedMotion() || !canAnimateSeries(from, series)) {
      current.current = series;
      setDrawn(series);
      return;
    }
    const start = performance.now();
    let frame = requestAnimationFrame(function tick(now) {
      const progress = (now - start) / SERIES_MS;
      const next = blendSeries(from, series, progress);
      current.current = next;
      setDrawn(next);
      if (progress < 1) frame = requestAnimationFrame(tick);
    });
    return () => cancelAnimationFrame(frame);
    // The series is read when `key` changes, so a new object with the same numbers does not restart the animation.
  // oxlint-disable-next-line react-hooks/exhaustive-deps -- `series` is read through `key`, so equal numbers in a new object do not restart the tween
  }, [key, resetKey, enabled]);
  return enabled ? (drawn ?? series) : series;
}
