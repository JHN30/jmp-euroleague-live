# Findings

> **Generated file.** The findings ledger: review findings raised by `/audit`
> against the work in progress, each with a durable ID, severity (P0-P3), and
> status. `/implement` marks repaired findings `fixed`, a later `/audit` pass
> moves them to `closed`, and `/complete` refuses to land while any P0 or P1
> finding is `open` or `fixed`, then archives resolved findings with the work
> and resets this file.

### F-02 [P3] open - The npm-consumed guard misses `--no-log` and `--no-record`

**File:** server/options.ts:62
**Found:** 2026-11-10 by /audit independent (scope: current; lens: quality)
**Why it matters:** npm stores a consumed `--no-log` as `npm_config_log=""` and `--no-record` as
`npm_config_record=""`. This was checked with `npm run` in a scratch package, with no network. The guard only
looks up `npm_config_no-log` and `npm_config_no_log`, so a misplaced `--no-log` or `--no-record` (before `--`) is
dropped without warning, and logs or recordings are written anyway. This gap predates the feature and was moved
into the new module unchanged. The new flags (`--host`, `--port`, `--public-origin`) are caught correctly. It
matters more once `--no-log --no-record` are part of the documented hosting command.
**Suggested fix:** For `--no-<x>` flags, also check `npm_config_<x>`, and add one case to `tests/options.test.ts`.
No current requirement would be lost.
**Resolution:**

### F-03 [P3] open - A failed schedule read logs "retrying in 60s" when no retry is planned

**File:** server/live.ts:220
**Found:** 2026-11-10 by /audit independent (scope: current; lens: quality)
**Why it matters:** The retry suffix is added to every non-403/429 failure, but manual mode reads the schedule
again only while some game has not opened. When no game has a known start (any failed first read), every game
opens on the same loop tick, so `scheduleWanted` turns false and no retry happens. A scratch run with a fake clock
and a 503 fetcher logged `unavailable: HTTP 503; games poll immediately; retrying in 60s`, reported
`nextAttemptAt: null`, and made 1 schedule call over 10 fake minutes. The terminal log, which the standards make
the operator's view of cadence changes, then disagrees with `/api/status` on the default path this feature makes
observable. The `keeping the known start times` variant can be wrong the same way if the last unopened game opens
before the retry is due, but that is narrower.
**Suggested fix:** Add the `retrying in` suffix only when a further read is actually planned (for example, after
the loop's `updateOpen`, or by checking whether any game will stay unopened), or log the retry when it is
scheduled rather than when the read fails. Add an assertion on the log line to the failed-first-read case. No
current requirement would be lost.
**Resolution:**

### F-04 [P3] open - The verified spec does not match three shipped page and test decisions

**File:** blueprint/context/current-feature.md:145
**Found:** 2026-11-10 by /audit independent (scope: current; lens: quality, tests)
**Why it matters:** The spec is the archived record of what 27b built, and these differences are not noted in it:
- Step 2 *Done when* asks that `MOCK_SCHEDULE=fail` report a `nextAttemptAt` about 60 s ahead.
  `tests/live-transport.test.ts` asserts `null` instead, which is correct under the spec's own contract (no read
  is planned once every game has opened), so the criterion as written was not met and could not be.
- In Scope names `serviceMessage(status, gamesCount, now)`. `src/lib/status.ts:18` takes no `now`, which is fine
  because nothing in the table needs it.
- The message table gives a halt no panel, so "Otherwise" would keep `Loading game state…`. `src/lib/status.ts:28`
  adds the panel `No games are being collected.` for a halt with no games, and `tests/status.test.ts` locks it in.
The code choices are reasonable; the record is what drifts. 27c and 27d build on this table.
**Suggested fix:** Amend the spec text (Step 2 criterion, the `serviceMessage` signature, and a halted-without-games
row) to match the code, or change the code back to the spec if a behavior was not intended. A spec change makes
this receipt stale and needs a new request. No current requirement would be lost.
**Resolution:**
