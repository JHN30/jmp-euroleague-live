# Fix: Schedule retry wording and npm no-flag guard

**Type:** Fix
**Status:** verified
**Branch:** fix/schedule-retry-wording-and-npm-no-flag-guard
**Fixes:** F-02, F-05

## The problem

There are two small open P3 findings, both about what the operator is told.

- **F-02** (`server/options.ts:75`): the guard looks for a flag that npm swallowed (`npm run dev --no-log`, with no `--`).
  For the negated flags it looks up `npm_config_no-log` and `npm_config_no_log`. But npm stores a swallowed `--no-log`
  as `npm_config_log=""` and `--no-record` as `npm_config_record=""`. The flag is then dropped without a warning, and
  logs or recordings are written anyway. That matters now that the documented unattended command passes
  `--no-log --no-record`.
- **F-05** (`server/live.ts:270-276`): in manual mode, a failed schedule refresh adds `retrying in Ns` when some unopened
  game's opening is still ahead. If that game opens **before** the retry is due, no further read happens. For example,
  the opening is 30 s away and the retry 60 s away. The log has then promised a retry that `/api/status`
  (`nextAttemptAt: null`) and the actual reads never deliver. 27d fixed the same-tick case; this is the remaining one.

## The fix

- **F-02:** for a flag named `--no-<x>`, the guard also checks `npm_config_<x>`, and its `_` variant. It reports
  `npm consumed --no-log` only when the flag isn't also in `argv`, the same rule as today. Every other flag and
  message stays unchanged.
- **F-05:** in manual mode, the suffix is announced only when some unopened game will still be unopened when the retry
  is due. That means it's excluded, or its `Date.parse(opensAt) >= scheduleDue`. A read runs before `reconcile` in the
  same tick, so `>=` is correct: an opening exactly at the retry time still gets that read.

  The rest stays as it is:
  - auto mode: the suffix is always shown unless the read was restricted;
  - a restricted read: no suffix;
  - the "keeping …" wording: unchanged.

  An excluded game can still be admitted before the retry. That depends on another game finishing and can't be
  predicted, so it keeps the suffix, as the reviewer's suggested fix allows.

Must not change: accepted CLI flags, defaults, retry timing, `scheduleWanted`, `/api/status`, or which reads happen.
This changes log text and a startup error only.

## Build steps

- [x] **Step 1 - npm guard for `--no-*` flags (F-02).**
      *Done when:* new cases in `tests/options.test.ts` pass:
      - `npm_config_log: ""` reports `npm consumed --no-log`;
      - `npm_config_record: ""` reports `npm consumed --no-record`;
      - `--no-log` in `argv` together with `npm_config_log: ""` doesn't throw;
      - the existing option cases pass.
- [x] **Step 2 - retry announced only when the retry will run (F-05).**
      *Done when:* a new manual-mode case in `tests/poller-auto.test.ts` passes. In that case, a refresh fails 30 s
      before the last unopened game's opening, while the retry is 60 s away. The log has no `retrying in`, that game
      then opens, and no further read follows. The existing F-05 case (retry announced while the opening is
      10+ minutes out) and the poller-schedule and poller-lifecycle cases pass. Mark F-02 and F-05 `fixed`.

## Verify

```
npm run typecheck
node --import tsx --test tests/options.test.ts tests/poller-auto.test.ts tests/poller-schedule.test.ts tests/poller-lifecycle.test.ts
```

Manual check for F-02: `npm run dev --no-log` (deliberately without `--`) now stops at once with
`npm consumed --no-log. Put server arguments after --, …` instead of starting with logging on.


<!-- blueprint:completion {"schemaVersion":2,"specBytes":3620,"specSha256":"53c8d1d36bfed9c7cf26758dd50074f43d3063261f30691c2eb305622972cb38","branch":"refs/heads/fix/schedule-retry-wording-and-npm-no-flag-guard","head":"4c31bcdcc23c0fad9b256eb7429243c5bb4fb588","baseRef":"refs/heads/main","baseCommit":"4c31bcdcc23c0fad9b256eb7429243c5bb4fb588","sourceTree":"1a00ecd5e3b9723c02b6e0d37ae397a1f1a82b3f","landing":"local-merge","absentOptional":[]} -->

## Findings

### schedule-retry-wording-and-npm-no-flag-guard/F-02 [P3] closed - The npm-consumed guard misses `--no-log` and `--no-record`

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
**Resolution:** Fixed on fix/schedule-retry-wording-and-npm-no-flag-guard: for `--no-<x>` the guard also checks `npm_config_<x>` (server/options.ts parseOptions); tests/options.test.ts covers `npm_config_log: ""`, `npm_config_record: ""`, and `--no-log` passed after `--`. Awaiting re-review.
Re-reviewed and closed 2026-11-11 by /audit (scope: current; all lenses; base 4c31bcd, working tree): server/options.ts
parseOptions now checks `npm_config_log`/`npm_config_record` for the negated flags while keeping the old keys and the
`argv` exemption; `log` and `record` are not npm config keys, so a correct `npm run dev -- …` never trips it.
tests/options.test.ts covers both flags and the exemption; the options tests passed.

### schedule-retry-wording-and-npm-no-flag-guard/F-05 [P3] closed - A failed refresh can still log "retrying in 60s" for a read that never happens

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
Fixed on fix/schedule-retry-wording-and-npm-no-flag-guard: the manual-mode suffix now needs an excluded game or one with `Date.parse(opensAt) >= scheduleDue` (server/live.ts readSchedule); tests/poller-auto.test.ts adds the case of a refresh failing 30 s before the last opening (no suffix, no further read, `nextAttemptAt` null). Awaiting re-review.
Re-reviewed and closed 2026-11-11 by /audit (scope: current; all lenses; base 4c31bcd, working tree): the retry check
runs after `scheduleDue` is set (server/live.ts:263, 269), and a game opening exactly at `scheduleDue` still gets the
read because `run()` reads before `reconcile()` on the same tick. Both reproduced cases are gone: the same-tick case
(tests/poller-auto.test.ts, every waiting game due) and the opening-before-retry case (new test: no suffix, no third
read, `nextAttemptAt` null); the existing case still logs `retrying in 60s`. The only path that could still read without
an announcement is a due game left excluded by the 12-game limit, which manual `--games` (at most 12) cannot reach.
`npm run typecheck` and the options, poller-auto, poller-schedule and poller-lifecycle tests passed (35/35).
