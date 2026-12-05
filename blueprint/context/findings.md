# Findings

> **Generated file.** The findings ledger: review findings raised by `/audit`
> against the work in progress, each with a durable ID, severity (P0-P3), and
> status. `/implement` marks repaired findings `fixed`, a later `/audit` pass
> moves them to `closed`, and `/complete` refuses to land while any P0 or P1
> finding is `open` or `fixed`, then archives resolved findings with the work
> and resets this file.

### F-07 [P2] open - SSE queues can grow indefinitely behind slow readers

**File:** backend/src/routes/events.ts:175
**Found:** 2026-12-03 by /audit (scope: full, lens: performance)
**Why it matters:** Stream writes ignore backpressure. A connection that stops draining can accumulate updates and keepalives in memory while continuing to count as a viewer. The code path establishes missing flow control. Hosted memory impact was not measured.
**Suggested fix:** Bound the per-viewer queue or disconnect slow streams so the client can reconnect and receive a current snapshot.
**Resolution:**

### F-09 [P2] open - Duplicate game codes create conflicting game stores

**File:** backend/src/options.ts:185
**Found:** 2026-12-03 by /audit (scope: full, lens: quality and tests)
**Why it matters:** Repeated codes and aliases such as 48 and 048 produce multiple stores and strip entries with one shared key. The poller, recorder map, persistence writer, and stream all assume a single store per key.
**Suggested fix:** Deduplicate or reject repeated game codes after canonicalization and before constructing stores.
**Resolution:**

### F-10 [P3] open - Switching games can briefly show the previous score

**File:** frontend/src/feed.ts:249, frontend/src/playback.ts:63
**Found:** 2026-12-03 by /audit (scope: full, lens: quality)
**Why it matters:** The old snapshot or timeline remains eligible to render until an effect clears it. A new selection can briefly display the previous game's score and teams.
**Suggested fix:** Return a snapshot or timeline only if its game key matches the current selection.
**Resolution:** Re-examined on 2026-12-04. Live snapshots are now filtered by the selected key. Opening a different playback game through the list gives the timeline cleanup an intervening render. Playback still clears its timeline in an effect, so the existing finding remains open.

### F-11 [P3] open - Game tabs omit arrow-key navigation

**File:** frontend/src/components/Tabs.tsx:32
**Found:** 2026-12-03 by /audit (scope: full, lens: quality and tests)
**Why it matters:** Every tab is a separate Tab stop and arrow keys do not move between the game views. The tablist semantics imply keyboard behavior the component does not implement.
**Suggested fix:** Add a roving tab stop and arrow-key navigation while preserving click and focus behavior.
**Resolution:**

### F-12 [P3] open - A fresh checkout cannot run the default replay or full test suite on its own

**File:** .gitignore:8, tests/support/mock-upstream.ts:25
**Found:** 2026-12-03 by /audit (scope: full, lens: tests)
**Why it matters:** The README documents that recordings are ignored. The default replay and mock upstream require the exact game 66 fixture, which a new contributor must obtain separately. A clean verification job also needs that fixture.
**Suggested fix:** Provide a reproducible, offline source for the required fixtures so playback and tests can start from a fresh checkout.
**Resolution:**

### F-13 [P3] unverified - Retention decisions can outlive the state they were based on

**File:** backend/src/db/prune.ts:52, backend/src/index.ts:353
**Found:** 2026-12-03 by /audit (scope: full, lens: quality)
**Why it matters:** The prune pass snapshots held keys and checks game age before acquiring the transaction. The deletion rechecks collection state only. A game that becomes held or whose start changes during the pass could still qualify under the stale selection. The practical frequency of this interleaving was not verified.
**Suggested fix:** Recheck held keys immediately before deletion and verify age against the locked database row.
**Resolution:**

### F-14 [P2] open - Browser startup failures leave test servers running

**File:** tests/browser.test.ts:38, tests/support/browser.ts:34
**Found:** 2026-12-03 by /audit (scope: full, lens: tests)
**Why it matters:** Browser tests start a backend and await Chrome before entering their cleanup block. If Chrome fails or the DevTools connection stops replying, the test exits or times out without stopping the backend. Pending DevTools commands also lack a timeout or close handler, so the helper's outer polling deadline cannot interrupt a command that never answers. The standalone theme test hit its 90-second timeout and its runner stayed open until interrupted. The exact wait that stalled in that run was not verified.
**Suggested fix:** Register server teardown immediately after startup and bound DevTools startup and command waits. Reject pending commands when the connection closes.
**Resolution:**

### F-16 [P3] unverified - The first overtime poll can be rejected if ExtraTime is still null

**File:** backend/src/adapters.ts:147
**Found:** 2026-12-03 by /audit (scope: current; lens: quality and tests)
**Why it matters:** For ActualQuarter 5 or higher, ExtraTime must now be an array. The only recorded overtime game (66) shows ExtraTime as [] already at ActualQuarter 4, so the transition looks safe. A feed that reports ActualQuarter 5 with ExtraTime still null would be marked error and backed off for one poll. The last valid plays would be kept, so no data is lost. Only one overtime recording exists, so this is not confirmed either way.
**Suggested fix:** None until a recording shows that shape. If one does, require ExtraTime only once a previous response carried overtime plays.
**Resolution:** The Codex re-audit replayed all six local recordings and found one overtime game and no play-by-play rejections. The null ExtraTime transition remains unverified against a real recording.

### F-17 [P3] open - A final score correction can appear in the wrong period

**File:** frontend/src/lib/scoring.ts:52
**Found:** 2026-12-03 by /audit (scope: current, lens: quality)
**Why it matters:** The final Header score now wins even when lower than the box score. The period table assigns the whole difference to the current or last period, although the Header gives only the total. A direct check changed a reported Q4 score of 22 to 20 when the final total dropped from 82 to 80. If the correction belongs to an earlier quarter, the table shows an incorrect Q4 until the box score catches up. The displayed final score was correct in the check.
**Suggested fix:** When a final Header disagrees with the period breakdown, show the confirmed final and preserve the reported quarter values with an indication that they are awaiting reconciliation.
**Resolution:**

### F-24 [P2] open - Forward can discard a valid game before the first list loads

**File:** frontend/src/feed.ts:114
**Found:** 2026-12-04 by /audit (scope: current; lens: quality and tests)
**Why it matters:** Open a game from its card, go Back, reload the list, then go Forward while the initial list request is pending. The popstate handler checks the game against the empty list ref, treats the game as unavailable, and goes Back. The game still appears in the eventual list, but the navigation target has already been cleared.
**Suggested fix:** Keep a syntactically valid game requested by popstate pending until the first usable list arrives. Use the existing unavailable path after a known list excludes it.
**Resolution:** Reproduced in Chrome on 2026-12-04. The valid game never opened after the held initial response was released.
