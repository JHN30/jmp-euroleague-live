# Fix: Findings cleanup

**Type:** Fix
**Status:** verified
**Branch:** fix/findings-cleanup
**Fixes:** F-05, F-10, F-18

## The problem

Three P3 findings left in `blueprint/context/findings.md`:

1. **F-05 (unverified): `npm ls` crashed in this checkout.**
   - On 2026-11-23, `npm ls --workspaces --depth=0` failed with `Cannot read properties of null (reading 'edgesOut')`.
   - The suspected cause was Vite's cache inside `frontend/node_modules`.
   - It was not reproduced in feature 30. Today `npm ls --workspaces --depth=0` exits 0 with `frontend/node_modules`
     present.
   - The finding names its own missing validation, and the verdict (fix it, or mark it invalid) still needs evidence.
2. **F-10 (open): `errorText`'s doc comment gives the fallback order wrong.**
   - `backend/src/db/env.ts:55-56` says "its message, else its code, else its first inner error".
   - Line 62 returns `e.message || inner || code || e.name`: the inner error comes before the code.
   - A reader trusting the comment could "fix" the code and lose the `connect ECONNREFUSED …` message for localhost.
3. **F-18 (open): the database tests wrap pool clients three ways, and a doc comment is detached.**
   - `countingPool` (`tests/database.test.ts:255`), the serialization test's inline wrapper (`:463`), and `hookedPool`
     (`:508`) each repeat the wrap-each-pooled-client-once logic around `client.query`.
   - Two doc comments are stacked at `:361-362`. The first describes `breakComparisons` but sits above
     `wrappedClients`, which `countingPool` uses about 100 lines before it is declared.

## The fix

- **F-05:** gather the evidence only; no code change.
  - Run the finding's validation: `npm ls --workspaces --depth=0` and `npm ls --depth=0`, with `frontend/node_modules`
    as installed.
  - Record the commands, exit codes, and what `frontend/node_modules` holds in the finding's Resolution.
  - If both exit 0, the next `/audit` can mark it `invalid`; this fix does not set that verdict.
  - If either crashes, apply the finding's suggested repair: `cacheDir: "../node_modules/.vite"` in
    `frontend/vite.config.ts`.
- **F-10:** reword the comment to "its message, else its first inner error (…), else its code". No code change.
- **F-18:**
  - Express `countingPool` and the serialization test's wrapper as hooks on `hookedPool`:
    - count every statement;
    - on `begin`, count it, track the most open at once, and hold 50 ms;
    - on `commit` or `rollback`, decrement the open count.
  - Move `hookedPool` and `wrappedClients` above their first use, and put the `breakComparisons` comment on
    `breakComparisons`.
  - Test behaviour and assertions stay the same.
  - The open count now drops when `commit` starts rather than when it returns. Writes are serialized and each `begin`
    is held 50 ms, so an overlap would still show as `most: 2`.

Must not break: the database tests (they use `TEST_DB_URL` and skip without it), `npm run typecheck`, and the
`errorText` behaviour (`tests/db-env.test.ts`).

## Build steps

- [x] **1. F-05 evidence.** Run the two `npm ls` commands and record the result in F-05's Resolution (or apply the
      cache fix if one crashes).
      **Done when:** F-05's Resolution names the commands, their exit codes, and the date. F-05 stays `unverified` or is
      marked `fixed`.
- [x] **2. F-10 comment.** Reword `backend/src/db/env.ts:55-56`; mark F-10 `fixed`.
      **Done when:** the comment's order matches line 62, and `node --import tsx --test tests/db-env.test.ts` passes.
- [x] **3. F-18 wrappers.** One `hookedPool` serves all three uses; the comments sit on their declarations; mark F-18
      `fixed`.
      **Done when:** `tests/database.test.ts` has a single wrap-once implementation, `npm run typecheck` passes, and
      `node --import tsx --test tests/database.test.ts` passes, or reports the skip when `TEST_DB_URL` is not set (then
      say so).

Built notes:

- F-05: `npm ls --depth=0` does crash, but npm's log points at the `frontend/` workspace folder being newer than its
  hidden lockfile, not at Vite's cache. Making `frontend/node_modules` older did not help, so the `cacheDir` repair
  was not applied. The evidence is in F-05's Resolution, and the status is left for the user's decision.
- F-18: `wrappedClients.add` appears once. The database tests ran against `TEST_DB_URL`: 40/40.

## Verify

- `grep -n "wrappedClients.add" tests/database.test.ts` prints one line.
- `npm run typecheck`.
- `node --import tsx --test tests/db-env.test.ts tests/database.test.ts`.


<!-- blueprint:completion {"schemaVersion":2,"specBytes":4556,"specSha256":"b30ecd9895c546dd87bc44f15837ffd41647399b49021e197521061d808646fd","branch":"refs/heads/fix/findings-cleanup","head":"231d6e24ee8a06777dbc862010dd1233c656d790","baseRef":"refs/heads/main","baseCommit":"231d6e24ee8a06777dbc862010dd1233c656d790","sourceTree":"0a794e6fa989927e1cc72d696d70c124456ea21d","landing":"local-merge","absentOptional":[]} -->

## Findings

### findings-cleanup/F-04 [P3] closed - The dev launcher exits 0 on Linux/macOS when the page server fails to start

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
Closed 2026-11-27 by /audit (scope: dev.ts; lenses: all). `dev.ts:62-66` sets `process.exitCode = 1` before
`stopBackend()` when `startPage` throws, and the exit handler (`dev.ts:44-45`) returns `code || process.exitCode ||
(signal ? 1 : 0)`: a backend that shuts down cleanly with 0 after SIGTERM on Linux/macOS now ends the launcher with 1,
and a forced Windows kill (signal or non-zero code) still does. Normal runs are unchanged: with no page failure
`process.exitCode` is unset, so a clean backend exit stays 0. Checked by reading the code paths and evaluating the
expression for each case; `npm run typecheck` passes. No automated test drives a failing page server (the scratch run
in feature 30 was on Windows only).

### findings-cleanup/F-05 [P3] accepted - `npm ls` crashes on the installed tree in this checkout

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
Re-checked 2026-11-27 in fix "Findings cleanup" (npm 11.6.0): `npm ls --workspaces --depth=0` exits 0, but
`npm ls --depth=0` exits 1 with the same `Cannot read properties of null (reading 'edgesOut')` (`lib/commands/ls.js:135`,
`getChildren`). npm's debug log shows the trigger: `node_modules/.package-lock.json out of date, updated: frontend`. That
names the `frontend/` workspace folder (modified 2026-11-25 23:08, after the hidden lockfile's 15:03), not
`frontend/node_modules` (modified 2026-11-23, holding `.vite`, `.vite-temp`, and nested `@rolldown/pluginutils` and
`@vitejs/plugin-react`). Making `frontend/node_modules` older than the hidden lockfile did not stop the crash, so the
suggested `cacheDir` move would not fix it. The crash is npm's `ls` on a tree rebuilt from disk after its hidden
lockfile goes stale; no project command runs `npm ls`. Status left `unverified` for the user's decision (accept as an
npm defect, or test a refreshed install).
Accepted 2026-11-27 by the user's explicit decision ("I choose 1 for F-05"). Reason: the crash is an npm 11.6.0 defect in
`npm ls` after its hidden lockfile goes stale, and no project command runs `npm ls`; installs, the dev server, builds,
and tests are unaffected. No code change.

### findings-cleanup/F-10 [P3] closed - `errorText`'s doc comment gives the fallback order wrong

**File:** backend/src/db/env.ts:55
**Found:** 2026-11-23 by /audit independent (scope: current; lens: quality)
**Why it matters:** The comment says "its message, else its code, else its first inner error", but line 62 returns
`e.message || inner || code || e.name`: the inner error comes before the code, as step 5 of the spec specifies (that
order is what turns a localhost AggregateError into `connect ECONNREFUSED ...` instead of a bare `ECONNREFUSED`). A
reader trusting the comment could "fix" the code to match it and lose the more useful message.
**Suggested fix:** Reword the comment to "its message, else its first inner error (...), else its code". Nothing current is lost.
**Resolution:** Re-checked 2026-11-24 by /audit independent (re-review of 1861118): still present; `backend/src/db/env.ts:55-56` (unchanged in this delta) still lists the code before the inner error while line 62 returns the inner error first. Left open (P3, not blocking).
Repaired 2026-11-27 in fix "Findings cleanup": the comment (`backend/src/db/env.ts:55-56`) now reads "its message,
else its first inner error (…), else its code", the order line 62 returns. No code change;
`node --import tsx --test tests/db-env.test.ts` passes (6/6). Awaiting `/audit`.
Closed 2026-11-27 by /audit (scope: current, fix/findings-cleanup against main 231d6e2; lenses: all). The comment at
`backend/src/db/env.ts:55-56` now gives message, first inner error, then code, the order `errorText` returns at line 62;
the function body is unchanged. `tests/db-env.test.ts` passes.

### findings-cleanup/F-18 [P3] closed - The database tests wrap pool clients three ways, and a helper's doc comment is detached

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
Repaired 2026-11-27 in fix "Findings cleanup": `countingPool` and the serialization test's wrapper are hooks on
`hookedPool`, now the only wrap-once implementation (`grep -c "wrappedClients.add"` gives 1); `wrappedClients` and
`hookedPool` sit above their first use, and the `breakComparisons` comment is on `breakComparisons`. The serialization
test counts a transaction open from `begin` to the start of its `commit` or `rollback`. `npm run typecheck` passes;
`node --import tsx --test tests/database.test.ts` against `TEST_DB_URL` passes (40/40, none skipped). Awaiting `/audit`.
Closed 2026-11-27 by /audit (scope: current, fix/findings-cleanup against main 231d6e2; lenses: all). One wrap-once
implementation remains (`hookedPool`, `tests/database.test.ts:260`, with `wrappedClients` at `:255`, both above their first
use in `countingPool` at `:276`); the serialization test (`:470`) and the four existing uses go through it, and the
`breakComparisons` comment sits on `breakComparisons`. Assertions are unchanged. The serialization test now counts a
transaction closed when its commit starts rather than when it returns, a narrower window that still shows any overlapping
`begin` (each is held 50 ms). `npm run typecheck` passes; `node --import tsx --test tests/db-env.test.ts
tests/database.test.ts` against `TEST_DB_URL` passes (46/46, none skipped). No new finding.

### findings-cleanup/F-19 [P3] closed - Reading the play context flags breaks the inventory test, and the data inventory still lists them as unread

**File:** tests/inventory.test.ts:43
**Found:** 2026-11-27 by /audit independent (scope: current; lens: tests)
**Why it matters:** `backend/src/adapters.ts:186-188` now reads `FASTBREAK`, `SECOND_CHANCE`, and `POINTS_OFF_TURNOVER`,
but `tests/inventory.test.ts:43-44` still asserts `readByApp('Rows[].FASTBREAK')` and `readByApp('Rows[].SECOND_CHANCE')`
are false and that the generated inventory leaves FASTBREAK's "read by app" cell blank. `node --import tsx --test
tests/inventory.test.ts` fails ("Rows[].FASTBREAK: true !== false"), so `npm test`, which the coding standards require
green before `/complete`, is red. `docs/data-inventory.md:282,291,292` (generated by `npm run inventory`) still shows the
three fields as not read by the app.
**Suggested fix:** Pick other genuinely unread fields for the negative assertions (keep `FirstQuarter[].DORSAL`, add for
example another `Rows[]` field the adapter ignores), assert the three flags now read `yes`, and regenerate
`docs/data-inventory.md` with the documented `npm run inventory` command. Nothing current is lost.
**Resolution:** Fixed in step 8 (2026-11-27). `tests/inventory.test.ts` now asserts the three flags are read and uses `Rows[].UTC` and `Rows[].ID_PLAYER` as unread examples. In `docs/data-inventory.md` only the three "Read by app" cells changed, to `yes`, which is what the generator writes: the command's original input folders (`../euroleague-live-test/…`, `recordings/monitor-E2026-51…54`) are no longer on this machine, so a full rerun would rebuild the document from other games. `node --import tsx --test tests/inventory.test.ts` passes (4/4).
Re-reviewed 2026-11-27 by /audit independent (target 181fbfd): the test half is repaired. `tests/inventory.test.ts:42-46`
now asserts the three flags are read and uses `Rows[].UTC`, `Rows[].ID_PLAYER`, and `FirstQuarter[].DORSAL` as unread
examples, and the inventory test passes, so the P1 cause (a red `npm test`) is gone. The document half is not: the
hand-edited rows `docs/data-inventory.md:282,291,292` end `|  || yes |`, which is 8 cells against the table's 7-column
header (`:274`; every other row has 8 pipes, these have 9). The generator (`backend/scripts/inventory.ts:115`) would
write `|  | yes |`. In a GFM table the extra cell is dropped, so the "Read by app" column still renders empty for the
three flags, the defect this entry names, and the rows no longer match generator output. Severity corrected to P3
(documentation only; no test or code reads this file). Fix: replace `|  || yes |` with `|  | yes |` on those three lines.
Not closed, because the repair introduced the malformed rows.
Repaired 2026-11-27 in fix "Data inventory read-by-app cells": `docs/data-inventory.md:282,291,292` now end `|  | yes |`,
as the generator writes; no line in the file contains `||`, every row of that table has the header's 8 pipes, the diff
is those three lines only, and `node --import tsx --test tests/inventory.test.ts` passes (4/4). Awaiting `/audit`.
Closed 2026-11-27 by /audit (scope: commit 231d6e2, the repair, as `current` had no active work; lenses: all). The
three rows end `|  | yes |`, matching `table()` in `backend/scripts/inventory.ts:89`; across all 12 tables in the file
(379 rows) every row has its header's cell count and no line contains `||`; the commit changed only those three lines
in the document; `node --import tsx --test tests/inventory.test.ts` passes (4/4).
