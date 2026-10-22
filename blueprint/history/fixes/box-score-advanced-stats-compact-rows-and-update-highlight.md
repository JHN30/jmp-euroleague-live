# Fix: Box score advanced stats, compact rows, and update highlight

**Type:** Fix
**Status:** verified
**Branch:** fix/box-score-advanced-stats-compact-rows-and-update-highlight

## The problem

The Box score tab (`src/components/BoxScoreTab.tsx`) has three problems:

- **It drops feed data.** BoxScore sends `OffensiveRebounds`, `DefensiveRebounds`, `BlocksAgainst`, `FoulsCommited` and `FoulsReceived` for every player and for the team totals (`totr`). The adapter in `server/adapters.ts` (`player()`) leaves them out.
- **No derived stats.** Nothing beyond raw counts is shown.
- **It doesn't fit on screen.** Cells use the shared `py-2.5` padding, so a full roster plus totals is taller than a 1440×900 window.
- **Updates are invisible.** In live or playback mode, nothing shows which numbers just changed.

## The fix

### Data

`server/adapters.ts` `player()` adds five numbers to `Player` in `shared/model.ts`, for players and for the totals row:

| Field | Source |
|---|---|
| `offRebounds` | `OffensiveRebounds` |
| `defRebounds` | `DefensiveRebounds` |
| `blocksAgainst` | `BlocksAgainst` |
| `foulsCommitted` | `FoulsCommited` |
| `foulsDrawn` | `FoulsReceived` |

- Playback files keep the raw feed and are normalized at load, so every recording in `data/` gets the fields without re-recording.
- Update the `Player` fixture helper in `tests/performers.test.ts`.

### Advanced stats

New pure module `src/lib/boxstats.ts`. It parses the `two`, `three` and `ft` "made/attempted" strings and computes the stats below. FGA is the sum of 2PT and 3PT attempts.

| Stat | Formula | Shown when it can't be calculated |
|---|---|---|
| FG | `(2PM+3PM)/(2PA+3PA)` | always shown |
| FG% | FGM / FGA | "—" when FGA = 0 |
| eFG% | (FGM + 0.5·3PM) / FGA | "—" when FGA = 0 |
| TS% | PTS / (2·(FGA + 0.44·FTA)) | "—" when there are no attempts |
| USG% | 100 · (FGA + 0.44·FTA + TO) · (team minutes / 5) / (player minutes · (team FGA + 0.44·team FTA + team TO)) | "—" when the player has no minutes ("DNP", "—", 0:00) and on the totals row |
| AST/TO | AST / TO | "—" when TO = 0 |

- Percentages show one decimal with no % sign; the header carries the %.
- AST/TO shows one decimal.
- USG% takes team minutes and team totals from `TeamBox.totals`. Minutes are parsed from the feed's "mm:ss" text, and team minutes are reported as "200:00".

### View switch

- A **Traditional / Advanced** button group sits next to the team buttons, with the same `tab-strip tab-level-2` style and `aria-pressed`.
- The choice lives in `App.tsx` next to `team`, so it survives switching tabs. It defaults to Traditional.
- **Traditional columns:** Player, MIN, PTS, 2PT, 3PT, FT, OREB, DREB, REB, AST, STL, BLK, BLKA, TO, PF, FD, PIR, +/−.
- **Advanced columns:** Player, MIN, FG, FG%, eFG%, TS%, USG%, AST/TO, PIR.
- Short headers get `<abbr title>` full names (Offensive rebounds, Blocks against, Fouls committed, Fouls drawn, Usage rate, …).
- The legend line under the table also names what the advanced columns mean.

### Compact rows

- Only the box table uses tighter cells: `py-1`, and `px-1.5` if needed for width. Shared `thClass` and `tdClass` keep their current padding for the other tables (Source health, detail views). Split the padding out in `src/lib/styles.ts` rather than relying on conflicting Tailwind classes.
- The team name heading and the legend margins tighten to match.

### Update highlight

- When a stat cell's value changes after it first rendered, the cell gets a background tint (`color-mix` of primary) that fades out over about 2.5 s. It is a single fade, not repeated blinking. It uses the same state-during-render bump pattern as `StatValue` in `KeyPlayers.tsx`, through a small `StatCell` component in `BoxScoreTab.tsx`.
- **Clock-driven columns don't highlight.** MIN changes on every update for all five players on court, and USG% depends on minutes, so neither column is highlighted. A highlight then means a real event, not the clock ticking. This was decided during implementation, after the playback check showed minutes dominating the highlights.
- **No highlight on:**
  - first render;
  - switching team: rows are keyed by player id, and the totals row is keyed by team;
  - switching view: cells are keyed by column.
- **Reduced motion:** a still tint is shown for the same time, then removed. Use a `steps` animation like the existing `score-gain-still`.
- New CSS (`.cell-flash` plus keyframes) goes in the `@layer components` block of `src/index.css`.

### Must not break

- Top performers and Key players read `points`, `rebounds` and `assists` from the same `Player` and must stay unchanged.
- The sticky first column, the on-court dot and the starter mark stay.
- Table width at 390 px scrolls inside the panel.

## Build steps

- [x] **1. Data and stats logic.**
  - Add the five `Player` fields and their adapter mapping.
  - Add `src/lib/boxstats.ts` with the formulas above.
  - Add `tests/boxstats.test.ts`, covering:
    - FG / FG% / eFG% / TS% / AST/TO values;
    - "—" for zero attempts, zero turnovers and DNP minutes;
    - USG% against a hand-computed value;
    - an adapter test on `data/E2026-48.json.gz`: every player's and totals row's OREB + DREB equals its REB, and the new fields are numbers.
  - Update the `performers.test.ts` helper.
  - **Done when:** `npm run typecheck` and the new and existing unit tests pass.
- [x] **2. Box score view switch and compact rows.**
  - Add the Traditional / Advanced buttons, both column sets with `<abbr>` headers, compact padding and the legend text.
  - **Done when:** at 1440×900 in playback (`npm run dev`, game 48, Box score tab):
    - both views render the right headers with no horizontal scroll in the table;
    - the whole box score panel (title row to legend) for the larger roster is no taller than 900 px;
    - the choice survives switching to Dashboard and back.
- [x] **3. Update highlight.**
  - Add `StatCell`, the `.cell-flash` CSS and the reduced-motion variant.
  - **Done when:** stepping the playback forward highlights only the changed cells, and they fade within about 2.5 s. Switching team or view, or opening the tab, highlights nothing. The browser test covers:
    - the Advanced button, with headers checked by `data-testid` / role;
    - a highlighted cell after a playback step.

- [x] **4. No team minutes on the totals row.** The totals row's MIN cell is empty in both views. The feed's team minutes ("200:00") still feed USG%.
  - **Done when:** the Team total row shows no minutes, and the box score browser test checks it.

## Verify

1. Run `npm run build` and `npm test`; all tests pass.
2. Start `npm run dev` and open the Box score tab at 1440×900.
3. Check Traditional: it shows OREB, DREB, BLKA, PF and FD, and the whole panel fits on screen.
4. Switch to Advanced: it shows FG, FG%, eFG%, TS%, USG% and AST/TO. Spot-check one player's numbers by hand.
5. Play the game and confirm that changed cells briefly tint, then fade.
6. Switch team and view, and confirm nothing highlights.
7. Turn on reduced motion and confirm that a still tint appears, then clears.


<!-- blueprint:completion {"schemaVersion":2,"specBytes":7136,"specSha256":"5352ab895693437cf66fbb98792fa08f8ebe9a6a2e7551c006d8860b2038d491","branch":"refs/heads/fix/box-score-advanced-stats-compact-rows-and-update-highlight","head":"334beb63f050d750e5a2f45da1510335674fbf4e","baseRef":"refs/heads/main","baseCommit":"334beb63f050d750e5a2f45da1510335674fbf4e","sourceTree":"93f17eb4b555319cd0ac9707151d9cbd6e891f14","landing":"local-merge","absentOptional":[]} -->
