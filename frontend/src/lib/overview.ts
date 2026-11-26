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

/**
 * Header's date and hour ("22/10/2026", "20:45"), which are Central European time, as an instant: the zone's offset on
 * that day (summer time included) comes from the browser's time zone data. Null when either does not parse.
 */
export function headerStart(date: string, hour: string): number | null {
  const d = date.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/),
    t = hour.match(/^(\d{1,2}):(\d{2})/);
  if (!d || !t) return null;
  const wall = Date.UTC(Number(d[3]), Number(d[2]) - 1, Number(d[1]), Number(t[1]), Number(t[2]));
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-GB", {
      timeZone: "Europe/Berlin",
      hourCycle: "h23",
      year: "numeric",
      month: "numeric",
      day: "numeric",
      hour: "numeric",
      minute: "numeric",
    })
      .formatToParts(wall)
      .map((p) => [p.type, Number(p.value)]),
  );
  const offset = Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour, parts.minute) - wall;
  return wall - offset;
}

/** Time to tip-off in words: "Tip-off in 1 h 20 min", "Tip-off in 3 min", "… in under a minute", then "any moment". */
export function countdown(ms: number) {
  if (ms <= 0) return "Tip-off any moment";
  const minutes = Math.floor(ms / 60000);
  if (minutes < 1) return "Tip-off in under a minute";
  const h = Math.floor(minutes / 60),
    m = minutes % 60;
  return `Tip-off in ${h ? `${h} h${m ? ` ${m} min` : ""}` : `${m} min`}`;
}
