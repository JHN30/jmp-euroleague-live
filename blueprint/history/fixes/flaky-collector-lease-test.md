# Fix: Flaky collector lease test

**Type:** Fix
**Status:** verified
**Branch:** fix/flaky-collector-lease-test

## The problem

The graceful-handover lease test in `tests/database.test.ts` failed once in the feature 19 full run. It waits for run B
to log `acquired after standby`, then immediately checks that game 48 is listed (line 1214).

That log line is written in `waitForLease` (`backend/src/index.ts:411`) **before** `restoreGames` runs. Restoring
games, clearing `standby`, and starting polling all happen after it (lines 412 to 427). If the test's `/api/games`
request lands while the restore is still running, the list is empty and the assertion fails.

The standby test just above it (lines 1190 to 1192) has the same race. It checks `/api/status` = `running` and the
listing right after the same log line, but `running` is only reported once `standby = false` (line 424), after the
restore.

The server behaves correctly; only the tests' wait condition is too early.

## The fix

Test-only change in `tests/database.test.ts`. After the `acquired after standby` line, wait until `/api/status` reports
`running` (using the existing `until` and `statusOf` helpers) before checking the listing. `running` is only set after
the restore finished, so the listing is then complete.

- Apply it in both lease tests (lines 1190 to 1192 and 1213 to 1214).
- Keep every existing assertion: the log line, `running`, the `["E2026:48"]` listing, polling and writing, the lease
  holder format, release on graceful stop, and the expired-lease takeover.
- No product code changes.

## Build steps

- [x] 1. In both lease tests, wait for `/api/status` = `running` (8 s, like the takeover wait) after the
  `acquired after standby` line, then assert the listing.
  **Done when:** `node --import tsx --test --test-name-pattern "lease" tests/database.test.ts` passes with
  `LOCAL_DB_URL` set, run several times in a row.

## Verify

- `npm run typecheck`.
- The two lease tests pass repeatedly (focused run above, 3 or more times).
- Without `LOCAL_DB_URL` they still skip.


<!-- blueprint:completion {"schemaVersion":2,"specBytes":2069,"specSha256":"6da6cd9b32f058ce567c90594558bab06d5901a2ff4846a6f0657723bfa1ed38","branch":"refs/heads/fix/flaky-collector-lease-test","head":"713b4af77dfc53b01e8463a44e26dfd727b7562b","baseRef":"refs/heads/main","baseCommit":"713b4af77dfc53b01e8463a44e26dfd727b7562b","sourceTree":"baab74524c4b85aa115d369e6bfc788cdfabae0d","landing":"local-merge","absentOptional":[]} -->
