# Fix: Flow test accepts any minute a tied largest lead was reached

**Type:** Fix
**Status:** verified
**Branch:** fix/flow-test-accepts-any-minute-a-tied-largest-lead-was-reached

## The problem

`tests/flow.test.ts` ("runs and peak leads from play-by-play match the Comparison feed in every recorded game") fails
for game 67, one of the six games recorded on 2026-10-22.

| Team | Largest lead | Reached at | Minute (1-based) | Feed's `minuteMaxLead` |
|---|---|---|---|---|
| Away | +1 | Q1 1:24 (20–21) | 9 | 34 |
| Away | +1 | Q4 6:20 (69–70) | 34 | 34 |
| Home | +10 | Q3 4:27 (57–47), then 3 more times | 26 | 26 |

- **The sizes match** for both teams.
- **On a tie, the test assumes the feed reports the first time.** The feed isn't consistent: the home team gets the
  first time and the away team the last. The app's `gameFlow` keeps the first, which is the documented rule ("the
  first lead or run to reach a size keeps it").

## The fix

- **Test only.** For each team, the lead-minute assertion accepts any minute (`playMinute + 1`) of a play-by-play
  scoring play where that team's margin equals its largest lead.
  - Example: game 67's away team accepts minute 9 or 34.
  - A game where the largest lead is reached once still has exactly one accepted minute, so the check stays as strict
    as before there.
- **App unchanged.** `gameFlow`, the Game flow tab, and the score evolution keep showing the first time the lead was
  reached.
- **Feed quirk noted.** Add a one-line note to `DATA_NOTES.md`: the Comparison feed's `minuteMaxLead` /
  `puntosMaxLead` pick the first or the last of tied peak leads inconsistently (game 67).

## Build steps

- [x] **1. Accept tied peak minutes.** Update the assertion in `tests/flow.test.ts` and add the data note.

  **Done when** `node --import tsx --test tests/flow.test.ts` passes with all 14 local recordings, and
  `npm run build && npm test` passes.

## Verify

- `npm run build && npm test`. The flow test passes for games 48 and 55–67.


<!-- blueprint:completion {"schemaVersion":2,"specBytes":2012,"specSha256":"a8b8f4e32742a74ae4c96b4887721e8715cbd6bac17669f8e0a0e0d8251f44a0","branch":"refs/heads/fix/flow-test-accepts-any-minute-a-tied-largest-lead-was-reached","head":"f2531257501073e62d9b3afe5fc89a24baff8c9b","baseRef":"refs/heads/main","baseCommit":"f2531257501073e62d9b3afe5fc89a24baff8c9b","sourceTree":"60a03fe43c4fbd71ccf3d8c65f36f1d50dd9c470","landing":"local-merge","absentOptional":[]} -->
