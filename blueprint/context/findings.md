# Findings

> **Generated file.** The findings ledger: review findings raised by `/audit`
> against the work in progress, each with a durable ID, severity (P0-P3), and
> status. `/implement` marks repaired findings `fixed`, a later `/audit` pass
> moves them to `closed`, and `/complete` refuses to land while any P0 or P1
> finding is `open` or `fixed`, then archives resolved findings with the work
> and resets this file.

### F-08 [P3] open - The break fallback puts the first basket of a new period into the previous period while Header still reports the break

**File:** src/lib/scoring.ts:36
**Found:** 2026-10-18 by /audit independent (scope: current; lens: quality, tests)
**Why it matters:** Step 7 gives the difference to the latest period with points when Header has no period, on the premise that nobody scores in a break. But Header is the most-cached feed, so it keeps reporting the break (`period` "") for up to ~30 s after the next period has started, while BoxScore totals already count its first basket. The basket is then added to the period that already ended. A scratch probe (outside the repo, all 7 recordings in `data/`, no network) replayed every frame and compared each reconciled period cell with that period's final value: 5 states in games 48, 55, 58 and 59 show a finished period too high (for example game 48 shows the away team's Q3 as 19 where the final is 16 for ~29 s; game 55 shows the home team's Q2 as 29 vs 27 for ~23 s), about 79 s in total. The table still adds up to the total, so the step's own check passes, but the period figures are not what any feed reports and correct themselves when Header moves on. In every one of those states `playbyplay.actualPeriod` already named the new period. No unit test covers a basket arriving while Header still reports the break.
**Suggested fix:** When Header has no period, use the Play-by-Play `actualPeriod` (the probe found 0 wrong or non-adding states with it as the fallback across the same frames), keeping the latest-scored-period and Q1 fallbacks for when it is missing; add a scoring test for a next-period basket during a Header break. Nothing to delete; no current requirement is lost.
**Resolution:**
