import { test } from "node:test";
import assert from "node:assert/strict";
import { setTimeout as delay } from "node:timers/promises";
import { Poller } from "../backend/src/live.ts";
import { OPEN_BEFORE_MS, scheduleRetryDelay } from "../backend/src/schedule.ts";
import { GameStore } from "../backend/src/state.ts";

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
  // The clubs list answers 404 unless a test sets `control.clubs`; its requests are counted apart from the schedule's.
  const control = { schedule, scheduleCalls: 0, clubs: (async () => new Response("", { status: 404 })) as Responder, clubsCalls: 0 };
  const fetcher = (async (input: string) => {
    if (String(input).endsWith("/clubs")) {
      control.clubsCalls++;
      return control.clubs();
    }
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
    // The refresh interval has passed and the game now starts just inside the opening window, so it opens at once.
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

test("scheduleRetryDelay doubles from 10 s and stops at the refresh interval or five minutes", () => {
  const hour = 60 * MINUTE;
  assert.deepEqual(
    [1, 2, 3, 4, 5, 6, 7, 20].map((n) => scheduleRetryDelay(n, hour) / 1000),
    [10, 20, 40, 80, 160, 300, 300, 300],
  );
  assert.equal(scheduleRetryDelay(5, 2 * MINUTE), 2 * MINUTE, "capped at a shorter refresh");
  assert.equal(scheduleRetryDelay(9, 24 * hour), 5 * MINUTE, "never longer than five minutes");
});

// A Poller on a fake clock: `clock.t` moves only when a test moves it, and the loop's real 250 ms ticks apply it.
function clocked(games: string[], schedule: Responder, game: (path: string) => Response = () => new Response("")) {
  const clock = { t: Date.now() };
  const stores = games.map((g) => new GameStore("E2026", g, "live"));
  const lines: string[] = [];
  // The clubs list answers 404 unless a test sets `control.clubs`; its requests are counted apart from the schedule's.
  const control = { schedule, scheduleCalls: 0, statusCalls: 0, clubs: (async () => new Response("", { status: 404 })) as Responder, clubsCalls: 0 };
  const fetcher = (async (input: string) => {
    if (String(input).endsWith("/clubs")) {
      control.clubsCalls++;
      return control.clubs();
    }
    control.scheduleCalls++;
    return control.schedule();
  }) as typeof fetch;
  const original = globalThis.fetch;
  globalThis.fetch = (async (input: URL) => game(input.pathname)) as typeof fetch;
  const poller = new Poller(
    stores,
    3000,
    () => {},
    (line) => lines.push(line),
    undefined,
    { season: "E2026", fetcher, refreshMs: 60 * MINUTE },
    { now: () => clock.t, onStatus: () => control.statusCalls++ },
  );
  const running = poller.run();
  const finish = async () => {
    poller.stop.abort();
    await running;
    globalThis.fetch = original;
  };
  // Moves the fake clock, then lets the loop run a few real ticks.
  const advance = async (ms: number) => {
    clock.t += ms;
    await delay(600);
  };
  return { clock, stores, lines, control, poller, finish, advance, text: () => lines.join("\n") };
}

test("a failed refresh retries after 10 s, then 20 s, keeps the known start, and reports retrying until it succeeds", async () => {
  const start = Date.now() + 5 * 60 * MINUTE;
  const ok = async () => new Response(scheduleBody({ 54: start }));
  const h = clocked(["54"], ok);
  try {
    await delay(600);
    assert.equal(h.control.scheduleCalls, 1);
    assert.equal(h.poller.scheduleStatus()!.state, "ok");
    h.control.schedule = async () => new Response("", { status: 503 });
    await h.advance(60 * MINUTE);
    assert.equal(h.control.scheduleCalls, 2, "the hourly refresh ran and failed");
    const failed = h.poller.scheduleStatus()!;
    assert.equal(failed.state, "retrying");
    assert.equal(failed.error, "HTTP 503");
    assert.equal(failed.nextAttemptAt, new Date(h.clock.t + 10_000).toISOString());
    assert.equal(failed.fixtures, 1, "the cached schedule is kept");
    assert.match(h.text(), /unavailable: HTTP 503; keeping the known start times; retrying in 10s/);
    await h.advance(9_000);
    assert.equal(h.control.scheduleCalls, 2, "no read before 10 s");
    await h.advance(2_000);
    assert.equal(h.control.scheduleCalls, 3, "the first retry after 10 s");
    assert.match(h.text(), /retrying in 20s/);
    await h.advance(18_000);
    assert.equal(h.control.scheduleCalls, 3, "no read before 20 s more");
    await h.advance(3_000);
    assert.equal(h.control.scheduleCalls, 4, "the second retry after 20 s");
    assert.equal(h.stores[0].state.schedule!.start, new Date(start).toISOString(), "start kept through failures");
    h.control.schedule = ok;
    await h.advance(40_000);
    assert.equal(h.control.scheduleCalls, 5);
    const back = h.poller.scheduleStatus()!;
    assert.equal(back.state, "ok");
    assert.equal(back.error, null);
    assert.equal(back.fixtures, 1);
    assert.equal(back.lastSuccessAt, back.lastAttemptAt);
    assert.equal(back.nextAttemptAt, new Date(h.clock.t + 60 * MINUTE).toISOString(), "back to the hourly refresh");
    assert.ok(h.control.statusCalls >= 5, "every attempt reports a status change");
  } finally {
    await h.finish();
  }
});

test("a 429 on the schedule records the halt, and no further schedule read follows an hour later", async () => {
  const h = clocked(["54"], async () => new Response("", { status: 429 }));
  try {
    await delay(600);
    assert.deepEqual(
      { ...h.poller.halt, at: undefined },
      { httpStatus: 429, source: "schedule E2026", at: undefined },
    );
    assert.equal(h.poller.halt!.at, new Date(h.clock.t).toISOString());
    assert.equal(h.poller.scheduleStatus()!.nextAttemptAt, null);
    await h.advance(60 * MINUTE);
    assert.equal(h.control.scheduleCalls, 1);
  } finally {
    await h.finish();
  }
});

test("a 403 on a live endpoint records the halt, and the schedule is not read again", async () => {
  // The game has started, so it opens at once; the Header answers 403.
  const h = clocked(
    ["48"],
    async () => new Response(scheduleBody({ 48: Date.now() - MINUTE })),
    (path) => new Response("", { status: path.endsWith("/Header") ? 403 : 200 }),
  );
  try {
    await delay(800);
    assert.equal(h.poller.blocked, true);
    assert.equal(h.poller.halt!.httpStatus, 403);
    assert.equal(h.poller.halt!.source, "E2026:48 header");
    assert.match(h.text(), /ACCESS RESTRICTED: HTTP 403 from E2026:48 header/);
    await h.advance(60 * MINUTE);
    assert.equal(h.control.scheduleCalls, 1);
  } finally {
    await h.finish();
  }
});

test("a failed first read with no known starts says no retry, since every game opens and none is planned", async () => {
  const h = harness(["54"], async () => new Response("", { status: 503 }));
  try {
    await delay(600);
    assert.match(h.text(), /unavailable: HTTP 503; games poll immediately$/m);
    assert.doesNotMatch(h.text(), /retrying in/);
    assert.equal(h.poller.scheduleStatus()!.nextAttemptAt, null);
  } finally {
    await h.finish();
  }
});

const HOME_CREST = "https://img.example/hom.png";
const clubsOk = async () =>
  new Response(JSON.stringify({ data: [{ code: "HOM", images: { crest: HOME_CREST } }, { code: "OTH", images: { crest: "https://img.example/oth.png" } }] }));

test("crests join an unopened game on its club codes, with \"\" for a side without one, from a single clubs read", async () => {
  const start = Date.now() + 5 * 60 * MINUTE;
  const h = clocked(["54"], async () => new Response(scheduleBody({ 54: start })));
  h.control.clubs = clubsOk;
  try {
    await delay(600);
    assert.equal(h.control.clubsCalls, 1);
    assert.deepEqual(h.stores[0].state.schedule?.crests, [HOME_CREST, ""]);
    assert.match(h.text(), /clubs E2026 HTTP 200 \d+ms 2 crests/);
    await h.advance(60 * MINUTE);
    await h.advance(60 * MINUTE);
    assert.equal(h.control.scheduleCalls, 3, "the hourly refreshes ran");
    assert.equal(h.control.clubsCalls, 1, "the clubs list is read once per run");
    assert.deepEqual(h.stores[0].state.schedule?.crests, [HOME_CREST, ""]);
  } finally {
    await h.finish();
  }
});

test("a failed clubs read leaves the placeholder, retries with the next schedule read, and then adds crests once to an opened game", async () => {
  // 54 opens at once; 55 stays unopened, so the hourly schedule reads go on.
  const now = Date.now();
  const h = clocked(["54", "55"], async () => new Response(scheduleBody({ 54: now - MINUTE, 55: now + 5 * 60 * MINUTE })));
  h.control.clubs = async () => new Response("", { status: 503 });
  try {
    await delay(600);
    assert.equal(h.control.clubsCalls, 1);
    assert.match(h.text(), /clubs E2026 HTTP 503 \d+ms unavailable: HTTP 503; retrying with the next schedule read/);
    assert.ok(h.poller.opened.has("E2026:54"), "polling went on");
    assert.equal(h.stores[0].state.schedule?.crests, undefined);
    assert.equal(h.poller.halt, null);
    h.control.clubs = clubsOk;
    await h.advance(60 * MINUTE);
    assert.equal(h.control.clubsCalls, 2, "retried with the hourly schedule read");
    assert.deepEqual(h.stores[0].state.schedule?.crests, [HOME_CREST, ""], "the opened game gets them too");
    assert.deepEqual(h.stores[1].state.schedule?.crests, [HOME_CREST, ""]);
    assert.equal(h.text().match(/E2026:54 club details added/g)?.length, 1);
    await h.advance(60 * MINUTE);
    assert.equal(h.control.clubsCalls, 2);
    assert.equal(h.text().match(/E2026:54 club details added/g)?.length, 1, "added once");
  } finally {
    await h.finish();
  }
});

test("a clubs list without the game's clubs leaves its schedule without crests", async () => {
  const start = Date.now() + 5 * 60 * MINUTE;
  const h = clocked(["54"], async () => new Response(scheduleBody({ 54: start })));
  h.control.clubs = async () => new Response(JSON.stringify({ data: [{ code: "OTH", images: { crest: "https://img.example/oth.png" } }] }));
  try {
    await delay(600);
    assert.equal(h.control.clubsCalls, 1);
    assert.equal(h.stores[0].state.schedule?.crests, undefined);
  } finally {
    await h.finish();
  }
});

test("a 403 on the clubs list records the halt, and nothing is read again", async () => {
  const start = Date.now() + 5 * 60 * MINUTE;
  const h = clocked(["54"], async () => new Response(scheduleBody({ 54: start })));
  h.control.clubs = async () => new Response("", { status: 403 });
  try {
    await delay(600);
    assert.equal(h.poller.halt?.httpStatus, 403);
    assert.equal(h.poller.halt?.source, "clubs E2026");
    assert.equal(h.stores[0].state.halted, true);
    await h.advance(60 * MINUTE);
    assert.equal(h.control.scheduleCalls, 1, "no schedule read after the halt");
    assert.equal(h.control.clubsCalls, 1);
  } finally {
    await h.finish();
  }
});
