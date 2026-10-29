# Fix: Replace Socket.IO with SSE and remove the replay mode

**Type:** Fix
**Status:** verified
**Fixes:** F-03
**Branch:** fix/replace-socket-io-with-sse-and-remove-the-replay-mode

## The problem

- **Transport.** Live delivery uses Socket.IO, a two-way channel, but the traffic is one-way. The browser only sends
  `watch` (pick a game) and `replay-control`. Everything else is the server pushing `snapshot`, `update`, and
  `games`. Server-Sent Events (SSE) fit that shape, are native to the browser (`EventSource`), reconnect on their own,
  and remove two dependencies (`socket.io`, `socket.io-client`).
- **Replay mode.** `--replay` (game 48 pushed over Socket.IO with shared controls) was a stand-in for live games while
  none were on. It is no longer used. It is the only reason the browser sends commands, and it keeps a `"replay"` game
  mode, a `GameState.replay` field, and a 250 ms server tick alive.
- **Kept.** Finished-game playback (the default `npm run dev`) stays for debugging. It never used a socket: the
  browser downloads a timeline from `/api/games/:season/:game/timeline` and plays it locally.

## The fix

### Server: one event stream per watched game

- New Express route `GET /api/games/:season/:game/events` in `server/routes/events.ts`, next to `routes/games.ts`
  (production uses `routes/`).
  - Invalid season or game: `400` JSON. A game the server does not push (unknown, or a playback game): `404` JSON
    with the current game list, so the page can switch, as the `watch` ack did.
  - A foreign `Origin` header: `403`, the same localhost rule Socket.IO's `allowRequest` applied.
  - Otherwise `200` with `Content-Type: text/event-stream` and `Cache-Control: no-store`, then:
    - `snapshot` with the full `GameState`, once on open. Every reconnect starts again from this snapshot.
    - `update` with a `GameUpdate`, using the same per-game `delivered` diff as today (`diffState`). Nothing is sent
      when nothing changed.
    - `games` with the `GameListing[]` to every open stream when the list differs from the last one sent.
    - `ping` every 20 s. `EventSource` does not expose SSE comments to the page, so this is a named event; it lets
      the page detect a silent connection, the job Socket.IO's ping did.
  - Each `data:` line is one `JSON.stringify` (single line, no embedded newlines).
- `server/index.ts` keeps the poller's `broadcast(store)` callback; it now writes to the open streams of that game.
- Log lines replace the socket ones, through `log()`: stream opened (id, game, revision, viewers of that game),
  closed (viewers left), and rejected (unknown game or origin). The `RESOURCES` line counts open streams where it
  counted sockets.
- Shutdown ends every open stream before `server.close()`; an open response would otherwise keep the server from
  closing.
- Remove the Socket.IO server, the `maxHttpBufferSize` and `allowRequest` setup, the `watch` and `replay-control`
  handlers, and both packages from `package.json`.

### Remove the replay mode

- Remove `--replay` from the CLI flags, the `REPLAY` mode, the `Replay` class, the `resend` helper, and the replay
  tick timer. `npm run dev -- --replay` now fails as an unknown argument.
- `server/replay.ts` keeps `loadRecording`, `loadRecordings`, and `gameMoments` (playback and tests use them) and is
  renamed `server/recordings.ts`, since nothing in it replays any more.
- `GameMode` becomes `'live' | 'playback'`. `GameStore` takes a `GameMode`; `server/timeline.ts` and tests that build
  a store from a recording pass `'playback'`.
- Remove `GameState.replay` and `GameUpdate.replay`, and their handling in `server/changes.ts` and
  `src/lib/changes.ts`. Playback keeps its clock in `usePlayback`, as it already does.
- `ReplayLab` drops its `shared` and `ready` props and the "shared playback" text; it is playback-only.
- Remove the `"replay"` branch in `SourceHealthTab` feed notes and the "Recorded replay" label in `PageHeading`.

### Client: `EventSource` instead of the socket

- `src/socket.ts` becomes `src/feed.ts`, still exporting `useGameFeed` with the same return shape minus `control`.
- While a pushed game is selected, one `EventSource` is open for it. Switching games closes it and opens the new one.
  No stream is open in playback.
- `connected` follows `open` and `error` (the header's Connected / Reconnecting indicator).
- Recovery, same behavior as today:
  - An `update` that does not apply (`applyUpdate` returns null) closes the stream and reopens it for a fresh
    snapshot.
  - Tab resume (`visibilitychange`, `pageshow`, `online`) reopens the stream.
  - 60 s without any event, `ping` included, reopens the stream.
  - A `404` on open (the game is no longer offered, for example after a restart with other `--games`) fetches
    `/api/games` and switches to the server's current list without a reload. `EventSource` cannot read the status,
    so on `error` while closed the page refetches the list.
- Every listener, timer, and stream is opened and closed symmetrically (StrictMode).

### Must not break

- The browser never calls EuroLeague; polling volume still does not depend on viewer count.
- Live updates stay deltas after one snapshot, with revision checks.
- Playback: same download, same controls, no stream opened.
- Dev mode: the `/events` route sits before the Vite middleware, and Vite HMR keeps its own socket.

### Not doing

- No `Last-Event-ID` resume: a reconnect gets a full snapshot, as today, and that snapshot is the complete state.
- No compression and no HTTP/2 in the demo.
- **Many tabs.** Over plain HTTP/1.1, browsers keep about 6 connections open per site, so on localhost more than about
  5 live tabs in one browser would stall. This is accepted.
  - One tab follows every configured game through the game strip over a single stream.
  - Production serves over HTTPS, where HTTP/2 lifts the limit.
  - Revisit (for example with one stream shared across tabs) only if many-tab viewing turns out to matter.

## Build steps

- [x] **1. Server stream.**
  - Add `server/routes/events.ts` and wire it into `server/index.ts` in place of Socket.IO.
  - Remove the replay mode server-side (flag, `Replay`, timer, `replay-control`), rename `server/replay.ts` to
    `server/recordings.ts`, narrow `GameMode`, and drop `replay` from `GameState` and `GameUpdate`.
  - Add `tests/support/events.ts`, a small `fetch`-based SSE reader (Node 22 has no stable `EventSource`).
  - Move `tests/live-transport.test.ts` and `tests/transport.test.ts` to it. Cover in live mode with mocked upstream:
    - snapshot on open, then updates that apply in order
    - `ping`
    - `games` on change
    - `404` for an unknown game and for a playback game
    - `403` for a foreign origin
    - the new log lines
    - streams end on shutdown

  **Done when** `npm run typecheck` is clean and the transport tests pass against the new endpoint.

- [x] **2. Client feed.**
  - Replace `src/socket.ts` with `src/feed.ts` on `EventSource`, with the recovery rules above.
  - Make `ReplayLab` playback-only and remove the remaining replay UI branches.
  - Remove `socket.io` and `socket.io-client`.
  - Update `tests/browser.test.ts`:
    - the playback test asserts no `/events` request instead of no `/socket.io`
    - the live and restart tests pass on the new feed
  - Change tests that build `GameStore(..., 'replay')` to `'playback'`, and update imports of `server/replay.ts`.

  **Done when** `npm run build && npm test` passes, and nothing in the source or tests mentions `socket.io` or the
  `replay` mode.

- [x] **3. Docs.**
  - Update:
    - `AGENTS.md` commands (drop the `--replay` line)
    - `README.md`
    - `blueprint/context/coding-standards.md` (Socket.IO structure, React, error handling, and testing rules)
    - `blueprint/context/project-overview.md` (constraints, items 1, 4, 22, the delivery split, the data model, the
      tech stack)
    - the transport and replay lines in `blueprint/project-plan.md` (lines 37, 38, 86, 116)
  - The build plan is not changed; feature 1 stays in history.

  **Done when** no doc describes Socket.IO or `--replay` as current behavior.

### Revision after review (requested 2026-10-29)

A stream exists only while its game is polled: from 10 minutes before the start until 10 minutes after the final,
the same window the poller already uses. Outside it, the page shows the game's basic facts and holds no connection.

- [x] **4. Stream window.**
  - The events router learns each game's window from the poller:
    - `before`: polling has not opened, and the schedule's `opensAt` is in the future
    - `open`
    - `finished`: final for the 10-minute correction window, polling finished
  - **Outside the window,** opening a stream sends the `snapshot` and then `end` (`{ reason: "not-open", opensAt }`
    or `{ reason: "final" }`), and closes the response.
  - **When a game finishes,** the push that marks it finished is followed by `end` to every open stream of that game,
    and each stream closes.
  - Logged as `stream <id> ended <game> (<reason>)`.
  - **Client.** On `end` the page closes its `EventSource`; otherwise `EventSource` would reconnect on its own.
    - It keeps the last state and does not reopen on resume or stall.
    - For `not-open`, it reopens by itself at `opensAt`.
    - The header shows "Final · feed closed" or "Opens <time>" instead of "Reconnecting…".
  - A 403/429 halt is unchanged: streams stay open and show the stop.
  - Tests:
    - In-process router tests with controlled windows:
      - before: snapshot, then end with `opensAt`, then the stream closes
      - finished on open
      - finishing while a stream is open ends that stream
    - The 25-minutes-away live test expects the `not-open` end.
    - A browser check that a not-open game shows "Opens …" and holds no stream.

  **Done when** the tests pass and a viewer outside the window holds no open stream.

- [x] **5. Pre-game basic facts from the schedule.**
  - The season schedule the server already reads once, then hourly, carries the same record as the v2 single-game
    endpoint `/v2/competitions/E/seasons/E2026/games/<code>` (checked on game 81).
  - So, with no new endpoint and no extra request, `GameSchedule` also keeps:
    - team names (`local/road.club.name`)
    - the round (`round`)
    - the venue name (`venue.name`)
  - Production may call the single-game endpoint instead.
  - Before Header has data, the Scoreboard shows the schedule's TV codes and team names, "Round N", and the venue
    next to the start time.
  - Tests:
    - schedule parsing for the new fields, kept only when present
    - the mocked schedule carries them
    - the browser not-open check reads the team names and venue

  **Done when** a game that has not opened shows teams, round, venue, and start without any game endpoint data.

- [x] **6. Review findings F-01 and F-02.**
  - **F-01:** each SSE frame is built once per event and written to every stream; the game list reuses its
    serialized string.
  - **F-02:** the unreachable snapshot fallback in `broadcast` is removed, so a push is always an `update`.
  - The existing transport tests cover both.

  **Done when** `npm run build && npm test` passes, and F-01 and F-02 are marked `fixed`.

- [x] **7. Game strip keeps following every game outside the window (F-03).**
  - **Server.** Every stream sends the current game list as a `games` event right after its snapshot, before any
    `end`, so the list is current when a stream opens.
  - **Client.** While its stream is ended (`not-open` or `final`), the page re-reads `/api/games` every 30 s and on
    tab resume, and follows the list as `games` events do.
    - This is one plain request per tab and holds no connection.
    - It stops when a stream opens again or the game changes.
  - Tests:
    - The router tests expect `games` after the snapshot.
    - A two-game browser test:
      - game 48 waits for its opening while game 49 is polled
      - the page opens on 48 and holds no stream
      - game 49's tile still updates without a reload

  **Done when** the tests pass and a page on a game outside its window keeps the strip current.

## Notes from the build

- **Open snapshot is the last pushed state.** The poller pushes one update per burst, but the store's revision moves on
  every response. A stream opened mid-burst would get a revision that no update builds on, fail its first update, and
  reopen. The Socket.IO version had the same race. The stream therefore opens with the last state pushed for that
  game, not the store's current state.
- **Recovery after an HTTP error.** When `EventSource` closes for good (an HTTP error), the page refetches
  `/api/games`. If the game is gone, it switches to the server's list. If the game is still offered, it retries after
  5 s.
- **Tests.**
  - `server/replay.ts`'s `Replay` class was also how tests built "the game at a moment"; they now apply the
    recording's events directly.
  - The shared-replay-only tests were dropped: the replay opening moment and `--replay` with `--live`.
  - `tests/http.test.ts` keeps its `--live` case.
  - The browser resume check counts `stream ... opened` lines instead of `watching`.
- **Shutdown test on Windows.** `stop()` kills the process abruptly on Windows. The shutdown test therefore only proves
  that the stream ends; the graceful `events.close()` path is exercised only on POSIX.
- **Flaky test.** `tests/live-transport.test.ts` "records observations.csv" failed once in a parallel run and passed
  alone and in every later run. Its wait loop gives up at 12 s, and it needs about 12.7 s. It does not open a stream.

- **Revision (steps 4 to 6).**
  - **Streams opened at startup.** Opening a stream before the schedule has been read counts as `open`. So any push
    that leaves the window ends the game's open streams: the finish, and also a schedule read that puts the opening
    ahead.
  - **Long waits.** The page caps its wait for the opening at one hour and then asks again. A game weeks away would
    otherwise overflow `setTimeout`, and asking again also follows a moved start.
  - **Pre-game facts in tests.** The mocked schedule adds names, round, and venue, but no club codes, so the recorded
    game keeps its own teams once Header arrives.
  - **Checks.** `npm run build && npm test` passes 212 of 212, including the four new router tests in
    `tests/stream.test.ts`.
- **Step 7 (F-03).**
  - The new two-game browser test fails when the 30 s list refresh is disabled, and passes with it, in about 50 s.
  - `npm run build && npm test` passes 213 of 213.

## Verify

- `npm run build && npm test`.
- `npm run dev` plays game 48 as before. DevTools Network shows the timeline download and no `/events` request.
- `npm run dev -- --replay` stops with an unknown-argument error.
- `npm run dev -- --live --season E2026 --games <today's game> --interval 10`:
  - DevTools shows one `events` request of type `eventsource`, with `snapshot` and then `update` messages.
  - The header reads "Connected · updated Ns ago".
  - The terminal logs stream opened and closed lines.
  - Switching games closes one stream and opens another.
  - Stopping the server shows "Reconnecting…", and the page recovers on restart without a reload.


<!-- blueprint:completion {"schemaVersion":2,"specBytes":15560,"specSha256":"c80d39be90fc4764c972b5be4c5130e6c3fc2cdbce8b567d235f153da930566d","branch":"refs/heads/fix/replace-socket-io-with-sse-and-remove-the-replay-mode","head":"f3baf698394f918e8e5760920f861652a1f68a1e","baseRef":"refs/heads/main","baseCommit":"98330af0706329abab6c47f85a0feab254b7448c","sourceTree":"f70e67be22cbbd431a56308961cd639858886f8b","landing":"local-merge","absentOptional":[]} -->

## Findings

### replace-socket-io-with-sse-and-remove-the-replay-mode/F-01 [P3] closed - Event stream serializes every payload once per viewer

**File:** server/routes/events.ts:9
**Found:** 2026-10-29 by /audit (scope: current; lens: performance, quality; independent review)
**Why it matters:** `send()` calls `JSON.stringify(data)` for each response, so `broadcast` re-serializes the same
`GameUpdate` for every open stream of a game (line 63), and the `games` list is stringified at line 64, parsed back at
line 67, then stringified again per stream at line 68. Socket.IO's room emit encoded once. With the handful of local
viewers this demo targets the cost is small, but it grows linearly with viewers on the hot path and the parse and
restringify round trip is pure overhead.
**Suggested fix:** Build the SSE frame string once per event (for example a `frame(event, json)` helper) and write that
string to each response; for `games`, write the already-serialized `now` instead of `JSON.parse(now)`. Requirement lost:
None.
**Resolution:** Fixed in /implement step 6: `frame(event, json)` builds each SSE frame once per event and writes the same
string to every stream; the game list writes its serialized `now` without a parse round trip.
Closed 2026-10-29 by independent review of d9c0c52: `server/routes/events.ts:13` defines `frame()`, `broadcast` builds the
`update` frame once (line 90) and the `games` frame once from `now` (line 95) and writes each to every stream; the ping
frame is a constant (line 14). No parse round trip remains and the repair introduced no new defect.

### replace-socket-io-with-sse-and-remove-the-replay-mode/F-02 [P3] closed - broadcast keeps an unreachable snapshot fallback

**File:** server/routes/events.ts:59
**Found:** 2026-10-29 by /audit (scope: current; lens: quality; independent review)
**Why it matters:** `delivered` is seeded from the same `stores` array the `Poller` broadcasts, so `previous` is always
defined. The `previous ? ... : null` guard, the `previous && !update` condition, and the `update ? "update" : "snapshot"`
choice at line 63 never take the snapshot path. The dead branch suggests a second delivery mode that does not exist and
blurs the spec's "snapshot once on open" contract for readers.
**Suggested fix:** Treat `previous` as always present (`delivered.get(key)!`), return when `diffState` yields null, and
always send `update`. Requirement lost: None.
**Resolution:** Fixed in /implement step 6: `broadcast` reads the delivered state as always present, returns nothing
when `diffState` is null, and always sends `update`.
Closed 2026-10-29 by independent review of d9c0c52: `server/routes/events.ts:84-98` reads `delivered.get(key)!` (seeded
from the same `stores` the Poller pushes, line 31), sends only `update`, and skips the push when `diffState` is null. The
window check that follows (lines 100-105) runs regardless, which is the intended step 4 behavior, not a remnant.

### replace-socket-io-with-sse-and-remove-the-replay-mode/F-03 [P1] closed - A page on a game outside its window stops following the game strip

**File:** src/feed.ts:78
**Found:** 2026-10-29 by /audit (scope: current; lens: quality, tests; independent review)
**Why it matters:** The game list only reaches the page through `games` frames on its one open stream
(`server/routes/events.ts:96` writes them to `open()` streams only), and a stream opened later never gets the current
list (line 68 sends only `snapshot`). Since step 4, `onEnd` closes the page's only stream whenever the selected game is
`not-open` or `final`, and nothing else refreshes `/api/games` (the only other fetches are the initial load and the
HTTP-error path, `src/feed.ts:32` and `:97`). So while the selected game is outside its window, every other tile in
`GameStrip` keeps its last score, status, and LIVE badge with no stale indication. Reachable in a normal multi-game
evening: the page defaults to the first configured game (`pick`, `src/lib/format.ts:47`), which can be not open yet, or
finishes first and ends its stream while later games are live. This breaks the spec and docs contract that "one tab
follows every configured game through the game strip over a single stream" (spec "Not doing", README, project overview
item 22 delivery split), which the many-tab limitation relies on, and is a regression from Socket.IO, where
`io.emit("games")` reached every connected page whatever game it watched. No test covers a multi-game strip while the
selected game is outside its window.
**Suggested fix:** Smallest repair keeping "no stream outside the window": while `ended` is set, refetch `/api/games` on
a modest interval (for example the poll interval or 15 s) and on tab resume, cleared in the effect cleanup; also write the
current `listed` string as a `games` frame right after the open `snapshot` so any reopened stream starts with a fresh list.
Add a test (router or browser) with two games where one is outside its window and the other's listing changes.
Alternatively, the user may decide that a page outside the window keeps its stream open for the list only, or accept the
frozen strip and correct the spec and docs wording. Requirement lost: None for the suggested fix.
**Resolution:** Fixed in /implement step 7: every stream writes the current list as a `games` frame right after its
snapshot, and while its stream is ended the page re-reads `/api/games` every 30 s and on tab resume (cleared when a
stream opens, the game changes, or the effect cleans up). New browser test: game 48 waits for its opening, game 49 is
polled, the page on 48 holds no stream and game 49's tile still updates; it fails with the refresh disabled.
Closed 2026-10-29 by independent review of f3baf69: `server/routes/events.ts:70` writes the current list as a `games`
frame after every snapshot, before any `end`. In `src/feed.ts`, `onEnd` (lines 89-99) starts a 30 s `refresh` interval
that is cleared in `connect()` (line 124) and in the effect cleanup (line 159). `resume` (line 144) refreshes the list
instead of reopening while the stream is ended. `refresh` keeps the selected game through the functional `pick` updater
and ignores late results after cleanup (`active`). The stall check cannot reopen a closed source. The two-game browser
test in `tests/browser.test.ts` covers the path, and it passed in the full suite. The repair introduced no new defect.

## Independent review

**Status:** passed
**Target commit:** f3baf698394f918e8e5760920f861652a1f68a1e
**Base commit:** 98330af0706329abab6c47f85a0feab254b7448c
**Base ref:** main
**Spec hash:** c80d39be90fc4764c972b5be4c5130e6c3fc2cdbce8b567d235f153da930566d
**Prepared by:** claude
**Builder model:** claude-opus-5-5
**Requested reviewer:** claude
**Requested model:** runtime default (exact model not known until reviewer starts)
**Requested execution:** automatic
**Requested at:** 2026-10-29T15:39:59Z
**Workflow:** regular
**Check required:** no
**Reviewer adapter:** claude
**Reviewer model:** claude-opus-5-5
**Reviewer context:** fresh subagent
**Actual execution:** automatic
**Reviewed at:** 2026-10-29T15:50:00Z
**Scope:** current
**Lenses:** quality, security, performance, tests
**Verdict:** passed
**Check result:** not-required

### Handoff

Review the active spec and the complete `98330af0706329abab6c47f85a0feab254b7448c..f3baf698394f918e8e5760920f861652a1f68a1e` delta in a fresh
session or isolated subagent without the builder conversation. Run all Audit lenses from scratch.
Run Check when required above. Do not edit product code, accept findings, or
reuse the existing findings as the review scope.

### Commands

- `git rev-parse HEAD`, `git merge-base main HEAD`, `sha256sum blueprint/context/current-feature.md`, `git status --porcelain`: pass (all match the request; only review.md and findings.md differ)
- `npm run typecheck`: pass
- `npm run build`: pass
- `npm test`: fail in the full run (212 of 213); the one failure is `tests/live-transport.test.ts` "live mode records observations.csv and changed raw snapshots" (9 snapshots vs 8 expected), a test the delta does not change and that opens no stream
- `node --import tsx --test --test-name-pattern="records observations.csv" tests/live-transport.test.ts`: pass (1 of 1) when run alone

### Evidence

- Reviewed the complete 98330af..f3baf69 delta (54 files) against spec steps 1 to 7, focusing on `server/routes/events.ts`, `server/index.ts`, `server/live.ts`, `server/schedule.ts`, `server/state.ts`, `src/feed.ts`, `src/App.tsx`, `src/components/Header.tsx`, `src/components/Scoreboard.tsx`, `shared/model.ts`, and the changed tests.
- Server: 400 for an invalid key, a 403 origin check that matches the old `allowRequest`, and 404 with the list. Each stream gets the snapshot, then the `games` frame, then `end` outside the window. `broadcast` builds each frame once and ends the streams that left the window. A stream is removed from `watching` before `res.end`, so nothing writes after end. `close()` ends every stream before `server.close()`.
- `windowOf` returns `before` only when a schedule exists, so `end()`'s `schedule!` is safe. The poller calls `changed` when the schedule is set and when `finalDone` marks a game finished, so both window exits reach the router.
- Client: one `EventSource` per pushed game, and the effect cleanup clears every listener, timer, and interval. Results that arrive after cleanup are dropped (`active`), so the effect is symmetric under StrictMode. On `end` the page closes the source; the not-open retry is capped at one hour. While ended, `resume` refreshes the list instead of reopening, and the stall check cannot reopen a closed source.
- No `socket.io` or `replay` mode remains in the source, tests, package.json, or current docs. The README and project overview describe the window, the `end` event, and the 30 s list refresh.
- Tests: `tests/stream.test.ts` covers the before, finished, finish-while-open, and moved-opening router paths. `tests/transport.test.ts` covers 400, 404 (unknown and playback), 403, headers, and end on shutdown. `tests/browser.test.ts` covers not-open "Opens" with no stream, and the two-game strip refresh.

### Findings

- F-03 [P1] closed (re-examined; the repair holds)
- No new findings

### Remaining risk

- `tests/live-transport.test.ts` "records observations.csv" failed once under full-suite load and passed alone. It is unchanged by this delta and opens no stream; the spec already notes it as flaky near its 12 s wait limit.
- An ended not-open page keeps the `opensAt` from its `end` event. If the start moves earlier, the page reopens late, by up to an hour at most, and its header can disagree with the refreshed strip tile. This is the documented hourly re-ask behavior.
- The graceful `events.close()` shutdown path runs only on POSIX; on Windows the test proves only that the stream ends.
- No lint or combined Verify command is configured. Check was not required and was not run, and no live upstream game was exercised.
