export const OPEN_BEFORE_MS = 5 * 60_000,
  SCHEDULE_REFRESH_MS = 60 * 60_000,
  SCHEDULE_RETRY_MS = 10_000,
  SCHEDULE_RETRY_MAX_MS = 5 * 60_000;

/** Wait before the next read after `failures` consecutive failed reads: 10 s, doubling, capped at the refresh and 5 min. */
export const scheduleRetryDelay = (failures: number, refreshMs: number) =>
  Math.min(SCHEDULE_RETRY_MS * 2 ** Math.max(0, failures - 1), refreshMs, SCHEDULE_RETRY_MAX_MS);

// starts maps the numeric game code to the scheduled start in epoch ms; teams maps it to the home and away team codes
// when the entry has both; capacities maps it to the venue's seating capacity when the entry gives one; facts holds the
// team names, round, and venue name the entry gives, for the page before the game feed has data. httpStatus is 0 for network, timeout, and parse failures. bytes is the response size, for
// the RESOURCES request totals.
export type ScheduleResult =
  | {
      ok: true;
      starts: Map<number, number>;
      teams: Map<number, [string, string]>;
      tvCodes: Map<number, [string, string]>;
      capacities: Map<number, number>;
      facts: Map<number, ScheduleFacts>;
      durationMs: number;
      bytes: number;
    }
  | { ok: false; httpStatus: number; error: string; durationMs: number; bytes: number };

export type ScheduleFacts = { names?: [string, string]; round?: number; venue?: string };

export const scheduleUrl = (season: string) =>
  `https://api-live.euroleague.net/v2/competitions/E/seasons/${season}/games`;

/**
 * Reads the season schedule once. `gameCode` and `utcDate` are required (entries without both are skipped);
 * `local.club.code` and `road.club.code` are kept when both are present, and their `tvCode`s and `name`s likewise,
 * `venue.capacity` when it is a positive number, `round` when it is a positive integer, and `venue.name` when given.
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
      capacities = new Map<number, number>(),
      facts = new Map<number, ScheduleFacts>();
    type Club = { club?: { code?: unknown; tvCode?: unknown; name?: unknown } };
    type Entry = {
      gameCode?: unknown;
      utcDate?: unknown;
      round?: unknown;
      local?: Club;
      road?: Club;
      venue?: { capacity?: unknown; name?: unknown };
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
      const homeName = code(entry.local?.club?.name),
        awayName = code(entry.road?.club?.name),
        venue = code(entry.venue?.name);
      const fact: ScheduleFacts = {
        ...(homeName && awayName ? { names: [homeName, awayName] as [string, string] } : {}),
        ...(Number.isInteger(entry.round) && (entry.round as number) > 0 ? { round: entry.round as number } : {}),
        ...(venue ? { venue } : {}),
      };
      if (Object.keys(fact).length) facts.set(entry.gameCode as number, fact);
    }
    if (!starts.size) return done("Schedule has no usable games");
    return { ok: true, starts, teams, tvCodes, capacities, facts, durationMs: Math.round(performance.now() - started), bytes };
  } catch (e) {
    return done(e instanceof Error ? e.message : String(e));
  }
}

export const clubsUrl = (season: string) => `https://api-live.euroleague.net/v2/competitions/E/seasons/${season}/clubs`;

// Each map is keyed by club code: its crest image URL, its abbreviated name ("Anadolu Efes"), and its TV code ("EFS").
// httpStatus is 0 for network, timeout, and parse failures.
export type ClubsResult =
  | {
      ok: true;
      crests: Map<string, string>;
      shortNames: Map<string, string>;
      tvCodes: Map<string, string>;
      durationMs: number;
      bytes: number;
    }
  | { ok: false; httpStatus: number; error: string; durationMs: number; bytes: number };

/**
 * Reads the season clubs list once. `code` (trimmed, non-empty) is required. A crest must be an absolute https URL and is
 * stored normalized as `new URL(...).href`; `abbreviatedName` and `tvCode` are kept trimmed when non-empty. Each field
 * is taken on its own, so a club without a usable crest still gives its name, and a list with nothing usable is still a
 * success with empty maps.
 */
export async function fetchClubs(
  season: string,
  fetcher: typeof fetch = fetch,
  signal?: AbortSignal,
): Promise<ClubsResult> {
  const started = performance.now();
  let httpStatus = 0,
    bytes = 0;
  const done = (error: string): ClubsResult => ({
    ok: false,
    httpStatus,
    error,
    durationMs: Math.round(performance.now() - started),
    bytes,
  });
  try {
    const response = await fetcher(clubsUrl(season), {
      headers: { "Cache-Control": "no-cache", Pragma: "no-cache" },
      signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(10000)]) : AbortSignal.timeout(10000),
    });
    httpStatus = response.status;
    const body = await response.text();
    bytes = Buffer.byteLength(body);
    if (!response.ok) return done(`HTTP ${httpStatus}`);
    const data = (JSON.parse(body) as { data?: unknown } | null)?.data;
    if (!Array.isArray(data)) return done("Clubs list has no data list");
    const crests = new Map<string, string>(),
      shortNames = new Map<string, string>(),
      tvCodes = new Map<string, string>();
    const text = (v: unknown) => (typeof v === "string" ? v.trim() : "");
    type Club = { code?: unknown; abbreviatedName?: unknown; tvCode?: unknown; images?: { crest?: unknown } | null };
    for (const entry of data as Club[]) {
      const code = text(entry?.code);
      if (!code) continue;
      const shortName = text(entry?.abbreviatedName),
        tvCode = text(entry?.tvCode);
      if (shortName) shortNames.set(code, shortName);
      if (tvCode) tvCodes.set(code, tvCode);
      const crest = entry?.images?.crest;
      if (typeof crest !== "string") continue;
      try {
        const url = new URL(crest.trim());
        if (url.protocol === "https:") crests.set(code, url.href);
      } catch {
        // relative or malformed URL: skip this entry
      }
    }
    return { ok: true, crests, shortNames, tvCodes, durationMs: Math.round(performance.now() - started), bytes };
  } catch (e) {
    return done(e instanceof Error ? e.message : String(e));
  }
}
