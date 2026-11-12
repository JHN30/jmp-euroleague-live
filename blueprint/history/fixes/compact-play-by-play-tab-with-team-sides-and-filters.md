# Fix: Compact Play-by-play tab with team sides and filters

**Type:** Fix
**Status:** verified
**Branch:** `fix/compact-play-by-play-tab-with-team-sides-and-filters`

## The problem

Measured on game 66 (final, 403 rows) at 1600 x 900:

- The tab is about 22,400 px tall. Only 2 rows fit on the first screen and about 15 on a full screen.
- 329 of 403 rows are 58 to 60 px tall because the detail ("15 pts · 3/6 3PT", "2nd foul") sits on a second line. The
  other rows are 40 px.
- Every row is 1,532 px wide, but the longest sentence is 697 px. More than half of each row is empty, and the score
  sits far from the sentence it belongs to.
- Both teams share one column, so whose play it is can only be read from a small chip.
- The filters scroll away with the top of the list, and there are only three: a period menu, "Key moments only", and
  "Scoring only". There is no way to follow one team, one player, or one kind of event, or to read a finished game
  from the start.

Code: `src/components/PlayByPlayTab.tsx`, `src/components/PbpRow.tsx`, `src/lib/pbp.ts`, filter state in `src/App.tsx`.

## The fix

Display and filtering only. `pbpRows`, `momentPbpRow`, and `periodDividers` keep their output; the server, the model,
and the reveal of new plays are not touched. The dashboard's event lists (`EventRow` in `events.tsx`) stay as they are.

Targets for game 66, final state, no filter:

| Window | Row height | Tab height |
| --- | --- | --- |
| 1600 x 900 | 28 px or less for every row | 12,000 px or less |
| 1366 x 768 | 28 px or less for one-line rows | 13,000 px or less |

1. **One-line rows.** The detail moves onto the sentence's line, after it, in the quieter style. Row padding drops so
   a row is 28 px or less. When the line is too narrow the detail is cut first (full text in `title`); a sentence that
   still does not fit wraps instead of being cut. Period headings drop to one 28 px line.
2. **Team sides from `lg`.** Three columns: home plays on the left (text ends at the centre), a centre column with the
   clock and the score, away plays on the right. The team chip is not needed there and is dropped; the 3 px team bar
   and row tint stay. Game events ("End of Q2 · Halftime") sit in the centre across both sides. On a scoring row the
   centre shows the score with the scoring team's number in its colour and the points added ("+3"). Below `lg` the
   list stays one column with the team chip, as now, with the compact rows.
3. **Toolbar that stays in view.** The title, count, and filters stick under the site header (57 px) while the list
   scrolls. The heading of the period being read sticks under the toolbar.
4. **Period chips** replace the period menu: "All", then each period played (Q1 to Q4, OT1). Same look as the Shooting
   tab's period chips.
5. **Show chips** replace the two checkboxes: "All", "Key moments", "Scoring", "Shots", "Fouls", "Turnovers". One at
   a time.
   - Key moments and Scoring behave as today.
   - Shots: made and missed field goals and free throws, with blocks.
   - Fouls: every foul row, including technical, bench, and coach fouls.
   - Turnovers: turnovers and steals.
6. **Team chips:** "Both", home code, away code. A team choice keeps that team's rows and the game events.
7. **Search box** ("Player or event"): keeps rows whose sentence or detail contains the text, ignoring case, so
   "jones" follows one player and "timeout" lists timeouts. It combines with the period, Show, and team choices.
8. **Order switch:** "Newest first" (default, as now) or "Oldest first", to read a finished game from the tip-off.
   Period headings follow the order.
9. **Count:** the badge keeps the number of rows shown; when any filter is on it is followed by "of 403".

Kept:

- Test hooks `pbp-row` (with `data-level` and `data-fresh`), `pbp-text` (sentence and tags), `pbp-tag`, `pbp-period`,
  `pbp-count`, `pbp-pending`.
- The slide-in of fresh rows, the pending badge, the screen-reader announcement of new events, and the period in each
  row's `time` for screen readers.
- Empty-state texts.

Must not break:

- Every play still appears in exactly one row with no filter on.
- Timeout and challenge numbers stay game totals inside a one-period list.
- Filters and order reset when another game is opened.
- No horizontal scroll at 390 px; the toolbar may wrap onto several lines there and then does not stick.
- Readable text stays at 60% opacity or more; chips and the search box are reachable by keyboard and labelled.

## Build steps

- [x] **Step 1: filter logic.** In `src/lib/pbp.ts` add a pure function that keeps rows by Show choice, team, and
  search text, with tests in `tests/pbp.test.ts`.
  Done when: on game 66 the tests prove Shots, Fouls, and Turnovers each keep only rows of that kind and together with
  the other rows lose no play; a team choice keeps game events; search is case-insensitive over sentence and detail;
  no choice returns every row.
- [x] **Step 2: compact rows and team sides.** Rework `PbpRow` and `PeriodHeading`.
  Done when: the table's targets hold; at 1600 x 900 home rows sit left of the centre column and away rows right of
  it; below `lg` one column with team chips; no horizontal scroll at 390 px.
- [x] **Step 3: toolbar.** Period, Show, and team chips, search box, order switch, count, sticky toolbar and period
  heading. Replace the `scoring` and `moments` state in `src/App.tsx` with the new choices.
  Done when: each control filters as described, they combine, the count matches the rows shown, the toolbar and the
  current period heading stay visible while scrolling at 1600 x 900, and opening another game resets everything.
- [x] **Step 4: browser tests.** In `tests/browser.test.ts` update the Play-by-play checks near line 296 to the new
  controls and add checks for row height, team sides, a team choice, a search, and the order switch.
  Done when: `npm test` passes.

## Verify

1. `npm run dev`, open game 66, "Final state", Play-by-play tab at 1600 x 900.
2. Rows are one line each; home plays on the left, away on the right, clock and score between them.
3. Scroll down: the toolbar and the current period heading stay at the top.
4. Choose "Q4", "Scoring", and the home code: only that team's Q4 baskets remain and the count reads "N of 403".
5. Clear them, type "jones": only rows naming Jones remain.
6. Switch to "Oldest first": the list starts with "Start of Q1".
7. Narrow the window to 390 px: one column with team chips, no sideways scroll.
8. `npm test` passes.


<!-- blueprint:completion {"schemaVersion":2,"specBytes":6519,"specSha256":"987f5fcc0fe950fd5b33093030603dca70a563a449b484e95b1874b54e212062","branch":"refs/heads/fix/compact-play-by-play-tab-with-team-sides-and-filters","head":"50cb97f17d88bc7e8d0d5ecd20911ab91064fede","baseRef":"refs/heads/main","baseCommit":"50cb97f17d88bc7e8d0d5ecd20911ab91064fede","sourceTree":"3c40783e0c308fd8d56d3b36628e35aadbc66911","landing":"local-merge","absentOptional":[]} -->
