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
