# Fix: Overview polish

**Type:** Fix
**Status:** verified
**Branch:** fix/overview-polish

## The problem

The Overview tab (`frontend/src/components/OverviewTab.tsx`), reviewed at game 66's final state on desktop (1440 px)
and a phone (390 px):

1. **Timeouts use the old rule.** `Timeouts` draws 5 pips per game from Header's whole-game count. The dashboard now
   follows FIBA: 2 in the first half, 3 in the second, 1 per overtime. Game 66 went to overtime, so each team had 6.
2. **The timeouts lines don't match on desktop.** Partizan's timeouts wrap under the coach while Zvezda's fit on one
   line, so the two team blocks look uneven.
3. **Score by quarter scrolls sideways on phones** once there is an overtime column (356 px of table in 341 px), and TOT
   is cut off.
4. **Referee names break mid-name on phones** ("Thomas" / "Bissuel").
5. **Score by quarter doesn't show who won each period.** Every number is plain, while the dashboard and Team stats use
   the team colours.
6. **The Game panel has no headline.** Its first fact is a "Final" chip that the scoreboard above already shows.

## The fix

- **Timeouts per half.** A new `timeoutsTaken(plays, codes)` in `frontend/src/lib/quarters.ts` returns the blocks played
  so far, each with its label, limit, and taken count per team, from the teams' own `TOUT` plays (not `TOUT_TV`), using
  the existing `timeoutBlock` and `timeoutLimit` rules:
  - "1st half" (limit 2) and "2nd half" (limit 3) always;
  - each overtime once played, limit 1, labelled "OT" when there is one and "OT1", "OT2"… when there are more.
  - Each team block shows them on its own line under the coach, for example `1st half 1/2 · 2nd half 1/3 · OT 0/1`.
    The pips go. Both team blocks then have the same lines (name, coach, timeouts), so they line up on desktop.
  - The panel note changes from "Timeouts taken for the whole game" to "Timeouts taken of each half's or overtime's
    limit".
- **Period winners coloured.** In each played period cell, the team that scored more in that period shows its value
  in its colour, bold: `text-primary` for home, `text-secondary` for away. Tied periods and periods not played stay
  plain. The Score row and TOT are unchanged.
- **The table fits phones.** Smaller cell padding below `sm` (`px-0.5`, `px-1.5` from 400 px, `px-2` from `sm`) and
  the Score row at 0.7rem below `sm`: measured at 320 px, `px-1` alone left the table 30 px too wide. Game 66 (one overtime) fits without sideways scrolling from 320 px. The scroll
  wrapper stays only as a last resort for games with several overtimes on the narrowest screens.
- **Referee names stay whole.** Each name is `whitespace-nowrap`; the list still wraps between names.
- **A one-line result** at the top of the Game panel, above the facts, with the leading team's name in its colour (the
  short name when the schedule has one, else the readable full name, as `TeamName` does):
  - final: "Partizan Mozzart Bet Belgrade won 85–82", plus " in overtime" after one overtime or " after 2 overtimes"
    after more;
  - in progress or finalizing: "… lead 52–49" or "Tied 49–49";
  - before tip-off (or no score yet): no line.
  - The score comes from the same source as the scoreboard (`currentScore`). The Status fact stays: it carries the
    period, clock, and what stopped play.

Must not break: the dashboard's timeouts and period table (only new helpers are added to `quarters.ts`), the Overview's
desktop layout (two columns ending level), the `overview-*`, `referees`, and `running-scores` test ids, and Team stats.

## Build steps

- [x] 1. **Timeouts per half.** Add `timeoutsTaken` with unit tests in `tests/quarters.test.ts`: before any play,
  after a first-half timeout, a second-half one, and one and two overtimes. Across all six recordings the counts add up
  to Header's whole-game `timeouts`. Replace the pips in `TeamsPanel`.
  - **Done when:** the unit tests pass, and at game 66's final state both team blocks read "1st half x/2 · 2nd half
    x/3 · OT x/1" with their timeouts lines at the same height on desktop.
- [x] 2. **Period winners and phone fit.** Colour each period's winner and tighten the cell padding; keep each referee's
  name on one line.
  - **Done when:** at game 66's final state, Q4 shows CZV's 25 in the away colour and PAR's 10 plain; at 320 and
    390 px the period table has no sideways scroll; each referee name sits on a single line.
- [x] 3. **The result line.** Add it to `GamePanel` with `data-testid="overview-result"`.
  - **Done when:** at the final state it reads "… won 85–82 in overtime" with the home team's name in its colour; at
    Tip-off plus some plays it reads "… lead x–y" or "Tied x–y"; at Pregame there is none.
- [x] 4. **Browser test.** Extend the Overview test in `tests/browser.test.ts`:
  - the result line at the final state;
  - the timeouts text for both teams;
  - Q4's winning cell in the away colour;
  - no sideways scroll in the period table at 320 px;
  - each referee's name on one line at 320 px.
  - **Done when:** that test and the other Overview-related browser tests pass.

## Verify

- `node --import tsx --test tests/quarters.test.ts` and the Overview browser test pass; `npm run typecheck` and
  `npm run lint` are clean.
- On the dev server, open Overview at Final state:
  - the result line reads "Partizan Mozzart Bet Belgrade won 85–82 in overtime";
  - each team shows timeouts per half and overtime;
  - Q4's 25 is cyan.
- At phone width (390 px, then 320 px), the quarter table shows TOT without scrolling and each referee's name stays
  whole.


<!-- blueprint:completion {"schemaVersion":2,"specBytes":5610,"specSha256":"3ae44e55e1064fec310c7f146b2601c6f26dbed670886e371967042e21b444f6","branch":"refs/heads/fix/overview-polish","head":"3c928381c390fa218360d1ad3789d502211a8fdd","baseRef":"refs/heads/main","baseCommit":"3c928381c390fa218360d1ad3789d502211a8fdd","sourceTree":"46c50f4639da4ecf3f02433c4cc40199fccc414f","landing":"local-merge","absentOptional":[]} -->
