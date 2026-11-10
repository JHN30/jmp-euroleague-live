# Unattended hosting - reviewed design (feature 27)

> Reference, not an active spec. This is the design for build-plan feature 27 that was reviewed before
> implementation. On 2026-11-10 it was split into 27a–27d, and each sub-item's `/feature` spec takes its scope from
> here:
>
> - **27a Hosting configuration:** §4, plus `/healthz` from §5.
> - **27b Schedule cache and service status:** §3, and §5 apart from the no-games panel.
> - **27c Collection lifecycle:** §1 and §2, in manual mode.
> - **27d Automatic discovery:** `--auto`, with the window and retention from §1, §6, the no-games panel, and the
>   unattended docs.

## Goal

Prepare the standalone live demo for unattended staging tests on Render. This proves automatic scheduling and hosted SSE
delivery before durable storage and main-app integration. The feature has three parts:

- **Discovery:** `--auto` finds fixtures in a cached season schedule.
- **Collection:** each game is collected through its own lifecycle, which is independent of the discovery window.
- **Hosting:** host, port, origin and disk settings are separate from discovery, so one manually chosen game can also be
  debugged on Render.

Schedule, collection and process status become observable without any upstream calls. A 403/429 from any upstream
source still stops all polling until an operator restarts the service.

## In scope

### 1. Discovery and the collection lifecycle

- **Discovery window (`--auto` only):** fixtures whose scheduled start lies in `[now − 12 h, now + 24 h]` (bounds
  inclusive, schedule `utcDate` against the server clock) are listed. The window only adds candidates. It never ends
  a collection.
- **Collection state per game** (`CollectionState`):

  | State | Meaning | Upstream requests |
  |---|---|---|
  | `scheduled` | Listed; polling not open yet (now < start − 10 min) | none |
  | `collecting` | Polled, including the existing final correction window (≥ 60 s cadence for 10 min after final) | yes |
  | `excluded` | Due (now ≥ start − 10 min), but the 12-game collection limit is full | none |
  | `finished` | Final held for the existing 10-min correction window; polling stopped | none |
  | `expired` | Maximum tracking time reached without a final; polling stopped | none |

- **Transitions:**
  - `scheduled` → `collecting` at start − 10 min when a slot is free. A game without a known start collects at once,
    as today.
  - `scheduled`/`excluded` → `excluded` when due and no slot is free.
  - `excluded` → `collecting` when a slot frees.
  - `collecting` → `finished` through the existing `finalDone` rule.
  - `collecting` → `expired` when `now ≥ (scheduled start, or the opening time if there is none) + max tracking` and
    the phase is not `final`. A game already in its correction window completes it instead.
  - `finished` and `expired` are terminal.
- **Retention:** the listed set is every fixture in the window, plus every `collecting` game, plus any game with a
  burst in flight. A `collecting` game stays listed after it leaves the window, for example when the schedule moves an
  opened game beyond 24 h. An opened game keeps its start time across refreshes, as today. Games in any other state
  that fall outside the window are removed. That covers unopened games postponed out of the window, and finished or
  expired games 12 h after their start.
- **Maximum tracking time:** `--max-tracking <hours>`, 1 to 48. The default is 6 in `--auto` and off in manual mode,
  which preserves local behavior. Expiry sets every source's `nextCheckAt` to `null`, keeps the last valid data, sets
  `collection: "expired"`, and logs `E2026:91 tracking expired: no final 6 h after its start; polling stopped`.
- **Data semantics unchanged:** empty body, failed request, and valid data keep their current outcomes. Failures and
  empty bodies retain the last valid payload (`GameStore.apply` is not changed).

### 2. Collection limit

- At most 12 games are `collecting`, the existing per-server limit. Listed fixtures are not capped: the window bounds
  them at about one or two rounds.
- **Priority at each reconciliation:**
  1. Games already `collecting`, including those in their correction window, keep their slots and are never
     preempted.
  2. Free slots go to due `scheduled`/`excluded` games, by scheduled start and then by game code.
  3. `finished`, `expired` and `scheduled`-not-due games never hold a slot.
- **Excluded games are reported** in three places:
  - a log line when a game enters `excluded` (`E2026:95 excluded: 12 games collecting`);
  - a log line when it later gets a slot (`E2026:95 collecting: a slot freed`);
  - `ServiceStatus.collection.excluded`, and the tile, which shows `Not collected · limit 12`.
- Manual `--games` is capped at 12 by the CLI, so the limit never binds there.

### 3. Schedule cache, fetch policy, and time-based reconciliation

- **Cache:** the last successful schedule parse is kept in memory, and a failed read never clears it.
- **Fetch** (the only schedule upstream call):
  - read at startup, then every `--schedule-refresh <minutes>` (default 60, range 5 to 1440);
  - in `--auto`, refreshes continue for the whole run;
  - in manual mode, refreshes continue only while some game has not opened, as today.
  - **A failed read** is retried after 60 s, doubling, capped at the smaller of the refresh interval and 60 min
    (`scheduleRetryDelay(failures, refreshMs)`). The cache stays in place and the schedule status shows `retrying`
    with the next attempt time.
  - **Manual mode** keeps today's fallback: a game with no known start polls at once. Its retry also follows this policy.
    That closes the retry half of the pending local schedule `/fix` and leaves the 10 s timeout as it is.
- **Reconciliation** (no upstream calls) runs every poller loop tick (250 ms) against the cache and the injected clock.
  It applies discovery, opening, the limit, expiry, and removal. It never waits for a schedule read, so transitions
  continue while reads fail. Unopened games still take updated start times and facts from each refreshed cache, as
  today.
- **Restriction:** a 403/429 from the schedule or any live endpoint still calls `restrict()`, which halts all games
  as today. It also:
  - records `{ httpStatus, source, at }`;
  - stops schedule fetching;
  - freezes reconciliation: no additions, removals, openings or expiries.

  There is no automatic resume, and only a restart clears it.

### 4. Hosting configuration, separate from `--auto`

| Setting | Flag | Env | Default (local unchanged) | Validation |
|---|---|---|---|---|
| Discovery | `--auto` (requires `--live`; not with `--games`) | — | off | startup error naming the conflict |
| Bind address | `--host <ip>` | — | `127.0.0.1` | IPv4/IPv6 literal (`net.isIP`); no hostnames |
| Port | `--port <n>` | `PORT` | 3001 | integer 1 to 65535; precedence: flag > `PORT` > default; invalid `PORT` is a startup error naming `PORT` |
| Public origin | `--public-origin <origin>` | — | none | `http:`/`https:` URL with no credentials, path other than `/`, query or hash; stored as `new URL(x).origin` |
| Disk log | `--no-log` | — | on in live modes | — |
| Recordings | `--no-record`, `--record-dir` | — | on in live modes | — |

- All settings work with `--auto` or `--games`. `--auto` no longer forces logs or recordings off. The documented
  unattended command passes `--no-log --no-record`. Stdout lines and RESOURCES lines are always kept.
- **Disk names and recorders:**
  - The log file name in `--auto` is `logs/<season>_auto_<UTC start>.log`.
  - Recorders in `--auto` are created when a game starts `collecting`, and dropped when it is removed.
  - Manual mode creates them at startup, as today.
- **Startup line:** the default local line is unchanged (`http://localhost:3001`). With a non-default host it names
  `listening on <host>:<port>` and the public origin when set.
- **Stream origin policy** (event streams only, as today):
  - **Allowed origins:** `http://localhost:<port>`, `http://127.0.0.1:<port>`, and the configured public origin, where
    `<port>` is the bound port.
  - **No `Origin` header:** accepted. Same-origin EventSource GETs and non-browser clients send none, and the data is
    public.
  - **`Origin: null`, an unparsable value, or a non-http(s) scheme:** 403 `{ "error": "Forbidden origin" }`, logged
    as `stream rejected: malformed origin "<value, JSON-quoted, at most 100 chars>"`.
  - **Any other value:** normalized with `new URL(origin).origin` and compared exactly with the allowed set, including
    scheme, host and port. A mismatch gets 403 and is logged with only its normalized origin, cut to 100
    characters (the F-01 fix).
  - The Host header is never consulted, and no CORS headers are added. Cross-origin consumption belongs to main-app
    integration.

### 5. Service status and process health

- `GET /healthz`: `200 {"ok":true}` while the process serves HTTP. It ignores schedule and collection state, so a
  restriction never fails it and never invites a platform restart. No upstream calls.
- `GET /api/status`: a `ServiceStatus` (see Data / contracts) with `Cache-Control: no-store`, built from memory with no
  upstream calls. In playback mode it reports `mode: "playback"` with `schedule: null`.
- **SSE:** every stream gets a `status` event on open (after `games`), and all open streams get one whenever the
  serialized status changes.
- **Page states** (all four distinguishable):

  | Condition | Shown |
  |---|---|
  | No schedule attempt finished yet, no games | panel `Reading the season schedule…` |
  | Schedule ok, no games | panel `No games in the last 12 hours or the next 24 hours.` (manual: `No games configured.`) |
  | Schedule retrying | warning alert `Schedule unavailable (<error>); retrying at <time>.`, plus, with no games, the panel `No fixtures known yet.` |
  | Halted | error alert `Upstream access restricted: HTTP <status> from <source> at <time>. All polling has stopped until the service is restarted.`, shown with or without a selected game |

  The halted alert comes from status and replaces the per-game `game.halted` alert (`GameState.halted` stays in the
  contract).

### 6. Dynamic membership, server and client

- **Router** (`eventsRouter`) takes a games getter in place of the fixed array and returns a `sync()` method:
  - `sync()` adds viewer and delivered entries for new games;
  - for removed games it ends each open response without an `end` event, so EventSource reconnects and gets 404 with
    the current list (the existing follow-the-list path), and deletes their entries;
  - it pushes `games` when the list changed.
- `broadcast` ignores a game no longer listed.
- **Stream windows:**
  - `excluded` streams stay open (pings only) until the game collects.
  - `expired` ends with a new `StreamEnd` reason `expired`, handled like `final` on the page.
- **Deferred removal:** a game whose burst is in flight is kept until the burst settles. Removal then happens on the
  next reconciliation tick (≤ 250 ms), not at the next schedule read.
- **Removal cleanup:**
  - the poller's `stores` entry and its `next` keys;
  - `finalSince`, `finished` and `opened`;
  - the expiry and exclusion records, and `bursts`;
  - the router's viewers and delivered entries;
  - the recorder entry.

  No per-game listeners or timers exist on the server today, and none may be added without cleanup.
- **Client** (`src/feed.ts`):
  - while there is no stream (empty list, or the selected stream ended) it re-reads `/api/games` and `/api/status`
    every 30 s;
  - it applies `status` events while streaming;
  - when the selected game leaves the list, `pick` selects the first listed game, or `""`, which shows the empty
    state;
  - every effect clears its EventSource, intervals and listeners on cleanup.

## Out of scope

- Later milestones, in this order, documented in `project-plan.md` §8:
  1. Hosted staging release (build-plan 28): Render configuration, runtime dependencies (`tsx` at runtime or a compiled
     server build), health-check wiring to `/healthz`, graceful shutdown, and SSE validated first on the Render URL and
     then through Cloudflare.
  2. Durable live state: latest valid snapshots in Postgres, persisted lifecycle, restart recovery, and a
     database-backed collector lease.
  3. Warehouse handoff: temporary live data is removed only after permanent statistics, play-by-play, and shots have
     been published and validated.
  4. Main-app integration: the React/TanStack Query frontend consumes SSE and moves to finalized data.
- Staging limitations accepted for this feature:
  - state is rebuilt after a restart;
  - a correction window may repeat;
  - an overlapping deploy can run two collectors.

  Staging runs exactly one instance and avoids deploys while games are being collected.
- Automatic resume after a 403/429, or the season changing on its own (`--season` stays a flag).
- CORS for cross-origin consumers. A list of public origins: one origin for now.
- Playback recordings from `data/` in live modes, and the next scheduled game in the empty state.
- Feature 19's `--interval 5` ramp-up, and the 10 s schedule timeout.

## Original step outline

Order of work before the split. Each sub-item spec redefines its own steps.


- [ ] **Step 1 - Options module and hosting configuration.**
      - Move argument parsing from `server/index.ts` into `server/options.ts` as `parseOptions(argv, env)`, with the
        same messages and the same npm-consumed-flag guard. Extend the guard to the new flags.
      - Add `--host`, `PORT` precedence, and `--public-origin`.
      - Export a pure `originCheck(port, publicOrigin)` from `server/routes/events.ts` and use it in the stream route.
      - `index.ts` listens on the chosen host and port.

      *Done when:* a new `tests/options.test.ts` covers:
      - host and port precedence, including flag over `PORT`, `PORT` over the default, and invalid `PORT`/`--host`;
      - public-origin validation: path, query, credentials, `ftp:` and trailing slash;
      - unchanged defaults with no flags.

      Origin unit tests cover:
      - no header;
      - exact public origin;
      - uppercase host normalized;
      - a different port or scheme;
      - `null`, garbage, and `file:`.

      `tests/stream.test.ts` and `tests/live-transport.test.ts` pass unchanged. Transport tests keep binding
      `127.0.0.1`.
- [ ] **Step 2 - Injectable clock and schedule cache.**
      - `Poller` takes `now: () => number` (default `Date.now`) for every timing decision.
      - It keeps the cached schedule and a `ScheduleStatus` record (`loading`/`ok`/`retrying`, attempt and success
        times, next attempt, error).
      - It adds `--schedule-refresh` and `scheduleRetryDelay`, and records the halt details in `restrict()`.

      *Done when:* `tests/poller-schedule.test.ts` passes unchanged. New cases in it show:
      - the retry sequence 60, 120, 240 … capped at 3600 s, and at the refresh interval when that is smaller;
      - a failure keeping the cache;
      - a 429 on the schedule recording the halt and stopping further schedule calls;
      - a 403 on a live endpoint also stopping schedule calls.

      All of these use the fake clock, with no waits longer than a few loop ticks.
- [ ] **Step 3 - Pure fixture lifecycle planner.** `server/fixtures.ts` exports
      `planFixtures({ fixtures, tracked, now, auto, limit, maxTrackingMs })`, which returns the games to add, remove,
      open, exclude, re-admit, and expire. It takes no I/O and no clock reads.
      *Done when:* a new `tests/fixtures.test.ts` covers:
      - window bounds at exactly −12 h and +24 h, and one millisecond outside each;
      - opening at exactly start − 10 min and not before;
      - 12 finished games plus 1 due game, where the due game collects;
      - 12 collecting games plus 2 due games, where both are excluded in start order and the earliest is re-admitted
        when one collecting game finishes;
      - a collecting game outside the window being retained;
      - an unopened game postponed out of the window being removed;
      - expiry at the deadline but not for a game in its correction window;
      - a burst in flight blocking removal;
      - manual mode ignoring the window.
- [ ] **Step 4 - Contracts, status endpoints, and dynamic router.**
      - `shared/model.ts` gains `CollectionState`, `ScheduleStatus`, `ServiceStatus`, `GameListing.collection`, and
        the `StreamEnd` reason `expired`.
      - Add `GET /api/status` and `GET /healthz` (registered before Vite and static).
      - The router gains the games getter, `sync()`, the `broadcast` guard, the `status` event, and the
        excluded/expired windows.
      - In manual mode the membership stays fixed.

      *Done when:* in-process router cases in `tests/stream.test.ts` show:
      - `sync()` adding a game pushes `games` to open streams;
      - removal closes that game's streams and a reconnect gets 404 with the list;
      - `broadcast` for a removed game is a no-op;
      - the viewers and delivered maps return to their baseline size;
      - a `status` event on open and on change.

      A transport case shows that `/api/status` and `/healthz` cause no mock-upstream requests (add a request counter
      to `tests/support/mock-upstream.ts` if it has none), and that `/healthz` stays 200 after a mock 429.
- [ ] **Step 5 - Poller applies the lifecycle; `--auto` and `--max-tracking`.**
      - Reconcile each tick through `planFixtures`.
      - Create and remove `GameStore`s, and run deferred removal after the burst.
      - Do the cleanup listed in In scope §6.
      - Write the excluded, admitted, expired and removed log lines.
      - Freeze on halt.
      - Call `onGames`/`onStatus` callbacks, which `index.ts` wires to `sync()` and the status push.
      - Use lazy recorders in `--auto`, and the `auto` log file name.

      *Done when:* a new `tests/poller-auto.test.ts`, with a fake clock and fake fetchers, shows these cases:
      - addition at window entry, and activation at start − 10 min;
      - a collecting game kept after its start moves 3 days out, and after it passes now − 12 h with a large max
        tracking;
      - a game opening, and a finished game being removed, while every schedule read fails;
      - a restriction before the first successful read, giving no games, no game requests, and halted status;
      - removal of a game during a burst blocked on a held fetch, completed on the tick after the fetch is released,
        with no router error;
      - 50 add/remove cycles leaving every poller map, the stores, and the abort-signal listener count at baseline;
      - an expired game keeping its last valid data with `nextCheckAt` null.

      A new `tests/auto-transport.test.ts` against the spawned server, with `MOCK_SCHEDULE` set relative to now,
      shows:
      - `/api/games` listing only in-window fixtures with their collection state;
      - a stream on a discovered game getting a snapshot, then updates, then a fresh snapshot at a revision ≥ the last
        one after a reconnect;
      - the documented flags `--auto --no-log --no-record` creating no new file under `logs/` or the temporary
        `--record-dir`;
      - accepted and refused origins over HTTP;
      - `--auto` without `--live`, and with `--games`, exiting with their messages.
- [ ] **Step 6 - Page: status, empty states, removal.**
      - `src/feed.ts` returns `status`. It polls the list and status while there is no stream, applies `status`
        events, and handles the `expired` end.
      - `src/App.tsx` shows the alerts and panels from In scope §5.
      - `src/lib/strip.ts` gives tile text for `excluded` (`Not collected · limit 12`) and `expired`
        (`Stopped · no final`).

      *Done when:* `tests/strip.test.ts` covers the two new tile texts, and the existing `pick` tests cover the
      selected game leaving the list. Browser cases in `tests/browser.test.ts`, run with `--live --auto`, show:
      - a schedule with no fixtures in the window gives the no-games panel and no strip;
      - `MOCK_SCHEDULE=fail` gives the retrying alert;
      - `MOCK_SCHEDULE=429` gives the halted alert with no game;
      - the loading panel appears while a delayed schedule response is pending, if the mock can delay the schedule.

      Browser cases pass, or are reported as skipped when no browser is installed.
- [ ] **Step 7 - Docs and full run.** In the AGENTS.md Commands section, add the unattended command
      `npm start -- --live --auto --season E2026 --interval 10 --host 0.0.0.0 --public-origin https://<service>.onrender.com --no-log --no-record`,
      the one-game debug variant with `--games <code>` in place of `--auto`, and `/api/status` and `/healthz`.
      *Done when:* `npm run typecheck`, `npm run build`, and `npm test` pass, with browser tests passing or reported as
      skipped. A short local `npm start -- --live --auto --season E2026 --interval 10` shows the schedule read, the
      listed fixtures or the empty state, and `/api/status`. That run is reported as observed, without `--host 0.0.0.0`
      to avoid the Windows firewall prompt.

## Files / areas

- `server/options.ts` (new) - CLI and env parsing, precedence, validation
- `server/fixtures.ts` (new) - pure discovery and lifecycle planner
- `server/live.ts` - clock, schedule cache, fetch policy, reconciliation, lifecycle application, removal cleanup, halt
  record
- `server/schedule.ts` - `scheduleRetryDelay`, constants; `fetchSchedule` unchanged
- `server/index.ts` - wiring: options, host/port, listings and windows over current games, status and health routes,
  lazy recorders, log file name
- `server/routes/events.ts` - origin check, games getter, `sync()`, `broadcast` guard, `status` event, new windows
- `server/routes/games.ts` or a new `server/routes/status.ts` - `/api/status`, `/healthz`
- `shared/model.ts` - `CollectionState`, `ScheduleStatus`, `ServiceStatus`, `GameListing.collection`, `StreamEnd`
- `src/feed.ts`, `src/App.tsx`, `src/lib/strip.ts` - status, alerts, empty states, tile text
- Tests:
  - new: `tests/options.test.ts`, `tests/fixtures.test.ts`, `tests/poller-auto.test.ts`, `tests/auto-transport.test.ts`;
  - additions: `tests/poller-schedule.test.ts`, `tests/stream.test.ts`, `tests/strip.test.ts`, `tests/browser.test.ts`,
    `tests/support/mock-upstream.ts`.
- `AGENTS.md` - Commands

## Data / contracts

```ts
export type CollectionState = "scheduled" | "collecting" | "excluded" | "finished" | "expired";
export type ScheduleStatus = {
  state: "loading" | "ok" | "retrying"; // loading: no attempt finished yet; retrying: the last attempt failed
  fixtures: number | null; // entries in the cache, null before the first success
  lastAttemptAt: string | null;
  lastSuccessAt: string | null;
  nextAttemptAt: string | null; // null when no further read is planned (manual mode with every game opened, or halted)
  error: string | null;
};
export type ServiceStatus = {
  mode: "auto" | "manual" | "playback";
  schedule: ScheduleStatus | null; // null in playback
  collection: {
    state: "running" | "halted";
    halt: { httpStatus: 403 | 429; source: string; at: string } | null; // source: "schedule E2026" or "E2026:91 header"
    limit: number; // 12
    collecting: string[]; // game keys
    excluded: string[];
  };
  window: { from: string; to: string } | null; // auto only, ISO
  maxTrackingHours: number | null;
};
// GameListing gains `collection?: CollectionState` (absent in playback).
// StreamEnd gains `{ reason: "expired" }`.
```

- `GET /api/status` returns `ServiceStatus` with `Cache-Control: no-store`. `GET /healthz` returns `200 {"ok":true}`.
  Neither makes upstream calls.
- SSE events: `snapshot`, `update`, `games`, `ping`, and `end` as today, plus `status` (a `ServiceStatus`). A removed
  game's stream closes without `end`, and its reconnect gets the existing 404 `{ error: "Unknown game", games }`.
- `/api/games` stays an array of `GameListing`. `GameState`, `GameUpdate`, `SourceState` and the outcome semantics are
  unchanged.
- Log lines keep the `timestamp key …` form. New lines cover these transitions: added, excluded, admitted, expired,
  removed, schedule retry, and malformed origin.

## Testing

| Required coverage | Where |
|---|---|
| Window boundaries, polling activation | `fixtures.test.ts`, `poller-auto.test.ts` |
| Active games kept outside the window | `fixtures.test.ts`, `poller-auto.test.ts` |
| Completed fixtures not blocking due games; exclusion order and re-admission | `fixtures.test.ts` |
| Transitions on the cached schedule while reads fail | `poller-auto.test.ts` |
| Retry backoff; global restriction from schedule and live endpoints | `poller-schedule.test.ts` |
| Restriction before the first successful read | `poller-auto.test.ts`, browser |
| Dynamic add/remove; selected game removed | `stream.test.ts`, `pick` tests, `auto-transport.test.ts` |
| Removal during an in-flight burst | `poller-auto.test.ts` |
| Cleanup across repeated cycles | `poller-auto.test.ts`, `stream.test.ts` |
| Host/port precedence, origin validation | `options.test.ts`, origin unit tests, `auto-transport.test.ts` |
| No disk logs or recordings in the unattended command | `auto-transport.test.ts` |
| SSE snapshot, updates, reconnection | `auto-transport.test.ts`; existing `live-transport.test.ts` |
| Status and health without upstream calls | `stream.test.ts` / transport with the mock request counter |
| Page status states | browser (skipped without Chrome/Edge/Chromium, and reported so) |

- Time-dependent tests use the injected clock. Real waits stay within a few 250 ms loop ticks, never minutes or hours.
- Existing tests stay and must pass. Browser tests need `npm run build` first.
- Not covered here: a real Render run. That is feature 28's smoke test and the first hosted game night.

## Notes for the AI

- Manual local mode must behave as today apart from the schedule retry policy, which is called out in In scope §3:
  - the same bind, port default, origin set, and log file name;
  - recorders created at startup;
  - no max tracking;
  - the same refresh condition.
- `server/live.ts` and `server/index.ts` use the formatted multi-line style. `server/state.ts` and
  `server/recorder.ts` are dense; do not reformat untouched files.
- Binding `0.0.0.0` on Windows can raise a Windows Defender Firewall prompt. Tests and the local check stay on
  `127.0.0.1`. Host precedence is proved through `parseOptions`, not by binding.
- Removal safety needs both guards: deferring removal until the burst settles, and the `broadcast` no-op for unlisted
  games.
- Reconciliation runs every tick, so keep it linear in the cached fixtures (about 380) and do no allocation-heavy work
  when nothing changes. Emit `onGames`/`onStatus` only on real changes.
- `--interval` still defaults to 30 s. The documented command uses 10 s, the cadence proven on 2026-10-30.

## Open questions

None block implementation. These defaults are recorded and can be changed during review:

- The default maximum tracking time is 6 h after the scheduled start in `--auto`, and off in manual mode unless
  `--max-tracking` is passed.
- Exactly one public origin. If the Render URL and a Cloudflare domain must both work during the move, feature 28 can
  widen it to a list.
- Resolved 2026-11-10: for now the live service stays a separate app from the main JMP repository. Milestones 2 and 3
  are planned here, and main-app integration (milestone 4) consumes this service.
