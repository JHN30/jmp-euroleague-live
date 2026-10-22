export const OPEN_BEFORE_MS = 10 * 60_000,
  SCHEDULE_REFRESH_MS = 60 * 60_000;

// starts maps the numeric game code to the scheduled start in epoch ms; teams maps it to the home and away team codes
// when the entry has both; capacities maps it to the venue's seating capacity when the entry gives one. httpStatus is 0 for network, timeout, and parse failures. bytes is the response size, for
// the RESOURCES request totals.
export type ScheduleResult =
  | {
      ok: true;
      starts: Map<number, number>;
      teams: Map<number, [string, string]>;
      tvCodes: Map<number, [string, string]>;
      capacities: Map<number, number>;
      durationMs: number;
      bytes: number;
    }
  | { ok: false; httpStatus: number; error: string; durationMs: number; bytes: number };

export const scheduleUrl = (season: string) =>
  `https://api-live.euroleague.net/v2/competitions/E/seasons/${season}/games`;

/**
 * Reads the season schedule once. `gameCode` and `utcDate` are required (entries without both are skipped);
 * `local.club.code` and `road.club.code` are kept when both are present, and their `tvCode`s likewise, and `venue.capacity` when it is a positive number.
 */
export async function fetchSchedule(
  season: string,
  fetcher: typeof fetch = fetch,
  signal?: AbortSignal,
): Promise<ScheduleResult> {
  const started = performance.now();
  let httpStatus = 0,
    bytes = 0;
  const done = (error: string): ScheduleResult => ({
    ok: false,
    httpStatus,
    error,
    durationMs: Math.round(performance.now() - started),
    bytes,
  });
  try {
    // Same request headers and timeout as the game endpoints.
    const response = await fetcher(scheduleUrl(season), {
      headers: { "Cache-Control": "no-cache", Pragma: "no-cache" },
      signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(10000)]) : AbortSignal.timeout(10000),
    });
    httpStatus = response.status;
    const body = await response.text();
    bytes = Buffer.byteLength(body);
    if (!response.ok) return done(`HTTP ${httpStatus}`);
    const data = (JSON.parse(body) as { data?: unknown } | null)?.data;
    if (!Array.isArray(data)) return done("Schedule has no data list");
    const starts = new Map<number, number>(),
      teams = new Map<number, [string, string]>(),
      tvCodes = new Map<number, [string, string]>(),
      capacities = new Map<number, number>();
    type Entry = {
      gameCode?: unknown;
      utcDate?: unknown;
      local?: { club?: { code?: unknown; tvCode?: unknown } };
      road?: { club?: { code?: unknown; tvCode?: unknown } };
      venue?: { capacity?: unknown };
    };
    const code = (x: unknown) => (typeof x === "string" ? x.trim() : "");
    for (const entry of data as Entry[]) {
      const start = typeof entry?.utcDate === "string" ? Date.parse(entry.utcDate) : NaN;
      if (!Number.isInteger(entry?.gameCode) || !Number.isFinite(start)) continue;
      starts.set(entry.gameCode as number, start);
      const home = code(entry.local?.club?.code),
        away = code(entry.road?.club?.code);
      if (home && away) teams.set(entry.gameCode as number, [home, away]);
      const homeTv = code(entry.local?.club?.tvCode),
        awayTv = code(entry.road?.club?.tvCode);
      if (homeTv && awayTv) tvCodes.set(entry.gameCode as number, [homeTv, awayTv]);
      const capacity = entry.venue?.capacity;
      if (typeof capacity === "number" && capacity > 0) capacities.set(entry.gameCode as number, capacity);
    }
    if (!starts.size) return done("Schedule has no usable games");
    return { ok: true, starts, teams, tvCodes, capacities, durationMs: Math.round(performance.now() - started), bytes };
  } catch (e) {
    return done(e instanceof Error ? e.message : String(e));
  }
}
