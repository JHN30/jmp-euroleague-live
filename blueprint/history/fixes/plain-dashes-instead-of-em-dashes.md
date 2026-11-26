# Fix: Plain dashes instead of em dashes

**Type:** Fix
**Status:** verified
**Branch:** fix/plain-dashes-instead-of-em-dashes

## The problem

The page shows "—" (em dash) for a missing or not-yet-known value: percentages with nothing to divide by, no leader
yet, no score yet, no clock, no coach, and so on. The Box score already shows a plain "-" (previous fix); every other
view still shows the em dash. A search finds about 40 displayed em dashes in 15 frontend files:

| Where | What shows "—" today |
|---|---|
| `lib/boxstats.ts` | percentages, USG%, AST/TO, and the dashboard team line (FG, 3P, totals) with nothing yet |
| `lib/shots.ts` | shooting percentages and eFG% with no attempts, "0-0 (—)" |
| `lib/format.ts` | its one empty value |
| `components/charts.tsx` | `Compare` rows with no value (Overview team stats, Team comparison) |
| `components/TeamShooting.tsx` | eFG with no attempts (and its check for it) |
| `components/KeyPlayers.tsx` | "No leader yet" |
| `components/GameFlowTab.tsx` | lead changes, ties, biggest lead, best run before tip-off |
| `components/Scoreboard.tsx` | missing score, round, and period values; the mini score's label |
| `components/OverviewTab.tsx` | an empty game fact, no coach |
| `components/events.tsx`, `PbpRow.tsx` | a play with no clock |
| `components/RotationsTab.tsx` | no value |
| `components/GameStrip.tsx` | a tile with no score and no start time |
| `components/SourceHealthTab.tsx` | dev-only: no time, status, or duration |
| `components/BoxScoreTab.tsx` | plus-minus with no value, and the "—" → "-" display mapping |

## The fix

- Every em dash the page displays becomes a plain hyphen-minus "-". Where code compares against the dash
  (`TeamShooting`'s eFG check, the box score's display mapping), the comparison moves with it.
- **Unchanged:**
  - en dashes, which are part of score text ("85–82") and ranges, not empty values;
  - em dashes in code comments;
  - server log lines.
- **Feed data stays as it is:** the backend's `minutes: "—"` fallback (`backend/src/adapters.ts`) is collected data,
  already stored in recordings and the database. The Box score keeps mapping a "—" it receives to "-", now only for
  that case.
- `minutesPlayed`, `sortKey`, and `teamAhead` treat "-" as "no value", as they did "—". A negative number such as "-3"
  still reads as a number.
- Tests that expect "—" for an empty value change to "-".

## Build steps

- [x] 1. **Replace the displayed em dashes.** Change the literals in the 15 files above and update the tests that
  expect them (`tests/boxstats.test.ts`, `shots.test.ts`, `format.test.ts`, `live-transport.test.ts`,
  `browser.test.ts`).
  - **Done when:**
    - a search of `frontend/src` finds "—" only in comments and in the Box score's mapping of the feed's minutes;
    - the unit tests pass;
    - `teamAhead` and `sortKey` tests include "-" as "no value".
- [x] 2. **Check the views.** Run the browser tests that cover these views: dashboard, Overview, Box score, Game flow,
  Team comparison, Shooting, Play-by-play, small screens, and the playback/Pregame tests. Check the em-dash rule across
  every fan tab at Pregame, where most values are empty.
  - **Done when:** those tests pass, including a new browser check that no fan tab at Pregame or Final state shows
    "—" anywhere in its text.

## Verify

- `node --import tsx --test tests/boxstats.test.ts tests/shots.test.ts tests/format.test.ts` and the related browser
  tests pass; `npm run typecheck` and `npm run lint` are clean.
- On the dev server at Pregame:
  - the dashboard leaders, Game flow's facts, and the Overview's empty facts show "-";
  - at Final state, Team comparison and the Shooting tab show "-" where there is nothing to divide by.


<!-- blueprint:completion {"schemaVersion":2,"specBytes":3768,"specSha256":"20b0678e186b561452b46a03115c0e0f3c8bfc3abcba48b4c3eff905a567e5ac","branch":"refs/heads/fix/plain-dashes-instead-of-em-dashes","head":"8ea1e20ab5f655acc91445b7c3987f8578e39e5c","baseRef":"refs/heads/main","baseCommit":"8ea1e20ab5f655acc91445b7c3987f8578e39e5c","sourceTree":"9c64c776651537f53577b95a25d119e4a9e5db15","landing":"local-merge","absentOptional":[]} -->
