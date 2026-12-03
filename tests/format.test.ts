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

type Phase = "waiting" | "pregame" | "in-progress" | "finalizing" | "final";
const listed = (game: number, phase: Phase, startHours?: number) => ({
  key: `E2026:${game}`,
  game: String(game),
  phase,
  schedule: startHours === undefined ? undefined : { start: iso(startHours * 3600), opensAt: iso(startHours * 3600 - 900) },
});

test("pick defaults to the first-started game in progress over the first listed", () => {
  const games = [listed(48, "final", -3), listed(50, "in-progress", 0.5), listed(49, "in-progress", 0), listed(51, "waiting", 2)];
  assert.equal(pick(games, ""), "E2026:49");
  assert.equal(pick([listed(48, "waiting", 1), listed(52, "in-progress", 0)], ""), "E2026:52");
});

test("pick without a game in progress takes the next to start, then the earliest of all", () => {
  assert.equal(pick([listed(48, "final", -3), listed(51, "waiting", 2), listed(50, "pregame", 1)], ""), "E2026:50");
  assert.equal(pick([listed(48, "final", -1), listed(47, "finalizing", 0), listed(49, "waiting", 2)], ""), "E2026:47");
  assert.equal(pick([listed(49, "final", -1), listed(48, "final", -3)], ""), "E2026:48");
});

test("pick sorts games without a schedule last and breaks ties by game code", () => {
  assert.equal(pick([listed(9, "waiting"), listed(12, "waiting", 1)], ""), "E2026:12");
  assert.equal(pick([listed(12, "waiting"), listed(9, "waiting")], ""), "E2026:9");
  assert.equal(pick([listed(55, "in-progress", 0), listed(54, "in-progress", 0)], ""), "E2026:54");
  assert.equal(pick([], ""), "");
});

test("pick keeps the visitor's choice while listed and otherwise picks again", () => {
  const games = [listed(48, "final", -3), listed(49, "in-progress", 0)];
  assert.equal(pick(games, "E2026:48"), "E2026:48");
  assert.equal(pick(games, "E2026:12"), "E2026:49");
  assert.equal(pick([], "E2026:48"), "");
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
