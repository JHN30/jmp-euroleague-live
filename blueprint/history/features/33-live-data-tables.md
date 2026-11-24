# Feature: Live data tables

**From build-plan:** feature 33
**Build attempt:** 1
**Branch:** feature/live-data-tables
**Status:** verified

## Goal

Store the normalized data of every game a `--live` run collects in Postgres tables in the `live` schema, keyed by season and game.

- **All seven endpoints:** the user chose to store them all, so a finished game's full final state is in the database, ready for feature 34.
- **When rows are written:** only rows whose data changed, one transaction per game after each poll burst.
- **Viewers never read it:** live viewers keep receiving state from memory over SSE, so visitors never cause database reads.
- **Failures don't stop polling:** a failed write is logged and retried; polling and viewers carry on.
- **Without a database** (playback, or no URL for the selected target): nothing changes.

## In scope

1. **Tables** in `backend/src/db/schema.ts`, all in `live`, with a reviewed generated migration `0001`. Columns are listed under Data / contracts.
   - `games`: one row per game (header, phase, play-by-play status).
   - `quarter_scores`: per team and quarter.
   - `team_box_lines`: per team.
   - `player_box_lines`: per player.
   - `plays`: per play.
   - `shots`: per shot.
   - `evolution`: per minute.
   - `comparisons`: Comparison and ShootingGraphic rows, told apart by `kind`.

   Every table carries `season` and `game`, and `updated_at` (`timestamptz`, set on each insert or update).
2. **Row mapping** (`backend/src/db/rows.ts`, pure, no database):
   - It turns a `GameState` into rows per table, each with its primary key.
   - The same state always gives the same rows.
   - Endpoints with no data yet give no rows. In the `games` row, the header columns are null until a header arrives.
3. **Writer** (`backend/src/db/writer.ts`), one per `--live` run with a database:
   - **Per game, it remembers the rows it last committed.** After each poll burst, the rows that are new or changed are upserted and the rows that disappeared are deleted (for example a play removed by an upstream correction), all in one transaction.
   - **Nothing changed means no statement and no transaction.**
   - **The first write for a game in this process replaces everything:** it deletes that game's rows in every table and inserts the current ones, so rows from an earlier run cannot linger. Restart recovery is feature 34.
   - **One write per game at a time.** A burst that finishes while its game's write is in flight leads to one more write of the latest state after the current one commits.
   - **A failed transaction** rolls back entirely. It logs `<time> <key> database write failed: <driver message, redacted>` and leaves the remembered rows unchanged, so the game's next burst, or a timed retry within a minute when no burst follows (step 6), retries everything still missing. Polling, SSE, and other games are unaffected.
   - **Viewers never trigger a read:** the writer issues writes only, and routes and streams never touch the pool.
4. **Wiring in `index.ts`:**
   - The poller's change callback runs both `events.broadcast` and the writer.
   - On shutdown the poller stops, then the writer closes (`close`: in-flight writes finish and a failed one gets one last attempt), then the pool closes.
   - Startup logs `Database: writing live data` with the connected line.
5. **Docs:** README Database section (the tables, write rules, failure behavior), AGENTS.md Commands, and `coding-standards.md` (the `db/` files).

## Out of scope

- **Later features:**
  - reading anything back, restart recovery, collection state in the database, finished games served from it (34);
  - the collector lease (35);
  - Render (28);
  - handing data to the warehouse.
- **Other writes:** source health, schedule, and service status are not stored. Playback recordings are not imported.
- **Other database use:** any `/api` route or the page reading the database, and any change to SSE.
- **Retention and cleanup** of rows; the warehouse handoff milestone owns removal.

## Build loop

- `workflow.stepReview: feature`, `workflow.checkpointCommits: disabled`: build every step, then present one review packet.
- While iterating, run narrow checks: `npm run typecheck` or single test files.
- There is no declared Verify command, so the final gate is `npm run typecheck`, `npm run lint`, `npm run build` and `npm test`.
- The database tests need `LOCAL_DB_URL` on localhost and skip without it.
- Migrations and shared persisted data select the independent review (`when-sensitive`). After Verify passes, ask for a checkpoint commit, then run the automatic review.
- `/complete` makes the feature commit.

## Build steps

- [x] 1. **Schema and migration.**
  - Check the recorded games in `backend/data/` (load them with `loadRecordings` and the timeline frames) to confirm the keys:
    - plays: `id` unique per game;
    - shots: `id` unique per game;
    - players: `id` non-empty and unique per team;
    - comparison and ShootingGraphic: labels unique per kind;
    - evolution: minutes unique.

    Where a key is not unique, use the row's position (`ord`) instead, and record that choice in Notes.
  - Define the eight tables in `schema.ts` with the columns, types, primary keys and `updated_at` from Data / contracts.
  - Run `npm run db:generate -- --name live_data_tables` and review the SQL: only `CREATE TABLE "live".…`, primary keys, and nothing outside `live`.
  - **Done when:**
    - `npm run typecheck` and `npm run build` pass;
    - the migration applies to the local database through `migrateDatabase`;
    - the existing migration tests still pass, now counting two migrations;
    - an updated schema-list test shows that `live` holds exactly these eight tables plus `__drizzle_migrations`, and no other schema was created.
- [x] 2. **Row mapping and diff, pure.**
  - In `backend/src/db/rows.ts`:
    - `rowsOf(state)` returns, per table, a map from a primary-key string to its row;
    - `diffRows(previous, next)` returns, per table, the upserts and the deleted keys.
  - Tests in `tests/db-rows.test.ts`, using game 66's recording replayed through `GameStore`:
    - row counts match the data (plays, shots, players, quarters, minutes, comparison and ShootingGraphic labels);
    - the `games` header columns are null before a header;
    - an unchanged state diffs to nothing;
    - a changed score updates only `games`, `team_box_lines` and `quarter_scores`;
    - a removed play gives one delete;
    - the mapping is deterministic.
  - **Done when:** the tests pass with no database.
- [x] 3. **Writer.**
  - In `backend/src/db/writer.ts`:
    - `createWriter(pool, log)` returns `{ update(store), flush() }`;
    - it applies the first-write replace, per-game serialization, a single transaction, and failure logging with the remembered rows kept as they were.
  - Tests in `tests/database.test.ts`, skipped without `LOCAL_DB_URL`; the migrated local database is dropped and recreated around them:
    - writing game 66's final state gives table counts equal to the data;
    - a second update with no change issues no statement (count with a pool wrapper);
    - after a correction that removes a play and changes a box line, exactly that play is gone and the line is updated;
    - a write that fails midway leaves no partial rows, and the error line has no URL or password (for example a table renamed away by the test);
    - the next update after a failure writes everything;
    - stale rows seeded for the game before the first write are removed by it.
  - **Done when:** these tests pass with `LOCAL_DB_URL`.
- [x] 4. **Wiring and an end-to-end run.**
  - Connect the writer in `index.ts` as in In scope 4, including `flush` before `pool.end()` on shutdown, and the `Database: writing live data` line.
  - A test (database ones skip without `LOCAL_DB_URL`) starts a `--live` server against the mock upstream (as the existing live tests do) with the local database migrated. It waits until the page's stream has data, then checks that:
    - `live.games` holds the game's row with the streamed score;
    - `live.plays` holds the streamed number of plays;
    - SIGTERM exits within 5 s;
    - the database received no `SELECT` while the stream was being read (counted with `pg_stat_statements`, or by asserting the writer is the only pool user).
  - **Done when:** that test passes and `npm test` passes without `LOCAL_DB_URL`.
- [x] 5. **Docs.**
  - Update the README Database section, AGENTS.md Commands, and `coding-standards.md` Project Structure.
  - **Done when:** the docs describe the tables, writes on change, one transaction per game, failure logging and retry, and that viewers never read the database; and the full gate passes.

- [x] 6. **Repair the independent review's findings F-11 to F-13.**
  - **F-13:**
    - a failed write is retried on a timer, once a minute by default (a `retryMs` option, short in tests, unref'd), while no newer update arrives, until it commits or the game is forgotten;
    - shutdown calls `writer.close()`, which stops the timers and makes one last attempt for every game whose last write failed, then waits for it before the pool closes;
    - `flush` stays a plain wait.
  - **F-11:** the failure test breaks an insert rather than a delete, using a check constraint on `comparisons`, the last table written. It covers:
    - a failing first write, where the game row inserted earlier in the same transaction is gone afterwards and stale rows seeded before it survive;
    - a failing later write, where an earlier table's changed row keeps its old value.
  - **F-12:** the serialization test counts transactions through a wrapped pool, and expects exactly two for the game and never two at once.
  - **Done when:**
    - `tests/database.test.ts` passes with `LOCAL_DB_URL`;
    - a retry test shows a failed write committing later with no further update;
    - a close test shows the last attempt writing the game;
    - the full gate passes.

- [x] 7. **Repair the second review's findings F-14 to F-17.**
  - **F-15 (P1):** a connection that drops during a write must not crash the process.
    - `writeOnce` listens for the checked-out client's `error` event while it holds the client.
    - A client from a failed transaction is released with its error, so the pool discards it.
    - The failure is logged and retried like any other.
  - **F-14:** the live pool gets `keepAlive` and a client-side `query_timeout` (30 s), so a stuck statement fails, is logged and retried, and cannot hang `flush` or shutdown.
  - **F-16:** `close` first waits for the writes in flight, then gives every game whose last write failed one more attempt, then waits again.
  - **F-17:** a test shows `forget` drops the game's remembered state: the next update is a full first write again, and a forgotten failed game is not retried.
  - **Done when:** tests pass with `LOCAL_DB_URL` for each of these:
    - **F-15:** the writer's backend is terminated mid-transaction. The test process survives with one failure line, and the next update writes everything.
    - **F-14:** a stalled proxy connection with a short `query_timeout` logs a failure, and `close` resolves.
    - **F-16:** `close` is called during a write that fails, and the game is then written.
    - **F-17:** the `forget` behavior above.

    The full gate passes.

## Files / areas

- `backend/src/db/schema.ts`, the new `backend/drizzle/0001_live_data_tables.sql` and `backend/drizzle/meta/*`
- New: `backend/src/db/rows.ts`, `backend/src/db/writer.ts`
- Changed: `backend/src/index.ts`
- `tests/db-rows.test.ts` (new) and `tests/database.test.ts`
- `README.md`, `AGENTS.md`, `blueprint/context/coding-standards.md`

## Data / contracts

All tables are in `live`.

| Field | Values |
|---|---|
| `season` | `text`, as in the feed, for example `E2026` |
| `game` | `integer`, the game code |
| `team` | `text`, `'home'` or `'away'` (the box score's first and second team) |
| `ord` | `integer`, the row's position in the feed list |
| `updated_at` | `timestamptz not null`, set by the writer on insert and update |

| Table | Primary key | Columns |
|---|---|---|
| `games` | (season, game) | `home`, `away`, `home_code`, `away_code`, `home_tv_code`, `away_tv_code`, `home_score`, `away_score`, `period`, `clock`, `elapsed`, `live` (bool), `venue`, `round`, `date`, `competition`, `feed_phase` (header `phase`), `hour`, `home_coach`, `away_coach`, `referees` (`text[]`), `attendance` (int, null), `home_fouls`, `away_fouls` (int, null), `home_timeouts`, `away_timeouts` (int); all header columns are null until a header arrives. Then `phase` (the derived `GameState` phase, not null), `actual_period` (int, null), `play_by_play_ended` (bool, null). |
| `quarter_scores` | (season, game, team, quarter) | `quarter` (text, the feed key, such as `Quarter1` or `Extra1`), `points` (int) |
| `team_box_lines` | (season, game, team) | `name`, plus the stat columns below from the team's `totals` |
| `player_box_lines` | (season, game, team, player_id), unless step 1 shows ids are not unique | `ord`, `player_id`, `name`, `number`, `starter`, `playing`, plus the stat columns |
| `plays` | (season, game, play_id) | `play_id` (`<period>:<number>`), `ord` (feed `order`), `period`, `clock`, `team_code`, `player`, `player_id`, `description`, `type`, `home_score`, `away_score` (int, null) |
| `shots` | (season, game, shot_id) | `shot_id`, `ord`, `team_code`, `player`, `action`, `x`, `y` (double precision, null), `minute` (int), `clock`, `points` (int) |
| `evolution` | (season, game, ord) | `minute` (int), `home`, `away` (int) |
| `comparisons` | (season, game, kind, ord) | `kind` (`'comparison'` or `'shootinggraphic'`), `label`, `home`, `away` (double precision) |

- **Stat columns:**
  - `minutes` (text);
  - `points`, `rebounds`, `off_rebounds`, `def_rebounds`, `assists`, `steals`, `blocks`, `blocks_against`, `turnovers`, `fouls_committed`, `fouls_drawn`, `pir` (int);
  - `plus_minus` (int, null);
  - `two`, `three`, `ft` (text, `made/attempted` as normalized).
- **No foreign keys between tables:** writes stay one transaction per game, and feature 34 can read each table on its own.
- **Write rule:**
  - rows are compared as their full column values, excluding `updated_at`;
  - an upsert is `INSERT … ON CONFLICT (primary key) DO UPDATE`;
  - a delete removes the missing primary keys;
  - the first write per game per process deletes the game's rows in all eight tables, then inserts.
- **Log lines:**
  - startup: `Database: writing live data`;
  - on failure: `<time> <key> database write failed: <message>`, with the URL and credentials redacted.

## Testing

- **`tests/db-rows.test.ts`**: pure, always runs.
- **`tests/database.test.ts`**:
  - the existing cases, updated for two migrations and eight tables;
  - the writer cases and the end-to-end live run.

  The database ones skip without `LOCAL_DB_URL` and keep the local-host guard. They drop and recreate `live`, as before.
- **Not tested:** Neon, and a real live game. The user can watch a local `--live` run with `DB_TARGET=local`, or Neon after its migration, and query the tables.

## Notes for the AI

- **Secrets:**
  - never read or print `backend/.env`;
  - use only `LOCAL_DB_URL`, and nothing against `DB_URL`;
  - pass every driver message through `redact` before logging it.
- **SQL:**
  - use drizzle's query builder or parameterized SQL only, never string concatenation of values;
  - use one `pool.connect()` client per transaction (`BEGIN`/`COMMIT`/`ROLLBACK`), released in `finally`.
- **Concurrency:** keep per-game state in a `Map<key, { committed, writing, again }>`. Remove a game's entry when the poller removes the game (the `onGames` removed keys), so `--auto` does not grow it without bound.
- **Throughput:** a typical burst changes a few plays and box lines, so batch the upserts per table in one multi-row statement.
- **`game` conversion:** the `game` string from the state becomes the integer column. Season and game come from the store, never from the payload.
- **Keep `index.ts` small:** one writer construction after `openDatabase`, a two-line change callback, and the flush in `shutdown`.
- **`ord` fallback:** if step 1 forces it for a table, update its primary key here and in the review packet.


<!-- blueprint:completion {"schemaVersion":2,"specBytes":16308,"specSha256":"9e14db3da27ac31d2295d7d8089c42395cabe46f3d5e630c0b985a9d81aed16e","branch":"refs/heads/feature/live-data-tables","head":"18611180144392ddbdc0415644636114af112bf3","baseRef":"refs/heads/main","baseCommit":"ad5d1591c46baf8b170a0adfd0d85df5d112e326","sourceTree":"f24c5bc25f4b9559ba76adae2eed82fdc9a26575","landing":"local-merge","absentOptional":[]} -->

## Findings

### 33/F-11 [P2] closed - The failed-write test never reaches an insert, so it does not prove the rollback

**File:** tests/database.test.ts:301
**Found:** 2026-11-24 by /audit independent (scope: current; lens: tests)
**Why it matters:** The spec's step 3 test is "a write that fails midway leaves no partial rows". The test renames
`live.plays` away and makes the game's first write in a fresh writer. A first write runs the replace deletes for all eight
tables before any insert (`backend/src/db/writer.ts:74`), so the transaction fails on `delete from "live"."plays"`, the
fifth delete, while every table is still empty. No insert has run, so `games` holding 0 rows afterwards would also be true
without `ROLLBACK`, and the test's comment ("fails after the earlier tables' statements ran") overstates what it covers.
The writer's rollback code is correct by inspection; the gap is that nothing would catch a regression in it.
**Suggested fix:** Make the failure happen after inserts have run: for example write the game once successfully, rename
a late table (`comparisons`), change rows in an earlier table and in it, update, and assert the earlier table still holds
the old values; or seed stale rows before a failing first write and assert they survive it (the replace deletes were
rolled back). Nothing current is lost.
**Resolution:** Fixed 2026-11-24 (feature 33, step 6): the failure test now breaks an insert, not a delete, with a `NOT VALID` check constraint on `comparisons`, the last table written. A failing first write leaves no `games` row (inserted earlier in the transaction) and keeps the stale play its replace delete removed; a failing later write keeps the earlier-changed `games` score. Removing `begin` from the writer makes the test fail.
Closed 2026-11-24 by /audit independent (re-review of 1548337): `tests/database.test.ts:303` now fails the transaction on the `comparisons` insert (a `NOT VALID` check constraint), after the replace deletes and the inserts of every earlier table ran; it asserts the `games` row is absent and the seeded stale play survives (first write), and that the earlier-changed `games` score keeps its old value (later write). The test passed against the local database; without `begin` each statement would autocommit and both assertions would fail. No new defect in the repair.

### 33/F-12 [P3] closed - The serialization test would pass without per-game serialization

**File:** tests/database.test.ts:325
**Found:** 2026-11-24 by /audit independent (scope: current; lens: tests)
**Why it matters:** The test calls `update` three times while the first write is in flight and checks only the final
table counts. If `update` started a write per call, all three would be first writes (nothing committed yet) that delete
and insert the same keys; Postgres would serialize them on the primary keys and the counts would still match the final
state. It also does not check the spec's "one more write" (two transactions, not three). The per-game
`writing`/`again` logic in `backend/src/db/writer.ts:112` is correct by inspection but unproven by the test.
**Suggested fix:** Use the existing `countingPool` wrapper to count `begin` statements (expect exactly 2) and assert that
no two transactions for the game overlapped (for example record connect/release order). Nothing current is lost.
**Resolution:** Fixed 2026-11-24 (feature 33, step 6): the serialization test counts transactions through a wrapped pool (each pooled client wrapped once) with each `begin` held 50 ms, and asserts exactly 2 transactions and never 2 open at once. Making `update` start a write on every call makes it fail.
Closed 2026-11-24 by /audit independent (re-review of 1548337): `tests/database.test.ts:392` wraps each pooled client once, holds every `begin` 50 ms, and asserts `{ begins: 2, open: 0, most: 1 }`; a write per call would give 3 begins and overlapping transactions. Passed against the local database. No new defect in the repair.

### 33/F-13 [P3] closed - A failed write after a game's last update is never retried

**File:** backend/src/db/writer.ts:88
**Found:** 2026-11-24 by /audit independent (scope: current; lens: quality)
**Why it matters:** A failed write is retried only when the poller calls the change callback again. Once a game is
`finished` (after the 10-minute final window), `expired`, or halted by a 403/429, polling stops and the callback runs
one last time (`backend/src/live.ts:473`, `:289`, `:496`). If the database is failing at that point (a Neon outage
spanning the end of the final window), the game's last changes stay unwritten for the rest of the process, with only the
one failure line logged. The spec's goal is that "a finished game's full final state is in the database, ready for
feature 34"; a later restart cannot repair it either, because the first write in a new process replaces the rows with
whatever that process has in memory.
**Suggested fix:** Either retry a failed write on a timer while the game's entry has no newer update (for example once a
minute until it commits or the game is forgotten), or let `flush` on shutdown make one more attempt for entries whose last
write failed; or record the limitation for feature 34 to own. Nothing current is lost.
**Resolution:** Fixed 2026-11-24 (feature 33, step 6): a failed write schedules a retry after `retryMs` (60 s; unref'd, cleared by a newer write, `forget`, or `close`) while no newer update comes; shutdown calls `writer.close()`, which stops the timers, gives each game whose last write failed one more attempt, and waits, before `pool.end()`. Tests: a failed write commits on the timer with no further update and is not retried after it commits; `close` writes a failed game. Disabling the timer makes the retry test fail.
Closed 2026-11-24 by /audit independent (re-review of 1548337): `backend/src/db/writer.ts:121-129` schedules one unref'd timer per failed game (never while closing or forgotten), the callback re-checks `writing`/`failed`, and `start`, `forget` and `close` clear it, so a game whose polling ended is retried once per `retryMs` until it commits; `tests/database.test.ts:354` proves the timed retry commits with no further update and stops after it. The original defect is gone. The shutdown path has a separate gap for a write that fails while `close` is waiting on it, tracked as F-16.

### 33/F-14 [P2] closed - A write that hangs blocks that game's later writes and the shutdown flush

**File:** backend/src/db/migrate.ts:53
**Found:** 2026-11-24 by /audit independent (scope: current; lens: performance)
**Why it matters:** The live pool sets only `connectionTimeoutMillis`; there is no `query_timeout`, `statement_timeout`,
or TCP keep-alive. If a statement never answers (a half-open connection to Neon), that game's `writing` promise never
settles: later bursts only set `again`, so the game is silently never written again, and `shutdown` waits on
`writer.flush()` (`backend/src/index.ts:201`) forever, so SIGTERM no longer exits on its own (a host then kills the process).
**Missing validation:** Reproduce with a proxy that accepts the connection and then stops forwarding mid-transaction, and
observe whether pg's socket ever errors without a timeout.
**Confirmed:** 2026-11-24 by /audit independent (lens: performance). A scratch probe (outside the repo) built a pool with
`openDatabase`'s options through a local TCP proxy to the local database, warmed one connection, then stopped forwarding:
`writer.flush()` had not settled after 20 s and `writer.close()` had not settled 5 s later, with no failure line logged. With
shutdown awaiting `writer.close()` (`backend/src/index.ts:201`), SIGTERM would hang the same way. Raised to P2: the writer
is the first long-lived pool user, and a stuck write silently stops that game's writes for the rest of the run.
**Suggested fix:** If confirmed, set `query_timeout` (or `statement_timeout`) and `keepAlive: true` on the live pool so a
stuck write fails, is logged, and is retried like any other failure. Nothing current is lost.
**Resolution:** Fixed 2026-11-24 (feature 33, step 7): the live pool (`openDatabase`) sets `query_timeout: QUERY_TIMEOUT_MS` (30 s, client side) and `keepAlive: true`; a timed-out write fails, is logged, its client is discarded, and it is retried like any other failure. Test: the startup pool carries both options, and a writer behind a proxy that stops forwarding (1 s timeouts) logs failures and `close` resolves within 10 s.
Closed 2026-11-24 by /audit independent (re-review of 1861118): `backend/src/db/migrate.ts:58-63` gives the live pool `query_timeout: QUERY_TIMEOUT_MS` (30 s) and `keepAlive: true`; `migrateDatabase` keeps its own pool without the timeout. On a timeout pg rejects the statement while it stays active, `writeOnce` releases the client with the error, and pg-pool's `_remove` ends it, which destroys the socket of a client with an active query (`node_modules/pg/lib/client.js:822`), so the stuck client is never reused and `pool.end()` does not wait on it. `tests/database.test.ts:496` asserts both options on the `openDatabase` pool and that a writer behind a proxy that stops forwarding logs failures and `close` resolves (it hangs without a timeout); it passed against the local database. No new defect; a transaction abandoned on a half-open connection still holds its row locks until the server notices the disconnect (remaining risk, not a defect in the repair).

### 33/F-15 [P1] closed - A connection dropped during a write crashes the live server

**File:** backend/src/db/writer.ts:87
**Found:** 2026-11-24 by /audit independent (scope: current; lens: quality)
**Why it matters:** `writeOnce` checks a client out with `pool.connect()` and holds it for the transaction. pg-pool removes
its idle `error` listener from a checked-out client (`node_modules/pg-pool/index.js:344`), and when the connection ends
unexpectedly pg emits `error` on the client (`node_modules/pg/lib/client.js:204-222`, `_handleErrorEvent`). With no
listener, Node throws it as an uncaught exception, and `backend/src/index.ts` installs no handler, so the whole `--live`
process exits: polling and every viewer's stream stop. A Postgres restart, Neon compute restart or failover, an admin
termination, or a network reset that lands while any game's write is in flight (each poll burst of every collected game
opens one) is enough. This breaks the spec's "Failures don't stop polling" and "Polling, SSE, and other games are
unaffected". Reproduced with a scratch probe against the local database: a writer on a pool built like `openDatabase`'s,
its client terminated with `pg_terminate_backend` while checked out (both between statements and during an active
statement) raised `uncaughtException` (`terminating connection due to administrator command`, `read ECONNRESET`,
`Connection terminated unexpectedly`). The startup check is safe because `pool.query` attaches its own listener.
**Suggested fix:** In `writeOnce`, attach an `error` listener to the client right after `pool.connect()` (keep the
error, which the failing query also rejects with), remove it before release, and release a broken client with
`client.release(err)` so the pool discards it. Add a test that terminates the writer's backend mid-transaction and
asserts the process (or test) survives with one failure line and a later successful write. Nothing current is lost.
**Resolution:** Fixed 2026-11-24 (feature 33, step 7): `writeOnce` listens for `error` on the checked-out client while it holds it, and releases a client from a failed transaction with the error (`client.release(err)`), so the pool discards it and Postgres rolls back on disconnect; no explicit rollback on a possibly broken connection. Test: the writer's backend is terminated with `pg_terminate_backend` mid-transaction; the test process survives with one failure line and the next update writes everything. Removing the listener turns it into an uncaught exception (`read ECONNRESET`).
Closed 2026-11-24 by /audit independent (re-review of 1861118): `backend/src/db/writer.ts:89-94` attaches the listener right after `pool.connect()`, and `:120-121` removes it and releases with the failure; pg-pool's `_release` re-attaches its idle listener synchronously before removing the client (`node_modules/pg-pool/index.js:385`), so no window is left without a listener. A client from any failed transaction (a dropped connection, a timeout, or a healthy connection whose transaction aborted on a constraint) is discarded rather than returned in an aborted transaction; the connection's close rolls the transaction back. `tests/database.test.ts:459` terminates the writer's backend between two statements, survives with one failure line, and the next update writes every row; the failed-write test (`:303`) would fail if an aborted client were reused (pg-pool reuses the last released idle client). Both passed against the local database. No new defect.

### 33/F-16 [P3] closed - Shutdown gives no last attempt to a write that fails while close waits for it

**File:** backend/src/db/writer.ts:172
**Found:** 2026-11-24 by /audit independent (scope: current; lens: quality)
**Why it matters:** The spec (In scope 4) says `close` lets "in-flight writes finish and a failed one gets one last
attempt", and the README says a game whose last write failed gets one more attempt before the connection closes. `close`
only sets `entry.again ||= entry.failed` for a game with a write in flight, using the result of the previous write. If the
in-flight write was not itself a retry and then fails, `run` ends with `failed = true`, schedules no timer (`closing`),
and `flush` resolves: the game's latest burst is never written, with one failure line. A scratch probe confirmed it: a
write held in `begin` and failing once on the `comparisons` insert, with `close()` called during it, left 0 `games`
rows after `close` resolved. The close test (`tests/database.test.ts:375`) covers only a game that had already failed.
**Suggested fix:** In `close`, first `await flush()`, then start one attempt for every entry still `failed`, then
`await flush()` again (or let `run` make one more pass when `closing` and the write failed and no last attempt was made
yet). Extend the close test to call `close` while a failing write is in flight. Nothing current is lost.
**Resolution:** Fixed 2026-11-24 (feature 33, step 7): `close` first waits for the writes in flight, then starts one attempt for every game whose last write failed, then waits again. Test: `close` called while a write is held at BEGIN that then fails gives exactly one more transaction and writes the game; the previous `close` fails the test.
Closed 2026-11-24 by /audit independent (re-review of 1861118): `backend/src/db/writer.ts:178-188` sets `closing`, clears the timers, waits for the writes in flight, starts one attempt for each entry still `failed` and not writing, and waits again; `run` schedules no timer while closing, so shutdown cannot leave a timer behind. `tests/database.test.ts:550` holds the first transaction at BEGIN until `close` is called, fails it on the `comparisons` insert, and asserts one failure line, exactly two transactions, and full table counts; it passed against the local database. No new defect.

### 33/F-17 [P3] closed - `forget`, the bound on the writer's memory in --auto, has no test

**File:** backend/src/db/writer.ts:178
**Found:** 2026-11-24 by /audit independent (scope: current; lens: tests)
**Why it matters:** The writer keeps every game's last committed rows (every play, shot and box line) in memory. The spec's
Notes require removing a game's entry when the poller removes it, so a long `--auto` run does not grow without bound;
`index.ts` wires `onGames` to `writer.forget`. No test calls `forget` (directly or through a removed game), so a
regression in its in-flight branch (deleting after the write settles, cancelling the retry timer, not scheduling a retry for
a gone game) or in the wiring would go unnoticed. The code is correct by inspection.
**Suggested fix:** Add a writer test: forget a game whose write has failed (no retry fires after `retryMs`), and forget a
game during a write in flight (a later `update` creates a fresh entry whose first write replaces the rows). Nothing
current is lost.
**Resolution:** Fixed 2026-11-24 (feature 33, step 7): a test shows `forget` drops the game's remembered rows (its next update is a full first write again, counted by the replace deletes) and that a forgotten failed game gets neither a timed retry nor a last attempt at `close`.
Closed 2026-11-24 by /audit independent (re-review of 1861118): `tests/database.test.ts:583` proves that `forget` drops the remembered rows (the next update repeats the eight replace deletes) and that a forgotten failed game gets no timed retry (`retryMs` 200, 700 ms waited) and no last attempt at `close`; it passed against the local database. The branch that forgets a game while its write is in flight (`backend/src/db/writer.ts:199-202`) and the `onGames` wiring (`backend/src/index.ts:174-177`) remain covered by inspection only; both are correct (the deletion runs after `writing` is cleared, and `run` schedules no timer for a `gone` entry), and the approved step 7 limited the repair to the tested behavior. No new defect.

## Independent review

**Status:** passed
**Target commit:** 18611180144392ddbdc0415644636114af112bf3
**Base commit:** ad5d1591c46baf8b170a0adfd0d85df5d112e326
**Base ref:** refs/heads/main
**Spec hash:** 9e14db3da27ac31d2295d7d8089c42395cabe46f3d5e630c0b985a9d81aed16e
**Prepared by:** claude
**Builder model:** claude-opus-5-5
**Requested reviewer:** claude
**Requested model:** claude-opus-5-5
**Requested execution:** automatic
**Requested at:** 2026-11-24T01:06:56Z
**Workflow:** regular
**Check required:** no
**Reviewer adapter:** claude
**Reviewer model:** claude-opus-5-5
**Reviewer context:** fresh subagent
**Actual execution:** automatic
**Reviewed at:** 2026-11-24T01:17:46Z
**Scope:** current
**Lenses:** quality, security, performance, tests
**Verdict:** passed
**Check result:** not-required


### Commands

- `npm run typecheck`: pass
- `npm run lint`: pass (0 errors; existing React Compiler warnings in frontend files outside this delta)
- `npm run build`: pass
- `node --import tsx --test tests/db-rows.test.ts tests/db-env.test.ts tests/database.test.ts tests/http.test.ts`: pass (39 tests, 0 skipped, LOCAL_DB_URL on localhost)
- `npm test`: 359 of 360 passed; the one failure was `EADDRINUSE` on a random port when spawning the server for the browser test "--auto with no game in the window shows the no-games panel and no strip" (no database involved)
- `node --import tsx --test --test-name-pattern="no game in the window shows the no-games panel" tests/browser.test.ts`: pass on rerun
- Scratch probes outside the repo (removed): migration SQL compared with `schema.ts` column by column (8 tables, 0 mismatches); `rowsOf` plus `diffRows` cost on game 66 (about 1.2 ms for 809 rows); largest first-write upsert at 7812 bind parameters (limit 65535)

### Evidence

- Preconditions: `HEAD` = target, `git merge-base refs/heads/main HEAD` = base, SHA-256 of `current-feature.md` = spec hash, only `blueprint/context/review.md` modified before review
- `backend/drizzle/0001_live_data_tables.sql` holds only eight `CREATE TABLE "live"."<table>"` statements with primary keys; the 0001 snapshot chains to 0000 and lists only `live` tables
- `backend/src/db/writer.ts`: identifiers come only from `TABLES`, `PRIMARY_KEYS`, and the fixed keys built by `rowsOf`; every value is a bind parameter. A failed transaction's client is released with its error and discarded, and pg-pool re-attaches its idle `error` listener in `_release` (`node_modules/pg-pool/index.js:385`), so a dropped connection is neither left without a listener nor reused. A timed-out client with an active query has its socket destroyed on end (`node_modules/pg/lib/client.js:822`)
- With no explicit ROLLBACK, the discarded connection's close rolls the transaction back. A commit that times out after it succeeded on the server converges, because upserts and key deletes are idempotent against the old remembered rows
- `close()` sets `closing`, clears the timers, waits for writes in flight, retries entries still `failed`, then waits again; `run` schedules no timer while closing or for a forgotten game. `index.ts` shutdown order: poller abort, streams, HTTP server, `writer.close()`, `pool.end()`
- The poller removes a game only when it has no burst in flight and reports removals at the end of the tick, so `forget` follows the last `update`; `--auto` memory stays bounded by the listing window and `--max-tracking`
- Routes never touch the pool; the end-to-end test shows `pg_stat_user_tables` scan counters unchanged while viewers read the game (with a positive control). Writer failure lines pass through `redact`; no output in the test runs contained a connection URL
- F-14, F-15, F-16, F-17 re-examined against the current code and tests and closed with evidence in the ledger; F-10 re-checked and still present (P3, unchanged file)

### Findings

- F-18 [P3] open: the database tests wrap pool clients three ways, and a helper's doc comment is detached (`tests/database.test.ts:296`)
- F-14 [P2], F-15 [P1], F-16 [P3], F-17 [P3]: closed
- F-10 [P3] open (earlier work, not blocking); F-04 and F-05 untouched (outside this delta)

### Remaining risk

- Not tested against Neon or a real live game; Neon's pooler handling of a connection dropped mid-transaction is assumed to roll back
- A transaction abandoned on a half-open connection keeps its row locks until the server notices the disconnect, so that game's retries can time out until then (unverified; `keepAlive` uses the OS default delay, and no server-side `idle_in_transaction_session_timeout` is set)
- A first write in a restarted process replaces a game's rows with whatever that process has in memory, briefly reducing a stored finished game to its schedule row until the next burst; this is by design until feature 34
- A feed value that is not an integer in an `integer` column would fail that game's writes on every retry until the data changes (not observed in the recordings)
- `forget` during a write in flight and the `onGames` wiring are covered by inspection only
- The full `npm test` run had one port-collision failure in a browser test that passed on rerun
