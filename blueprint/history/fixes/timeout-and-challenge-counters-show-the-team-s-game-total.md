# Fix: Timeout and challenge counters show the team's game total

**Type:** Fix
**Status:** verified
**Branch:** fix/timeout-and-challenge-counters-show-the-team-s-game-total

## The problem

Timeout rows show the feed's counter from `PLAYINFO`, for example "Time Out (1)" read as "1st". That counter restarts every
period.

- **Timeouts.** Across the 8 recordings, 38 of 63 timeouts show a number that is not the team's game total. Game 58's
  OT1 timeout by BAR reads "1st"; it was BAR's 5th.
- **Challenges.** Coach's challenges have the opposite problem. Their counter runs across the whole game for both
  teams together, so game 48's second BES challenge reads "3rd". 7 of 17 challenges differ from the team's own total.

Counting each team's `TOUT` plays from the start of the game gives exactly Header's `TimeoutsA/B` in all 8 games.

## The fix

- **Counting.** Add `gameCounts(plays)` to `src/lib/events.ts`. It returns a `Map<playId, number>` that numbers each
  `TOUT` and `CCH` play by its team's running total, in play order. A play without a team keeps the feed's counter.
- **`describe(p, counts?)`.** For a `TOUT` or `CCH`, `describe` uses the game count when it is given, and falls back to
  the feed counter otherwise. Every other code is unchanged.
- **Callers.** Every place a timeout or challenge shows passes counts from the whole game:
  - `keyMoments` (dashboard Key moments and Key plays, and "Key moments only") counts from the plays it receives,
    which are always the whole game.
  - `eventRows` (Latest possessions) counts from the plays it receives, which are the whole revealed list.
  - `pbpRows(plays, moments, counts?)` (Play-by-play) gets counts built from the whole game's plays in
    `PlayByPlayTab`, so filtering to one period still shows "4th timeout". The detail reads "5th timeout" /
    "2nd challenge".
- **Not changed.** Header's timeout pips on the Overview already use `TimeoutsA/B`.
- **Wording.** Dashboard rows keep their current wording ("Timeout" with "CZV · 5th"); only the number changes.

## Build steps

- [x] **1. Game counts everywhere.**
  - Add `gameCounts` and the optional `counts` argument to `describe`.
  - Thread the counts through `keyMoments`, `eventRows`, and `pbpRows`, and from `PlayByPlayTab`.
  - Tests in `tests/events.test.ts` and `tests/pbp.test.ts`:
    - In all 8 recordings, each team's last timeout reads its Header total.
    - Game 58's OT1 BAR timeout reads 5th.
    - Game 48's second BES challenge reads 2nd.
    - A Q4-only `pbpRows` call with whole-game counts still reads the game total.
    - Without counts, `describe` keeps the feed counter.

  **Done when** `npm run build && npm test` passes.

## Notes from the build

- `tests/moments.test.ts` expected the feed's counter ("BES · 2nd") for a lone timeout; it now reads the team's total
  in the plays given ("1st"), as intended.
- **Known unrelated failure.** `tests/flow.test.ts` fails for game 67, one of tonight's recordings, which were added to
  the git-ignored `data/` after this fix began. The lead minute is 9 from play-by-play and 34 in the Comparison feed.
  It fails identically on `main` without this change. Everything else passes: 206 of 207.

## Verify

- `npm run build && npm test`.
- In game 58, Key plays and the Play-by-play OT1 timeout read "5th".
- Filtering Play-by-play to Q4 keeps game totals.
- In game 48, BES's second challenge reads "2nd".


<!-- blueprint:completion {"schemaVersion":2,"specBytes":3480,"specSha256":"8de49d3a038f26e82bb0711cface6315dbc1c27fe269d81ae6b1dfaa85231e32","branch":"refs/heads/fix/timeout-and-challenge-counters-show-the-team-s-game-total","head":"01fde0276613413166c4a82512a39962462111af","baseRef":"refs/heads/main","baseCommit":"01fde0276613413166c4a82512a39962462111af","sourceTree":"8f51c0b7fad1df3c30c711e28099577fed426b87","landing":"local-merge","absentOptional":[]} -->
