# Feature: Restart recovery and finished games

**From build-plan:** feature 34
**Build attempt:** 1
**Branch:** feature/restart-recovery-and-finished-games
**Status:** verified

## Goal

A `--live` run with a database resumes where the last run stopped. At startup it reads each game's collection state
and data back from the `live` tables, so after a restart or deploy:

- a game being collected carries on polling with its data in place;
- a game in its final correction window finishes only the time left in it;
- a finished or expired game is not polled again, and is still served with its final (or last) state.

Which games come back follows today's listing rules (user decision, 2026-11-24). The live service is for live games,
and finished games are kept long-term by the main project from the v2 and v3 APIs:

- `--auto`: finished games stay listed until 12 h after their start, then drop off as today.
- Manual runs: the `--games` codes.

Nothing is kept beyond that. Local `data/` playback is unchanged and never connects to a database.

## In scope

- **Collection state stored.** Each game's collection state is written to its `live.games` row, so a restart can
  restore it. That covers:
  - the state itself (`scheduled`, `collecting`, `excluded`, `finished`, `expired`);
  - when polling opened;
  - when the final was first seen, which starts the correction window;
  - the schedule facts;
  - which endpoints hold data.

  These are new columns, added in a generated, reviewed migration `0002`.
- **Lossless data restore.** A game's `data` is rebuilt from its rows exactly: each endpoint's value JSON-equal to
  the in-memory one, key order included, and an endpoint whose data is an empty list kept. Endpoints come back in
  `endpoints` order; the store's arrival order is not compared anywhere.
- **Startup restore.** This applies to `--live` runs with a database only, after the existing connection and
  migration check and before the server listens.
  - **Manual mode:** each `--games` code whose stored state is `collecting`, `finished` or `expired` is restored.
  - **`--auto`:** a stored game of `--season` is restored when its state is `collecting`, or when it is `finished`
    or `expired` and its stored start is in today's listing window (`[now − 12 h, now + 24 h]`).
  - **Everything else** starts fresh, as today. That covers stored `scheduled` and `excluded` games, games outside
    the window, and games with no stored row.
- **Collecting games** (including one in its correction window) are restored with their full data and resume
  polling on the first tick. They don't wait for their opening time again.
  - A game in its correction window polls only for the time left. If the window ran out during the downtime, it
    becomes `finished` on the first tick without a single request.
  - `--max-tracking` expiry counts from the stored start, or from the stored opening time when there is none.
- **Finished and expired games** are restored as listings: header, phase, schedule and collection state, from their
  `games` row. They are never polled.
  - The first stream request for one reads the rest of its rows (one read per game per run) and keeps them in
    memory. Concurrent first requests share that read.
  - The stream then sends the snapshot and `end` (`final` or `expired`), as for a game that finished during the run.
- **Listing and removal unchanged.** `--auto` removes a restored finished or expired game 12 h after its start, like
  any other, and later restarts no longer restore it.
- **Stored rows are never overwritten by a restored listing.** A finished or expired game whose rows haven't been
  read yet is never handed to the writer, not even when a 403/429 halt pushes every game.
- **Errors.**
  - A failed restore query at startup stops the run with exit code 1 and a clear message, with the URL redacted.
    This matches feature 32's unreachable-database rule.
  - A stored row that can't be restored is logged, and that game starts fresh.
  - A failed first-view read answers the stream with `503 {"error":"Game unavailable"}` and logs the error,
    redacted. The game stays listed, and the page's existing error path retries it.
- **Startup log.** One line per restored game, for example
  `E2026:54 restored: collecting, correction window ends <ISO>` or `E2026:48 restored: finished`. Then a summary:
  `Database: restored N games (a collecting, b finished, c expired)`.
- **Docs.** The README Database section and the `AGENTS.md` Commands database line.

## Out of scope

- Keeping finished games listed beyond the `--auto` window, or listing stored games of other seasons or codes.
- Storing source health (`sources`, recent checks), revisions, or a 403/429 halt. Only a restart clears a halt, and
  a restart still does.
- Persisting `--max-tracking`, the interval, or other run options.
- The collector lease (35), Render, and statement timeouts (28).
- Running migrations against Neon. That's the user's step.
- Any change to playback mode, to `data/` or `recordings/`, or to the page's stream handling.

## Build loop

- `workflow.stepReview: feature`: build every step, then present one review packet.
- `workflow.checkpointCommits: disabled`: no step commits. The independent review needs one approved checkpoint
  commit; see Notes.
- After each step, run the narrowest relevant test file, not the full suite.

## Build steps

- [x] 1. **Store the collection state.**
  - In `backend/src/db/schema.ts`, add these columns to `games`:
    - `collection text not null default 'scheduled'`
    - `opened_at timestamptz`
    - `final_since timestamptz`
    - `schedule json` (not `jsonb`, which would reorder the schedule's keys)
    - `data_endpoints text[] not null default '{}'`
  - Run `npm run db:generate` and review the SQL. It must be only `ALTER TABLE "live"."games" ADD COLUMN …`
    statements.
  - `rowsOf(state, lifecycle)` fills the new columns.
  - `createWriter` takes a lifecycle getter (`lifecycle?: (key) => Lifecycle`).
  - Done when: `0002_*.sql` holds only those column additions, and
    `node --import tsx --test tests/db-rows.test.ts tests/database.test.ts` passes, including the
    drizzle-to-`rowsOf` mapping check and a test that a written game row carries its lifecycle values.
- [x] 2. **Rebuild a game from its rows.** Add pure functions, with no database (in `backend/src/db/rows.ts` or a new
  `backend/src/db/restore.ts`):
  - one that turns a game's table rows (rows sorted by `ord` where tables have one) into `Partial<EndpointData>`;
  - one that turns a `games` row into the listing fields and lifecycle.

  Done when a new round-trip test in `tests/db-rows.test.ts` passes for every distinct state of the game 66
  fixture, plus a state with an empty endpoint list:
  - each endpoint's JSON from `restore(rowsOf(state))` equals the original's;
  - the lifecycle comes back unchanged.

  Any field the tables turn out to lose gets a column in the same `0002` migration, regenerated.
- [x] 3. **Poller lifecycle hook and restore.**
  - `PollerOptions.onLifecycle(store)` runs whenever a game's collection state, opening time, or final-first-seen
    time changes: open, admit, exclude, release, expire, finished, and the final first seen.
  - `poller.lifecycle(key)` returns `{collection, openedAt, finalSince}`.
  - `poller.restore(key, lifecycle)` puts a restored game into `opened`, `openedAt`, `finalSince`, `finished` and
    `expired`. For a terminal game it also clears `nextCheckAt`.
  - Done when new tests in `tests/poller-lifecycle.test.ts` pass, using a fake clock and a stubbed fetch:
    - a restored finished or expired game makes no request and reports its state;
    - a restored collecting game polls on the first tick;
    - a game restored 4 min into its window polls until 10 min, then finishes;
    - a game restored past its window finishes with no request;
    - expiry counts from the restored start or opening time;
    - `onLifecycle` fires once per change.

    Existing poller tests stay green.
- [x] 4. **Restore at startup.**
  - `backend/src/db/restore.ts` reads the stored games for `--season`: the codes in manual mode, the window rule in
    `--auto`. Collecting games get their full rows (one query per table for all of them); terminal games get their
    `games` row only.
  - `backend/src/index.ts` builds the stores before the poller runs: data, phase, schedule, `revision: 1`,
    `sourceTime` from `updated_at`, and fresh sources. It calls `poller.restore`, wires `onLifecycle` and the
    lifecycle getter to the writer, and keeps unread terminal games away from the writer. It logs the restore lines.
  - A failed restore query stops the run with exit 1.
  - Done when a new `tests/database.test.ts` test passes. It seeds the local database through the writer, starts a
    `--live --games` run against the mock upstream with `MOCK_UPSTREAM_TRACE=1`, and checks that:
    - a stored finished game makes no upstream request and is listed as `finished`, with its stored header;
    - a stored collecting game is listed with its stored score before its first poll, and then polls;
    - the startup log shows both restore lines and the summary.
- [x] 5. **Serve a finished game on first view.**
  - `eventsRouter` takes an optional `prepare(store) => Promise<void>`. It awaits that before the snapshot, then
    refreshes the delivered state for that game.
  - `index.ts` passes a loader. It reads the game's rows once (sharing an in-flight read), fills the store, and from
    then on lets the writer see it.
  - A failed read answers `503` and logs the error, redacted.
  - Done when new database tests pass:
    - the stream sends the snapshot (its `data` JSON-equal to what was written) and then `end` `final`;
    - the scan counter moves on the first view and stays still across three more views;
    - an `expired` game ends with `expired`;
    - with the comparisons table made unreadable for the first request, the stream gets 503, and the next request
      succeeds;
    - a 429 halt (`MOCK_UPSTREAM_PATTERN=429`) with an unread finished game leaves its stored rows unchanged.
- [x] 6. **`--auto` restore and the window.** Done when a database test passes in which a `--live --auto` run, with
  `MOCK_SCHEDULE` naming both games, gets this from a stored finished game started 2 h ago and one started 13 h ago:
  - only the 2 h game is listed, as `finished`;
  - neither game makes an upstream request.
- [x] 7. **Docs.**
  - The README Database section covers the new columns, what a restart restores per mode, the window rule, reads
    on first view, and the 503 behavior.
  - The `AGENTS.md` Commands database line gets the same in short. It also notes that `npm run db:migrate` must be
    run again locally for `0002`.
  - Done when the docs match the behavior and `npm run typecheck`, `npm run lint` and `npm run build` pass.
- [x] 8. **Repair F-19: a stop during the startup restore ends cleanly.**
  - Every startup and shutdown close of the pool goes through one helper that ends it at most once.
  - A restore that fails because the run is stopping is not reported as `Database restore failed`.
  - Done when a database test stops a `--live` run while its restore is blocked on a table lock, in both orders: the
    restore finishing after the stop, and its query failing after the stop. Each run exits 0 without
    `Called end on pool more than once`, `Database restore failed`, or the startup banner.
- [x] 9. **Repair F-20: test the "not restored; starting fresh" path and the correction-window line.**
  - Done when a database test passes in which a `--live --games` run:
    - restores a collecting game with `final_since` set and logs `restored: collecting, correction window ends <ISO>`;
    - finds a game whose `games` row this service could not have written and a collecting game whose rows can't be
      rebuilt, logs `not restored: …; starting fresh` for each, and leaves both out of the count;
    - still starts, lists both games, and polls them as fresh games.
- [x] 10. **Repair F-21 and F-22.**
  - F-21: the F-19 test's "finishes" case seeds a `finished` game, so the restore makes only the `games` read and
    completes after the stop, which exercises the startup `endPool` after a successful restore. The "fails" case keeps
    a `collecting` game.
  - F-22: the README says when a stored finished game is collected again: its rows were deleted, its row can't be
    restored, or, in `--auto`, it has no stored start.
  - Done when the F-19 test passes, and fails in its "finishes" case alone when `endPool` ends the pool on every
    call.
- [x] 11. **Repair F-23 and F-24.**
  - F-23: `parseOptions` drops leading zeros from `--games` codes (`048` is game 48), so a padded code restores its
    stored game, and its key and recording file are those of the plain code.
  - F-24: a table-driven unit test calls `restorable` for every row of the restore rules: manual codes, `--auto`
    collecting games wherever their start is, both window bounds inclusive and just outside, terminal games with no
    stored start, and scheduled or excluded games.
  - Done when `tests/options.test.ts` and `tests/db-rows.test.ts` pass with the new cases.

## Files / areas

- `backend/src/db/schema.ts`, `backend/drizzle/0002_*.sql` plus meta (generated)
- `backend/src/db/rows.ts`, `backend/src/db/writer.ts`, new `backend/src/db/restore.ts`
- `backend/src/live.ts` (Poller: `onLifecycle`, `lifecycle`, `restore`)
- `backend/src/index.ts` (startup restore, writer wiring, loader)
- `backend/src/routes/events.ts` (`prepare` hook)
- `tests/db-rows.test.ts`, `tests/poller-lifecycle.test.ts`, `tests/database.test.ts`
- `README.md`, `AGENTS.md`

## Data / contracts

- **New `live.games` columns.** The writer always fills them; the defaults only cover rows from earlier runs.

  | Column | Type | Meaning |
  |---|---|---|
  | `collection` | text not null, default `scheduled` | `CollectionState` from the poller |
  | `opened_at` | timestamptz null | when polling opened in the run that opened it |
  | `final_since` | timestamptz null | when the final phase was first seen; the correction window ends 10 min later |
  | `schedule` | json null | `GameSchedule` as held in `GameState.schedule` (json keeps its field order) |
  | `data_endpoints` | text[] not null, default `{}` | the endpoints with data, in `endpoints` order |

- **Restore rules.**

  | Stored state | Restored as |
  |---|---|
  | `collecting` | Full data; polls on the first tick; correction window from `final_since` |
  | `finished`, `expired` | Listing from the `games` row; rows read on the first stream request |
  | `scheduled`, `excluded`, no row | Fresh store, as today |

- **Restored `GameState`.**
  - `mode: "live"`, `revision: 1`, `halted: false`.
  - `sourceTime` is `games.updated_at` (ISO).
  - `phase` is the stored `phase`.
  - `sources` are fresh `emptySource()` values. Source health is debug-only and fills on the first poll.
- **Restored data.** A header exists only when `header` is in `data_endpoints`; the same goes for every other
  endpoint. Quarter keys come back in feed order (`Quarter1` to `Quarter4`, then `Extra1` and on).
- **Stream contract unchanged.** The snapshot is a `GameState`; `end` is `{reason:"final"}` or
  `{reason:"expired"}`. The new error is `503 {"error":"Game unavailable"}` on the event route only.
- **Writer.**
  - The first write of a game in a process still replaces its rows. A restored collecting game's data equals its
    stored rows, so that replace is idempotent.
  - Unread terminal games are never written.

## Testing

- These are unit tests (`tests/db-rows.test.ts`, `tests/poller-lifecycle.test.ts`) and database tests
  (`tests/database.test.ts`, which needs `LOCAL_DB_URL` on localhost and skips without it). Each step runs its own
  files. The final gate is `npm run typecheck`, `npm run lint`, `npm run build`, then `npm test` once. No Verify
  command is configured.
- The database tests drop and recreate `live`. Afterwards the user runs `npm run db:migrate` (`DB_TARGET=local`)
  before a local `--live` run.
- No browser test is added: the page's handling of a stream ending in `final` is already covered.

## Notes for the AI

- **Independent review is selected:** the migration and stored-data integrity count as sensitive. After Verify,
  show the exact checkpoint candidate, get commit approval, and run the fresh-subagent review as in 32 and 33.
- **Never run anything against `DB_URL` (Neon).** Never read, print, or commit `backend/.env`.
- **Writing the lifecycle.** The `onLifecycle` hook calls `writer.update` only. It doesn't broadcast, so stream
  windows behave exactly as today. In particular, a release must not end streams.
- **A narrow gap.** If a process stops after a burst that brought the final phase but before the next tick wrote
  `final_since`, the restored game starts a full correction window. This is accepted and documented.
- **Restore set before the first schedule read.** In `--auto`, restored games are already listed when the first
  schedule read runs. Discovery then applies its normal rules: a restored game missing from the schedule leaves the
  list like any other.
- **Shared persisted data.** All SQL is parameterized, with identifiers taken from constants; log messages pass
  through `redact`. A stored `schedule` that fails a shape check means "not restorable": log it, and the game
  starts fresh.


<!-- blueprint:completion {"schemaVersion":2,"specBytes":17741,"specSha256":"bf31ce3a2bbe43f6514c7ed82f88b8766079e40be485555d1ac348f5592a35ec","branch":"refs/heads/feature/restart-recovery-and-finished-games","head":"d86dd18620b73853bfb1daa9ced8831890c4d019","baseRef":"refs/heads/main","baseCommit":"1875319e7dde229aaaf60a15ae504d96a827d6f2","sourceTree":"778c6fa1f7143ba78e4221a6f71a62d176bc766f","landing":"local-merge","absentOptional":[]} -->

## Findings

### 34/F-19 [P3] closed - A stop during the startup restore exits 1 with "Called end on pool more than once"

**File:** backend/src/index.ts:294
**Found:** 2026-11-24 by /audit independent (scope: current; lens: quality)
**Why it matters:** Before this delta nothing awaited between `database = await openDatabase(...)` and the
`if (stopping) await database?.pool.end()` at `:304`, so a SIGINT/SIGTERM during startup could never end the pool twice.
`restoreGames` now awaits up to three read transactions (`:295`) after `database` is set. A stop in that window runs
`shutdown`, which ends the pool (`:280`). Then either the next `pool.connect()` fails and the restore `catch` calls
`pool.end()` again (`:296`), or the restore finishes and `:304` calls it again. pg-pool rejects a second `end()`
("Called end on pool more than once", node_modules/pg-pool/index.js:490), so the top-level await rejects. The process
exits 1 with that stack trace instead of stopping cleanly. A deploy's SIGTERM can land during a slow Neon restore. No data
is affected: nothing has polled or written yet.
**Suggested fix:** Make the two startup `pool.end()` calls tolerate an already-ending pool, as `openDatabase` already
does (`.catch(() => {})`). In the restore `catch`, rethrow only when `!stopping`. Nothing current is lost.
**Resolution:** fixed in feature 34 step 8 - `index.ts` closes the pool only through `endPool`, which ends it at most once (shutdown, a failed restore, and a stop during startup share it), and a restore that fails while stopping is the stop, not `Database restore failed`. The new database test stops a run whose restore waits on a lock on `live.games`, once letting the restore finish and once terminating its query; both exit 0 with none of those messages. With the old code the test fails with `Called end on pool more than once`.
Closed 2026-11-24 by /audit independent (re-review of 175049b): `backend/src/index.ts:271-272` memoizes the one `pool.end()` in `poolEnded`, and shutdown (`:283`), the restore `catch` (`:301`), and the startup stop (`:309`) all go through `endPool`; the `catch` returns without `Database restore failed` when `stopping` (`:300`). Both orders are safe by inspection, and the database test passed in this pass. The repair introduced no new defect. The test's "finishes" variant does not actually reach the restore-succeeds order; that gap is F-21.

### 34/F-20 [P3] closed - The "not restored; starting fresh" startup path has no test

**File:** backend/src/index.ts:229
**Found:** 2026-11-24 by /audit independent (scope: current; lens: tests)
**Why it matters:** The spec's error rule says a stored row that can't be restored is logged and its game starts fresh.
`restoreGames` has two branches for this: a games row `storedGame` refuses (`:231-235`) and a collecting game whose rows
`dataFromRows` refuses (`:245-251`, `continue`). Only `storedGame` throwing is unit-tested (tests/db-rows.test.ts). No
test runs either branch in `index.ts`: that the run keeps starting, logs `<key> not restored: <reason>; starting fresh`,
leaves the game out of the restored count, and polls it as a fresh game. The `, correction window ends <ISO>` form of
the restore line is also never asserted. A regression here, such as a `continue` turning into a `throw` that stops the run,
would go unnoticed.
**Suggested fix:** Add one `tests/database.test.ts` case. Seed a collecting game, then corrupt it in SQL: set
`play_by_play_ended = null` while `data_endpoints` still lists `playbyplay`, or store a bad `schedule`. Start
`--live --games`, and assert the "not restored" line, `Database: restored 0 games`, and that the game is still listed and
polled as a fresh game. Optionally seed a game with `final_since` to assert the correction-window line. Nothing current is lost.
**Resolution:** fixed in feature 34 step 9 - a new database test seeds a collecting game in its correction window, one with a `schedule` this service never writes, and one whose play-by-play status is missing. The run logs `restored: collecting, correction window ends <ISO>` for the first and `not restored: <reason>; starting fresh` for the other two. It counts only the first, and lists and polls the other two as fresh games.
Closed 2026-11-24 by /audit independent (re-review of 175049b): the test `stored games that cannot be restored are logged and start fresh; ...` (tests/database.test.ts) reaches both branches. Game 49's bad `schedule` fails `storedGame` in the candidates loop (`backend/src/index.ts:231-235`), and game 50's null `play_by_play_ended` fails `dataFromRows` (`:246-251`). It asserts both log lines, the exact correction-window ISO line, `Database: restored 1 game (1 collecting, ...)`, and both games listed with no header and polled. It passed in this pass.

### 34/F-21 [P3] closed - The F-19 test's "finishes" variant never reaches the restore-succeeds-after-stop order

**File:** tests/database.test.ts:922
**Found:** 2026-11-24 by /audit independent (scope: current; lens: tests)
**Why it matters:** Spec step 8 asks for both orders: the restore finishing after the stop, and its query failing after
the stop. The test seeds game 48 as `collecting`, so `restoreGames` makes a second read (`readGameRows`) after
`readStoredGames`. In the "finishes" variant the lock is released after `shutdown` has called `pool.end()`, so the first
read completes but the second `pool.connect()` is rejected ("Cannot use a pool after calling end on the pool",
node_modules/pg-pool/index.js:191-193). That lands in the restore `catch`, the same path as the "fails" variant.
`restoreGames` resolving after a stop, followed by `if (stopping) await endPool()` (`backend/src/index.ts:309`), is never
run. The code is correct by inspection (`poolEnded ??=`), but a regression in that branch would go unnoticed.
**Suggested fix:** In the "finishes" variant, seed the game as `finished` (only the `games` read runs), or add a third
case with one, so the restore resolves after the stop. Nothing current is lost.
**Resolution:** fixed in feature 34 step 10 - the F-19 test's "finishes" case seeds a `finished` game, so the restore makes only the `games` read and completes after the stop, which runs the startup `endPool` after a successful restore. The "fails" case keeps a `collecting` game. With `endPool` ending the pool on every call, the test fails in its "finishes" case with `Called end on pool more than once`.
Closed 2026-11-24 by /audit independent (re-review of 63f319d): `tests/database.test.ts:926-929` now seeds game 48 as `finished` in the "finishes" case, so `restorable` returns no collecting game, `restoreGames` makes only the `readStoredGames` read (`backend/src/index.ts:229-239`, no `readGameRows`), and that read completes once the lock is released: pg-pool's `end()` waits for the checked-out client instead of failing its query. The restore resolves after the stop, then `if (stopping) await endPool()` (`:309`) runs against the memoized `poolEnded`, which is the branch F-21 said was never exercised. The "fails" case keeps the `collecting` seed and terminates the waiting backend. With an `endPool` that ends the pool on every call, the "finishes" case runs first in the loop and would reject at `:309` with `Called end on pool more than once`, so the regression is caught there (checked by inspection; product code was not mutated in this pass). The test passed in this pass's `npm test`. The repair touched only the test seed and introduced no new defect.

### 34/F-22 [P3] closed - The README says a stored finished game is collected again only if its rows are deleted

**File:** README.md:191
**Found:** 2026-11-24 by /audit independent (scope: current; lens: quality)
**Why it matters:** In `--auto`, `restorable` restores a stored `finished` or `expired` game only through its stored
`schedule.start` (`backend/src/db/restore.ts:213-214`). A game stored with no schedule is not restored. That can be a
manual-run game whose schedule read failed, or a game missing from the schedule. If discovery then lists it from the
current schedule, it starts fresh and is polled again. Its first write replaces the stored rows. The game is also
collected again when its stored row is unrestorable (documented separately). So the README's "A stored finished game is
collected again only if its rows are deleted" overstates the guarantee. The behavior matches the spec's window rule.
Only the summary sentence is wrong.
**Suggested fix:** Reword the sentence, for example: "A stored finished game is collected again only when it is not
restored: its rows were deleted, its row cannot be restored, or, in `--auto`, it has no stored start". Nothing current is
lost. Falling back to `opened_at` for the window would change the spec's rule and needs a user decision.
**Resolution:** fixed in feature 34 step 10 - README.md now says a stored finished game is collected again only when it is not restored: its rows were deleted, its row cannot be restored, or, in `--auto`, it has no stored start. The window rule is unchanged.
Closed 2026-11-24 by /audit independent (re-review of 63f319d): `README.md:191-193` now ties re-collection to "not restored" and names the three causes, which match `restorable` (`backend/src/db/restore.ts:208-215`: an `--auto` finished or expired game needs a stored `schedule.start` inside the window), `storedGame`/`dataFromRows` refusals, and missing rows. The code is unchanged in this repair, so it introduced no new defect. One further "not restored" cause, a zero-padded `--games` code, is a code defect rather than a docs gap and is tracked separately as F-23.

### 34/F-23 [P3] closed - A zero-padded `--games` code is never restored, so its stored finished game is collected again

**File:** backend/src/db/restore.ts:211
**Found:** 2026-11-24 by /audit independent (scope: current; lens: quality)
**Why it matters:** `--games` accepts 1 to 4 digits, so `--games 048` is valid (`backend/src/options.ts:158`) and its store key is
`E2026:048`. `readStoredGames` matches the row with `codes.map(Number)`, but `storedGame` sets `game` to `String(row.game)`
(`"48"`), and `restorable` then compares `codes.includes(game)` against the raw `"048"`. The stored row is dropped
silently: no `restored` or `not restored` line. The game starts fresh and is polled again, and because the writer stores
`Number(game)` its first write replaces the stored rows of game 48. This breaks the spec rule that each `--games` code
stored as `collecting`, `finished`, or `expired` is restored. Low impact: the re-collected data comes from the same
upstream, and users normally type `48`.
**Suggested fix:** Compare numerically in the manual branch (`codes.some((c) => Number(c) === Number(game))`) and build the
restored store under the run's own code, or normalize `--games` codes with `String(Number(g))` in `parseOptions`. Nothing
current is lost.
**Resolution:** fixed in feature 34 step 11 - `parseOptions` returns `--games` codes without leading zeros (`String(Number(g))`), so `--games 048` is game 48: same key, same stored rows, restored like `48`. New `tests/options.test.ts` case:  check, so `048` becomes `48` before it reaches the store key, `restorable`'s `codes.includes(game)` (`backend/src/db/restore.ts:211`), `readStoredGames`, and the recording file name. Playback `--games` codes pass through the same line and stay valid. The new `tests/options.test.ts` case passed in this pass. The repair introduced no new defect.
Closed 2026-11-24 by /audit independent (re-review of d86dd18): `backend/src/options.ts:183` maps every `--games` code through `String(Number(g))` after the `^d{1,4}# Findings

### 34/F-24 [P3] closed - `restorable`'s selection rules are tested only through two database cases

**File:** backend/src/db/restore.ts:208
**Found:** 2026-11-24 by /audit independent (scope: current; lens: tests)
**Why it matters:** `restorable` is the pure function behind the spec's restore-rules table, but no unit test calls it. The
database tests cover a manual run restoring listed codes and `--auto` keeping a finished game started 2 h ago while
dropping one started 13 h ago. These branches are never run: an `--auto` collecting game restored wherever its start is
(`:212`), the window's upper bound (`now + 24 h`), a finished or expired game with no stored schedule left out in `--auto`
(`:213`, the case F-22 documents), and a manual run leaving out a stored game whose code was not listed. A regression in
any of them would change which stored games are polled or overwritten after a restart, and no test would catch it.
**Suggested fix:** Add one table-driven unit test in `tests/db-rows.test.ts` that calls `restorable` with hand-built
`StoredGame` values for each row of the spec's restore-rules table, for both modes and both window bounds. Nothing
current is lost.
**Resolution:** fixed in feature 34 step 11 - a table-driven unit test in `tests/db-rows.test.ts` calls `restorable` with hand-built `StoredGame` values. It covers `--auto` collecting games (an old start and no start), both window bounds (inclusive, and 0.01 h outside), a terminal game with no stored start, scheduled and excluded games, and manual runs with and without matching codes.
Closed 2026-11-24 by /audit independent (re-review of d86dd18): `tests/db-rows.test.ts:156-185` builds nine `StoredGame` values and asserts `restorable` for `--auto` (`1`, `2`, `3`, `5` kept; `4`, `6`, `7`, `8`, `9` dropped, so both window bounds are inclusive and 0.01 h outside is excluded, and a terminal game with no start is dropped) and for manual runs (codes `4`, `7`, `8`, `9`, `2` give `2`, `4`, `7`, so scheduled and excluded stored games are never restored and start is ignored; an unlisted code gives nothing). Each row matches `restorable` at `backend/src/db/restore.ts:208-216`. The test passed in this pass. Test-only repair, no new defect.

## Independent review

**Status:** passed
**Target commit:** d86dd18620b73853bfb1daa9ced8831890c4d019
**Base commit:** 1875319e7dde229aaaf60a15ae504d96a827d6f2
**Base ref:** refs/heads/main
**Spec hash:** bf31ce3a2bbe43f6514c7ed82f88b8766079e40be485555d1ac348f5592a35ec
**Prepared by:** claude
**Builder model:** claude-opus-5-5
**Requested reviewer:** claude
**Requested model:** claude-sonnet-5-5
**Requested execution:** automatic
**Requested at:** 2026-11-24T13:18:45.111Z
**Workflow:** regular
**Check required:** no
**Reviewer adapter:** claude
**Reviewer model:** claude-sonnet-5-5
**Reviewer context:** fresh subagent
**Actual execution:** automatic
**Reviewed at:** 2026-11-24T14:05:00.000Z
**Scope:** current
**Lenses:** quality, security, performance, tests
**Verdict:** passed
**Check result:** not-required

### Commands

- `git rev-parse HEAD`, `git merge-base refs/heads/main HEAD`, SHA-256 of `blueprint/context/current-feature.md`, `git status --short`: pass (HEAD equals target, merge base equals base, spec hash matches, only review.md and findings.md differ)
- `npm run typecheck`: pass
- `npm run lint`: pass (exit 0; only existing React Compiler warnings in untouched frontend files)
- `npm run build`: pass
- `npm test`: pass (378 tests, 0 failed, 0 skipped, so the database tests ran against `LOCAL_DB_URL`)

### Evidence

- Reviewed the full `1875319..d86dd18` delta: migration `0002` (five `ADD COLUMN` statements only), `db/restore.ts`, `db/rows.ts`, `db/schema.ts`, `db/writer.ts`, `live.ts`, `index.ts`, `routes/events.ts`, and the new and changed tests.
- F-23: `backend/src/options.ts:183` normalizes `--games` codes with `String(Number(g))` after the digit check; `tests/options.test.ts` covers `048,0007,50`. The repair holds.
- F-24: `tests/db-rows.test.ts:156-185` table-tests `restorable` for every restore-rules row, including both window bounds and the no-start and scheduled/excluded cases; each expectation matches `backend/src/db/restore.ts:208-216`. The repair holds.
- Shared persisted data is read with parameterized SQL and identifiers from constants; error text goes through `redact`; a stored row that cannot be restored starts fresh; the unread-terminal-game guard keeps restored listings away from the writer.
- No secrets or connection strings were read or recorded; nothing was run against `DB_URL`.

### Findings

- F-23 [P3] closed
- F-24 [P3] closed
- No new findings. F-10 [P3] and F-18 [P3] remain open and F-04 [P3] fixed / F-05 [P3] unverified are unchanged; none are in this delta's blocking set.

### Remaining risk

- Check was not required and was not run; the browser flow for a restored finished game was not exercised beyond the database stream tests.
- The documented narrow gap (a stop between a burst that brought the final and the next tick's `final_since` write) restarts a full correction window; accepted in the spec.
- Reviewer adapter, model, and fresh-context identity are declared metadata, not proof.
