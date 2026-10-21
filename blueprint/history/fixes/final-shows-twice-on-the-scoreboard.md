# Fix: Final shows twice on the scoreboard

**Type:** Fix
**Status:** verified
**Branch:** fix/final-shows-twice-on-the-scoreboard

## The problem

When a game is final, the scoreboard's clock line prints an orange "FINAL" in place of the period and clock
([Scoreboard.tsx:191](../../src/components/Scoreboard.tsx#L191)), and the status chip beside it (dashboard) or under it
(other views) says "Final" too, so the same fact shows twice under the score.

## The fix

At the final phase the clock line renders nothing; the grey **Final** status chip is the one mark under the score. The
mode/phase badge in the scoreboard's top corner is unchanged. Every other phase keeps its clock line (period · clock,
or the phase label before tip-off).

Must not break: the clock line and chip during play, breaks, and finalizing; the scoreboard row height on the dashboard
(the chip keeps the row); the browser test's final-score check, which currently expects `FINAL` after the score and is
updated to the single chip.

## Build steps

- [x] **Step 1 - One Final mark.** No clock text at the final phase; update the browser test.
      *Done when:* a finished game in playback ("Final state") shows "Final" once under the score on the dashboard and on
      the Details page scoreboard, and the browser tests pass.

## Verify

- `npm run build`, then `npm test`.
- `npm run dev`, game 48, "Final state": one Final chip under 100 : 82.


<!-- blueprint:completion {"schemaVersion":2,"specBytes":1425,"specSha256":"8ad18063fba6f78b48998910e75b3ba2132d0bb834e1f435fd384b59487548bf","branch":"refs/heads/fix/final-shows-twice-on-the-scoreboard","head":"3ec364418cc31b79f9ec601c134a6a0ed3f02890","baseRef":"refs/heads/main","baseCommit":"3ec364418cc31b79f9ec601c134a6a0ed3f02890","sourceTree":"ab74812b66fd7dc043e756bb24496b4bcde3fb46","landing":"local-merge","absentOptional":[]} -->
