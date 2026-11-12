# Fix: Compact Game flow tab with one summary strip

**Type:** Fix
**Status:** verified
**Branch:** fix/compact-game-flow-tab-with-one-summary-strip

## The problem

The Game flow tab ([GameFlowTab.tsx](../../src/components/GameFlowTab.tsx)) is 1,146 px tall at 1600 x 900 (game 66,
final state), so it never fits on one screen. Four things cause it:

- **The chart grows with the window.** The lead tracker is a 900 x 300 drawing scaled to the panel width, so it is
  505 px tall at 1600 px wide.
- **Half the chart is empty.** The margin axis is the same size both ways (20 up, 20 down), although CZV never led by
  more than 4.
- **The same facts show twice.** The four "Turning points" cards (160 px) repeat the two biggest leads and the
  longest run from the four cards at the top. Only the other team's best run is new.
- **The period table is a repeat.** "Score by quarter" (221 px) is already on the dashboard and Overview. Only its
  Margin row is new.

The cards also use full team names ("Crvena Zvezda Meridianbet Belgrade biggest lead"), which truncate or wrap.

## The fix

Display only: no server, model, or adapter changes. Target: the whole tab is no taller than 500 px at 1366 x 768 and
1600 x 900, with every fact it shows today still on it.

1. **One summary strip** replaces the four top cards and the four Turning points cards. Six cells in one row from
   `lg`, three per row from `sm`, two per row on phones:

   | Cell | Value | Detail line |
   | --- | --- | --- |
   | Lead changes | 2 | |
   | Ties | 3 | |
   | PAR biggest lead | +18 | Q3 08:55 · 56-38 |
   | CZV biggest lead | +4 | OT1 02:07 · 77-81 |
   | PAR best run | 9-0 | Q2 07:58 · 38-21 |
   | CZV best run | 11-0 | Q4 05:29 · 68-64 |

   - Labels use the team code in the team colour, with the full name in `title`.
   - The longer of the two runs (the current "Longest run") gets a small "Longest" mark.
   - Empty values stay as today: "—" before tip-off, "Never led", "No run yet".
2. **Time leading** moves out of the Lead changes card to one line above the chart: the split bar across the panel
   with "PAR led 38:22", "Tied 3:51", "CZV led 2:47" under it. It keeps the `time-leading` hook.
3. **Fixed chart height.** The lead tracker is 280 px tall from `sm` at any window width, using the measured panel
   width ([element-size.ts](../../src/element-size.ts)) for the drawing width. Phones keep today's taller shape.
4. **The axis fits each side.** Above the line the axis runs to the home team's biggest lead and below it to the away
   team's, each rounded up to the next gridline and at least one gridline (5). Both sides keep the same points per
   pixel. For game 66 that is 20 up and 5 down in place of 20 and 20.
5. **Peaks and runs marked on the chart.**
   - A dot with the margin ("+18", "+4") at each team's biggest lead.
   - A thin bar in the team colour along the zero line's edge of the chart for each team's best run, from the run's
     first basket to its last, labelled "9-0" and "11-0". The run's start time is new in
     [flow.ts](../../src/lib/flow.ts) (`from` seconds on the run's `FlowMoment`).
6. **Period scores on the axis.** Under each period label the chart shows that period's score ("31-21"), coloured
   for the team that won the period, grey when level. The "Score by quarter" panel and the `margin` option of
   `QuarterTable` (used only here) are removed.
7. **Smaller trims.** The "Flow" and "Moments" eyebrow lines go. The chart note stays behind its info mark.

Must not break:

- The lead tracker's `aria-label` text and `lead-tracker` hook.
- The counts matching Key moments (lead changes and ties come from the same rules).
- Before tip-off: dashes in the strip, "The lead tracker starts at tip-off." in place of the chart.
- Overtime: OT periods are half as wide as quarters and still show their label and score.
- No page-wide horizontal scroll at 390 px.

## Build steps

- [x] **Step 1 - Run start and axis range.** In `src/lib/flow.ts`, add the run's first-basket time to each best run,
      and a pure function for the axis range (gridline step, top, bottom) from the two biggest leads.
      *Done when:* unit tests in `tests/flow.test.ts` pass for game 66 (PAR run from Q2 to 38-21, CZV run ending
      68-64, range 20 up and 5 down), for a team that never led (one gridline on its side), and before tip-off.
      *Note:* PAR's 9-0 actually starts with a basket at Q1 00:11 (589 s) and ends in Q2; the test pins that.
- [x] **Step 2 - Summary strip.** Replace `Cards` and `TurningPoints` with the six-cell strip and move time leading
      above the chart.
      *Done when:* the strip's `flow-value` cells read `2|3|+18|+4|9-0|11-0` at game 66's final state, and all read
      "—" before tip-off.
- [x] **Step 3 - Chart.** Fixed height, per-side axis, peak dots, run bars, and period scores; remove the period
      table panel and the `margin` option.
      *Done when:* at 1366 x 768 and 1600 x 900 the `game-flow` block is at most 500 px tall and the chart 280 px;
      the chart shows "+18", "+4", "9-0", "11-0", and "31-21" under Q1.
- [x] **Step 3a - Run labels clear of each other (review fix).** When the two best runs are back to back, a label
      right of its bar covered the next bar. `runLabelSides` in `src/lib/flow.ts` puts each label right of its bar
      unless that hits the other run or the edge, then left.
      *Done when:* unit tests in `tests/flow.test.ts` pass, and game 66 mid-Q2 (PAR 9-0 then CZV 8-0) shows no overlap.
- [x] **Step 4 - Browser test.** Update "the Game flow tab shows lead changes, biggest leads, the longest run, the
      lead tracker, margins, and turning points" in [browser.test.ts](../../tests/browser.test.ts#L504): new strip
      values, period scores in place of the margin row, no `turning-points` block, and the height checks from step 3.
      *Done when:* that test passes, with no horizontal scroll at 390 px and empty values before tip-off.

## Verify

- `node --import tsx --test tests/flow.test.ts`
- `npm run build`, then `node --import tsx --test tests/browser.test.ts`
- By eye on game 66 (`npm run dev`): Game flow at "Final state" fits under the tabs without scrolling the tab's own
  content; at "Tip-off" plus a few minutes of play the strip and chart fill in as the game runs.


<!-- blueprint:completion {"schemaVersion":2,"specBytes":6409,"specSha256":"e5c85c02ba8186702179228b6d63ba3c346460a18b3215f635450661abf77200","branch":"refs/heads/fix/compact-game-flow-tab-with-one-summary-strip","head":"a310c646e7f0013f13d598a9617e0b9bff89441b","baseRef":"refs/heads/main","baseCommit":"a310c646e7f0013f13d598a9617e0b9bff89441b","sourceTree":"18eceac5220c5a8f64dc13bf0b04485fb30715e4","landing":"local-merge","absentOptional":[]} -->
