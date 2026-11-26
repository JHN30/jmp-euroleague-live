# Fix: Rotations polish

**Type:** Fix
**Status:** verified
**Branch:** fix/rotations-polish

## The problem

The Rotations tab (`frontend/src/components/RotationsTab.tsx`, data in `frontend/src/lib/rotations.ts`), reviewed at
game 66's final state at 1440 px and 390 px:

1. **Phones scroll sideways.** The timeline has `min-w-[34rem]`, so at 390 px MIN and +/- start off screen and only
   about Q1-Q3 shows.
2. **Lineup rows look half-highlighted.** The minutes tint sits behind the names and stops partway through the text,
   worst on phones, where the names wrap.
3. **Lineup names are long.** "A. Pajola · A. Lakic · …" wraps on phones and nearly fills a desktop row.
4. **Starters aren't marked.** Players are sorted by minutes only; the box score shows starters, then a Bench row.
5. **The key is hidden.** Dots, ticks, and the red fifth-foul tick are explained only behind the (i); the detail line
   under the chart is empty until a bar is hovered.

Ideas from the review, also in scope:

6. Hovering, focusing, or tapping a lineup shows it on the chart.
7. Each lineup shows its points for and against.
8. Each player gets an on/off figure.

## The fix

All from the play-by-play and box score the page already has; nothing new is fetched.

- **Phone rows (below `sm`).** Each player is two lines:
  - name, MIN, +/-, and on/off on the first;
  - the bar at full width under them.
  - The period labels sit above the bars the same way.
  - The timeline loses `min-w-[34rem]` and its scroll box: from `sm` the bar column is wide enough (about 380 px at
    640 px). No sideways scroll at 320-1024 px.
  - Each row becomes its own grid: a subgrid of the four (now five) timeline columns from `sm`, and
    `[1fr_auto_auto_auto]` with the bar spanning the row on phones.
- **Lineup rows.**
  - A thin bar (2 px, team colour) under each row shows its minutes against the top five's. It replaces the tint
    behind the text.
  - Names are surnames only ("Pajola · Lakic · Vildoza · Hayes · Jones"); a surname shared by two players on the
    team keeps its initial. The full names stay in the tooltip.
  - Each row reads `6:42 · 18-20 · −2`: time, points for-against while that five was on court, and +/-.
    `Lineup` gains `pointsFor`, `pointsAgainst`, and `spans` (its stretches on court, in game seconds).
- **Starters first.**
  - Rows go starters by minutes, then a "Bench" divider row (the box score's `micro-label` style), then bench players
    by minutes, then DNP.
  - Without starters known (no `starter` flags), it keeps the minutes order with no divider.
  - The sort moves into `rotations()`.
- **Visible key.** When nothing is selected, the line under each chart shows a short key:
  - a dot for a basket (bigger means more points);
  - a tick for a foul;
  - a red tick for the fifth;
  - "hover or tap a bar or lineup for details".
  - Selecting a stint or lineup replaces it with that item's detail, as now.
  - The (i) keeps the longer text, with on/off added.
- **Lineup on the chart.**
  - Each lineup row becomes a button. Hover, focus, or tap selects it; leaving or blurring clears it, except after a
    tap, which stays until the next tap.
  - Selecting it:
    - fades the other players' rows to 40 %;
    - shades that five's stretches on court in every bar track;
    - shows "Pajola · Lakic · … : 6:42 on court, 18-20, −2" in the detail line.
- **On/off.**
  - Per player who played: the team's margin with them on court minus the margin with them off. The margin on court
    is the sum of their stints' +/-; the margin off is the team margin so far minus that.
  - It's a new column after +/-, headed "ON/OFF", in the same green/red tones, with "-" for DNP.
  - `PlayerRotation` gains `onOff: number | null`.

Must not break:
- minutes matching the box score;
- stints, points per stint, plus/minus, marks, and the open-stint styling while live;
- the minutes-check badge and the empty state before tip-off;
- both teams on one screen at 1600 × 900 (side by side) and 1366 × 768 (stacked) per the browser test;
- the 40 px tap rule (stints stay exempt as chart marks; lineup buttons are 40 px tall below `xl` like the box score's
  sort buttons);
- no em dashes.

## Build steps

- [x] 1. **Data.** In `frontend/src/lib/rotations.ts`:
  - order the players: starters first, then bench, then DNP;
  - give `Lineup` `pointsFor`, `pointsAgainst`, and `spans` (merged adjacent stretches), and surname labels;
  - give `PlayerRotation` `onOff`.
  - Unit tests in `tests/rotations.test.ts`:
    - the order in game 66;
    - every recording: a lineup's for-against equals its +/-, and its spans add up to its seconds;
    - on/off for game 66's top player;
    - the live fixture's lineups gain for-against and spans.
  - Done when `node --import tsx --test tests/rotations.test.ts` passes.
- [x] 2. **Timeline layout.** In `RotationsTab.tsx`:
  - per-row grids (two lines on phones, subgrid from `sm`);
  - the ON/OFF column;
  - the Bench divider;
  - no scroll box.
  - Done when 390 px shows MIN, +/-, and ON/OFF without sideways scroll, and 1440 px looks as before plus the new
    column and the divider.
- [x] 3. **Lineups and key.**
  - lineup rows as buttons, with the thin minutes bar, surnames, and for-against;
  - selecting one fades the rows and shades the spans;
  - the key line when nothing is selected.
  - Done when hovering or tapping a lineup shades its stretches and fades the rest, and leaving clears it.
- [x] 4. **Browser tests.** Update the Rotations test in `tests/browser.test.ts`:
  - new order;
  - on/off values;
  - lineup for-against;
  - lineup selection shading (`data-testid=lineup-span`) and fading;
  - the key line text;
  - no sideways scroll in the timeline at 390 px.
  - Done when the Rotations, small-screens, and em-dash browser tests pass.

## Verify

- `npm run typecheck`, `npm run lint`, `node --import tsx --test tests/rotations.test.ts`, and the Rotations,
  small-screens, and em-dash browser tests.
- Game 66 → Final state → Rotations:
  - at 1440 px: starters, Bench, then bench players; ON/OFF column; lineups with for-against and a thin bar.
    Hovering a lineup shades when it played and fades the others.
  - at 390 px: two-line rows with no sideways scroll; tapping a lineup shades it.


<!-- blueprint:completion {"schemaVersion":2,"specBytes":6304,"specSha256":"68f4dbb8c6921121315955db5cdb0ac96ef35998c47bdc368744eaf7a04db5a4","branch":"refs/heads/fix/rotations-polish","head":"09ce7dbbd27d043f3f85b09879b361840b1541db","baseRef":"refs/heads/main","baseCommit":"09ce7dbbd27d043f3f85b09879b361840b1541db","sourceTree":"f2bc3f2e6a058713a9561912eac9c2a752894fe0","landing":"local-merge","absentOptional":[]} -->
