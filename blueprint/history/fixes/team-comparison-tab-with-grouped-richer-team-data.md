# Fix: Team comparison tab with grouped, richer team data

**Type:** Fix
**Status:** verified
**Branch:** fix/team-comparison-tab-with-grouped-richer-team-data

## The problem

The Team comparison tab shows only seven rows (largest lead, bench points, offensive rebounds, assists,
fast-break points, points off turnovers, second-chance points) in one flat list. The feeds the page already
receives hold much more: full box score totals, starter flags per player, shot locations, and play-by-play.

## The fix

Build a dedicated Team comparison tab from data already on the client. **No server or adapter change**, so no
restart is needed.

Sources, checked against all 8 recordings while writing this spec:

- **Box score totals and players:**
  - Starters vs bench comes from each player's `starter` flag. The Comparison feed's bench turnovers add the
    team turnover (+1 in 6 of 8 games), so the feed's split is not used. Team turnovers are left out of both
    units, and the panel says so.
  - Defensive rebounds come from the box score; they equal Comparison's in every game.
- **Shots (Points feed):** points in the paint means made two-pointers in "Restricted area" or "In the
  paint", using the existing `classifyShotZone` / `summarizeZones`. Shots without a location aren't counted,
  and a note shows the count when there are any.
- **Play-by-play:** lead changes, ties, time leading, the largest lead, and the biggest run with its score
  span. All of these come from the existing `gameFlow`, which matches Comparison's `maxLeadA/B` and
  `maxA/B` in all recordings.
- **Shooting graphic feed rows:** fast-break points, second-chance points, and points off turnovers, taken
  by label from `game.data.shootinggraphic`. Bench points from the Comparison feed are not used; the box
  score split covers them.

Formulas, all from team totals:

| Stat | Formula |
| --- | --- |
| Possessions | FGA + 0.44·FTA − OREB + TOV |
| Points per 100 possessions | 100 · PTS / possessions |
| eFG% | (FGM + 0.5·3PM) / FGA |
| TS% | PTS / (2·(FGA + 0.44·FTA)) |
| Turnover % | 100 · TOV / possessions (lower is better) |
| Offensive rebound % | OREB / (OREB + opponent DREB) |
| Free-throw rate | FTA / FGA |
| AST/TO | AST / TOV |
| Assisted % | AST / FGM |

A zero denominator shows "—" (null), as everywhere else.

### Layout

The heading follows the other tabs (eyebrow plus title). Below it, a two-column grid on `lg` and one
column below that. Each group is a `Panel` using `Compare` rows, with home in primary and away in secondary,
as on the Overview:

1. **Where the points came from:** one stacked bar per team splitting points into 2PT, 3PT, and FT (points
   and share), labelled with the team's TV code. Below it, rows for points in the paint, fast-break,
   second-chance, off turnovers, and bench points.
2. **Four factors:** eFG%, turnover %, offensive rebound %, and free-throw rate, with a one-line plain
   explanation under the title.
3. **Efficiency:** possessions, points per 100 possessions, TS%, and FG%, 2P%, 3P%, and FT% with made and
   attempted counts.
4. **Rebounds and ball control:** offensive, defensive, and total rebounds; assists, AST/TO, assisted %,
   steals, turnovers, and blocks.
5. **Starters vs bench:** points, assists, steals, and turnovers for each team's starters and bench.
6. **Game control:**
   - largest lead, and the biggest run with a note such as "12–0 · 63–55 → 75–55";
   - lead changes and ties, shown as one shared value with no share bar;
   - time leading (m:ss);
   - fouls committed, free-throw attempts, and Header's team fouls* with the same asterisk note as the
     Overview.

### Better-team marker

A `StatRow` may carry `better: "high" | "low"`. `Compare` then marks the better side's value with a small
filled dot, plus "better" for screen readers. There is no marker on a tie, on null values, or on rows without
`better`. Turnover %, turnovers, and fouls use `"low"`.

### Shared rows

Lead changes and ties are one game-wide number. `StatRow` gets `shared?: true`: the value is centred under
the label and the share bar is hidden.

### Must not break

- The dashboard's "Game summary" detail keeps the existing `TeamComparison` panel: the same feed rows,
  title, and note.
- The Overview's `teamStatGroups` stays unchanged.
- Rows with neither marker nor `shared` render exactly as today.
- Before data arrives, the tab shows the `Empty` state instead of zeros.

## Build steps

- [x] **1. Comparison logic.** Add `src/lib/comparison.ts`, with `comparisonGroups(game)` returning the six
  groups as `StatGroup` plus the points split per team. It reuses `boxstats` helpers (export `shots` /
  `totals` if needed), `gameFlow`, and the zone classifier. Add `better` and `shared` to `StatRow`. Write
  `tests/comparison.test.ts` for:
  - the formulas on one recorded game;
  - starters + bench adding up to the totals minus team turnovers in all recordings;
  - paint points ≤ 2PT points;
  - the biggest run equal to Comparison `maxA/B` and its score span equal to `prevA/strA`;
  - "—" on zero denominators.

  **Done when** `node --import tsx --test tests/comparison.test.ts` passes.
- [x] **2. Tab UI.**
  - Add `src/components/TeamComparisonTab.tsx` with the grid, the points-source stacked bar, and the panels.
  - Teach `Compare` the `better` marker and `shared` rows.
  - Point `App.tsx`'s "Team comparison" view to it, leaving `DetailPage`'s `TeamComparison` for the dashboard
    detail.

  **Done when** the build passes and screenshots at 1440 px and 390 px show all six groups with no
  horizontal overflow.
- [x] **3. Browser test.** In `tests/browser.test.ts`:
  - the tab renders six groups, the stacked bar with TV codes, at least one better-team marker, and the
    shared lead-changes row;
  - the dashboard Game summary still shows the original seven feed rows.

  **Done when** `npm run build && npm test` passes.

## Verify

- `npm run build && npm test`.
- Open the Team comparison tab on game 48 at full width and on a phone:
  - the six panels are filled;
  - the points bars add up to each team's score;
  - better-team dots are on the expected side, and turnover % favours the lower value.
- Open the dashboard's Game summary detail: the comparison panel is unchanged.


<!-- blueprint:completion {"schemaVersion":2,"specBytes":6415,"specSha256":"80b3024d4a015f1018256043216090f0ac2b74dce7b9791984d787669fdccdfe","branch":"refs/heads/fix/team-comparison-tab-with-grouped-richer-team-data","head":"98f320ba506f9ce4c88a87745716f4af6ddcf503","baseRef":"refs/heads/main","baseCommit":"98f320ba506f9ce4c88a87745716f4af6ddcf503","sourceTree":"1435b22c8d61db8197121b8377425249c323f20b","landing":"local-merge","absentOptional":[]} -->
