import { setTimeout as delay } from "node:timers/promises";
import {
  endpoints,
  paths,
  type CollectionState,
  type Endpoint,
  type GameSchedule,
  type Halt,
  type NextGame,
  type ScheduleStatus,
  type SourceState,
} from "../../shared/model.ts";
import { GameStore, type Outcome } from "./state.ts";
import { nextRound, planCollection, planDiscovery } from "./fixtures.ts";
import { MAX_GAMES } from "./options.ts";
import { OPEN_BEFORE_MS, SCHEDULE_REFRESH_MS, fetchClubs, fetchSchedule, scheduleRetryDelay, type ClubsResult, type ScheduleResult } from "./schedule.ts";
import type { Lifecycle } from "./db/rows.ts";

// body is the raw text only when it parsed as JSON; error covers HTTP, network, empty, JSON, and schema failures.
export type FetchResult = {
  outcome: Outcome;
  httpStatus: number;
  durationMs: number;
  bytes: number;
  completedAt: number;
  body: string | null;
  error: string | null;
  age: string;
  etag: string;
  cacheControl: string;
};
// At most MAX_IN_FLIGHT upstream requests at once across all games, and GAME_IN_FLIGHT per game, so one game whose
// requests hang until the 10 s timeout cannot take every slot.
export const MAX_IN_FLIGHT = 4,
  GAME_IN_FLIGHT = 2,
  LOOP_TICK_MS = 250,
  // Supplementary endpoints poll at this multiple of the interval; each consecutive failure multiplies the wait by
  // BACKOFF_FACTOR, up to the cap for its kind, never below the endpoint's normal wait.
  SUPPLEMENTARY_FACTOR = 1.5,
  BACKOFF_FACTOR = 1.5,
  CORE_BACKOFF_MAX_MS = 60_000,
  SUPPLEMENTARY_BACKOFF_MAX_MS = 90_000,
  FINAL_MIN_MS = 2 * 60_000,
  FINAL_WINDOW_MS = 10 * 60_000;
export const coreEndpoints: readonly Endpoint[] = ["header", "boxscore", "playbyplay"];

export async function fetchEndpoint(
  store: GameStore,
  endpoint: Endpoint,
  fetcher: typeof fetch = fetch,
  signal?: AbortSignal,
): Promise<FetchResult> {
  const url = new URL(`https://live.euroleague.net/api/${paths[endpoint]}`);
  url.search = new URLSearchParams({ gamecode: store.state.game, seasoncode: store.state.season }).toString();
  let httpStatus = 0,
    bytes = 0,
    outcome: Outcome,
    json: string | null = null,
    error: string | null = null,
    age = "",
    etag = "",
    cacheControl = "";
  const started = performance.now();
  let completedAt: number;
  try {
    // Same request headers as the research monitor, so recordings are comparable with earlier runs.
    const response = await fetcher(url, {
      headers: { "Cache-Control": "no-cache", Pragma: "no-cache" },
      signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(10000)]) : AbortSignal.timeout(10000),
    });
    httpStatus = response.status;
    age = response.headers.get("age") ?? "";
    etag = response.headers.get("etag") ?? "";
    cacheControl = response.headers.get("cache-control") ?? "";
    const body = await response.text();
    bytes = Buffer.byteLength(body);
    if (!response.ok) throw Error(`HTTP ${httpStatus}`);
    if (!body.trim()) throw Error("Empty response body");
    const data: unknown = JSON.parse(body);
    json = body;
    completedAt = Date.now();
    outcome = store.apply({ at: completedAt, endpoint, httpStatus, data }, Math.round(performance.now() - started));
    if (outcome === "error") error = store.state.sources[endpoint].error;
  } catch (e) {
    error = e instanceof Error ? e.message : String(e);
    completedAt = Date.now();
    outcome = store.apply({ at: completedAt, endpoint, httpStatus, error }, Math.round(performance.now() - started));
  }
  return {
    outcome,
    httpStatus,
    durationMs: Math.round(performance.now() - started),
    bytes,
    completedAt,
    body: json,
    error,
    age,
    etag,
    cacheControl,
  };
}

export function nextPollDelay(source: SourceState, endpoint: Endpoint, interval: number, final = false) {
  const core = coreEndpoints.includes(endpoint);
  const base = core ? interval : interval * SUPPLEMENTARY_FACTOR;
  const normal = Math.round(final ? Math.max(base, FINAL_MIN_MS) : base);
  if (source.status === "ok") return normal;
  const cap = core ? CORE_BACKOFF_MAX_MS : SUPPLEMENTARY_BACKOFF_MAX_MS;
  return Math.max(normal, Math.round(Math.min(cap, normal * BACKOFF_FACTOR ** source.failures)));
}

// One-line description of the cadence an interval produces for `games` open games, printed at startup.
export function describeSchedule(interval: number, games: number) {
  const s = (ms: number) => `${+(ms / 1000).toFixed(1)}s`;
  const perGame = coreEndpoints.length / interval + (endpoints.length - coreEndpoints.length) / (interval * SUPPLEMENTARY_FACTOR);
  return `core ${coreEndpoints.join("/")} every ${s(interval)}, supplementary every ${s(interval * SUPPLEMENTARY_FACTOR)}; failures/empty bodies back off ×${BACKOFF_FACTOR} per consecutive failure (cap ${s(CORE_BACKOFF_MAX_MS)} core, ${s(SUPPLEMENTARY_BACKOFF_MAX_MS)} supplementary, never below the normal wait); final games ≥${s(FINAL_MIN_MS)} for ${s(FINAL_WINDOW_MS)}; each game's due endpoints are fetched together and pushed as one update, at most ${GAME_IN_FLIGHT} requests per game and ${MAX_IN_FLIGHT} in total at once; about ${(games * perGame * 1000).toFixed(1)} req/s with ${games} game${games === 1 ? "" : "s"} open`;
}

export const timestamp = () => new Date().toISOString();
const pad = (v: string | number, n: number) => String(v).padEnd(n);

/** With these options the Poller reads the season schedule and polls each game only from OPEN_BEFORE_MS before its start. */
export type ScheduleOptions = {
  season: string;
  fetcher?: typeof fetch;
  observe?: (result: ScheduleResult) => void;
  /** Wait between successful reads; failed reads retry sooner (scheduleRetryDelay). Default one hour. */
  refreshMs?: number;
};

/**
 * `now` is the clock for every scheduling decision (tests pass a fake one); `onStatus` runs when the service status may
 * have changed; `maxTrackingMs` stops a collecting game that has no final that long after its start (null: no maximum).
 * `auto` lists games from the cached schedule (planDiscovery) instead of a fixed set, mutating `stores` in place;
 * `onGames` runs once per tick in which a game was added, removed, or changed collection state, with the removed keys.
 * `onLifecycle` runs for a game whenever its lifecycle (collection state, opening time, final first seen) changes, so it
 * can be stored; it never pushes to viewers.
 */
export type PollerOptions = {
  now?: () => number;
  onStatus?: () => void;
  maxTrackingMs?: number | null;
  auto?: boolean;
  onGames?: (removed: string[]) => void;
  onLifecycle?: (store: GameStore) => void;
};

const iso = (ms: number | null) => (ms === null ? null : new Date(ms).toISOString());

// One scheduler for every configured game and endpoint: per-game bursts under MAX_IN_FLIGHT and GAME_IN_FLIGHT.
// Visitors never add upstream requests.
export class Poller {
  stop = new AbortController();
  blocked = false;
  next = new Map<string, number>();
  finalSince = new Map<string, number>();
  finished = new Set<string>();
  // A game that has begun polling stays open, whatever a later schedule refresh says.
  opened = new Set<string>();
  openedAt = new Map<string, number>();
  // Due without a free slot (MAX_GAMES collecting), and stopped at the maximum tracking time without a final.
  excluded = new Set<string>();
  expired = new Set<string>();
  readonly maxTrackingMs: number | null;
  readonly auto: boolean;
  // Set during a tick when the game list or a collection state changed; reported once through onGames at its end.
  private gamesChanged = false;
  private removedKeys: string[] = [];
  scheduleRead = false;
  scheduleDue = 0;
  // The last successful read stays in place through failed ones; failures count consecutive failed reads.
  scheduleCache: Extract<ScheduleResult, { ok: true }> | null = null;
  scheduleFailures = 0;
  scheduleError: string | null = null;
  scheduleAttemptAt: number | null = null;
  scheduleSuccessAt: number | null = null;
  // The season's clubs list (crests, short names, TV codes by club code): null until a read succeeds, then kept for the
  // whole run.
  clubs: Extract<ClubsResult, { ok: true }> | null = null;
  halt: Halt | null = null;
  readonly now: () => number;
  private bursts = new Map<string, Promise<void>>();
  private inFlight = 0;
  private waiting: (() => void)[] = [];
  private failure: { error: unknown } | null = null;
  constructor(
    public stores: GameStore[],
    public interval: number,
    public changed: (s: GameStore) => void,
    public log: (line: string) => void = console.log,
    public observe?: (store: GameStore, endpoint: Endpoint, result: FetchResult) => void,
    public schedule?: ScheduleOptions,
    public hooks: PollerOptions = {},
  ) {
    this.now = hooks.now ?? Date.now;
    this.maxTrackingMs = hooks.maxTrackingMs ?? null;
    this.auto = hooks.auto ?? false;
  }

  /** Where a game is in collection: expired and finished are final states; opened games are collecting. */
  collectionState(key: string): CollectionState {
    if (this.expired.has(key)) return "expired";
    if (this.finished.has(key)) return "finished";
    if (this.opened.has(key)) return "collecting";
    return this.excluded.has(key) ? "excluded" : "scheduled";
  }

  /** The game's lifecycle as stored for a restart (build-plan 34). */
  lifecycle(key: string): Lifecycle {
    return { collection: this.collectionState(key), openedAt: this.openedAt.get(key) ?? null, finalSince: this.finalSince.get(key) ?? null };
  }

  /**
   * Puts a game read back from the database (one of `stores`) where it was before the restart: a collecting game polls on
   * the next tick and finishes only what is left of its correction window; a finished or expired game is never polled.
   * Call before `run`. A scheduled or excluded game needs nothing: it is planned like a new one.
   */
  restore(key: string, { collection, openedAt, finalSince }: Lifecycle) {
    const store = this.stores.find((s) => s.state.key === key);
    if (!store || (collection !== "collecting" && collection !== "finished" && collection !== "expired")) return;
    this.opened.add(key);
    this.openedAt.set(key, openedAt ?? this.now());
    if (finalSince !== null) this.finalSince.set(key, finalSince);
    if (collection === "collecting") return;
    (collection === "finished" ? this.finished : this.expired).add(key);
    for (const s of Object.values(store.state.sources)) s.nextCheckAt = null;
  }

  /** Keys of the games due without a slot, in the order they would get one. */
  excludedKeys() {
    const start = (s: GameStore) => (s.state.schedule ? Date.parse(s.state.schedule.start) : -Infinity);
    return this.stores
      .filter((s) => this.excluded.has(s.state.key))
      .sort((a, b) => start(a) - start(b) || Number(a.state.game) - Number(b.state.game))
      .map((s) => s.state.key);
  }

  /**
   * Whether another schedule read is planned: in `--auto` for the whole run; otherwise always until the first, then
   * while some game has not opened.
   */
  private get scheduleWanted() {
    return (
      !!this.schedule &&
      !this.blocked &&
      (this.auto || !this.scheduleRead || this.stores.some((s) => !this.opened.has(s.state.key)))
    );
  }

  /** The schedule read as the service status reports it; null without schedule options. */
  scheduleStatus(): ScheduleStatus | null {
    if (!this.schedule) return null;
    const attempted = this.scheduleAttemptAt !== null;
    return {
      state: !attempted ? "loading" : this.scheduleFailures ? "retrying" : "ok",
      fixtures: this.scheduleCache?.starts.size ?? null,
      lastAttemptAt: iso(this.scheduleAttemptAt),
      lastSuccessAt: iso(this.scheduleSuccessAt),
      nextAttemptAt: attempted && this.scheduleWanted ? iso(this.scheduleDue) : null,
      error: this.scheduleFailures ? this.scheduleError : null,
    };
  }

  /** Keys of the games being collected: opened, not past their final correction window, and not expired. */
  collecting() {
    return this.stores.map((s) => s.state.key).filter((key) => this.collectionState(key) === "collecting");
  }

  /** Stops every game after a 403/429 from `from` (a game endpoint or the schedule). */
  private restrict(httpStatus: number, from: string) {
    if (this.blocked) return;
    this.blocked = true;
    this.halt = { httpStatus: httpStatus as Halt["httpStatus"], source: from, at: new Date(this.now()).toISOString() };
    for (const game of this.stores) {
      game.state.halted = true;
      for (const src of Object.values(game.state.sources)) src.nextCheckAt = null;
    }
    this.log(
      `${timestamp()} ACCESS RESTRICTED: HTTP ${httpStatus} from ${from}. All polling stopped for every game; review before restarting.`,
    );
    // Queued workers must see the stop now; a schedule restriction comes with no release that would wake them.
    this.wake();
    this.hooks.onStatus?.();
  }

  /**
   * Reads the schedule: the first time, then every refresh while some game has not opened. A failed read keeps the
   * cached schedule and retries after scheduleRetryDelay; a 403/429 stops everything instead.
   */
  private async readSchedule(options: ScheduleOptions) {
    const result = await fetchSchedule(options.season, options.fetcher, this.stop.signal);
    if (this.stop.signal.aborted) return;
    const refreshMs = options.refreshMs ?? SCHEDULE_REFRESH_MS;
    this.scheduleRead = true;
    this.scheduleAttemptAt = this.now();
    options.observe?.(result);
    const head = `${timestamp()} schedule ${options.season} HTTP ${result.ok ? 200 : result.httpStatus || "---"} ${result.durationMs}ms`;
    if (!result.ok) {
      this.scheduleFailures++;
      this.scheduleError = result.error;
      const retryMs = scheduleRetryDelay(this.scheduleFailures, refreshMs);
      this.scheduleDue = this.scheduleAttemptAt + retryMs;
      const known = this.stores.some((s) => s.state.schedule);
      const restricted = result.httpStatus === 403 || result.httpStatus === 429;
      // In --auto reads go on for the whole run. Otherwise a retry is announced only while some game will still be
      // unopened when it is due: one waiting for a slot, or one whose opening is not before the retry (the read runs
      // before that tick's openings). A game opening sooner leaves no reason to read again, so no retry follows.
      const retry =
        !restricted &&
        (this.auto ||
          this.stores.some((s) => {
            const { key, schedule } = s.state;
            return (
              !this.opened.has(key) &&
              (this.excluded.has(key) || (!!schedule && Date.parse(schedule.opensAt) >= this.scheduleDue))
            );
          }));
      const kept = this.auto
        ? this.scheduleCache
          ? "keeping the cached schedule"
          : "no games until a read succeeds"
        : known
          ? "keeping the known start times"
          : "games poll immediately";
      this.log(`${head} unavailable: ${result.error}; ${kept}${retry ? `; retrying in ${retryMs / 1000}s` : ""}`);
      if (restricted) {
        this.restrict(result.httpStatus, `schedule ${options.season}`);
        for (const store of this.stores) this.changed(store);
      }
      this.hooks.onStatus?.();
      return;
    }
    this.scheduleFailures = 0;
    this.scheduleError = null;
    this.scheduleCache = result;
    this.scheduleSuccessAt = this.scheduleAttemptAt;
    this.scheduleDue = this.scheduleAttemptAt + refreshMs;
    this.hooks.onStatus?.();
    this.log(`${head} ${result.starts.size} games`);
    const clubsLoaded = !this.clubs && (await this.readClubs(options.season, options.fetcher));
    if (this.stop.signal.aborted || this.blocked) return;
    for (const store of this.stores) {
      if (this.opened.has(store.state.key)) {
        if (clubsLoaded) this.addClubs(store);
        continue;
      }
      if (!result.starts.has(Number(store.state.game))) {
        if (!store.state.schedule) this.log(`${timestamp()} ${store.state.key} not in schedule: polling now`);
        continue;
      }
      this.applySchedule(store, result);
    }
  }

  /**
   * Reads the season's clubs list for crests and short names, after a successful schedule read until one succeeds. A
   * failure leaves them out and retries with the next schedule read; a 403/429 stops everything, as from any upstream
   * source. Returns whether the list was loaded by this read.
   */
  private async readClubs(season: string, fetcher?: typeof fetch) {
    const result = await fetchClubs(season, fetcher, this.stop.signal);
    if (this.stop.signal.aborted) return false;
    const head = `${timestamp()} clubs ${season} HTTP ${result.ok ? 200 : result.httpStatus || "---"} ${result.durationMs}ms`;
    if (result.ok) {
      this.clubs = result;
      this.log(`${head} ${result.crests.size} crests, ${result.shortNames.size} short names`);
      return true;
    }
    const restricted = result.httpStatus === 403 || result.httpStatus === 429;
    this.log(`${head} unavailable: ${result.error}${restricted ? "" : "; retrying with the next schedule read"}`);
    if (restricted) {
      this.restrict(result.httpStatus, `clubs ${season}`);
      for (const store of this.stores) this.changed(store);
      this.hooks.onStatus?.();
    }
    return false;
  }

  /**
   * What the clubs list adds to a schedule with these club codes: crest URLs ("" for a side without one), short names (a
   * side without one keeps its schedule name), and TV codes only when the schedule has none. A field is left out when
   * neither side has a value from the list.
   */
  private clubFacts(
    home: string | undefined,
    away: string | undefined,
    names: [string, string] | undefined,
    tvCodes: [string, string] | undefined,
  ): Pick<GameSchedule, "tvCodes" | "crests" | "shortNames"> {
    const clubs = this.clubs;
    if (!clubs || !home || !away) return {};
    const pair = (map: Map<string, string>, fallback: [string, string] | undefined) => {
      const found = [map.get(home), map.get(away)];
      return found[0] || found[1]
        ? ([found[0] ?? fallback?.[0] ?? "", found[1] ?? fallback?.[1] ?? ""] as [string, string])
        : undefined;
    };
    const crests = pair(clubs.crests, undefined),
      shortNames = pair(clubs.shortNames, names),
      codes = tvCodes ? undefined : pair(clubs.tvCodes, undefined);
    return { ...(codes ? { tvCodes: codes } : {}), ...(crests ? { crests } : {}), ...(shortNames ? { shortNames } : {}) };
  }

  /** Gives an opened game, whose schedule no longer changes, its crests and short names once the clubs list arrives. */
  private addClubs(store: GameStore) {
    const schedule = store.state.schedule;
    if (!schedule) return;
    const next = { ...schedule, ...this.clubFacts(schedule.home, schedule.away, schedule.names, schedule.tvCodes) };
    if (JSON.stringify(next) === JSON.stringify(schedule)) return;
    store.setSchedule(next);
    this.log(`${timestamp()} ${store.state.key} club details added`);
    this.changed(store);
  }

  /** A game's schedule from a schedule read and the clubs list, built in the same field order every time. */
  private scheduleFor(game: number, cache: Extract<ScheduleResult, { ok: true }>): GameSchedule | null {
    const start = cache.starts.get(game);
    if (start === undefined) return null;
    const [home, away] = cache.teams.get(game) ?? [];
    const capacity = cache.capacities.get(game);
    const tvCodes = cache.tvCodes.get(game);
    const facts = cache.facts.get(game);
    const clubs = this.clubFacts(home, away, facts?.names, tvCodes);
    return {
      start: new Date(start).toISOString(),
      opensAt: new Date(start - OPEN_BEFORE_MS).toISOString(),
      ...(home && away ? { home, away } : {}),
      ...(tvCodes ?? clubs.tvCodes ? { tvCodes: tvCodes ?? clubs.tvCodes } : {}),
      ...(capacity ? { capacity } : {}),
      ...facts,
      ...(clubs.crests ? { crests: clubs.crests } : {}),
      ...(clubs.shortNames ? { shortNames: clubs.shortNames } : {}),
    };
  }

  /**
   * `--auto` only: the games of the next round after the listing window, from the cached schedule (no upstream call);
   * null before a successful read, in other modes, or after the season's last game.
   */
  nextGames(): NextGame[] | null {
    const cache = this.scheduleCache;
    if (!this.auto || !cache) return null;
    const rounds = new Map([...cache.starts.keys()].map((game) => [game, cache.facts.get(game)?.round]));
    const games = nextRound(cache.starts, rounds, this.now()).map((game) => ({ game: String(game), schedule: this.scheduleFor(game, cache)! }));
    return games.length ? games : null;
  }

  /** Gives an unopened game its start and facts from a schedule read, logging and pushing only a real change. */
  private applySchedule(store: GameStore, cache: Extract<ScheduleResult, { ok: true }>) {
    const schedule = this.scheduleFor(Number(store.state.game), cache);
    if (!schedule) return;
    // Built in the same field order every time, so equal schedules serialize equally.
    if (JSON.stringify(store.state.schedule) === JSON.stringify(schedule)) return;
    store.setSchedule(schedule);
    // Until it opens, the next request for every endpoint is the opening.
    for (const source of Object.values(store.state.sources)) source.nextCheckAt = schedule.opensAt;
    this.log(`${timestamp()} ${store.state.key} starts ${schedule.start}, polling opens ${schedule.opensAt}`);
    this.changed(store);
  }

  /**
   * `--auto` only: lists the cached schedule's games inside the window and removes listed games that left it, except
   * collecting ones and those with a burst in flight (removed on a later tick, once it settles).
   */
  private discover(now: number, cache: Extract<ScheduleResult, { ok: true }>) {
    const { add, remove } = planDiscovery({
      starts: cache.starts,
      listed: this.stores.map(({ state: { key, game } }) => ({
        key,
        game: Number(game),
        state: this.collectionState(key),
        busy: this.bursts.has(key),
      })),
      now,
    });
    for (const key of remove) {
      this.stores.splice(
        this.stores.findIndex((s) => s.state.key === key),
        1,
      );
      for (const endpoint of endpoints) this.next.delete(`${key}:${endpoint}`);
      this.finalSince.delete(key);
      this.openedAt.delete(key);
      for (const set of [this.finished, this.opened, this.excluded, this.expired]) set.delete(key);
      this.removedKeys.push(key);
      this.log(`${timestamp()} ${key} removed: outside the listing window`);
    }
    for (const code of add) {
      const store = new GameStore(this.schedule!.season, String(code), "live");
      this.stores.push(store);
      this.log(`${timestamp()} ${store.state.key} listed`);
      this.applySchedule(store, cache);
    }
    if (add.length || remove.length) this.gamesChanged = true;
  }

  /**
   * Applies this moment's collection plan: expires games past their maximum tracking time, then opens due games into
   * free slots (MAX_GAMES collecting at most) and excludes the rest until a slot frees.
   */
  private reconcile() {
    const now = this.now();
    if (this.auto && this.scheduleCache) this.discover(now, this.scheduleCache);
    const plan = planCollection({
      games: this.stores.map((store) => {
        const { key, game, schedule, phase } = store.state;
        return {
          key,
          game: Number(game),
          state: this.collectionState(key),
          start: schedule ? Date.parse(schedule.start) : null,
          opensAt: schedule ? Date.parse(schedule.opensAt) : null,
          openedAt: this.openedAt.get(key) ?? null,
          final: phase === "final",
        };
      }),
      now,
      limit: MAX_GAMES,
      maxTrackingMs: this.maxTrackingMs,
    });
    const byKey = new Map(this.stores.map((s) => [s.state.key, s]));
    for (const key of plan.expire) {
      const store = byKey.get(key)!;
      this.expired.add(key);
      for (const s of Object.values(store.state.sources)) s.nextCheckAt = null;
      this.hooks.onLifecycle?.(store);
      const hours = this.maxTrackingMs! / 3_600_000;
      this.log(
        `${timestamp()} ${key} tracking expired: no final ${hours} h after its ${store.state.schedule ? "start" : "opening"}; polling stopped`,
      );
      this.changed(store);
    }
    for (const key of [...plan.open, ...plan.admit]) {
      this.opened.add(key);
      this.openedAt.set(key, now);
      const admitted = this.excluded.delete(key);
      if (admitted) this.log(`${timestamp()} ${key} collecting: a slot freed`);
      else if (byKey.get(key)!.state.schedule) this.log(`${timestamp()} ${key} polling opens`);
      this.hooks.onLifecycle?.(byKey.get(key)!);
    }
    for (const key of plan.exclude) {
      this.excluded.add(key);
      this.log(`${timestamp()} ${key} excluded: ${MAX_GAMES} games collecting`);
      this.hooks.onLifecycle?.(byKey.get(key)!);
    }
    for (const key of plan.release) {
      this.excluded.delete(key);
      this.log(`${timestamp()} ${key} waiting: polling opens ${byKey.get(key)!.state.schedule!.opensAt}`);
      this.hooks.onLifecycle?.(byKey.get(key)!);
    }
    // reportGames cleared the flag at the end of the last tick, so here it means this tick's discovery changed the list.
    const transitions = plan.expire.length + plan.open.length + plan.admit.length + plan.exclude.length + plan.release.length;
    if (transitions) this.gamesChanged = true;
    if (this.gamesChanged) this.hooks.onStatus?.();
  }

  /** Reports this tick's game list changes once, with the keys removed since the last report. */
  private reportGames() {
    if (!this.gamesChanged) return;
    this.gamesChanged = false;
    this.hooks.onGames?.(this.removedKeys.splice(0));
  }

  /** Stopped or restricted; any halted game counts, so no request starts once a 403/429 has been applied. */
  private get done() {
    return this.stop.signal.aborted || this.blocked || this.stores.some((s) => s.state.halted);
  }

  private async acquire() {
    while (this.inFlight >= MAX_IN_FLIGHT && !this.done) await new Promise<void>((resolve) => this.waiting.push(resolve));
    if (this.done) return false;
    this.inFlight++;
    return true;
  }

  private release() {
    this.inFlight--;
    if (this.done) this.wake();
    else this.waiting.shift()?.();
  }

  private wake() {
    for (const resolve of this.waiting.splice(0)) resolve();
  }

  /** True once a final game has stayed final for FINAL_WINDOW_MS; it is then no longer polled. */
  private finalDone(store: GameStore) {
    const { key } = store.state;
    if (store.state.phase !== "final") {
      // A correction took the final back: the window starts again when the final returns.
      if (this.finalSince.delete(key)) this.hooks.onLifecycle?.(store);
      this.finished.delete(key);
      return false;
    }
    if (!this.finalSince.has(key)) {
      this.finalSince.set(key, this.now());
      this.hooks.onLifecycle?.(store);
    }
    if (this.now() - this.finalSince.get(key)! <= FINAL_WINDOW_MS) return false;
    if (!this.finished.has(key)) {
      this.finished.add(key);
      for (const s of Object.values(store.state.sources)) s.nextCheckAt = null;
      this.log(`${timestamp()} ${key} final for ${FINAL_WINDOW_MS / 60_000} min: polling finished for this game`);
      this.gamesChanged = true;
      this.hooks.onLifecycle?.(store);
      this.changed(store);
      this.hooks.onStatus?.();
    }
    return true;
  }

  /** Fetches a game's due endpoints concurrently, then logs them in endpoint order and pushes one update. */
  private async burst(store: GameStore, due: Endpoint[]) {
    const queue = [...due];
    const results = new Map<Endpoint, FetchResult>();
    let restricted: Endpoint | undefined;
    const worker = async () => {
      let endpoint: Endpoint | undefined;
      while ((endpoint = queue.shift()) && (await this.acquire())) {
        try {
          // A stop or restriction can land between taking the slot and resuming here; no request starts after it.
          if (this.done) break;
          const result = await fetchEndpoint(store, endpoint, fetch, this.stop.signal);
          // Aborted by the stop before any response: not an observation. A response that arrived is still recorded.
          if (this.stop.signal.aborted && !result.httpStatus) break;
          results.set(endpoint, result);
          // Restrict at once, not when the burst settles: the log names the first 403/429 and viewers see the stop now.
          if (result.outcome === "blocked" && !this.blocked) {
            restricted = endpoint;
            this.settle(store, endpoint, result);
            this.restrict(result.httpStatus, `${store.state.key} ${endpoint}`);
            for (const game of this.stores) this.changed(game);
          }
        } finally {
          this.release();
        }
      }
    };
    await Promise.all(Array.from({ length: GAME_IN_FLIGHT }, worker));
    // Record in completion order; terminal request lines still follow endpoint order.
    for (const [endpoint, result] of results) this.observe?.(store, endpoint, result);
    for (const endpoint of due) {
      const result = results.get(endpoint);
      if (result && endpoint !== restricted) this.settle(store, endpoint, result);
    }
    if (this.stop.signal.aborted) return;
    if (this.blocked) for (const game of this.stores) this.changed(game);
    else this.changed(store);
  }

  private settle(store: GameStore, endpoint: Endpoint, result: FetchResult) {
    const s = store.state.sources[endpoint];
    const backoff = nextPollDelay(s, endpoint, this.interval, store.state.phase === "final");
    this.next.set(`${store.state.key}:${endpoint}`, this.now() + backoff);
    const halted = store.state.halted;
    // An expiry during the burst already cleared the next check; a late result must not bring it back.
    if (!halted && !this.expired.has(store.state.key)) s.nextCheckAt = new Date(this.now() + backoff).toISOString();
    this.log(
      `${timestamp()} ${pad(store.state.key, 10)} ${pad(endpoint, 15)} HTTP ${pad(result.httpStatus || "---", 3)} ${String(result.durationMs).padStart(5)}ms ${String(result.bytes).padStart(8)}B ${pad(result.outcome, 9)} ${halted ? "next —" : `next ${(backoff / 1000).toFixed(1)}s`}${s.failures ? ` (failures ${s.failures})` : ""}${s.error && result.outcome !== "empty" ? ` ${s.error}` : ""}`,
    );
  }

  /** Each tick starts a burst for every open game with due endpoints and none in flight; games never wait on each other. */
  async run() {
    const wake = () => this.wake();
    this.stop.signal.addEventListener("abort", wake);
    while (!this.done) {
      if (this.schedule && this.scheduleWanted && this.now() >= this.scheduleDue) await this.readSchedule(this.schedule);
      if (this.done) break;
      this.reconcile();
      for (const store of this.stores) {
        const { key } = store.state;
        if (this.done) break;
        // A finished game stays finished: only polling could bring a correction, and it is not polled (a restored one may
        // hold no final-first-seen time).
        if (this.bursts.has(key) || !this.opened.has(key) || this.expired.has(key) || this.finished.has(key) || this.finalDone(store)) continue;
        const due = endpoints.filter((e) => (this.next.get(`${key}:${e}`) ?? 0) <= this.now());
        if (!due.length) continue;
        const burst = this.burst(store, due)
          .catch((e: unknown) => {
            this.failure ??= { error: e };
            this.stop.abort();
          })
          .finally(() => this.bursts.delete(key));
        this.bursts.set(key, burst);
      }
      this.reportGames();
      await delay(LOOP_TICK_MS, undefined, { signal: this.stop.signal }).catch(() => {});
    }
    await Promise.all(this.bursts.values());
    this.stop.signal.removeEventListener("abort", wake);
    if (this.failure) throw this.failure.error;
  }
}
