# Fix: Scoreboard clock and status line

**Type:** Fix
**Status:** verified
**Branch:** fix/scoreboard-clock-and-status-line
**Fixes:** F-01

## The problem

The scoreboard tells the game state in three places that overlap or contradict each other (`src/components/Scoreboard.tsx`, `gameStatus` in `src/lib/moments.ts`):

- **Top-left badge:** the phase, "IN PROGRESS", during play. It repeats what the status chip says, and in playback it does not say that the game is a recording ("Playback · downloaded" sits in the page header, away from the score).
- **Clock line:** `header.period || "In progress"` plus the clock. During breaks Header reports no period, so the line reads "In progress · 00:00".
- **Status chip:** from Play-by-Play. While Header already reports a break (no period, clock `00:00`), Play-by-Play often has not logged the period end yet, so the chip says "Play on".

Measured over the 7 recordings, in states where Header reports no period during play:

- Play-by-Play's current period has already moved to the next period (3 at halftime), so it cannot fill the clock line.
- The latest real play (ignoring substitutions) belongs to the period that just ended: `EP Q2` at halftime, or the last action of Q4 before the period end is logged.
- The chip says "Play on" for about 33 minutes in total while Header shows a break.

## The fix

One clear line, `Q2 · 00:00`, with the chip naming the break only when a feed confirms it, and a mode badge where the phase badge repeated itself.

- **Clock line:** the period is Header's; when Header has none during play, the later of the period Header reports ended (from its game time, see below) and the latest real play's period; then the phase label as today (before any play). The clock stays Header's, as reported. A pure helper in `src/lib/moments.ts` (`displayPeriod(header, plays)`) holds the rule.
- **Status chip:** in `gameStatus`, when Header reports no period, clock `00:00` and a game time at a period boundary (10:00 is Q1, 20:00 Q2, 45:00 OT1), and the Play-by-Play status would be "Play on", name that break ("End of Q1", "Halftime", "End of Q3", "End of Q4", "End of OT1") with the pause tone. Header is the feed that confirms it, so the break is named from Header's game time (found in implementation: naming it from the latest play mislabelled 80+ states in which Play-by-Play was already in the next period). When Play-by-Play already has a real play in a later period (a `BP` included), the next period has begun and play is on. When Play-by-Play has its own stoppage (timeout, period end) it still wins. When Header has a period, nothing changes.
- **Top-left badge:** during play it shows the mode instead of repeating the phase: "Live" with the pulsing dot in live mode, "Playback" in playback, "Replay" in the shared replay. Other phases keep their labels (Scheduled, Awaiting feed, Pregame, Finalizing, Final).
- Must not break: the existing `moments` tests (their Header fixture has no period field, so the new rule does not apply), the browser test that expects "Final", and the scoreboard layout at the three breakpoints.

- **Overtime period of closing plays** (found in implementation): the adapter numbered an overtime's closing `EP`/`EG` as the next overtime, because they carry the next minute (game 58 had one overtime but its end read "End of OT2"). Closing plays now count from the minute before; a `BP` at that minute still starts the next overtime.

## Build steps

- [x] 1. **Period and break rule.** Add `displayPeriod` and the Header-confirmed break rule in `gameStatus`, with tests:
  - Header period wins.
  - Header `""`: the latest real play's period, ignoring substitutions.
  - No plays: undefined.
  - Header `""` + `00:00` with an action last gives "End of Q1" and "Halftime" for Q2.
  - An `EP` still gives its own label.
  - A timeout still names its team.
  - Header with a period plus an action gives "Play on".

  *Done when:* `npm run typecheck` and the moments tests pass.
- [x] 2. **Scoreboard wiring.** Use `displayPeriod` in the clock line and the mode badge in the top-left during play.
  *Done when:* `npm run build` and `npm test` pass. In the running app, playback at a break shows `Q2 · 00:00` with "Halftime" and the "Playback" badge, and play shows `Qn · mm:ss` with "Play on". A replay of the recordings shows no in-play state where the clock line reads "In progress", and no state where Header reports a break while the chip says "Play on".
- [x] 3. **Period table follows the clock line (F-01, from /audit).** The period table passes `displayPeriod` as the period that decides which columns count as played, so at halftime Q3 reads "–" next to a clock line reading Q2. `reconcileBox` keeps `currentPeriod` for where a score difference goes (F-08).
   *Done when:* a replay of the recordings shows no break state where the table shows the next period as played without points in it, `npm run build` and `npm test` pass, and the running app shows "–" for Q3 at halftime.

Step 3 result: across 5,735 break states the table showed the next period as played without points 4,456 times before and 0 after; at halftime in game 56 it reads Q1 28/18, Q2 18/18, Q3 "–" next to `Q2 · HALFTIME`.

Result: replaying the 7 recordings (28,925 in-play states): the clock line always has a period, no Header break shows "Play on" unless Play-by-Play already has plays in the next period, and no break chip disagrees with Header's game time. In the running app (game 56 playback) the badge reads PLAYBACK throughout play, the line reads `Q1 · 00:00` with END OF Q1 and `Q2` with HALFTIME, and "In progress" never appears during play. The badge uses the live colour and pulsing dot only in live mode.

## Verify

- `npm run build && npm test` green.
- Playback of game 56: at the end of Q1 the scoreboard reads `Q1 · 00:00` with "End of Q1", at halftime `Q2 · 00:00` with "Halftime", and the top-left badge reads "Playback" throughout play.


<!-- blueprint:completion {"schemaVersion":2,"specBytes":5971,"specSha256":"127439e2dc718de44f38525ef0b1e56dc4a66fc6455eb8a2c3802d9719a1ddb5","branch":"refs/heads/fix/scoreboard-clock-and-status-line","head":"808874cf220bd79c3e02794c3551807a769cf8f4","baseRef":"refs/heads/main","baseCommit":"808874cf220bd79c3e02794c3551807a769cf8f4","sourceTree":"79e36bfffa2a9e59c35713c02df8d1f6b2692762","landing":"local-merge","absentOptional":[]} -->

## Findings

### scoreboard-clock-and-status-line/F-01 [P3] closed - Clock line and period table use different current-period rules during breaks

**File:** src/components/Scoreboard.tsx:212 (with src/lib/scoring.ts `currentPeriod`, src/lib/moments.ts `displayPeriod`)
**Found:** 2026-10-18 by /audit (scope: current; lens: quality)
**Why it matters:** The clock line now takes `displayPeriod` (the period that ended during a break, e.g. Q2 at halftime), while the period table passes `currentPeriod` (Header, else Play-by-Play `actualPeriod`, which already names the next period during breaks) as its current period. Replaying the 7 recordings, the two differ in 4,490 of 28,925 in-play states, all at breaks (line Q2 vs table Q3: 3,616; Q1 vs Q2: 464; Q3 vs Q4: 410). On screen at halftime the clock line reads Q2 while the table marks Q3 as played and shows its feed value (0) instead of "–". The totals stay right; the F-08 replay showed no finished period off its final value from this rule.
**Suggested fix:** Keep `currentPeriod` for `reconcileBox` (it places a new period's first basket correctly, F-08) but pass `displayPeriod` as the table's `period` prop for which columns count as played, or document why the two differ. Nothing is deleted; no current requirement is lost.
**Resolution:** Fixed in spec step 3: the period table passes displayPeriod(h, plays) as its played-columns period (src/components/Scoreboard.tsx), while reconcileBox keeps currentPeriod. Replay of the 7 recordings: next period shown as played without points in 4,456 of 5,735 break states before, 0 after; game 56 halftime shows Q3 "–". Closed 2026-10-18 by /audit (scope: current; lenses: quality, security, performance, tests): Scoreboard.tsx passes displayPeriod for played columns and currentPeriod to reconcileBox; any column receiving points still counts as played (periodPlayed checks points), and a replay of 31,539 states of the 7 recordings shows 0 points hidden behind "–" and 0 tables whose visible cells miss the total. No new defect.
