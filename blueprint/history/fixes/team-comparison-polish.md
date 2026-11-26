# Fix: Team comparison polish

**Type:** Fix
**Status:** verified
**Branch:** fix/team-comparison-polish

## The problem

The Team comparison tab (`frontend/src/components/TeamComparisonTab.tsx`, data in `frontend/src/lib/comparison.ts`, rows
drawn by `Compare` in `frontend/src/components/charts.tsx`), reviewed at game 66's final state at 1440 px and 390 px:

1. **Phones scroll a long way.** Below 640 px every row takes two lines (label, then both values), so the tab is about
   2,400 px tall.
2. **The points bars show only colours on phones.** The 2PT/3PT/FT labels are hidden below 640 px.
3. **Starters vs bench is hard to scan.** Eight rows alternate "Starters' points", "Bench points", "Starters'
   assists"…
4. **Team fouls usually repeats Fouls committed** (25 / 20 and 25 / 20 here).
5. **The longest drought has no time**, unlike Largest lead and Biggest run. The tab also has its own drought function
   (`longestDroughts`), separate from Game flow's `gameFlow().droughts`. They agree today, but there's no need for two.

Ideas from the review, also in scope:

6. A "Biggest edges" line at the top.
7. Tapping a box-score stat shows who drove it.
8. Game control comes second on phones.

## The fix

All from data the page already has; nothing new is fetched.

- **One-line rows on phones.**
  - `Compare` gains a `compact` option, used only by this tab; the Overview's team stats and Shooting keep their
    layout.
  - With it, below `sm` each row is one line: label on the left, then the home and away values in two right-aligned
    columns (about 3.5 rem each).
  - A row's detail (e.g. "33/65", "Q3 08:55") goes under its value in small text.
  - The "better" dot stays beside the value, and the thin share bar stays under the row.
  - Each panel gets a header line with the two team codes over the value columns, on phones only.
  - From `sm` rows look as now.
- **Points bars on phones.** Under each team's bar, a text line "2PT 52 · 3PT 21 · FT 12", phones only. The bar
  labels from `sm` are unchanged.
- **Starters vs bench as a small table.**
  - Columns: Starters PAR / CZV, then Bench PAR / CZV, under a two-line header.
  - Rows: Points, Rebounds (new), Assists, Steals, Turnovers.
  - The better value in each pair gets the dot (lower for turnovers).
  - `comparisonGroups` returns the units as data (`units`); the group keeps its title and note. Team turnovers stay
    out of both units, as now.
- **Team fouls** shows only when it differs from Fouls committed for either team. The asterisk note still explains
  why it would.
- **Drought time.**
  - Longest scoring drought takes `gameFlow().droughts`.
  - The row becomes "Longest drought" with its start as the detail: "4:55 from Q4 3:04".
  - The full span ("Q4 03:04 → OT1 03:09") wrapped the row to three lines at 1366 px, which broke the one-screen fit,
    so only the start is shown; the length gives the end.
  - `longestDroughts` and its unit test are removed. The flow tests already cover droughts.
- **Biggest edges.**
  - The "PAR vs CZV" heading becomes "PAR vs CZV · Biggest edges: CZV bench 57-42 · PAR paint 46-34 · CZV free throws
    20-12", each code in its team colour.
  - It shows the three largest point differences among: paint, fast breaks, second chances, off turnovers, bench,
    threes, and free throws.
  - A difference of 0 is skipped, and there are fewer than three when not enough differ. Ties keep that order.
  - It wraps on phones.
  - `comparisonGroups` returns `edges`.
- **Who drove it.**
  - These rows carry `leaders`, each team's top two players for that stat from the box score:
    - offensive, defensive, and total rebounds;
    - assists, steals, turnovers, blocks, fouls committed, and PIR.
  - Players with 0 are left out, and ties go by box order.
  - Tapping or clicking such a row (it becomes a button) opens one line under it, "C. Jones 7 · A. Lakic 6 | S.
    Ojeleye 9 · J. Nwora 6", in team colours. Tapping again closes it. One row is open at a time per panel.
  - It's not shown on hover, so desktop heights stay put.
- **Order on phones and at `lg`** (below `xl`):
  1. Where the points came from;
  2. Game control;
  3. Four factors;
  4. Efficiency;
  5. Rebounds, ball control, and fouls;
  6. Starters vs bench.

  The three columns from `xl` stay as they are.

Must not break:
- every figure's value;
- the better-side dots;
- the shared Lead changes · Ties line;
- the three level columns fitting one screen at 1366 × 768 and 1600 × 900 (the browser test's height cap of 560 px);
- no sideways scroll at 320-1024 px;
- 40 px tap targets below `xl` (rows that open become 40 px tall there);
- the Overview's and Shooting's use of `Compare`;
- the empty state;
- no em dashes.

## Build steps

- [x] 1. **Data.** In `frontend/src/lib/comparison.ts`:
  - `units` (five stats, starters and bench per team);
  - `edges`;
  - `leaders` on the listed rows;
  - Team fouls only when it differs;
  - the drought from `gameFlow` with its start as the detail;
  - remove `longestDroughts`.
  - `StatRow` gains `leaders?: [string, string]`.
  - Unit tests in `tests/comparison.test.ts`:
    - game 66's edges, units, drought detail, and Total rebounds leaders;
    - in every recording: units add up to team totals less team turnovers, and leaders never exceed the team value;
    - Team fouls hidden when equal.
  - Done when `node --import tsx --test tests/comparison.test.ts` passes.
- [x] 2. **Rows and bars.**
  - `Compare`'s `compact` phone layout and the opening leaders line;
  - the phone points text;
  - the `UnitsTable`;
  - the edges heading;
  - the phone order.
  - Done when 390 px shows one-line rows, the points text, the table, and Game control second; and 1440 px looks as
    before apart from the table, the edges line, and Team fouls.
- [x] 3. **Browser tests.** Update the comparison checks in `tests/browser.test.ts`:
  - edges text;
  - units table values;
  - opening Total rebounds' leaders;
  - Team fouls absent;
  - drought detail;
  - phone order;
  - one-line rows at 390 px (each `compare-row` at most 2 lines tall, about 40 px).
  - Keep the desktop fit check, with the column-balance unit test updated.
  - Done when the Team comparison, small-screens, and em-dash browser tests pass.

## Verify

- `npm run typecheck`, `npm run lint`, `node --import tsx --test tests/comparison.test.ts tests/flow.test.ts`, and the
  related browser tests.
- Game 66 → Final state → Team comparison:
  - at 1440 px: the edges line, the starters/bench table, no Team fouls row, the drought start, and three level
    columns; clicking Total rebounds shows the leaders.
  - at 390 px: one-line rows with codes over the values, points text under the bars, and Game control second.


<!-- blueprint:completion {"schemaVersion":2,"specBytes":6757,"specSha256":"10b335f889d8860fb0645bcc99887f585b504df0d2d1212fb8ff0eb2d4cb1f45","branch":"refs/heads/fix/team-comparison-polish","head":"4d774f29178fb2bcc9848de977ddc2c7ddd7dd98","baseRef":"refs/heads/main","baseCommit":"4d774f29178fb2bcc9848de977ddc2c7ddd7dd98","sourceTree":"45f91a4a3557d04cb7a427e34a1248862589f480","landing":"local-merge","absentOptional":[]} -->
