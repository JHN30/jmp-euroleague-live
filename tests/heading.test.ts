import { test } from "node:test";
import assert from "node:assert/strict";
import { countdown, dayLabel, pageHeading } from "../frontend/src/lib/heading.ts";
import type { GameListing, GameState, NextGame } from "../shared/model.ts";

const NOW = new Date(2026, 10, 27, 15, 0).getTime(); // Friday 27 November, local
const at = (d: number, h: number, m = 0) => new Date(2026, 10, d, h, m).toISOString();
const listing = (game: number, start: string | null, phase: GameListing["phase"]): GameListing => ({
  key: `E2026:${game}`,
  season: "E2026",
  game: String(game),
  mode: "live",
  phase,
  ...(start ? { schedule: { start, opensAt: start, round: 12 } } : {}),
});
const december = new Date(2026, 11, 2, 18).toISOString();
const next: NextGame[] = [{ game: "90", schedule: { start: december, opensAt: december, round: 13 } }];
const heading = (o: Partial<Parameters<typeof pageHeading>[0]>) =>
  pageHeading({ game: null, listing: undefined, games: [], next: null, noGames: false, now: NOW, ...o });

test("dayLabel names a local day without the year", () => {
  assert.equal(dayLabel(NOW), "Friday 27 November");
});

test("countdown counts whole minutes up, with days and hours only when needed, and null once passed", () => {
  const start = new Date(NOW).toISOString();
  const later = (ms: number) => new Date(NOW + ms).toISOString();
  assert.equal(countdown(later(((4 * 24 + 3) * 60 + 5) * 60_000), NOW), "4 d 03 h 05 m");
  assert.equal(countdown(later((21 * 60 + 5) * 60_000), NOW), "21 h 05 m");
  assert.equal(countdown(later(4 * 60_000 + 1), NOW), "5 m", "rounded up");
  assert.equal(countdown(later(30_000), NOW), "1 m");
  assert.equal(countdown(start, NOW), null);
  assert.equal(countdown(later(-60_000), NOW), null);
});

test("the heading names the season and round, the selected game's day, and that day's games by phase", () => {
  const games = [listing(1, at(27, 18), "in-progress"), listing(2, at(27, 19), "final"), listing(3, at(27, 21), "pregame"), listing(4, at(27, 20), "finalizing"), listing(5, at(28, 20), "pregame")];
  assert.deepEqual(heading({ listing: games[0], games }), {
    eyebrow: "EuroLeague 2026-27 · Round 12",
    title: "Friday 27 November",
    subline: "4 games · 2 live · 1 final · 1 upcoming",
  });
  // Another day's game counts only the games of its own day.
  assert.equal(heading({ listing: games[4], games }).title, "Saturday 28 November");
  assert.equal(heading({ listing: games[4], games }).subline, "1 game · upcoming");
  // A selected game's own phase wins over the list's (playback moves it).
  const game = { key: "E2026:5", season: "E2026", phase: "final", schedule: games[4].schedule, data: {} } as GameState;
  assert.equal(heading({ game, listing: games[4], games }).subline, "1 game · final");
});

test("without a schedule the day comes from the Header's date, and without a round the season stands alone", () => {
  const game = { key: "E2026:66", season: "E2026", phase: "final", data: { header: { date: "22/10/2026", round: "7" } } } as unknown as GameState;
  const games = [{ ...listing(66, null, "final") }];
  assert.deepEqual(heading({ game, listing: games[0], games }), { eyebrow: "EuroLeague 2026-27 · Round 7", title: "Thursday 22 October", subline: "1 game · final" });
  assert.equal(heading({ listing: games[0], games }).eyebrow, "EuroLeague 2026-27");
});

test("with no games the heading names today and the next game day, once the schedule is read", () => {
  assert.deepEqual(heading({ next, noGames: true }), {
    eyebrow: "EuroLeague 2026-27 · Round 13",
    title: "Friday 27 November",
    subline: "No games today · next on Wednesday 2 December",
  });
  assert.equal(heading({ noGames: true }).subline, "No games today");
  // Still loading, on standby, or halted: no claim about today's games.
  assert.equal(heading({ next }).subline, null);
});
