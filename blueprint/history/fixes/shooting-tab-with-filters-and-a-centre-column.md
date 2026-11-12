# Fix: Shooting tab with filters and a centre column

**Type:** Fix
**Status:** verified
**Branch:** fix/shooting-tab-with-filters-and-a-centre-column

## The problem

The Shooting tab (`Shooting` in [DetailPage.tsx](../../src/components/DetailPage.tsx), drawing
[ShotZones.tsx](../../src/components/ShotZones.tsx) or [ShotChart.tsx](../../src/components/ShotChart.tsx)) is 774 px
tall in Zones and 802 px in Chart at 1600 x 900 (game 66, final state). The courts are already sized to the window
height, so the height is not the main fault. The faults are:

- **Wasted width.** The two courts take 1,306 px of a 1,516 px panel; the rest is empty margin left and right, and
  nothing sits between the courts.
- **Tall team headers.** Each court has a 64 px header: a name line, then 2PT, 3PT, and eFG% on their own lines.
- **A legend line under the chart** (28 px) that says what a dot and a cross mean.
- **Nothing to explore.** The courts show every shot of the game at once. You cannot see one player's shots, one
  period's shots, or how the two teams compare by area without counting zones by eye.

## The fix

Display only: no server, model, or adapter changes. It applies wherever `Shooting` is drawn: the Shooting tab and
the dashboard's Shooting detail view. The dashboard's own small court panels are not touched.

Target: the tab is no taller than 640 px at 1600 x 900 and 580 px at 1366 x 768 in both views, with the new centre
column and filters on it.

1. **Three columns from `xl`** (1280 px): home court, a centre column (at least 16rem wide), away court. The courts
   keep their shape and shrink to what the height target and the remaining width allow. Below `xl` the courts stay
   side by side from `md` with the centre column under them, and everything stacks on phones.
2. **One-line team header.** Team code in the team colour, then "2PT 26-38 (68.4%)", "3PT 7-27 (25.9%)", and
   "eFG 56.2%" on the same line. The full team name moves to the code's `title`. It keeps the `team-shooting` hook
   and its three `dd` values.
3. **Legend behind the info mark.** "Dot made, cross missed" joins the panel note next to the title; the line under
   the chart goes.
4. **Period filter (new).** A row of chips next to the Zones/Chart switch: "All", then one per period played ("Q1"
   to "Q4", "OT1"). Choosing a period shows only that period's shots on both courts, in both views. A shot's period
   comes from its game minute (1 to 10 is Q1, 41 to 45 is OT1).
5. **Player filter (new).** The centre column lists each team's shooters with field goals made and attempted
   ("C. Jones 7/15"), most attempts first. Clicking a player shows only that player's shots on that team's court;
   the other team's court is unchanged. Clicking the player again, or "All players", clears it. One player per team
   can be chosen, and it combines with the period filter. A player's row dims to "0/0" in a period without shots.
6. **Shooting by area (new).** Above the shooter lists, five comparison rows built from the zones, each with made
   and attempted beside its percentage and the better side marked:

   | Row | Zones |
   | --- | --- |
   | At the rim | Restricted area |
   | Paint | In the paint |
   | Mid-range | The five mid-range zones |
   | Corner 3 | Left and right corner 3 |
   | Above-the-break 3 | Wing 3, top of the key 3, deep 3 |

   The rows follow the period filter, not the player filter (they compare the two teams).
7. **Header follows the filter.** With no filter the team header shows the box score totals, as today. With a period
   or player chosen it shows the same three figures worked out from the chosen shots, and the panel note says what
   is chosen ("Q3", "C. Jones").

Kept as they are:

- The Zones/Chart switch, its memory across tabs, and the click-free courts on this tab.
- The zone table for screen readers, the "without a location not shown" note, and the empty states.
- Hooks: `shooting-switch`, `zone-courts`, `zone-court`, `shot-chart`, `shot-court`, `shot-markers`, `team-shooting`.

Must not break:

- The dashboard's shooting panels and their own switch.
- With no filter, each court shows exactly the shots it shows today (the located-shots count test).
- No page-wide horizontal scroll at 390 px.
- Filters reset when another game is opened.

## Build steps

- [x] **Step 1 - Filter and area logic.** In `src/lib/shots.ts`: a shot's period from its minute, the periods played,
      each team's shooters with made and attempted, the filter itself, the five area rows, and the three header
      figures from a set of shots.
      *Done when:* unit tests in `tests/shots.test.ts` pass: on game 66 the periods are Q1 to OT1 and every shot's
      period agrees with the play-by-play period of a play by the same player at the same clock; shooters' made and
      attempted add up to the team's located and unlocated field goals; the five areas add up to the located field
      goals; header figures from all shots equal the box score's 2PT and 3PT.
- [x] **Step 2 - Layout.** Changes 1, 2, and 3, with the centre column holding the area rows.
      *Done when:* at 1600 x 900 and 1366 x 768 the tab is within the height targets in both views, the courts are
      level, and the centre column sits between them.
- [x] **Step 3 - Filters.** Changes 4, 5, and 7.
      *Done when:* on game 66 at the final, choosing "Q1" leaves only Q1 shots on both courts (marker counts match
      the unit-tested counts) and in the zones; choosing a home shooter leaves only that player's markers on the
      home court and all of the away team's; the header shows the chosen shots' figures; clearing restores the
      full counts.
- [x] **Step 4 - Browser tests.** Update the Shooting checks in the playback test
      ([browser.test.ts:228](../../tests/browser.test.ts#L228)) for the one-line header, and add a Shooting test for
      the height targets, the centre column, both filters in both views, and no horizontal scroll at 390 px.
      *Done when:* the new test, the playback test, the live polling test, and the detail views test pass.

## Verify

- `node --import tsx --test tests/shots.test.ts tests/zones.test.ts`
- `npm run build`, then `node --import tsx --test tests/browser.test.ts`
- By eye on game 66 (`npm run dev`): Shooting at "Final state" fits one screen in both views; pick "Q4" and a
  player and check the courts, the header, and the area rows change as described; open the dashboard's Shooting
  detail view and check it looks the same.


<!-- blueprint:completion {"schemaVersion":2,"specBytes":6513,"specSha256":"cd85ba8265d69704c50abc920eb964a27010cdf21615b95d521fb7581b56ddad","branch":"refs/heads/fix/shooting-tab-with-filters-and-a-centre-column","head":"76d9f7e0db185bf092912138eacb9aec7587607f","baseRef":"refs/heads/main","baseCommit":"76d9f7e0db185bf092912138eacb9aec7587607f","sourceTree":"7859521cc62f5c0610e713f1b2ad6d24abdd8bef","landing":"local-merge","absentOptional":[]} -->
