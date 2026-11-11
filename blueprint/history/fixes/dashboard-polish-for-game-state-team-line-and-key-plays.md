# Fix: Dashboard polish for game state, team line, and key plays

**Type:** Fix
**Status:** verified
**Branch:** fix/dashboard-polish-for-game-state-team-line-and-key-plays

## The problem

The dashboard is built to show the whole game on one screen, but three panels leave useful room unused or spend it on
noise:

- **Scoreboard.** The centre panel is mostly empty space around the score
  ([Scoreboard.tsx:174](../../src/components/Scoreboard.tsx#L174)). Header's team fouls and timeouts are shown only on
  the Overview tab, and nothing on the dashboard says a team is on a run.
- **Key players.** Each team shows three leader numbers ([KeyPlayers.tsx:55](../../src/components/KeyPlayers.tsx#L55))
  and a line reserved for the tie note that is invisible most of the time. Nothing says how the team as a whole is
  doing.
- **Key plays.** Every free throw is its own row, misses included
  ([moments.ts:177](../../src/lib/moments.ts#L177)). In game 66 early in Q1, four of the eight visible rows are single
  free throws, so the three or four rows that fit on a short screen cover very little of the game. Lead changes and
  ties, which `keyMoments` already finds, never reach a team's list.

## The fix

Display and client-side derivation only: no server, poller, model, or adapter changes. The dashboard keeps its
one-screen height on desktop (`lg`, down to 672 px tall); no panel may grow taller than it is today.

1. **Scoreboard shows fouls, timeouts, and a run.**
   - The period table gains two columns after `TOT`: `FLS` (Header's team fouls) and `TO` (Header's timeouts taken),
     set apart from the points columns by a thin divider. Both are game totals exactly as Header reports them, the same
     values as the Overview tab; a `title` on each heading says so ("Team fouls, whole game" / "Timeouts taken"). A
     null foul count shows as a dash. No new row, so the table keeps its height.
   - A run line sits under the clock line: "PAR 9-0 run" in the team's colour, while the game is in progress and a
     team's unanswered points are at or above `RUN_POINTS` (8, the play-by-play tag's threshold). Its line is kept
     when there is no run, so nothing moves. (Not in the gap under the score: the +2 score badge rises there.) The run logic in `pbpRows`
     ([pbp.ts:215](../../src/lib/pbp.ts#L215)) moves into a small pure helper that both use.
   - Out of scope: fouls for the current period, a bonus marker, and timeouts left. The feed reports none of them;
     they would be derived from play-by-play and rule assumptions, which is a separate decision.
2. **Key players adds a team line.** Under the three leaders, one line of team totals from the box score: `FG%`, `3P%`,
   `REB`, `TO` (via `totals` and `shots` in `boxstats.ts`). It takes the line now reserved for the tie note, so the
   panel keeps its height. The visible "+N: players tied for the lead" caption goes away; the "+N" keeps its own
   `title` and screen-reader text, which already name the tied players. Before the box score arrives the line shows
   dashes.
3. **Key plays tells more per row.**
   - One free-throw trip is one row: consecutive free throws by the same player at the same period and clock merge
     into "Free throws 1/2" with the player and their points, scored at the trip's last attempt. A single free throw
     (and-one, technical) reads "Free throw made" / "Free throw missed" as today.
   - A basket or trip that changes the lead or ties the game carries a small "Lead change" or "Tied" label on its row,
     and one that brings the team's run to `RUN_POINTS` carries the "N-0 run" label, worded as in the Play-by-play tab.
     The label sits under the row's score, no wider than the score; a row with several shows the first and lists all
     in its `title`. No extra rows and no change to the 48 px row height.
   - Timeouts and technical-type fouls stay as they are. The game-wide lists (Moments detail, Play-by-play) are not
     changed.

Must not break: the one-screen desktop layout and its scroll snap; Key plays keeping three whole rows on desktop; the
shooting court staying inside its panel; the Updating chips; score-gain badges and the stat flash on leader values;
fresh-row slide-in in Key plays (row ids stay stable while a trip grows); no horizontal page scroll at 390 px; existing
`data-testid` hooks, apart from `tie-note`, whose caption is removed along with its test assertions.

## Build steps

- [x] **Step 1 - Scoreboard fouls, timeouts, and run line.** Extract the current-run helper from `pbpRows` with a unit
      test, add the `FLS` and `TO` columns and the run line.
      *Done when:* the dashboard scoreboard shows both columns with Header's values and a dash for a null foul count;
      a recorded 8-0 stretch shows the run line in the right team colour and it clears when the other team scores;
      the Play-by-play run tags are unchanged; the scoreboard is no taller than before at 1024 x 672, 1366 x 768, and
      1600 x 900.
- [x] **Step 2 - Key players team line.** Add the team totals line in place of the tie caption; update the browser
      tests that read `tie-note`.
      *Done when:* both teams show FG%, 3P%, REB, and TO matching the box score totals; a tie still explains itself on
      hover of "+N"; the line shows dashes before the box score; the panel height is unchanged and the line fits at
      1024 px wide.
- [x] **Step 3 - Key plays trips and labels.** Merge free-throw trips in `teamKeyPlays`, add the lead, tie, and run
      labels to the row, with unit tests in `tests/moments.test.ts`.
      *Done when:* a 1/2 trip is one row with a stable id while it grows; a lead-changing basket shows its label; rows
      stay 48 px and the list still shows a whole number of rows; the Moments detail and Play-by-play tab are
      unchanged.
- [x] **Step 4 - Tests and scripts use the remaining recordings.** Decided in chat on 2026-11-11: `data/` keeps only
      games 66 and 86 to 90, so the playback list is those six, and no removed recording is restored. Game 66 becomes
      the main fixture: the mock upstream, the spawned-server tests, the browser tests, `scripts/record.ts`
      (`PROTECTED`), `scripts/inventory.ts`, the "no recordings" startup message, and the docs that name game 48.
      The name-spelling case moves to game 89, which has the same player; the game 56 substitution-order glitch has
      no counterpart in the remaining games, so its assertion is removed. Live-mode tests keep `48` as a game code
      label: the mock upstream answers any code with the game 66 bodies. `docs/data-inventory.md` is generated from
      folders that no longer exist and is left as recorded.
      *Done when:* `npm run build` and the full `npm test` pass with only games 66 and 86 to 90 in `data/`, and no
      test, script, or current doc reads or recommends a removed recording.

## Verify

- `npm run build`, then the related tests: `node --import tsx --test tests/moments.test.ts tests/pipeline.test.ts`
  plus any new helper test, and `node --import tsx --test tests/browser.test.ts`. Full `npm test` once before
  `/complete`.
- With `npm run dev` (game 66), step playback through Q1 at 1024 x 672, 1366 x 768, and 1600 x 900: the whole
  dashboard stays on one screen, the scoreboard shows `FLS` and `TO`, a run appears and clears, each team's line
  matches the Box score tab, and free-throw trips are single rows.
- At 390 px: no horizontal page scroll; the period table with its two new columns fits or scrolls inside its panel.


<!-- blueprint:completion {"schemaVersion":2,"specBytes":7538,"specSha256":"8b51ce7d4427d92f6a431440e3813f3f97e13555a3344eaa5b899fb311feb837","branch":"refs/heads/fix/dashboard-polish-for-game-state-team-line-and-key-plays","head":"6eb30e31361e5a222bf5339328c41687ecf1ef88","baseRef":"refs/heads/main","baseCommit":"6eb30e31361e5a222bf5339328c41687ecf1ef88","sourceTree":"826e66f833af65e5f1e823228c3946ae953e223c","landing":"local-merge","absentOptional":[]} -->
