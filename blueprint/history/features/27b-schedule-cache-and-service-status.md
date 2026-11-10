# Feature: Schedule cache and service status

**From build-plan:** feature 27b
**Build attempt:** 1
**Branch:** feature/schedule-cache-and-service-status
**Status:** verified

## Goal

Make the service's state observable and its schedule reads resilient before anything runs unattended:

- **The schedule:** keep the last good schedule through failed reads and retry from 60 s, doubling, instead of waiting
  an hour. Make the refresh interval configurable.
- **The halt:** record the details of a 403/429 halt.
- **The status:** expose all of this through `GET /api/status` and a `status` event on every stream.
- **The page:** show schedule loading, schedule retrying, and polling halted, including a halt before any game exists.
- **Tests:** an injectable clock lets the time-dependent tests run without real waits.

This is the second of four sub-items of feature 27. It uses §3 and §5 of the reviewed design in
`blueprint/reference/unattended-hosting.md`, apart from the no-games panel (27d). Collection states, the 12-game
limit, and expiry are 27c; `--auto` and discovery are 27d.

## In scope

### Clock and schedule fetch policy (`server/live.ts`, `server/schedule.ts`)

- **Clock:** `Poller` takes an optional `now: () => number` (default `Date.now`). Every scheduling decision inside the
  poller uses it: schedule due time, opening, next poll times, the final window, and status times. Request timestamps
  inside `fetchEndpoint` and `GameStore` keep using the real clock.
- **Cache:** the last successful `ScheduleResult` stays in memory. A failed read never clears it, and games keep their
  known start times, as today.
- **Refresh:** `--schedule-refresh <minutes>`, default 60, a whole number from 5 to 1440, validated in
  `server/options.ts` like the other options.
  - After a successful read, the next read is one refresh interval later.
  - Manual mode keeps today's condition: reads continue only while some game has not opened.
- **Retry:** after a failed read (network, timeout, non-OK, unparsable), the next attempt follows
  `scheduleRetryDelay(failures, refreshMs) = min(60 s × 2^(failures − 1), refreshMs, 60 min)`. That gives 60, 120,
  240 … s, capped at the smaller of the refresh interval and one hour. A success resets the failure count.
  - A game with no known start still polls at once, as today.
  - This closes the retry half of the pending local schedule `/fix`. The 10 s timeout stays.
- **Log line:** a failed read keeps today's line and adds the retry time, e.g.
  `schedule E2026 HTTP 503 … unavailable: HTTP 503; keeping the known start times; retrying in 60s`.
- **Halt record:** `restrict()` records `{ httpStatus, source, at }`, for example `{ 429, "schedule E2026", … }` or
  `{ 403, "E2026:48 header", … }`. The existing halt behavior is unchanged: every game halts, the loop ends, and no
  further upstream request, the schedule included, is made. There is no automatic resume.

### Service status (`shared/model.ts`, routes, `server/index.ts`)

- **Contract:** `ScheduleStatus` and `ServiceStatus` are added (see Data / contracts). This is the reviewed shape,
  trimmed to what exists now. 27c adds the excluded games and maximum tracking time, and 27d adds `auto` mode and the
  window. Additions are backward compatible.
- **Collection status:** `collection.collecting` lists the games that are opened and not finished.
  `collection.state` is `halted` after a restriction, otherwise `running`.
- **`GET /api/status`:** returns the current `ServiceStatus` with `Cache-Control: no-store`, built from memory with no
  upstream call. Playback reports `{ mode: "playback", schedule: null, collection: { state: "running", halt: null,
  limit: 12, collecting: [] } }`.
- **SSE:** every stream gets a `status` event on open, after `games`, before any `end`. Every open stream gets one
  whenever the serialized status differs from the last one sent.
  - The poller calls an `onStatus` callback when a schedule attempt finishes, a game opens, a game finishes its
    correction window, or a restriction happens.
  - The router compares the serialized status and sends nothing when it is unchanged.

### Page (`src/feed.ts`, `src/App.tsx`, `src/lib/status.ts`)

- **Getting status:** `useGameFeed` returns `status: ServiceStatus | null`.
  - It loads `/api/status` together with `/api/games` at start.
  - It applies `status` events while streaming.
  - It re-reads both every 30 s while there is no stream (the existing list refresh after `end`).
  - A failed status read keeps the last status. It shows no error of its own, because the existing list error covers
    an unreachable server.
- **Choosing the message:** a pure `serviceMessage(status, gamesCount, now)` in `src/lib/status.ts` returns what to
  show:

  | Condition | Shown |
  |---|---|
  | Halted | error alert (`role="alert"`) `Upstream access restricted: HTTP <status> from <source> at <HH:MM>. All polling has stopped until the service is restarted.`, with or without a selected game |
  | Schedule `retrying` | warning alert `Schedule unavailable (<error>); retrying at <HH:MM>.`, plus, with no games, the panel `No fixtures known yet.` |
  | Schedule `loading`, no games | panel `Reading the season schedule…` |
  | Otherwise | nothing new; today's `Loading game state…` panel and normal views |

  Halted wins over retrying. Times are local `HH:MM`. Error and source text come from the server and render as plain
  text (React escapes it).
- **Placement:** the alerts sit above the game strip, outside the selected-game branch, so a halt is visible before
  any game exists. They replace the per-game `game.halted` alert. `GameState.halted` stays in the contract.
- **Empty list:** today an empty list is reachable only in 27d. The panels are built and unit-tested now, and 27d wires
  in the no-games panel and the list refresh while empty.

### Docs

- The AGENTS.md Commands section gains `--schedule-refresh` and `GET /api/status`.
- `blueprint/reference/unattended-hosting.md` §4 changes "A mismatch gets 403 and is logged as today" to say only the
  normalized origin, capped at 100 characters, is logged. That was the F-01 fix, and closes the reviewer's doc-drift
  note.

## Out of scope

- 27c: collection states, the 12-game limit, `excluded`, maximum tracking time, and reconciliation through a planner.
- 27d: `--auto`, discovery, dynamic membership, the no-games panel, list refresh while empty, `mode: "auto"`, and
  `window`.
- 28: Render, health-check wiring, and the deploy.
- Changing the 10 s schedule timeout, or any automatic resume after a 403/429.
- F-02 (the npm guard for `--no-log`/`--no-record`). It stays open in the ledger.

## Build loop

`workflow.stepReview` is `feature` and `checkpointCommits` is `disabled`. Build all steps and run the narrow check for
each one. At the end, run `npm run typecheck`, `npm run build`, and `npm test` once, then present one review packet.
`/complete` makes the commit.

## Build steps

- [x] **Step 1 - Clock, retry policy, and halt record.**
      - Add the `now` option to `Poller` and use it for every timing decision.
      - Add `scheduleRetryDelay` to `server/schedule.ts`.
      - Track schedule failures, the cache, and `ScheduleStatus` fields in the poller.
      - Record the halt details in `restrict()`.
      - Add `--schedule-refresh` to `server/options.ts`.

      *Done when:* `tests/poller-schedule.test.ts` passes unchanged, and new cases with a fake clock show:
      - the retry sequence 60, 120, 240 s, capped at 3600 s and at a smaller refresh interval (unit cases for
        `scheduleRetryDelay`);
      - a poller whose schedule fails twice makes its second and third reads only after the fake clock passes 60 s and
        then 120 s more;
      - status `retrying` with `nextAttemptAt` at the retry time, then `ok` with `fixtures` set after a success;
      - a success after failures keeping the starts known before the failures;
      - a 429 on the schedule recording `{ 429, "schedule E2026" }` and making no further schedule call after the clock
        jumps an hour;
      - a 403 on a live endpoint recording `{ 403, "E2026:48 header" }` and making no further schedule call.

      Real waits stay within a few 250 ms loop ticks. `tests/options.test.ts` covers the `--schedule-refresh` default,
      range, and an invalid value.
- [x] **Step 2 - Status contract, `/api/status`, and the `status` event.**
      - Add the types to `shared/model.ts`.
      - The poller exposes its status and calls `onStatus`.
      - `server/index.ts` builds the `ServiceStatus` and serves `/api/status`.
      - `eventsRouter` takes a status getter, sends `status` on open, and returns `pushStatus()`, which sends only on
        change.

      *Done when:* in-process cases in `tests/stream.test.ts` show:
      - `status` arrives after `games` on open, both for a stream that stays open and for one that ends;
      - `pushStatus()` sends once after a change and not again while unchanged.

      Spawned-server cases in `tests/live-transport.test.ts` show:
      - manual live mode reports schedule `ok`, `fixtures` > 0, and `collecting: ["E2026:48"]`;
      - `MOCK_SCHEDULE=fail` reports `retrying` with an error and a `nextAttemptAt` about 60 s ahead;
      - `MOCK_SCHEDULE=429` reports `halted` with `halt.httpStatus` 429 and source `schedule E2026`;
      - playback reports `mode: "playback"` and `schedule: null`;
      - ten `/api/status` requests add no mock-upstream request (`MOCK_UPSTREAM_TRACE`).
- [x] **Step 3 - Page status.**
      - Add `src/lib/status.ts` with `serviceMessage`.
      - `useGameFeed` returns `status`.
      - `App.tsx` renders the alerts above the strip and the panels when there are no games, and removes the per-game
        halted alert.

      *Done when:* a new `tests/status.test.ts` covers:
      - halted with and without games;
      - halted winning over retrying;
      - retrying with and without games;
      - loading with no games;
      - ok, which shows nothing new.

      `tests/browser.test.ts` cases in manual live mode show:
      - `MOCK_SCHEDULE=fail` gives the retrying alert;
      - `MOCK_SCHEDULE=429` gives the halted alert with its HTTP status and source.

      Browser cases pass, or are reported as skipped without Chrome, Edge, or Chromium.
- [x] **Step 4 - Docs and full run.** Make the AGENTS.md and `unattended-hosting.md` edits from In scope.
      *Done when:* `npm run typecheck`, `npm run build`, and `npm test` pass, with browser tests passing or reported as
      skipped. A local `npm start -- --live --season E2026 --games <code> --interval 10 --no-log --no-record` answers
      `/api/status` with schedule `ok`. That run is reported as observed.

## Files / areas

- `server/live.ts` - `now` option, schedule cache, failure count, retry timing, status fields, halt record, `onStatus`
- `server/schedule.ts` - `scheduleRetryDelay`; `SCHEDULE_REFRESH_MS` becomes the default for the configurable refresh
- `server/options.ts` - `--schedule-refresh`
- `server/index.ts` - builds `ServiceStatus`, `GET /api/status`, wires `onStatus` to `pushStatus()`
- `server/routes/events.ts` - status getter, `status` on open, `pushStatus()`
- `shared/model.ts` - `ScheduleStatus`, `ServiceStatus`
- `src/lib/status.ts` (new), `src/feed.ts`, `src/App.tsx`
- Tests: `tests/poller-schedule.test.ts`, `tests/options.test.ts`, `tests/stream.test.ts`,
  `tests/live-transport.test.ts`, `tests/status.test.ts` (new), `tests/browser.test.ts`
- `AGENTS.md`, `blueprint/reference/unattended-hosting.md`

## Data / contracts

```ts
export type ScheduleStatus = {
  state: "loading" | "ok" | "retrying"; // loading: no attempt finished yet; retrying: the last attempt failed
  fixtures: number | null; // games in the cached schedule; null before the first success
  lastAttemptAt: string | null; // ISO
  lastSuccessAt: string | null; // ISO
  nextAttemptAt: string | null; // ISO; null when no further read is planned (manual mode with every game opened, or halted)
  error: string | null; // the last failure's message while retrying, else null
};
export type ServiceStatus = {
  mode: "manual" | "playback";
  schedule: ScheduleStatus | null; // null in playback
  collection: {
    state: "running" | "halted";
    halt: { httpStatus: 403 | 429; source: string; at: string } | null; // source e.g. "schedule E2026", "E2026:48 header"
    limit: number; // 12
    collecting: string[]; // keys of opened games that have not finished
  };
};
```

- `GET /api/status` returns `200`, a `ServiceStatus`, and `Cache-Control: no-store`. It makes no upstream call.
- SSE gains one event, `status`, carrying a `ServiceStatus`: on open after `games`, then on change.
- `/api/games`, `GameState`, `GameUpdate`, `StreamEnd`, and `/healthz` are unchanged.

## Testing

| Coverage | Where |
|---|---|
| Retry backoff and cap, configurable refresh | `poller-schedule.test.ts`, `options.test.ts` |
| Cached schedule kept through failures | `poller-schedule.test.ts` |
| Halt record from the schedule and from a live endpoint; no schedule reads after a halt | `poller-schedule.test.ts` |
| Status endpoint content per mode; no upstream calls | `live-transport.test.ts` |
| `status` event on open and on change only | `stream.test.ts` |
| Page message mapping, all states | `status.test.ts` |
| Page alerts for retrying and halted | `browser.test.ts` (skipped without a browser, and reported so) |

- Time-dependent tests use the injected clock and wait at most a few loop ticks.
- Full: `npm run typecheck`, `npm run build`, `npm test`. No Verify command is configured. The dev-mode browser test
  "dev React app updates every tab…" failed once in an earlier run, then passed twice on its own and in later full
  runs. If it fails again, rerun it alone and report it as timing-sensitive; don't treat it as passing.

## Notes for the AI

- Manual local behavior stays as today, apart from the faster retry: the same refresh condition, the same immediate
  polling for a game with no known start, and the same halt.
- `server/live.ts` and `server/index.ts` use the formatted multi-line style. `server/state.ts` is dense; don't reformat
  untouched files.
- Keep `fetchEndpoint` and `GameStore` on real time. Only the poller's decisions use the injected clock.
- Status times are ISO strings on the wire. The page formats them as local `HH:MM`.


<!-- blueprint:completion {"schemaVersion":2,"specBytes":14411,"specSha256":"2533eea931991603bb8f51e8b7c46372a7e7ed5db1105e274b8494976eeb6721","branch":"refs/heads/feature/schedule-cache-and-service-status","head":"001e9b64d74683ccf143037f49ba8c18dbb3bb23","baseRef":"refs/heads/main","baseCommit":"44deea979a619cb2d3bd386af50b7a7f14058e13","sourceTree":"47b98ac8a137def03c7c9ca2235ba06aeb65c5cb","landing":"local-merge","absentOptional":[]} -->

## Independent review

**Status:** passed
**Target commit:** 001e9b64d74683ccf143037f49ba8c18dbb3bb23
**Base commit:** 44deea979a619cb2d3bd386af50b7a7f14058e13
**Base ref:** main
**Spec hash:** 2533eea931991603bb8f51e8b7c46372a7e7ed5db1105e274b8494976eeb6721
**Prepared by:** claude
**Builder model:** claude-opus-5-5
**Requested reviewer:** claude
**Requested model:** runtime default (exact model not known until reviewer starts)
**Requested execution:** automatic
**Requested at:** 2026-11-10T19:14:14.676Z
**Workflow:** regular
**Check required:** no
**Reviewer adapter:** claude
**Reviewer model:** claude-opus-5-5
**Reviewer context:** fresh subagent
**Actual execution:** automatic
**Reviewed at:** 2026-11-10T19:20:22Z
**Scope:** current
**Lenses:** quality, security, performance, tests
**Verdict:** passed
**Check result:** not-required

### Commands

- `git rev-parse HEAD`, `git merge-base main HEAD`, `sha256sum blueprint/context/current-feature.md`, `git status --porcelain=v1 --untracked-files=all`: pass (HEAD equals target, merge base equals base, spec hash matches, only `blueprint/context/review.md` differs)
- `npm run typecheck`: pass
- `npm run build`: pass (needed for the spawned-server tests that use `dist/`)
- `node --import tsx --test tests/poller-schedule.test.ts tests/options.test.ts tests/stream.test.ts tests/status.test.ts tests/live-transport.test.ts`: pass (48/48)
- `node --import tsx --test --test-name-pattern="unreadable schedule|429 on the schedule|follows a server restart" tests/browser.test.ts`: pass (3/3, headless browser found, none skipped)
- Scratch fake-clock script against `server/live.ts` (local only, fake fetchers, file in the session scratchpad): confirmed F-03
- `npm test` (full suite): not rerun, by the user's request to run only relevant tests; the builder session reported 243/243 for this target

### Evidence

- Reviewed the complete `44deea9..001e9b6` delta: `server/live.ts`, `server/schedule.ts`, `server/options.ts`, `server/index.ts`, `server/routes/events.ts`, `shared/model.ts`, `src/feed.ts`, `src/App.tsx`, `src/lib/status.ts`, the six changed test files, `AGENTS.md`, and `blueprint/reference/unattended-hosting.md`, against the verified spec.
- Retry policy: `scheduleRetryDelay` gives 60, 120, 240 s, capped at the refresh and one hour; a success resets failures and keeps the cache; failures never clear known starts.
- Halt: `restrict()` records `{ httpStatus, source, at }` once, on the poller clock; `scheduleWanted` excludes reads after `blocked`, and the loop ends as before. No automatic resume was added.
- Status: every state that feeds `ServiceStatus` changes only inside `readSchedule`, `restrict`, `updateOpen`, or `finalDone`, and each calls `onStatus`; `pushStatus` dedups on the serialized value. `/api/status` and the stream status are built from memory, and the mock trace test shows no upstream request.
- Security: status text is rendered as React text, error strings come from `fetchSchedule` (`HTTP <n>` or exception messages, no upstream body), `--schedule-refresh` is validated as a whole number in range, and no new upstream URL or bind address was added.
- Performance: status serialization runs only on the few status events; `collecting()` is bounded by 12 games; the page re-reads `/api/status` only on the existing 30 s list refresh after `end`.
- Tests: fake-clock cases cover backoff timing, cache retention, and both halt sources with short real waits; no skipped, focused, or placeholder tests were added. No em dashes in the added lines.

### Findings

- F-03 [P3] open: a failed read logs `retrying in 60s` when manual mode plans no retry
- F-04 [P3] open: the verified spec does not record three shipped decisions (Step 2 `nextAttemptAt` criterion, `serviceMessage` signature, the halted no-games panel)
- F-02 [P3] open: unchanged and outside this delta

### Remaining risk

- The full `npm test` suite was not rerun in this review; only the targeted files and the three new or changed browser cases ran.
- No live run against EuroLeague in this review (not allowed); the spec's Step 4 local `npm start` observation is the builder's report.
- Unverified: the initial `/api/status` fetch in `src/feed.ts` could resolve after a newer stream `status` event and show an older status until the next change. It needs a slow status response to happen, and the next push corrects it.
- The dev-mode browser test the spec calls timing-sensitive was not run here.
