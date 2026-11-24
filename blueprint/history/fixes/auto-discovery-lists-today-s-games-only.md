# Fix: Auto discovery lists today's games only

**Type:** Fix
**Status:** verified
**Branch:** fix/auto-discovery-lists-today-s-games-only

## The problem

`--auto` lists every game whose scheduled start lies between 12 h ago and 24 h ahead
(`LIST_BEFORE_MS` / `LIST_AFTER_MS` in `backend/src/fixtures.ts`). On a game night this also lists tomorrow's games
and keeps yesterday's late games. The user wants only the current day's games.

The schedule gives each start as `utcDate`, so "today" is the **UTC calendar day** (the user's decision: follow the
API's time).

## The fix

Replace the rolling window with the UTC day that contains `now`: `[00:00 UTC today, 00:00 UTC tomorrow)`, start
inclusive, end exclusive.

- **`backend/src/fixtures.ts`:**
  - replace `LIST_BEFORE_MS` and `LIST_AFTER_MS` with one exported pure `listingWindow(now)` returning `{ from, to }`
    in ms;
  - `planDiscovery` uses it.
- **Unchanged rules:**
  - a collecting game stays listed wherever its start is, so a game running past midnight UTC keeps collecting;
  - games with a burst in flight still wait for it to settle before they're removed;
  - `--max-tracking` (6 h default in `--auto`) and the 10-game cap are untouched.
- **`backend/src/db/restore.ts` `restorable`:** finished and expired games are restored when their start is in
  today's window (the same rule).
- **`backend/src/index.ts`:**
  - `/api/status` `window` reports today's `from` and `to`;
  - the startup line reads `Games: discovered from the season schedule (today, UTC; at most 10 collected)`.
- **`backend/src/options.ts`:** the `--auto` help text.
- **`frontend/src/lib/status.ts`:** the empty panel reads `No games today.`
- **Effect at the day change:** finished and expired games leave the list at 00:00 UTC, not 12 h after their start.
  Tomorrow's games appear at 00:00 UTC, which is 01:00 or 02:00 Belgrade time, hours before any game opens
  (5 min before its start).

**Docs:**

| File | Change |
|---|---|
| README (Listed, Stopped, Page states, restore table and note) | describe today's UTC games |
| AGENTS.md Commands (`--auto` and restore lines) | the same |
| `blueprint/project-plan.md` §5 discovery bullet | user-owned; this change is the user's request |
| Overview usage-model line, plus its plan fingerprint | regenerated through the existing hash contract |

**Not touched:**
- `blueprint/reference/unattended-hosting.md`: a historical design record;
- the shipped build-plan line 27d;
- the uncommitted item 36 plan edits. `/complete` stages only this fix's hunks of the shared plan and overview files,
  and computes the committed overview fingerprint from the committed plans.

## Build steps

- [x] 1. **Backend rule.** Add `listingWindow`; use it in `planDiscovery`, `restorable`, the status `window`, the
  startup line, and the help text.
  - Update the tests: `tests/fixtures.test.ts` window bounds, `tests/db-rows.test.ts` restorable,
    `tests/poller-auto.test.ts` (the "+24 h" listing and "removed once its start is 12 h past" cases become the UTC
    day), and `tests/options.test.ts` if it checks the help text.
  - The window tests use fixed clocks: 00:00:00.000 is inside, 23:59:59.999 is inside, the next 00:00 is outside,
    and the previous day's 23:59:59.999 is outside.
  - **Done when:** `npm run typecheck` passes and those test files pass.
- [x] 2. **Page text and docs.** `No games today.` in `frontend/src/lib/status.ts`, `tests/status.test.ts`, and
  `tests/browser.test.ts` (around line 915); then the README, AGENTS.md, the project-plan bullet, and the overview
  line plus its fingerprint.
  - **Done when:** `npm run build` passes, `tests/status.test.ts` passes, the browser test containing the empty-list
    check passes, and `grep` finds no remaining "12 h"/"24 h" listing wording outside the historical files named above.

## Verify

- The focused tests above, then the restore tests in `tests/database.test.ts` (they use the listing window) with
  `LOCAL_DB_URL`.
- Optional, by hand: `npm run dev -- --live --auto --season E2026 --interval 10 --no-log --no-record` lists only
  games whose `utcDate` is today. On a day without games, the page shows "No games today."


<!-- blueprint:completion {"schemaVersion":2,"specBytes":4189,"specSha256":"4bac89e2e5d214c7acb260ffb82e5d1727cc2758bbad7a2510855ab4f8b69290","branch":"refs/heads/fix/auto-discovery-lists-today-s-games-only","head":"7d25d3cd479f2da94632e695fe1b63329e4e5cfa","baseRef":"refs/heads/main","baseCommit":"7d25d3cd479f2da94632e695fe1b63329e4e5cfa","sourceTree":"c81fbd1d9ed01f8b7a3b04a693a2049191103980","landing":"local-merge","absentOptional":[]} -->
