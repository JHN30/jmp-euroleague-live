# Fix: Game flow tab

**Type:** Fix
**Status:** verified
**Branch:** fix/game-flow-tab

## The problem

The **Game flow** tab is a "Coming soon" placeholder (`ComingSoon` in `src/App.tsx`). The production app's Game flow page has:

- **Four stat cards:** lead changes (with ties), each team's biggest lead, and the longest run.
- **A lead tracker:** an orange/cyan margin chart with quarter dividers.
- **A quarter table** with a Margin row.
- **"Turning points" cards:** each team's peak lead and best run.

The demo already has every number it needs.

### Checked against the recordings

All 8 games in `data/` were computed from the final play-by-play and compared with the Comparison feed. Every value matched:

| Value | Play-by-play | Comparison feed |
|---|---|---|
| Best run per team | consecutive points without the other team scoring, free throws included | `maxA` / `maxB` |
| Peak lead per team | largest margin | `maxLeadA` / `maxLeadB` |

- **Game 61:** 8 lead changes and 9 ties, the same as the production screenshot.
- **Why play-by-play:** it gives the exact period and clock ("Q3 05:49"), while Comparison gives only the minute. It also updates on the core polling interval.
- **Why not Evolution:** it is per minute and misses short leads. Game 61's `LargestDifference` is 12, but the real peak lead was 13.
- **Comparison stays out of the app.** It is only the test reference, and its adapter is unchanged.

### Teams by TV code

There are no crests. Teams are identified by their TV code, Header's `TVCodeA` / `TVCodeB`, which often differ from the club codes:

| Club code | TV code |
|---|---|
| BES | BJK |
| MUN | BAY |
| RED | CZV |
| PRS | PBB |
| IST | EFS |
| PAN | PAO |
| BAS | KBA |

## The fix

### Data

- **Header:** add `tvCodes: [string, string]` to `Header` (`shared/model.ts`), mapped from `TVCodeA` / `TVCodeB` in `server/adapters.ts`. When a TV code is empty, fall back to the club code. Only Game flow uses TV codes; other tabs keep the club codes.
- **Calculations:** a new pure module `src/lib/flow.ts`, with no DOM:
  - **Game time:** `elapsedSeconds(play)` is game time in seconds from period and clock. The clock is the time remaining in the period; quarters are 10 minutes and overtimes 5, the same rules as `playMinute`.
  - **Summary:** `gameFlow(plays, now?)` returns everything below, computed in one pass over the scoring plays (`play.score` set).

| Output | Rule |
|---|---|
| `changes`, `ties` | Counted exactly like `keyMoments` counts its "Lead change" and "Tied" moments. The opening 0-0 is not a tie. |
| `leads[team]` | Biggest margin. The *first* play that reached it, with its period, clock and score; null if the team never led. |
| `runs[team]` | Most consecutive points before the other team scores. Ends at the run's last basket: period, clock and the score after it. The first run to reach the length wins; null if the team never scored. |
| `longest` | The longer of the two runs. On a tie, the earlier one. |
| `leading` | Seconds each team led and seconds tied. Measured from 0:00 to the latest game time: the latest play's elapsed time, or the end of the last period once the game is final (40:00, or the end of overtime). |
| `points` | Step points `{ seconds, margin }` for the chart, starting at 0 at 0:00. |

- **Format:** clock text uses the feed's `period` and `clock` ("Q3 05:49"). The score is the play's own, home first ("48-51"), as production shows it.

### Game flow tab

`src/components/GameFlowTab.tsx` replaces the placeholder. The `Panel` spacing matches the dashboard, and it is laid out in this order.

**1. Stat cards** (`grid gap-2 sm:grid-cols-2 lg:grid-cols-4`):

| Card | Content |
|---|---|
| Lead changes | The count, plus "N ties", plus a split bar: time led by home (primary), tied (neutral) and away (secondary), with minutes:seconds under it. |
| `<Home team> biggest lead` | "+13", plus "Q4 04:49 · 79-66". "Never led" when null. |
| `<Away team> biggest lead` | The same, for the away team. |
| Longest run | "10-0", plus the team, clock and score. "—" before any scoring. |

**2. Lead tracker:** an SVG step-area chart (`viz-svg`, sized with `useElementSize` like `Evolution`).
- **Axes:** x is game time from 0:00 to the game length, so overtime extends it. y is the margin; ticks every 5 points, symmetric, at least ±10.
- **Areas:** home margin is a primary area above 0, away margin a secondary area below 0.
- **Labels:** quarter and overtime dividers are dashed, with Q1…OT labels underneath. The home TV code sits at the top left and the away TV code at the bottom left.
- **Accessibility:** an `aria-label` summarizes the chart (for example "Lead tracker: HTA led by up to 13, VIR by up to 13; 8 lead changes").
- **Live:** during a live game the chart ends at the latest scoring play.

**3. Quarter table:** `QuarterTable` gains a `margin` prop. The extra row shows each period's margin and the total, signed from the home side ("+14", "-10"), using the same reconciled box score as Overview.

**4. Turning points:** four cards, each with a TV-code badge in the team colour instead of a crest:
- home peak lead: "Up by 13", then clock and score;
- away peak lead;
- home best run: "10 unanswered points", then clock and score;
- away best run.

A team without a lead or run shows "Never led" or "No run yet".

**Empty states:**
- Before tip-off (no scoring plays), the cards show "—" and the chart and turning points show `Empty` text ("Starts at tip-off").
- The quarter table keeps its own waiting text.

### Decided during implementation

- **Comparison counts minutes from 1.** `minuteMaxLeadA/B` is `playMinute` + 1, because `playMinute` counts from 0 like Evolution. This was confirmed on all 8 recordings, and the test compares against that.
- **Phones get a taller lead tracker.** Below `sm` the chart draws in a 600×440 shape, with larger team codes, so it is not a thin strip on a phone; on wider screens it is 900×300.

### Must not break

- The dashboard's biggest-lead markers (`biggestLeads`) and Key moments are unchanged; `flow.ts` is new code beside them.
- `ComingSoon` is still used by Rotations.

## Build steps

- [x] **1. Flow calculations.**
  - Add `tvCodes` to Header and the adapter.
  - Add `src/lib/flow.ts` and `tests/flow.test.ts`. The tests cover:
    - on all 8 recordings, `runs` and `leads` equal Comparison's `maxA/B` and `maxLeadA/B`;
    - each lead's play minute (`playMinute`) equals `minuteMaxLeadA/B` when the team led;
    - game 61 gives 8 lead changes and 9 ties;
    - `leading` adds up to the game length for a final game;
    - synthetic plays for a run broken by a free throw, a tie at the run length, a team that never leads, and an overtime game;
    - Header `tvCodes` on game 48 is BJK for Besiktas.
  - **Done when:** `npm run typecheck` and the unit tests pass.
- [x] **2. Game flow tab.**
  - Add `GameFlowTab.tsx`, the lead tracker, the `margin` row and the wiring in `App.tsx`.
  - Extend the browser test: Game flow on game 48's final state shows the four cards, the chart with TV codes, a Margin row ending "+18" (100–82), and four turning-point cards.
  - **Done when:** the build and browser tests pass, and screenshots at 1440 px and 390 px look like the production layout with no page-wide horizontal scroll.

## Verify

1. Run `npm run build` and `npm test`; all tests pass.
2. Restart the server, since Header changes.
3. Open **Game flow** on game 61. Check against the production screenshot:
   - 8 lead changes and 9 ties;
   - HTA +13 at Q4 04:49 · 79-66;
   - VIR +13 at Q3 09:45 · 36-49;
   - longest run 10-0, Hapoel at Q3 05:49 · 48-51;
   - margins -2 / -10 / +14 / +7 / +9.
4. Drag the replay back before tip-off: the empty states appear.
5. Play forward: the cards and chart update as baskets come in.


<!-- blueprint:completion {"schemaVersion":2,"specBytes":7808,"specSha256":"68eecac4614e83b5e7f906955b25c5e488f5bca862dc4b4de5cd8894c24e956d","branch":"refs/heads/fix/game-flow-tab","head":"c0b109c8d01b42161ffec65d862a540736dbbcf7","baseRef":"refs/heads/main","baseCommit":"c0b109c8d01b42161ffec65d862a540736dbbcf7","sourceTree":"b112f1ef241915751ba122928762227b5c59af04","landing":"local-merge","absentOptional":[]} -->
