import { test } from "node:test";
import assert from "node:assert/strict";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { Poller } from "../backend/src/live.ts";
import { loadRecording } from "../backend/src/recordings.ts";
import { GameStore } from "../backend/src/state.ts";

const MINUTE = 60_000,
  HOUR = 60 * MINUTE;
const recording = loadRecording(fileURLToPath(new URL("../backend/data/E2026-66.json.gz", import.meta.url)));
const header = recording.events.find((e) => e.endpoint === "header" && e.data !== undefined)!;
const scheduleBody = (starts: Record<number, number>) =>
  JSON.stringify({
    data: Object.entries(starts).map(([gameCode, start]) => ({ gameCode: Number(gameCode), utcDate: new Date(start).toISOString() })),
  });

// A Poller on a fake clock with game fetches answered by `game` (default: an empty body, so no phase changes).
function lifecycle(
  starts: Record<number, number>,
  clock: { t: number },
  maxTrackingMs: number | null,
  game: (code: string, path: string) => Promise<Response> = async () => new Response(""),
) {
  const stores = Object.keys(starts).map((g) => new GameStore("E2026", g, "live"));
  const lines: string[] = [];
  const requests: string[] = [];
  let statusCalls = 0;
  const original = globalThis.fetch;
  globalThis.fetch = (async (input: URL) => {
    const code = input.searchParams.get("gamecode")!;
    requests.push(code);
    return game(code, input.pathname);
  }) as typeof fetch;
  const fetcher = (async () => new Response(scheduleBody(starts))) as typeof fetch;
  const poller = new Poller(stores, 3000, () => {}, (line) => lines.push(line), undefined, { season: "E2026", fetcher }, {
    now: () => clock.t,
    onStatus: () => statusCalls++,
    maxTrackingMs,
  });
  const running = poller.run();
  return {
    stores,
    lines,
    requests,
    poller,
    statusCalls: () => statusCalls,
    text: () => lines.join("\n"),
    advance: async (ms: number) => {
      clock.t += ms;
      await delay(600);
    },
    finish: async () => {
      poller.stop.abort();
      await running;
      globalThis.fetch = original;
    },
  };
}

test("13 started games: 12 collect, the 13th is excluded once, logged, and makes no request", async () => {
  const clock = { t: Date.now() };
  const starts = Object.fromEntries(Array.from({ length: 13 }, (_, i) => [i + 1, clock.t - MINUTE]));
  const h = lifecycle(starts, clock, null);
  try {
    await delay(800);
    await h.advance(30_000);
    assert.equal(h.poller.collecting().length, 12);
    assert.deepEqual(h.poller.excludedKeys(), ["E2026:13"], "same start: the highest game code waits");
    assert.equal(h.poller.collectionState("E2026:13"), "excluded");
    assert.equal(h.lines.filter((l) => l.endsWith("E2026:13 excluded: 12 games collecting")).length, 1);
    assert.ok(!h.requests.includes("13"), "an excluded game makes no request");
    assert.ok(h.requests.includes("12"));
  } finally {
    await h.finish();
  }
});

test("expiry stops a game without a final, keeps its data, and frees its slot for the excluded game", async () => {
  const clock = { t: Date.now() };
  // Games 1-12 started 50 minutes ago; game 13 started 5 minutes ago, so it waits for a slot.
  const starts: Record<number, number> = Object.fromEntries(Array.from({ length: 12 }, (_, i) => [i + 1, clock.t - 50 * MINUTE]));
  starts[13] = clock.t - 5 * MINUTE;
  const h = lifecycle(starts, clock, HOUR);
  try {
    await delay(800);
    assert.equal(h.poller.collectionState("E2026:13"), "excluded");
    // Game 1 holds valid data from before the expiry.
    h.stores[0].apply({ at: Date.now(), endpoint: "header", httpStatus: 200, data: header.data });
    const data = JSON.stringify(h.stores[0].state.data);
    assert.ok(h.stores[0].state.data.header, "seeded header");
    await h.advance(11 * MINUTE);
    assert.equal(h.poller.collectionState("E2026:1"), "expired");
    assert.equal(h.poller.collectionState("E2026:13"), "collecting", "admitted into a freed slot");
    assert.match(h.text(), /E2026:1 tracking expired: no final 1 h after its start; polling stopped/);
    assert.match(h.text(), /E2026:13 collecting: a slot freed/);
    assert.ok(Object.values(h.stores[0].state.sources).every((s) => s.nextCheckAt === null));
    assert.equal(JSON.stringify(h.stores[0].state.data), data, "the last valid data is kept");
    const before = h.requests.filter((c) => c === "1").length;
    await h.advance(5 * MINUTE);
    assert.equal(h.requests.filter((c) => c === "1").length, before, "no request after expiry");
    assert.ok(h.requests.includes("13"), "the admitted game is polled");
    assert.deepEqual(h.poller.excludedKeys(), []);
    assert.ok(!h.poller.collecting().includes("E2026:1"));
    assert.ok(h.statusCalls() >= 3, "opening, exclusion, and expiry each report a status change");
  } finally {
    await h.finish();
  }
});

test("a response arriving after the game expired does not bring back its next check", async () => {
  const clock = { t: Date.now() };
  let release: () => void = () => {};
  const held = new Promise<void>((r) => (release = r));
  const h = lifecycle({ 1: clock.t - MINUTE }, clock, HOUR, async (_code, path) => {
    if (path.endsWith("/Header")) await held;
    return new Response("");
  });
  try {
    await delay(800);
    await h.advance(HOUR);
    assert.equal(h.poller.collectionState("E2026:1"), "expired");
    release();
    await delay(300);
    assert.equal(h.stores[0].state.sources.header.nextCheckAt, null);
  } finally {
    release();
    await h.finish();
  }
});

// Restart recovery (build-plan 34): games restored from the database pick up where the last run left them.
const finalStore = (game: string) => {
  const store = new GameStore("E2026", game, "live");
  for (const e of recording.events) store.apply(e);
  return store;
};
/** A Poller with no schedule over restored games on a fake clock; game fetches answer an empty body (data kept). */
function restoredPoller(stores: GameStore[], clock: { t: number }, setup: (p: Poller) => void, maxTrackingMs: number | null = null) {
  const requests: string[] = [];
  const lines: string[] = [];
  const lifecycles: string[] = [];
  const original = globalThis.fetch;
  globalThis.fetch = (async (input: URL) => {
    requests.push(input.searchParams.get("gamecode")!);
    return new Response("");
  }) as typeof fetch;
  const poller: Poller = new Poller(stores, 3000, () => {}, (l) => lines.push(l), undefined, undefined, {
    now: () => clock.t,
    maxTrackingMs,
    onLifecycle: (s) => lifecycles.push(`${s.state.key} ${JSON.stringify(poller.lifecycle(s.state.key))}`),
  });
  setup(poller);
  const running = poller.run();
  return {
    poller,
    requests,
    lines,
    lifecycles,
    advance: async (ms: number) => {
      clock.t += ms;
      await delay(600);
    },
    finish: async () => {
      poller.stop.abort();
      await running;
      globalThis.fetch = original;
    },
  };
}

test("restored finished and expired games make no request and keep their state; a restored collecting game polls at once", async () => {
  const clock = { t: Date.now() };
  const [done, stopped, live] = [finalStore("1"), finalStore("2"), new GameStore("E2026", "3", "live")];
  const h = restoredPoller([done, stopped, live], clock, (p) => {
    p.restore("E2026:1", { collection: "finished", openedAt: clock.t - 3 * HOUR, finalSince: clock.t - HOUR });
    p.restore("E2026:2", { collection: "expired", openedAt: clock.t - 7 * HOUR, finalSince: null });
    p.restore("E2026:3", { collection: "collecting", openedAt: clock.t - HOUR, finalSince: null });
  });
  try {
    await delay(800);
    assert.deepEqual([...new Set(h.requests)], ["3"], "only the collecting game is polled, without waiting for an opening");
    assert.deepEqual(["E2026:1", "E2026:2", "E2026:3"].map((k) => h.poller.collectionState(k)), ["finished", "expired", "collecting"]);
    assert.deepEqual(h.poller.lifecycle("E2026:3"), { collection: "collecting", openedAt: clock.t - HOUR, finalSince: null });
    assert.ok([done, stopped].every((s) => Object.values(s.state.sources).every((src) => src.nextCheckAt === null)));
    await h.advance(30 * MINUTE);
    assert.ok(!h.requests.includes("1") && !h.requests.includes("2"));
    assert.deepEqual(h.lifecycles, [], "restoring is not a lifecycle change");
  } finally {
    await h.finish();
  }
});

test("a game restored 4 minutes into its correction window polls for the 6 minutes left, then finishes", async () => {
  const clock = { t: Date.now() };
  const h = restoredPoller([finalStore("1")], clock, (p) =>
    p.restore("E2026:1", { collection: "collecting", openedAt: clock.t - 2 * HOUR, finalSince: clock.t - 4 * MINUTE }),
  );
  try {
    await delay(800);
    assert.ok(h.requests.length > 0, "polls in the window");
    await h.advance(5 * MINUTE);
    assert.equal(h.poller.collectionState("E2026:1"), "collecting");
    await h.advance(90_000);
    assert.equal(h.poller.collectionState("E2026:1"), "finished");
    assert.equal(h.lines.filter((l) => l.endsWith("E2026:1 final for 10 min: polling finished for this game")).length, 1);
    assert.deepEqual(h.lifecycles, [`E2026:1 ${JSON.stringify(h.poller.lifecycle("E2026:1"))}`], "one change: finished");
    const before = h.requests.length;
    await h.advance(10 * MINUTE);
    assert.equal(h.requests.length, before);
  } finally {
    await h.finish();
  }
});

test("a game whose correction window ran out while the server was down finishes without a request", async () => {
  const clock = { t: Date.now() };
  const h = restoredPoller([finalStore("1")], clock, (p) =>
    p.restore("E2026:1", { collection: "collecting", openedAt: clock.t - 3 * HOUR, finalSince: clock.t - 25 * MINUTE }),
  );
  try {
    await delay(800);
    assert.equal(h.poller.collectionState("E2026:1"), "finished");
    assert.deepEqual(h.requests, []);
  } finally {
    await h.finish();
  }
});

test("expiry counts from a restored game's start, or from its restored opening when it has none", async () => {
  const clock = { t: Date.now() };
  const scheduled = new GameStore("E2026", "1", "live");
  scheduled.setSchedule({ start: new Date(clock.t - 50 * MINUTE).toISOString(), opensAt: new Date(clock.t - 60 * MINUTE).toISOString() });
  const unscheduled = new GameStore("E2026", "2", "live");
  const h = restoredPoller(
    [scheduled, unscheduled],
    clock,
    (p) => {
      p.restore("E2026:1", { collection: "collecting", openedAt: clock.t - 60 * MINUTE, finalSince: null });
      p.restore("E2026:2", { collection: "collecting", openedAt: clock.t - 40 * MINUTE, finalSince: null });
    },
    HOUR,
  );
  try {
    await delay(800);
    await h.advance(11 * MINUTE);
    assert.equal(h.poller.collectionState("E2026:1"), "expired", "50 min after its start plus 11 min");
    assert.equal(h.poller.collectionState("E2026:2"), "collecting", "40 min after its opening plus 11 min");
    await h.advance(10 * MINUTE);
    assert.equal(h.poller.collectionState("E2026:2"), "expired");
    assert.deepEqual(h.lifecycles.map((l) => l.split(" ")[0]), ["E2026:1", "E2026:2"], "each expiry is one lifecycle change");
  } finally {
    await h.finish();
  }
});

const ENDPOINT_PATHS = [
  ["Header", "header"],
  ["BoxScore", "boxscore"],
  ["PlaybyPlay", "playbyplay"],
  ["Points", "points"],
  ["Evolution", "evolution"],
  ["Comparison", "comparison"],
  ["ShootingGraphic", "shootinggraphic"],
] as const;

test("opening, exclusion, the final first seen, and finishing each report one lifecycle change", async () => {
  const clock = { t: Date.now() };
  const starts = Object.fromEntries(Array.from({ length: 13 }, (_, i) => [i + 1, clock.t - MINUTE]));
  const finalBodies = new Map(recording.events.filter((e) => e.data !== undefined).map((e) => [e.endpoint, JSON.stringify(e.data)]));
  const changes: string[] = [];
  const stores = Object.keys(starts).map((g) => new GameStore("E2026", g, "live"));
  const original = globalThis.fetch;
  // Game 1 answers its final recorded bodies, so it turns final; every other game answers empty bodies.
  globalThis.fetch = (async (input: URL) => {
    const code = input.searchParams.get("gamecode")!;
    const endpoint = ENDPOINT_PATHS.find(([p]) => input.pathname.endsWith(`/${p}`))![1];
    return new Response(code === "1" ? finalBodies.get(endpoint)! : "");
  }) as typeof fetch;
  const fetcher = (async () => new Response(scheduleBody(starts))) as typeof fetch;
  const poller: Poller = new Poller(stores, 3000, () => {}, () => {}, undefined, { season: "E2026", fetcher }, {
    now: () => clock.t,
    onLifecycle: (s) => {
      const l = poller.lifecycle(s.state.key);
      changes.push(`${s.state.key} ${l.collection}${l.finalSince === null ? "" : " final"}`);
    },
  });
  const running = poller.run();
  try {
    await delay(1500);
    assert.equal(changes.filter((c) => c === "E2026:13 excluded").length, 1);
    assert.equal(changes.filter((c) => /^E2026:\d+ collecting$/.test(c)).length, 12, "twelve openings");
    assert.equal(changes.filter((c) => c === "E2026:1 collecting final").length, 1, "the final first seen");
    clock.t += 11 * MINUTE;
    await delay(800);
    assert.equal(changes.filter((c) => c === "E2026:1 finished final").length, 1);
    assert.equal(changes.filter((c) => c === "E2026:13 collecting").length, 1, "admitted into the freed slot");
  } finally {
    poller.stop.abort();
    await running;
    globalThis.fetch = original;
  }
});
