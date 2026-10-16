export const OPEN_BEFORE_MS = 10 * 60_000,
  SCHEDULE_REFRESH_MS = 60 * 60_000;

// starts maps the numeric game code to the scheduled start in epoch ms. httpStatus is 0 for network, timeout, and parse
// failures. bytes is the response size, for the RESOURCES request totals.
export type ScheduleResult =
  | { ok: true; starts: Map<number, number>; durationMs: number; bytes: number }
  | { ok: false; httpStatus: number; error: string; durationMs: number; bytes: number };

export const scheduleUrl = (season: string) =>
  `https://api-live.euroleague.net/v2/competitions/E/seasons/${season}/games`;

/** Reads the season schedule once. Only `gameCode` and `utcDate` are used; entries without both are skipped. */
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
    const starts = new Map<number, number>();
    for (const entry of data as { gameCode?: unknown; utcDate?: unknown }[]) {
      const start = typeof entry?.utcDate === "string" ? Date.parse(entry.utcDate) : NaN;
      if (Number.isInteger(entry?.gameCode) && Number.isFinite(start)) starts.set(entry.gameCode as number, start);
    }
    if (!starts.size) return done("Schedule has no usable games");
    return { ok: true, starts, durationMs: Math.round(performance.now() - started), bytes };
  } catch (e) {
    return done(e instanceof Error ? e.message : String(e));
  }
}
