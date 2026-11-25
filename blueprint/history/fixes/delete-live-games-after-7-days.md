# Fix: Delete live games after 7 days

**Type:** Fix
**Status:** verified
**Branch:** fix/delete-live-games-after-7-days

## The problem

Nothing ever removes a collected game from the database. The `live` tables grow for the whole season (and past it) on
Neon's free storage. The data is only needed for a short time: it covers finished games until the main JMP project's
daily 6 am v2/v3 stats refresh, and those endpoints are unreliable, so a margin of a few days is wanted. The user chose
7 days.

## The fix

A game is removed **7 days after its scheduled start**:

- **Age** comes from `live.games.schedule.start`. When a row has no readable schedule (a `--games` code missing from
  the schedule, or a value this service never writes), its `updated_at` is used instead, so no game is kept forever.
- **What is removed:** the game's rows in all eight `live` tables, in one transaction per game. A game is either fully
  there or fully gone.
- **Never removed:**
  - a game whose `collection` is `collecting`;
  - a game this run holds in memory (listed or being collected), so a viewer never gets a 503 from rows deleted under
    it.
- **Who removes:** only the collector lease holder.
  - Each delete is fenced on the lease the same way the writer's writes are.
  - A run on standby removes nothing. So do playback and runs without a database.
- **When:**
  - at startup, after the lease is taken and before the restore, so a game removed then is not restored (a `--games`
    code older than 7 days starts fresh);
  - after a standby takeover, at the same point;
  - then once every 24 hours while the run holds the lease, on an `unref`'d timer that shutdown clears.
- **Logging:** one line when something is removed, `Database: removed N games older than 7 days`, and nothing when
  nothing is.
- **Failure handling:** a failed pass is logged (redacted, like other database errors) and retried at the next pass. It
  never stops the run.
- 7 days is a constant, not an option.

**Must not break:**

- restart restore;
- the writer's replace-on-first-write;
- lease takeover;
- shutdown ordering (writer close, then lease release, then pool end);
- the rule that viewers never read the database for collected games.

## Build steps

- [x] 1. **Choosing what to remove.** A pure `expiredGames(rows, now, held)` in `backend/src/db/` gets each games row's
  season, game, collection, schedule and `updated_at`. It returns the games whose age is 7 days or more, using the age
  rule above and skipping `collecting` and held keys.
  - Unit tests cover:
    - a game just under and just over 7 days;
    - the `updated_at` fallback for a missing or bad schedule;
    - `collecting` kept;
    - a held key kept;
    - other seasons included.
  - **Done when:** the new tests pass with `node --import tsx --test` on that file.
- [x] 2. **Removing them, fenced.** A `pruneGames(pool, holder, held, now)` reads the games rows (all seasons). For each
  expired game it opens one transaction: check the lease with `for share` like the writer, delete the game from every
  table in `TABLES`, then commit. It returns the number removed. A lost lease stops the pass and is reported like a
  writer's lost lease.
  - Database tests in `tests/database.test.ts` (on `TEST_DB_URL`, skipped without it) cover:
    - old games removed from all eight tables;
    - recent, collecting and held games kept;
    - a run without the lease removes nothing.
  - **Done when:** those tests pass against the test database.
- [x] 3. **Wired into the run** (`backend/src/index.ts`):
  - a pass before `restoreGames` at startup and after a standby takeover;
  - a 24 h timer while the lease is held, cleared on shutdown and on a lost lease;
  - the log line;
  - an error is logged and never fatal.
  - README and AGENTS.md database notes say games are kept 7 days after their start.
  - **Done when:** typecheck and build pass, the existing restore/lease/http tests still pass, and a local
    `npm run dev -- --live --auto …` start against the local database prints the removal line for a game older than 7
    days (or no line when there is none).

- [x] 4. **Review repairs (F-19, F-20).**
  - F-19: `pruneGames` takes a `stopped` check, asked before each game. Shutdown waits for the pass before releasing the
    lease. An error during a stop is not reported, so a SIGTERM during a pass no longer logs a lost lease or exits 1.
  - F-20: the database tests cover:
    - all eight tables;
    - a game switched back to `collecting` between the read and the delete;
    - the lease taken over mid-pass;
    - a stop request;
    - a server stopped during a pass (exits 0, lease released). This test fails on the previous code with the F-19 log
      line.
  - **Done when:** the removal and restore database tests pass, and typecheck and build pass.

## Verify

- `npm run typecheck`, `npm run build`, the new unit tests, and `tests/database.test.ts` with `TEST_DB_URL`.
- Run only the tests related to the change. The full `npm test` once at the end only if a shared path changed.
- After deploy, Render's startup log shows either the removal line or nothing, and on Neon
  `select count(*) from live.games` no longer holds games that started more than 7 days ago.


<!-- blueprint:completion {"schemaVersion":2,"specBytes":5247,"specSha256":"10aa38d08d6d893fd973a45391359a71faf09d2963acc875264947cf256ca89c","branch":"refs/heads/fix/delete-live-games-after-7-days","head":"f3f1329d6d75e694a105a3618513be81e51c0ab9","baseRef":"refs/heads/main","baseCommit":"0f5eff4d097170b113d7cc5bd8c0a14c4068ac69","sourceTree":"ec70950e48b0ff6bde39c3d338c28c1c082ad1a6","landing":"local-merge","absentOptional":[]} -->

## Findings

### delete-live-games-after-7-days/F-19 [P2] closed - A graceful stop during a multi-game removal pass reports a lost lease and exits 1

**File:** backend/src/index.ts:366
**Found:** 2026-11-25 by /audit independent (scope: current; lens: quality)
**Why it matters:** `shutdown` releases the lease (`:366`, `await releaseLease()`) before it waits for the removal pass
(`:367`, `await pruning`), and the same order is used for a stop during startup (`:426-427`). `pruneGames` keeps looping
over the remaining expired games (`backend/src/db/prune.ts:48`, no stop check): the transaction in progress holds the lease
row `for share`, so the release's `delete` waits for it, but the next game's transaction then finds no lease row and throws
`PruneLeaseLost`. The catch at `:336` calls `loseLease` without checking `stopping`, so a normal SIGTERM (a Render
redeploy, or Ctrl+C during the first pass over a backlog) logs `Collector lease lost: ... exiting` and sets exit code 1.
No data is wrong (nothing is deleted without the lease), but the log and exit code are false, and the pass also keeps
running through every remaining game after the stop instead of ending at once.
**Suggested fix:** Stop the pass on shutdown (pass a `() => stopping` check or an `AbortSignal` into `pruneGames` and break
the loop before the next game) and wait for `pruning` before `releaseLease()` in both places; or, at minimum, ignore
`PruneLeaseLost` in the catch when `stopping` is set. Nothing current is lost.
**Resolution:** fixed 2026-11-25 (spec step 4): `pruneGames` takes a `stopped` check asked before each game; shutdown waits for the pass before releasing the lease, and errors during a stop are not reported. Covered by "a stop during a removal pass ... exits 0 without a lost lease", which fails on the previous code. Closed 2026-11-25 by /audit independent (re-review of f3f1329): `pruneGames` checks `stopped()` before each game (`backend/src/db/prune.ts:56`); `shutdown` awaits `pruning` after `writer.close` and before `acquiring`/`releaseLease` (`backend/src/index.ts:367`), as does the stop-during-startup block (`:429`); `prunePass`'s catch returns while `stopping`, so no false lost lease or exit 1, and lease release stays holder-fenced. The stop test passed (exit 0, no lost-lease line, lease row gone, one game removed). No new defect introduced.

### delete-live-games-after-7-days/F-20 [P3] closed - The removal tests do not prove all eight tables, the collecting re-check, or a lease lost mid-pass

**File:** tests/database.test.ts:1435
**Found:** 2026-11-25 by /audit independent (scope: current; lens: tests)
**Why it matters:** The spec's build step 2 asks for "old games removed from all eight tables", but the test seeds and
checks only `games`, `plays`, and `quarter_scores` (the run test checks only `plays`). The in-transaction guard
`"collection" <> 'collecting'` (`backend/src/db/prune.ts:59`) and the stop-on-`PruneLeaseLost` after some games were
already removed are not exercised. The code loops `TABLES`, so the current behaviour is very likely right, but a later
change to the loop or the table list would not be caught.
**Suggested fix:** Seed one row per `TABLES` entry for the old games (for example from `rowsOf` of a recording, as other
tests do) and assert every table is empty for them; add a case where a row is switched to `collecting` between the read
and the delete (or call with a stale row set) and one where the lease is released after the first game. Nothing current
is lost.
**Resolution:** fixed 2026-11-25 (spec step 4): the removal tests seed games through the writer and check all eight tables, a game switched back to `collecting` after the read, a lease taken over mid-pass, and a stop request. Closed 2026-11-25 by /audit independent (re-review of f3f1329): `tests/database.test.ts` seeds through the writer, asserts every game has rows in all `TABLES` before the pass and that removed games have none in any table (kept games unchanged), and covers the in-transaction `collecting` re-check, a takeover after the first game (`PruneLeaseLost`, one game left), a stop request, and a server stopped mid-pass; all 40 database tests passed against `TEST_DB_URL` with none skipped.

## Independent review

**Status:** passed
**Target commit:** f3f1329d6d75e694a105a3618513be81e51c0ab9
**Base commit:** 0f5eff4d097170b113d7cc5bd8c0a14c4068ac69
**Base ref:** main
**Spec hash:** 10aa38d08d6d893fd973a45391359a71faf09d2963acc875264947cf256ca89c
**Prepared by:** claude
**Builder model:** claude-opus-5-5
**Requested reviewer:** claude
**Requested model:** claude-opus-5-5
**Requested execution:** automatic
**Requested at:** 2026-11-25T20:38:17Z
**Workflow:** regular
**Check required:** no
**Reviewer adapter:** claude
**Reviewer model:** claude-opus-5-5
**Reviewer context:** fresh subagent
**Actual execution:** automatic
**Reviewed at:** 2026-11-25T20:42:30Z
**Scope:** current
**Lenses:** quality, security, performance, tests
**Verdict:** passed
**Check result:** not-required

### Commands

- `npm run typecheck`: pass
- `node --import tsx --test tests/db-prune.test.ts`: pass (3/3)
- `node --import tsx --test tests/database.test.ts`: pass (40/40 against TEST_DB_URL, none skipped, including the four removal tests)

### Evidence

- Freshness: HEAD = target, `git merge-base main HEAD` = base, spec SHA-256 matches, only findings.md and review.md differ; spec is tracked (no snapshot).
- Reviewed the full `0f5eff4..f3f1329` diff: `backend/src/db/prune.ts`, `backend/src/index.ts`, `tests/db-prune.test.ts`, `tests/database.test.ts`, README, AGENTS.md, spec.
- Deletion scope: every table in `TABLES` is keyed by (season, game); identifiers come from the constant, values are parameters; only the `live` schema is touched.
- Kept games: `collecting` filtered on read and re-checked inside the delete transaction; in-memory keys (`stores`) passed as `held` on the 24 h timer; the startup/takeover pass runs before restore with nothing held, as specified.
- Atomicity and fencing: one transaction per game, lease checked `for share` like the writer; a failed transaction's client is discarded (rollback); lease renewal starts before the startup pass; release stays holder-fenced.
- Shutdown: writer close, then wait for the pass (which stops before the next game), then acquire, lease release, pool end; startup stop path mirrors it.

### Findings

- F-19 closed (repair confirmed)
- F-20 closed (repair confirmed)
- No new findings

### Remaining risk

- The 24 h timer pass and its `held` set built from `stores` are not exercised by any test (only the startup pass with nothing held and `pruneGames` with an explicit `held` set are).
- The timer's `held` set is a snapshot taken when the pass starts; a game listed by `--auto` during the pass whose stored row is already 7+ days old and not collecting (for example a postponed game) could lose its rows. Unverified and very unlikely.
- `npm run build` and the full `npm test` were not run in this review; the post-deploy Render/Neon check in the spec's Verify section remains for after deploy.
