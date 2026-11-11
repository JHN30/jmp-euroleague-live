# Fix: Dashboard column headings, fuller team line, and scoreboard names

**Type:** Fix
**Status:** verified
**Branch:** fix/dashboard-column-headings-fuller-team-line-and-scoreboard-names

## The problem

Four things on the dashboard, seen on game 66 (Partizan against Crvena zvezda, two of the longest names in the league):

- **Team code above each column.** Each team column starts with its code as a heading
  ([DashboardTab.tsx:90](../../src/components/DashboardTab.tsx#L90)). The scoreboard between the columns already
  shows which team is left and which is right, so the heading only costs height.
- **Team line is short.** Key players shows FG, 3P, REB, and TO ([boxstats.ts:36](../../src/lib/boxstats.ts#L36)) and
  leaves room on the line for more.
- **`TO` reads as turnovers.** The scoreboard's period table heads its timeouts column `TO`
  ([Scoreboard.tsx:53](../../src/components/Scoreboard.tsx#L53)), while the team line a few centimetres away uses
  `TO` for turnovers.
- **Long team names break the scoreboard.** The name is set large and upper case in a narrow slot beside the crest
  ([Scoreboard.tsx:98](../../src/components/Scoreboard.tsx#L98)). "PARTIZAN MOZZART BET BELGRADE" wraps to four lines,
  "MERIDIANBET" runs into the CZV crest, and at 1024 x 672 the names overlap the period table.

## The fix

Display only: no server, model, or data changes. The dashboard keeps its one-screen height on desktop.

1. **No visible team code above the columns.** The heading stays in the page for screen readers (visually hidden),
   so each column is still labelled; the freed height goes to the panels. Each panel's Details button keeps naming
   its team in its accessible name.
2. **Team line shows seven totals,** in this order: `FG`, `3P`, `REB`, `AST`, `STL`, `BLK`, `TO`, all from the box
   score totals row. It stays on one line; the gap between items tightens where the panel is narrow. Before the box
   score arrives every value is a dash, as today.
3. **The timeouts column is headed `TOUT`,** with the same "Timeouts taken" title. `TO` then means turnovers
   everywhere on the dashboard. The Overview tab already spells "Timeouts" out and is not changed.
4. **Scoreboard team names always fit** (dashboard scoreboard only):
   - Names are shown in title case ("Partizan Mozzart Bet Belgrade"), which is narrower than the feed's upper case.
     Club initials stay in capitals ("FC Bayern Munich", "EA7 Emporio Armani Milan"), and a name that already has
     lower case, as the season schedule's do before the game opens, is shown as it is.
   - The name is set smaller, balanced over at most three lines, and a long word breaks instead of leaving its box.
     The full name is in a `title`.
   - The name never touches the crest, the score, the status chip, or the period table.
   - To make room on desktops narrower than 1536 px (where crest and name stack): each name slot is at least
     5.5rem wide, the crest is smaller, the status chip stays on one line in slightly smaller text, and the block
     has less vertical padding. Below 1280 px the name and the team line are one text step smaller.

Must not break: the one-screen desktop layout and scroll snap; the run line, score-gain badge, and status chip; the
scoreboard on the other tabs and on phones (unchanged); pregame names from the schedule; focus return to the Details
buttons; existing `data-testid` hooks (`team-column-heading` stays on the hidden heading).

## Build steps

- [x] **Step 1 - Hide the column headings.** Make the heading visually hidden and keep its test hook.
      *Done when:* no team code shows above either column, a screen reader still finds both headings, and the three
      panels in each column fill the freed height at 1366 x 768.
- [x] **Step 2 - Seven totals on the team line.** Extend `teamLine` with assists, steals, and blocks, with its unit
      test updated.
      *Done when:* both teams show FG, 3P, REB, AST, STL, BLK, and TO matching the Box score tab, on one line with
      no overflow at 1024, 1366, and 1600 px wide.
- [x] **Step 3 - `TOUT` column.** Rename the heading.
      *Done when:* the period table reads `FLS` then `TOUT` and its values are unchanged.
- [x] **Step 4 - Team names that fit.** Title case, smaller balanced text, at most three lines, no overflow.
      *Done when:* on game 66 at 1024 x 672, 1366 x 768, 1600 x 900, and 1920 x 1080 neither name overlaps the crest,
      score, status chip, or period table, during a stoppage with a long status chip ("Coach's challenge · PAR")
      as well as in play; a browser test asserts the name boxes stay inside the scoreboard and clear of the period
      table at 1024 x 672.

## Verify

- `npm run build`, then `node --import tsx --test tests/boxstats.test.ts tests/browser.test.ts`. Full `npm test`
  once before `/complete`.
- With `npm run dev` (game 66), at the four sizes above: no code above the columns, seven totals per team, `TOUT`
  in the period table, and both names inside their slots at Q4 01:13 (the coach's challenge) and at the final.
- At 390 px: no horizontal page scroll.
