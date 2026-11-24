import { test } from "node:test";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { getTableConfig } from "drizzle-orm/pg-core";
import { loadRecording } from "../backend/src/recordings.ts";
import { GameStore } from "../backend/src/state.ts";
import { endpoints, type GameState } from "../shared/model.ts";
import * as schema from "../backend/src/db/schema.ts";
import { PRIMARY_KEYS, TABLES, diffRows, isEmpty, rowsOf, type GameRows, type TableName } from "../backend/src/db/rows.ts";
import { dataFromRows, restorable, storedGame, type StoredGame, type StoredRows } from "../backend/src/db/restore.ts";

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

// Restart recovery (build-plan 34): a game read back from its rows is the game that was written.
/** Rows as the database returns them: per table, each row's columns, with the writer's updated_at on the games row. */
/** Each endpoint's data as JSON, in endpoint order: the store keeps endpoints in arrival order, which nothing compares. */
const canonical = (data: GameState["data"]) => JSON.stringify(Object.fromEntries(endpoints.filter((e) => data[e] !== undefined).map((e) => [e, data[e]])));
const stored = (rows: GameRows): StoredRows =>
  Object.fromEntries(TABLES.map((t) => [t, [...rows[t].values()].map((r) => (t === "games" ? { ...r, updated_at: new Date("2026-10-22T21:00:00Z") } : { ...r }))])) as StoredRows;

test("every distinct state of the fixture comes back from its rows JSON-equal per endpoint, key order included", () => {
  const store = new GameStore(recording.season, recording.game, "live");
  let last = "",
    checked = 0;
  for (const e of recording.events) {
    store.apply(e);
    const now = canonical(store.state.data);
    if (now === last) continue;
    last = now;
    checked++;
    // Rows come back in any order from a query; the restore sorts them.
    const rows = stored(rowsOf(store.state));
    for (const t of TABLES) rows[t].reverse();
    assert.equal(canonical(dataFromRows(rows)), now, `state after ${checked} changes`);
  }
  assert.ok(checked > 50, `${checked} distinct states`);
});

test("an endpoint whose data is an empty list comes back empty, not missing; one without data stays missing", () => {
  const state = structuredClone(final.state);
  state.data.points = [];
  state.data.comparison = [];
  state.data.evolution = { minutes: [], home: [], away: [] };
  state.data.playbyplay = { plays: [], actualPeriod: 0, ended: false };
  delete state.data.shootinggraphic;
  assert.equal(canonical(dataFromRows(stored(rowsOf(state)))), canonical(state.data));
  assert.deepEqual(dataFromRows(stored(rowsOf(replay(0).state))), {});
});

test("the games row gives back the lifecycle, phase, schedule, and header; values this service never writes are refused", () => {
  const state = structuredClone(final.state);
  state.schedule = { start: "2026-10-22T18:45:00.000Z", opensAt: "2026-10-22T18:35:00.000Z", home: "PAN", away: "CZV", round: 9 };
  const lifecycle = { collection: "collecting" as const, openedAt: Date.parse("2026-10-22T18:35:00.250Z"), finalSince: Date.parse("2026-10-22T20:30:00Z") };
  const row = [...stored(rowsOf(state, lifecycle)).games][0]!;
  const game = storedGame(row);
  assert.deepEqual(game.lifecycle, lifecycle);
  assert.equal(game.phase, "final");
  assert.equal(JSON.stringify(game.schedule), JSON.stringify(state.schedule));
  assert.equal(JSON.stringify(game.header), JSON.stringify(state.data.header));
  assert.equal(game.updatedAt, "2026-10-22T21:00:00.000Z");
  assert.deepEqual([game.season, game.game], ["E2026", "66"]);
  // Timestamps arrive from pg as Date objects.
  assert.deepEqual(storedGame({ ...row, opened_at: new Date(lifecycle.openedAt) }).lifecycle, lifecycle);
  // Crests travel in the schedule JSON: a row with them restores them, and an older row without them is unchanged.
  const withCrests = { ...state.schedule, crests: ["https://img.example/pan.png", ""] as [string, string] };
  assert.equal(JSON.stringify(storedGame({ ...row, schedule: withCrests }).schedule), JSON.stringify(withCrests));
  assert.equal(storedGame(row).schedule?.crests, undefined);
  for (const bad of [{ collection: "paused" }, { phase: "halftime" }, { data_endpoints: ["header", "odds"] }, { schedule: { start: "soon" } }, { final_since: "never" }])
    assert.throws(() => storedGame({ ...row, ...bad }), Error, JSON.stringify(bad));
});

test("restorable applies the restore rules: --games codes in a manual run, the listing window and collecting games in --auto", () => {
  const now = Date.parse("2026-11-24T12:00:00Z");
  const at = (hours: number) => new Date(now + hours * 3_600_000).toISOString();
  const game = (code: string, collection: StoredGame["lifecycle"]["collection"], startHours: number | null): StoredGame => ({
    season: "E2026",
    game: code,
    lifecycle: { collection, openedAt: null, finalSince: null },
    phase: "final",
    schedule: startHours === null ? undefined : { start: at(startHours), opensAt: at(startHours - 1 / 6) },
    endpoints: [],
    updatedAt: at(0),
    header: undefined,
  });
  const stored = [
    game("1", "collecting", -30), // collecting long after its start: restored in --auto wherever its start is
    game("2", "collecting", null), // collecting with no stored start
    game("3", "finished", -12), // 00:00 UTC today: the window's lower bound, inclusive
    game("4", "finished", -12.01), // 23:59:24 UTC yesterday: just outside it
    game("5", "expired", 11.99), // 23:59:24 UTC today: inside
    game("6", "expired", 12), // 00:00 UTC tomorrow: the upper bound, exclusive
    game("7", "finished", null), // terminal with no stored start: not restored in --auto
    game("8", "scheduled", 1), // never restored: planned like a new game
    game("9", "excluded", -1),
  ];
  const codes = (list: StoredGame[]) => list.map((g) => g.game);
  assert.deepEqual(codes(restorable(stored, null, now)), ["1", "2", "3", "5"]);
  // A manual run restores only its own codes stored as collecting, finished, or expired, wherever their start is.
  assert.deepEqual(codes(restorable(stored, ["4", "7", "8", "9", "2"], now)), ["2", "4", "7"]);
  assert.deepEqual(codes(restorable(stored, ["10"], now)), []);
});
