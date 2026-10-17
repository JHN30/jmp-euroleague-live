import { useEffect, useRef, useState } from "react";
import { countUpValue } from "./lib/tween.ts";

export const COUNT_UP_MS = 600;
const reducedMotion = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/**
 * The number to show for a reported `target`: it shows the first target at once, then counts up to a larger one. A
 * smaller target, reduced motion, or `enabled` false shows the reported value without animating.
 */
export function useCountUp(target: number, enabled = true) {
  const [shown, setShown] = useState(target);
  const current = useRef(target);
  current.current = shown;
  useEffect(() => {
    const from = current.current;
    if (!enabled || target <= from || reducedMotion()) {
      setShown(target);
      return;
    }
    const start = performance.now();
    let frame = requestAnimationFrame(function tick(now) {
      const progress = (now - start) / COUNT_UP_MS;
      setShown(countUpValue(from, target, progress));
      if (progress < 1) frame = requestAnimationFrame(tick);
    });
    return () => cancelAnimationFrame(frame);
  }, [target, enabled]);
  return enabled ? shown : target;
}
