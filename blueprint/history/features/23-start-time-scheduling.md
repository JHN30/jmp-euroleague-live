# Feature: Start-time scheduling

**From build-plan:** feature 23
**Build attempt:** 1
**Status:** verified
**Branch:** feature/start-time-scheduling
**Archive:** blueprint/history/features/23-start-time-scheduling.md

## Goal

Stop polling games that have not started. Read the season schedule once from the v2 games endpoint, then poll each
configured game only from 10 minutes before its UTC start until 10 minutes after it is final (the final window already
exists). Games that are not open yet show "starts at" in the page instead of "Awaiting feed". A six-game evening then
polls each game only when it is due, not all six from the first tip-off.

## In scope

- `server/schedule.ts`: one request to `https://api-live.euroleague.net/v2/competitions/E/seasons/<season>/games`,
  parsed into `gameCode -> start` (UTC ms). Same 10 s timeout, `Cache-Control: no-cache` headers and abort signal as the
  game endpoints.
- The Poller skips a game until `start - 10 min`. The game then polls exactly as today, including the final window.
  A game that has begun polling is never gated again.
- Fallback that never blocks a live test: if the schedule cannot be read (network, HTTP other than 403/429, bad JSON,
  no usable `data`), or a configured game is not in it, that game opens immediately, as before this feature.
- 403 or 429 from the schedule request is an access restriction: all polling stops for every game, the same state,
  log line and page banner as a game-endpoint 403/429, no automatic retry.
- Refresh: while any configured game has not opened, re-read the schedule at most once per hour, inside the Poller's
  sequential loop, so a moved start time is followed. A failed refresh keeps the times already known. Once every game
  has opened there are no further schedule requests.
- `GameState.schedule?: {start, opensAt}` (ISO strings) and `GameListing.schedule?` so the page can show the start
  time. Live updates carry it (feature 22 change updates). A schedule change bumps `revision`.
- Source health `nextCheckAt` for every endpoint of an unopened game is its `opensAt`, so the Next check column shows
  when polling begins.
- Page: the scoreboard shows "Starts <weekday day month, HH:MM zone>" in the viewer's local time while the phase is
  `waiting` or `pregame`, plus "Polling opens HH:MM:SS" until that time passes. The game selector shows the start time
  next to the key for such games.
- Terminal: one log line for the schedule request (HTTP status, duration, game count or error), one line per
  configured game with its start and open time or why it opens immediately, and a line when each game opens.
  The schedule request counts in the RESOURCES upstream request total.
- README: the upstream statement and the polling description mention the schedule request.

## Out of scope

- Any other v2/v3 endpoint, schedule browsing, team or round data from the schedule, or discovering game codes
  (game codes stay supplied manually).
- A `--schedule` flag, a configurable lead time or refresh interval, a disk cache of the schedule.
- Stopping a game early or late beyond today's 10-minute final window; postponed or cancelled game handling beyond
  "its start time moved" (a never-played game that has opened keeps backing off as it does today).
- Playback and `--replay` modes (no schedule request, no `schedule` field).
- Concurrent polling and the 5 s target (feature 19).

## Build loop

`workflow.stepReview` is `feature` and `checkpointCommits` is `disabled`: implement all steps in order, verify each
step's Done when, then present one review packet at the end. No step checkpoint commits. `/complete` makes the final
commit.

## Build steps

- [x] 1. **Contract and state.** In `shared/model.ts` add `GameSchedule = {start: string; opensAt: string}`,
  optional `schedule` on `GameState`, `GameListing` and `GameUpdate`. Add `GameStore.setSchedule(schedule)` that stores
  it and increments `revision` only when it changed. Carry it in `diffState` (`server/changes.ts`) and `applyUpdate`
  (`src/lib/changes.ts`). Put `schedule` in the `listings()` mapping in `server/index.ts`.
  Done when: unit tests (extend `tests/changes.test.ts`) show a schedule change yields an update with only
  `schedule` and the new revision, applying it rebuilds a state equal to the server state, an unchanged schedule
  yields no update, and `npm run typecheck` is clean.
- [x] 2. **Schedule reader.** Add `server/schedule.ts` (formatted style per coding standards): exports
  `OPEN_BEFORE_MS = 10 * 60_000`, `SCHEDULE_REFRESH_MS = 60 * 60_000`, and
  `fetchSchedule(season, fetcher = fetch, signal?)` returning `{ok: true, starts: Map<number, number>, durationMs}`
  or `{ok: false, httpStatus, error, durationMs}`. The map key is the numeric `gameCode`, the value the parsed
  `utcDate` in ms. Entries with a non-integer `gameCode` or an unparsable `utcDate` are skipped; a body whose `data`
  is not an array, or that yields no entries, is a failure. First, make one real request with curl and confirm the
  fields in the project overview ("Schedule" section) and that all games come back in one response with no paging;
  if the response is paged, stop and ask. Do not save the body.
  Done when: `tests/schedule.test.ts` with an injected fetcher covers a valid body, skipped bad entries, an HTTP 503,
  a 429 and a 403 (reported with their status), invalid JSON, `data` missing, and the correct URL for season `E2026`;
  typecheck is clean.
- [x] 3. **Poller gating.** Reformat `server/live.ts` to the formatted style (no behavior change; run
  `tests/pipeline.test.ts` and `tests/live-transport.test.ts` first and after) and then change `Poller`:
  `schedule` map, `opened` set, a schedule read at the start of `run()` and again at most hourly while any game is
  unopened (`scheduleDue`), `store.setSchedule` for each scheduled game, and `nextCheckAt = opensAt` on its seven
  sources while gated. Match configured game strings to schedule codes with `Number(game)`. Extract the "stop all
  polling" block that now exists inline so a game-endpoint and a schedule 403/429 share it. A game whose `opensAt` is
  past, missing from the schedule, or whose schedule read failed opens immediately. Log the lines listed under In
  scope through the existing `log` callback; the schedule request also goes to the `observe`-style callback used for
  the RESOURCES count (add a `scheduleObserved?(bytes)` callback rather than reusing the game one).
  Done when: a Poller unit test with a fake fetcher and stores checks: a game with `opensAt` in the future makes no
  game requests and has `nextCheckAt = opensAt`; a game with `opensAt` passed polls; a game missing from the schedule
  polls; a failed schedule read polls every game; a 429 on the schedule halts every game without any game request; a
  refresh moves a not-yet-open game's start; an opened game ignores a later refresh. Existing pipeline and
  live-transport tests still pass.
- [x] 4. **Server wiring, mock and transport tests.** In `server/index.ts` hand the Poller the season and the extra
  callback (count the schedule request in `monitor.countRequest`). Extend `tests/support/mock-upstream.ts` to answer
  `api-live.euroleague.net/v2/competitions/E/seasons/*/games`: env `MOCK_SCHEDULE` is `fail` (503), `429`, or a JSON
  map `{"48": 603}` of game code to seconds from the request until the start (the response also contains a couple of
  entries with bad dates and other codes); unset answers 503, so every existing test keeps today's immediate polling.
  Update the RESOURCES test sum in `tests/live-transport.test.ts` to include the schedule request. Add transport tests:
  (a) start in 1,500 s: no game request is logged for 4 s, the watch snapshot has `schedule` with
  `opensAt = start - 600 s` and every `nextCheckAt` equal to it, the `games` list carries the schedule;
  (b) start in 603 s: no request for the first 2 s, then Header is fetched within 8 s and the open line is logged,
  and a viewer receives the opening as updates; (c) game not in the map and `fail` poll immediately and print the
  fallback line; (d) `429` stops everything with the ACCESS RESTRICTED line and zero game requests.
  Done when: `npm test` passes (after `npm run build`); the transport tests start the real server process and show the
  schedule line, start times and fallback lines. (No manual start against the real upstream was run.)
- [x] 5. **Page.** `src/lib/format.ts`: a pure `startLabel(schedule, now)` returning the "Starts ..." text in the
  viewer's local time and, while `now < opensAt`, the "Polling opens HH:MM:SS" text. `Scoreboard.tsx`: show it
  (`data-testid="starts-at"`) in place of the bare "Awaiting feed" status text while the phase is `waiting` or
  `pregame` and a schedule exists, and replace the footer's "Waiting for the live feed to initialize" with the
  opens-at text before opening. `App.tsx`: selector options show `<key> · starts ...` for listings in those phases
  with a schedule. `SourceHealthTab.tsx`: one sentence in the help text that games with a known start are not polled
  until 10 minutes before it. Unopened games read as scheduled, not as a fault: no error or warning styling.
  Done when: format unit tests (`tests/format.test.ts`) cover before opening, after opening and before the start,
  after the start with no data, a past start, and a missing schedule (renders nothing extra); typecheck and
  `npm run build` pass; playback and `--replay` pages are unchanged (no schedule text).
- [x] 6. **Browser check and docs.** Add one headless browser test (`tests/browser.test.ts`, skips without Chrome):
  a live server whose mock schedule starts game 48 in 1,500 s shows "Starts" in `starts-at`, the Source health Next
  check equal to the opening time, and no game request in the server output after 4 s; no page exceptions.
  Update the README upstream sentence (line 3) and the scheduler description (`server/live.ts` line in the file
  list and the polling section) and the "Automatic schedule discovery" later-work sentence; add the scheduling
  behavior to the Commands comments in `AGENTS.md` only if the commands themselves changed (they do not).
  Done when: `npm run build && npm test` passes including the new browser test (or reports it skipped), and the
  README matches the behavior.

## Files / areas

- New: `server/schedule.ts`, `tests/schedule.test.ts`
- Changed: `shared/model.ts`, `server/state.ts`, `server/changes.ts`, `server/live.ts` (reformatted), `server/index.ts`,
  `src/lib/changes.ts`, `src/lib/format.ts`, `src/components/Scoreboard.tsx`, `src/components/SourceHealthTab.tsx`,
  `src/App.tsx`, `README.md`
- Tests: `tests/changes.test.ts`, `tests/format.test.ts`, `tests/pipeline.test.ts` or a new Poller test file,
  `tests/live-transport.test.ts`, `tests/browser.test.ts`, `tests/support/mock-upstream.ts`

## Data / contracts

- Upstream (read-only, observed not published): `GET https://api-live.euroleague.net/v2/competitions/E/seasons/<season>/games`
  returns `data[]`; used fields are `gameCode` (number) and `utcDate` (ISO UTC). Everything else is ignored.
  Competition is always `E` (EuroLeague); the season comes from `--season`, already validated as `E\d{4}`.
- `GameSchedule = {start: string; opensAt: string}`; both ISO UTC, `opensAt = start - OPEN_BEFORE_MS`.
- `GameState.schedule?`, `GameListing.schedule?`: absent when the game has no known start (fallback, replay,
  playback). `GameUpdate.schedule?` is present only when it changed.
- `fetchSchedule` result: `{ok: true, starts: Map<number, number>, durationMs}` or
  `{ok: false, httpStatus, error, durationMs}` (`httpStatus` is the response status, 0 when no response arrived; a `bytes` field carries the body size).
- Log lines (new, terminal and `logs/`): `<ISO> schedule <season> HTTP <n> <ms>ms <count> games` or
  `... unavailable: <error>; games poll immediately`; `<ISO> <key> starts <ISO>, polling opens <ISO>` or
  `<ISO> <key> not in schedule: polling now`; `<ISO> <key> polling opens`. These must not match the existing
  fetch-line pattern used by the tests, so the fetch log format stays unchanged.

## Testing

- `npm run typecheck`, `npm run build`, then `npm test` (includes the headless browser tests when Chrome is present).
- Unit: schedule parsing, Poller gating with a fake fetcher, state diff/apply, start-label formatting.
- Transport: the real server process with the mock upstream, start times controlled by `MOCK_SCHEDULE`.
- Not covered and not claimed: the real v2 endpoint under load, real postponed games, a real staggered evening.
  The real endpoint is read once by hand in step 2 to confirm field names; a live test on game day is the next
  evidence, as in the live test plan.

## Notes for the AI

- Prefer the smallest change in `Poller.run()`; do not add timers or a second scheduler. The schedule request runs in
  the same sequential loop, so it respects the single-scheduler rule and the global stop.
- Choices made without a product answer (reversible): hourly refresh while any game is unopened; schedule 403/429
  halts everything like any other upstream restriction; unreadable schedule means poll immediately rather than wait.
  Mention these in the review handoff.
- Match schedule codes with `Number(game)`, since `--games` accepts 1 to 4 digits including leading zeros.
- Times shown in the page are the viewer's local time with the zone name; the schedule's arena-local fields are not
  used. Never render anything from the schedule response other than the parsed numbers.
- Use the formatted style in new and substantially changed files; do not reformat other dense files.
- Do not start the dev server for planning; during implementation use the mock-backed tests, not real games, except
  the single schedule read in step 2.


<!-- blueprint:completion {"schemaVersion":2,"specBytes":13977,"specSha256":"aedaf52e49e9f2d4f942baff83d286e8142a1dfe8962885cd08388e4f9d35579","branch":"refs/heads/feature/start-time-scheduling","head":"9b36a50f9aff1a9b020e33db0f46675b1ec2b948","baseRef":"refs/heads/main","baseCommit":"9b36a50f9aff1a9b020e33db0f46675b1ec2b948","sourceTree":"06d8a7fcc80dbdd5c10cf5d45dcbb4241ec20fce","landing":"local-merge","absentOptional":[]} -->
