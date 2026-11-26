import { test } from "node:test";
import assert from "node:assert/strict";
import { phaseLabels, pick, relative, seasonLabel, stamp, startLabel } from "../frontend/src/lib/format.ts";

const now = Date.parse("2026-10-15T18:00:00Z");
const iso = (offsetSeconds: number) => new Date(now + offsetSeconds * 1000).toISOString();

test("relative describes future, past, and current times", () => {
  assert.equal(relative(iso(12), now), "in 12s");
  assert.equal(relative(iso(-7), now), "7s ago");
  assert.equal(relative(iso(0), now), "now");
  assert.equal(relative(null, now), "");
});

test("stamp handles missing times", () => {
  assert.equal(stamp(null), "-");
  assert.match(stamp(iso(0)), /^\d\d:\d\d:\d\d$/);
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

test("startLabel gives the start in local time and nothing about polling", () => {
  const label = startLabel({ start: iso(15 * 60), opensAt: iso(5 * 60) })!;
  assert.match(label.starts, /^Starts \w{3},? \d{1,2} \w{3},? \d\d:\d\d/);
  assert.deepEqual(Object.keys(label), ["starts"]);
  assert.equal(startLabel(undefined), null);
});

test("phase and season labels use plain words", () => {
  assert.equal(phaseLabels.waiting, "Upcoming");
  assert.equal(seasonLabel("E2026"), "EuroLeague 2026-27");
  assert.equal(seasonLabel("E2099"), "EuroLeague 2099-00");
  assert.equal(seasonLabel("X1"), "X1");
});
