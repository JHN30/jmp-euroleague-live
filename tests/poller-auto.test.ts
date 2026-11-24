// The Poller in --auto: games listed from the cached schedule by the listing window, on a fake clock.
import { test } from "node:test";
import assert from "node:assert/strict";
import { getEventListeners } from "node:events";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { Poller } from "../backend/src/live.ts";
import { loadRecording } from "../backend/src/recordings.ts";
import { GameStore } from "../backend/src/state.ts";
import { OPEN_BEFORE_MS } from "../backend/src/schedule.ts";

const MINUTE = 60_000,
  HOUR = 60 * MINUTE,
  DAY = 24 * HOUR;
// Noon UTC today: the listing window is today's UTC day, so every --auto test starts its fake clock mid-day and passes
// at any real hour.
const noon = () => Math.floor(Date.now() / DAY) * DAY + 12 * HOUR;
const recording = loadRecording(fileURLToPath(new URL("../backend/data/E2026-66.json.gz", import.meta.url)));
// The last recorded header: the game is over, so a store holding it is final.
const finalHeader = JSON.stringify(recording.events.filter((e) => e.endpoint === "header" && e.data !== undefined).at(-1)!.data);
const scheduleBody = (starts: Record<number, number>) =>
  JSON.stringify({
    data: Object.entries(starts).map(([gameCode, start]) => ({ gameCode: Number(gameCode), utcDate: new Date(start).toISOString() })),
  });

type Schedule = Record<number, number> | "fail" | 429;

// A Poller on a fake clock; `control.schedule` answers each schedule read and may be changed between steps.
function harness(
  clock: { t: number },
  schedule: Schedule,
  {
    auto = true,
    games = [] as string[],
    maxTrackingMs = null as number | null,
    refreshMs = undefined as number | undefined,
    game = async (_code: string, _path: string) => new Response(""),
  } = {},
) {
  const stores = games.map((g) => new GameStore("E2026", g, "live"));
  const lines: string[] = [];
  const requests: string[] = [];
  const gameCalls: string[][] = [];
  const control = { schedule, reads: 0 };
  const original = globalThis.fetch;
  globalThis.fetch = (async (input: URL) => {
    const code = input.searchParams.get("gamecode")!;
    requests.push(code);
    return game(code, input.pathname);
  }) as typeof fetch;
  const fetcher = (async (input: string) => {
    if (String(input).endsWith("/clubs")) return new Response("", { status: 404 });
    control.reads++;
    const s = control.schedule;
    return s === "fail" ? new Response("", { status: 503 }) : s === 429 ? new Response("", { status: 429 }) : new Response(scheduleBody(s));
  }) as typeof fetch;
  const poller = new Poller(stores, 3000, () => {}, (line) => lines.push(line), undefined, { season: "E2026", fetcher, refreshMs }, {
    now: () => clock.t,
    maxTrackingMs,
    auto,
    onGames: (removed) => gameCalls.push(removed),
  });
  const running = poller.run();
  const keys = () => poller.stores.map((s) => s.state.key);
  return {
    poller,
    lines,
    requests,
    control,
    gameCalls,
    keys,
    text: () => lines.join("\n"),
    /** Waits (real time, a few loop ticks at most) until `ok` holds. */
    until: async (ok: () => boolean, what: string, ms = 3000) => {
      const end = Date.now() + ms;
      while (!ok()) {
        if (Date.now() > end) throw Error(`timed out: ${what}`);
        await delay(20);
      }
    },
    finish: async () => {
      poller.stop.abort();
      await running;
      globalThis.fetch = original;
    },
  };
}

test("a game is listed when the clock enters its UTC day and polled from OPEN_BEFORE_MS before its start", async () => {
  const clock = { t: noon() };
  const start = clock.t + DAY; // noon UTC tomorrow
  const h = harness(clock, { 7: start });
  try {
    await h.until(() => h.control.reads === 1, "first read");
    await delay(300);
    assert.deepEqual(h.keys(), [], "tomorrow: not listed");
    clock.t = start - 12 * HOUR - 1;
    await delay(300);
    assert.deepEqual(h.keys(), [], "23:59:59.999 the day before: not listed");
    clock.t = start - 12 * HOUR;
    await h.until(() => h.keys().length === 1, "listed at 00:00 UTC on its day");
    assert.deepEqual(h.keys(), ["E2026:7"]);
    assert.equal(h.poller.collectionState("E2026:7"), "scheduled");
    assert.match(h.text(), /E2026:7 listed\n.*E2026:7 starts .*, polling opens /);
    assert.ok(h.gameCalls.length >= 1, "the addition is reported");
    clock.t = start - OPEN_BEFORE_MS - 1;
    await delay(300);
    assert.equal(h.requests.length, 0, "no request before the opening");
    clock.t = start - OPEN_BEFORE_MS;
    await h.until(() => h.requests.includes("7"), "polled at the opening");
    assert.equal(h.poller.collectionState("E2026:7"), "collecting");
  } finally {
    await h.finish();
  }
});

test("a collecting game stays listed after a refresh moves its start 3 days out", async () => {
  const clock = { t: noon() };
  const h = harness(clock, { 7: clock.t - MINUTE });
  try {
    await h.until(() => h.poller.collectionState("E2026:7") === "collecting", "collecting");
    h.control.schedule = { 7: clock.t + 72 * HOUR };
    clock.t += 61 * MINUTE;
    await h.until(() => h.control.reads === 2, "refresh");
    await delay(300);
    assert.deepEqual(h.keys(), ["E2026:7"]);
    assert.equal(h.poller.collectionState("E2026:7"), "collecting");
    assert.doesNotMatch(h.text(), /removed/);
  } finally {
    await h.finish();
  }
});

test("a finished game is removed at the next 00:00 UTC, while every schedule read fails", async () => {
  const clock = { t: noon() };
  const start = clock.t - MINUTE;
  const h = harness(clock, { 7: start }, { game: async (_c, path) => new Response(path.endsWith("/Header") ? finalHeader : "") });
  try {
    await h.until(() => h.poller.stores[0]?.state.phase === "final", "final");
    // One more tick, so the poller notes when the game turned final before the clock moves on.
    await delay(300);
    h.control.schedule = "fail";
    clock.t += 11 * MINUTE;
    await h.until(() => h.poller.collectionState("E2026:7") === "finished", "finished after the correction window");
    clock.t = noon() + 12 * HOUR - 1;
    await delay(300);
    assert.deepEqual(h.keys(), ["E2026:7"], "still listed at 23:59:59.999");
    clock.t = noon() + 12 * HOUR;
    await h.until(() => h.keys().length === 0, "removed");
    assert.match(h.text(), /E2026:7 removed: outside the listing window/);
    assert.match(h.text(), /unavailable: HTTP 503; keeping the cached schedule; retrying in/);
    assert.deepEqual(h.gameCalls.at(-1), ["E2026:7"], "the removal is reported with its key");
  } finally {
    await h.finish();
  }
});

test("a 429 on the first schedule read leaves no games, no game requests, and a halt", async () => {
  const clock = { t: noon() };
  const h = harness(clock, 429);
  try {
    await h.until(() => h.poller.halt !== null, "halt");
    clock.t += 2 * HOUR;
    await delay(300);
    assert.deepEqual(h.keys(), []);
    assert.equal(h.requests.length, 0);
    assert.equal(h.control.reads, 1, "no read after the halt");
    assert.deepEqual([h.poller.halt!.httpStatus, h.poller.halt!.source], [429, "schedule E2026"]);
    assert.equal(h.poller.scheduleStatus()!.nextAttemptAt, null);
  } finally {
    await h.finish();
  }
});

test("a game with a burst in flight is removed only after the burst settles", async () => {
  const clock = { t: noon() };
  const start = clock.t - MINUTE;
  let release: () => void = () => {};
  const held = new Promise<void>((r) => (release = r));
  let hold = true;
  const h = harness(clock, { 7: start }, {
    maxTrackingMs: HOUR,
    game: async (_c, path) => {
      if (hold && path.endsWith("/Header")) await held;
      return new Response("");
    },
  });
  try {
    await h.until(() => h.requests.includes("7"), "burst started");
    clock.t = start + 13 * HOUR;
    await h.until(() => h.poller.collectionState("E2026:7") === "expired", "expired");
    await delay(600);
    assert.deepEqual(h.keys(), ["E2026:7"], "kept while the burst is in flight");
    hold = false;
    release();
    await h.until(() => h.keys().length === 0, "removed after the burst", 1000);
  } finally {
    release();
    await h.finish();
  }
});

test("repeated listing, collection, expiry, and removal leave every map and listener at its baseline", async () => {
  const clock = { t: noon() };
  const start = clock.t + HOUR;
  clock.t = start - 25 * HOUR;
  const h = harness(clock, { 7: start }, { maxTrackingMs: HOUR });
  const p = h.poller;
  const sizes = () => [
    p.stores.length,
    p.next.size,
    p.opened.size,
    p.openedAt.size,
    p.finalSince.size,
    p.finished.size,
    p.excluded.size,
    p.expired.size,
  ];
  try {
    await h.until(() => h.control.reads === 1, "first read");
    await delay(300);
    const baseline = sizes();
    const listeners = getEventListeners(p.stop.signal, "abort").length;
    // A full lifecycle per cycle: listed and collecting, expired, then removed by the window; moving the clock back
    // lists the same game again as a new store.
    for (let i = 0; i < 5; i++) {
      clock.t = start - 5 * MINUTE;
      await h.until(() => p.collectionState("E2026:7") === "collecting" && p.next.size > 0, `cycle ${i}: collecting`);
      clock.t = start + 13 * HOUR;
      await h.until(() => p.stores.length === 0, `cycle ${i}: removed`);
      clock.t = start - 25 * HOUR;
    }
    assert.deepEqual(sizes(), baseline);
    assert.equal(getEventListeners(p.stop.signal, "abort").length, listeners);
    assert.equal(h.text().match(/E2026:7 removed/g)?.length, 5);
  } finally {
    await h.finish();
  }
});

test("an exclusion and a later admission are each reported through onGames", async () => {
  const clock = { t: noon() };
  const starts: Record<number, number> = Object.fromEntries(Array.from({ length: 10 }, (_, i) => [i + 1, clock.t - 50 * MINUTE]));
  starts[11] = clock.t - 5 * MINUTE;
  const h = harness(clock, starts, { maxTrackingMs: HOUR });
  try {
    await h.until(() => h.poller.collectionState("E2026:11") === "excluded", "excluded");
    const reported = h.gameCalls.length;
    assert.ok(reported >= 1);
    clock.t += 11 * MINUTE;
    await h.until(() => h.poller.collectionState("E2026:11") === "collecting", "admitted");
    await h.until(() => h.gameCalls.length > reported, "the admission is reported");
    assert.ok(h.gameCalls.every((removed) => removed.length === 0), "nothing was removed");
  } finally {
    await h.finish();
  }
});

test("manual mode: a failed read with every waiting game now due announces no retry", async () => {
  const t0 = Date.now();
  const clock = { t: t0 };
  const opens = t0 + 20 * MINUTE - OPEN_BEFORE_MS;
  const h = harness(clock, { 1: t0 + 20 * MINUTE, 2: t0 - MINUTE }, { auto: false, games: ["1", "2"], refreshMs: 5 * 60_000 });
  try {
    await h.until(() => h.poller.collectionState("E2026:2") === "collecting", "game 2 open");
    h.control.schedule = "fail";
    // Game 1 opens long after the 10 s retry: the retry is announced.
    clock.t = opens - 9 * MINUTE;
    await h.until(() => h.control.reads === 2, "second read");
    assert.match(h.lines.filter((l) => l.includes("unavailable")).at(-1)!, /unavailable: HTTP 503; keeping the known start times; retrying in 10s$/);
    // Game 1 is due when the next read fails: it opens on this tick, so no read follows and none is announced.
    clock.t = opens + MINUTE;
    await h.until(() => h.control.reads === 3, "third read");
    const failed = h.lines.filter((l) => l.includes("unavailable")).at(-1)!;
    assert.match(failed, /keeping the known start times$/);
    await h.until(() => h.poller.collectionState("E2026:1") === "collecting", "game 1 open");
    assert.deepEqual(h.keys(), ["E2026:1", "E2026:2"], "manual games are never removed");
  } finally {
    await h.finish();
  }
});

test("manual mode: a failed read whose last waiting game opens before the retry announces no retry, and none follows", async () => {
  const t0 = Date.now();
  const clock = { t: t0 };
  // Game 1 opens at `opens`; game 2 is already open.
  const opens = t0 + 20 * MINUTE - OPEN_BEFORE_MS;
  const h = harness(clock, { 1: t0 + 20 * MINUTE, 2: t0 - MINUTE }, { auto: false, games: ["1", "2"], refreshMs: 5 * 60_000 });
  try {
    await h.until(() => h.poller.collectionState("E2026:2") === "collecting", "game 2 open");
    h.control.schedule = "fail";
    // The refresh fails 5 s before game 1 opens; its retry would be due 5 s after that opening.
    clock.t = opens - 5_000;
    await h.until(() => h.control.reads === 2, "failed refresh");
    const failed = h.lines.filter((l) => l.includes("unavailable")).at(-1)!;
    assert.match(failed, /keeping the known start times$/, "no retry is promised");
    clock.t = opens;
    await h.until(() => h.poller.collectionState("E2026:1") === "collecting", "game 1 open");
    clock.t = opens + 2 * MINUTE;
    await delay(400);
    assert.equal(h.control.reads, 2, "no read after the last game opened");
    assert.equal(h.poller.scheduleStatus()!.nextAttemptAt, null);
  } finally {
    await h.finish();
  }
});
