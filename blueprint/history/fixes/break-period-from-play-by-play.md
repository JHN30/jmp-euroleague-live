# Fix: Break period from play-by-play

**Type:** Fix
**Status:** verified
**Branch:** fix/break-period-from-play-by-play
**Fixes:** F-08

## The problem

The period tables (`reconcileBox` in `src/lib/scoring.ts`, used by the scoreboard's period table and the detail page's quarter table) put any difference between the reconciled score and the box score into the current period. That period comes from Header. During a break Header reports no period (`""`), so the code falls back to the latest period with points.

Header is the most-cached feed. It keeps reporting the break for up to ~30 s after the next period has started, while BoxScore already counts that period's first basket. The basket is then added to the period that has already ended. The independent review replayed all 7 recordings and found this in 5 states (games 48, 55, 58, 59, about 79 s in total). For example, game 48 showed the away team's Q3 as 19 instead of the final 16 for ~29 s. The table still adds up to its total, which is why the earlier check missed it.

## The fix

When Header has no period, use Play-by-Play's `actualPeriod`. In every bad state from the review it already named the new period, and with it as the fallback the reviewer's probe found 0 wrong or non-adding states.

- Add `currentPeriod(data)` to `src/lib/scoring.ts`. It returns Header's period when Header has one; otherwise `periodLabel(actualPeriod)` when Play-by-Play reports a period above 0; otherwise `undefined`. `reconcileBox` keeps its existing fallbacks for `undefined`: the latest period with points, then Q1 when the score is above 0.
- `Scoreboard.tsx` (period table) and `DetailPage.tsx` (quarter table) pass `currentPeriod(game.data)` instead of `header.period`. The scoreboard's clock and status line keep showing Header's own period, as reported.
- Must not break: the period tables add up to the reconciled score in every recorded in-play state (today 31,539 of 31,539), pregame tables stay untouched, and overtime periods map as before.

## Build steps

- [x] 1. **Period fallback from Play-by-Play.** Add `currentPeriod`, use it at both call sites, and add scoring tests:
  - Header with a period wins.
  - Header `""` with `actualPeriod` 3 gives `Q3`, and a new Q3 basket lands in Q3, not Q2.
  - `actualPeriod` 5 gives `OT1`.
  - Neither feed has a period: `undefined`.

  *Done when:* those tests pass, a replay of all 7 recordings shows 0 states where a finished period differs from its final value or the table doesn't add up to its total, and `npm run build` and `npm test` pass.

Result: over all 31,539 in-play states of the 7 recordings, every table adds up to its total, and no finished period shows more than its final value. One known exception, not from the fallback: in game 59 the box score itself reported Q3 = 17 during Q4 and only later moved 2 points into Q3 (final 19). The table showed Q3 as reported and those 2 points in Q4 for that one moment.

## Verify

- `npm run build && npm test` green.
- Replay check over `data/` (scratch script, not committed): every period cell for a finished period equals its final value, and every table adds up to its total.
- Playback of game 48 around the start of Q3: the away team's Q2 stays at its final value while the first Q3 basket shows in Q3.


<!-- blueprint:completion {"schemaVersion":2,"specBytes":3282,"specSha256":"2f9a0f99bd29897df6d49f17732dd4c7af2601219a1d7a98c452e5964f6fa1fa","branch":"refs/heads/fix/break-period-from-play-by-play","head":"ee8dad87178cf3ca7eace3dc9f369ceeca5c84a2","baseRef":"refs/heads/main","baseCommit":"ee8dad87178cf3ca7eace3dc9f369ceeca5c84a2","sourceTree":"e76f87a7476721f2ee4cb5250116b0c67bc85e3b","landing":"local-merge","absentOptional":[]} -->

## Findings

### break-period-from-play-by-play/F-08 [P3] closed - The break fallback puts the first basket of a new period into the previous period while Header still reports the break

**File:** src/lib/scoring.ts:36
**Found:** 2026-10-18 by /audit independent (scope: current; lens: quality, tests)
**Why it matters:** Step 7 gives the difference to the latest period with points when Header has no period, on the premise that nobody scores in a break. But Header is the most-cached feed, so it keeps reporting the break (`period` "") for up to ~30 s after the next period has started, while BoxScore totals already count its first basket. The basket is then added to the period that already ended. A scratch probe (outside the repo, all 7 recordings in `data/`, no network) replayed every frame and compared each reconciled period cell with that period's final value: 5 states in games 48, 55, 58 and 59 show a finished period too high (for example game 48 shows the away team's Q3 as 19 where the final is 16 for ~29 s; game 55 shows the home team's Q2 as 29 vs 27 for ~23 s), about 79 s in total. The table still adds up to the total, so the step's own check passes, but the period figures are not what any feed reports and correct themselves when Header moves on. In every one of those states `playbyplay.actualPeriod` already named the new period. No unit test covers a basket arriving while Header still reports the break.
**Suggested fix:** When Header has no period, use the Play-by-Play `actualPeriod` (the probe found 0 wrong or non-adding states with it as the fallback across the same frames), keeping the latest-scored-period and Q1 fallbacks for when it is missing; add a scoring test for a next-period basket during a Header break. Nothing to delete; no current requirement is lost.
**Resolution:** Fixed on fix/break-period-from-play-by-play: currentPeriod() uses Header's period, else Play-by-Play actualPeriod, at both period-table call sites. New scoring test (a Q3 basket in the box total but not yet in its period points, Header at half-time) puts the basket in Q3; the old code put it in Q2. Replay of all 7 recordings: 0 tables not adding up, no finished period above its final value. Closed 2026-10-18 by /audit (scope: current; lenses: quality, security, performance, tests) against ee8dad8 plus the uncommitted fix: currentPeriod() (src/lib/scoring.ts:31-35) takes Header's period, else Play-by-Play actualPeriod above 0, at both call sites (Scoreboard.tsx:204/207, DetailPage.tsx:22); the scoring test reproduces the half-time case and fails on the old code; replay of all 7 recordings gives 0 tables not adding up. Header Quarter values in the recordings are only "", 1-4 and OT, so no other non-empty label bypasses the fallback. No new defect found.
