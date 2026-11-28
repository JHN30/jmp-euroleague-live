# JMP Live — EuroLeague standalone demo

React + TypeScript, a Node.js/TypeScript backend, and Server-Sent Events. Uses `https://live.euroleague.net/api/` for upstream game data, plus one read of the season schedule (`https://api-live.euroleague.net/v2/competitions/E/seasons/<season>/games`) to time when each game's polling starts, and one read of the season's clubs list (`https://api-live.euroleague.net/v2/competitions/E/seasons/<season>/clubs`) for team crests and short names. The original JMP EuroLeague repository is untouched. No database, Redis, account, or API key is required.

## Run locally

Install **Node.js 22.12+** (or Node 24 LTS). Extract this folder and open a terminal in it:

```powershell
npm ci
npm run dev
```

`npm run dev` starts two servers, as the main JMP project does: the backend API on **3001** and the Vite dev server for the page, which proxies `/api` to the backend. Open the page at the `Local:` address Vite prints, normally **http://127.0.0.1:5174** (http://localhost:3001 itself answers only `/api` and `/healthz` in dev). Ctrl+C stops both. Outside `--live`, nodemon restarts the backend when a file in `backend/src/` or `shared/` changes (the page reconnects on its own); a `--live` run is never restarted, so editing code during a game does not poll EuroLeague again. The default is **finished game playback** of one recording from `backend/data/`, game 66; only that file is read at startup. `npm run dev -- --games 86` plays game 86 instead, `--games 86,87,88` offers those three in the `Game` selector, and `--games all` lists every recording in `backend/data/`, ordered by game number. Add more games with `npm run record`, below. A game code with no recording stops startup with the list of available ones. The browser downloads the game's compact timeline once from `/api/games/E2026/48/timeline` (about 47 kB gzipped, cached for an hour and revalidated by ETag) and plays it locally: no event stream, no EuroLeague requests, and each viewer has their own Play, timeline, speed, Pregame, Tip-off, and Final state controls. It opens paused at an in-game moment. The timeline carries game data only, so in playback Source health shows the data checks and service state but no endpoint table. The Dashboard is the main screen; each of its panels has a button that opens the tab with its full view: the scoreboard opens Overview, Key players Box score, Key plays Play-by-play, Shooting the Shooting tab, and Score evolution Game flow.

Every server option is listed by `npm run dev -- --help` and in [Command-line options](#command-line-options).

For a build intended for a local live game test (one server: the compiled backend in `backend/dist/` runs on plain Node, without `tsx`, and serves the built page from `frontend/dist/` and the API on http://localhost:3001). `npm run build` typechecks, compiles the backend, and builds the page. The built page is the fan-facing one: it has no Source health or playback tools, so `npm start` needs `--live` and refuses to start without it; play recorded games with `npm run dev`:

```powershell
npm run build
npm start -- --live --season E2026 --games 49
```

The code is an npm workspace with two packages, `backend/` and `frontend/` (see [Layout](#layout)); run every command from the repository root. Tooling matches the main JMP project: TypeScript 7 (`npm run typecheck`), Vite 8, and nodemon. `npm run lint` runs oxlint over the frontend with the React hooks, exhaustive-deps, and refresh rules as errors; the React Compiler rules (refs, purity, set-state-in-effect) show as warnings. ESLint is not used because its TypeScript parser does not support TypeScript 7 yet.

`npm test` runs data/pipeline tests, real local event stream transport tests, and headless-browser tests of the React app. Run `npm run build` first: the transport test and the restart browser test use the compiled frontend; the other browser tests open the page through the Vite dev server and its `/api` proxy, as `npm run dev` does. Live-mode tests spawn the real server with `tests/support/mock-upstream.ts`, which answers the seven endpoints from the recording, so no test contacts EuroLeague. Browser tests use an installed Chrome, Edge, or Chromium (or `CHROME_PATH`) and are skipped when none is found.

## Follow an actual game

Stop the server with Ctrl+C, then substitute the **verified game code** from your fixture list:

```powershell
npm run dev -- --live --season E2026 --games 54
npm run dev -- --live --season E2026 --games 54 --interval 5
```

For the compiled frontend:

```powershell
npm start -- --live --season E2026 --games 49
```

Multiple manually configured games are supported by the same scheduler:

```powershell
npm run dev -- --live --season E2026 --games 55,56,57,58,59,60 --interval 30
```

Server arguments must follow `--`; `npm run dev --interval 10` would hand the flag to npm, so the server refuses to start in that case. `--interval 10` and `--interval=10` are equivalent; unknown arguments and missing values are errors rather than silent defaults. Startup prints the games, the interval actually in use, and the resulting schedule. `npm run dev -- --help` lists every option; the full table is in [Command-line options](#command-line-options).

Live mode reads the season schedule at startup and starts polling each game 5 minutes before its scheduled start (the page shows "Starts …" until then; in the dev build Source health shows the opening as Next check). With `--games`, a game that is not in the schedule, or any game when the schedule has never been read, is polled immediately; while some game has not opened, the schedule is re-read every `--schedule-refresh` minutes (default 60), so a moved start is followed, and once every game is open there are no further schedule requests. A failed read keeps the last schedule that was read and retries after 10 s, doubling up to 5 min. A 403 or 429 on the schedule stops all polling like any other restriction.

After the first successful schedule read, live mode also reads the season's clubs list once for team crests and joins them to each game on its club codes. The score header (dashboard and Overview) then shows each team's crest, loaded by the browser straight from EuroLeague's image server; the server never downloads images. A failed clubs read is logged and retried with the next schedule read, and games keep the placeholder badge meanwhile; a 403 or 429 on it stops all polling, as on the schedule. A team without a crest, a crest that fails to load, and playback (which makes no upstream requests) show the placeholder badge. The same read gives each club's short name (`abbreviatedName`, for example "Anadolu Efes") and TV code: below 640 px wide the score header, the Overview Teams panel, the Rotations headers, and the period table show the short name instead of the full one, and the TV codes fill in only when the schedule has none. Without the list (playback, a failed read, or a game stored earlier) the full names stay. Crests and short names are stored with each game's schedule, so a restart with the database keeps them.

At most 10 games are collected at once (`--games` accepts at most 10). `--max-tracking <hours>` stops a game that never reports a final that long after its start; its tile reads "Stopped · no final" and its last data stays on the page. Without the flag, `--games` runs have no maximum.

## Command-line options

Every option also works as `--name=value`. Server options go after `--` (`npm run dev -- …`, `npm start -- …`).

| Option | Value | Default | Rules | Applies to |
|---|---|---|---|---|
| *(none)* | | playback | Recorded games from `backend/data/` (see `--games`), no upstream requests | — |
| `--live` | | off | Poll `live.euroleague.net` | live |
| `--auto` | | off | Discover games from the schedule; needs `--live`; not with `--games` | live |
| `--production` | | off | Serve the built frontend from `frontend/dist/` on the same port; `npm start` sets it; needs `--live` | live |
| `--season` | code | `E2026` | `E` plus 4 digits | all |
| `--games` | `a,b,…` | live: `48`; playback: `66` | 1 to 4 digits each, at most 10 games; playback also takes `all` (every recording) | live without `--auto`, playback |
| `--interval` | seconds | `10` | at least 3; supplementary endpoints every 1.5× | live |
| `--schedule-refresh` | minutes | `60` | whole minutes, 5 to 1440; a failed read retries from 10 s | live |
| `--max-tracking` | hours | `6` with `--auto`, otherwise none | whole hours, 1 to 48 | live |
| `--host` | IP | `127.0.0.1` | an IP literal such as `0.0.0.0` or `::`; no hostnames | all |
| `--port` | number | `PORT`, then `3001` | 1 to 65535; `--port` wins over the `PORT` env var | all |
| `PORT` (env var) | number | `3001` | 1 to 65535; an invalid value stops startup | all |
| `--public-origin` | origin | none | `http(s)://host[:port]` with no path, query, or credentials | all |
| `--no-log` | | log on | No file under `backend/logs/`; the terminal output is unchanged | live |
| `--no-record` | | record on | No per-game recording folders | live |
| `--record-dir` | path | `recordings` | Parent folder for recordings, relative to `backend/` | live |
| `--resource-interval` | seconds | `60` | whole seconds, 1 to 3600 | live |
| `--help`, `-h` | | | Print the options and exit without starting | all |

The Source health tab and the Replay lab are developer views: they exist only in the dev build (`npm run dev`). The production build (`npm run build`, served by `npm start` and on Render) does not contain them at all, so fans never see them; there is no address switch to bring them back.

## Unattended mode (`--auto`)

```powershell
npm run dev -- --live --auto --season E2026 --interval 10 --no-log --no-record
```

With `--auto` the server finds its own games in the season schedule instead of `--games`:

- **Listed:** every game whose scheduled start (the schedule's `utcDate`) falls on the current UTC day, from 00:00 to the next 00:00 UTC (01:00 or 02:00 in Belgrade). The list follows the clock and each schedule read, and the page's game strip follows the list without a reload.
- **Kept:** a game being collected stays listed even after it leaves that window (for example when its start is moved). Any other game that leaves the window is removed once its in-flight requests finish; a page watching it moves to the first listed game.
- **Polled:** each game from 5 minutes before its start, at most 10 at once. A due game without a free slot shows "Not collected · limit 10" and gets the next free slot, earliest start first.
- **Stopped:** a final game after its 10-minute correction window, and a game with no final 6 hours after its start (`--max-tracking` changes this), shown as "Stopped · no final". Finished and stopped games leave the list at the next 00:00 UTC.
- **Schedule:** read at startup, then every `--schedule-refresh` minutes for the whole run. A failed read keeps the last good schedule and retries after 10 s, doubling up to 5 min.
- **Page states:** "Loading today's games…" until the first read finishes; with none listed (the page checks again every 30 s), the next round: its number, a countdown to the first tip-off, and its games under each day with their local times and clubs ("No games today." when the season has no later game); a warning "Today's games can't be loaded right now. Trying again at …" after a failed read; and an error "Live data is unavailable right now. Scores shown are the last ones received." after a 403/429. The HTTP status, source, and error text stay in `/api/status`, the log, and Source health (dev build).
- **Log file:** `backend/logs/<season>_auto_<UTC start time>.log` unless `--no-log`; recording folders appear only for games that are actually polled.

## Running on a host

```powershell
npm run build
npm start -- --live --auto --season E2026 --interval 10 --host 0.0.0.0 --public-origin https://<service>.onrender.com --no-log --no-record
```

- `--host 0.0.0.0` listens on every interface; the port comes from `--port`, then the `PORT` env var (which hosts such as Render set), then 3001.
- Event streams accept requests with no `Origin` header (same-origin pages and non-browser clients), pages on `http://localhost:<port>` and `http://127.0.0.1:<port>`, and the `--public-origin`. Any other origin gets 403, and the log names only its normalized origin. No CORS headers are sent.
- `GET /healthz` answers `{"ok":true}` while the process serves HTTP, without contacting EuroLeague, even after a 403/429, so a platform health check never restarts the service to get around a restriction. `GET /api/health` answers `{"status":"ok"}` the same way; jmpeuroleague.com's server polls it while Render wakes the free instance and sends the visitor here once it answers.
- A link with `?theme=light` or `?theme=dark` (the main site adds the theme it shows) applies and stores that theme before the page draws, as the header toggle would, then removes `theme` from the address. Any other value is ignored.
- `GET /api/status` reports the schedule read, which games are collected or waiting, any 403/429 halt, the listing window, the maximum tracking time, and in `--auto` the next round's games (`next`, from the cached schedule), from memory. The page receives the same status over its event stream.
- A 403 or 429 stops all polling until the process is restarted; nothing resumes on its own.
- To debug one game on a host, use `--games <code>` instead of `--auto`.
- With a database, only the instance holding the collector lease polls and writes (see Database). A deploy that
  overlaps the old instance is safe: the new one waits on standby, answering `/healthz`, and takes over when the old one
  releases the lease on shutdown.

### Deploying to Render

`render.yaml` is a Render Blueprint for one staging web service, `jmp-euroleague-live`, on the **free** instance type in
the `frankfurt` region (the Neon database's region; Render cannot change a service's region later).

1. Push the repository to GitHub and have the Neon connection string ready (`...?sslmode=require`).
2. In Render: New > Blueprint, pick the repository and branch. Render reads `render.yaml` and asks for `DB_URL`; paste the
   Neon string. It is stored as a secret in Render only, never in the repository. `DB_TARGET` is not set, so it is `neon`.
3. Render builds and starts the service, then checks `GET /healthz`.

What runs:

- **Build:** `npm ci --include=dev && npm run build` on Node 24 (`NODE_VERSION`) with `NODE_ENV=production`. That
  setting alone would make npm skip dev dependencies, which the build (`tsc`, Vite) and the migration script need, so
  `--include=dev` installs them anyway.
- **Start:** `npm run db:migrate && npm start -- --live --auto --season E2026 --interval 10 --host 0.0.0.0 --public-origin "$RENDER_EXTERNAL_URL" --no-log --no-record`.
  Render offers a pre-deploy command only on paid instances, so migrations run first in the start command; a failed
  migration stops the start. `RENDER_EXTERNAL_URL` is the service's own `https://<name>.onrender.com` address, and
  `PORT` comes from Render.
- **Logs:** `--no-log` and `--no-record` write nothing to disk; read the output in the Render dashboard's Logs view.

The free instance:

- Sleeps after about 15 minutes without visits; polling EuroLeague does not keep it awake. While it sleeps nothing is
  collected. The next visit wakes it (expect up to about a minute), and restart recovery resumes today's games from the
  database. Keep a page open during a game you want collected in full.
- Has 512 MB of memory and 0.1 CPU; the Metrics view shows usage.
- A deploy or sleep stops the process with SIGTERM: in-flight writes finish, the collector lease is released
  (`Collector lease: released` in the log), and the database pool closes. During an overlapping deploy the new instance
  waits on standby until then.

#### Later: Cloudflare

A Cloudflare proxy needs a domain in your own Cloudflare account; the `onrender.com` address cannot be proxied from it.
With a domain: add it to Cloudflare, add the hostname as a custom domain on the Render service, create a proxied CNAME
from it to `<name>.onrender.com`, and set SSL/TLS to Full (strict). Event streams send a `ping` event every 20 s, inside
Cloudflare's 100 s idle limit. The page is served from the same hostname as its streams, and same-origin streams send no
`Origin` header, so `--public-origin` does not need to change.

## Database

Live runs can use Postgres: the main JMP website's database on Neon, or a local Postgres copy. Everything this service
creates lives in one `live` schema, including drizzle's record of applied migrations (`live.__drizzle_migrations`); no
other schema is created, changed, or read.

`backend/.env` (git-ignored) holds the connection. Only these three variables are read from it; anything else in the file
(`PORT`, `NODE_ENV`, ...) is ignored, and a variable set in the real environment wins over the file:

| Variable | Meaning |
| --- | --- |
| `DB_TARGET` | `neon` (default, and what Render uses) or `local` |
| `DB_URL` | Neon connection string (`...?sslmode=require`), used when `DB_TARGET` is `neon` |
| `LOCAL_DB_URL` | Local Postgres connection string, used when `DB_TARGET` is `local`; also the database the tests use |

- `npm run db:generate` writes a migration for a change to `backend/src/db/schema.ts` into `backend/drizzle/`. Read the SQL
  before committing it.
- `npm run db:migrate` applies the pending migrations to the database `DB_TARGET` selects and says which target and host
  it used.
- Never run `drizzle-kit push` against the shared database: changes go through reviewed migrations only.

A `--live` run whose target has a URL connects at startup and prints `Database: connected · <target> · <host> · live
schema · <n> migrations applied`. It stops before serving or polling, with exit code 1, when the database does not answer
(`Database unreachable: ...`) or has migrations still to apply (`Database has <n> pending migrations: run npm run
db:migrate`). With no URL for the target it prints `Database: none (in memory only)` and runs as before. Playback never
connects. `/healthz` and `/api/status` never query the database. No output shows the URL, user, or password.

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

Collected games are kept for 7 days after their scheduled start, long enough to cover finished games until the main
project's daily stats refresh, then removed from all eight `live` tables (one transaction per game). The lease holder
removes them before each restore (at startup and after a standby takeover) and then once every 24 hours; a game with no
readable start goes 7 days after its last write. A game being collected, and one the run holds in memory, is never
removed. A removal prints `Database: removed <n> games older than 7 days` (nothing when there is none); a failed pass is
logged without credentials and tried again at the next one, and the run carries on. A removal that finds the lease gone
is a lost lease, as for a write. A stop ends a pass after the game it is removing, before the lease is released.

The database tests use a local database of their own, named by `TEST_DB_URL` (the environment or `backend/.env`), and
skip without it. Create it once (for example `createdb jmp_live_test`) and add
`TEST_DB_URL=postgresql://<user>:<password>@localhost:5432/jmp_live_test`; the tests create its `live` schema themselves.
They drop and recreate `live` there, so they refuse a non-local host and refuse the database that `LOCAL_DB_URL` or
`DB_URL` names: `npm test` never touches the data of local or hosted live runs, even while one is collecting. After
pulling a new migration, run `npm run db:migrate` (with `DB_TARGET=local`) before a local `--live` run with the database.

### Terminal log

In live mode everything printed to the terminal is also written to `backend/logs/<season>_<games>_<UTC start time>.log` (for example `backend/logs/E2026_54-55_2026-10-16T16-45-00-000Z.log`). Each line is written to disk as it is printed, so the file is complete while the server runs and after Ctrl+C or a crash. The path is printed at startup. `--no-log` turns this off; playback does not write a log. The `backend/logs/` folder is git-ignored.

### Recording

Live mode also records each game in the research-monitor format, in `backend/recordings/monitor-<season>-<game>-live-only/`:

- `observations.csv`: one row per request with `timestamp,endpoint,http_status,response_ms,changed,first_observation,seconds_since_change,bytes,age,etag,cache_control,error`. `timestamp` is the request start time; endpoints are named `live_header`, `live_boxscore`, and so on.
- `snapshots/`: the raw response body as `live_<endpoint>-<UTC time>.json` on the first valid JSON response and whenever the raw body changes (sha256), exactly like the monitor. Empty and failed responses get a CSV row only.

Rows and snapshots are written as they happen. Restarting for the same game appends to the same folder; the first response after a restart is a new baseline. `--no-record` turns recording off and `--record-dir <path>` changes the parent folder (a relative path is relative to `backend/`). `backend/recordings/` is git-ignored. Requests send `Cache-Control: no-cache` and `Pragma: no-cache`, as the monitor did.

Every upstream request prints one line: UTC timestamp, game, endpoint, HTTP status, duration, response bytes, outcome, and the delay until that endpoint is next requested.

```text
2026-10-15T12:11:46.403Z E2026:48   boxscore        HTTP 200     1ms    13586B changed   next 5.0s
2026-10-15T12:11:46.809Z E2026:48   playbyplay      HTTP 200     1ms    30130B unchanged next 5.0s
```

Outcomes: `baseline` (first valid data), `changed` (normalized data differs), `unchanged` (valid, same data), `empty` (200 with no body), `error` (HTTP, network, JSON or schema failure), `blocked` (403/429). Event streams opened (with revision and viewers of that game), closed, ended (`final` or `not-open`), and refused (unknown game or foreign origin), access-restriction stops, and the end of a final game's correction window are logged too.

### Resource usage

Live runs measure their own cost. Every 60 seconds (`--resource-interval <seconds>`, 1 to 3600) a `RESOURCES` line reports memory, CPU over the interval (percent of one core; above 100% means more than one core), event loop delay, upstream requests and bytes in the interval, open viewers, and what this run has written so far:

```text
2026-10-16T17:01:00.000Z RESOURCES rss 85.2MB heap 31.0/45.6MB cpu 1.8% loop p99 12ms max 30ms | upstream 34 req 412.5kB | viewers 2 | written log 6.1kB rec 220.3kB (12 snapshots)
```

Stopping the server with Ctrl+C prints a whole-run summary: duration, total requests and bytes, average CPU, peak memory, worst event loop delay, and total log and recording size. Both lines go to the terminal and the log file. Playback prints neither.

A game selector appears when multiple games are configured. Each page holds one event stream, for the selected game; changing games and reconnecting start from a full authoritative state. Over plain HTTP/1.1 a browser keeps about 6 connections per site, so more than about 5 live tabs in one browser stall; one tab follows every game through the game strip. The command supports up to 10 games. By default the server listens on `127.0.0.1:3001`; see [Running on a host](#running-on-a-host) for `--host`, `--port`/`PORT`, and `--public-origin`.

## What is included

- Header scoreboard: team names, scores, period, last reported clock, venue, and phase.
- Both player box scores, shooting splits, totals, starter and feed IsPlaying flags.
- Complete play-by-play with period and scoring filters; corrected feeds replace prior timelines.
- Evolution score chart, quarter totals, Comparison and ShootingGraphic breakdowns.
- Per-endpoint status: last check, last valid response, meaningful change time, error, and staleness.
- Points normalization and capture counts. A court plot is deferred until its coordinate transform is verified.
- The main JMP app's look: Tailwind with daisyUI and its two themes, dark (the default) and light, switched with the
  header's sun/moon button and remembered in the browser (`jmp-live-theme`), plus its Inter and Barlow Condensed type.
  `reference/production-index.css` is a copy of the main app's stylesheet, kept as a design reference.
- Compressed recording fixture covering all **8,617 observations / 823 snapshots**, including pregame empty bodies, independent update delays, finalizing, and confirmed final.

## Runtime behavior

1. A single backend scheduler serves all visitors; visitors never add upstream requests. Core endpoints (Header, BoxScore, PlaybyPlay) are requested every `--interval` seconds (default 10, minimum 3); supplementary endpoints every 1.5 × interval. Each game's due endpoints are fetched together as one burst and pushed as one update, at most 2 requests at once per game and 4 in total, so one game whose requests hang until the 10 s timeout cannot hold up the others. Games never wait for each other's bursts. Startup prints the resulting cadence and the approximate request rate for the configured games (for `--auto`, for 10 games). At `--interval 10` a game costs about 0.57 requests/s (3 core endpoints every 10 s, 4 supplementary every 15 s). Seven games at `--interval 10` ran cleanly on 2026-10-30.
2. Empty, invalid JSON, malformed schema, HTTP errors, timeouts, and network errors keep the last valid endpoint data. Each failed endpoint backs off (each consecutive failure multiplies its wait by 1.5, capped at 60 s for core and 90 s for supplementary endpoints, and never below the endpoint's normal wait); a valid response resets its failure count. Pregame empty bodies use the same backoff, so detection can lag initialization: at `--interval 10`, a pregame core endpoint is checked every 60 s and a supplementary one every 90 s after enough empty responses. Source health shows each endpoint's next scheduled check.
3. A 403 or 429 immediately stops the scheduler for all games. There is no automatic retry after access restrictions. Review the reason before restarting.
4. Source freshness is separate from stream connectivity. The UI uses the last valid response, not the last meaningful change, to detect a delayed Header (90 seconds). Other feeds may legitimately be unchanged.
5. The clock is displayed exactly as captured. It is never counted down locally. `GameTime` is elapsed feed time; `RemainingPartialTime` is the displayed period clock.
6. An `EG` event enters Finalizing while Header is still live. Header `Live: false` plus game-end/elapsed-time evidence confirms Final. Comparisons may still say live after completion and do not override Header. After confirmed Final, poll each endpoint at least 2 minutes apart for ten minutes, then stop that game. There is no v2/v3 reconciliation in this demo; the schedule request only times when polling starts.
7. Endpoint payloads are normalized before comparing meaningful data. Every completed request, changed or not, updates source health (`checkedAt` on every response, `validAt` on every usable response, `changedAt` only when normalized data differs) and the event stream pushes only what changed. A viewer receives the full state once when its stream opens (`snapshot`), the last state pushed, so the next update always builds on it. After that, each request sends an `update` with the changed fields only: that endpoint's source status (about 0.3 kB when the data is unchanged), the game data of endpoints whose normalized data changed, with new or corrected plays and shots as list patches, and any changed phase or stop flag. Nothing is sent when nothing changed. Over the whole recorded game the updates total under 1% of what full snapshots would have sent. Every update names the revision it builds on; a page holding another revision opens a new stream for the full state, and a reconnect always starts from a fresh snapshot. The server sends a `ping` every 20 s; the browser opens a new stream when the tab becomes visible again or after 60 s without any event. If the server no longer offers the selected game (the stream answers 404, for example after a restart with other `--games`), the page switches to the server's current game list without a reload. A stream exists only while its game is polled, from 5 minutes before the start until 10 minutes after the final. Outside that window the stream sends the state once and an `end` event, and the page closes it: the header reads "Opens <time>" (the page reopens the stream then) or "Final · feed closed". Every stream also sends the current game list when it opens, and while the selected game has no stream the page re-reads `/api/games` every 30 s, so the game strip keeps following the other games. Before the game feed has data, the Scoreboard shows the team names, round, venue, and start from the season schedule the server already reads. The header shows how long ago the last state arrived.

8. Play-by-play never dumps a burst on the viewer. When an update brings several new plays, they appear one at a time, oldest first, 0.8 s apart (a bigger burst speeds up to finish within 6 s), and each new row stays highlighted for 5 s; a `+N` badge shows how many are still coming. Play-by-play shows the plays as they are revealed. Joining, reconnecting, or seeking forward by more than 20 plays shows them at once, and plays removed or corrected upstream change immediately. Only the play rows wait; the scoreboard, box score, and charts update at once, so during a burst the score can lead the rows by a few seconds. With reduced motion, rows are highlighted without sliding in.
9. Play-by-play rows are written for people, not feed codes. Every row with a team shows its code as a colored chip (full name on hover); game events such as period start and end, TV timeouts, and the end of the game have none. Titles are plain (`Two-pointer missed`, `Defensive rebound`, `Coach's challenge`) for every code in [docs/data-inventory.md](docs/data-inventory.md), and details reuse only the feed's own counters (`T. Satoransky · 1/3 2PT · 4 pts`, `Foul · 2nd`); team events without a player read `(team)`. Substitutions made at the same moment by one team are one row: `D. Dotson in for B. Ugurlu`, or `In: … · Out: …` lists when several players change, because the feed does not say who replaced whom. An unknown code shows the feed's text and its code instead of being hidden.

Intervals are experimental configuration, **not a statement of upstream permitted rates or latency guarantees**. The minimum CLI interval is 3 seconds; the default is 10.

## Layout

An npm workspace: the root `package.json` lists the `backend` and `frontend` packages, holds the one lockfile, and its scripts delegate to them.

```text
dev.ts                       `npm run dev`: starts the backend and the Vite page server, passes the options on, stops both
backend/src/adapters.ts      Raw live JSON → normalized models
backend/src/state.ts         Endpoint retention, health, phase derivation
backend/src/live.ts          Fetching, timeout, centralized scheduler, backoff, start-time gating, --auto discovery
backend/src/schedule.ts      Season schedule read (game code to UTC start), retry delay
backend/src/fixtures.ts      Pure planners: collection lifecycle (limit, expiry) and --auto listing window
backend/src/options.ts       Command line and PORT parsing, validation, --help text
backend/src/recorder.ts      Per-game observations.csv and raw snapshots for live runs
backend/src/resources.ts     RESOURCES lines and the shutdown summary
backend/src/recordings.ts    Loading backend/data/ recordings and their tip-off and opening moments
backend/src/changes.ts       Diffs between game states (live updates and playback frames)
backend/src/timeline.ts      Recording → compact playback timeline (data changes, list patches for plays and shots)
backend/src/routes/games.ts  /api/games listing and /api/games/:season/:game/timeline
backend/src/routes/events.ts /api/games/:season/:game/events (Server-Sent Events for a live game)
backend/src/index.ts         Express app (API only in dev; also frontend/dist/ with --production), /healthz and /api/status, logging
backend/src/paths.ts         The backend package folder, found from source and compiled runs
backend/src/db/              Postgres: env.ts (DB_TARGET, DB_URL, LOCAL_DB_URL from backend/.env), schema.ts (the `live` schema and its tables), migrate.ts (migrations, pending check, startup connection), rows.ts (game state → table rows, row diffs), writer.ts (writes changed rows, one transaction per game)
backend/drizzle/             Reviewed SQL migrations (generated by drizzle-kit, applied by `npm run db:migrate`)
backend/drizzle.config.ts    drizzle-kit config, limited to the `live` schema
backend/scripts/migrate.ts   `npm run db:migrate`
backend/data/E2026-<game>.json.gz  Recordings (gzip JSON): game 66 is the fixture the tests read; others come from `npm run record`
backend/scripts/record.ts    Live recording folder → backend/data/ playback recording
backend/scripts/inventory.ts Endpoint data inventory generator (docs/data-inventory.md)
frontend/src/                React interface (playback.ts plays a downloaded timeline; feed.ts follows live games over EventSource; lib/status.ts turns the service status into alerts and empty-state panels)
frontend/dev-server.ts       Vite page server with the /api proxy (used by dev.ts and the tests)
frontend/vite.config.ts      Vite config; `npm run dev -w frontend` alone proxies /api to port 3001
shared/model.ts              Typed state, listing, and timeline contracts, imported by both packages
tests/                       Recorded data, failures, OT, transport, and browser checks
```

## Endpoint data inventory

[docs/data-inventory.md](docs/data-inventory.md) lists everything the seven endpoints returned in recorded games:

- every field with its types, how often it was present, which games have it, and examples, plus whether the app already reads it;
- every play-by-play code (`PLAYTYPE`) with counts per game and example descriptions;
- the Points shot actions, zones, and coordinate ranges.

It is generated, never edited by hand. It always includes the bundled game 66 and adds every research-monitor folder you pass, either a `recordings/monitor-…` folder from a live run or an older monitor folder. Folder paths are relative to `backend/`, where the command runs:

```powershell
npm run inventory -- ../../euroleague-live-test/monitor-E2026-45-live ../../euroleague-live-test/monitor-E2026-46-live recordings/monitor-E2026-54-live-only
```

It reads only local files and never contacts EuroLeague. Other feeds (`v2_*`) and empty bodies are counted and skipped; a folder for a game already included is skipped as a duplicate. `--out <file>` writes elsewhere.

The fixture's events contain `at` (original monitor observation/request-start time in Unix milliseconds), `endpoint`, `httpStatus`, optional `error`, and optional raw `data`. Changed/initial snapshots are paired in endpoint order with CSV first/change observations. Unchanged successful observations refresh health without duplicating response bodies. This preserves the monitor's observation order; timestamps are not guaranteed upstream publication times. Browser timestamps use the viewer's timezone.

## Playing recorded live games

A live run's `backend/recordings/monitor-<season>-<game>-live-only/` folder becomes a playback game with (folder paths are relative to `backend/`):

```powershell
npm run record -- recordings/monitor-E2026-86-live-only recordings/monitor-E2026-87-live-only
```

Each folder is written to `backend/data/<season>-<game>.json.gz` (one event per `observations.csv` row, with the next saved snapshot attached to every changed or first-observation row). It is offline and reads only the folders you give it. A folder that does not pair up (name, missing files, snapshot counts, invalid JSON) is reported by name and skipped; the others still convert, and the command exits with status 1. Game 66's bundled file is never overwritten. `backend/data/` and `backend/recordings/` are git-ignored, so converted games stay on your machine.

Start the server with `--games <code>` for that game, or `--games all` to list every game in `backend/data/`, ordered by game number. Each game's timeline is built the first time it is requested (about two seconds), then cached. A game opens paused 20 minutes after its first play-by-play play; `Tip-off` jumps to that first play.

## Boundaries and next validation

Overtime behavior is covered by synthetic tests because the bundled recording has no overtime. Live polling logic, the collection lifecycle, and `--auto` discovery are tested with mocked responses on a fake clock; REST and event stream delivery, refusals, `/healthz`, `/api/status`, and shutdown are tested against a running local server, and the React app is checked in headless Chrome against a live-mode server with mocked upstream responses. No test contacts EuroLeague.

Real runs so far: single games, and seven simultaneous games (84 to 90) at `--interval 10` on 2026-10-30 with `--games`. Hosted: deployed to Render on 2026-11-25 (free instance; see [Deploying to Render](#deploying-to-render)), where migrations, the schedule and crests, and `--auto` discovery of the day's games were confirmed before tip-off. Not yet tested on real games: a live game on the host, a deploy handing over the lease, sleep and wake on the free instance, and `--auto` through a whole game night. Durable live-state storage, verified court coordinates, multiple-overtime real captures, and main-project integration remain later work.
