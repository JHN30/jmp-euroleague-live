# Fix: Overview starting fives, fouled out, and pregame countdown

**Type:** Fix
**Status:** verified
**Branch:** fix/overview-starting-fives-fouled-out-and-pregame-countdown

## The problem

The Overview tab (`frontend/src/components/OverviewTab.tsx`) says when, where, and who coached, but:

1. **No starting fives.** The box score marks each team's starters (`Player.starter`); no page lists them together.
2. **No record of players fouled out or sent off.** Nothing shows a player's fifth foul, an ejection, or technical,
   unsportsmanlike, and flagrant fouls. The recordings have them:
   - fifth fouls in games 66, 88, and 90;
   - `CMT1` technicals (88, 89), `CMU_DI` disruptive fouls (87, 89), a `CMU_FL` flagrant foul (88), and a coach
     technical `C` (90).
3. **Before tip-off the page is mostly dashes.** The Game panel has no line that says when the game starts. Score by
   quarter shows empty rows and Team stats shows 0 against 0.
4. A browser test comment still says "coach and timeouts on one line", which the previous fix changed.

## The fix

All of the following is built from data the page already has: box score starters, play-by-play, Header,
and the schedule. Nothing new is fetched.

- **Starting five.** In each team block of Teams and officials, a "Starting five" line under the coach lists the five
  starters' names (`fullName`, e.g. "Lamar Stevens"), separated by " · ". Each name is kept whole and the line wraps
  between names. Until the box score marks five starters, the line reads "Not announced yet".
- **Fouled out, ejected, and special fouls**, from play-by-play by a new `foulIncidents(plays, codes)` in
  `frontend/src/lib/quarters.ts`:
  - **Fouled out:** a player's fifth foul. Every foul counts: any `CM…` or `OF` play by that player, the same plays as
    team fouls.
  - **Ejected:** a disqualifying foul (`CMD…`), or a player's second technical or unsportsmanlike/flagrant foul in any
    mix (FIBA). A player out both ways is listed once, at whichever came first.
  - **Special fouls:** every technical (`CMT…`), unsportsmanlike foul (`CMU…`, named as the feed names it, e.g.
    "Disruptive foul", "Flagrant foul"), and coach or bench technical (`C`, `B`).
  - Each item shows the player (or "Coach" / "Bench"), what happened, and when, e.g. "Lamar Stevens · fouled out · Q4
    3:12", "Matthew Strazel · technical · Q3 4:36".
  - The items appear in the team's block under its timeouts, only when there are any. A team with none shows nothing,
    not an empty line.
  - Unit tests check the counts in every recording against the feed's own foul numbering ("Foul (5)"), and that every
    box score player with `foulsCommitted` ≥ 5 is listed. The box score's count alone is not the reference: it leaves
    technicals out. In game 89, Eugene Omoruyi has 4 there, but the feed numbers his fifth foul, after a technical,
    "Foul (5)", and he left the game.
- **Countdown before tip-off.** Before the game starts (phase `waiting` or `pregame`), the Game panel's result line
  reads "Tip-off in 1 h 20 min", "Tip-off in 3 min", or "Tip-off in under a minute", and "Tip-off any moment" once
  the start time has passed.
  - The time is the schedule's `start` when present (live). Otherwise it comes from Header's date and hour, which are
    Central European time (Europe/Berlin, summer time included). In game 66, 20:45 CEST is 18:45 UTC.
  - It counts against the page's `reference`: the replay position in playback, the current time live. `App` passes
    it to `OverviewTab`.
  - With no known start time, there is no line.
  - Without Header (live, before collection opens), the Game panel still shows the countdown above "Not available yet".
- **Nothing pretends to be a score before tip-off.** Until the game starts, Score by quarter and Team stats both show
  "Appears once the game starts." instead of empty rows and 0 against 0. From tip-off they behave as now.
- The outdated browser test comment is corrected.

Must not break:
- the result line during and after the game;
- the per-half timeouts;
- the Overview fitting one screen at 1366 × 768 (the test's 744 px limit) at game 66's final state;
- no sideways scrolling at 320 and 390 px;
- the `overview-*`, `referees`, and `running-scores` test ids.

## Build steps

- [x] 1. **Foul incidents.** Add `foulIncidents` with unit tests in `tests/quarters.test.ts`:
  - fifth foul;
  - two technicals, technical plus unsportsmanlike, and a `CMD` foul eject;
  - coach and bench technicals;
  - fouled-out players match the feed's fifth-foul numbering in all six recordings, including every box score player
    with five fouls.
  - **Done when:** those tests pass.
- [x] 2. **Teams and officials.** Add the starting five line and the incidents to each team block.
  - **Done when:**
    - at game 66's final state each team lists five starters;
    - Partizan's block shows Lamar Stevens fouled out;
    - Zvezda's block has no incidents line;
    - the Overview still fits one screen at 1366 × 768.
- [x] 3. **Pregame.** Add the countdown and the "Appears once the game starts." states, and pass `reference` from `App`.
  - **Done when:**
    - in playback before tip-off, once Header arrives (game 66: 20:42, three minutes before the start; the Pregame
      button's 20:35 has no Header yet, so no start time and no line), the Game panel counts down "Tip-off in 2 min" …
      "any moment";
    - Score by quarter and Team stats show "Appears once the game starts." until the first play;
    - at Final state everything reads as before.
- [x] 4. **Browser test.** Extend the Overview test, and correct its outdated comment.
  - Checks:
    - five starters per team;
    - Stevens fouled out;
    - the pregame countdown and empty states;
    - each starter name on one line at 320 px.
  - **Done when:** the Overview browser test passes.
- [x] 5. **Review changes: short names and an aligned team block.** Requested in review.
  - **Short names:** starters and foul incidents use the existing `playerName` ("C. Jones", "N. Weiler-Babb",
    "L. Stevens") instead of full names. Referees and coaches keep their full names.
  - **The problem:** each line is a label followed by text that wraps back under the label. The starters take three
    ragged lines, the timeouts wrap under "Timeouts", and the incidents sit unlabelled at the bottom. The two teams'
    rows start at different heights.
  - **Layout:**
    - Each team block is a two-column grid: labels on the left, values on the right. Values wrap only within their
      column, and the name row spans both.
    - The rows are, in order: Coach, Starters (was "Starting five"), Timeouts, Fouls.
    - Fouls lists the incidents one per line (e.g. "L. Stevens · fouled out · Q4 1:54"), or "None".
    - From `sm` the two blocks share rows (CSS subgrid), so each row starts at the same height in both teams. On
      phones the blocks stack, each with the same two columns.
  - Browser test:
    - starter names in the short form;
    - "None" for Zvezda;
    - each row's top equal across both teams at 1366 px;
    - names still whole at 320 px;
    - the Overview still within 744 px at 1366 × 768.
  - **Done when:** that test passes.
- [x] 6. **Review change: team names in the result line.** Requested in review. Like the scoreboard, the result line
  shows the TV code on phones and, from `sm`, the abbreviated name from the clubs list, else the full name. Playback has
  no clubs list, so desktop playback keeps the full name, as the scoreboard does.
  - **Done when:** the Overview browser test reads "PAR won 85–82 in overtime" at 390 and 320 px and the full name at
    1366 px.

## Verify

- `node --import tsx --test tests/quarters.test.ts` and the Overview browser test pass; `npm run typecheck` and
  `npm run lint` are clean.
- On the dev server, Overview at Final state:
  - each team shows its starting five;
  - Partizan shows "L. Stevens · fouled out · Q4 1:54" in its Fouls row, and Zvezda shows "None";
  - each team's rows line up.
- `npm run dev -- --games 88`, Final state: Kendrick Nunn's flagrant foul, Mathias Lessort fouled out, and Matthew
  Strazel's technical each appear in their team's block.
- Pregame (game 66):
  - the Game panel counts down to tip-off;
  - Score by quarter and Team stats say "Appears once the game starts.";
  - after Tip-off they fill in.


<!-- blueprint:completion {"schemaVersion":2,"specBytes":8390,"specSha256":"089ad9a6ce5b2d89fd6b6f87e0bc2fd8c6441be2896862e3e96bd6c04f118a71","branch":"refs/heads/fix/overview-starting-fives-fouled-out-and-pregame-countdown","head":"746ede0b3bf449f165bd3f84af4125d090761ef9","baseRef":"refs/heads/main","baseCommit":"746ede0b3bf449f165bd3f84af4125d090761ef9","sourceTree":"9b5daf73423341cd2871f3503a499bca00b5f44a","landing":"local-merge","absentOptional":[]} -->
