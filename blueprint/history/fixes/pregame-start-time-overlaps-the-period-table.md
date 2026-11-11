# Fix: Pregame start time overlaps the period table

**Type:** Fix
**Status:** verified
**Branch:** fix/pregame-start-time-overlaps-the-period-table

## The problem

On the dashboard, while a game is in pregame (Header has data, nothing played yet), the "Starts Wed 11 Nov, 20:45
CET" line under the score is drawn over the period table's heading row (Q1 … TOT, FLS, TOUT). It was seen on game
102 (PAR – KBA) at about 1890 px wide.

The cause is in [Scoreboard.tsx](../../src/components/Scoreboard.tsx). On the dashboard (`fill`) the score area has a
fixed height. Its centre column stacks the score, the period/status line, the run line (a reserved, empty `h-4` row
before tip-off), and then the `starts-at` line. Pregame is the only state where both of these show:

- **The start line:** it shows in `waiting` and `pregame`.
- **The period table:** it shows once the box score has data. In `waiting` there is none, so there is room for the
  start line.

In pregame both show, so the centre column is taller than its row and runs into the period table below.

## The fix

Display only: no server, model, or adapter changes.

- On the dashboard, the start time takes the run line's reserved row instead of adding a row. A run can only show
  while the game is in progress and the start time only before it, so they never need the slot at once. The row keeps
  its height, so nothing moves at tip-off. The start text keeps its own style (normal case, `text-base-content/80`)
  and its `starts-at` test hook. The run line keeps its `run-line` hook whenever it shows.
- Off the dashboard (`fill` false, no period table), the start line stays where it is.

Must not break:

- The scheduled (not yet opened) state, which shows the start time and opening note.
- The run line during play, and its empty reserved row after the final whistle (browser test at
  [browser.test.ts:229](../../tests/browser.test.ts#L229)).
- The team names staying whole at the narrowest and widest desktop.
- No page-wide horizontal scroll at 390 px.

## Build steps

- [x] **Step 1 - Start time in the run line's row.** Render the dashboard's start time in the reserved row under the
      period/status line, and drop the separate `starts-at` block on the dashboard.
      *Done when:* on a pregame game with box score data, the `starts-at` text's box ends above the period table's
      top at 1536 x 700 (a 1920 x 1080 screen at 125% scaling, the reported case; the old layout overlaps by 7 px),
      1024 x 700 (the old line wrapped and overlapped), 1366 x 768, and 1600 x 900, and the centre column is no
      taller than in progress.
- [x] **Step 2 - Pregame browser test.** Add a browser test with a live mocked server where the game is in pregame
      with box score data and a known start (`MOCK_SCHEDULE` start a few minutes ahead, `MOCK_UPSTREAM_START` at a
      pregame moment of the recording). Check the start text shows and does not overlap the period table at those
      sizes.
      *Done when:* the new test passes, and so do the existing "has not opened" and run-line tests.

## Verify

- `npm run build`, then `node --import tsx --test tests/browser.test.ts` (the new pregame test, the not-opened test,
  the scoreboard names test, and the game flow test with its run line).
- Live, on the next game in its pregame window: the start time sits under "Pregame" with clear space above the period
  table.


<!-- blueprint:completion {"schemaVersion":2,"specBytes":3406,"specSha256":"cd7ec5fec849dec491b3f468922f1ca493c1d93d7d2401ac8c4d518aa1c438a3","branch":"refs/heads/fix/pregame-start-time-overlaps-the-period-table","head":"e653d20692a7c166cd492cc5977fd94aa0886623","baseRef":"refs/heads/main","baseCommit":"e653d20692a7c166cd492cc5977fd94aa0886623","sourceTree":"9cd1d22ebe6e067abf632d75f1324eb879b476ee","landing":"local-merge","absentOptional":[]} -->
