# Fix: Team comparison traditional and advanced

**Type:** Fix
**Status:** verified
**Branch:** fix/team-comparison-traditional-and-advanced

## The problem

The Team comparison tab (`frontend/src/components/TeamComparisonTab.tsx`, data in `frontend/src/lib/comparison.ts`) has
six panels in three level columns, sized to fit one 1366 × 768 screen. That cap leaves out stats the box score and
play-by-play already hold, and the panels mix kinds: shooting percentages sit under "Efficiency", counting stats and
rates share "Rebounds, ball control, and fouls". A reference layout the user likes groups them as Traditional and
Advanced, with more stats per group (without its season averages).

## The fix

All from data the page already has; nothing new is fetched. The styling stays: one-line rows, the dot on the better
side, thin share bars, the tap-for-top-players line, and the units table.

**Layout.**
- Two labelled columns, **Traditional** and **Advanced** (a `micro-label` heading over each), from `lg`. The last panel
  in each column stretches so both end level.
- Below `lg` one column: Traditional's panels, then Advanced's, each under its heading. This replaces the phone order
  from the last fix (points first, game control second).
- The one-screen fit at 1366 × 768 and 1600 × 900 is dropped. The two columns stay roughly level in lines (unit test).

**Traditional** (new rows in bold):

| Panel | Rows |
|---|---|
| Shooting | Field goals %, Two-pointers %, Three-pointers %, Free throws %, each with made/attempted as now |
| Rebounds | Offensive, Defensive, Total rebounds |
| Ball and defense | Assists, Turnovers (**team turnovers as the detail, "3 team", when above 0**), Steals, Blocks, **Blocks against**, Fouls committed, **Fouls drawn**, Team fouls (only when it differs, as now) |
| Where the points came from | The points bars, Points in the paint, Fast-break, Second-chance, Points off turnovers, **Bench points** |
| Starters vs bench | The units table, unchanged |

**Advanced** (new rows in bold):

| Panel | Rows |
|---|---|
| Efficiency | Possessions, Points per 100 possessions, **Net rating** (own minus opponent's points per 100, signed: "+5.2"), True shooting %, **Points per shot** (field-goal points ÷ FGA, two decimals), PIR |
| Four factors | Effective FG %, Turnover %, Offensive rebound %, Free-throw rate, then a **summary line "CZV +2 extra chances"** (offensive rebounds + opponent turnovers − own turnovers, the difference; "Even extra chances" at 0) |
| Rates and style | Three-point attempt rate, **Assisted baskets** (the assisted field goals % row renamed, detail "12/33"), Assists per turnover, **Steal %** (steals per 100 opponent possessions), **Block %** (blocks per 100 opponent two-point attempts), **Defensive rebound %** (DREB ÷ (DREB + opponent OREB)) |
| Game flow | Largest lead, Biggest run, **Runs of 6+**, Time leading, Lead changes · Ties, Longest drought, Best period, **Quarters won** ("4 of 5", periods with more points; ties count for neither), **Clutch points**, Timeouts taken |

- **Runs of 6+**: unanswered runs that reached 6 points, counted once each. `gameFlow` gains `bigRuns: [number, number]`
  from the run it already tracks.
- **Clutch points**: points scored in the last 5:00 of Q4 and of each overtime while the score before the play was within
  5. From the plays' scores, in `comparison.ts`.
- **Leaders** (tap for top players) also on Fouls drawn and Blocks against.
- **Notes**: each panel keeps a short note; new rows that need it get the asterisk note with their formula (net rating,
  points per shot, steal %, block %, extra chances, clutch points).
- Edges, units, leaders, and drought data are unchanged.
- **Phones as a clean table** (added after review; the uneven rows looked messy):
  - every row 40 px tall, with a thin divider in place of the share bar;
  - a short detail ("9/11", "3 team") in grey just before its value;
  - a longer one ("Q3 08:55 · OT1 02:07") on a grey line under the row, which makes three Game flow rows a little taller;
  - long names get short phone labels ("Off. rebounds", "Pts per 100", "FG %", "3PA rate").
  - Below `xl` every compact row is 40 px, not only the ones that open.
- **The "Biggest edges" line is removed** (added after review; the Shooting tab already has a similar summary). The
  heading goes back to the plain "PAR vs CZV" colour key, and `comparisonGroups` no longer returns `edges`.

Must not break:
- every existing figure's value;
- the better-side dots;
- the units table and leaders line;
- no sideways scroll at 320-1024 px;
- 40 px tap targets below `xl`;
- the Overview's and Shooting's use of `Compare`;
- the empty state;
- no em dashes.

## Build steps

- [x] 1. **Data.**
  - `comparison.ts`: regroup into the nine panels with a `column: "traditional" | "advanced"` on each group; add the new
    rows, the extra-chances line, clutch points, and quarters won.
  - `flow.ts`: `bigRuns`.
  - Unit tests:
    - `tests/comparison.test.ts`: game 66's new rows; turnovers' team detail; the extra-chances line; clutch points on
      hand-built plays (inside and outside the window and the margin); quarters won with a tied period; the panel order
      and the column line counts within 3 of each other.
    - `tests/flow.test.ts`: `bigRuns` on hand-built plays.
  - Done when `node --import tsx --test tests/comparison.test.ts tests/flow.test.ts` passes.
- [x] 2. **Layout.**
  - Two labelled columns from `lg`, stacked below, the last panel of each stretching.
  - The extra-chances summary line under Four factors.
  - Panel notes updated.
  - Done when 1440 px shows the two headed columns ending level, and 390 px shows Traditional's panels then Advanced's,
    with no sideways scroll.
- [x] 3. **Browser tests.** In `tests/browser.test.ts`:
  - replace the one-screen fit check with the two headings, the panel order, and the columns ending level at 1440 px;
  - the phone order at 390 px;
  - keep the units, drought, leaders, and Team fouls checks.
  - Done when the Overview (Team comparison), small-screens, em-dash, and Shooting browser tests pass.

## Verify

- `npm run typecheck`, `npm run lint`, `node --import tsx --test tests/comparison.test.ts tests/flow.test.ts`,
  `npm run build`, and the related browser tests.
- Game 66 → Final state → Team comparison:
  - at 1440 px: Traditional and Advanced side by side, ending level; Ball and defense shows Turnovers with "3 team",
    Fouls drawn, and Blocks against; Four factors ends with the extra-chances line; Game flow shows Runs of 6+, Quarters
    won, and Clutch points.
  - at 390 px: Traditional's five panels, then Advanced's four, one-line rows, no sideways scroll.


<!-- blueprint:completion {"schemaVersion":2,"specBytes":6712,"specSha256":"a662bc7b59e847e5f69ffbccae9644efcd6d045e61c80e2c277e0e0e03d89309","branch":"refs/heads/fix/team-comparison-traditional-and-advanced","head":"2c2e1cf3b6d656c21bbafe46d8eaff7875ca01d7","baseRef":"refs/heads/main","baseCommit":"2c2e1cf3b6d656c21bbafe46d8eaff7875ca01d7","sourceTree":"132278439c441e25b2fb3eebc163ce243aa67bc6","landing":"local-merge","absentOptional":[]} -->
