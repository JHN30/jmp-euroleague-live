import { test } from "node:test";
import assert from "node:assert/strict";
import { setTimeout as delay } from "node:timers/promises";
import { Poller } from "../server/live.ts";
import { OPEN_BEFORE_MS } from "../server/schedule.ts";
import { GameStore } from "../server/state.ts";

const MINUTE = 60_000;
const scheduleBody = (starts: Record<number, number>) =>
  JSON.stringify({
    data: Object.entries(starts).map(([gameCode, start]) => ({
      gameCode: Number(gameCode),
      utcDate: new Date(start).toISOString(),
      local: { club: { code: "HOM" } },
      road: { club: { code: "AWY" } },
    })),
  });

// Runs a Poller with a fake schedule fetcher and a fake game fetch (empty bodies, so nothing is parsed). `schedule`
// can be changed between steps to simulate a refresh.
type Responder = () => Promise<Response>;
function harness(games: string[], schedule: Responder) {
  const stores = games.map((g) => new GameStore("E2026", g, "live"));
  const lines: string[] = [];
  const requests: string[] = [];
  const control = { schedule, scheduleCalls: 0 };
  const fetcher = (async () => {
    control.scheduleCalls++;
    return control.schedule();
  }) as typeof fetch;
  const original = globalThis.fetch;
  globalThis.fetch = (async (input: URL) => {
    requests.push(`${input.searchParams.get("gamecode")}${input.pathname}`);
    return new Response("");
  }) as typeof fetch;
  const poller = new Poller(stores, 3000, () => {}, (line) => lines.push(line), undefined, { season: "E2026", fetcher });
  const running = poller.run();
  const finish = async () => {
    poller.stop.abort();
    await running;
    globalThis.fetch = original;
  };
  const text = () => lines.join("\n");
  return { stores, lines, requests, control, poller, finish, text };
}

test("a game that starts in 20 minutes makes no requests, shows its start, and has nextCheckAt at the opening", async () => {
  const start = Date.now() + 20 * MINUTE;
  const h = harness(["54"], async () => new Response(scheduleBody({ 54: start })));
  try {
    await delay(700);
    assert.equal(h.requests.length, 0);
    const state = h.stores[0].state;
    assert.deepEqual(state.schedule, {
      start: new Date(start).toISOString(),
      opensAt: new Date(start - OPEN_BEFORE_MS).toISOString(),
      home: "HOM",
      away: "AWY",
    });
    assert.ok(Object.values(state.sources).every((s) => s.nextCheckAt === state.schedule!.opensAt));
    assert.match(h.text(), /schedule E2026 HTTP 200 \d+ms 1 games/);
    assert.match(h.text(), /E2026:54 starts \S+, polling opens \S+/);
  } finally {
    await h.finish();
  }
});

test("a game whose opening time has passed, and a game missing from the schedule, poll at once", async () => {
  const h = harness(
    ["54", "55", "056"],
    async () => new Response(scheduleBody({ 54: Date.now() + 5 * MINUTE, 56: Date.now() - MINUTE })),
  );
  try {
    await delay(700);
    // All three games are open; each has started its first burst.
    assert.deepEqual([...h.poller.opened].sort(), ["E2026:54", "E2026:55", "E2026:056"].sort());
    assert.ok(h.requests.length > 0);
    assert.match(h.text(), /E2026:54 polling opens/);
    assert.match(h.text(), /E2026:55 not in schedule: polling now/);
    assert.match(h.text(), /E2026:056 polling opens/, "game codes with leading zeros match the schedule");
  } finally {
    await h.finish();
  }
});

test("an unreadable schedule makes every game poll immediately", async () => {
  for (const failure of [
    async () => new Response("", { status: 503 }),
    async () => new Response("{broken"),
    async (): Promise<Response> => {
      throw Error("Network down");
    },
  ]) {
    const h = harness(["54", "55"], failure);
    try {
      await delay(700);
      assert.deepEqual([...h.poller.opened].sort(), ["E2026:54", "E2026:55"]);
      assert.ok(h.requests.length > 0);
      assert.match(h.text(), /schedule E2026 HTTP \S+ \d+ms unavailable: .*; games poll immediately/);
      assert.ok(h.stores.every((s) => !s.state.schedule));
    } finally {
      await h.finish();
    }
  }
});

test("a 403 or 429 on the schedule stops every game before any game request", async () => {
  for (const status of [403, 429]) {
    const h = harness(["54", "55"], async () => new Response("", { status }));
    try {
      await delay(600);
      assert.equal(h.requests.length, 0);
      assert.equal(h.poller.blocked, true);
      assert.ok(h.stores.every((s) => s.state.halted && Object.values(s.state.sources).every((x) => x.nextCheckAt === null)));
      assert.match(h.text(), new RegExp(`ACCESS RESTRICTED: HTTP ${status} from schedule E2026\\. All polling stopped`));
      assert.equal(h.control.scheduleCalls, 1);
    } finally {
      await h.finish();
    }
  }
});

test("a refresh moves the start of a game that has not opened, and an opened game ignores later refreshes", async () => {
  const h = harness(["54"], async () => new Response(scheduleBody({ 54: Date.now() + 20 * MINUTE })));
  try {
    await delay(500);
    assert.equal(h.requests.length, 0);
    assert.equal(h.control.scheduleCalls, 1);
    // The refresh interval has passed and the game now starts in 10 minutes, so it opens at once.
    const moved = Date.now() + OPEN_BEFORE_MS + 800;
    h.control.schedule = async () => new Response(scheduleBody({ 54: moved }));
    h.poller.scheduleDue = 0;
    await delay(2200);
    assert.equal(h.control.scheduleCalls, 2);
    assert.equal(h.stores[0].state.schedule!.start, new Date(moved).toISOString());
    assert.ok(h.requests.length > 0, "polling began after the moved opening");
    // Every game has opened: no further schedule request, and a different time would change nothing.
    h.control.schedule = async () => new Response(scheduleBody({ 54: Date.now() + 5 * 60 * MINUTE }));
    h.poller.scheduleDue = 0;
    await delay(800);
    assert.equal(h.control.scheduleCalls, 2);
    assert.equal(h.stores[0].state.schedule!.start, new Date(moved).toISOString());
  } finally {
    await h.finish();
  }
});

test("a failed refresh keeps the known start times", async () => {
  const start = Date.now() + 20 * MINUTE;
  const h = harness(["54"], async () => new Response(scheduleBody({ 54: start })));
  try {
    await delay(500);
    h.control.schedule = async () => new Response("", { status: 503 });
    h.poller.scheduleDue = 0;
    await delay(800);
    assert.equal(h.control.scheduleCalls, 2);
    assert.equal(h.stores[0].state.schedule!.start, new Date(start).toISOString());
    assert.equal(h.requests.length, 0);
    assert.match(h.text(), /unavailable: HTTP 503; keeping the known start times/);
  } finally {
    await h.finish();
  }
});
