# JMP Live

**JMP Live** is the live game centre behind [JMP EuroLeague](https://www.jmpeuroleague.com/). One Node.js server polls the official EuroLeague live feed, survives its quirks, and pushes complete game state to a React page over Server-Sent Events: score, box scores, play-by-play, shooting, score evolution, and rotations, updated as the game is played.

**Live App:** opened from the Live tab on https://www.jmpeuroleague.com/ on game days (a Render staging service for now).

It is a separate repository from [JMP EuroLeague](https://github.com/JHN30/JMP-EuroLeague-2) and [JMP Warehouse](https://github.com/JHN30/JMP-Warehouse) while the approach is tested on real games. Its page is the proving ground for presentation before it moves into the main app.

## Contents

- [Why it exists](#why-it-exists)
- [How it works](#how-it-works)
- [Quick start](#quick-start)
- [Everyday commands](#everyday-commands)
- [Command-line options](#command-line-options)
- [Running on a host](#running-on-a-host)
- [Configuration](#configuration)
- [Testing](#testing)
- [Project layout](#project-layout)
- [Documentation map](#documentation-map)
- [Contributing](#contributing)

## Why it exists

The official EuroLeague live page falls far behind the game, and apart from the score there is little to see. That is why I never check live stats there and use other apps instead, but even with those, something was still missing.

I wanted a page where the key information of a game is visible at a single glance. That is the main purpose of the Dashboard: the score, the key players, the key plays, the shooting, and how the score has moved, all on one screen, without scrolling or switching tabs.

When you want more than a glance, each panel opens its own page with the full detail (Overview, Box score, Play-by-play, Shooting, Game flow), and the Rotations and Team comparison tabs go further still. Each of those pages lays the data out so it stays easy to read, even in the middle of a close game.

## How it works

```mermaid
flowchart LR
    API[live.euroleague.net<br/>7 endpoints] --> S[Scheduler<br/>one per server]
    SCH[Season schedule<br/>and clubs] --> S
    S --> M[Game state<br/>in memory]
    M --> SSE[Event stream<br/>SSE]
    SSE --> P[React page]
    M --> DB[(Postgres<br/>live schema)]
    DB -.restart.-> M
    S --> R[Recordings]
    R --> D[backend/data/<br/>playback games]
    D --> P
```

| Mode | Started with | Data |
| --- | --- | --- |
| **Playback** | `npm run dev` | A finished game from `backend/data/`, downloaded once as a compact timeline and played in the browser with its own controls. No upstream requests. |
| **Live** | `npm run dev -- --live --games 54` | The listed games, polled from 5 minutes before their scheduled start until 10 minutes after the final. |
| **Unattended** | `npm start -- --live --auto` | Every game starting on the current UTC day, discovered from the season schedule. This is what runs on Render. |

The main capabilities are:

- **One scheduler for every visitor.** Visitors never add upstream requests. Core endpoints (Header, BoxScore, PlaybyPlay) are polled every `--interval` seconds (default 15), the other four every 1.5x that; failures back off per endpoint. Up to 10 games at once; 7 at once have run cleanly on real games.
- **Honest source handling.** Empty, invalid, or failed responses keep the last valid data. A 403 or 429 from any source stops all polling until the operator restarts. The clock is shown exactly as reported, never counted down locally, and Final needs Header evidence, not just an end-of-game play.
- **Change-only delivery.** A viewer gets the full state once, then only what changed, with new or corrected plays as list patches. Over a whole recorded game that is under 1% of what full snapshots would send.
- **Restart recovery.** With a database, every collected game is stored in the `live` schema and a restart or deploy carries on where it stopped. A collector lease makes sure only one instance polls.
- **Playback of real games.** A live run records every response; `npm run record` turns that recording into a playback game for testing presentation without a live game.

### What the page shows

- **Dashboard:** the scoreboard, key players, key plays, shooting, and score evolution on one screen; each panel opens its full view.
- **Overview, Box score, Game flow, Rotations, Team comparison, Shooting, Play-by-play:** the detail views. Play-by-play reveals simultaneous events one at a time and writes them in plain words.
- **Games home screen:** the page opens on every listed game, grouped Live, Upcoming, and Finished, each card with crests, names, and the score or start time. A card opens that game alone, at `?game=<season>-<code>` (for example `/?game=E2026-54`); the header's Games control or the browser's Back returns to the list. A `?game` link opens that game directly. While the list shows, no event stream is open and the list is read again every 15 s.
- **Developer views:** Source health (per-endpoint status, timing, errors) and the Replay lab exist only in the dev build (`npm run dev`). The production build does not contain them.

The look follows the main JMP app: Tailwind with daisyUI and its dark (default) and light themes, switched from the header and remembered in the browser.

### Where the numbers come from

Every number on the page comes from the seven `live.euroleague.net/api/` endpoints.

| Endpoint | Supplies | Shown in |
| --- | --- | --- |
| **Header** | Teams, score, period, clock, venue, round, and whether the game is live | Scoreboard, games home screen |
| **BoxScore** | Every player's line, team totals, and quarter scores | Key players, Box score, Overview, Rotations |
| **PlaybyPlay** | Every event in order, with its team, player, clock, and running score | Key plays, Play-by-play, Game flow, Rotations |
| **Points** | Every shot, with its action, zone, and court coordinates | Shooting panel, heat map, shot chart, Team comparison |
| **Evolution** | The score minute by minute | Score evolution on the Dashboard |
| **ShootingGraphic** | Team shooting breakdowns | Team comparison |
| **Comparison** | Team-against-team splits | Collected and stored, not shown yet |

The page combines these itself (key players, zones, runs, rotations), but nothing comes from another source. The season schedule and the clubs list are read separately, only to know when each game starts and to show crests and short names. [docs/data-inventory.md](docs/data-inventory.md) lists every field the endpoints returned in recorded games.

### What updates when

- **Score, box score, and plays** are checked every 15 seconds; shots, score evolution, and the comparisons every 22.5 seconds. The endpoints update independently, so for a moment the score can be ahead of the box score.
- **The scoreboard, box score, and charts** change as soon as new data arrives. **Play-by-play rows** appear one at a time, 0.8 s apart, so a burst of events reads like the game; a `+N` badge shows how many are still coming.
- **The clock** is shown exactly as EuroLeague reports it. The page never counts it down on its own, so it moves in steps.
- **Final** comes only from the Header. The end-of-game event first shows the game as finishing; the score is final once the Header stops reporting it as live.
- **Corrections** keep coming after the final: the game is checked for another 10 minutes, and a corrected or removed play changes on the page at once.

## Quick start

### Prerequisites

- Node.js 22.12+ (Node 24 LTS on Render)
- A playback recording in `backend/data/` (see the note below)
- Optional: Chrome, Edge, or Chromium for the browser tests, and PostgreSQL for storing live games

> [!NOTE]
> `backend/data/` is ignored by Git, so a fresh clone has no playback games, including the game 66 fixture that `npm run dev` and the tests use. Copy the `.json.gz` files from an existing checkout, or record a live game and convert it with `npm run record`.

### 1. Install

```powershell
git clone https://github.com/JHN30/jmp-euroleague-live.git
cd jmp-euroleague-live
npm ci
```

The code is an npm workspace (`backend/`, `frontend/`, `shared/`). Run every command from the repository root.

### 2. Play a finished game

```powershell
npm run dev
```

This starts the backend API on port 3001 and the Vite page server, which proxies `/api` to it. Open the `Local:` address Vite prints, normally http://127.0.0.1:5174. The page opens paused during game 66; Play, the timeline, speed, Pregame, Tip-off, and Final are local to each viewer. Ctrl+C stops both servers.

### 3. Follow a live game

```powershell
npm run dev -- --live --season E2026 --games 54 --interval 15
```

Server arguments go after `--`. The page shows "Starts ..." until polling opens 5 minutes before the scheduled start. A live run writes a log to `backend/logs/` and a recording to `backend/recordings/` unless `--no-log` or `--no-record` is given.

### 4. Verify

```powershell
npm run build
npm test
```

`npm run build` typechecks, compiles the backend, and builds the page. `npm test` needs the build. No test contacts EuroLeague.

## Everyday commands

### Playback (no upstream requests)

| Command | What it does |
| --- | --- |
| `npm run dev` | Plays game 66 from `backend/data/`. |
| `npm run dev -- --games 86` | Plays game 86; `--games 86,87,88` lists those three on the games home screen. |
| `npm run dev -- --games all` | Lists every recording in `backend/data/`, in game order. |

Only the chosen files are read, and an unknown code stops startup with the list of available games. Outside `--live`, nodemon restarts the backend when `backend/src/` or `shared/` changes, and the page reconnects on its own.

### Live games

> [!WARNING]
> These commands send requests to EuroLeague's live API. A 403 or 429 stops all polling with no automatic retry; check the reason before restarting.

| Command | What it does |
| --- | --- |
| `npm run dev -- --live --season E2026 --games 54 --interval 15` | Follows one game with the dev page (Source health included). |
| `npm run dev -- --live --season E2026 --games 55,56,57 --interval 15` | Follows several games; up to 10. |
| `npm run dev -- --live --auto --season E2026 --interval 15 --no-log --no-record` | Discovers today's games from the schedule, as the hosted service does. |
| `npm start -- --live --season E2026 --games 54 --interval 15` | Runs the built production page and API on one port (http://localhost:3001). Needs `npm run build`. |

A `--live` run is never restarted by nodemon, so editing code during a game does not poll EuroLeague again. `npm start` serves the fan-facing build and refuses to start without `--live`; play recordings with `npm run dev`.

Before a live run:

- **Check the game codes.** `E2026` is the 2026-27 season and a game code is the game's number in the schedule (`54`). Verify it against the fixture list; a wrong code polls a game that is not on.
- **Keep the default interval.** Intervals are experimental, not a statement of permitted upstream rates. The minimum is 3 seconds; raise rates gradually, and follow one or a few games at a time.
- **Stop on a 403 or 429.** Polling halts for every game and does not resume on its own. Find the reason before restarting.
- **Read the game states.** Each game is `scheduled`, `collecting`, `excluded` (waiting for one of the 10 slots), `finished`, or `expired` (no final within `--max-tracking` hours). The games home screen shows waiting and stopped games, and Source health in the dev page lists the collection state with each endpoint's status.

### Data tools (offline)

| Command | What it does |
| --- | --- |
| `npm run record -- recordings/monitor-E2026-86-live-only` | Converts live recording folders into `backend/data/<season>-<game>.json.gz` playback games. |
| `npm run inventory -- recordings/monitor-E2026-54-live-only` | Regenerates [docs/data-inventory.md](docs/data-inventory.md) from game 66 plus the folders given. |

Folder paths are relative to `backend/`. Neither command contacts EuroLeague.

### Database

| Command | What it does |
| --- | --- |
| `npm run db:migrate` | Applies pending migrations to the `DB_TARGET` database and names the target and host. |
| `npm run db:generate` | Writes a migration for a change to `backend/src/db/schema.ts` into `backend/drizzle/`. Read the SQL before committing it. |

Never run `drizzle-kit push` against the shared database; changes go through reviewed migrations only. Run `npm run db:migrate` again after pulling a new migration.

## Command-line options

Every option also works as `--name=value`. Server options go after `--` (`npm run dev -- …`, `npm start -- …`); unknown arguments and missing values are errors, not silent defaults. `npm run dev -- --help` prints this table.

| Option | Value | Default | Rules | Applies to |
|---|---|---|---|---|
| *(none)* | | playback | Recorded games from `backend/data/` (see `--games`), no upstream requests | - |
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

## Running on a host

```powershell
npm run build
npm start -- --live --auto --season E2026 --interval 15 --host 0.0.0.0 --public-origin https://<service>.onrender.com --no-log --no-record
```

- `--host 0.0.0.0` listens on every interface; the port comes from `--port`, then the `PORT` env var (which hosts such as Render set), then 3001.
- Event streams accept requests with no `Origin` header (same-origin pages and non-browser clients), pages on `http://localhost:<port>` and `http://127.0.0.1:<port>`, and the `--public-origin`. Any other origin gets 403. No CORS headers are sent.
- `GET /healthz` answers `{"ok":true}` and `GET /api/health` answers `{"status":"ok"}` while the process serves HTTP, without contacting EuroLeague or the database. They stay up after a 403/429, so a platform health check never restarts the service to get around a restriction. jmpeuroleague.com's server polls `/api/health` while Render wakes the free instance and sends the visitor here once it answers.
- `GET /api/status` reports the schedule read, which games are collected or waiting, any 403/429 halt, and in `--auto` the next round's games, from memory. The page receives the same status over its event stream.
- A link with `?theme=light` or `?theme=dark` (the main site adds the theme it shows) applies and stores that theme before the page draws, then removes it from the address.
- To debug one game on a host, use `--games <code>` instead of `--auto`.
- With a database, only the instance holding the collector lease polls and writes. A deploy that overlaps the old instance waits on standby and takes over when the old one releases the lease on shutdown.

### Deploying to Render

`render.yaml` is a Render Blueprint for one staging web service, `live-jmp-euroleague`, on the **free** instance type in the `frankfurt` region (the Neon database's region; Render cannot change a service's region later).

1. Push the repository to GitHub and have the Neon connection string ready (`...?sslmode=require`).
2. In Render: New > Blueprint, pick the repository and branch. Render reads `render.yaml` and asks for `DB_URL`; paste the Neon string. It is stored as a secret in Render only, never in the repository. `DB_TARGET` is not set, so it is `neon`.
3. Render builds and starts the service, then checks `GET /healthz`.

What runs:

- **Build:** `npm ci --include=dev && npm run build` on Node 24 (`NODE_VERSION`) with `NODE_ENV=production`. That setting alone would make npm skip dev dependencies, which the build (`tsc`, Vite) and the migration script need, so `--include=dev` installs them anyway.
- **Start:** `npm run db:migrate && npm start -- --live --auto --season E2026 --interval 15 --host 0.0.0.0 --public-origin "$RENDER_EXTERNAL_URL" --no-log --no-record`. Render offers a pre-deploy command only on paid instances, so migrations run first in the start command; a failed migration stops the start. `RENDER_EXTERNAL_URL` is the service's own `https://<name>.onrender.com` address, and `PORT` comes from Render.
- **Logs:** `--no-log` and `--no-record` write nothing to disk; read the output in the Render dashboard's Logs view.

The free instance:

- Sleeps after about 15 minutes without visits; polling EuroLeague does not keep it awake. While it sleeps nothing is collected. The next visit wakes it (expect up to about a minute), and restart recovery resumes today's games from the database. Keep a page open during a game you want collected in full.
- Has 512 MB of memory and 0.1 CPU; the Metrics view shows usage.
- A deploy or sleep stops the process with SIGTERM: in-flight writes finish, the collector lease is released (`Collector lease: released` in the log), and the database pool closes.

#### Later: Cloudflare

A Cloudflare proxy needs a domain in your own Cloudflare account; the `onrender.com` address cannot be proxied from it. With a domain: add it to Cloudflare, add the hostname as a custom domain on the Render service, create a proxied CNAME from it to `<name>.onrender.com`, and set SSL/TLS to Full (strict). Event streams send a `ping` event every 20 s, inside Cloudflare's 100 s idle limit. The page is served from the same hostname as its streams, so `--public-origin` does not need to change.

## Configuration

No account or API key is needed. A database is optional and used by live runs only; playback never connects.

`backend/.env` (ignored by Git) holds the connection. Only these variables are read from it, and a variable set in the real environment wins over the file:

```dotenv
# "neon" (default, and what Render uses) or "local"
DB_TARGET=local

# Neon, used when DB_TARGET is "neon"
DB_URL=postgresql://USER:PASSWORD@HOST/DATABASE?sslmode=require

# Local PostgreSQL, used when DB_TARGET is "local"
LOCAL_DB_URL=postgresql://postgres:password@localhost:5432/jmp_euroleague

# Test database only (see Testing)
TEST_DB_URL=postgresql://postgres:password@localhost:5432/jmp_live_test
```

Everything this service creates lives in the `live` schema of that database; no other schema is created, changed, or read. A `--live` run with a URL stops at startup when the database is unreachable or has pending migrations; with no URL for the target it prints `Database: none (in memory only)` and runs without one. A local `--live` smoke run that must not touch any database can set `DB_TARGET=neon DB_URL=` in the environment.

How games are written, restored after a restart, shared through the collector lease, and removed after 7 days is described in [docs/operations.md](docs/operations.md#database).

## Testing

```powershell
npm run build
npm test
```

`npm test` runs the data and pipeline tests, real local event stream transport tests, and headless-browser tests of the React app. Live-mode tests spawn the real server against `tests/support/mock-upstream.ts`, which answers the seven endpoints from the recording, so no test contacts EuroLeague. Polling, the collection lifecycle, and `--auto` discovery run on a fake clock.

| Command | What it checks |
| --- | --- |
| `npm test` | Everything below. Needs `npm run build` first. |
| `node --import tsx --test tests/browser.test.ts` | The browser tests only. Uses an installed Chrome, Edge, or Chromium (or `CHROME_PATH`) and skips without one. |
| `npm run typecheck` | TypeScript 7 over the whole workspace. |
| `npm run lint` | oxlint over the frontend: hooks, exhaustive-deps, and refresh rules are errors, React Compiler rules warnings. |

The database tests use their own local database named by `TEST_DB_URL` and skip without it. Create it once (for example `createdb jmp_live_test`); the tests drop and recreate its `live` schema, so they refuse a non-local host and refuse the database that `LOCAL_DB_URL` or `DB_URL` names.

There is no combined verify command or CI yet.

## Project layout

| Path | Purpose |
| --- | --- |
| [dev.ts](dev.ts) | `npm run dev`: starts the backend and the Vite page server, passes the options on, stops both |
| [backend/src/live.ts](backend/src/live.ts) | Fetching, timeouts, the central scheduler, backoff, start-time gating, `--auto` discovery |
| [backend/src/adapters.ts](backend/src/adapters.ts), [state.ts](backend/src/state.ts) | Raw live JSON to normalized models; endpoint retention, source health, phase |
| [backend/src/schedule.ts](backend/src/schedule.ts), [fixtures.ts](backend/src/fixtures.ts) | Season schedule read; collection lifecycle and `--auto` listing window |
| [backend/src/options.ts](backend/src/options.ts) | Command line and `PORT` parsing, validation, `--help` text |
| [backend/src/routes/](backend/src/routes/) | `/api/games`, playback timelines, and the event streams |
| [backend/src/index.ts](backend/src/index.ts) | Express app, `/healthz`, `/api/status`, logging; serves `frontend/dist/` with `--production` |
| [backend/src/db/](backend/src/db/) | Postgres connection, `live` schema, row diffs, writes, restore, lease, pruning |
| [backend/drizzle/](backend/drizzle/) | Reviewed SQL migrations |
| [backend/scripts/](backend/scripts/) | `db:migrate`, `record`, and `inventory` |
| `backend/data/`, `backend/logs/`, `backend/recordings/` | Playback games, live run logs, and raw recordings, ignored by Git |
| [frontend/src/](frontend/src/) | React page: `feed.ts` follows live games, `playback.ts` plays a timeline, `components/` holds the views |
| [shared/model.ts](shared/model.ts) | Typed state, listing, and timeline contracts used by both packages |
| [tests/](tests/) | Pipeline, transport, database, and browser tests; `support/` holds the mock upstream and helpers |
| [render.yaml](render.yaml) | Render Blueprint for the staging service |
| `blueprint/` | Project plans, workflow context, and completed-work history |

**Tech stack:** TypeScript 7 throughout. Backend: Node.js, Express 5, Server-Sent Events, Drizzle ORM with `pg`, PostgreSQL (Neon hosted, local optional). Frontend: React 19, Vite 8, Tailwind CSS 4 with daisyUI 5, Tabler icons. Tooling: tsx, nodemon, oxlint, `node:test` with headless Chrome. Hosting: Render.

## Documentation map

| Read this | When you want to |
| --- | --- |
| [Operations reference](docs/operations.md) | Know the runtime rules, `--auto` details, database storage, restart recovery, the collector lease, and the log, recording, and resource output |
| [Polling rates](POLLING.md) | See how often each endpoint and the schedule are requested, and where the constants live |
| [Endpoint data inventory](docs/data-inventory.md) | Look up every field and play-by-play code the seven endpoints returned, and whether the app reads it (generated) |
| [Recording findings](DATA_NOTES.md) | Read what the first full recording showed about endpoint timing and quirks |
| [Validation log](VALIDATION.md) | See what was verified on which date |
| [Project overview](blueprint/context/project-overview.md) | Understand the scope, users, data model, and feature list |
| [Build plan](blueprint/build-plan.md) | See planned and completed work |

## Contributing

Contributions are welcome, especially to presentation, feed handling, and tests. Useful starting points:

- Improve the page's views, wording, and small-screen layout using playback, which needs no live game and no database.
- Add tests for feed quirks: corrections, overtime, delayed endpoints.
- Report incorrect values, confusing states, or ideas through issues.

Live polling sends real requests to EuroLeague. Keep the default interval, follow one or a few games, and stop on any 403 or 429.

To submit a change:

1. Fork the repository and create a feature branch.
2. Read [AGENTS.md](AGENTS.md) and the [coding standards](blueprint/context/coding-standards.md).
3. Run `npm run build`, `npm test`, and `npm run lint`, and update the README or [docs/](docs/) with the code.
4. Open a pull request to `main`.

### Current status

Real runs so far: single games, and seven simultaneous games (84 to 90) at `--interval 10` on 2026-10-30. Deployed to Render on 2026-11-25, where migrations, the schedule and crests, and `--auto` discovery were confirmed before tip-off. On 2026-12-03 the Render service at `--interval 10` got HTTP 429 when six games were open at once (about 3.4 requests/s), so the default is now 15 s. Not yet tested on real games: a live game on the host, a deploy handing over the lease, sleep and wake on the free instance, and `--auto` through a whole game night. Overtime is covered by synthetic tests only. Verified court coordinates, real multiple-overtime captures, and integration into the main app remain later work.
