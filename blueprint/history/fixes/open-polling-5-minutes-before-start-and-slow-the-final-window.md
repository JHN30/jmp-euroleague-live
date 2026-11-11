# Fix: Open polling 5 minutes before start and slow the final window

**Type:** Fix
**Status:** verified
**Branch:** fix/open-polling-5-minutes-before-start-and-slow-the-final-window

## The problem

Two polling timings no longer match what live runs showed is needed:

- **Opening.** Polling opens **10 min** before the scheduled start (`OPEN_BEFORE_MS`, `server/schedule.ts:1`). The live
  Header only starts returning data about 8 min before the start, so the first minutes are empty bodies. Their backoff
  had already reached 160 s before tip-off on 2026-10-29.
- **After the final.** Each endpoint is checked at most every **60 s** (`FINAL_MIN_MS`, `server/live.ts:36`) during the
  10-min correction window. Corrections don't arrive that often.

## The fix

| Constant | Now | New |
|---|---|---|
| `OPEN_BEFORE_MS` (`server/schedule.ts`) | 10 min | **5 min** |
| `FINAL_MIN_MS` (`server/live.ts`) | 60 s | **2 min** |
| `FINAL_WINDOW_MS` (`server/live.ts`) | 10 min | 10 min, unchanged |

Everything that reads these constants follows on its own:
- the `opensAt` time, the "Polling opens" text, and Source health's next check;
- the stream window, the collection planner (due, opening, exclusion), and `describeSchedule`;
- the startup "Start times" line;
- the final cadence through `nextPollDelay`.

A game in its correction window now gets about 5 more checks per endpoint instead of about 10.

**Must not change:**
- the 10-min correction window and when a game counts as finished;
- `--interval` and the backoff rules;
- maximum tracking, schedule refresh, and retry;
- the 12-game limit and the listing window.

**Text that states the old values:**
- **`POLLING.md`**: dropped from this fix. The user moved the file out of the project on 2026-11-11 to keep it
  elsewhere, so it isn't committed here. The README links to it are left out for the same reason.
- **`README.md`:**
  - the schedule paragraph ("10 minutes before");
  - unattended mode "Polled";
  - runtime behavior item 6 ("at least 60 seconds apart for ten minutes");
  - item 7 ("from 10 minutes before the start until 10 minutes after the final").

- **`src/components/SourceHealthTab.tsx:97`:** the page copy "not polled until ten minutes before it" becomes five
  minutes.
- **`blueprint/project-plan.md:39-40`** ("polled from 10 minutes before its start"): becomes 5 minutes.
- **`blueprint/context/project-overview.md:55`:** the same wording, edited in place. Then recompute only the
  `blueprint:source-hash` with the overview's checkbox-normalized contract, so the plan change doesn't show as drift.
  The size stays under 20 kB.
- **Left alone:** `blueprint/reference/unattended-hosting.md` and the history archives, which are records of the design
  at the time.

## Build steps

- [x] **Step 1 - constants and tests.** Change `OPEN_BEFORE_MS` and `FINAL_MIN_MS`. Update the tests that hard-code
      the old values to use the new ones, or better, the constants:
      - `tests/pipeline.test.ts:87`: the final delay at a 30 s interval becomes 120 s;
      - `tests/poller-auto.test.ts`: the opening test (lines 83-100) and the F-05 cases (lines 272-282) use
        `OPEN_BEFORE_MS`;
      - `tests/fixtures.test.ts:22`: the test title;
      - `tests/live-transport.test.ts:182`: "a game 2 seconds from opening" becomes `{"48":302}`;
      - `tests/poller-schedule.test.ts:129`: the comment;
      - `tests/live-transport.test.ts` "a game that starts in 25 minutes": `opensAt` is `start − OPEN_BEFORE_MS`.

      *Done when:* `npm run typecheck` passes. The pipeline, fixtures, poller-auto, poller-schedule, poller-lifecycle,
      and live-transport tests pass. A new `tests/pipeline.test.ts` assertion shows
      `nextPollDelay(ok, 'header', 10000, true) === 120000`.
- [x] **Step 2 - docs and copy.** Update POLLING.md, README.md, the Source health copy, project-plan.md, and the
      overview line and hash.
      *Done when:* POLLING.md is excluded (see above). A search for "10 minutes before", "ten minutes before", and "60 seconds apart" finds no live-doc or UI
      hits. The archives and the reference design are exempt. The recomputed overview hash matches the plans. The
      relevant browser case (a game that has not opened) passes after `npm run build`.

## Verify

```
npm run typecheck
node --import tsx --test tests/pipeline.test.ts tests/fixtures.test.ts tests/poller-auto.test.ts tests/poller-schedule.test.ts tests/poller-lifecycle.test.ts tests/live-transport.test.ts
```

On the next game night, the log line `E2026:<game> polling opens` should appear 5 minutes before each start. After
a final, the endpoints in the log should be about 2 minutes apart until `polling finished for this game`.


<!-- blueprint:completion {"schemaVersion":2,"specBytes":4712,"specSha256":"17d42e1ac707b809dcff4e10613a811739469346d1b48a4477e266a3f1ec7196","branch":"refs/heads/fix/open-polling-5-minutes-before-start-and-slow-the-final-window","head":"ffbe3ec59ef56de16088151460727c002d923dfd","baseRef":"refs/heads/main","baseCommit":"ffbe3ec59ef56de16088151460727c002d923dfd","sourceTree":"24cba9a902a072cc16ffc366a5562c423e797fce","landing":"local-merge","absentOptional":[]} -->
