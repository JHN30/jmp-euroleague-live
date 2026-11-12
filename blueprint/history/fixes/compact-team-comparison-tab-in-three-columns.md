# Fix: Compact Team comparison tab in three columns

**Type:** Fix
**Status:** verified
**Branch:** fix/compact-team-comparison-tab-in-three-columns

## The problem

The Team comparison tab ([TeamComparisonTab.tsx](../../src/components/TeamComparisonTab.tsx)) is 1,086 px tall at
1600 x 900 (game 66, final state): six panels in two columns, 41 rows in all. It never fits on one screen.

Where the height goes:

- **Loose rows.** Each row is 27 px with an 8 px gap, so 35 px per stat. A row with a note under its label
  ("Free throws per 100 shots") is 40 px.
- **Two columns on a wide screen.** Each panel is 741 px wide, and most of that width is an empty stretch between the
  two values.
- **The points bars.** Each team takes two lines (the bar, then its legend), 90 px for both.
- **Repeats.** "Bench points" is in two panels. "Free-throw attempts" repeats the attempts already shown beside
  "Free throws %". "Lead changes" and "Ties" take a line each.
- **Uneven panels.** The grid makes each pair of panels as tall as the taller one, which leaves empty space under
  "Four factors" (4 rows next to 5 rows and the bars).

## The fix

Display only: no server, model, or adapter changes. Target: the whole tab is no taller than 560 px at 1366 x 768 and
1600 x 900, with every different figure it shows today still on it.

1. **Three columns from `xl`** (1280 px), each a stack of two panels, so no panel is stretched to match its neighbour:

   | Column 1 | Column 2 | Column 3 |
   | --- | --- | --- |
   | Where the points came from | Four factors | Starters vs bench |
   | Efficiency | Rebounds and ball control | Game control |

   From `lg` to `xl` the panels stay in two columns, and in one column below `lg`, in the order: Where the points
   came from, Efficiency, Four factors, Rebounds and ball control, Starters vs bench, Game control.
2. **Tighter rows.** About 27 px per stat (a 23 px row and a 4 px gap, down from 35): the value line, a thinner bar directly under it, and a 4 px gap. This is
   in the shared `Compare` rows ([charts.tsx](../../src/components/charts.tsx)), so the Overview tab's team stats and
   the game summary detail view get the same tighter rows.
3. **Notes behind the mark.** A row's `note` (the paint-points caveat, "Free throws per 100 shots") shows from the
   same asterisk mark as a `hint`, not as a second line under the label.
4. **One line per team in the points bars.** Team code, then the bar with "2PT 52", "3PT 21", "FT 12" written inside
   its three parts, then the total. The share of each part ("61%") moves to the part's `title`. A part too narrow for
   its text shows the text only in `title`.
5. **Repeats removed** (in [comparison.ts](../../src/lib/comparison.ts)):
   - "Bench points" leaves "Where the points came from"; it stays in "Starters vs bench".
   - "Free-throw attempts" leaves "Game control"; the attempts stay beside "Free throws %".
   - "Lead changes" and "Ties" share one centred line: "Lead changes 2 · Ties 3".
6. **One heading line.** The "Team comparison" eyebrow and title become one line with the two team codes in their
   colours ("PAR vs CZV"), so the colours are explained once at the top.

7. **Level columns and five more stats** (added after the first review: the right column ran lower than the other
   two).
   - The lower panel of each column stretches, so the three columns always end on the same line.
   - Each column carries 15 lines, so the stretch is a few pixels at most. "Fouls committed" and "Team fouls" move
     from "Game control" to the middle column, whose panel becomes "Rebounds, ball control, and fouls". A shared
     line is as tall as a stat row.
   - New in "Efficiency": "Three-point attempt rate" (share of field-goal attempts from three) and "PIR".
   - New in "Game control": "Longest scoring drought" (the longest stretch of game time without a point, from
     play-by-play; lower is better), "Best period" (the team's highest-scoring period and its points), and
     "Timeouts taken" (Header).

Kept as they are:

- Every other row, its better-side dot, its made/attempted detail, and the "Team fouls" hint.
- The panel notes behind the info mark next to each panel title.
- Hooks: `team-comparison`, `comparison-group`, `points-split`, `compare-row`, `shared-row`, `better`.

Must not break:

- The Overview tab still fits one screen (its browser test) with the tighter rows.
- No page-wide horizontal scroll at 390 px and 1366 px.
- Before the box score arrives: "Waiting for box score data."

## Build steps

- [x] **Step 1 - Rows and repeats.** Changes 2, 3, and 5.
      *Done when:* `tests/comparison.test.ts` passes with the two rows removed; on game 66 at the final a row is at
      most 23 px tall, no row has a second line under its label, and one `shared-row` reads
      "Lead changes 2 · Ties 3".
- [x] **Step 2 - Points bars and heading.** Changes 4 and 6.
      *Done when:* `points-split` is at most 52 px tall and reads "PAR", "2PT 52", "3PT 21", "FT 12", "85", then the
      same for CZV; the heading is one line.
- [x] **Step 3 - Three columns.** Change 1.
      *Done when:* at 1366 x 768 and 1600 x 900 the `team-comparison` block is at most 560 px tall with three
      columns of two panels, and no value, detail, or label is cut off or wraps.
- [x] **Step 4 - Browser tests.** Update the Team comparison checks in the live polling test
      ([browser.test.ts:322](../../tests/browser.test.ts#L322)): the new group order, one shared row, and the
      points bar text. Add the height and column checks from step 3 to the test that opens the tab from Overview
      ([browser.test.ts:492](../../tests/browser.test.ts#L492)).
      *Done when:* both tests and the Overview fit test pass, with no horizontal scroll at 390 px.

- [x] **Step 5 - Level columns and more stats.** Change 7.
      *Done when:* `tests/comparison.test.ts` passes for the drought on a made-up game, game 66's new figures (best
      periods 31 in Q1 and 25 in Q4, droughts 4:55 and 4:30), and 15 lines per column; at 1366 x 768 and
      1600 x 900 the three columns' bottoms are on the same pixel and the block is still at most 560 px tall.
- [x] **Step 6 - Give the recording test time for its fourth poll.** Not part of the tab: the final `npm test` runs
      failed three times out of five on "live mode records observations.csv and changed raw snapshots"
      ([live-transport.test.ts](../../tests/live-transport.test.ts#L100)). It polls every 3 s and needs four Header
      reads (9 s plus server start) but waited 12 s at most, so under full-suite load it saw three. The wait is now
      20 s at most, inside the test's 30 s limit; its assertions are unchanged.
      *Done when:* a full `npm test` run passes.

## Verify

- `node --import tsx --test tests/comparison.test.ts`
- `npm run build`, then `node --import tsx --test tests/browser.test.ts`
- By eye on game 66 (`npm run dev`): Team comparison at "Final state" fits on one screen at 1600 x 900 and
  1366 x 768; Overview's team stats still read clearly with the tighter rows.


<!-- blueprint:completion {"schemaVersion":2,"specBytes":7075,"specSha256":"9d3e105f55e77d0ce52afc84dad054a96bc8e2e9bb172eced468f82286af9c1a","branch":"refs/heads/fix/compact-team-comparison-tab-in-three-columns","head":"ec59799874c8f90840c64b53334c007095ec463e","baseRef":"refs/heads/main","baseCommit":"ec59799874c8f90840c64b53334c007095ec463e","sourceTree":"5ad2159a36f5233120b713e137fab78a6d88a199","landing":"local-merge","absentOptional":[]} -->
