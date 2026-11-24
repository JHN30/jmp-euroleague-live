# Fix: Poller-auto tests depend on the time of day

**Type:** Fix
**Status:** verified
**Branch:** fix/poller-auto-tests-depend-on-the-time-of-day

## The problem

Since `c94b105` (auto discovery lists today's games only), `--auto` lists a game only while the fake clock is on the
same UTC day as its start. Several tests in `tests/poller-auto.test.ts` still build their fake clock from the real
`Date.now()`, so whether they pass depends on the hour they run.

| Test | When it fails |
|---|---|
| "repeated listing, collection, expiry, and removal…" (line 202) | real start = now + 1 h. Listed at start − 5 min: fails when now is 23:00–23:05 UTC (seen in the feature 36 review at 23:01 UTC). Removed at start + 13 h: fails whenever start is before 11:00 UTC, so when the suite runs between 23:00 and 10:00 UTC. |
| "a collecting game stays listed after a refresh moves its start 3 days out" (line 116) | start = now − 1 min: the first minute after 00:00 UTC |
| "a game with a burst in flight is removed only after the burst settles" (line 174) | start = now − 1 min: the first minute after 00:00 UTC |
| "an exclusion and a later admission are each reported through onGames" (line 240) | starts 50 and 5 min before now: the first 50 minutes after 00:00 UTC |

The two clock tests rewritten in `c94b105` already use `noon()` (12:00 UTC today) and are stable. The production
code is correct; only the tests' clock base is wrong.

## The fix

Test-only, in `tests/poller-auto.test.ts`: start the fake clock of every `--auto` test at `noon()` instead of
`Date.now()`.

- Every time in these tests is relative to `clock.t`, so the scenarios are unchanged, just anchored mid-day.
- In the repeated-listing test, start + 13 h becomes 01:00 the next day (outside the day, so removed), and
  start − 25 h becomes 11:00 the previous day (not listed).
- The "429 on the first schedule read" test lists no game, so it can stay as is, but uses `noon()` too for
  consistency.
- The two manual-mode tests (`auto: false`) never use the listing window and stay on `Date.now()`.
- No other assertion, timeout, or product code changes.

## Build steps

- [x] 1. Replace `{ t: Date.now() }` with `{ t: noon() }` in the `--auto` tests listed above, and check that nothing
  else in those tests reads the real clock for a window decision. To prove the fix against the hours that failed,
  run the file with the process clock shifted: a temporary `--import` preload (in the scratchpad, never committed)
  that offsets `Date.now` to 23:01 UTC and to 05:00 UTC, before and after the change.
  **Done when:** `node --import tsx --test tests/poller-auto.test.ts` passes normally. With the 23:01 and 05:00
  preloads it fails before the change (the repeated-listing test) and passes after.

## Verify

- `node --import tsx --test tests/poller-auto.test.ts` passes (9 of 9).
- The shifted-clock runs above pass at 23:01 and 05:00 UTC.


<!-- blueprint:completion {"schemaVersion":2,"specBytes":2922,"specSha256":"7ebbe833438b77c7146dbf0bb597d514e5dcb148f66b4d81dea1345181ba3955","branch":"refs/heads/fix/poller-auto-tests-depend-on-the-time-of-day","head":"b4dd13967732c1a25b67c1be5d835acf45b8a076","baseRef":"refs/heads/main","baseCommit":"b4dd13967732c1a25b67c1be5d835acf45b8a076","sourceTree":"48de11d2fcfc0f40157cd794fb2b86e8d545aff1","landing":"local-merge","absentOptional":[]} -->
