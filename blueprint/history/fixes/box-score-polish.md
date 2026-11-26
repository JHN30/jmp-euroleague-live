# Fix: Box score polish

**Type:** Fix
**Status:** verified
**Branch:** fix/box-score-polish

## The problem

The Box score tab (`frontend/src/components/BoxScoreTab.tsx`), reviewed at game 66's final state at 1440 px and 390 px:

1. **On-court dots stay after the final buzzer.** At Final state each team still shows 5 green dots. They come from
   the last lineup: the feed's `playing` flag stays set after the game.
2. **Starters are mixed in with the bench.** Rows follow the feed's jersey order (`boxOrder`), and starters only get a
   trailing "*".
3. **The table is stretched across the panel on desktop.** At 1366 px it is 1282 px wide: a 250 px name column and
   stat columns 50–90 px wide, so the eye travels far from a name to its PIR or +/−.
4. **The most-read stats are off-screen on phones.** At 390 px the first screen shows MIN, PTS, 2PT, 3PT, and FT;
   REB, AST, and PIR need a sideways scroll.
5. **Each table names its team only by its code** ("PAR") in the corner cell.
6. **Foul trouble doesn't show.** A player on 4 fouls looks like any other, and nothing marks a player who fouled out.
7. **No sorting.** Nothing lets you see who led a column without scanning it.

## The fix

- **No dots once the game is over.** Hide the on-court dot when the phase is `final` or `finalizing`. The legend keeps
  "● On court", which still applies during play.
- **Starters, then bench.** `boxOrder` becomes three groups:
  - the starters (`starter`) in the feed's order;
  - the bench in the feed's order;
  - players who did not play, last as now.
  - A thin "Bench" row (micro-label, spanning the table) separates the starters from the bench, and the "*" goes. The
    legend drops "* Starter".
- **A narrower table on desktop.** While the tables are stacked (`lg` to `2xl`), each table is capped at 64rem and
  starts at the left; the rest of the panel stays empty. Side by side (from `2xl`) is unchanged.
- **Phone column order.** Below `sm` (640 px) the Traditional view's columns read MIN, PTS, REB, AST, then 2PT, 3PT,
  FT, OREB, DREB, STL, BLK, TO, PF, PIR, +/− (PIR before +/− as on desktop; step 8). Desktop keeps the current order.
  The Advanced view is unchanged. The order comes from `useMediaQuery`, as the dashboard does.
- **Team name and score in the corner cell.** From `lg`, the corner cell that now reads "PAR" shows the team's name
  (abbreviated name when the clubs list gives one, else the full name) and its points, "Partizan Mozzart Bet Belgrade
  · 85", in the team colour. It wraps inside the cell rather than widening the column. Below `lg` the code stays: the
  team switch already names the team.
  - This adds no height. The panel has 89 px to spare at 1366 × 768 (679 px tall), and the two Bench rows use about
    42 px of it.
- **Foul trouble.** In the PF cell:
  - amber (`text-warning`) at 4 fouls;
  - red (`text-error`, bold) for a player fouled out or ejected, with the title "Fouled out" or "Ejected".
  - "Fouled out" comes from `foulIncidents` (the Overview's rule, so technicals count). In game 89, Eugene Omoruyi shows
    red with 4 in the box score's PF.
  - Incidents gain the play's `playerId` so they match box score rows by id.
- **Sortable columns.** Each stat header is a button.
  - Clicking one sorts both tables by that column, highest first. Ties keep the normal order. "Did not play" rows stay
    last, and the Bench row hides while a sort is on.
  - Clicking the same header again returns to the normal order; clicking another switches to it.
  - Made/attempted columns sort by made, then by attempted. MIN sorts by time played. "—" sorts last.
  - The sorted header shows ▼ and `aria-sort="descending"`. The sort lasts while the tab stays open and resets with
    the view (Traditional/Advanced).
  - It works on phones too. Below `xl` (1280 px) each heading button is at least 40 × 40 px, the small-screen tap
    target rule (feature 40); from `xl` the headings stay compact so both teams still fit 1366 × 768.

Must not break:
- both teams on one screen at 1366 × 768 and 1600 × 900 (side by side at 1600), in both views;
- no sideways table scroll on desktop, and no page scroll at 390 and 1024 px;
- the change highlights; the leader colours; muted zeros; the DNP rows; the team switch on phones;
- the view kept across tabs.

## Build steps

- [x] 1. **Order and dots.** Change `boxOrder` and add the Bench row, drop "*", and hide dots once the game is over.
  Update `tests/boxstats.test.ts`.
  - **Done when:** the unit test passes (starters, bench, DNP); at game 66's final state PAR lists its five starters
    (C. Jones, E. Thompson, N. Tanaskovic, A. Pajola, J. Lauvergne) above "Bench", and no dots show.
- [x] 2. **Desktop width and corner cell.** Cap the stacked tables' width, and show the name and score in the corner
  cell from `lg`.
  - **Done when:** at 1366 px each table is at most 1024 px wide and reads "Partizan Mozzart Bet Belgrade · 85" and
    "Crvena Zvezda Meridianbet Belgrade · 82" in the corner; the panel still fits 768 px.
- [x] 3. **Phone column order.** Reorder the Traditional columns below `sm`.
  - **Done when:** at 390 px the headers read MIN, PTS, REB, AST, PIR, 2PT, …; at 1366 px they are unchanged.
- [x] 4. **Foul trouble.** Add `playerId` to foul incidents and colour the PF cell.
  - **Done when:** in game 66 L. Stevens's PF is red with the title "Fouled out", and any 4-foul player's PF is amber;
    a unit test checks `playerId` on incidents.
- [x] 5. **Sorting.** Add a pure sort helper in `frontend/src/lib/boxstats.ts` with unit tests (numbers, made/attempted,
  minutes, "—", DNP last, ties keep order), then the header buttons.
  - **Done when:**
    - the unit tests pass;
    - clicking PTS orders PAR by points (C. Jones 26 first) and hides the Bench row;
    - clicking PTS again restores the starters-then-bench order.
- [x] 6. **Browser test.** Update the box score test for the new order, Bench row, corner cell, and phone column order.
  Add the dots at Final, the PF colours, and sorting.
  - **Done when:** the box score browser test and the other tests that open Box score pass.

- [x] 7. **Review change: the Bench label stays put on phones.** Requested in review.
  - The Bench row was one cell spanning the whole table. The sticky first-column rule applied to it, but a sticky cell
    as wide as the table has no room to stick, so it scrolled away.
  - It is now a "Bench" cell in the frozen name column plus one empty cell spanning the rest.
  - **Done when:** the box score browser test scrolls the phone table sideways and the Bench label stays at the same
    position; it passes, as does the small-screens test.
- [x] 8. **Review change: PIR in its desktop place on phones.** Requested in review. The phone order is MIN, PTS,
  REB, AST, then the rest in the desktop order, so PIR stays just before +/−.
  - **Done when:** the box score browser test reads that order at 390 px and passes.

- [x] 9. **Review change: plain dashes.** Requested in review.
  - Box score cells show "-" where the shared helpers give "—": nothing to divide by, and no plus-minus.
  - The Advanced legend reads "A dash (-) means nothing to divide by".
  - The helpers keep "—" for the other tabs that use them, and sorting and colours read the values as before.
  - **Done when:** the box score browser test finds no em dash and some plain dashes in either view's cells, and passes.

## Verify

- `node --import tsx --test tests/boxstats.test.ts tests/quarters.test.ts` and the box score browser test pass;
  `npm run typecheck` and `npm run lint` are clean.
- On the dev server, Box score at Final state:
  - no green dots;
  - starters first, then "Bench";
  - the team name and score in each table's corner;
  - L. Stevens's PF in red;
  - clicking PTS sorts and clicking it again restores the order.
- At 390 px: MIN, PTS, REB, AST, PIR are the first columns, and sorting works.


<!-- blueprint:completion {"schemaVersion":2,"specBytes":7943,"specSha256":"8eab8ecf194b806e793c36bec47f086290fc902ef397a53e64c8371e74f6a97f","branch":"refs/heads/fix/box-score-polish","head":"b0132f1997982ea486ff96e86a6bb363cb09201e","baseRef":"refs/heads/main","baseCommit":"b0132f1997982ea486ff96e86a6bb363cb09201e","sourceTree":"c7514d7eb4ec4ba12bf242f841f6942e8ebe9369","landing":"local-merge","absentOptional":[]} -->
