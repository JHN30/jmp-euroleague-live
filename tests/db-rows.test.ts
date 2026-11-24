import { test } from "node:test";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { getTableConfig } from "drizzle-orm/pg-core";
import { loadRecording } from "../backend/src/recordings.ts";
import { GameStore } from "../backend/src/state.ts";
import * as schema from "../backend/src/db/schema.ts";
import { PRIMARY_KEYS, TABLES, diffRows, isEmpty, rowsOf, type GameRows, type TableName } from "../backend/src/db/rows.ts";

const recording = loadRecording(fileURLToPath(new URL("../backend/data/E2026-66.json.gz", import.meta.url)));
/** Game 66 replayed to its end, or to its `n`th observation. */
const replay = (n = recording.events.length) => {
  const store = new GameStore(recording.season, recording.game, "live");
  for (const e of recording.events.slice(0, n)) store.apply(e);
  return store;
};
const final = replay();
const counts = (rows: GameRows) => Object.fromEntries(TABLES.map((t) => [t, rows[t].size]));
const changedTables = (a: GameRows, b: GameRows) => {
  const diff = diffRows(a, b);
  return TABLES.filter((t) => diff[t].upsert.length > 0 || diff[t].remove.length > 0);
};

test("the row mapping and the drizzle schema have the same tables, columns, and primary keys", () => {
  const tables = [schema.games, schema.quarterScores, schema.teamBoxLines, schema.playerBoxLines, schema.plays, schema.shots, schema.evolution, schema.comparisons];
  const rows = rowsOf(final.state);
  assert.deepEqual(tables.map((t) => getTableConfig(t).name).sort(), [...TABLES].sort());
  for (const table of tables) {
    const config = getTableConfig(table);
    const name = config.name as TableName;
    assert.equal(config.schema, "live", name);
    const row = [...rows[name].values()][0];
    assert.ok(row, `${name} has rows for a finished game`);
    assert.deepEqual(Object.keys(row).sort(), config.columns.map((c) => c.name).filter((c) => c !== "updated_at").sort(), name);
    assert.deepEqual(config.primaryKeys[0]!.columns.map((c) => c.name), PRIMARY_KEYS[name], name);
  }
});

test("a finished game maps to one row per play, shot, player, quarter, minute, and comparison label", () => {
  const d = final.state.data;
  const rows = rowsOf(final.state);
  assert.deepEqual(counts(rows), {
    games: 1,
    quarter_scores: d.boxscore!.reduce((n, t) => n + Object.keys(t.quarters).length, 0),
    team_box_lines: 2,
    player_box_lines: d.boxscore!.reduce((n, t) => n + t.players.length, 0),
    plays: d.playbyplay!.plays.length,
    shots: d.points!.length,
    evolution: d.evolution!.minutes.length,
    comparisons: d.comparison!.length + d.shootinggraphic!.length,
  });
  const game = [...rows.games.values()][0]!;
  assert.equal(game.season, "E2026");
  assert.equal(game.game, 66);
  assert.deepEqual([game.home_score, game.away_score], d.header!.score);
  assert.equal(game.phase, "final");
  assert.equal(game.play_by_play_ended, true);
  const home = rows.team_box_lines.get(JSON.stringify(["E2026", 66, "home"]))!;
  assert.equal(home.points, d.boxscore![0]!.totals.points);
  assert.deepEqual(new Set([...rows.comparisons.values()].map((r) => r.kind)), new Set(["comparison", "shootinggraphic"]));
});

test("before any data the game row exists with null header columns, and other tables are empty", () => {
  const rows = rowsOf(replay(0).state);
  const game = [...rows.games.values()][0]!;
  assert.equal(game.phase, "waiting");
  for (const c of ["home", "home_score", "period", "referees", "attendance", "actual_period", "play_by_play_ended"]) assert.equal(game[c], null, c);
  assert.deepEqual(TABLES.filter((t) => t !== "games" && rows[t].size > 0), []);
});

test("the mapping is deterministic, and an unchanged state diffs to nothing", () => {
  assert.equal(JSON.stringify([...rowsOf(final.state).plays.values()]), JSON.stringify([...rowsOf(final.state).plays.values()]));
  assert.ok(isEmpty(diffRows(rowsOf(final.state), rowsOf(final.state))));
});

test("a new score changes only the game, its box lines, and its quarters; a removed play is one delete", () => {
  const before = rowsOf(final.state);
  const state = structuredClone(final.state);
  state.data.header!.score = [state.data.header!.score[0] + 2, state.data.header!.score[1]];
  state.data.boxscore![0]!.totals.points += 2;
  state.data.boxscore![0]!.quarters.Quarter4 = (state.data.boxscore![0]!.quarters.Quarter4 ?? 0) + 2;
  assert.deepEqual(changedTables(before, rowsOf(state)), ["games", "quarter_scores", "team_box_lines"]);
  const diff = diffRows(before, rowsOf(state));
  assert.deepEqual([diff.games.upsert.length, diff.quarter_scores.upsert.length, diff.team_box_lines.upsert.length], [1, 1, 1]);

  const corrected = structuredClone(final.state);
  const removed = corrected.data.playbyplay!.plays.splice(10, 1)[0]!;
  const playDiff = diffRows(before, rowsOf(corrected)).plays;
  assert.deepEqual(playDiff.upsert, []);
  assert.deepEqual(playDiff.remove.map((r) => r.play_id), [removed.id]);
});

test("a game in progress gains rows as data arrives", () => {
  const early = rowsOf(replay(Math.floor(recording.events.length / 2)).state);
  const diff = diffRows(early, rowsOf(final.state));
  assert.ok(diff.plays.upsert.length > 0 && diff.plays.remove.length === 0);
  assert.equal(diff.games.upsert.length, 1);
});
