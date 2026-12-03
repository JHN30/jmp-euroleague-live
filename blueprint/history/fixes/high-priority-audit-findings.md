# Fix: High priority audit findings

**Type:** Fix
**Status:** verified
**Branch:** fix/high-priority-audit-findings
**Fixes:** F-01, F-02, F-03, F-04, F-05, F-06, F-15

## The problem

The audit identified a destructive test guard gap, a collector that can stop without exiting, and four ways valid game data can be lost or displayed incorrectly.

## Build steps

- [x] F-01. Require an explicit dedicated test database and compare effective PostgreSQL connection targets. Done when an omitted name or equivalent live target is rejected before connecting.
- [x] F-02. Shut down after an unexpected poller failure. Done when a mocked recording failure exits nonzero and the existing 403/429 halt continues serving HTTP.
- [x] F-03. Reject play-by-play responses missing the active period's collection. Done when a partial payload preserves valid plays and valid empty pregame data still works.
- [x] F-04. Record observation completion times and build monotonic playback timelines from existing recordings. Done when replay reaches the final frame even with reversed input timestamps.
- [x] F-05. Keep an evicted game's pending write until it succeeds. Done when a transient failure during removal can recover without the game being listed.
- [x] F-06. Prefer the completed game's Header score when a feed disagrees. Done when a stale high score cannot override a downward final correction.
- [x] F-15. Keep the nonzero exit code when an unexpected poller failure arrives with a 403/429 halt. Done when a recording failure in the same burst as a 429 keeps serving the halt and a later graceful stop exits 1.

## Verify

Add focused regression cases in the existing suites. Run the build, lint, and local tests. Validate the destructive test guard without connecting before any configured PostgreSQL cases.

Typecheck, lint (no errors), and build pass. All 432 non-browser tests pass with the configured local PostgreSQL cases, and all 30 browser tests pass when tests/browser.test.ts runs on its own. One combined npm test run stalled in the browser file under load (open F-14); both tests that failed there passed when rerun alone. The independent review remains pending.


<!-- blueprint:completion {"schemaVersion":2,"specBytes":2173,"specSha256":"34200f2b182a2c58617480d3cbeac57eccfc411571415aa3a5e239b815bb170b","branch":"refs/heads/fix/high-priority-audit-findings","head":"3118dc4ee02a89480b1488ba727240fbd3355b8f","baseRef":"refs/heads/main","baseCommit":"0306a8784146e5fc7eddfda9392992fe1b2178fc","sourceTree":"28a318cac96cb6fde0342429535d377e92806415","landing":"local-merge","absentOptional":[]} -->

## Findings

### high-priority-audit-findings/F-01 [P0] closed - Database tests can drop the configured local live schema

**File:** tests/database.test.ts:33
**Found:** 2026-12-03 by /audit (scope: full, lens: security and tests)
**Why it matters:** The guard compares literal URL paths. With an omitted database name, the PostgreSQL driver can resolve the target through PGDATABASE or the connection user. The test and live URLs can therefore pass the equality check and resolve to the same database. The suite then drops the live schema with CASCADE. Verified the effective database match using local driver configuration without opening a connection.
**Suggested fix:** Require explicit database names and compare effective connection targets before schema changes. Add an isolated test database name or role check.
**Resolution:** The guard resolves PostgreSQL targets and requires an explicit test database name before connecting. The omission and effective-target regression tests passed, along with the configured local PostgreSQL suite. Closed 2026-12-03 by /audit (scope: current): the guard resolves both sides through the pg client defaults (PGDATABASE, PGPORT) without connecting and runs before any schema drop; 431 non-browser tests passed with the PostgreSQL cases not skipped.

### high-priority-audit-findings/F-02 [P1] closed - An unexpected collector failure leaves the service online with frozen data

**File:** backend/src/index.ts:509
**Found:** 2026-12-03 by /audit (scope: full, lens: quality)
**Why it matters:** The poller rejection handler logs and sets process.exitCode but leaves HTTP, SSE keepalives, and the resource timer running. In a mocked auto run, a recording path that could not be written stopped the poller while /healthz returned 200 and /api/status reported running.
**Suggested fix:** Invoke graceful shutdown on unexpected poller rejection so the process exits nonzero. Preserve the existing intentional 403/429 halt behavior.
**Resolution:** Unexpected polling failures trigger shutdown and a nonzero exit. Transport tests passed for the recording failure and the intentional 429 halt. Closed 2026-12-03 by /audit (scope: current): run() rejects only on a stored burst failure; the handler sets exit code 1 and runs the normal shutdown, and the spawned-server regression exits 1. See F-15 for the halt edge.

### high-priority-audit-findings/F-03 [P1] closed - An incomplete play-by-play payload erases accepted game history

**File:** backend/src/adapters.ts:133
**Found:** 2026-12-03 by /audit (scope: full, lens: quality and tests)
**Why it matters:** The adapter accepts a response with the live flag and period but no play arrays. A direct GameStore check verified that a partial response replaced accepted plays with an empty list and marked the source healthy. The writer can also delete the persisted plays for that game.
**Suggested fix:** Validate the play collections required by the response contract and preserve the last valid timeline on incomplete responses. Cover both valid pregame data and a partial response after plays have arrived.
**Resolution:** Active and previously populated periods must have arrays. The partial response regression, valid pregame case, and recorded pipeline tests passed. Closed 2026-12-03 by /audit (scope: current): all six recordings in backend/data replay with zero play-by-play rejections under the new rule (quarters are always arrays; only ExtraTime is null before overtime). See F-16 for the untested overtime transition.

### high-priority-audit-findings/F-04 [P1] closed - Playback can skip frames because converted observations run backward in time

**File:** backend/scripts/record.ts:40
**Found:** 2026-12-03 by /audit (scope: full, lens: quality and tests)
**Why it matters:** The recorder writes request-start timestamps in burst settlement order. The converter preserves file order and playback assumes ascending frame times. Local recordings 88 and 90 contain timestamp reversals. A synthetic two-row recording produced a timeline whose end preceded its start and whose final seek showed a waiting game.
**Suggested fix:** Preserve observation order using response-completion timestamps in new recordings. Normalize the timeline for existing recordings after matching CSV rows to their respective snapshots.
**Resolution:** The recorder uses response completion order and time. Replay applies legacy observations in file order with nondecreasing frame times. Both regressions passed. Closed 2026-12-03 by /audit (scope: current): Map insertion order in burst() is completion order, matching GameStore apply order; the converter pairs snapshots per endpoint in file order, so later snapshot file times do not break pairing; recordings 88 and 90 (6 and 2 reversals) build with timedEvents.

### high-priority-audit-findings/F-05 [P1] closed - Auto discovery drops a pending database retry when a game leaves the list

**File:** backend/src/db/writer.ts:220
**Found:** 2026-12-03 by /audit (scope: full, lens: quality and tests)
**Why it matters:** Auto removal calls forget, which cancels failed-write retries and removes the entry after any active write. A transient database failure near game removal can permanently lose the final lifecycle transition and latest data. A later restart can restore the old collecting state and poll the completed game again.
**Suggested fix:** Keep a removed game's latest uncommitted state eligible for retry until it is saved, and release the writer entry after a successful write.
**Resolution:** Removed games retain their pending writes and captured lifecycle until persistence succeeds. Both the simulated in-flight failure and the configured PostgreSQL retry case passed. Closed 2026-12-03 by /audit (scope: current): every lifecycle transition reaches writer.update through onLifecycle, so the captured lifecycle is current; a retained entry is deleted only after a successful write, and a re-listed game clears gone.

### high-priority-audit-findings/F-06 [P1] closed - A downward score correction can leave the final score or winner wrong

**File:** frontend/src/lib/scoring.ts:13
**Found:** 2026-12-03 by /audit (scope: full, lens: quality)
**Why it matters:** Score reconciliation chooses the largest total from all feeds in every phase. A stale feed with extra points can override a corrected final Header score. In a direct check, a final 79–80 Header and a stale 81–80 Evolution returned 81–80. The disagreement can persist once polling ends.
**Suggested fix:** Define a source of truth for the final score and include a regression case where a corrected final score is lower than a stale source.
**Resolution:** The final Header score drives score displays and the Evolution endpoint on the chart. The downward correction regression passed. The Edge replay smoke test timed out. Closed 2026-12-03 by /audit (scope: current): every currentScore caller in the app passes the phase; final requires Header Live false, and in all six recordings the Header score equals the highest feed score on every final frame (420 frames, 0 mismatches). The browser failures belong to F-14.

### high-priority-audit-findings/F-15 [P3] closed - A failure in the same burst as a 403/429 halt leaves exit code 0

**File:** backend/src/index.ts:511
**Found:** 2026-12-03 by /audit (scope: current; lens: quality)
**Why it matters:** The new handler returns early whenever `poller.halt` is set. Observations are now recorded after the burst, so a 429 and a recorder write failure in the same burst set the halt and also make run() reject. The handler logs POLLER STOPPED but no longer sets `process.exitCode = 1`, which it did before this change. A later manual stop of the halted service then exits 0 and hides the crash. Serving the halt is intended; only the exit code is lost.
**Suggested fix:** Set `process.exitCode = 1` before the halt check and keep the early return, so the halt keeps serving and the process still exits nonzero.
**Resolution:** The handler sets exit code 1 before the halt check. The new transport regression (a 429 and a recording failure in one burst) serves the halted status and exits 1 on a graceful stop; it failed with exit 0 before the change. Closed 2026-12-03 by /audit independent (scope: current; fresh subagent): at 3118dc4 the run() rejection handler in backend/src/index.ts sets `process.exitCode = 1` before the `poller?.halt` early return and calls shutdown otherwise; burst() still records every result (including the restricted one) and settles the restricted endpoint once. Both spawned-server transport regressions passed in the full `npm test` run (462 pass, 0 skipped).

## Independent review

**Status:** passed
**Target commit:** 3118dc4ee02a89480b1488ba727240fbd3355b8f
**Base commit:** 0306a8784146e5fc7eddfda9392992fe1b2178fc
**Base ref:** main
**Spec hash:** 34200f2b182a2c58617480d3cbeac57eccfc411571415aa3a5e239b815bb170b
**Prepared by:** claude
**Builder model:** claude-opus-5-5
**Requested reviewer:** claude
**Requested model:** runtime default (exact model not known until reviewer starts)
**Requested execution:** automatic
**Requested at:** 2026-12-03T14:54:37Z
**Workflow:** regular
**Check required:** no
**Reviewer adapter:** claude
**Reviewer model:** claude-opus-5-5
**Reviewer context:** fresh subagent
**Actual execution:** automatic
**Reviewed at:** 2026-12-03T15:01:39Z
**Scope:** current
**Lenses:** quality, security, performance, tests
**Verdict:** passed
**Check result:** not-required

### Handoff

Review the active spec and the complete `0306a8784146e5fc7eddfda9392992fe1b2178fc..3118dc4ee02a89480b1488ba727240fbd3355b8f` delta in a fresh
session or isolated subagent without the builder conversation. Run all Audit lenses from scratch.
Run Check when required above. Do not edit product code, accept findings, or
reuse the existing findings as the review scope.

### Commands

- `git rev-parse HEAD`, `git merge-base main HEAD`, `sha256sum blueprint/context/current-feature.md`, `git status --porcelain=v1 --untracked-files=all`: pass (target, base, and spec hash match; only blueprint/context/review.md differs)
- `npm run typecheck`: pass
- `npm run lint`: pass (0 errors; warnings only, in files outside the delta)
- `npm run build`: pass
- `npm test`: pass (462 tests, 462 pass, 0 fail, 0 skipped; includes the PostgreSQL cases and tests/browser.test.ts in the combined run)

### Evidence

- Reviewed all 25 product, test, and doc files in the delta (backend adapters, writer, index, live, recorder, recordings, state, timeline; frontend scoring, lag, health, and five components; six test files; docs/operations.md) plus the callers they depend on (Poller.run/discover/reconcile/lifecycle, GameStore.derivePhase, reconcileBox, useScoreGains, finishedGame).
- F-01: the test guard resolves both URLs through `new pg.Client` (no connection), requires a postgres(ql) URL with an explicit name, and runs at module load before any schema drop.
- F-02/F-15: the run() rejection handler sets exit code 1, keeps serving only when `poller.halt` is set, and otherwise runs the normal shutdown; both spawned-server regressions pass.
- F-03: active and previously populated periods must be arrays; overtime periods map to ExtraTime; valid pregame (ActualQuarter 0) still passes.
- F-04: burst() records results in completion order with completion timestamps; timedEvents keeps file order with a nondecreasing clock for timelines and moments.
- F-05: the writer captures lifecycle per update, retains a removed game until a successful write, and clears `gone` on re-listing; every poller lifecycle transition reaches update via onLifecycle.
- F-06: every currentScore caller passes the phase; final uses the Header score and extendEvolution reconciles the last point in either direction.
- Working tree after build and tests still differs from the target only in blueprint/context/review.md.

### Findings

- F-15 [P3] closed by this review.
- No new findings. No P0 or P1 finding is open or fixed.

### Remaining risk

- F-16 [P3] unverified: an overtime feed reporting ActualQuarter 5 with ExtraTime still null would be rejected for one poll; only one overtime recording exists.
- Open P2/P3 findings from the earlier full audit (F-07 to F-14) are outside this fix and remain open or unverified.
- Check was not required and was not run; no manual live-upstream run was performed (no network access).
- No combined Verify command or CI is configured for the project.
