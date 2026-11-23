import { useEffect, useRef, useState } from "react";
import { FRESH_MS, INSTANT_OVER } from "./lib/reveal.ts";

type Seen = { key: string; ids: Set<string>; at: Map<string, number> };

/**
 * Ids that appeared after the first render for this key, for FRESH_MS. For lists that show new items at once (key
 * moments), so a row is highlighted the moment it mounts. A jump of more than INSTANT_OVER new ids (joining late,
 * seeking) highlights nothing. Tracked in a ref during render so the first render already knows which rows are new.
 */
export function useFreshIds(ids: string[], key: string) {
  const seen = useRef<Seen | null>(null);
  const [, redraw] = useState(0);
  const now = Date.now();
  if (!seen.current || seen.current.key !== key) seen.current = { key, ids: new Set(ids), at: new Map() };
  else {
    const added = ids.filter((id) => !seen.current!.ids.has(id));
    for (const id of ids) seen.current.ids.add(id);
    if (added.length <= INSTANT_OVER) for (const id of added) seen.current.at.set(id, now);
  }
  const at = seen.current.at;
  const fresh = new Set<string>();
  for (const [id, t] of at) if (now - t < FRESH_MS) fresh.add(id);

  // One timer, for the next highlight to expire.
  const next = Math.min(...[...fresh].map((id) => at.get(id)! + FRESH_MS));
  useEffect(() => {
    if (!Number.isFinite(next)) return;
    const timer = setTimeout(() => redraw((n) => n + 1), Math.max(0, next - Date.now()) + 20);
    return () => clearTimeout(timer);
  }, [next]);
  return fresh;
}
