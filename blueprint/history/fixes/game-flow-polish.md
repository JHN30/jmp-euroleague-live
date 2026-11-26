# Fix: Game flow polish

**Type:** Fix
**Status:** verified
**Branch:** fix/game-flow-polish

## The problem

The Game flow tab (`frontend/src/components/GameFlowTab.tsx`), reviewed at game 66's final state at 1440 px and 390 px.
Its numbers are right, but:

1. **The chart is small for the space.** The tab is 481 px tall on a 900 px screen because the lead tracker is fixed
   at 280 px. The browser test pins that height: "fixed-height lead tracker", chart exactly 280 px, tab at most 500 px.
2. **You can't read the chart.** Nothing gives the score at a given moment. The dashboard's Score evolution has a
   readout under the pointer or keyboard focus; this chart has none.
3. **Only each team's best run shows.** The dashboard counts runs from 5-0 (`RUN_POINTS`); here only PAR's 9-0 and
   CZV's 11-0 appear.
4. **Nothing shows scoring droughts:** a team's longest stretch without a point.
5. **Lead changes and ties are only numbers.** The strip says 2 and 3, but the chart doesn't show where they happened.

## The fix

All from play-by-play the page already has; nothing new is fetched.

- **A taller chart on desktop.** From `sm`, the lead tracker's height is `clamp(280px, 100dvh − the space above and below
  it, 480px)`, as CSS. The space is measured once at 1366 × 768 and 1600 × 900, with the tab strip scrolled to the top
  as opening a tab does. With the strip, time leading, and runs list, the tab still fits the screen below the tab
  strip. The chart keeps drawing at its measured width and height, as it does for width now. Phones keep their current
  shape.
- **Readout.** Pointing at the chart, or focusing it and pressing ← →, picks the nearest basket.
  - A vertical guide line goes through it, and the line above the chart, where time leading's labels are, reads
    "Q3 4:12 · 56-38 · PAR +18" ("Tied 40-40" when level).
  - Leaving the chart or blurring it brings time leading back.
  - The chart becomes focusable (`tabIndex=0`) with its existing label, as the dashboard chart does.
  - `gameFlow`'s points gain each basket's score, period, and clock.
- **All runs of 5-0 or more.**
  - `gameFlow` returns `allRuns`: every run that reached `RUN_POINTS`, at its final size, from its first basket to its
    last, in game order.
  - Each one draws as a bar in the lane under the chart. The best run per team keeps its label as now; other bars
    have a `<title>` ("PAR 7-0 · Q1 6:10 – Q1 4:02").
  - Below the chart, a "Runs" line lists them in order, each in its team colour: "PAR 9-0 · Q2 7:58 → 38-21".
  - Each team's best run stays the largest of its runs. A unit test checks this in every recording.
- **Scoring droughts.** `gameFlow` returns each team's longest stretch of game time without a point.
  - A stretch runs from its last score, or tip-off, to its next score, or to the end of the game so far. Free throws
    count as points.
  - Two cells join the strip: "PAR longest drought" "3:41", detailed "Q2 5:12 – Q2 1:31".
  - The strip becomes 2 columns on phones, 4 from `sm`, and 8 from `xl`. At `lg` (1024 px) eight columns cut the
    details, a finding of the small-screens test. The drought detail may wrap to a second line on a phone.
  - Before tip-off both cells read "-" like the others.
- **Lead changes and ties on the chart.** Each lead change draws a short tick across the zero line in the new leader's
  colour; each tie draws a small grey dot on it. The counts match the strip. They use the same `keyMoments` that the
  strip counts.

Must not break:
- the strip's existing values and details;
- the time-leading bar;
- the peaks, period scores, and the best-run labels and their placement (`runLabelSides`);
- the empty state before tip-off;
- no page scroll at 390 px;
- the dashboard's Score evolution and its runs.

## Build steps

- [x] 1. **Flow data.** Extend `frontend/src/lib/flow.ts`:
  - points gain score, period, and clock;
  - `allRuns`;
  - `droughts` (per team: seconds, from, to);
  - `marks` (lead changes and ties with their game time).
  - Add unit tests in `tests/flow.test.ts`:
    - game 66's runs list and droughts;
    - best runs equal the largest of `allRuns` in every recording;
    - marks match the strip's counts.
  - **Done when:** those tests pass.
- [x] 2. **Chart.** Add the taller height, the run bars and runs line, and the lead change and tie marks.
  - **Done when:**
    - at 1600 × 900 the chart is taller than 280 px and at most 480 px, and the tab fits below the tab strip;
    - at 1366 × 768 the same holds;
    - at 390 px the chart keeps its shape;
    - game 66 shows every 5-0+ run as a bar and in the list, 2 lead-change ticks, and 3 tie dots.
- [x] 3. **Readout.** Add the pointer and keyboard readout with the guide line.
  - **Done when:** hovering, or focusing and pressing →, shows "Q… · …-… · … +…"; leaving or blurring brings time
    leading back.
- [x] 4. **Strip.** Add the two drought cells and the new column counts.
  - **Done when:** game 66's strip shows both droughts with their details, and Pregame shows "-" in all 8 cells.
- [x] 5. **Browser test.** Update the Game flow test:
  - replace the fixed 280 px and 500 px limits with "taller than 280 px, at most 480 px, and the tab fits the screen";
  - expect 8 strip values;
  - check the runs list, the marks, the readout by pointer and keyboard, and droughts.
  - **Done when:** it passes, as do the small-screens test and the em-dash test.

- [x] 6. **Review change: only the best run and longest drought, in their own lanes.** Requested in review: the 12
  run bars and the Runs line crowd the chart, and run labels can overlap.
  - **Removed:** the other run bars, the Runs line, and `allRuns`. The data keeps only what is shown.
  - **Desktop (from `sm`):**
    - a lane above the plot holds each team's best run as a bar from its first basket to its last, labelled "9-0";
    - a lane below the plot, above the period labels, holds each team's longest drought as a bar from its start to its
      end, labelled "4:55";
    - each lane has a small name at the left ("Runs", "Droughts") and places its labels with `runLabelSides`, so
      labels within a lane don't collide.
  - **Phones:** the chart draws neither lane. Four lines under it give, per team:
    - the best run: "PAR 9-0 run · Q1 00:11 → Q2 07:58 · 29-21 → 38-21";
    - the longest drought: "PAR 4:55 drought · Q4 03:04 → OT1 03:09 · 75-77 → 77-79".
    - The score shown is the one before the run's first basket or at the drought's start, then the one after the run's
      last basket or the basket that ended the drought.
  - The peaks, the lead change and tie marks, the readout, and the strip stay.
  - **Done when:**
    - the Game flow browser test finds two run bars and two drought bars on desktop, and no Runs line;
    - at 390 px it finds no lane bars and the four text lines;
    - the unit tests cover the runs' and droughts' starting scores;
    - it passes with the small-screens and em-dash tests.

## Verify

- `node --import tsx --test tests/flow.test.ts` and the Game flow, small-screens, and em-dash browser tests pass;
  `npm run typecheck` and `npm run lint` are clean.
- On the dev server, Game flow at Final state:
  - the chart fills the screen;
  - moving over it shows the score at each basket;
  - every 5-0+ run is a bar and in the Runs line;
  - ticks and dots sit on the zero line;
  - the strip shows both droughts.
- At Pregame the strip reads "-" and the tracker waits for tip-off.


<!-- blueprint:completion {"schemaVersion":2,"specBytes":7510,"specSha256":"323ca22b9dd85d96e43f8ebbbe31d1475d71da3a30d37abbf3301c85259d9dec","branch":"refs/heads/fix/game-flow-polish","head":"ab4da20f772bd7b41f71e0a38bfa27b1ef68f04e","baseRef":"refs/heads/main","baseCommit":"ab4da20f772bd7b41f71e0a38bfa27b1ef68f04e","sourceTree":"25228123ef8cb74ef6d69b20f610501601721f0b","landing":"local-merge","absentOptional":[]} -->
