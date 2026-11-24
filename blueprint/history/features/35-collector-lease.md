# Feature: Collector lease

**From build-plan:** feature 35
**Build attempt:** 1
**Branch:** feature/collector-lease
**Status:** verified

## Goal

Only one instance polls and writes per database. A `--live` run with a database must hold a one-row lease in the `live`
schema before it restores games, polls upstream, or writes.

A second instance waits on standby instead of polling. That covers a Render deploy overlapping the old instance, or a
local run pointed at the hosted database. The standby instance still answers `/healthz`, so the platform can switch
traffic to it. It takes over when the holder releases the lease on shutdown, or when the lease expires because the
holder died.

An instance that finds it has lost the lease stops polling and writing at once, then exits with code 1 (user decision,
2026-11-24). Runs without a database, and playback, are unchanged.

## In scope

- **Lease table.** A new `live.collector_lease` table with at most one row (`id = 1`), added in a generated, reviewed
  migration `0003`. Each process gets its own holder id. Every lease time uses the database clock (`now()`), so clock
  skew between instances doesn't matter.
- **Acquire.** At startup, after the migration check, a `--live` run with a database takes the lease in one atomic
  statement. It succeeds when there's no row, when the row has expired, or when the row is already its own.
  - **Acquired:** startup goes on exactly as today (restore, listen, poll), and the lease is renewed every 10 s.
  - **Held by another instance:** the run starts on standby, described next.
- **Standby.** The server listens and answers `/healthz`.
  - `/api/status` reports `collection.state: "standby"` and lists no games. The event route answers 404 for every game,
    as it does for unknown games.
  - Nothing is restored, polled, read on first view, or written.
  - It retries the lease every 5 s. Once it has the lease it restores from the database (feature 34's rules), lists the
    games, starts polling, and pushes the new status and game list. Restoring only after taking the lease means it reads
    what the old holder wrote last.
- **Renewal.** Every 10 s the holder extends the lease to 30 s from the database's current time. It counts as lost when:
  - the renewal updates no row, because another instance took the lease; or
  - no renewal has succeeded within 30 s of when the last successful one was sent (the database was unreachable for
    that long), since another instance may take over then.

  A renewal that errors before that deadline is logged, redacted, and retried on the next 10 s tick.
- **Fenced writes.** Each writer transaction first checks, inside the transaction, that this instance still holds an
  unexpired lease, using a `for share` lock on the lease row. While the write runs, no takeover can change the row.
  - If the check fails, the transaction rolls back and nothing is committed.
  - The writer reports that as a lost lease.
- **Lease lost.** The instance stops polling at once and commits no further writes: no retries and no last attempt on
  close. It logs `Collector lease lost: <reason>; polling stopped, exiting`, doesn't release the lease (it isn't its
  own), closes the pool, and exits with code 1. On Render the platform restarts it, and the new process starts on
  standby.
- **Release.** On shutdown the holder deletes its own lease row (only when it's still its own), after the writer's last
  attempts and before the pool closes, so a standby instance takes over within 5 s. A standby or never-started instance
  releases nothing.
- **Page.** `ServiceStatus.collection.state` gains `"standby"`. The page shows the panel `Another instance is
  collecting. This one takes over when it stops.` while there are no games. The debug Source health tab shows the state
  as it already does.
- **Log lines.**
  - `Collector lease: acquired (<holder>); renewed every 10 s, expires 30 s after the last renewal`
  - `Collector lease: held by <other holder> until <ISO>; standby, retrying every 5 s`
  - `<time> Collector lease: acquired after standby; restoring and starting collection`
  - `<time> Collector lease: released`
  - the lost line above, and redacted error lines for failed acquire or renew attempts
- **Docs.** The README Database and "Running on a host" sections, and the `AGENTS.md` Commands database line.

## Out of scope

- Render configuration, the shutdown delay, and `/healthz` wiring (28).
- Preempting the holder, or more than one collector per database.
- Returning to standby in the same process after losing the lease (the user chose exit).
- Leases for runs without a database, and for playback.
- Running migrations against Neon (the user's step).
- A page control or flag to force a takeover.

## Build loop

- `workflow.stepReview: feature`: build every step, then present one review packet.
- `workflow.checkpointCommits: disabled`: no step commits. The independent review needs one approved checkpoint
  commit; see Notes.
- After each step, run the narrowest relevant test file, not the full suite.

## Build steps

- [x] 1. **Lease table and module.**
  - In `backend/src/db/schema.ts`, add `collectorLease = live.table("collector_lease", …)`:
    - `id integer primary key`, with a check constraint `id = 1`
    - `holder text not null`
    - `acquired_at timestamptz not null`
    - `expires_at timestamptz not null`
  - Run `npm run db:generate` and review `0003_*.sql`. It must be only the `CREATE TABLE "live"."collector_lease"`
    statement and its constraint.
  - Add `backend/src/db/lease.ts` with `createLease(pool, { holder, ttlMs = 30_000, renewMs = 10_000, log, redact,
    now })`. It provides:
    - `acquire(): Promise<{ held: true } | { held: false; holder: string; expiresAt: string }>`
    - `start(onLost)`: begins renewal
    - `release()`
    - `stop()`: stops renewal without releasing
    - `holder`

    All SQL is parameterized. The TTL is passed as a parameter (`now() + $n * interval '1 millisecond'`).
  - Done when new database tests in `tests/database.test.ts` pass, using short timings:
    - a free lease is acquired;
    - a held lease is refused, naming its holder and expiry;
    - an expired lease is taken over;
    - renewal extends `expires_at`;
    - changing `holder` in SQL reports a loss on the next renewal;
    - a pool whose queries fail reports a loss once the TTL has passed since the last successful renewal, not before;
    - `release` deletes only its own row;
    - the migration test still finds only the `live` schema.
- [x] 2. **Fenced writer.**
  - `createWriter` takes `fence?: { holder: string; onLost: (reason: string) => void }`. With a fence, each transaction
    first runs the `for share` lease check; a failed check rolls back and calls `onLost` once.
  - `close({ lastAttempt })`: after a loss, close skips the last attempts.
  - Done when database tests pass:
    - with the holder changed in SQL, an update commits nothing and reports the loss;
    - a takeover statement started during a write waits until the write commits;
    - existing writer tests still pass without a fence.
- [x] 3. **Server: acquire, standby, takeover, release, loss.**
  - `backend/src/index.ts` acquires before the restore.
    - **On the fast path,** startup is as today plus the acquired line.
    - **On standby,** the server listens with no games, and `collection.state` is `"standby"`. It retries every 5 s.
      After acquiring, it restores, makes the games visible, pushes the game list and status, and starts the poller
      with the same banner lines as a normal start.
  - Shutdown order: stop the poller, close the writer (last attempts only while the lease is held), release the
    lease, end the pool.
  - On a loss: abort the poller, stop renewing, close the writer without last attempts, end the pool, exit with code 1.
  - `shared/model.ts`: `collection.state` becomes `'running'|'halted'|'standby'`.
  - Done when the server tests in step 5 pass.
- [x] 4. **Page standby message.**
  - `frontend/src/lib/status.ts` `serviceMessage` returns the standby panel (no alert) when `collection.state` is
    `"standby"`.
  - Done when a new case in the existing status unit test file passes and `npm run lint` shows no new errors.
- [x] 5. **End-to-end lease tests** (`tests/database.test.ts`, local database, mock upstream with
  `MOCK_UPSTREAM_TRACE=1`). Done when these pass:
  - With the lease held by a row inserted by the test (another holder, expiring in 60 s), a `--live --games` run
    starts on standby:
    - `/healthz` answers 200;
    - `/api/status` shows `standby` and `/api/games` is empty;
    - no upstream game request and no write happen in 6 s.
  - After the test deletes the row, the same run acquires within about 5 s, logs the takeover line, lists the game,
    polls it, and writes it.
  - Run A holds the lease and run B waits on standby. A graceful stop of A releases the row, and B takes over within
    about 5 s.
  - A row that expired (`expires_at` in the past) is taken over at startup with no standby.
  - With the test changing `holder` while a run collects, the run logs the lost line within about 10 s, exits with
    code 1, and its game's `updated_at` doesn't move after the loss.
  - A graceful stop of a holder leaves no lease row.
- [x] 6. **Docs.**
  - The README Database section covers the lease: table, timings, standby, takeover, loss and exit, and release. The
    "Running on a host" section says overlapping deploys are safe once the lease exists.
  - The `AGENTS.md` Commands database line gets the same in short, noting migration `0003`.
  - Done when the docs match the behavior and `npm run typecheck`, `npm run lint` and `npm run build` pass.
- [x] 7. **Repair F-25, F-26 and F-27.**
  - F-25: renewal starts as soon as the lease is acquired, before the startup or takeover restore.
  - F-26: a lease taken counts as held at once. A stop waits for an acquire in progress, then releases it, and a failed
    startup restore releases before stopping. Startup and shutdown share one release and one pool end.
  - F-27: `release()` marks the lease as releasing, so a renewal still in flight that finds no row is not a loss.
  - Done when database tests pass:
    - a renewal delayed past the release causes no loss, and fails without the guard;
    - a restore blocked for more than 10 s keeps the lease renewed;
    - a stop during a blocked startup acquire exits 0 and leaves no lease row;
    - a failed startup restore leaves no lease row.

## Files / areas

- `backend/src/db/schema.ts`, `backend/drizzle/0003_*.sql` plus meta (generated)
- new `backend/src/db/lease.ts`, `backend/src/db/writer.ts`
- `backend/src/index.ts`
- `shared/model.ts`
- `frontend/src/lib/status.ts`
- `tests/database.test.ts`, the existing status unit test file
- `README.md`, `AGENTS.md`

## Data / contracts

- **`live.collector_lease`:**

  | Column | Type | Meaning |
  |---|---|---|
  | `id` | integer primary key, check `id = 1` | the single row |
  | `holder` | text not null | `<hostname>:<pid>:<8 random hex>`, generated once per process |
  | `acquired_at` | timestamptz not null | database time the current holder took it |
  | `expires_at` | timestamptz not null | database time plus 30 s at the last acquire or renewal |

- **Acquire statement:** `insert … values (1, $holder, now(), now() + ttl) on conflict (id) do update set holder,
  acquired_at, expires_at where collector_lease.expires_at <= now() or collector_lease.holder = $holder returning
  holder`. When no row comes back, the lease is held: read `holder` and `expires_at` for the log.
- **Renew:** `update … set expires_at = now() + ttl where id = 1 and holder = $holder`. Zero rows means lost.
- **Fence:** `select 1 from "live"."collector_lease" where id = 1 and holder = $holder and expires_at > now() for share`,
  the first statement after `begin`.
- **Release:** `delete from "live"."collector_lease" where id = 1 and holder = $holder`.
- **Timings:** TTL 30 s, renewal every 10 s, standby retry every 5 s. These are constants; tests pass shorter values
  to `createLease`.
- **Status:** `ServiceStatus.collection.state` is `'running'|'halted'|'standby'`. On standby, `collecting` and `excluded`
  are empty and `schedule` stays `loading`, because nothing reads it.
- **Exit codes:** a lost lease exits 1. A graceful stop exits 0, as today.

## Testing

- These are database tests (`tests/database.test.ts`, which needs `LOCAL_DB_URL` on localhost and skips without it) plus
  the status unit test. Each step runs its own files. The final gate is `npm run typecheck`, `npm run lint`,
  `npm run build`, then `npm test` once. No Verify command is configured.
- The existing database tests each drop and recreate `live`, so a lease left by a killed test server never carries
  over to the next test.
- The database tests drop `live`; the user runs `npm run db:migrate` (`DB_TARGET=local`) afterwards.

## Notes for the AI

- **Independent review is selected:** the migration, shared persisted data and the concurrency boundary all count as
  sensitive. After Verify, show the checkpoint candidate, get commit approval, and run the fresh-subagent review.
- **Never run anything against `DB_URL` (Neon).** Never read, print, or commit `backend/.env`. On Windows a test
  server stopped with `kill` gets no SIGTERM handler, so use `gracefulStop` (IPC) wherever a test needs the release.
- **Restore after acquiring.** The old holder writes until its release. Feature 34's writer replaces a game's rows on its
  first write, so restoring before taking the lease could overwrite newer rows with stale ones.
- **Keep standby simple.** Hide the games (the games getter and listings return nothing) until the restore is in place.
  Don't track viewers for games that aren't visible.
- **Redaction.** Every new log line that can contain a database error goes through `redact`. The holder id contains the
  hostname and pid only.


<!-- blueprint:completion {"schemaVersion":2,"specBytes":14190,"specSha256":"45dd68bfe1be4f63c8dd7a7758465f227780ce7aafa23a67a465c7b6d0246ed2","branch":"refs/heads/feature/collector-lease","head":"b7ca01cae8a8d4d5979f9d6ee579c2a79b7ee94f","baseRef":"refs/heads/main","baseCommit":"0098a51e4bd1d7f42232242b8a5bbb227ed7edb6","sourceTree":"c9695db08905fd2c71dfa8d862e446d9c61384a6","landing":"local-merge","absentOptional":[]} -->

## Findings

### 35/F-25 [P3] closed - The lease is not renewed between acquiring it and `lease.start`, while the restore runs

**File:** backend/src/index.ts:347
**Found:** 2026-11-24 by /audit independent (scope: current; lens: performance)
**Why it matters:** On the fast path `lease.acquire()` takes the lease, then `restoreGames` runs, and only afterwards `lease.start(loseLease)` begins the 10 s renewals (the standby takeover path does the same, in `waitForLease`). The restore reads the stored games and the rows of up to 12 collecting games with no renewal in progress. If those reads take longer than the 30 s TTL (a slow or distant database), the lease expires unnoticed and a standby instance can take it and restore too. Data stays safe, because every write is fenced and this instance's first renewal then reports the loss and exits 1, but both instances start from stale rows and the restarted one loses its startup.
**Suggested fix:** Call `lease.start(loseLease)` right after a successful acquire, before `restoreGames` (and in `waitForLease` before its restore). `loseLease` already tolerates running before the poller exists. Nothing current is lost.
**Resolution:** fixed in feature 35 step 7 - `lease.start(loseLease)` runs right after a successful acquire, before the restore, on both the startup and the standby-takeover paths. A new database test blocks the startup restore on a lock for 11.5 s and sees `expires_at` move forward. Closed 2026-11-24 by /audit independent (re-review of b7ca01c): `lease.start(loseLease)` now runs right after a successful acquire and before `restoreGames` on both the startup and standby-takeover paths (`backend/src/index.ts`), `loseLease` tolerates a missing poller, and the restore-blocked test saw `expires_at` advance. No new defect from the repair.

### 35/F-26 [P3] closed - A lease acquired during a stop, or before a failed startup restore, is never released

**File:** backend/src/index.ts:329
**Found:** 2026-11-24 by /audit independent (scope: current; lens: quality)
**Why it matters:** `shutdown` releases only when `leaseHeld` is already true. Three paths leave a lease row behind that nobody releases, so a standby instance waits out the 30 s TTL instead of taking over within 5 s: (1) SIGTERM during the startup `lease.acquire()`, which still inserts the row after `shutdown` ran, and `leaseHeld = true` is then set with nothing left to release it; (2) a startup restore failure, which calls `endPool()` and throws without `lease.release()` (`:342-345`); (3) the standby retry at `:379`, where `attempt.held` is true but `stopping` made it return before `leaseHeld` was set. On a hosted restart the new process only waits on standby up to 30 s, so the effect is a delayed takeover, not data loss.
**Suggested fix:** Set `leaseHeld = true` as soon as `acquire()` reports held (before any `stopping` check), release in the restore-failure and the `stopping` branches before `endPool()`, and let `shutdown`'s release see the flag. Nothing current is lost.
**Resolution:** fixed in feature 35 step 7 - `tryAcquire` marks the lease held as soon as `acquire` returns it. `shutdown` and the startup stop branch wait for an acquire in progress (`acquiring`), then share one memoized `releaseLease` before the one `endPool`, and a failed startup restore stops renewal and releases before ending the pool. New database tests: a stop during an acquire blocked on a lock exits 0, logs `Collector lease: released`, and leaves no row; a failed startup restore leaves no row. Closed 2026-11-24 by /audit independent (re-review of b7ca01c): `leaseHeld` is set inside `tryAcquire` before any `stopping` check; `shutdown` and the startup stop branch await `acquiring`, then share the memoized `releaseLease` and `endPool`; the restore-failure path releases before ending the pool. The stop-during-acquire and failed-restore tests passed. No new defect from the repair.

### 35/F-27 [P3] closed - A renewal still in flight when the holder releases can turn a graceful stop into a "lost" exit 1

**File:** backend/src/db/lease.ts:121
**Found:** 2026-11-24 by /audit independent (scope: current; lens: quality)
**Why it matters:** `stop()` only clears the interval; it does not wait for a renewal already sent. If that `update ... where holder = $1` reaches the database after `release()`'s `delete` (two pooled connections), it matches no row, so `renew` calls `lose("another instance holds it")`, which runs `loseLease`: it logs `Collector lease lost`, sets `process.exitCode = 1`, and exits non-zero after a normal SIGTERM. The lease is already released, so no data is affected. The window is one round trip, so it is rare, but a non-zero exit after a graceful stop can make a platform report a failed deploy.
**Suggested fix:** Have `release()` set a `releasing` flag (checked in `renew` before it calls `lose`) or await the in-flight renewal before the delete. Nothing current is lost.
**Resolution:** fixed in feature 35 step 7 - `release()` sets `releasing` before its delete, and `renew` ignores a zero-row result or an error while releasing. A new database test delays renewals by 400 ms, releases while one is in flight, and sees no loss; without the guard the test fails. Closed 2026-11-24 by /audit independent (re-review of b7ca01c): `releasing` is set before the delete and `renew` ignores a zero-row result or an error once it is set (`backend/src/db/lease.ts`); the delayed-renewal test passed. No new defect from the repair.

## Independent review

**Status:** passed
**Target commit:** b7ca01cae8a8d4d5979f9d6ee579c2a79b7ee94f
**Base commit:** 0098a51e4bd1d7f42232242b8a5bbb227ed7edb6
**Base ref:** refs/heads/main
**Spec hash:** 45dd68bfe1be4f63c8dd7a7758465f227780ce7aafa23a67a465c7b6d0246ed2
**Prepared by:** claude
**Builder model:** claude-opus-5-5
**Requested reviewer:** claude
**Requested model:** claude-sonnet-5-5
**Requested execution:** automatic
**Requested at:** 2026-11-24T15:23:52.024Z
**Workflow:** regular
**Check required:** no
**Reviewer adapter:** claude
**Reviewer model:** claude-sonnet-5-5
**Reviewer context:** fresh subagent
**Actual execution:** automatic
**Reviewed at:** 2026-11-24T15:45:00.000Z
**Scope:** current
**Lenses:** quality, security, performance, tests
**Verdict:** passed
**Check result:** not-required

### Commands

- `git rev-parse HEAD`, `git merge-base refs/heads/main HEAD`, `sha256sum blueprint/context/current-feature.md`, `git status --porcelain`: pass (HEAD, base and spec hash match; only review.md and findings.md differ)
- `npm run typecheck`: pass
- `npm run lint`: pass
- `npm run build`: pass
- `npm test`: pass (388 tests, 388 pass, 0 fail, 0 skipped, including the browser tests and the local-database lease tests)

### Evidence

- Reviewed the full `0098a51..b7ca01c` delta: `backend/src/db/lease.ts`, `backend/src/db/writer.ts`, `backend/src/db/schema.ts`, migration `0003`, `backend/src/index.ts`, `shared/model.ts`, `frontend/src/lib/status.ts`, `tests/database.test.ts`, `tests/status.test.ts`, README and AGENTS.md.
- Lease SQL: acquire is one atomic upsert guarded by expiry or same holder; renew and release are keyed on holder; all values are parameterized; the migration is only the table and its `id = 1` check.
- Writer fence: the `for share` check is the first statement in each transaction and conflicts with the renewal update, the takeover upsert and the release delete, so no takeover lands mid-write. A failed check rolls back, reports the loss once and stops all later writes and retries. The test holds an insert open and shows the takeover waits.
- Ordering: shutdown stops the poller, closes the writer (last attempts only while the lease is held), waits for an in-progress acquire, stops renewal, releases once, then ends the pool once. A loss skips release and the last attempts and exits 1. Renewal starts before the restore on both the startup and standby paths.
- Repairs for F-25, F-26 and F-27 re-examined against the code and their new tests; all three hold and are closed.
- End-to-end tests cover standby (no upstream request, no write), takeover, graceful release, expired lease at startup, loss with exit code 1 and no later write, renewal during a blocked restore, stop during a blocked acquire, and a failed restore.

### Findings

- F-25 closed, F-26 closed, F-27 closed. No new findings.

### Remaining risk

- Lease behavior against the shared Neon database (network latency, a platform's actual shutdown delay and restart behavior) was not exercised; only the local database was used.
- A holder whose own lease expired while it was stalled (for example a suspended laptop) exits 1 at its next write, even though no other instance took over; this matches the spec's lost-lease rule.
- Local loss detection runs on 10 s ticks, so up to one tick can pass after the database expiry before polling stops; writes are fenced by the database meanwhile, so no data is affected.
- `tests/browser.test.ts` has a known intermittent playback test; it passed in this run.
