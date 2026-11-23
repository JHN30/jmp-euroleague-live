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
