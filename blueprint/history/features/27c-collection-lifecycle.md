# Feature: Collection lifecycle

**From build-plan:** feature 27c
**Build attempt:** 1
**Branch:** feature/collection-lifecycle
**Status:** verified

## Goal

Give every game an explicit collection state that is separate from its feed phase: `scheduled`, `collecting`,
`excluded`, `finished`, or `expired`. Apply it every poller tick from the cached schedule and the injected clock.

- **Limit:** at most 12 games are collected at once, and due games take free slots ahead of finished ones.
- **Expiry:** a configurable maximum tracking time stops a game that never initializes or never reports final, with
  a clear status and log line.
- **Visibility:** tiles and the service status show excluded and expired games.

This is the third of four sub-items of feature 27. It uses §1 and §2 of `blueprint/reference/unattended-hosting.md`
in manual mode. Discovery, the window, and adding or removing games are 27d.

## In scope

### Lifecycle planner (`server/fixtures.ts`, new)

- **Interface:** a pure
  `planCollection({ games, now, limit, maxTrackingMs }) → { open, admit, exclude, expire }`. It does no I/O and reads
  no clock. Each entry in `games` carries:
  - `key` and numeric `game` code;
  - `state` (`CollectionState`);
  - `start` and `opensAt` in ms, or `null` when the start is unknown;
  - `openedAt` in ms, or `null`;
  - `final` (whether the phase is `final`).
- **Due:** a `scheduled` or `excluded` game is due when it has no known start, or when `now >= opensAt`. Opening is
  exactly at start − 10 min (`OPEN_BEFORE_MS`), never earlier.
- **Expiry first:** a `collecting` game whose phase is not `final` expires when
  `now >= (start ?? openedAt) + maxTrackingMs`. A game in its correction window (phase `final`) completes it instead.
  With `maxTrackingMs` null, nothing expires. Expiry frees its slot in the same tick.
- **Slots:** `limit − collecting games` after expiry. `finished`, `expired`, and not-yet-due games never hold a slot,
  and collecting games are never preempted.
- **Filling slots:** due games sorted by start, a game with no known start first, then by game code. The first ones
  fill the free slots: `open` for previously `scheduled` games, `admit` for previously `excluded` ones. The rest go to
  `exclude`; only games newly entering that state are listed.

### Poller applies it (`server/live.ts`)

- **Wiring:** the poller replaces `updateOpen` with the planner on every loop tick. It keeps an `excluded` set, an
  `expired` set, and `openedAt` times beside the existing `opened` and `finished` sets. `collectionState(key)` derives
  the state in this order: expired, finished, collecting (opened), excluded, otherwise scheduled.
- **Transitions:**

  | Transition | Effect | Log |
  |---|---|---|
  | open | as today | `E2026:48 polling opens` |
  | admit | opens the game | `E2026:95 collecting: a slot freed` |
  | exclude | no requests; `nextCheckAt` stays as it was | `E2026:95 excluded: 12 games collecting` (once per entry) |
  | expire | sets every source's `nextCheckAt` to `null`, keeps all data, pushes an update | `E2026:91 tracking expired: no final 6 h after its start; polling stopped` |

  Every transition calls `onStatus`. Expired and finished games are never polled again, because both are terminal.
- **Limit:** `MAX_GAMES` (12) from `server/options.ts`. The CLI still caps `--games` at 12, so in manual mode the limit
  never binds. It is tested through the poller with 13 stores.
- **Halt:** a 403/429 freezes reconciliation, because the loop ends as today.
- **F-03 fix:** the `retrying in Ns` suffix on a failed schedule read is added only when a further read is actually
  planned. That is the case when some store has a known future opening and has not opened. Otherwise the line ends
  without it, which matches `/api/status` (`nextAttemptAt: null`). `/implement` marks F-03 `fixed`.

### Options (`server/options.ts`)

- `--max-tracking <hours>`: a whole number from 1 to 48. Without it, there is no maximum, which keeps manual mode
  unchanged. 27d makes 6 the default under `--auto`.

### Contracts and delivery

- **Contracts:** `shared/model.ts` gains:
  - `CollectionState`;
  - `GameListing.collection` (absent in playback);
  - `ServiceStatus.collection.excluded: string[]`;
  - `ServiceStatus.maxTrackingHours: number | null`;
  - `StreamEnd` `{ reason: "expired" }`.
- **Listings and status:** `server/index.ts` puts `collection` on every live listing and the new fields in
  `/api/status`. `collecting` excludes expired games.
- **Streams:** `StreamWindow` gains `expired`. A stream for an expired game gets its state once and then
  `end { reason: "expired" }`, and a push that expires a game ends its open streams the same way. An `excluded` game's
  stream stays open (pings only) and gets updates once it collects.
- **Page:**
  - Tiles (`src/lib/strip.ts`) show `Not collected · limit 12` for `excluded` and `Stopped · no final` for `expired`.
    Ordering is unchanged.
  - The Header connection label (`src/components/Header.tsx`) shows `Stopped · no final` for an `expired` end instead
    of `Opens …`.
  - `src/feed.ts` treats `expired` like `final`: it closes, keeps the last state, and follows the list, with no retry.

### 27b decisions recorded (resolves F-04)

These three 27b behaviors are the current contract. 27d builds on them, and `/implement` marks F-04 `fixed`:

- With `MOCK_SCHEDULE=fail` in manual mode, `nextAttemptAt` is `null`, because every game opens and no read is planned.
- The helper is `serviceMessage(status, gamesCount)`. It has no `now` parameter, because nothing in the table needs
  one.
- A halt with no games shows the panel `No games are being collected.` beside the error alert.

## Out of scope

- 27d: `--auto`, the discovery window, adding or removing games, dynamic router membership, the no-games panel,
  `mode: "auto"`, `window`, and the default of 6 h under `--auto`.
- 28: Render and the deploy.
- F-02 (the npm guard for `--no-log`/`--no-record`). It stays open.
- Any change to empty, failed, or valid response handling, or to the final correction window itself.

## Build loop

`workflow.stepReview` is `feature` and `checkpointCommits` is `disabled`. Build all steps and run the narrow check for
each one, then present one review packet. `/complete` makes the commit.

Per the user's standing preference, run only the relevant test files: those touched by this feature plus those
covering the changed modules, together with `npm run typecheck` and `npm run build`. Don't run the full ~7-minute
`npm test`, and report exactly which files ran.

## Build steps

- [x] **Step 1 - Pure planner.** Add `server/fixtures.ts` with `planCollection`.
      *Done when:* a new `tests/fixtures.test.ts` shows:
      - opening at exactly `opensAt` and not 1 ms before;
      - a game with no start opening at once;
      - 12 finished games plus 1 due game, where the due game opens;
      - 12 collecting games plus 2 due games, where both are excluded in start order, and when one collecting game
        finishes the earliest excluded game is admitted;
      - expiry at exactly the deadline and not 1 ms before;
      - no expiry for a `final` game, or with `maxTrackingMs` null;
      - the deadline falling back to `openedAt` with no start;
      - an expiry freeing its slot for a due game in the same plan;
      - an already-excluded game not listed again in `exclude`.
- [x] **Step 2 - Poller lifecycle, `--max-tracking`, F-03.** The poller uses the planner every tick, with the sets,
      logs, `onStatus`, and expiry effects above, and exposes `collectionState`, `excludedKeys`, and
      `maxTrackingMs`. Add `--max-tracking` to `server/options.ts`, and fix the F-03 log suffix.
      *Done when:* a new `tests/poller-lifecycle.test.ts`, with a fake clock and fake fetchers, shows:
      - 13 started games give 12 collecting and 1 excluded, with one log line and the excluded game making no request;
      - when a collecting game expires, the excluded game is admitted and logged;
      - an expired game has every `nextCheckAt` null, makes no further request after the clock moves, keeps its data
        unchanged, and logs the expiry line.

      `tests/poller-schedule.test.ts` gains:
      - a failed first read with no known starts logging no `retrying in`;
      - a failed refresh while a game with a future opening is unopened logging `retrying in 60s`.

      `tests/options.test.ts` covers `--max-tracking` (absent, 1, 48, and invalid 0, 49, 2.5, abc). The existing
      `poller-schedule` and `poller-bursts` tests pass unchanged.
- [x] **Step 3 - Contracts, streams, status, and page.** Make the model additions and the `index.ts` listing and
      status fields. Add the `expired` window and end, the Header label, the tile texts, and the feed handling.
      *Done when:*
      - `tests/stream.test.ts` shows an `expired` window sending state then `end { reason: "expired" }`, and a push that
        expires a game ending its open streams;
      - `tests/strip.test.ts` covers the two new tile texts and an unchanged order;
      - `tests/live-transport.test.ts` shows `/api/status` with `excluded: []` and `maxTrackingHours: null`, and with
        `--max-tracking 2` reporting `2`;
      - `/api/games` listings carry `collection: "collecting"` for a started game and `"scheduled"` for one 25 minutes
        out;
      - `npm run typecheck` is clean.
- [x] **Step 4 - Docs and relevant-test run.** Add `--max-tracking` to the AGENTS.md Commands section.
      *Done when:* `npm run typecheck` and `npm run build` pass, and this command passes:
      `node --import tsx --test tests/fixtures.test.ts tests/poller-lifecycle.test.ts tests/poller-schedule.test.ts tests/poller-bursts.test.ts tests/options.test.ts tests/stream.test.ts tests/strip.test.ts tests/status.test.ts tests/live-transport.test.ts`.
      The browser tests whose names match the strip and the status alerts are also run with `--test-name-pattern`
      (they pass, or are reported as skipped without a browser). F-03 and F-04 are marked `fixed` with their
      resolution.

## Files / areas

- `server/fixtures.ts` (new) - `planCollection`
- `server/live.ts` - planner wiring, the `excluded`/`expired`/`openedAt` state, transitions, logs, the F-03 suffix
- `server/options.ts` - `--max-tracking`
- `server/index.ts` - `collection` on listings, status fields, `windowOf` returning `expired`
- `server/routes/events.ts` - the `expired` window and end
- `shared/model.ts` - `CollectionState`, `GameListing.collection`, `ServiceStatus` additions, `StreamEnd`
- `src/lib/strip.ts`, `src/components/Header.tsx`, `src/feed.ts`
- Tests: `tests/fixtures.test.ts` (new), `tests/poller-lifecycle.test.ts` (new), `tests/poller-schedule.test.ts`,
  `tests/options.test.ts`, `tests/stream.test.ts`, `tests/strip.test.ts`, `tests/live-transport.test.ts`
- `AGENTS.md`

## Data / contracts

```ts
export type CollectionState = "scheduled" | "collecting" | "excluded" | "finished" | "expired";
// GameListing gains: collection?: CollectionState  (absent in playback)
// StreamEnd gains:   { reason: "expired" }
export type ServiceStatus = {
  mode: "manual" | "playback";
  schedule: ScheduleStatus | null;
  collection: {
    state: "running" | "halted";
    halt: Halt | null;
    limit: number; // 12
    collecting: string[]; // opened, not finished, not expired
    excluded: string[]; // due but no slot; in start order
  };
  maxTrackingHours: number | null; // null: no maximum (manual default)
};
```

- **27b decisions recorded:** the halt-with-no-games panel, `serviceMessage(status, gamesCount)`, and `nextAttemptAt`
  `null` when no read is planned.
- **Unchanged:** `/api/games` stays an array, `/healthz` is unchanged, and so are `GameState`, `GameUpdate`, and the
  outcome semantics.

## Testing

| Coverage | Where |
|---|---|
| Opening boundary, limit priority, re-admission, expiry boundary | `fixtures.test.ts` |
| Poller transitions, logs, no requests from excluded or expired games, data kept | `poller-lifecycle.test.ts` |
| F-03 log suffix | `poller-schedule.test.ts` |
| `--max-tracking` | `options.test.ts` |
| Expired stream end | `stream.test.ts` |
| Tile texts | `strip.test.ts` |
| Listing `collection`, status fields | `live-transport.test.ts` |

- Fake clock only. Real waits stay within a few 250 ms loop ticks.
- Only relevant test files run (see Build loop). The full suite is not rerun.

## Notes for the AI

- `server/live.ts` and `server/index.ts` use the formatted multi-line style. New files follow it.
- These files use CRLF line endings; scripted edits must normalize and then restore them.
- Keep the planner free of I/O, logging, and clock reads. The poller does the logging and side effects.
- `windowOf` in `index.ts` keeps reading the poller's sets; it does not duplicate the state derivation.


<!-- blueprint:completion {"schemaVersion":2,"specBytes":12870,"specSha256":"dc9e5fe3df79f47ee7fe383958dc27e9be2cc21ea30b6a643a1ca40fba6aab17","branch":"refs/heads/feature/collection-lifecycle","head":"8ce4c5e14a03efe523ca4b963a4bc2e061022552","baseRef":"refs/heads/main","baseCommit":"e705105d48151d717d523511f64f0a0739efb21e","sourceTree":"dda0e3b35f23989ed66c58bea5a15ca53eec35cb","landing":"local-merge","absentOptional":[]} -->

## Findings

### 27c/F-03 [P3] closed - A failed schedule read logs "retrying in 60s" when no retry is planned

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
**Resolution:** Fixed in 27c on feature/collection-lifecycle: the `retrying in Ns` suffix is added only while some game stays unopened with a known start or waits for a slot (server/live.ts readSchedule), matching `nextAttemptAt`; tests/poller-schedule.test.ts asserts no suffix after a failed first read with no known starts, and the existing retry case still logs `retrying in 60s`. Awaiting re-review.
Re-reviewed and closed 2026-11-10 by /audit independent (scope: current; target 8ce4c5e): server/live.ts:250-255 now
adds the suffix only while some game stays unopened with a schedule or waits for a slot, so the reproduced path (a
failed first read with no known starts) logs `games poll immediately` with no suffix, matching `nextAttemptAt: null`;
tests/poller-schedule.test.ts covers both the new and the existing retry line, and the relevant test run passed. The
narrower variant this finding also named (the last unopened game opening before the retry is due), plus an
opening that has already passed, still log the suffix; they are tracked separately as F-05.

### 27c/F-04 [P3] closed - The verified spec does not match three shipped page and test decisions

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
**Resolution:** Fixed in 27c: the 27c spec records the three 27b decisions as the current contract (section "27b decisions recorded" and Data / contracts): `nextAttemptAt` null when no read is planned, `serviceMessage(status, gamesCount)` without `now`, and the halted-with-no-games panel. The archived 27b spec stays as built. Awaiting re-review.
Re-reviewed and closed 2026-11-10 by /audit independent (scope: current; target 8ce4c5e): blueprint/context/current-feature.md
lines 91-98 and 197-198 record all three decisions, and each matches the code and tests: `serviceMessage(status,
gamesCount)` and the `No games are being collected.` panel at src/lib/status.ts:18 and :28, and `nextAttemptAt` null
under `MOCK_SCHEDULE=fail` in tests/live-transport.test.ts (passed in this review's run).

## Independent review

**Status:** passed
**Target commit:** 8ce4c5e14a03efe523ca4b963a4bc2e061022552
**Base commit:** e705105d48151d717d523511f64f0a0739efb21e
**Base ref:** main
**Spec hash:** dc9e5fe3df79f47ee7fe383958dc27e9be2cc21ea30b6a643a1ca40fba6aab17
**Prepared by:** claude
**Builder model:** claude-opus-5-5
**Requested reviewer:** claude
**Requested model:** runtime default (exact model not known until reviewer starts)
**Requested execution:** automatic
**Requested at:** 2026-11-10T20:09:27.968Z
**Workflow:** regular
**Check required:** no
**Reviewer adapter:** claude
**Reviewer model:** claude-opus-5-5
**Reviewer context:** fresh subagent
**Actual execution:** automatic
**Reviewed at:** 2026-11-10T20:14:00Z
**Scope:** current
**Lenses:** quality, security, performance, tests
**Verdict:** passed
**Check result:** not-required

### Handoff

Review the active spec and the complete `e705105d48151d717d523511f64f0a0739efb21e..8ce4c5e14a03efe523ca4b963a4bc2e061022552` delta in a fresh
session or isolated subagent without the builder conversation. Run all Audit lenses from scratch.
Run Check when required above. Do not edit product code, accept findings, or
reuse the existing findings as the review scope.

### Commands

- `git rev-parse HEAD`, `git merge-base main HEAD`, `sha256sum blueprint/context/current-feature.md`, `git status --porcelain --untracked-files=all`: pass (HEAD = target, merge base = base, spec hash matches, only review.md and findings.md differ; spec is tracked, so no snapshot applies)
- `npm run typecheck`: pass
- `npm run build`: pass
- `node --import tsx --test tests/fixtures.test.ts tests/poller-lifecycle.test.ts tests/poller-schedule.test.ts tests/poller-bursts.test.ts tests/options.test.ts tests/stream.test.ts tests/strip.test.ts tests/status.test.ts tests/live-transport.test.ts`: pass (76 tests, 0 failed, 0 skipped)
- Scratch fake-clock script outside the project (no network) for the F-03 residual: ran; confirmed F-05
- Full `npm test` and the browser tests: not run (relevant files only, at the user's request)

### Evidence

- Whole delta reviewed: server/fixtures.ts (new), server/live.ts, server/index.ts, server/options.ts, server/routes/events.ts, shared/model.ts, src/lib/strip.ts, src/components/Header.tsx, AGENTS.md, the spec, and the changed tests; src/feed.ts read for the expired-end behavior (handled generically like `final`: closes, keeps state, follows the list, no retry).
- Planner matches the spec: expiry first and frees slots, collecting games never preempted, due order by start with unknown starts first then game code, `exclude` lists only newly excluded games, opening exactly at `opensAt`.
- Poller: expired games skipped before `finalDone`, every `nextCheckAt` nulled, data kept, a late burst result cannot restore `nextCheckAt` (server/live.ts:430), and reconciliation stops with the loop on a 403/429.
- Contracts and delivery: `collection` only on live listings (playback has no stores), `excluded` and `maxTrackingHours` in `/api/status`, `expired` window ends streams with `{ reason: "expired" }`, excluded games keep an open stream.
- Security: `--max-tracking` is validated as a whole number from 1 to 48 and covered by the npm-consumed guard; no new input reaches a stream, log, or upstream call. Spawned-server tests bind 127.0.0.1 and use tests/support/mock-upstream.ts.
- Performance: the planner runs once per 250 ms tick over at most 12 stores; no new upstream requests.
- F-03 and F-04 re-reviewed against the target and closed; F-02 is unaffected by this delta.

### Findings

- F-03 [P3] closed: retry suffix no longer added after a failed first read with no known starts
- F-04 [P3] closed: the 27c spec records the three 27b decisions, which match the code
- F-05 [P3] open: a failed refresh can still log `retrying in 60s` when the last opening passes on that tick or before the retry is due
- F-02 [P3] open (unchanged, out of scope per the spec)

### Remaining risk

- Full `npm test` (about 7 minutes) and the browser tests were not run; only the relevant test files ran. The Header `Stopped · no final` label has no automated rendering test.
- The 12-game limit cannot bind in manual mode (the CLI caps `--games` at 12), so exclusion and admission are proved only by unit tests with a fake clock, not by a running server.
- An excluded game whose start a later refresh moves out stays in the `excluded` set and in `collection.excluded` while not due; unreachable in manual mode, worth checking in 27d.
- Exclusion and admission push the status but no `games` frame; open pages see the new tile text with the next game update that changes the list.
