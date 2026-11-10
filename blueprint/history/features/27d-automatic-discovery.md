# Feature: Automatic discovery

**From build-plan:** feature 27d
**Build attempt:** 1
**Branch:** feature/automatic-discovery
**Status:** verified

## Goal

With `--auto`, one server finds its games in the cached season schedule and collects them unattended. The game list
follows the schedule and the clock on both the server and the page:

- **Listing window:** games that started within the last 12 hours, or start within the next 24 hours, are listed.
- **Retention:** a game being collected stays listed after it leaves that window. Any other game that leaves is
  removed, but only after its in-flight requests settle.
- **Empty state:** with no games, the page shows why.
- **Docs:** the unattended command is documented.

This is the last of the four sub-items of feature 27. It takes `--auto`, the window and retention rules from §1, §6,
the no-games panel from §5, and the unattended docs from `blueprint/reference/unattended-hosting.md`. 27a–27c already
built hosting settings, the schedule cache, the service status, and the collection lifecycle. This feature also closes
four small leftovers from 27c (F-05 and three review notes).

## In scope

### Options (`server/options.ts`)

- **`--auto`:** a boolean flag.
  - It needs `--live`. Otherwise startup fails with `--auto needs --live`.
  - It can't be combined with `--games`, which fails with `Use --auto or --games, not both`.
  - With `--auto`, `games` is `[]`.
- **New field:** `Options.auto: boolean`.
- **Max tracking default:** in `--auto`, `maxTrackingHours` defaults to 6, and `--max-tracking` overrides it. Manual
  mode keeps no default (null).
- **npm guard:** `--auto` is added to `flags`, so the existing guard reports `npm consumed --auto`.
- **Unchanged:** every other default and message.

### Discovery planner (`server/fixtures.ts`)

- **Constants:** `LIST_BEFORE_MS = 12 h` and `LIST_AFTER_MS = 24 h`. A game is in the window when
  `now − 12 h ≤ start ≤ now + 24 h`, inclusive at both ends, with the schedule `utcDate` compared against the
  injected clock.
- **New pure function:** `planDiscovery({ starts, listed, now }) → { add: number[]; remove: string[] }`. It does no I/O
  and reads no clock.
  - `starts` is the cached `Map<gameCode, startMs>`.
  - Each `listed` entry has `{ key, game, state, busy }`, where `busy` means a burst is in flight.
- **`add`:** in-window game codes that aren't listed yet, in ascending code order.
- **`remove`:** listed games that meet all of these:
  - not `collecting`;
  - not `busy`;
  - their cached start is outside the window, or they have dropped out of the cache.

  An opened game keeps its own start time (see the Poller section), so a collecting game is never removed. It stays
  until it becomes `finished` or `expired` and its start is more than 12 h past.
- **`planCollection` gains `release: string[]`:** `excluded` games that are no longer due because a refreshed schedule
  moved their opening into the future. They go back to `scheduled` and stop holding a place in line. This closes the
  27c note "an excluded game whose start moves into the future stays excluded".

### Poller (`server/live.ts`)

- **New option:** `PollerOptions.auto?: boolean` (default false).
- **Discovery inside `reconcile()`:** in auto mode, when a cache exists, `reconcile()` first applies `planDiscovery`.
  It runs every tick, before `planCollection`. The `stores` array is mutated in place, because `index.ts`, the router,
  and the listings share it.
  - **Add:** create `new GameStore(season, String(code), "live")` and give it the cached start and facts through the
    same code `readSchedule` uses. That code is extracted into one `applySchedule(store, cache)` helper with the
    unchanged `starts …, polling opens …` log line. Then log `<key> listed`.
  - **Remove:** delete these entries for the key:
    - the store, removed from `stores`;
    - the `next` keys (`<key>:<endpoint>`);
    - `finalSince`, `finished`, `opened`, `openedAt`, `excluded`, `expired`.

    Then log `<key> removed: outside the listing window`.
  - **Deferred removal:** a game with a burst in flight is skipped. It's removed on the first tick after the burst
    settles, at most 250 ms later.
- **Unopened games:** they take updated starts and facts from every successful read, as they do today.
  `planCollection` then releases or opens them by the new time.
- **Release:** a released key is deleted from `excluded` and logged as `<key> waiting: polling opens <iso>`.
- **Schedule reads in auto mode:** `scheduleWanted` is true for the whole run unless the poller is halted. Manual mode
  keeps its condition.
- **F-05 fix:** in manual mode, the `retrying in Ns` suffix appears only when some unopened game will still be unopened
  after this tick: its `opensAt` is later than `now`, or it's excluded. Auto mode always prints the suffix unless the
  read was restricted.
- **New hook, `PollerOptions.onGames?: (removed: string[]) => void`:** called once per tick, only when the membership
  or any game's collection state changed in that tick (added, removed, opened, admitted, excluded, released, expired,
  or finished). This closes the 27c note "push the games frame on exclude/admit". `onStatus` keeps its current calls.
- **Halt:** after a 403/429 the loop ends, as it does today. There are no more additions, removals, or openings, and
  the stores already listed stay listed.

### Router (`server/routes/events.ts`)

- **Games getter:** `eventsRouter` takes `games: () => GameStore[]` in place of the fixed array.
  - `viewers` and `delivered` are filled by `sync()` and by the first call.
  - A stream for a key with no entry gets the existing 404 `{ error: "Unknown game", games }`.
- **New `sync()` method:**
  - It adds `viewers` and `delivered` entries for new games.
  - For each removed key, it ends every open response without an `end` event (`res.end()`), so the page's
    EventSource follows the list through its existing error and 404 path. It logs
    `stream <id> closed <key> (removed)` and deletes both entries.
  - It pushes `games` to every open stream when `JSON.stringify(listings())` differs from the last list sent, and
    updates `listed`.
- **`broadcast`:** a store with no `viewers` entry (a removed game) returns at once.
- **`count()`:** unchanged. A test-only view of map sizes is exposed as `size(): { viewers: number; delivered: number }`.

### Server wiring (`server/index.ts`, `shared/model.ts`)

- **Model:**
  - `ServiceStatus.mode` becomes `"auto" | "manual" | "playback"`.
  - `ServiceStatus` gains `window: { from: string; to: string } | null`: ISO times of `now − 12 h` and `now + 24 h`
    when the status is built, auto mode only, null otherwise.
- **Log file:** `logs/<season>_auto_<UTC start>.log` in auto mode. Manual names are unchanged.
- **Recorders:**
  - In auto mode, a game's recorder is created on the first observation for it, which only happens while it's
    collecting, with the `Recording to <folder>` line.
  - It's dropped when `onGames` reports the game as removed.
  - Manual mode still creates recorders at startup.
- **Hook wiring:** `onGames` is wired to drop removed recorders, then call `events.sync()`.
- **Startup lines in auto mode:**
  - `Games: discovered from the season schedule (started within 12 h or starting within 24 h; at most 12 collected) · --interval <n>s`;
  - `Schedule: describeSchedule(interval, MAX_GAMES)`;
  - the existing start-times line;
  - `Max tracking: <h> h after a game's start without a final`.

  The address line is unchanged.
- **`windowOf`:** unchanged. It reads stores from the shared array.

### Page (`src/lib/status.ts`, `src/feed.ts`)

- **No-games panel:** `serviceMessage` gives the panel `No games in the last 12 hours or the next 24 hours.` when
  `mode` is `auto`, the schedule `state` is `ok`, and there are no games. The loading, retrying, and halted states keep
  their 27b text and precedence. Manual mode can't have zero games.
- **Polling while empty:** while the list is empty, `useGameFeed` re-reads `/api/games` and `/api/status` every 30 s
  (`LIST_MS`) and picks the first listed game when one appears. The interval is cleared on cleanup and once a game is
  picked.
- **Selected game removed:** the existing path already covers this. The stream closes, EventSource errors, the
  reconnect gets 404 with the list, and `pick` chooses the first listed game or `""`. A `games` frame that drops the
  key does the same through `pick`.
- **Status race:** the first `/api/status` read sets the status only if no `status` event has arrived yet
  (`setStatus((s) => s ?? fetched)`). The 30 s re-reads, which run only while there's no stream, set it outright.

### Docs (`AGENTS.md` Commands)

- **Unattended command:**
  `npm start -- --live --auto --season E2026 --interval 10 --host 0.0.0.0 --public-origin https://<service>.onrender.com --no-log --no-record`
- **Local try:** `npm run dev -- --live --auto --season E2026 --interval 10`.
- **Behavior notes:** the window, retention, removal, and the auto default of 6 h for max tracking.

## Out of scope

- Feature 28: Render configuration, runtime build, health-check wiring, graceful shutdown, and the hosted smoke test.
- **F-02:** the npm guard missing `--no-log`/`--no-record`, a separate P3 fix.
- Automatic resume after a 403/429, a season that changes by itself, and more than one public origin.
- Showing the next scheduled game in the empty state, and playback recordings in live modes.
- Feature 19's `--interval 5`, and the 10 s schedule timeout.
- Durable state, restart recovery, warehouse handoff, and main-app integration (later milestones).

## Build loop

`workflow.stepReview: feature` and `checkpointCommits: disabled`. Build every step, with each one's focused tests, then
give one review packet. Following the user's standing preference, run only the relevant test files while iterating,
and reuse a passing full run instead of repeating it.

Independent review is selected (`when-sensitive`): this changes network-facing membership and upstream request
behavior in an unattended service.

## Build steps

- [x] **Step 1 - `--auto` option.** Add `auto`, the conflicts, `games: []`, the 6 h auto default for
      `--max-tracking`, and the npm guard entry.
      *Done when:* new cases in `tests/options.test.ts` show:
      - `--live --auto` gives `auto: true`, `games: []`, and `maxTrackingHours: 6`;
      - `--max-tracking 2` overrides it;
      - `--auto` without `--live` fails with its message, and so does `--auto` with `--games`;
      - `npm consumed --auto` is reported;
      - the existing cases pass.

- [x] **Step 2 - Discovery planner and release.** Add `planDiscovery`, the window constants, and
      `planCollection.release`.
      *Done when:* new cases in `tests/fixtures.test.ts` cover:
      - the window at exactly −12 h and +24 h, and 1 ms outside each;
      - a collecting game outside the window being kept;
      - an unopened game postponed beyond +24 h being removed;
      - finished and expired games removed once their start is more than 12 h past;
      - `busy` blocking removal;
      - a listed game that dropped out of the cache being removed unless it's collecting;
      - `add` in code order with no duplicates;
      - an excluded game whose opening moved into the future being released and not admitted;
      - the existing cases pass unchanged.

- [x] **Step 3 - Dynamic router membership.** Add the games getter, `sync()`, the `broadcast` guard, and `size()`.
      Update `index.ts` to pass `() => stores`.
      *Done when:* new in-process cases in `tests/stream.test.ts` show:
      - `sync()` after adding a store pushes `games` to open streams, and a stream on the new game opens;
      - `sync()` after removing a store closes its open streams with no `end` frame, and a new request gets 404 with
        the current list;
      - `broadcast` of a removed store is a no-op that doesn't throw;
      - `size()` returns to its baseline after an add and remove;
      - the existing stream cases pass.

- [x] **Step 4 - Poller discovery and removal.** Add the auto option, discovery in `reconcile`, the `applySchedule`
      helper, removal cleanup, deferred removal, release handling, auto `scheduleWanted`, the `onGames` hook, and
      the F-05 wording.
      *Done when:* a new `tests/poller-auto.test.ts` (fake clock, fake fetchers, as in
      `tests/poller-lifecycle.test.ts`) shows:
      - a game listed when the clock enters its window, and polled from start − 10 min;
      - a collecting game kept after a refresh moves its start 3 days out;
      - a finished game removed after its start passes −12 h while every later schedule read fails;
      - a 429 on the first schedule read leaving no games, no game requests, and a halt;
      - a removal deferred while a burst is held on a fetch, and completed within a few ticks of the release;
      - 50 add and remove cycles leaving `stores`, `next`, `opened`, `openedAt`, `finalSince`, `finished`, `excluded`,
        and `expired` at their baseline sizes, with exactly one `abort` listener on `stop.signal`
        (`getEventListeners`);
      - `onGames` called when a game is excluded or admitted.

      A new case in `tests/poller-schedule.test.ts` shows a manual failed read with every game due this tick logging
      no `retrying in` suffix. The existing poller-schedule and poller-lifecycle cases pass.

- [x] **Step 5 - Server wiring for auto mode.** Add the status `mode`/`window`, the auto log file name, lazy
      recorders, the `onGames` wiring, and the startup lines.
      *Done when:* a new `tests/auto-transport.test.ts` against the spawned server shows:
      - with `--live --auto --no-log --no-record --production` and `MOCK_SCHEDULE='{"48":-600,"49":7200}'`:
        - `/api/games` lists 48 and 49 only (the mock's 2026-10-01 and 2027 entries stay out), with their collection
          states;
        - `/api/status` reports `mode: "auto"`, a `window`, and `maxTrackingHours: 6`;
        - a stream on 48 gets `snapshot`, `games`, `status`, and then an `update`;
      - with `--record-dir <tmp>` and no `--no-record`, a recorder folder appears only for the collecting game 48;
      - `--no-log --no-record` creates no new file under `logs/`;
      - with `MOCK_SCHEDULE` mapping nothing into the window, `/api/games` is `[]` and status is `ok`;
      - the existing `live-transport.test.ts` cases pass.

- [x] **Step 6 - Page: empty state, polling while empty, status race.**
      *Done when:*
      - new `tests/status.test.ts` cases give the no-games panel for auto, ok, and zero games, and nothing for manual
        or playback;
      - a browser case in `tests/browser.test.ts` (`--live --auto`, no fixture in the window) shows the no-games panel
        and no strip, or is reported as skipped without Chrome, Edge, or Chromium;
      - `npm run typecheck` passes.

- [x] **Step 7 - Docs and final checks.** Update the Commands section of `AGENTS.md`.
      *Done when:*
      - `npm run typecheck` and `npm run build` pass;
      - the relevant test files pass: options, fixtures, stream, poller-auto, poller-schedule, poller-lifecycle,
        auto-transport, live-transport, status, and browser;
      - a short local run of `npm run dev -- --live --auto --season E2026 --interval 10 --no-log --no-record` is
        reported as observed: the schedule read, the listed games or the empty state, and `/api/status`. It contacts
        the real schedule once, so it runs only with the user's go-ahead, on `127.0.0.1`.

## Files / areas

- `server/options.ts` - `--auto`, conflicts, auto max tracking default
- `server/fixtures.ts` - window constants, `planDiscovery`, `planCollection.release`
- `server/live.ts` - auto discovery, `applySchedule`, removal and cleanup, release, `onGames`, F-05 wording
- `server/routes/events.ts` - games getter, `sync()`, `broadcast` guard, `size()`
- `server/index.ts` - status mode and window, log file name, lazy recorders, hook wiring, startup lines
- `shared/model.ts` - `ServiceStatus.mode` and `window`
- `src/lib/status.ts`, `src/feed.ts` - no-games panel, polling while empty, status race
- Tests:
  - new: `tests/poller-auto.test.ts` and `tests/auto-transport.test.ts`;
  - additions: `tests/options.test.ts`, `tests/fixtures.test.ts`, `tests/stream.test.ts`,
    `tests/poller-schedule.test.ts`, `tests/status.test.ts`, `tests/browser.test.ts`.
- `AGENTS.md` - Commands

## Data / contracts

```ts
// shared/model.ts
export type ServiceStatus = {
  mode: "auto" | "manual" | "playback";
  schedule: ScheduleStatus | null;
  collection: { state: "running" | "halted"; halt: Halt | null; limit: number; collecting: string[]; excluded: string[] };
  window: { from: string; to: string } | null; // auto only: now − 12 h and now + 24 h, ISO
  maxTrackingHours: number | null;
};

// server/fixtures.ts
export const LIST_BEFORE_MS = 12 * 3_600_000, LIST_AFTER_MS = 24 * 3_600_000;
export function planDiscovery(input: {
  starts: Map<number, number>;
  listed: { key: string; game: number; state: CollectionState; busy: boolean }[];
  now: number;
}): { add: number[]; remove: string[] };
// CollectionPlan gains release: string[]
```

- **`/api/games`:** stays a `GameListing[]`. In auto mode it can be empty.
- **SSE events:** unchanged. A removed game's open streams close without `end`, and a reconnect gets
  404 `{ error: "Unknown game", games }`.
- **New log lines:**
  - `<key> listed`
  - `<key> removed: outside the listing window`
  - `<key> waiting: polling opens <iso>`
  - `stream <id> closed <key> (removed)`

  All keep the `timestamp key …` form.

## Testing

- **Fake clock:** time-dependent poller cases use the injected clock. Real waits stay within a few 250 ms ticks.
- **No real EuroLeague:** tests use the mock upstream or fake fetchers.
- **Loopback only:** servers bind `127.0.0.1`, never `0.0.0.0` (Windows firewall).
- **Browser:** browser cases need `npm run build` first and are reported as skipped without a browser.
- **Relevant tests only:** run the files named in each step, not the full `npm test`.
- **Not covered:** a real Render run, which is feature 28.

## Notes for the AI

- Manual mode must behave as it does today, apart from:
  - the `retrying in` wording (F-05);
  - `games` frames on exclude and admit;
  - releasing an excluded game whose start moved.

  That means the same log file name, eager recorders, no max tracking default, and the same refresh condition.
- `stores` is one shared array. Mutate it in place (`push`, `splice`) and never reassign it, because `index.ts`, the
  router getter, and `windowOf` read it.
- Removal safety needs both guards: deferring removal while a burst is in flight, and the `broadcast` no-op for keys
  that aren't listed.
- `reconcile` runs every 250 ms over about 380 cached fixtures. Keep it linear, and call `onGames`/`onStatus` only on
  real changes.
- `server/live.ts`, `server/index.ts`, and `server/fixtures.ts` use the formatted multi-line style. Leave the dense
  files (`state.ts`, `recorder.ts`, `mock-upstream.ts`) as they are, apart from any lines you need to add.
- Edits to CRLF files must keep CRLF.


<!-- blueprint:completion {"schemaVersion":2,"specBytes":19226,"specSha256":"bc95b1e2670c105fae9cd4b0a3e1101ccc57faf737606f58d9e9b70cecf34391","branch":"refs/heads/feature/automatic-discovery","head":"df65723f70f0ad753b2d987b1dc96701186533ec","baseRef":"refs/heads/main","baseCommit":"f2e1b79f6fb04bf9d6edac2f9be87ad0dd80821a","sourceTree":"7b66919746e2c378514ec547ae71e4e5f7922c60","landing":"local-merge","absentOptional":[]} -->

## Independent review

**Status:** passed
**Target commit:** df65723f70f0ad753b2d987b1dc96701186533ec
**Base commit:** f2e1b79f6fb04bf9d6edac2f9be87ad0dd80821a
**Base ref:** main
**Spec hash:** bc95b1e2670c105fae9cd4b0a3e1101ccc57faf737606f58d9e9b70cecf34391
**Prepared by:** claude
**Builder model:** claude-opus-5-5
**Requested reviewer:** claude
**Requested model:** claude-opus-5-5
**Requested execution:** automatic
**Requested at:** 2026-11-10T22:48:07Z
**Workflow:** regular
**Check required:** no
**Reviewer adapter:** claude
**Reviewer model:** claude-opus-5-5
**Reviewer context:** fresh subagent
**Actual execution:** automatic
**Reviewed at:** 2026-11-10T22:56:00Z
**Scope:** current
**Lenses:** quality, security, performance, tests
**Verdict:** passed
**Check result:** not-required

## Handoff

Review the active spec and the complete `f2e1b79f6fb04bf9d6edac2f9be87ad0dd80821a..df65723f70f0ad753b2d987b1dc96701186533ec` delta in a fresh
session or isolated subagent without the builder conversation. Run all Audit lenses from scratch.
Run Check when required above. Do not edit product code, accept findings, or
reuse the existing findings as the review scope.

## Commands

- `git rev-parse HEAD`, `git merge-base main HEAD`, `sha256sum blueprint/context/current-feature.md`, `git status --porcelain --untracked-files=all`: pass (target, base, and spec hash match; only review.md differs)
- `npm run typecheck`: pass
- `node --import tsx --test tests/options.test.ts tests/fixtures.test.ts tests/stream.test.ts tests/poller-auto.test.ts tests/poller-schedule.test.ts tests/poller-lifecycle.test.ts tests/auto-transport.test.ts tests/live-transport.test.ts tests/status.test.ts`: pass (86 tests, 0 failed, 0 skipped)
- `node --import tsx --test --test-name-pattern "no-games" tests/browser.test.ts`: pass (1 test, Chrome found)
- Scratch fake-clock probes outside the project (F-05 residual case; no-games panel timeline): run, evidence below

## Evidence

- Reviewed the full f2e1b79..df65723 diff (18 files) against the 27d spec: options, fixtures, live, index, events router, model, feed, status, AGENTS.md, and all test changes.
- Discovery and removal: `planDiscovery` window bounds are inclusive; removal requires not collecting, not busy, and out of window or out of cache; `discover` clears `stores`, `next`, `finalSince`, `openedAt`, `finished`, `opened`, `excluded`, and `expired`, and the poller-auto 5-cycle test returns every size and the abort-listener count to baseline.
- Router safety: `discover`, `reconcile`, the burst loop, and `reportGames` -> `sync()` run in one synchronous segment of the tick, so no HTTP request sees a listed store that the router has not tracked; `broadcast` of an untracked key is a no-op; `sync()` ends removed streams without `end` and the close handler does not double-log.
- Manual mode: `scheduleWanted`, the log file name, eager recorders, and the null max-tracking default are unchanged; `onGames` only adds games frames on collection changes and releases.
- Security: no new client input; discovered game codes come from `Number.isInteger` schedule entries, so recorder folders and upstream query strings cannot carry path or query injection; no secrets in the diff.
- Performance: per-tick discovery is linear over the cached fixtures and listed games; `sync()` and `onStatus` run only on real changes.
- Accepted deviations judged harmless: 5 full lifecycle cycles instead of 50 add/remove cycles (each cycle exercises every map, and growth would show after one); the F-05 regression case sits in tests/poller-auto.test.ts; the lazy recorder line reads `<key> recording to <folder>` in the timestamped form; a `Max tracking` startup line also prints in manual mode when `--max-tracking` is passed.
- The no-games browser case uses the Vite dev server; a scratch timeline showed about 24 s of cold Vite compile, then the panel within 0.2 s of the page loading.
- F-05 re-examined: first case repaired and tested, second case reproduced by a scratch fake-clock run; left open (P3) with the evidence in its Resolution.

## Findings

- None new. F-05 [P3] re-examined and left open (partial repair). F-02 [P3] unchanged (out of 27d scope). No P0 or P1 finding is open or fixed.

## Remaining risk

- Lint and Verify are not configured; the full `npm test` and the other browser cases were not run (relevant files only, per the user's preference).
- The index.ts wiring of a removal (recorder dropped, `events.sync()` closing streams) is covered by unit tests of each part, not by a spawned-server removal test, since the spawned server has no fake clock.
- In `--auto`, the status `window` changes on every build, so `pushStatus` deduplication never suppresses a push; today every `onStatus` call coincides with a real status change, so no extra frames were observed.
- A page opened in `--auto` with no games while the first schedule read is still loading keeps the loading panel until the next 30 s re-read, as the spec designs.
- No real EuroLeague or Render run was part of this review (Step 7's live run is the builder's, and Render is feature 28).
