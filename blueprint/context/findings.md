# Findings

> **Generated file.** The findings ledger: review findings raised by `/audit`
> against the work in progress, each with a durable ID, severity (P0-P3), and
> status. `/implement` marks repaired findings `fixed`, a later `/audit` pass
> moves them to `closed`, and `/complete` refuses to land while any P0 or P1
> finding is `open` or `fixed`, then archives resolved findings with the work
> and resets this file.

### F-04 [P3] fixed - The dev launcher exits 0 on Linux/macOS when the page server fails to start

**File:** dev.ts:48
**Found:** 2026-11-23 by /audit independent (scope: current; lens: quality)
**Why it matters:** When `startPage` throws (a Vite config or plugin error, no free port), the launcher prints
`Page server failed to start` and sends the backend `SIGTERM`. On POSIX the backend's `SIGTERM` handler
(`backend/src/index.ts` `shutdown`) closes gracefully and the process exits with code 0, so the `exit` handler at
`dev.ts:29` calls `process.exit(0)`: `npm run dev` reports success although no page server runs. On Windows the kill is
a forced termination (code null, signal set), so the same failure exits 1. Low impact (the error line is printed), but
the exit status is wrong on the platforms the hosted service and CI would use.
**Suggested fix:** Remember the failure (for example `process.exitCode = 1` in the catch) and let the exit handler keep
it: `process.exit(code || process.exitCode || (signal ? 1 : 0))`. Nothing current is lost.
**Resolution:** fixed in feature 30 step 5 - `dev.ts` sets `process.exitCode = 1` when the page server fails and the backend exit handler uses `code || process.exitCode || (signal ? 1 : 0)`; a scratch launcher with a failing page server exited 1 on Windows (the backend under nodemon was stopped with its process tree).

### F-05 [P3] unverified - `npm ls` crashes on the installed tree in this checkout

**File:** frontend/vite.config.ts:7
**Found:** 2026-11-23 by /audit independent (scope: current; lens: quality)
**Why it matters:** Step 1's Done-when names `npm ls --workspaces`. In this checkout `npm ls --depth=0` and
`npm ls --workspaces --depth=0` (npm 11.6.0) fail with `Cannot read properties of null (reading 'edgesOut')` after
logging `node_modules/.package-lock.json out of date, updated: frontend`, and list every hoisted package as
extraneous. `npm ls --package-lock-only --workspaces` lists `backend` and `frontend` with the expected versions, so the
lockfile is correct. A likely contributor: with Vite's root now `frontend/`, its default cache and config-bundle folders
land in `frontend/node_modules/.vite` and `.vite-temp`, a `node_modules` folder inside a package that the spec says
should not exist. It may also be an npm 11.6.0 defect independent of this change.
**Missing validation:** Re-run `npm ls --workspaces --depth=0` after removing `frontend/node_modules/` (or after
`npm install`) to see whether the crash follows Vite's cache folder.
**Suggested fix:** If it does, set `cacheDir: "../node_modules/.vite"` in `frontend/vite.config.ts` so the cache stays
in the root `node_modules`, as before the move; otherwise mark this invalid.
**Resolution:** not reproduced in feature 30: `npm ls --workspaces --depth=0` exits 0 before and after the Vite 8 upgrade (step 1). Left `unverified` for `/audit` to settle.

### F-10 [P3] open - `errorText`'s doc comment gives the fallback order wrong

**File:** backend/src/db/env.ts:55
**Found:** 2026-11-23 by /audit independent (scope: current; lens: quality)
**Why it matters:** The comment says "its message, else its code, else its first inner error", but line 62 returns
`e.message || inner || code || e.name`: the inner error comes before the code, as step 5 of the spec specifies (that
order is what turns a localhost AggregateError into `connect ECONNREFUSED ...` instead of a bare `ECONNREFUSED`). A
reader trusting the comment could "fix" the code to match it and lose the more useful message.
**Suggested fix:** Reword the comment to "its message, else its first inner error (...), else its code". Nothing current is lost.
**Resolution:** Re-checked 2026-11-24 by /audit independent (re-review of 1861118): still present; `backend/src/db/env.ts:55-56` (unchanged in this delta) still lists the code before the inner error while line 62 returns the inner error first. Left open (P3, not blocking).

### F-18 [P3] open - The database tests wrap pool clients three ways, and a helper's doc comment is detached

**File:** tests/database.test.ts:296
**Found:** 2026-11-24 by /audit independent (scope: current; lens: quality)
**Why it matters:** `countingPool` (`:222`), the serialization test's inline wrapper (`:398`), and `hookedPool` (`:443`) each
repeat the same wrap-each-pooled-client-once logic around `client.query`. Two doc comments are stacked at `:296-297`: the
first describes `breakComparisons` (declared at `:299`) but sits above `wrappedClients`, which `countingPool` uses about 70
lines before its declaration. It works (tests run after module evaluation), but a reader has to hunt for the shared set and
the comment points at the wrong declaration.
**Suggested fix:** Keep `hookedPool` and express the counting and serialization wrappers as hooks on it (count `begin`,
hold it 50 ms, decrement on `commit`); move `wrappedClients` above its first use and the `breakComparisons` comment onto
`breakComparisons`. Nothing current is lost.
**Resolution:**

### F-19 [P3] fixed - The coding standards still say browsers never call EuroLeague and upstream is only the seven endpoints

**File:** blueprint/context/coding-standards.md:75
**Found:** 2026-11-24 by /audit independent (scope: current; lens: quality)
**Why it matters:** Feature 36 deliberately has the browser load crest images straight from EuroLeague's image server
(`frontend/src/components/Scoreboard.tsx` `<img src={crest}>`) and adds the v2 clubs read (`backend/src/schedule.ts`
`clubsUrl`). `coding-standards.md:75` still states "Browsers never call EuroLeague" and `:77` limits upstream access to
the seven `live.euroleague.net/api/` endpoints (the v2 schedule read already drifted from that line). The project
overview records the decision, but a later agent reading the standards first could treat the crest images or the
clubs read as a violation and "fix" them away. The spec's Docs list (README, AGENTS.md, POLLING.md) left this file out.
**Suggested fix:** Amend the two lines: browsers receive game data only from this server and load nothing from EuroLeague
except crest images in the score header; upstream API access is the seven endpoints plus the v2 season schedule and
clubs list, both read by the single `Poller`. Nothing current is lost.
**Resolution:** fixed by fix/coding-standards-describe-the-current-upstream-access - the two bullets now say browsers get game data only from this server, with crest images as the one exception loaded straight from the image server, and that upstream API access is the seven endpoints plus the v2 season schedule and clubs list, both read by the single `Poller`. Awaiting `/audit` re-review.

### F-20 [P3] fixed - No test proves playback makes no clubs request

**File:** tests/poller-schedule.test.ts:310
**Found:** 2026-11-24 by /audit independent (scope: current; lens: tests)
**Why it matters:** Step 2's Done-when lists "no clubs request in playback", but the delta adds no test for it. The
behavior holds today only structurally: playback never constructs a `Poller` (`backend/src/index.ts:187`
`poller = live ? ... : null`), and no existing test asserts that a playback server makes zero upstream requests. A
future change that reads the clubs list (or the schedule) outside the `Poller` would not be caught.
**Suggested fix:** Add one spawned-server playback check with `MOCK_UPSTREAM_TRACE=1` asserting no `mock-upstream` line
after the page and `/api/games` are fetched (the `tests/live-transport.test.ts` `/healthz` test shows the pattern).
Nothing current is lost.
**Resolution:** fixed by fix/prove-playback-makes-no-upstream-request - `tests/live-transport.test.ts` starts a playback server with `MOCK_UPSTREAM_TRACE=1` (the mock schedule and clubs list set, so a stray request would be answered), loads the page, `/api/games`, `/api/status`, and game 66's timeline, waits 2 s, and asserts no `mock-upstream` line and no `crests`; with a temporary clubs read added to the playback start path the test failed naming the clubs request. Awaiting `/audit` re-review.
