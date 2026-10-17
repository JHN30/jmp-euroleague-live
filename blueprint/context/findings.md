# Findings

> **Generated file.** The findings ledger: review findings raised by `/audit`
> against the work in progress, each with a durable ID, severity (P0-P3), and
> status. `/implement` marks repaired findings `fixed`, a later `/audit` pass
> moves them to `closed`, and `/complete` refuses to land while any P0 or P1
> finding is `open` or `fixed`, then archives resolved findings with the work
> and resets this file.

### F-03 [P3] open - New abort-with-queued-waiters and burst-exception paths have no test

**File:** server/live.ts:290
**Found:** 2026-10-17 by /audit independent (scope: current; lens: tests)
**Why it matters:** The fix adds in-scope logic for waking queued slot waiters on abort (`run()` abort listener, `release()` wake-all) and for capturing a burst exception, aborting, awaiting the other bursts, and rethrowing from `run()`. The new tests stop the poller only when no worker is queued on a slot (`tests/poller-bursts.test.ts` finishes after the first bursts, or with only the hanging game's two requests in flight), and no test makes a burst throw. A regression that strands queued workers on stop, or swallows a burst error, would still pass `npm test`.
**Suggested fix:** Add a poller-bursts test that aborts while more than `MAX_IN_FLIGHT` requests are queued (for example 3 games with hanging fetches) and asserts `run()` resolves, plus one where `changed` throws and `run()` rejects with that error after the other bursts settle.
**Resolution:** Re-examined 2026-10-17 against 7c36953: still open. No test in tests/ aborts with workers queued on a slot or makes a burst throw. A scratch probe (outside the repo, fake fetch) showed the current code behaves correctly: with 3 hanging games, abort resolves run() and no fifth request starts; a throwing `changed` makes run() reject with that error and aborts the poller. The gap is coverage only.

### F-04 [P3] unverified - Slot handoff relies on microtask ordering when a restriction lands

**File:** server/live.ts:131
**Found:** 2026-10-17 by /audit independent (scope: current; lens: performance)
**Why it matters:** Two narrow windows exist. (1) `restrict()` sets `blocked` without calling `wake()`. If a schedule 403/429 is applied between a `release()` that resolved a waiter and that waiter resuming, the woken waiter returns `false` without a later release, and further queued workers could stay parked with no in-flight request left to wake them, so `run()` would never return. (2) A worker does not recheck `done` between `acquire()` resolving and calling `fetchEndpoint` (lines 240-242), so a 429 applied in that microtask gap could still let one request start. Both need two independent I/O completions to resolve inside the same microtask drain; this was not reproduced.
**Suggested fix:** Call `this.wake()` at the end of `restrict()`, and recheck `this.done` in the worker before `fetchEndpoint` (releasing the slot when done).
**Resolution:** Re-examined 2026-10-17 against 7c36953: still unverified, narrower than stated. Window (1) is reachable only from the schedule restriction path (readSchedule at :157-159), because a game-endpoint restriction always runs inside a worker that then calls release() with `done` true, which wakes every waiter. A probe with a schedule 429 applied while 2 workers were queued behind 4 in-flight requests started no new request, logged one ACCESS RESTRICTED line, and run() resolved when the in-flight requests finished; stranding would need every slot holder to release inside the same microtask drain as the schedule 429, and in the server a run() that never resolves after a restriction has no visible effect until shutdown aborts it. Window (2) was not reproduced.

### F-05 [P3] open - Stopping mid-burst drops already-completed responses from the log, recording, and request count

**File:** server/live.ts:256
**Found:** 2026-10-17 by /audit independent (scope: current; lens: quality)
**Why it matters:** `burst()` returns as soon as the stop signal is aborted, before settling any result. Responses that completed before the stop have already been applied to the store by `fetchEndpoint` (checkedAt, data, health), but they are never passed to `observe` (recorder `observations.csv` row, raw snapshot, RESOURCES request count) and never get their terminal log line. Before this change, a completed response was always observed and logged before the next request started, so only the aborted request itself was skipped; now up to 6 completed observations per open game can be lost on shutdown. A scratch probe (fake fetch: Header returns at once, other endpoints take 1 s; stop at 300 ms) showed Header applied to the store (`checkedAt` set) with `observed: []` and no log line. The spec lists recorder output and per-request log lines as unchanged. Impact is limited to the tail of a run.
**Suggested fix:** In the worker, drop a result only when the stop was aborted while that request was in flight (for example `if (!this.stop.signal.aborted) results.set(endpoint, result)`), and in `burst()` settle the collected results before returning on abort, skipping only the final `changed()` push. Add a poller-bursts assertion that a response completed before stop is observed and logged.
**Resolution:**
