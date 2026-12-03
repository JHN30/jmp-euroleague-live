import { test } from "node:test";
import assert from "node:assert/strict";
import { setTimeout as delay } from "node:timers/promises";
import { GameStore } from "../backend/src/state.ts";
import { GAME_IN_FLIGHT, MAX_IN_FLIGHT, Poller, describeSchedule } from "../backend/src/live.ts";
import { endpoints } from "../shared/model.ts";

type Answer = (game: string, signal: AbortSignal, path: string) => Promise<Response>;

// Runs a Poller over `games` with a fake upstream, recording concurrency and the sources checked at each update.
function harness(games: string[], answer: Answer) {
  const stores = games.map((g) => new GameStore("E2026", g, "live"));
  const updates: { game: string; checked: string[] }[] = [];
  const lines: string[] = [];
  const active = new Map<string, number>();
  let total = 0,
    maxTotal = 0,
    maxGame = 0;
  const original = globalThis.fetch;
  globalThis.fetch = (async (input: URL, init?: RequestInit) => {
    const game = input.searchParams.get("gamecode")!;
    total++;
    active.set(game, (active.get(game) ?? 0) + 1);
    maxTotal = Math.max(maxTotal, total);
    maxGame = Math.max(maxGame, active.get(game)!);
    try {
      return await answer(game, init!.signal!, input.pathname);
    } finally {
      total--;
      active.set(game, active.get(game)! - 1);
    }
  }) as typeof fetch;
  const poller = new Poller(
    stores,
    3000,
    (s) => updates.push({ game: s.state.game, checked: endpoints.filter((e) => s.state.sources[e].checkedAt) }),
    (line) => lines.push(line),
  );
  const running = poller.run();
  const finish = async () => {
    poller.stop.abort();
    await running;
    globalThis.fetch = original;
  };
  return { updates, lines, poller, finish, limits: () => ({ maxTotal, maxGame }) };
}

const after = (ms: number) => () => delay(ms).then(() => new Response(""));
const hang: Answer = (_game, signal) =>
  new Promise((_resolve, reject) => signal.addEventListener("abort", () => reject(signal.reason)));

test("each game's endpoints are fetched in one burst and pushed as one update, within the request caps", async () => {
  const h = harness(["54", "55", "56"], after(20));
  try {
    await delay(800);
    for (const game of ["54", "55", "56"]) {
      const mine = h.updates.filter((u) => u.game === game);
      assert.equal(mine.length, 1, `game ${game} got one update for its first burst`);
      assert.deepEqual(mine[0].checked, [...endpoints], `every endpoint of game ${game} was checked before the update`);
    }
    assert.equal(h.limits().maxTotal, MAX_IN_FLIGHT);
    assert.equal(h.limits().maxGame, GAME_IN_FLIGHT);
  } finally {
    await h.finish();
  }
});

test("a game whose requests hang does not hold back another game", async () => {
  const h = harness(["54", "55"], (game, signal, path) => (game === "54" ? hang(game, signal, path) : after(10)()));
  try {
    await delay(600);
    assert.deepEqual(
      h.updates.map((u) => u.game),
      ["55"],
    );
    assert.deepEqual(h.updates[0].checked, [...endpoints]);
  } finally {
    await h.finish();
  }
});

test("observations follow response completion order while request logs stay in endpoint order", async () => {
  const h = harness(["54"], (_game, _signal, path) => path.endsWith("/Header") ? after(50)() : after(0)());
  const observations: { endpoint: string; at: number }[] = [];
  h.poller.observe = (_store, endpoint, result) => observations.push({ endpoint, at: result.completedAt });
  try {
    await delay(500);
    assert.equal(observations.length, endpoints.length);
    assert.equal(observations[0].endpoint, "boxscore");
    assert.deepEqual(observations.map(({ at }) => at), observations.map(({ at }) => at).sort((a, b) => a - b));
    assert.deepEqual(h.lines.filter((line) => /E2026:54 .*HTTP/.test(line)).map((line) => line.split(/\s+/)[2]), endpoints);
  } finally {
    await h.finish();
  }
});

test("the restriction is logged at once and names the first 403/429, even while that game's burst is still running", async () => {
  const blocked = () => new Response("", { status: 429 });
  // Game 54's Header is restricted first while its BoxScore is still slow; game 55's 429 lands later but its burst
  // finishes first.
  const h = harness(["54", "55"], (game, _signal, path) =>
    game === "54"
      ? delay(path.endsWith("/Header") ? 10 : 400).then(() => (path.endsWith("/Header") ? blocked() : new Response("")))
      : delay(60).then(blocked),
  );
  try {
    await delay(200);
    const restricted = h.lines.filter((l) => l.includes("ACCESS RESTRICTED"));
    assert.equal(restricted.length, 1, "logged before game 54's burst settles");
    assert.match(restricted[0], /HTTP 429 from E2026:54 header\./);
    assert.equal(h.poller.blocked, true);
    assert.ok(h.updates.some((u) => u.game === "55"), "every game is pushed when the restriction lands");
  } finally {
    await h.finish();
  }
});

test("stopping mid-burst still logs and records responses that already arrived, and nothing aborted", async () => {
  const observed: string[] = [];
  const h = harness(["54"], (game, signal, path) => (path.endsWith("/Header") ? after(10)() : hang(game, signal, path)));
  h.poller.observe = (_store, endpoint) => observed.push(endpoint);
  try {
    await delay(150);
  } finally {
    await h.finish();
  }
  assert.deepEqual(observed, ["header"]);
  assert.deepEqual(
    h.lines.filter((l) => /E2026:54 /.test(l)).map((l) => l.split(/\s+/)[2]),
    ["header"],
  );
});

test("stopping while workers wait for a slot resolves run() without starting them", async () => {
  const h = harness(["54", "55", "56"], hang);
  await delay(150);
  const stopped = h.finish();
  const settled = await Promise.race([stopped.then(() => "resolved"), delay(2000).then(() => "stuck")]);
  assert.equal(settled, "resolved");
  assert.equal(h.limits().maxTotal, MAX_IN_FLIGHT, "the queued workers never started a request");
});

test("an error inside a burst stops polling and rejects run() with that error", async () => {
  const original = globalThis.fetch;
  globalThis.fetch = (async () => new Response("")) as typeof fetch;
  let calls = 0;
  const failure = Error("viewer push failed");
  const poller = new Poller(
    [new GameStore("E2026", "54", "live")],
    3000,
    () => {
      calls++;
      throw failure;
    },
    () => {},
  );
  try {
    await assert.rejects(poller.run(), failure);
    assert.equal(poller.stop.signal.aborted, true);
    assert.equal(calls, 1);
  } finally {
    globalThis.fetch = original;
  }
});

test("the startup schedule line states the burst caps and the expected request rate", () => {
  const line = describeSchedule(10_000, 6);
  assert.match(line, /fetched together and pushed as one update/);
  assert.match(line, new RegExp(`at most ${GAME_IN_FLIGHT} requests per game and ${MAX_IN_FLIGHT} in total`));
  assert.match(line, /about 3\.4 req\/s with 6 games open/);
  assert.match(describeSchedule(5_000, 1), /about 1\.1 req\/s with 1 game open/);
});
