# Fix: Reconcile score across feeds

**Type:** Fix
**Status:** verified
**Branch:** fix/reconcile-score-across-feeds
**Fixes:** F-03, F-04, F-05, F-06, F-07

## The problem

The big scoreboard number comes only from Header (`Scoreboard.tsx` reads `game.data.header.score`). Header is served from the EuroLeague CDN cache (average age ~16 s, up to ~30 s). BoxScore is never cached. In the 2026-10-16 recordings a new total appeared in Header a median 13-15 s after BoxScore (games 55, 57, 58), with the slowest 10% over 40 s. The page already shows BoxScore data next to it: the period scores under the scoreboard, team totals, and player points. So the big score visibly disagrees with the period scores and the box score for 15-40 s after every basket.

The same happens on the score evolution chart. It is drawn only from the Evolution feed (average age ~23 s, up to ~49 s), so its line ends one or more baskets behind the scoreboard.

The parallel polling fix removed our own delay. This lag is upstream.

## The fix

Show the most advanced score any feed reports, as a pure helper in `src/lib/scoring.ts`, used by the client for live, replay, and playback alike. The server, protocol, stored endpoint data, and `changedAt` meanings stay unchanged.

- **`currentScore(data)`** returns `[home, away]` from whichever of these reports the highest total: Header `score`, BoxScore team totals (`boxscore[0]`/`[1]` `totals.points`, same home/away order as Header, confirmed on the game 48 recording), and the last Play-by-Play play with a score. On equal totals it prefers BoxScore, then Play-by-Play, then Header, so a corrected split from the freshest feed wins. Returns `undefined` when no feed has a score. Every value is a reported feed value. Nothing is simulated, so the "display feed values as reported" rule holds.
- **Scoreboard** shows `currentScore` instead of `header.score`, and the +1/+2/+3 badges (`useScoreGains`) follow it. Team names, codes, clock, and period stay from Header. **Known limitation:** the clock can now be up to ~30 s behind a score that already counts the latest basket. Header is the only clock source.
- **Score evolution** (dashboard and detail chart): when `currentScore` is ahead of the Evolution feed's last point, the chart appends one point at the latest scoring play's game minute (taken from its period and remaining-clock `MM:SS`; a regulation quarter is 10 min, overtime 5 min). Minutes are 0-based as the Evolution feed counts them: minute k is the span ending at k + 1, so the rule is `ceil(elapsed) - 1`, clamped to the period start (step 6 corrected the first `floor(elapsed)` rule). Without a scoring play, the last point is raised instead. It does not extend the minute axis unless that minute is past the last one. When Evolution catches up, its own data replaces the extra point. A pure `extendEvolution(evolution, score, minute)` in `src/lib/` keeps this testable.
- **Out of scope:** Comparison and ShootingGraphic. Only some of their rows can be rebuilt from fresh feeds (offensive rebounds and the fast-break/second-chance figures cannot). Their panel already says "Independent feeds can update at different times". Per-source upstream age in Source health is also out of scope.
- Must not break: corrections that lower a score. Once every feed reports the lower value, it shows. While stale Header still holds the higher total, the higher one shows, at most ~30 s, as today. Must also not break the playback final scores, pregame zeros (no feed has a score, so nothing shows, as today), or the browser tests.

## Build steps

- [x] 1. **Reconciled score.** Add `currentScore` to `src/lib/scoring.ts` and use it in `Scoreboard.tsx` for the numbers and the gain badges. Unit tests in `tests/scoring.test.ts`: header behind box score, play-by-play ahead of both, header ahead (box score correction pending), equal totals with a different split (box score wins), no data, and pregame zeros.
   *Done when:* `npm run typecheck` and the scoring tests pass.
- [x] 2. **Evolution head.** Add `extendEvolution` plus the play-to-game-minute helper in `src/lib/` and use them in the `Evolution` chart. Unit tests: no extension when Evolution is level or ahead; one appended point at the right minute for Q2 `04:30` (minute 15) and OT1 `02:00` (minute 42, after step 6); an empty Evolution feed stays empty, because the chart's waiting state is kept.
   *Done when:* `npm run build` and `npm test` pass, including the browser tests.

- [x] 3. **Period tables and Evolution as a source** (found checking playback in the running app). The period table under the scoreboard and the detail quarter table now use `reconcileBox`: each team total is the reconciled score and the current period is that score minus the other periods. The box score's own period points (ByQuarter) trail its team totals in 14-20% of snapshots (games 48, 57, 58), so before this the table often did not add up even without a faster feed. `currentScore` also takes the Evolution feed's last point, last in the tie order: in the six recorded games every feed, Evolution included, is sometimes alone ahead (Evolution 26-62 times per game). The box score tab's totals row stays as reported, because it is the sum of player stats.
   *Done when:* unit tests cover the reconciled period table (feed ahead, ByQuarter lagging its own total, overtime column, Header period lagging, unknown period) and Evolution as a source. In the running app, a 120-point sweep of game 57 and a 60-point sweep of game 58 (with overtime) show the big score, the period-table total, the sum of its periods, and the evolution line's end all equal at every point.
- [x] 4. **Poller findings F-03, F-04, F-05** (from the parallel polling fix). F-05: a stop mid-burst now logs, records and counts responses that already arrived, and drops only requests aborted before any response. F-04: `restrict()` wakes queued workers, and a worker re-checks for a stop or restriction after taking its slot, before sending. F-03: tests for stopping with queued workers and for an error inside a burst.
   *Done when:* a poller-bursts test shows a Header that arrived before the stop is observed and logged while aborted requests are not (it fails on the previous code), and the F-03 tests pass.
- [x] 5. **Favicon 404.** `index.html` declares an empty icon, so the browser stops requesting the missing `/favicon.ico` (the only console error on the page).
   *Done when:* the page loads with no console errors.

- [x] 6. **Whole-minute plays (F-06, from the independent review).** `playMinute` used `floor(elapsed)`, which put plays on a whole-minute clock (Q2 `01:00`, Q4 `00:00`) one minute after Evolution's index. It now uses `ceil(elapsed) - 1`, clamped to the period start. Checked against every scoring play in the 7 recordings: the old rule disagreed with Evolution on 11 of 642, the new rule on 0.
   *Done when:* the scoring tests assert Q2 `01:00` is 18, Q4 `00:00` is 39, Q1 `10:00` is 0 and OT1 `02:00` is 42, and `npm run build` and `npm test` pass.

- [x] 7. **Breaks and panel notes (F-07 and a remaining risk, from the independent re-review).** During breaks Header reports no period, so the period table's periods did not add up to its total for up to ~40 s; `reconcileBox` now gives the difference to the latest period with points (nobody scores in a break), or to Q1 when a first basket arrives before Header has a period. Over all 31,539 in-play states of the 7 recordings, every period table now adds up to its total. The detail page notes "Reported period totals" and "Cumulative points by feed minute" now say the values follow the latest reported score.
   *Done when:* scoring tests cover the break fallback, the tip-off fallback and an untouched pregame table, and `npm run build` and `npm test` pass.

## Verify

- `npm run build && npm test` green.
- Playback (`npm run dev`, game 57 or 58 from Friday's recordings): during play, the big score matches the period-score total under the scoreboard after each basket. The evolution line ends at the scoreboard's score. Final scores are unchanged.
- Next live evening: after a basket, the scoreboard, period scores and box score team totals change in the same update instead of the scoreboard trailing by 15-40 s.


<!-- blueprint:completion {"schemaVersion":2,"specBytes":8263,"specSha256":"b774bb0fd3ff961b46af5bbbf6c520ac9b3a2767a3b65257fc4113730a9d24cd","branch":"refs/heads/fix/reconcile-score-across-feeds","head":"6b8194b2911252524941ef9872d308e607ec3dd5","baseRef":"refs/heads/main","baseCommit":"7800657ea3bbff7d2dce0e8831b736af6701569c","sourceTree":"db8f03caa26ba2b1431cd6f4bd74e35f11c5bb62","landing":"local-merge","absentOptional":[]} -->

## Findings

### reconcile-score-across-feeds/F-03 [P3] closed - New abort-with-queued-waiters and burst-exception paths have no test

**File:** server/live.ts:290
**Found:** 2026-10-17 by /audit independent (scope: current; lens: tests)
**Why it matters:** The fix adds in-scope logic for waking queued slot waiters on abort (`run()` abort listener, `release()` wake-all) and for capturing a burst exception, aborting, awaiting the other bursts, and rethrowing from `run()`. The new tests stop the poller only when no worker is queued on a slot (`tests/poller-bursts.test.ts` finishes after the first bursts, or with only the hanging game's two requests in flight), and no test makes a burst throw. A regression that strands queued workers on stop, or swallows a burst error, would still pass `npm test`.
**Suggested fix:** Add a poller-bursts test that aborts while more than `MAX_IN_FLIGHT` requests are queued (for example 3 games with hanging fetches) and asserts `run()` resolves, plus one where `changed` throws and `run()` rejects with that error after the other bursts settle.
**Resolution:** Re-examined 2026-10-17 against 7c36953: still open. No test in tests/ aborts with workers queued on a slot or makes a burst throw. A scratch probe (outside the repo, fake fetch) showed the current code behaves correctly: with 3 hanging games, abort resolves run() and no fifth request starts; a throwing `changed` makes run() reject with that error and aborts the poller. The gap is coverage only. Fixed in fix/reconcile-score-across-feeds step 4: tests "stopping while workers wait for a slot resolves run() without starting them" and "an error inside a burst stops polling and rejects run() with that error" in tests/poller-bursts.test.ts. Closed 2026-10-17 by /audit independent against dbd1b58: both tests are present in tests/poller-bursts.test.ts and pass (3 hanging games queue 2 workers behind MAX_IN_FLIGHT; run() resolves with maxTotal 4; a throwing `changed` rejects run() with that error and aborts the poller). The single-game error test does not exercise "after the other bursts settle", but the original gap (no test for queued-waiter abort or a burst exception) is gone. No new defect in the repaired code.

### reconcile-score-across-feeds/F-04 [P3] closed - Slot handoff relies on microtask ordering when a restriction lands

**File:** server/live.ts:131
**Found:** 2026-10-17 by /audit independent (scope: current; lens: performance)
**Why it matters:** Two narrow windows exist. (1) `restrict()` sets `blocked` without calling `wake()`. If a schedule 403/429 is applied between a `release()` that resolved a waiter and that waiter resuming, the woken waiter returns `false` without a later release, and further queued workers could stay parked with no in-flight request left to wake them, so `run()` would never return. (2) A worker does not recheck `done` between `acquire()` resolving and calling `fetchEndpoint` (lines 240-242), so a 429 applied in that microtask gap could still let one request start. Both need two independent I/O completions to resolve inside the same microtask drain; this was not reproduced.
**Suggested fix:** Call `this.wake()` at the end of `restrict()`, and recheck `this.done` in the worker before `fetchEndpoint` (releasing the slot when done).
**Resolution:** Re-examined 2026-10-17 against 7c36953: still unverified, narrower than stated. Window (1) is reachable only from the schedule restriction path (readSchedule at :157-159), because a game-endpoint restriction always runs inside a worker that then calls release() with `done` true, which wakes every waiter. A probe with a schedule 429 applied while 2 workers were queued behind 4 in-flight requests started no new request, logged one ACCESS RESTRICTED line, and run() resolved when the in-flight requests finished; stranding would need every slot holder to release inside the same microtask drain as the schedule 429, and in the server a run() that never resolves after a restriction has no visible effect until shutdown aborts it. Window (2) was not reproduced. Fixed in fix/reconcile-score-across-feeds step 4: restrict() now calls wake() so queued workers see a schedule restriction at once, and each worker re-checks `done` after acquire() resolves, before fetchEndpoint, so no request starts in that gap. Closed 2026-10-17 by /audit independent against dbd1b58: server/live.ts:143 `restrict()` now calls `wake()`, so queued waiters re-run `acquire()`, see `done`, and return false; server/live.ts:246 re-checks `done` after the slot is taken and the `finally` still releases it. Both windows are removed; the break drops only the endpoint already shifted from a stopping burst. No new defect found.

### reconcile-score-across-feeds/F-05 [P3] closed - Stopping mid-burst drops already-completed responses from the log, recording, and request count

**File:** server/live.ts:256
**Found:** 2026-10-17 by /audit independent (scope: current; lens: quality)
**Why it matters:** `burst()` returns as soon as the stop signal is aborted, before settling any result. Responses that completed before the stop have already been applied to the store by `fetchEndpoint` (checkedAt, data, health), but they are never passed to `observe` (recorder `observations.csv` row, raw snapshot, RESOURCES request count) and never get their terminal log line. Before this change, a completed response was always observed and logged before the next request started, so only the aborted request itself was skipped; now up to 6 completed observations per open game can be lost on shutdown. A scratch probe (fake fetch: Header returns at once, other endpoints take 1 s; stop at 300 ms) showed Header applied to the store (`checkedAt` set) with `observed: []` and no log line. The spec lists recorder output and per-request log lines as unchanged. Impact is limited to the tail of a run.
**Suggested fix:** In the worker, drop a result only when the stop was aborted while that request was in flight (for example `if (!this.stop.signal.aborted) results.set(endpoint, result)`), and in `burst()` settle the collected results before returning on abort, skipping only the final `changed()` push. Add a poller-bursts assertion that a response completed before stop is observed and logged.
**Resolution:** Fixed in fix/reconcile-score-across-feeds step 4: burst() settles (observe, log) every collected result before returning on stop and skips only the final changed() push; a worker drops a result only when the stop aborted it before any HTTP response (httpStatus 0). Regression test "stopping mid-burst still logs and records responses that already arrived" fails on the previous code. Closed 2026-10-17 by /audit independent against dbd1b58: server/live.ts:249 drops only stop-aborted results with no HTTP status, and :262-266 settle (observe, log) collected results before the abort return, skipping only the final `changed()` push. The regression test passes on dbd1b58. Settling after abort writes through sync log/recorder writers (server/index.ts:64-71, server/recorder.ts), so no closed-stream risk. No new defect found.

### reconcile-score-across-feeds/F-06 [P3] closed - Play-to-minute mapping is one minute late on whole-minute clocks

**File:** src/lib/scoring.ts:61
**Found:** 2026-10-17 by /audit independent (scope: current; lens: quality, tests)
**Why it matters:** The spec says the carried evolution point uses the game minute "as the Evolution feed counts them". `playMinute` uses `floor(elapsed)`, but the recordings show Evolution places a basket at an exact whole-minute clock in the previous minute (effectively `ceil(elapsed) - 1`). A scratch probe over all seven recordings in `data/` compared every final scoring play with the first final Evolution index reaching its total: 11 of about 640 scoring plays disagree, every one at a `MM:00` clock (for example Q2 `01:00` maps to 19 where Evolution uses 18, Q4 `00:00` maps to 40 where Evolution uses 39, in games 48 and 58). While Evolution lags, the carried point is drawn one minute late; when the feed catches up the series gets shorter, so the line jumps instead of animating. The unit test at tests/scoring.test.ts:49 asserts the Q4 `00:00` to 40 mapping the recordings contradict, and the spec's OT1 `02:00` to 43 example follows the same convention. Effect is transient and cosmetic; no score value is wrong.
**Suggested fix:** Map with `Math.max(start, Math.ceil(start + length - remaining) - 1)` (or carry the upstream `MINUTE` field the PlaybyPlay adapter already reads), and update the spec examples and tests/scoring.test.ts:49-50 after the user confirms the convention. No current requirement is lost.
**Resolution:** Fixed in step 6: playMinute uses ceil(elapsed) - 1 clamped to the period start; tests assert Q2 01:00 = 18, Q4 00:00 = 39, Q1 10:00 = 0, OT1 02:00 = 42. Against all 7 recordings the new rule matches Evolution on 642 of 642 scoring plays (the old rule missed 11). Closed 2026-10-17 by /audit independent against 66a11c7: src/lib/scoring.ts:61 now returns `Math.max(start, Math.ceil(start + length - remaining) - 1)`; a scratch probe (outside the repo, recordings in `data/`, no network) compared every final scoring play's `playMinute` with the first final Evolution index reaching its total and found 0 mismatches and 0 unparsed clocks out of 642. Whole-minute clocks are exact in floating point (seconds 0), so the ceil boundary is safe. tests/scoring.test.ts asserts Q2 `01:00` = 18, Q4 `00:00` = 39, Q1 `10:00` = 0, OT1 `02:00` = 42 and passes; the spec examples were updated to match. No new defect in the repaired code.

### reconcile-score-across-feeds/F-07 [P3] closed - Detail panel notes still say "reported" for values that are now reconciled

**File:** src/components/DetailPage.tsx:21
**Found:** 2026-10-17 by /audit independent (scope: current; lens: quality)
**Why it matters:** The "Quarter by quarter" panel note reads "Reported period totals", but the table now receives `reconcileBox(...)`: the team total comes from whichever feed is ahead and the current period cell is computed as that score minus the other periods, a value no feed reports. Likewise the "Score evolution" note at :35 says "Cumulative points by feed minute" while the line can end in a point carried from another feed at a minute derived from the play clock. The project rule is to display feed values as reported, and these labels now tell the viewer that is what they see. Cosmetic; no value is wrong.
**Suggested fix:** Reword the two notes (for example "Period totals, current period from the latest score" and "Cumulative points by minute, carried to the latest score"). Nothing to delete; no current requirement is lost.
**Resolution:** Fixed in step 7: the Quarter by quarter note reads "Current period follows the latest reported score" and the Score evolution note "Cumulative points by minute, carried to the latest reported score" (src/components/DetailPage.tsx:21, :35). Closed 2026-10-18 by /audit independent against 6b8194b: both notes at src/components/DetailPage.tsx:21 and :35 now describe what the panels show (the Quarter by quarter table receives `reconcileBox(...)` at :22, and the chart is carried by `extendEvolution` in src/components/charts.tsx:18). No other panel note in the delta still claims raw feed values. No new defect in the repaired code.

## Independent review

**Status:** passed
**Target commit:** 6b8194b2911252524941ef9872d308e607ec3dd5
**Base commit:** 7800657ea3bbff7d2dce0e8831b736af6701569c
**Base ref:** main
**Spec hash:** b774bb0fd3ff961b46af5bbbf6c520ac9b3a2767a3b65257fc4113730a9d24cd
**Prepared by:** claude
**Builder model:** claude-opus-5-5
**Requested reviewer:** claude
**Requested model:** claude-opus-5-5
**Requested execution:** automatic
**Requested at:** 2026-10-17T22:49:17Z
**Workflow:** regular
**Check required:** no
**Reviewer adapter:** claude
**Reviewer model:** claude-opus-5-5
**Reviewer context:** fresh subagent
**Actual execution:** automatic
**Reviewed at:** 2026-10-17T22:58:00Z
**Scope:** current
**Lenses:** quality, security, performance, tests
**Verdict:** passed
**Check result:** not-required

### Handoff

Review the active spec and the complete `7800657ea3bbff7d2dce0e8831b736af6701569c..6b8194b2911252524941ef9872d308e607ec3dd5` delta in a fresh
session or isolated subagent without the builder conversation. Run all Audit lenses from scratch.
Run Check when required above. Do not edit product code, accept findings, or
reuse the existing findings as the review scope.

### Commands

- `git rev-parse HEAD`, `git merge-base main HEAD`, `git status --porcelain`, `sha256sum blueprint/context/current-feature.md`: pass (HEAD equals target, merge base equals base, only review.md and findings.md modified, spec hash matches)
- `npm run typecheck`: pass
- `npm run build`: pass
- `npm test`: pass (148 tests, 0 failed, 0 skipped; the browser test ran in headless Chrome)

### Evidence

- Full delta 7800657..6b8194b read: server/live.ts, src/lib/scoring.ts, src/components/Scoreboard.tsx, src/components/DetailPage.tsx, src/components/charts.tsx, index.html, tests/scoring.test.ts, tests/poller-bursts.test.ts, plus the helpers and callers they depend on (src/lib/quarters.ts, src/lib/tween.ts, src/series-tween.ts, src/score-gains.ts, src/lib/reveal.ts, server/adapters.ts).
- Scratch probe outside the repo over all 7 recordings in data/ (5,506 frame states with a box score, no network): every reconciled period table adds up to its total; the reconciled score drops only on corrections that every leading feed shares; every shortening of the carried evolution series comes from the Evolution feed itself shrinking; 5 states put a basket in the wrong period (F-08).
- F-07 re-examined against 6b8194b and closed.

### Findings

- F-07 [P3] closed
- F-08 [P3] open (non-blocking)

### Remaining risk

- Check was not required and was not run; the spec's running-app sweeps and next-live-evening verification are not proven by this review.
- The recording probe replayed playback frame states only, not a live run; upstream behavior beyond the 7 recordings is unverified.
