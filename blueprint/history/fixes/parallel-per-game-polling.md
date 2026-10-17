# Fix: Parallel per-game polling

**Type:** Fix
**Status:** verified
**Branch:** fix/parallel-per-game-polling

## The problem

`Poller.run()` in `server/live.ts` is one sequential loop over every game and endpoint. It sends one request at a time, waits `REQUEST_GAP_MS` (400 ms) after each, and calls `changed(store)` after every single response. Two visible effects:

- **Updates arrive in pieces.** Each endpoint's change is broadcast on its own, so within one game the score, box score, play-by-play and charts change one after another over several seconds.
- **Many games slow everything down.** The 2026-10-16 run (games 55-60, `--interval 5`) measured core gaps of ~5.3 s with 2 games open, ~13.6 s with 4, and ~20 s with 6, whatever `--interval` was. The loop, not the interval, set the cadence.

Upstream CDN age (16-23 s average on everything except boxscore) is a separate cause and is out of scope here. The source reconciliation fix that comes next covers it.

## The fix

Replace the sequential walk with per-game bursts under one global request limit, still inside the single `Poller`:

- **Per-game burst.** On each loop tick, a game that is open, not finished, and not already mid-burst fetches **all of its due endpoints concurrently**. When every request has settled, the poller handles the results in endpoint order (observe/record, schedule the next check, log line) and calls `changed(store)` **once**. Viewers get one update per game per burst, so all panels move in the same render.
- **Games are independent.** A slow or failing game no longer delays the others. Each game has at most one burst in flight.
- **Global cap: `MAX_IN_FLIGHT = 4`** concurrent upstream requests across all games, and **`GAME_IN_FLIGHT = 2`** per game, through a small slot counter in `live.ts` (no dependency). It replaces `REQUEST_GAP_MS` as the politeness bound, and the cap keeps 12 games opening at once from sending 84 requests together. The per-game cap (added during implementation) keeps one game whose requests hang until the 10 s timeout from holding every slot.
- **Request volume follows `--interval`, not the loop.** Expected steady rate is `games x 5 / interval` req/s (3 core endpoints at the interval, 4 supplementary at twice it). Six games at `--interval 10` is ~3 req/s, against ~2.1 req/s measured on 2026-10-16. Six games at `--interval 5` is ~6 req/s. The startup `Schedule:` line states the cap and the expected rate, so volume is visible in the log.
- **403/429 stop, decision for review.** Today exactly one request goes out before a restriction is seen. With concurrency, up to `MAX_IN_FLIGHT - 1` other requests may already be in flight when the first 403/429 lands. Those finish and are logged normally. **No request starts after the first restricted response**, `restrict()` runs once, and every game is halted as today. No retries are added.
- **Unchanged:** `nextPollDelay` and backoff, the schedule read and opening gate, the 10-minute final window, `fetchEndpoint`, per-request log line format, recorder output, `diffState` delivery, `checkedAt`/`validAt`/`changedAt` meanings, and the client.
- `run()` still returns only after every in-flight burst has settled (stop, or restriction), so callers and tests can await it.

## Build steps

- [x] 1. **Concurrent bursts in the Poller.** Rework `Poller.run()` into a tick that starts per-game bursts under the `MAX_IN_FLIGHT` slot limit. Drop `REQUEST_GAP_MS`. Update `tests/pipeline.test.ts` (restriction: both games halted, the restriction logged once, no request starts after the first 429, total requests <= `MAX_IN_FLIGHT`) and the "sequential" comment in `tests/poller-schedule.test.ts`. Add tests with a delayed fake fetch: two games each get exactly one `changed()` per burst, with all due endpoints' `checkedAt` set when it fires; concurrent requests never exceed `MAX_IN_FLIGHT`; and a game whose requests hang does not block the other game's bursts.
   *Done when:* `npm run typecheck`, `npm run build`, and `npm test` pass, including the live-transport tests.
- [x] 2. **Visible cadence.** Update `describeSchedule` to state per-game bursts, the in-flight cap, and the expected req/s for the configured game count, and update the "Live polling scheduler" line in `blueprint/context/project-overview.md`.
   *Done when:* a mock live start (`tests/support` server) prints the new `Schedule:` line, and its test asserts it.

- [x] 3. **Repair review findings F-01 and F-02.** Restrict as soon as a worker sees a 403/429, so the single ACCESS RESTRICTED line names the first restricted request and every game is pushed at once, instead of waiting for that game's burst to settle. Reword the Poller class comment that still said "sequential". Add a test where game 54's Header is restricted first while its BoxScore is slow and game 55's later 429 settles first. The restricted request is logged first, then the ACCESS RESTRICTED line. Because requests still in flight now log after that line, the live-transport restriction test waits 500 ms for them before asserting that no further requests appear.
   *Done when:* the new test names `E2026:54 header` (it fails on the previous code), and `npm run build` and `npm test` pass.

## Verify

- `npm run build && npm test` green.
- Live, next multi-game evening: `npm run dev -- --live --season E2026 --games <4-6 games> --interval 10`. In `recordings/monitor-*/observations.csv`, gaps between `live_header` checks should sit near 10 s with all games open (previously ~20 s at 6 games). On the page, the scoreboard, box score and play-by-play should change together when a burst lands.
- The `RESOURCES` lines show upstream requests per interval near the expected rate in the `Schedule:` line.


<!-- blueprint:completion {"schemaVersion":2,"specBytes":5732,"specSha256":"0531f026a8d1ee72eda42a4c2ec7067eba7c2140548cafd92c54865f2123407a","branch":"refs/heads/fix/parallel-per-game-polling","head":"7c3695377cbdc0d36ec9648407491674923bf369","baseRef":"refs/heads/main","baseCommit":"08e00d147ca0d300b476acbe9096a42fdd556523","sourceTree":"959becff2ff915fc33ae51cec7b25cd3ab332bdf","landing":"local-merge","absentOptional":[]} -->

## Findings

### parallel-per-game-polling/F-01 [P3] closed - ACCESS RESTRICTED line can name a later 403/429 and is delayed until a burst settles

**File:** server/live.ts:268
**Found:** 2026-10-17 by /audit independent (scope: current; lens: quality)
**Why it matters:** `restrict()` runs from `settle()`, which only runs after the restricted game's whole burst has finished, and in endpoint order. When game A gets the first 429 while its other worker still waits on a slow request (up to the 10 s timeout), a later 429 from game B whose burst settles first is the one named in the single ACCESS RESTRICTED line. A scratch probe (fake fetch: 54 header 429 at ~100 ms with 54 boxscore at 1.5 s; 55 header 429 at ~400 ms) logged `ACCESS RESTRICTED: HTTP 429 from E2026:55 header` at 414 ms, while the first restriction came from E2026:54 header at ~100 ms, whose lines appeared at 1516 ms. Until that settle, the other games are not marked halted or broadcast. No request starts after the first 429 (the `done` getter checks `halted`), so the stop guarantee holds; only the log attribution and its timing drift from the pre-change behavior.
**Suggested fix:** Call `restrict()` as soon as a worker sees a `blocked` outcome (for example right after `fetchEndpoint` returns in the worker), keeping `settle()` for the per-request line. Add a pipeline assertion that the ACCESS RESTRICTED line names the first restricted request.
**Resolution:** fixed in spec step 3: the worker calls restrict() as soon as fetchEndpoint returns a blocked outcome and pushes every game; settle() only logs. Regression test in tests/poller-bursts.test.ts. Closed 2026-10-17 by independent re-review of 7c36953: server/live.ts:243-249 calls settle() then restrict() and pushes every game in the same continuation that receives the first blocked outcome (restrict() is idempotent via the `blocked` guard at :133); the new test "the restriction is logged at once and names the first 403/429" passes and names E2026:54 header. No new defect found in the repair.

### parallel-per-game-polling/F-02 [P3] closed - Poller class comment still says "sequential"

**File:** server/live.ts:106
**Found:** 2026-10-17 by /audit independent (scope: current; lens: quality)
**Why it matters:** The comment "One sequential scheduler for every configured game and endpoint" now contradicts the per-game concurrent bursts this fix introduced (the spec and the test comment in `tests/poller-schedule.test.ts` were updated, this one was not).
**Suggested fix:** Reword to "One scheduler for every configured game and endpoint; per-game bursts under MAX_IN_FLIGHT/GAME_IN_FLIGHT."
**Resolution:** fixed in spec step 3: comment now describes per-game bursts under MAX_IN_FLIGHT and GAME_IN_FLIGHT. Closed 2026-10-17 by independent re-review of 7c36953: server/live.ts:106-107 reads "One scheduler for every configured game and endpoint: per-game bursts under MAX_IN_FLIGHT and GAME_IN_FLIGHT."

## Independent review

**Status:** passed
**Target commit:** 7c3695377cbdc0d36ec9648407491674923bf369
**Base commit:** 08e00d147ca0d300b476acbe9096a42fdd556523
**Base ref:** main
**Spec hash:** 0531f026a8d1ee72eda42a4c2ec7067eba7c2140548cafd92c54865f2123407a
**Prepared by:** claude
**Builder model:** claude-opus-5-5
**Requested reviewer:** claude
**Requested model:** claude-opus-5-5
**Requested execution:** automatic
**Requested at:** 2026-10-17T21:22:55Z
**Workflow:** regular
**Check required:** no
**Reviewer adapter:** claude
**Reviewer model:** claude-opus-5-5
**Reviewer context:** fresh subagent
**Actual execution:** automatic
**Reviewed at:** 2026-10-17T21:31:01Z
**Scope:** current
**Lenses:** quality, security, performance, tests
**Verdict:** passed
**Check result:** not-required

### Handoff

Review the active spec and the complete `08e00d147ca0d300b476acbe9096a42fdd556523..7c3695377cbdc0d36ec9648407491674923bf369` delta in a fresh
session or isolated subagent without the builder conversation. Run all Audit lenses from scratch.
Run Check when required above. Do not edit product code, accept findings, or
reuse the existing findings as the review scope.

### Commands

- `npm run typecheck`: pass
- `npm run build`: pass
- `npm test`: fail on first run (1 of 141: browser test "playback offers every recorded game..." timed out under full-suite load; it is in the untouched playback path and passed alone in 15 s), then pass on a full rerun (141/141)
- `node --import tsx --test --test-name-pattern="playback offers every recorded game" tests/browser.test.ts`: pass
- Scratch probes outside the repo (fake fetch, no network) against server/live.ts: abort with queued slot waiters, throwing `changed`, schedule 429 with queued waiters, stop mid-burst: run as evidence below

### Evidence

- Preconditions verified: HEAD = target 7c3695377cbdc0d36ec9648407491674923bf369, merge-base(main, HEAD) = base 08e00d147ca0d300b476acbe9096a42fdd556523, spec SHA-256 of raw bytes matches, tree clean except review.md and findings.md
- Reviewed full delta (server/live.ts, server/index.ts, tests/pipeline.test.ts, tests/poller-bursts.test.ts, tests/poller-schedule.test.ts, tests/live-transport.test.ts, project-overview.md, spec) plus server/state.ts apply, server/schedule.ts, server/recorder.ts, and the Poller wiring in server/index.ts
- Restriction guarantee: `done` includes any halted store, which `GameStore.apply` sets synchronously on 403/429, so `acquire()` refuses new slots before the restricting worker resumes; pipeline test asserts no fetch starts after halt and one ACCESS RESTRICTED line
- Probes: 3 hanging games abort with 2 queued workers resolves run() with only 4 requests started; throwing `changed` rejects run() with that error and aborts; schedule 429 with queued workers starts no request, logs one restriction, resolves when in-flight requests finish; stop mid-burst drops a completed Header observation (F-05)
- F-01 and F-02 repairs re-examined in server/live.ts:106-107 and :243-249 and closed

### Findings

- F-01 [P3] closed
- F-02 [P3] closed
- F-03 [P3] open (test gap: abort with queued waiters and burst exception paths untested)
- F-04 [P3] unverified (microtask-ordering windows around a schedule restriction; not reproduced)
- F-05 [P3] open (stop mid-burst drops completed responses from log, recording, and request count)

### Remaining risk

- The playback browser test timed out once under full-suite load (passed alone and on a full rerun); possible load-sensitive flakiness outside this delta
- New poller-bursts tests rely on wall-clock windows (200-800 ms) and may be sensitive to heavy machine load
- Not verified against live EuroLeague: real cadence near the configured interval with 4-6 games and the per-burst UI update (spec Verify live step)
- Two games whose requests all hang can hold all 4 global slots for up to the 10 s timeout per request, delaying other games; accepted by the spec's cap design
- Check was not required and was not run
