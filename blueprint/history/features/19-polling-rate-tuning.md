# Feature: Polling rate tuning

**From build-plan:** feature 19
**Build attempt:** 1
**Status:** verified
**Branch:** feature/polling-rate-tuning

## Goal

Testing showed faster polling is not needed; the rates are adjusted instead. Supplementary endpoints poll at 1.5× the
interval instead of 2×, failures back off by 1.5× per consecutive failure up to 60 s (core) and 90 s (supplementary)
instead of doubling to 5 min, at most 10 games are collected instead of 12, a failed schedule read retries from 10 s
doubling to 5 min instead of from 60 s to 1 h, and `--interval` defaults to 10 s instead of 30.

## In scope

- **Supplementary cadence:** Points, Evolution, Comparison, ShootingGraphic every 1.5 × `--interval` (10 → 15 s, 20 → 30 s,
  50 → 75 s). Core (Header, BoxScore, PlaybyPlay) stays every `--interval`.
- **Endpoint backoff** (failure, empty body, invalid response; anything with `status !== "ok"`):
  - normal wait = core interval or 1.5 × interval; for a final game at least 2 min (`FINAL_MIN_MS`, unchanged);
  - failed wait = `max(normal, min(cap, normal × 1.5^failures))`, cap **60 s** core and **90 s** supplementary;
  - so a failing endpoint never polls faster than a healthy one (interval above the cap, or the 2 min final rate);
  - the old "at most ×16" exponent limit and the 5 min `MAX_BACKOFF_MS` are removed; a valid response still resets it;
  - waits are rounded to whole milliseconds.
  - Worked: interval 10 → core 15, 22.5, 33.75, 50.625, 60 s; supplementary 22.5, 33.75, 50.625, 75.938, 90 s.
    Interval 50 → core 60 s, supplementary 90 s. Interval 100 → core stays 100 s. Final game → stays 120 s.
- **Game limit:** `MAX_GAMES` 12 → 10. It caps both collection at once (others due wait as `excluded`) and the
  `--games` count; the `--games` error message reads the constant instead of a literal "12".
- **Schedule retry:** a failed season schedule read retries after 10 s, doubling (10, 20, 40, 80, 160 s) up to 5 min;
  still never longer than the `--schedule-refresh` interval (its minimum is 5 min, so 5 min is the effective cap).
- **Default interval:** `--interval` default 30 → 10 s; minimum stays 3.
- **Startup line** (`describeSchedule`): supplementary every 1.5× interval, the new backoff (×1.5, caps 60 s / 90 s),
  and the request rate from the new supplementary cadence (about 0.57 req/s per game at 10 s).
- **Docs:** `--help` text, README (options table, polling sections, defaults, "12 games" mentions, `--interval 5` /
  "faster" notes where they describe this plan), AGENTS.md Commands, and `POLLING.md` (rates updated and the file
  tracked in git).

## Out of scope

- Opening 5 min before start, the 2 min / 10 min after-final window, `--max-tracking`, 2 requests per game and 4 in total,
  the 3 s interval minimum, the 403/429 full stop, schedule refresh default (60 min): all unchanged.
- Any faster polling, concurrency change, or per-endpoint rate configuration.
- The completed feature descriptions (2, 27) in the plans stay as historical records.
- The Render release (28).

## Build loop

`workflow.stepReview: feature`, `checkpointCommits: disabled`: build all steps, run the narrow tests per step, one
review packet at the end. `/complete` makes the commit.

## Build steps

- [x] 1. **Endpoint cadence and backoff.** In `backend/src/live.ts`: `nextPollDelay` uses 1.5 × interval for
  supplementary endpoints and the capped 1.5× backoff above (new named constants for the factor and the two caps,
  replacing `MAX_BACKOFF_MS`); `describeSchedule` states the new cadence, backoff, and rate.
  Done when: `tests/pipeline.test.ts` asserts the worked examples above (interval 10 core and supplementary sequences
  to their caps, interval 50, an interval above the cap, a final game failing stays at 120 s, a reset after success)
  and passes.
- [x] 2. **Schedule retry.** In `backend/src/schedule.ts`: retry from 10 s, doubling, capped at 5 min and the refresh
  interval. Done when: `tests/poller-schedule.test.ts` asserts 10, 20, 40, 80, 160, 300, 300 s and the refresh cap, and
  every schedule-retry test that assumed 60 s passes with the new timing.
- [x] 3. **Limit and default.** In `backend/src/options.ts`: `MAX_GAMES = 10`, the `--games` error uses it, `--interval`
  default 10, `--help` updated. Done when: options, fixtures, poller-lifecycle, poller-auto and live-transport tests are
  updated to 10 games (11th game excluded, 11 codes rejected, `limit: 10` in status, default interval 10 s) and pass.
- [x] 4. **Docs.** README, AGENTS.md, and `POLLING.md` describe the new rates and limit. Done when: no doc in the repo
  (outside `blueprint/history/` and the plans' historical feature descriptions) still states 2× supplementary, ×16 /
  5 min backoff, 12 games, a 30 s default interval, or a 60 s schedule retry; `npm run build` and full `npm test` pass.

## Files / areas

- `backend/src/live.ts` (`nextPollDelay`, `describeSchedule`, constants), `backend/src/schedule.ts`
  (`SCHEDULE_RETRY_MS`, `scheduleRetryDelay`), `backend/src/options.ts` (`MAX_GAMES`, default, help, error).
- Tests: `tests/pipeline.test.ts`, `tests/poller-schedule.test.ts`, `tests/options.test.ts`, `tests/fixtures.test.ts`,
  `tests/poller-lifecycle.test.ts`, `tests/poller-auto.test.ts`, `tests/live-transport.test.ts`; any other test whose
  timing assumed 2× supplementary or the old backoff.
- Docs: `README.md`, `AGENTS.md`, `POLLING.md`.

## Data / contracts

- No stored data or API shape changes. `/api/status` `collection.limit` reports 10 (it reads `MAX_GAMES`); the page's
  "Not collected · limit N" text follows it. `SourceState.nextCheckAt` reflects the new waits.
- Restart with more collecting games than the new limit (a run upgraded from 12): restored collecting games keep their
  slots (`planCollection` never evicts a collecting game); new due games wait until the count drops below 10.

## Testing

- Focused unit tests per step (`node --import tsx --test tests/<file>`); the database tests need `LOCAL_DB_URL`.
- Final: `npm run build`, then full `npm test` once.
- No live upstream run; real game-night behaviour of the new rates is observed by the user.

## Notes for the AI

- Keep the backoff in one place (`nextPollDelay`); the Poller already calls it for every endpoint.
- 1.5 × an odd interval gives fractional ms; round each returned wait.
- `scheduleRetryDelay` keeps its `refreshMs` argument.
- README line about "Seven games at `--interval 10` ran cleanly on 2026-10-30" is a test record; keep it.


<!-- blueprint:completion {"schemaVersion":2,"specBytes":6528,"specSha256":"40e67563077bb7aec239f7cf6c33e8890b4ffc4fbb6dea607d71f42ada6981d3","branch":"refs/heads/feature/polling-rate-tuning","head":"23acdb2fee53e0e50c75b30137cc414657c753cc","baseRef":"refs/heads/main","baseCommit":"23acdb2fee53e0e50c75b30137cc414657c753cc","sourceTree":"adbec03e9f4bbffa409d20102e1acad39aa0b970","landing":"local-merge","absentOptional":[]} -->
