# Fix: Compact Box score tab with both teams

**Type:** Fix
**Status:** verified
**Branch:** fix/compact-box-score-tab-with-both-teams

## The problem

The Box score tab is already short (527 px for one team on game 66 at 1600 x 900), but it wastes width and hides
half the game:

- **One team at a time.** The table stretches to 1,516 px for data that needs about half of that, and the other
  team is behind a switch ([BoxScoreTab.tsx:128](../../src/components/BoxScoreTab.tsx#L128)). Comparing two players
  from different teams means switching back and forth.
- **Zeros drown the numbers.** Most cells are 0, at the same weight as real values. A player who did not play shows
  a full row of zeros.
- **Names are wide.** "TANASKOVIC, NIKOLA" in capitals sets the first column's width; the rest of the app writes
  "N. Tanaskovic".
- **Nothing stands out.** Every points cell is orange, so the top scorer looks like everyone else, and no other
  column marks its leader.
- **Extra lines.** The team name has its own heading row and the legend its own line under the table.

## The fix

Display only: no server, model, or adapter changes. Target: both teams' full box scores (12 players and totals
each) visible on one screen, without scrolling the table sideways, at 1366 x 768 and at 1600 x 900.

1. **Both teams at once on desktop.** From `lg` up the tab shows two tables, home then away: side by side from
   `2xl` (1536 px), stacked below that. Each table is headed by its team code in the team colour, with the full
   name in a `title`. The team switch stays only below `lg`, where one table shows at a time as today.
2. **Narrower columns.** Players read "N. Tanaskovic" (`playerName`), with the full name in a `title`. `BLKA`
   and `FD` move from the Traditional view to the Advanced view, so Traditional is 15 stat columns. Cells use the
   small text size and tighter padding; rows are about 22 px.
3. **Quiet zeros.** A zero (and "0/0") is shown muted, so real values stand out. A player who did not play shows
   "DNP" in the minutes column and nothing else in the row, and those rows come last; the others keep the feed's
   order.
4. **Column leaders.** In each counting column (points, rebounds, assists, steals, blocks, PIR) the team's highest
   value above zero is bold in the team colour, ties included. The other points cells lose their orange, so the
   leader is the one that stands out. Made/attempted, minutes, turnovers, fouls, and plus-minus are not marked.
5. **Legend behind the info mark.** The view's legend moves to the existing `Hint` next to the "Player statistics"
   title (hover and keyboard focus), instead of a line under each table.

Kept as they are: the Traditional/Advanced switch and its memory across tabs, the on-court dot and starter mark,
the totals row with its empty minutes cell, the tint on a cell whose value just changed (not on clock-driven
columns), the pinned first column when a table does scroll on a phone, and the `box-table` test hook (now one per
visible table).

Must not break: live updates in both tables at once (a change in either team flashes its cell); the dashboard's
team line and Key players, which read the same box score; no horizontal page scroll at 390 px; both views at 1024 px
wide (the tables may scroll inside their panel there, the page may not).

## Build steps

- [x] **Step 1 - Row and column changes.** Short names, `BLKA` and `FD` moved to Advanced, muted zeros, DNP rows
      last and blank, column leaders. The leader and DNP rules live in `src/lib/boxstats.ts` with unit tests.
      *Done when:* on game 66 the Traditional view has 15 stat columns, C. Jones's 26 points is the only marked
      points cell for PAR, a tie marks both players, zeros are muted, and M. Nakic and B. Sy show only "DNP" at the
      bottom.
- [x] **Step 2 - Two tables.** Both teams from `lg` up, side by side from `2xl`; the team switch only below `lg`;
      team code headings; the legend in the `Hint`.
      *Done when:* at 1600 x 900 the tables sit side by side and at 1366 x 768 stacked, both complete on one screen
      with no sideways table scroll in either view; at 390 px one table shows with the switch; a changed value
      flashes in whichever table holds it.
- [x] **Step 3 - Tests.** Update the box score browser test to the new headers and two tables, and add the fit
      checks for 1366 x 768 and 1600 x 900.
      *Done when:* `tests/browser.test.ts` passes, including the live-update highlight test, and no other test
      reads a removed element.

## Verify

- `npm run build`, then `node --import tsx --test tests/boxstats.test.ts tests/browser.test.ts`. Full `npm test`
  once before `/complete`.
- With `npm run dev` (game 66, Final state), open Box score at 1600 x 900, 1366 x 768, 1024 x 672, and 390 px:
  both teams on desktop, the switch on the phone, both views, the info mark by hover and by keyboard.
- Press Play at 10x: cells flash in both tables as values change, and minutes do not flash.


<!-- blueprint:completion {"schemaVersion":2,"specBytes":5004,"specSha256":"30e2fbec670056470a327e305ac5291564fa45b86e41b87b9232d62bf42697c3","branch":"refs/heads/fix/compact-box-score-tab-with-both-teams","head":"a9838b35c2a4bd21db75e9e7811d5649ab766f69","baseRef":"refs/heads/main","baseCommit":"a9838b35c2a4bd21db75e9e7811d5649ab766f69","sourceTree":"e4a4f9b83a05c95028743c5606a006ecbee91de3","landing":"local-merge","absentOptional":[]} -->
