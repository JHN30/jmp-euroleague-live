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

### F-05 [P3] open - A failed refresh can still log "retrying in 60s" for a read that never happens

**File:** server/live.ts:250
**Found:** 2026-11-10 by /audit independent (scope: current; lens: quality)
**Why it matters:** The retry check counts any unopened game that has a schedule, not one with a known *future*
opening as the 27c spec states (current-feature.md:62-64). A scratch run with a fake clock (no network, outside the
project) showed two cases where the log says `keeping the known start times; retrying in 60s` and the schedule is
read only twice in 20 fake minutes:
- the refresh fails on the tick the last unopened game's opening passes: that tick's `reconcile` opens it, and
  `/api/status` reports `nextAttemptAt: null` straight after (this contradicts the spec's F-03 wording);
- the last unopened game opens 30 s after the failed refresh, before the 60 s retry is due, so the planned retry is
  dropped (the narrower variant F-03 already named; the spec's wording allows it).
Only the operator log is affected; `/api/status` and the polling are correct. It mostly matters for hosted runs,
where a refresh failure close to the last opening leaves a misleading line.
**Suggested fix:** Count only unopened games with `Date.parse(schedule.opensAt) > now` (or excluded ones) for the
suffix, which removes the first case. For the second, either log the retry when it is about to run, or include
games whose opening comes before `scheduleDue` as "no retry". Add a fake-clock case to tests/poller-schedule.test.ts.
No current requirement would be lost.
**Resolution:** Partially repaired in 27d; left open on re-examination by /audit independent (2026-11-10, scope:
current, df65723). The first case is gone: in manual mode the suffix now needs an unopened game that is excluded or
whose `opensAt` is later than `now` (server/live.ts:270-276), and tests/poller-auto.test.ts:247 shows a failed read
with every waiting game due logging no suffix. The second case still reproduces: a scratch fake-clock run (outside
the project, no network) with game 1 opening 30 s after a failed manual refresh logged
`keeping the known start times; retrying in 60s`, then game 1 opened, no third read followed, and `nextAttemptAt` was
null. The 27d spec chose this narrower condition, so this is not a 27d defect. Remaining fix: count only games whose
opening is at or after the planned retry (`Date.parse(opensAt) >= this.scheduleDue`), or excluded ones.
