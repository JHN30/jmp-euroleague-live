# Fix: Source health tab for debugging, hidden from users

**Type:** Fix
**Status:** verified
**Branch:** `fix/source-health-tab-for-debugging-hidden-from-users`

## The problem

Source health is a debugging view, but today:

- Every visitor sees the tab, with a fixed "7" badge that says nothing.
- It only shows each endpoint's latest request. One failed or slow poll is gone at the next one, so a pattern (every
  third Points check empty, Header slowing down) cannot be seen. The failure count the server already keeps
  (`SourceState.failures`) is not shown.
- Nothing checks whether the feeds agree with each other. Mismatches the code already knows how to detect
  (`playsBehind`, `shotsBehind`, the Rotations minutes check) are spread over other tabs or not shown at all.
- The service status the page already receives (`ServiceStatus`: schedule read, collection slots, halt) is only shown
  as an alert when something has already failed.
- In playback the tab is three lines of text and no help for debugging.
- "Feed notes" is three paragraphs, one of them wrong ("Coordinate plotting is deferred").

Code: `src/components/SourceHealthTab.tsx`, `src/components/Tabs.tsx`, `src/App.tsx`, `shared/model.ts`
(`SourceState`), `server/state.ts` (`GameStore.apply`), `server/live.ts`.

## The fix

### 1. Hidden from users

- The tab is listed only in debug mode: the Vite dev build (`npm run dev`), or any build opened with `?debug` in the
  address (for example `https://<service>.onrender.com/?debug`).
- Without debug mode the tab is absent from the tab bar and cannot be reached.
- This hides a view; it is not access control. Source state stays in the event stream as today and holds no secrets.
- README "Command-line options" area gets one line on `?debug`.

### 2. Problem badge

The fixed "7" goes. The tab shows a warning-coloured count of problems (sources not `ok` or stale, plus failed data
checks) and no badge when there are none.

### 3. Summary line

One line at the top: "All clear" or "N problems", then phase, collection state, revision, source time, and
"Clock as reported". When polling is halted it says so in the error colour.

### 4. Endpoint table, with history

One 28 px row per endpoint. Columns: Endpoint, Status, HTTP, Checked (age), Valid (age), Changed (age), Next,
Time (ms), Failures, Last 30, Details.

- **Last 30** is a strip of small marks for the latest 30 checks, oldest on the left: changed, unchanged, empty,
  error, blocked, each with its own colour and a `title` ("empty, 20:41:07"). This is the pattern view.
- **Time** is the latest response time; warning colour above 2,000 ms.
- **Failures** is the current run of failures in a row, plus the total since the server started ("2 · 14").
- Ages replace the two-line time cells; the full time is in `title`.
- A row that is not `ok`, or is stale, is tinted.

Server side, `SourceState` gains: `ms` (latest response time or null), `total` (checks since start), `failed`
(checks that were empty, error, or blocked), `recent` (latest 30 outcomes with their times). `GameStore.apply` fills
them; the live poller passes the response time it already measures. Recordings and playback timelines do not change
(source health is still not part of a timeline).

### 5. Data checks (new, also in playback)

A panel that compares the feeds with each other. Each line: pass or warning mark, name, the values compared. A check
whose feeds have no data yet shows "no data" and is not a problem.

| Check | Passes when |
| --- | --- |
| Score | Header, box score totals, and the last play-by-play score agree |
| Plays caught up | `playsBehind` is false for both teams |
| Shots caught up | `shotsBehind` is false for both teams |
| Player points | Each team's player points add up to its box score total |
| Period points | Each team's period points add up to its box score total |
| Period | Header period and play-by-play period agree (not checked during a break) |
| Minutes | Final only: no player's rebuilt minutes differ from the box score |
| Unknown plays | No play has a type the Play-by-play tab cannot name; lists the codes found |
| Shots without location | Shows the count; a warning only when above 0 in a final game |

The checks are one pure function in a new `src/lib/health.ts`, reusing `currentScore`, `playsBehind`, `shotsBehind`,
`rotations`, and `countWithoutLocation`. The list of play types the tab can name is exported from `src/lib/pbp.ts`
rather than copied.

### 6. Service panel

From the `ServiceStatus` the page already holds, in compact label and value pairs: mode, stream connection, schedule
state with fixtures, last success and next attempt, collection running or halted (with the halt's HTTP status,
source, and time), collecting N of the limit with the game codes, excluded games, the `--auto` window, max tracking.

### 7. Layout and notes

- From `xl`: endpoint table on the left, data checks and service on the right. Stacked below `xl`.
- Target: the live tab is 520 px or less at 1600 x 900.
- "Feed notes" becomes one closed `details` named "How polling works", with the wrong sentence about coordinate
  plotting removed.
- Playback shows the recording line ("Recorded at"), the data checks, and the service panel; no endpoint table.

Kept: `sources-table` with one body row per endpoint, `recorded-at`, the "Clock as reported" text, status wording
(`ok`, `empty`, `error`, `blocked`, `waiting`, "stale"), "stopped" as Next when halted.

Must not break:

- Other tabs, the tab order, and keyboard use of the tab bar.
- `GameUpdate` stays a partial update; a viewer on an older revision still gets a full snapshot.
- `recent` is capped at 30, so update size stays bounded.
- No horizontal page scroll at 390 px (the table scrolls inside its panel).
- Readable text at 60% opacity or more; marks carry text in `title` and for screen readers, not colour alone.

## Build steps

- [x] **Step 1: server history.** Extend `SourceState` and `emptySource`, fill the new fields in `GameStore.apply`,
  pass the response time from `server/live.ts`. Tests in `tests/pipeline.test.ts`.
  Done when: tests prove `total`, `failed`, `ms`, and `recent` after a changed, an unchanged, an empty, an error, and
  a 403 observation, and that `recent` never exceeds 30.
- [x] **Step 2: data checks.** `src/lib/health.ts` with tests in `tests/health.test.ts`.
  Done when: every check passes on the final state of all recorded games in `data/` (or the test documents a real
  mismatch found in a recording), and each check fails on a hand-made mismatch.
- [x] **Step 3: the tab.** Summary line, endpoint table with history, data checks, service panel, notes, playback
  view.
  Done when: the layout and the 520 px target hold in live mode at 1600 x 900, and playback shows the data checks.
- [x] **Step 4: debug mode and badge.** Tab listed only in debug mode; problem count badge.
  Done when: a built app opened without `?debug` has no Source health tab, with `?debug` it has; the badge counts
  problems and is absent when there are none.
- [x] **Step 5: browser tests and docs.** Update the Source health checks in `tests/browser.test.ts` (near lines 36,
  78, 159, 368, 903) to open the page in debug mode and to the new columns; add checks for the hidden tab, the
  history strip, and the data checks. Add the README line.
  Done when: `npm test` passes.

## Verify

1. `npm run build`, then `npm start` and open `http://localhost:3001`: there is no Source health tab.
2. Open `http://localhost:3001/?debug`: the tab is there. In playback it shows the data checks for game 66, all
   passing in "Final state".
3. Move the replay back into the game: the checks follow the moment shown.
4. `npm run dev -- --live --season E2026 --games <a live game> --interval 10 --no-log --no-record`: the tab is listed
   without `?debug`; each endpoint row fills its Last 30 strip one mark per check, Time shows milliseconds, and the
   service panel shows the schedule read and collection.
5. `npm test` passes.


<!-- blueprint:completion {"schemaVersion":2,"specBytes":8015,"specSha256":"488a6baa48204e8290811f4e7e9173641827c038f4d201fb3e852b7fe10f774c","branch":"refs/heads/fix/source-health-tab-for-debugging-hidden-from-users","head":"780b1ba33206d452a7008e02234e8a2d2ecfe717","baseRef":"refs/heads/main","baseCommit":"780b1ba33206d452a7008e02234e8a2d2ecfe717","sourceTree":"a10f2ad73585ac3a7199f0c63b00607354762a88","landing":"local-merge","absentOptional":[]} -->
