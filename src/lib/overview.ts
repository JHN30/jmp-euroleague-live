import { titleCase } from "./events.ts";

/** Feed capitals made readable: `"EUROLEAGUE 2026-27"` → `"EuroLeague 2026-27"`, `"ARENA 8888 SOFIA"` → `"Arena 8888 Sofia"`. */
export const readable = (text: string) => titleCase(text).replace(/\bEuroleague\b/g, "EuroLeague");

/** Header's `"14/10/2026"` as `"Wed 14 Oct 2026"`; anything else unchanged. */
export function headerDate(date: string) {
  const m = date.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (!m) return date;
  return new Date(Date.UTC(Number(m[3]), Number(m[2]) - 1, Number(m[1]))).toLocaleDateString("en-GB", {
    weekday: "short",
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  }).replace(",", "");
}

/**
 * What the Overview says about the crowd. Attendance arrives during the game (around halftime); capacity comes from the
 * season schedule, so recorded playback games have none. `share` (0 to 1) fills the bar when both are known.
 */
export function crowd(attendance: number | null, capacity: number | undefined) {
  const n = (x: number) => x.toLocaleString("en-GB");
  if (attendance !== null && capacity) return { text: `${n(attendance)} of ${n(capacity)}`, share: Math.min(1, attendance / capacity) };
  if (attendance !== null) return { text: n(attendance), share: null };
  if (capacity) return { text: `Capacity ${n(capacity)} · attendance announced during the game`, share: null };
  return { text: "Announced during the game", share: null };
}
