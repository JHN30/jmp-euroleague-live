import { test } from "node:test";
import assert from "node:assert/strict";
import { clockAge, pick, relative, stamp, startLabel } from "../frontend/src/lib/format.ts";

const now = Date.parse("2026-10-15T18:00:00Z");
const iso = (offsetSeconds: number) => new Date(now + offsetSeconds * 1000).toISOString();

test("relative describes future, past, and current times", () => {
  assert.equal(relative(iso(12), now), "in 12s");
  assert.equal(relative(iso(-7), now), "7s ago");
  assert.equal(relative(iso(0), now), "now");
  assert.equal(relative(null, now), "");
});

test("stamp and clockAge handle missing times", () => {
  assert.equal(stamp(null), "—");
  assert.match(stamp(iso(0)), /^\d\d:\d\d:\d\d$/);
  assert.equal(clockAge(null, now), "No valid data yet");
  assert.equal(clockAge(iso(-30), now), "30s ago");
  assert.equal(clockAge(iso(5), now), "0s ago");
});

test("pick keeps the selected game while offered and otherwise follows the server list", () => {
  const games = [
    { key: "E2026:48", phase: "final" as const },
    { key: "E2026:49", phase: "waiting" as const },
  ];
  assert.equal(pick(games)("E2026:49"), "E2026:49");
  assert.equal(pick(games)("E2026:12"), "E2026:48");
  assert.equal(pick(games)(""), "E2026:48");
  assert.equal(pick([])("E2026:48"), "");
});

test("startLabel gives the start in local time, and the opening time only until polling opens", () => {
  const schedule = { start: iso(15 * 60), opensAt: iso(5 * 60) };
  const before = startLabel(schedule, now)!;
  assert.match(before.starts, /^Starts \w{3},? \d{1,2} \w{3},? \d\d:\d\d/);
  assert.match(before.opens!, /^Polling opens \d\d:\d\d:\d\d$/);
  // Opening has passed but the game has not started: still "starts", no opening time.
  const open = startLabel(schedule, now + 6 * 60_000)!;
  assert.equal(open.starts, before.starts);
  assert.equal(open.opens, null);
  // A start in the past still reads as a start; no schedule renders nothing.
  assert.equal(startLabel({ start: iso(-3600), opensAt: iso(-4200) }, now)!.opens, null);
  assert.equal(startLabel(undefined, now), null);
});
