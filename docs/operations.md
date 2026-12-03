# Operations reference

How the live service behaves at run time: polling and delivery rules, `--auto` discovery, database storage and restart
recovery, the collector lease, and the files a live run writes. The [README](../README.md) covers setup and everyday
commands; [POLLING.md](../POLLING.md) summarizes request rates.

## Contents

- [Runtime behavior](#runtime-behavior)
- [Scheduled starts and team crests](#scheduled-starts-and-team-crests)
- [Unattended mode (`--auto`)](#unattended-mode---auto)
- [Database](#database)
- [Terminal log](#terminal-log)
- [Recording](#recording)
- [Resource usage](#resource-usage)
- [Recording fixture format](#recording-fixture-format)

## Runtime behavior

1. A single backend scheduler serves all visitors; visitors never add upstream requests. Core endpoints (Header, BoxScore, PlaybyPlay) are requested every `--interval` seconds (default 15, minimum 3); supplementary endpoints every 1.5 × interval. Each game's due endpoints are fetched together as one burst and pushed as one update, at most 2 requests at once per game and 4 in total, so one game whose requests hang until the 10 s timeout cannot hold up the others. Games never wait for each other's bursts. Startup prints the resulting cadence and the approximate request rate for the configured games (for `--auto`, for 10 games). At the default `--interval 15` a game costs about 0.38 requests/s (3 core endpoints every 15 s, 4 supplementary every 22.5 s), so 10 games make about 3.8 requests/s; at `--interval 10` a game costs about 0.57 requests/s. Seven games at `--interval 10` ran cleanly locally on 2026-10-30, but on 2026-12-03 the hosted Render service at `--interval 10` got HTTP 429 about 40 s after its open games rose from four (about 2.3 requests/s, clean for over 10 minutes) to six (about 3.4 requests/s); Render's free instances share their outgoing address, so the limit there can be lower than locally.
2. Empty, invalid JSON, malformed schema, HTTP errors, timeouts, and network errors keep the last valid endpoint data. Each failed endpoint backs off (each consecutive failure multiplies its wait by 1.5, capped at 60 s for core and 90 s for supplementary endpoints, and never below the endpoint's normal wait); a valid response resets its failure count. Pregame empty bodies use the same backoff, so detection can lag initialization: at `--interval 15`, a pregame core endpoint is checked every 60 s and a supplementary one every 90 s after enough empty responses. Source health shows each endpoint's next scheduled check.
3. A 403 or 429 immediately stops the scheduler for all games. There is no automatic retry after access restrictions. Review the reason before restarting.
4. Source freshness is separate from stream connectivity. The UI uses the last valid response, not the last meaningful change, to detect a delayed Header (90 seconds). Other feeds may legitimately be unchanged.
5. The clock is displayed exactly as captured. It is never counted down locally. `GameTime` is elapsed feed time; `RemainingPartialTime` is the displayed period clock.
6. An `EG` event enters Finalizing while Header is still live. Header `Live: false` plus game-end/elapsed-time evidence confirms Final. Comparisons may still say live after completion and do not override Header. After confirmed Final, poll each endpoint at least 2 minutes apart for ten minutes, then stop that game. There is no v2/v3 reconciliation in this demo; the schedule request only times when polling starts.
7. Endpoint payloads are normalized before comparing meaningful data. Every completed request, changed or not, updates source health (`checkedAt` on every response, `validAt` on every usable response, `changedAt` only when normalized data differs) and the event stream pushes only what changed. A viewer receives the full state once when its stream opens (`snapshot`), the last state pushed, so the next update always builds on it. After that, each request sends an `update` with the changed fields only: that endpoint's source status (about 0.3 kB when the data is unchanged), the game data of endpoints whose normalized data changed, with new or corrected plays and shots as list patches, and any changed phase or stop flag. Nothing is sent when nothing changed. Over the whole recorded game the updates total under 1% of what full snapshots would have sent. Every update names the revision it builds on; a page holding another revision opens a new stream for the full state, and a reconnect always starts from a fresh snapshot. The server sends a `ping` every 20 s; the browser opens a new stream when the tab becomes visible again or after 60 s without any event. If the server no longer offers the selected game (the stream answers 404, for example after a restart with other `--games`), the page switches to the server's current game list without a reload. A stream exists only while its game is polled, from 5 minutes before the start until 10 minutes after the final. Outside that window the stream sends the state once and an `end` event, and the page closes it: the header reads "Opens <time>" (the page reopens the stream then) or "Final · feed closed". Every stream also sends the current game list when it opens, and while the selected game has no stream the page re-reads `/api/games` every 30 s, so the game strip keeps following the other games. Before the game feed has data, the Scoreboard shows the team names, round, venue, and start from the season schedule the server already reads. The header shows how long ago the last state arrived.
8. Play-by-play never dumps a burst on the viewer. When an update brings several new plays, they appear one at a time, oldest first, 0.8 s apart (a bigger burst speeds up to finish within 6 s), and each new row stays highlighted for 5 s; a `+N` badge shows how many are still coming. Play-by-play shows the plays as they are revealed. Joining, reconnecting, or seeking forward by more than 20 plays shows them at once, and plays removed or corrected upstream change immediately. Only the play rows wait; the scoreboard, box score, and charts update at once, so during a burst the score can lead the rows by a few seconds. With reduced motion, rows are highlighted without sliding in.
9. Play-by-play rows are written for people, not feed codes. Every row with a team shows its code as a colored chip (full name on hover); game events such as period start and end, TV timeouts, and the end of the game have none. Titles are plain (`Two-pointer missed`, `Defensive rebound`, `Coach's challenge`) for every code in [data-inventory.md](data-inventory.md), and details reuse only the feed's own counters (`T. Satoransky · 1/3 2PT · 4 pts`, `Foul · 2nd`); team events without a player read `(team)`. Substitutions made at the same moment by one team are one row: `D. Dotson in for B. Ugurlu`, or `In: … · Out: …` lists when several players change, because the feed does not say who replaced whom. An unknown code shows the feed's text and its code instead of being hidden.

Intervals are experimental configuration, **not a statement of upstream permitted rates or latency guarantees**. The minimum CLI interval is 3 seconds; the default is 10.

A game selector appears when multiple games are configured. Each page holds one event stream, for the selected game; changing games and reconnecting start from a full authoritative state. Over plain HTTP/1.1 a browser keeps about 6 connections per site, so more than about 5 live tabs in one browser stall; one tab follows every game through the game strip.

## Scheduled starts and team crests

Live mode reads the season schedule at startup and starts polling each game 5 minutes before its scheduled start (the page shows "Starts …" until then; in the dev build Source health shows the opening as Next check). With `--games`, a game that is not in the schedule, or any game when the schedule has never been read, is polled immediately; while some game has not opened, the schedule is re-read every `--schedule-refresh` minutes (default 60), so a moved start is followed, and once every game is open there are no further schedule requests. A failed read keeps the last schedule that was read and retries after 10 s, doubling up to 5 min. A 403 or 429 on the schedule stops all polling like any other restriction.

After the first successful schedule read, live mode also reads the season's clubs list once for team crests and joins them to each game on its club codes. The score header (dashboard and Overview) then shows each team's crest, loaded by the browser straight from EuroLeague's image server; the server never downloads images. A failed clubs read is logged and retried with the next schedule read, and games keep the placeholder badge meanwhile; a 403 or 429 on it stops all polling, as on the schedule. A team without a crest, a crest that fails to load, and playback (which makes no upstream requests) show the placeholder badge. The same read gives each club's short name (`abbreviatedName`, for example "Anadolu Efes") and TV code: below 640 px wide the score header, the Overview Teams panel, the Rotations headers, and the period table show the short name instead of the full one, and the TV codes fill in only when the schedule has none. Without the list (playback, a failed read, or a game stored earlier) the full names stay. Crests and short names are stored with each game's schedule, so a restart with the database keeps them.

At most 10 games are collected at once (`--games` accepts at most 10). `--max-tracking <hours>` stops a game that never reports a final that long after its start; its tile reads "Stopped · no final" and its last data stays on the page. Without the flag, `--games` runs have no maximum.

## Unattended mode (`--auto`)

With `--auto` the server finds its own games in the season schedule instead of `--games`:

- **Listed:** every game whose scheduled start (the schedule's `utcDate`) falls on the current UTC day, from 00:00 to the next 00:00 UTC (01:00 or 02:00 in Belgrade). The list follows the clock and each schedule read, and the page's game strip follows the list without a reload.
- **Kept:** a game being collected stays listed even after it leaves that window (for example when its start is moved). Any other game that leaves the window is removed once its in-flight requests finish; a page watching it moves to the first listed game.
- **Polled:** each game from 5 minutes before its start, at most 10 at once. A due game without a free slot shows "Not collected · limit 10" and gets the next free slot, earliest start first.
- **Stopped:** a final game after its 10-minute correction window, and a game with no final 6 hours after its start (`--max-tracking` changes this), shown as "Stopped · no final". Finished and stopped games leave the list at the next 00:00 UTC.
- **Schedule:** read at startup, then every `--schedule-refresh` minutes for the whole run. A failed read keeps the last good schedule and retries after 10 s, doubling up to 5 min.
- **Page states:** "Loading today's games…" until the first read finishes; with none listed (the page checks again every 30 s), the next round: its number, a countdown to the first tip-off, and its games under each day with their local times and clubs ("No games today." when the season has no later game); a warning "Today's games can't be loaded right now. Trying again at …" after a failed read; and an error "Live data is unavailable right now. Scores shown are the last ones received." after a 403/429. The HTTP status, source, and error text stay in `/api/status`, the log, and Source health (dev build).
- **Log file:** `backend/logs/<season>_auto_<UTC start time>.log` unless `--no-log`; recording folders appear only for games that are actually polled.

## Database

Live runs can use Postgres: the main JMP website's database on Neon, or a local Postgres copy. Everything this service
creates lives in one `live` schema, including drizzle's record of applied migrations (`live.__drizzle_migrations`); no
other schema is created, changed, or read. The connection variables and migration commands are in the README's
[Configuration](../README.md#configuration).

### Startup

A `--live` run whose target has a URL connects at startup and prints `Database: connected · <target> · <host> · live
schema · <n> migrations applied`. It stops before serving or polling, with exit code 1, when the database does not answer
(`Database unreachable: ...`) or has migrations still to apply (`Database has <n> pending migrations: run npm run
db:migrate`). With no URL for the target it prints `Database: none (in memory only)` and runs as before. Playback never
connects. `/healthz` and `/api/status` never query the database. No output shows the URL, user, or password.

### Tables and writes

A `--live` run with a database also prints `Database: writing live data` and stores every game it collects, keyed by
`season` and `game` (the game code as an integer), in eight tables:

| Table | One row per | Primary key |
| --- | --- | --- |
| `live.games` | game: the Header (null until one arrives), the derived phase, the play-by-play period and end flag, and the collection state below | season, game |
| `live.quarter_scores` | team and quarter (`Quarter1`..., `Extra1`...) | season, game, team, quarter |
| `live.team_box_lines` | team: name and totals line | season, game, team |
| `live.player_box_lines` | player, in roster order (`ord`) | season, game, team, player_id |
| `live.plays` | play (`play_id` is `<period>:<number>`) | season, game, play_id |
| `live.shots` | shot | season, game, shot_id |
| `live.evolution` | minute of the score evolution | season, game, ord |
| `live.comparisons` | Comparison (`kind = 'comparison'`) or ShootingGraphic (`kind = 'shootinggraphic'`) label | season, game, kind, ord |

`team` is `home` or `away`, and every row has an `updated_at`. After each poll burst only the rows that are new or changed
are upserted and rows that disappeared (an upstream correction) are deleted, in one transaction per game; when nothing
changed nothing is sent. A game's first write in a run replaces all its rows, so nothing from an earlier run lingers. A
failed write is rolled back and logged as `<time> <game> database write failed: <message>` (no credentials); polling and
viewers carry on, and the game's next burst writes everything still missing, or, when no burst follows (the game
finished, expired, or polling halted), a retry once a minute does. A connection that drops during a write (a server
restart, a failover) is such a failure, not a crash, and a statement that gets no answer within 30 s fails the same way.
On shutdown the writes in flight finish and every game whose last write failed gets one more attempt before the
connection closes. Viewers of a game being collected are served from memory over the event stream, so they never cause a
database read.

### Restart recovery

`live.games` also holds where each game is in collection, so a restart or deploy carries on instead of starting over:
`collection` (`scheduled`, `collecting`, `excluded`, `finished`, `expired`), `opened_at` (when polling opened),
`final_since` (when the final was first seen; the 10-minute correction window runs from there), `schedule` (the start
time and facts from the season schedule, as JSON), and `data_endpoints` (which endpoints hold data, so an empty list comes
back as empty). At startup, after the migration check, a `--live` run with a database restores:

| Run | Restored |
| --- | --- |
| `--games` | each listed code stored as `collecting`, `finished`, or `expired` |
| `--auto` | every `--season` game stored as `collecting`, and every `finished` or `expired` one whose start is on the current UTC day, so it stays listed exactly as long as it would have without the restart |

- A `collecting` game comes back with all its data and polls on the first tick, without waiting for its opening again.
  In its correction window it polls only for the time left; if the window ran out while the server was down it is
  `finished` at once, with no request.
- A `finished` or `expired` game is listed from its `games` row and never polled. Its other rows are read the first time
  someone opens it (one read per game per run, shared by viewers who arrive together), then kept in memory; the stream
  sends that final or last state and ends with `final` or `expired`. If that read fails the stream request gets
  `503 {"error":"Game unavailable"}`, the error is logged without credentials, and the page retries.
- Everything else starts fresh, as before: `scheduled` and `excluded` games, games outside the `--auto` window (which
  drop off at the next 00:00 UTC, as they would without a restart), and games with no stored row. A stored row this service could
  not have written is logged as `<game> not restored: <reason>; starting fresh`.
- Startup prints one line per restored game (`E2026:54 restored: collecting, correction window ends <time>`,
  `E2026:48 restored: finished`) and `Database: restored <n> games (<a> collecting, <b> finished, <c> expired)`. A
  query that fails during the restore stops the run with exit code 1 (`Database restore failed: ...`).
- Source health, a 403/429 halt, and the run's options are not stored: a restart still clears a halt. A stored finished
  game is collected again only when it is not restored: its rows were deleted, its row cannot be restored, or, in
  `--auto`, it has no stored start.

### Collector lease

Only one instance polls and writes per database. Before restoring anything, a `--live` run with a database takes the
collector lease: the single row of `live.collector_lease` (`holder`, `acquired_at`, `expires_at`, all times from the
database clock). The holder id is `<hostname>:<pid>:<random>`.

- Free, expired, or already its own: the run takes the lease, prints `Collector lease: acquired (<holder>); renewed
  every 10 s, expires 30 s after the last renewal`, and starts as described above.
- Held by another instance (an overlapping deploy, or a local run pointed at the hosted database): the run prints
  `Collector lease: held by <holder> until <time>; standby, retrying every 5 s` and waits. It answers `/healthz`;
  `/api/status` says `standby`; it lists and streams no games, and restores, polls, and writes nothing. The page shows
  "Live games will appear shortly." Once the lease is free it prints `Collector
  lease: acquired after standby; restoring and starting collection` and starts with what the last holder wrote.
- Every write transaction first checks, under a lock, that this instance still holds the lease, so a takeover never
  lands in the middle of a write and an instance that lost the lease commits nothing.
- The lease is lost when a renewal finds another holder, a write finds it gone, or no renewal has succeeded for 30 s.
  The run then prints `Collector lease lost: <reason>; polling stopped, exiting`, stops polling and writing at once,
  leaves the lease alone, and exits with code 1. A platform restarts it, and it starts again on standby.
- On a graceful stop the holder releases the lease after its last writes (`Collector lease: released`), so a standby
  instance takes over within 5 s. If the holder dies, its lease expires 30 s after its last renewal.

### Retention

Collected games are kept for 7 days after their scheduled start, long enough to cover finished games until the main
project's daily stats refresh, then removed from all eight `live` tables (one transaction per game). The lease holder
removes them before each restore (at startup and after a standby takeover) and then once every 24 hours; a game with no
readable start goes 7 days after its last write. A game being collected, and one the run holds in memory, is never
removed. A removal prints `Database: removed <n> games older than 7 days` (nothing when there is none); a failed pass is
logged without credentials and tried again at the next one, and the run carries on. A removal that finds the lease gone
is a lost lease, as for a write. A stop ends a pass after the game it is removing, before the lease is released.

## Terminal log

In live mode everything printed to the terminal is also written to `backend/logs/<season>_<games>_<UTC start time>.log` (for example `backend/logs/E2026_54-55_2026-10-16T16-45-00-000Z.log`). Each line is written to disk as it is printed, so the file is complete while the server runs and after Ctrl+C or a crash. The path is printed at startup. `--no-log` turns this off; playback does not write a log. The `backend/logs/` folder is git-ignored.

Every upstream request prints one line: UTC timestamp, game, endpoint, HTTP status, duration, response bytes, outcome, and the delay until that endpoint is next requested.

```text
2026-10-15T12:11:46.403Z E2026:48   boxscore        HTTP 200     1ms    13586B changed   next 5.0s
2026-10-15T12:11:46.809Z E2026:48   playbyplay      HTTP 200     1ms    30130B unchanged next 5.0s
```

Outcomes: `baseline` (first valid data), `changed` (normalized data differs), `unchanged` (valid, same data), `empty` (200 with no body), `error` (HTTP, network, JSON or schema failure), `blocked` (403/429). Event streams opened (with revision and viewers of that game), closed, ended (`final` or `not-open`), and refused (unknown game or foreign origin), access-restriction stops, and the end of a final game's correction window are logged too.

## Recording

Live mode also records each game in the research-monitor format, in `backend/recordings/monitor-<season>-<game>-live-only/`:

- `observations.csv` has one row per request in completion order, with `timestamp,endpoint,http_status,response_ms,changed,first_observation,seconds_since_change,bytes,age,etag,cache_control,error`. New recordings use the observation completion time as `timestamp`. Older recordings may have request start times that go backward. The replay clock holds at the latest timestamp until it catches up, applying observations in file order.
- `snapshots/`: the raw response body as `live_<endpoint>-<UTC time>.json` on the first valid JSON response and whenever the raw body changes (sha256), exactly like the monitor. Empty and failed responses get a CSV row only.

Rows and snapshots are written as they happen. Restarting for the same game appends to the same folder; the first response after a restart is a new baseline. `--no-record` turns recording off and `--record-dir <path>` changes the parent folder (a relative path is relative to `backend/`). `backend/recordings/` is git-ignored. Requests send `Cache-Control: no-cache` and `Pragma: no-cache`, as the monitor did.

`npm run record` turns a recording folder into a playback game in `backend/data/<season>-<game>.json.gz` (one event per `observations.csv` row, with the next saved snapshot attached to every changed or first-observation row). It is offline and reads only the folders you give it. A folder that does not pair up (name, missing files, snapshot counts, invalid JSON) is reported by name and skipped; the others still convert, and the command exits with status 1. Game 66's file is never overwritten. Each game's playback timeline is built the first time it is requested (about two seconds), then cached. A game opens paused 20 minutes after its first play-by-play play; `Tip-off` jumps to that first play.

## Resource usage

Live runs measure their own cost. Every 60 seconds (`--resource-interval <seconds>`, 1 to 3600) a `RESOURCES` line reports memory, CPU over the interval (percent of one core; above 100% means more than one core), event loop delay, upstream requests and bytes in the interval, open viewers, and what this run has written so far:

```text
2026-10-16T17:01:00.000Z RESOURCES rss 85.2MB heap 31.0/45.6MB cpu 1.8% loop p99 12ms max 30ms | upstream 34 req 412.5kB | viewers 2 | written log 6.1kB rec 220.3kB (12 snapshots)
```

Stopping the server with Ctrl+C prints a whole-run summary: duration, total requests and bytes, average CPU, peak memory, worst event loop delay, and total log and recording size. Both lines go to the terminal and the log file. Playback prints neither.

## Recording fixture format

The game 66 fixture covers all **8,617 observations / 823 snapshots**, including pregame empty bodies, independent update delays, finalizing, and confirmed final. Its events contain `at` (original monitor observation/request-start time in Unix milliseconds), `endpoint`, `httpStatus`, optional `error`, and optional raw `data`. Changed/initial snapshots are paired in endpoint order with CSV first/change observations. Unchanged successful observations refresh health without duplicating response bodies. This preserves the monitor's observation order; timestamps are not guaranteed upstream publication times. Browser timestamps use the viewer's timezone.
