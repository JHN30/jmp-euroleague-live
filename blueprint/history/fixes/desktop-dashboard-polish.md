# Fix: Desktop dashboard polish

**Type:** Fix
**Status:** verified
**Branch:** fix/desktop-dashboard-polish

## The problem

On the desktop dashboard (1024 px and wider), checked with game 66 at 1280 × 720, 1600 × 900 and 1920 × 1080:

- **Empty scoreboard.** The scoreboard and Score evolution split the centre column evenly. At 1920 × 1080 the
  scoreboard has about 250 px of nothing between the team names and the period table.
- **Fouls and timeouts.** The period table's numbers aren't the ones fans act on:
  - FLS is the whole-game team foul total (Header `FoultsA/B`; 21 for PAR in Q4).
  - TOUT is timeouts *taken*.
- **Chart caption.** Score evolution's caption repeats the scoreboard ("33 min: PAR 68, CZV 59. PAR leads by 9") when
  nobody is pointing at the chart.
- **Courts.** Both Shooting courts put the basket on the left, so the two halves don't read as one court.
- **Team totals.** The totals line under Key players is 0.6–0.65 rem, hard to read.
- **Key plays.** Rows snap to 48 px, so at 1920 × 1080 a strip of up to 47 px is left empty under the last row.

## The fix

**Team fouls this quarter** (period table, every width).

- FLS shows the team's fouls in the current period, counted from play-by-play.
- What counts, checked against Header's whole-game total in all six recordings (the per-period counts add up to it
  exactly):
  - player fouls: `CM`, `OF`, the player technicals `CMT1`/`CMT2`, and the unsportsmanlike or disqualifying `CMU_*`
    and `CMD*`;
  - not coach or bench technicals (`C`, `B`).
- Overtimes count together with Q4, as in FIBA rules.
- From the 4th foul the team is in the penalty: the cell becomes a warning-tinted pill, so the cue isn't colour alone.
  Its title and screen-reader text say "in the penalty: every further foul gives free throws".
- The FLS heading's title becomes "Team fouls this quarter".

**Timeouts left** (period table, every width).

- TOUT shows the team's timeouts left in the current block, counting its own `TOUT` plays (not `TOUT_TV`):
  - 2 in the first half;
  - 3 in the second half, but at most 2 once Q4's clock is at 2:00 or less;
  - 1 in each overtime.
- Before any play-by-play, both columns read "–".
- The TOUT heading's title becomes "Timeouts left".

**No empty scoreboard.** On the desktop dashboard the scoreboard takes its natural height, and Score evolution takes
the rest of the centre column. The chart already sizes itself to its box.

**Chart facts caption.** While nobody points at or focuses the chart, the caption reads
"Biggest lead PAR +16 (Q3) · CZV +4 (OT1) · Lead changes 2 · Ties 3", from the existing `gameFlow`.

- While pointing or focused, it shows the minute readout as today. Leaving the chart or blurring it goes back to the
  facts.
- The chart's `aria-valuetext` keeps the readout.
- This applies wherever the chart shows (the dashboard and its Score evolution view).

**Away court rotated.** Where both courts show side by side, the away court is rotated 180°, so its basket is on the
right and the two halves read as one full court.

- Where: the desktop columns, and the tablet cards from 640 px.
- Rotating, not mirroring, keeps each team's left and right corners where they really are.
- Labels (zone numbers, "Backcourt") stay upright and readable.
- Shot markers are symmetric, so they need nothing.
- The phone's single court is unchanged.
- How: a `rotate` prop on `ZoneCourt`/`ShotCourt` (through `ShootingPanel`), set by the dashboard.

**Readable team totals.** The desktop Key players totals become a small two-row table: labels over values, at
`text-xs`, like the phone Leaders card. It keeps `data-testid="team-line"` and fits the column at 1024 px.

**Key plays fill the panel.** The panel still shows a whole number of rows (at least two). Each row stretches evenly to
the panel's height divided by that number, so nothing is left under the last row. The list still scrolls inside for
the rest of the 12.

**Must not break:**

- the phone and tablet cards from the last fix (apart from the tablet's rotated away court);
- the dashboard fitting one screen from 1024 × 672;
- the longest-names test;
- the small-screens test;
- both themes; colours from theme tokens only.

## Build steps

- [x] 1. **Fouls this quarter, timeouts left, scoreboard height.**
  - Add `periodFouls` and `timeoutsLeft` to `frontend/src/lib/quarters.ts`, and use them in `PeriodScores`.
  - On the desktop dashboard, the scoreboard wrapper takes its natural height.
  - Tests (`tests/quarters.test.ts`):
    - in every recording, the per-period foul counts summed over the game equal Header's final `fouls` for each team;
    - OT fouls join Q4's count;
    - the penalty starts at 4;
    - timeouts left follow the half, Q4 last-two-minutes and overtime rules on hand-made plays.
  - Browser test: game 66 at its final state shows OT-block fouls and timeouts left, with the penalty pill where a team
    has 4 or more.
  - **Done when:** the tests pass, and screenshots at 1280 × 720 and 1920 × 1080 show no empty band in the scoreboard
    and a taller chart.
- [x] 2. **Chart facts caption.**
  - Browser test: the caption shows the facts at rest; the readout on focus, Home key and pointer; the facts again
    after blur.
  - **Done when:** that test passes, along with the existing lead-readout checks.
- [x] 3. **Rotated away court, readable totals, Key plays fill.**
  - Browser tests:
    - at 1440 px the away court is rotated and its labels are upright (their text is not mirrored or rotated);
    - at 390 px the single court is not rotated;
    - the totals table has the seven labels and fits its panel at 1024 px;
    - at 1920 × 1080 the last Key plays row ends within 2 px of the list's bottom.
  - **Done when:** those tests and the small-screens test pass, and a 1920 × 1080 screenshot shows the full-court
    look.
- [x] 4. **Score evolution stuck small after it disappears and comes back.** Reported in review; it predates this fix.
  - **Problem:** on the desktop dashboard the chart sometimes draws in a small 200 × 150 frame with large text.
    - Reproduced at 1600 × 900: mid-game the chart is 635 × 401; seek to Pregame (the chart is replaced by "Not
      available yet"); seek back, and it is 200 × 150.
    - The same happens live whenever the chart's data briefly goes missing.
    - Cause: `useElementSize` (`frontend/src/element-size.ts`) starts measuring its element once, when the component
      mounts. When the chart's box is removed and a new one mounts, the old box last reported 0 × 0, and nothing
      measures the new box. The chart then uses its 200 × 150 minimum.
  - **Fix:** the hook returns a ref callback, so it measures whichever element is attached and moves to a new one when
    the element changes. Its users (Score evolution, Key plays, the Game flow chart) pass it as `ref` as before.
  - Browser test: at 1600 × 900, mid-game → Pregame → mid-game; the chart's viewBox width matches its box again
    (over 400).
  - **Done when:** that test passes, with the related browser tests.
- [x] 5. **Review changes: panel buttons open the full tabs, 5–0 runs, timeout limits, team colours.** Requested in
  review.
  - **Panel buttons open the full tabs. The detail views are deleted.**
    - Each button names the tab it opens: Summary → **Overview**, Key players / Leaders → **Box score**, Key plays →
      **Play-by-play**, Shooting → **Shooting**, Score evolution → **Game flow**.
    - The button chooses that tab, scrolls the tab strip into view below the sticky header, and focuses the chosen
      tab.
    - Deleted: `DetailPage.tsx`, the `#/dashboard/<view>` hash routes (`frontend/src/detail.ts`,
      `frontend/src/lib/detail.ts`, `tests/detail.test.ts`), the focus return to the opening button, and components
      only the detail views used.
    - An old `#/dashboard/...` link opens the page on the dashboard.
  - **Runs from 5–0:** `RUN_POINTS` goes from 8 to 5. This applies everywhere it is used: the scoreboard's run line,
    the Key plays run tags, and the Play-by-play run tags.
  - **Timeout limit:** the TOUT cell shows timeouts left over the block's limit, e.g. "1/3" or "1/1" in overtime.
    - The limits are FIBA's, which EuroLeague follows: 2 in the first half, 3 in the second, 1 per overtime.
    - Q4's last two minutes still cap what is left at 2.
  - **Team stats in team colours:** in the desktop Key players totals and the phone Leaders totals, the team ahead on
    each stat shows that value in its colour: orange for home, cyan for away.
    - Turnovers: fewer is better.
    - A tie, or a stat without a value, stays plain.
  - **Zone heat maps in team colours:** the away team's zones use the cyan scale, on the dashboard and in the Shooting
    tab. The home team's stay orange.
  - Tests: update the tests that used the detail views, run tags and the TOUT column; add a unit test for which team
    is ahead on a stat, and a browser test that each panel button opens its tab.
  - **Done when:** typecheck, lint, build and the full `npm test` pass, and a desktop screenshot shows the coloured
    totals, cyan away zones, and "1/3"-style timeouts.
- [x] 6. **Review changes: a centred score colon, and short labels before the game header.** Requested in review.
  - **Colon:** the colon between the scores sits on the digits' baseline at a smaller size, so its dots hang low.
    - Measured at 60 px digits, the colon's centre is 12 px (0.2 of the digit size) below the digits' centre.
    - Fix: two dots inside a box as tall as the digits' cap height (0.7 of the digit size, measured for Barlow
      Condensed), sitting on the baseline. The dots are centred on the digits at every size.
    - A screen-reader-only ":" keeps the text "85:82".
  - **Before the game header:** in playback's pregame, Header has not arrived but the box score has.
    - The quarters table falls back to the box score's full team names ("PARTIZAN MOZZART BET BELGRADE"). It will use
      the codes (Header, then the schedule), else "Home"/"Away".
    - The team names fall back to the box score's names before "Home team"/"Away team".
  - Browser test:
    - the colon's dots are centred on the digits within 2 px, and the score text still reads "85:82";
    - at playback's Pregame, the quarters table shows no full team name and the scoreboard shows the box score's names.
  - **Done when:** that test and the related browser tests pass.

## Verify

- `npm run typecheck`, `npm run lint`, `npm run build`, then
  `node --import tsx --test tests/quarters.test.ts tests/browser.test.ts`.
- Manual: `npm run dev` at a desktop width, drag the replay through Q4 into OT1 and check:
  - FLS counts this quarter's fouls and turns into a pill at 4, and keeps counting into OT;
  - TOUT counts down;
  - the chart caption shows the facts, and the readout while pointing at the chart;
  - the away court's basket is on the right;
  - Key plays rows reach the panel's bottom.


<!-- blueprint:completion {"schemaVersion":2,"specBytes":11006,"specSha256":"6b8f1dd7ad8f41b20b35ccfc4b9794911d7005587e91b380eb078222d38ff687","branch":"refs/heads/fix/desktop-dashboard-polish","head":"58ab9253794a5a644b10a052c35ccf2c82fa584a","baseRef":"refs/heads/main","baseCommit":"58ab9253794a5a644b10a052c35ccf2c82fa584a","sourceTree":"809ea8cc96c6ee38137c6caf3fefd551eb7bf593","landing":"local-merge","absentOptional":[]} -->
