# Fix: Stoppage status chip

**Type:** Fix
**Status:** verified
**Branch:** fix/stoppage-status-chip

## The problem

The scoreboard's status chip (`gameStatus` in `src/lib/moments.ts`) labels the game from the last Play-by-Play play only. Two feed habits make it wrong, measured over the 7 recordings in `data/`:

- **Merged timeouts.** When a team timeout coincides with the scheduled TV timeout, the feed logs both at the same clock: in game 56 Q1 07:34, `TOUT PRS "Time Out (1)"` then `TOUT_TV "TV Time Out (1)"`. The chip shows "TV timeout" and loses which team called it. This happened with 16 of the 27 TV timeouts, and once the team timeout came second.
- **Substitutions during stoppages.** Right after a stoppage the feed logs the substitutions (`IN`/`OUT`) at the same clock. Once they arrive, the last play is a substitution and the chip says "Play on" while play is still stopped. Substitutions directly followed 60 of 119 stoppages (timeouts, TV timeouts, challenges, period ends).

## The fix

In `gameStatus`, read the latest play that is not a substitution, and when a team timeout and a TV timeout share that play's period and clock, label it as the team timeout.

- Skip trailing `IN`/`OUT` plays when choosing the play that decides the status. Nothing else is skipped. Free throws, turnovers and rebounds after a stoppage are real play resuming (the recordings show them after 13+ stoppages), so they still give "Play on".
- When the deciding play is a `TOUT_TV` and a team `TOUT` exists at the same period and clock, or the reverse, show `Timeout · <team>`. A TV timeout on its own still shows "TV timeout".
- Must not break: the existing labels (Timeout · team, TV timeout, Coach's challenge, End of Qn, Halftime, End of game, Final, Finalizing, Play on) and the `tests/moments.test.ts` cases.

## Build steps

- [x] 1. **Status from the last real play.** Update `gameStatus`, and add tests in `tests/moments.test.ts`:
  - substitutions after a team timeout keep "Timeout · PRS"
  - substitutions after a TV timeout keep "TV timeout"
  - TOUT then TOUT_TV at the same clock gives "Timeout · PRS", and so does TOUT_TV then TOUT
  - a TV timeout alone stays "TV timeout"
  - a free throw after a timeout gives "Play on"

  *Done when:* those tests pass. A replay of the 7 recordings shows no state where the chip says "Play on" while the latest non-substitution play is a stoppage, and none where it says "TV timeout" while a team timeout shares that clock. `npm run build` and `npm test` pass.

Result: replaying the 7 recordings (4,592 play-by-play states) gives 0 states with "Play on" during a stoppage and 0 with "TV timeout" while a team timeout shares the clock. The existing test "a stoppage status ends when any later play arrives" asserted the old behavior (a substitution after a timeout gave "Play on"); it now uses a free throw and covers substitutions explicitly.

## Verify

- `npm run build && npm test` green.
- Playback of game 56 at Q1 07:34: the chip reads "Timeout · PRS" and stays so while the substitutions arrive, until the next real play (PRS three at 07:16).


<!-- blueprint:completion {"schemaVersion":2,"specBytes":3110,"specSha256":"e457317ed3d304a42f017777c8a37a642a6f7281c5b69acf8089e9ae80c36849","branch":"refs/heads/fix/stoppage-status-chip","head":"e2387c6b12c46c43212bf068e7e0499c31228d3a","baseRef":"refs/heads/main","baseCommit":"e2387c6b12c46c43212bf068e7e0499c31228d3a","sourceTree":"90496d63b0e644fce129be674fb3e9fd41871d97","landing":"local-merge","absentOptional":[]} -->
