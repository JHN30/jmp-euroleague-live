import { test } from "node:test";
import assert from "node:assert/strict";
import { listingWindow, nextRound, planCollection, planDiscovery, type PlannedGame } from "../backend/src/fixtures.ts";
import { OPEN_BEFORE_MS } from "../backend/src/schedule.ts";

const HOUR = 3_600_000,
  NOW = Date.parse("2026-11-12T19:00:00.000Z");
// A game starting `inMs` from NOW (null: unknown start), in the given state.
const game = (code: number, inMs: number | null, state: PlannedGame["state"] = "scheduled", extra: Partial<PlannedGame> = {}) => ({
  key: `E2026:${code}`,
  game: code,
  state,
  start: inMs === null ? null : NOW + inMs,
  opensAt: inMs === null ? null : NOW + inMs - OPEN_BEFORE_MS,
  openedAt: null,
  final: false,
  ...extra,
});
const plan = (games: PlannedGame[], { now = NOW, limit = 10, maxTrackingMs = null as number | null } = {}) =>
  planCollection({ games, now, limit, maxTrackingMs });

test("a game opens exactly at start minus OPEN_BEFORE_MS, not a millisecond before", () => {
  const g = game(1, OPEN_BEFORE_MS);
  assert.deepEqual(plan([g]).open, ["E2026:1"]);
  assert.deepEqual(plan([g], { now: NOW - 1 }).open, []);
});

test("a game with no known start opens at once", () => {
  assert.deepEqual(plan([game(1, null)]).open, ["E2026:1"]);
});

test("finished and expired games hold no slot, so a due game opens beside 10 of them", () => {
  const done = Array.from({ length: 10 }, (_, i) => game(100 + i, -3 * HOUR, i % 2 ? "finished" : "expired"));
  assert.deepEqual(plan([...done, game(1, -HOUR)]).open, ["E2026:1"]);
});

test("with 10 collecting, due games are excluded in start order, and a freed slot admits the earliest", () => {
  const collecting = Array.from({ length: 10 }, (_, i) => game(100 + i, -HOUR, "collecting"));
  const later = game(5, -5 * 60_000),
    earlier = game(9, -20 * 60_000);
  const full = plan([...collecting, later, earlier]);
  assert.deepEqual(full.exclude, ["E2026:9", "E2026:5"], "start order, not code order");
  assert.deepEqual([full.open, full.admit], [[], []]);
  // One collecting game finishes: the earlier excluded game gets the slot.
  collecting[0] = { ...collecting[0], state: "finished" };
  const freed = plan([...collecting, { ...later, state: "excluded" }, { ...earlier, state: "excluded" }]);
  assert.deepEqual(freed.admit, ["E2026:9"]);
  assert.deepEqual([freed.open, freed.exclude], [[], []], "a game already excluded is not excluded again");
});

test("ties in start time go by game code, and unknown starts come first", () => {
  const collecting = Array.from({ length: 9 }, (_, i) => game(100 + i, -HOUR, "collecting"));
  const r = plan([...collecting, game(30, -HOUR), game(20, -HOUR), game(40, null)]);
  assert.deepEqual(r.open, ["E2026:40"]);
  assert.deepEqual(r.exclude, ["E2026:20", "E2026:30"]);
});

test("a collecting game expires exactly at start plus the maximum, not a millisecond before", () => {
  const g = game(1, -6 * HOUR, "collecting");
  assert.deepEqual(plan([g], { maxTrackingMs: 6 * HOUR }).expire, ["E2026:1"]);
  assert.deepEqual(plan([g], { maxTrackingMs: 6 * HOUR, now: NOW - 1 }).expire, []);
});

test("no expiry for a final game in its correction window, or without a maximum", () => {
  assert.deepEqual(plan([game(1, -9 * HOUR, "collecting", { final: true })], { maxTrackingMs: 6 * HOUR }).expire, []);
  assert.deepEqual(plan([game(1, -9 * HOUR, "collecting")]).expire, []);
});

test("without a start, the deadline counts from the opening", () => {
  const g = game(1, null, "collecting", { openedAt: NOW - 2 * HOUR });
  assert.deepEqual(plan([g], { maxTrackingMs: 2 * HOUR }).expire, ["E2026:1"]);
  assert.deepEqual(plan([g], { maxTrackingMs: 2 * HOUR + 1 }).expire, []);
});

test("an expiry frees its slot for a due game in the same plan", () => {
  const collecting = Array.from({ length: 10 }, (_, i) => game(100 + i, -HOUR, "collecting"));
  collecting[3] = game(103, -7 * HOUR, "collecting");
  const r = plan([...collecting, game(1, -60_000, "excluded")], { maxTrackingMs: 6 * HOUR });
  assert.deepEqual([r.expire, r.admit], [["E2026:103"], ["E2026:1"]]);
});

test("an excluded game whose opening moved into the future is released, not admitted", () => {
  const collecting = Array.from({ length: 11 }, (_, i) => game(100 + i, -HOUR, "collecting"));
  const r = plan([...collecting, game(1, 2 * HOUR, "excluded")]);
  assert.deepEqual([r.release, r.admit, r.open, r.exclude], [["E2026:1"], [], [], []]);
  assert.deepEqual(plan([game(1, 0, "excluded")]).release, [], "a due excluded game is not released");
});

const listed = (code: number, state: PlannedGame["state"] = "scheduled", busy = false) => ({
  key: `E2026:${code}`,
  game: code,
  state,
  busy,
});
const discover = (starts: Record<number, number>, games: ReturnType<typeof listed>[] = [], now = NOW) =>
  planDiscovery({ starts: new Map(Object.entries(starts).map(([c, s]) => [Number(c), s])), listed: games, now });

test("the next round is every later game of the first upcoming game's round, over its days, by start then code", () => {
  const day = (iso: string) => Date.parse(iso);
  // Round 12 is today; round 13 is played on the 17th and 18th; round 14 from the 19th.
  const games: [number, string | number, number | undefined][] = [
    [10, NOW + HOUR, 12], // later today: in the current window, not next
    [21, "2026-11-17T19:45:00.000Z", 13],
    [20, "2026-11-17T17:00:00.000Z", 13],
    [22, "2026-11-17T17:00:00.000Z", 13],
    [31, "2026-11-18T18:00:00.000Z", 13], // the round's second day
    [40, "2026-11-19T18:00:00.000Z", 14], // the round after
    [41, "2026-11-25T18:00:00.000Z", undefined],
    [42, "2026-11-25T20:00:00.000Z", 15],
    [43, "2026-11-26T18:00:00.000Z", 15],
    [5, "2026-11-01T18:00:00.000Z", 13], // past, though of the same round
  ];
  const starts = new Map(games.map(([g, s]) => [g, typeof s === "number" ? s : day(s)]));
  const rounds = new Map(games.map(([g, , r]) => [g, r]));
  assert.deepEqual(nextRound(starts, rounds, NOW), [20, 22, 21, 31], "round 13 over two days, ties by code, no other round");
  assert.deepEqual(nextRound(starts, rounds, day("2026-11-18T10:00:00.000Z")), [40], "from round 13's last day, round 14");
  assert.deepEqual(nextRound(starts, rounds, day("2026-11-24T10:00:00.000Z")), [41, 42], "no round: the first game's UTC day");
  assert.deepEqual(nextRound(starts, rounds, day("2026-11-27T10:00:00.000Z")), [], "none after the last game");
  assert.deepEqual(nextRound(new Map(), new Map(), NOW), []);
});

test("the listing window is the UTC day containing now: its 00:00 inclusive, the next 00:00 exclusive", () => {
  const today = Date.parse("2026-11-12T00:00:00.000Z"),
    tomorrow = Date.parse("2026-11-13T00:00:00.000Z");
  assert.deepEqual(listingWindow(NOW), { from: today, to: tomorrow });
  assert.deepEqual(listingWindow(today), { from: today, to: tomorrow }, "midnight starts its own day");
  assert.deepEqual(listingWindow(tomorrow - 1), { from: today, to: tomorrow });
  const r = discover({
    1: today,
    2: today - 1,
    3: tomorrow - 1,
    4: tomorrow,
    5: NOW,
    6: NOW + 4 * HOUR, // later today, after the evening games
  });
  assert.deepEqual(r, { add: [1, 3, 5, 6], remove: [] });
});

test("discovery adds in code order and never lists a game twice", () => {
  assert.deepEqual(discover({ 9: NOW, 2: NOW, 5: NOW }, [listed(5)]).add, [2, 9]);
});

test("a collecting game stays listed outside the window; other states leave it", () => {
  const far = NOW + 3 * 24 * HOUR,
    old = NOW - 20 * HOUR; // 23:00 UTC yesterday
  const r = discover({ 1: far, 2: far, 3: old, 4: old, 5: old, 6: old }, [
    listed(1, "collecting"),
    listed(2, "scheduled"),
    listed(3, "finished"),
    listed(4, "expired"),
    listed(5, "excluded"),
    listed(6, "collecting"),
  ]);
  assert.deepEqual(r.remove, ["E2026:2", "E2026:3", "E2026:4", "E2026:5"]);
  assert.deepEqual(discover({ 3: NOW - 11 * HOUR }, [listed(3, "finished")]).remove, [], "finished, started earlier today");
});

test("a burst in flight blocks removal", () => {
  assert.deepEqual(discover({ 1: NOW - 20 * HOUR }, [listed(1, "finished", true)]).remove, []);
});

test("a listed game that left the schedule is removed unless it is collecting", () => {
  assert.deepEqual(discover({}, [listed(1, "scheduled"), listed(2, "collecting")]).remove, ["E2026:1"]);
});
