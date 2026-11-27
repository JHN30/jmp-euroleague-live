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

### F-19 [P3] fixed - Reading the play context flags breaks the inventory test, and the data inventory still lists them as unread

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
