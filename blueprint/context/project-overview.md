# JMP Live EuroLeague demo - Project Overview

<!-- blueprint:source-hash f4ad2d27550e98429221a16801ed8a5bee19c6da220d89b1fbde7eabe07caa22 -->

> The JMP live EuroLeague service: one server polls the official live feed and pushes game state over Server-Sent Events. A separate app from the main JMP repository for now, hosted on its own and consumed by the main app later; its page is the proving ground for presentation.

## Problem

EuroLeague's own live experience is hard to track and slow to read. JMP wants a live game centre that is easier to follow at a glance and richer for stat-minded fans. This repository is that live service: it polls the official feed, survives its quirks (empty pregame bodies, unsynchronized endpoints, late corrections, access limits), and delivers every possession, number, and source condition honestly. It has two roles: the **live data service** (collector plus SSE, a separate app for now) and the **proving ground** whose page polishes presentation before the approach moves into the main app's frontend.

## Users

- **Developer (now)** - runs the service locally during live games to validate data, timing, cadence, and presentation. On staging, watches an unattended hosted instance discover and collect games by itself.
- **Main JMP app (next)** - consumes the live service's stream (milestone 4).
- **Fans (production, via the main app)** - anyone following EuroLeague:
  - casual fans need a quick, at-a-glance read of a live game;
  - stat-minded fans want advanced numbers, shown visually so they stay easy to understand.

No accounts or access tiers.

## Usage model

- Local, single-operator use (server binds `127.0.0.1`, the event stream accepts only localhost origins), or one unattended hosted instance (27). No auth or accounts; no database until the durable live state milestone. Never more than one polling instance.
- Upstream: the seven `https://live.euroleague.net/api/` endpoints (Header, BoxScore, PlaybyPlay, Points, Evolution, Comparison, ShootingGraphic) for live data, plus the season schedule `https://api-live.euroleague.net/v2/competitions/E/seasons/E2026/games`. The schedule is read only to discover games and time their polling: at startup, then on a configurable refresh (hourly by default), with retries from 60 s after a failure. It is never read per poll. No other v2/v3 APIs.
- Upstream request volume never grows with visitors: one central scheduler.
- 403 or 429 from any upstream source stops all polling for every game, with no automatic retry; the operator restarts the service after checking. Permitted rates are unknown, so raise polling speed gradually and watch. 7 games at a 10 s interval are proven (2026-10-30).
- Up to 12 games collected at once per server. Game codes are supplied manually and verified independently, or with `--auto` discovered from the schedule (games that started within the last 12 hours or start within the next 24 hours are listed). The window only discovers: a game being collected stays until its final correction window or maximum tracking time ends. Due games take collection slots ahead of finished ones.
- Process health stays separate from collection status: a 403/429 never triggers an automatic restart, and health or status checks make no upstream calls.

## Features

Shipped (items 1 to 9 adopted from the existing code; the list below follows build-plan order, with 19 still open):

1. **Recorded replay** - E2026 game 48 replayed from the bundled recording with shared play/seek/speed controls. Removed with the move to Server-Sent Events; finished-game playback (21) covers recordings.
2. **Live polling scheduler** - one scheduler for up to 12 games x 7 endpoints; each game fetches its due endpoints together and pushes one update per burst, games run independently, at most 2 requests per game and 4 in total at once; core every interval, supplementary every 2x; per-endpoint backoff; 10-minute final-game window; global stop on 403/429 (no request starts after the first one is applied).
3. **Normalization and source health** - adapters, last-valid-data retention, checked/valid/changed/next-check times, phase derivation including overtime.
4. **Real-time delivery** - one Server-Sent Events stream per watched game (`/api/games/<season>/<game>/events`) with a full snapshot on open, a new stream on reconnect, tab resume, a missed update, or 60 s of silence (a ping every 20 s), following server game-list changes. A stream exists only while its game is polled (5 minutes before the start to 10 minutes after the final): outside that window it sends the state once and `end`, the page closes it and reopens at the opening, and the Scoreboard shows the schedule's teams, round, venue, and start. Every stream sends the game list on open, and with no stream the page re-reads `/api/games` every 30 s, so the strip keeps following every game.
5. **Live game centre UI** - scoreboard plus Box score, Play-by-play, Source health tabs (an Overview tab was first, then became the detail views of 24e).
6. **Strict CLI** - validated arguments, minimum 3 s interval, startup schedule summary.
7. **Request logging** - one line per request plus stream opens, closes, ends, and refusals, mirrored to `logs/`.
8. **Live recording** - research-monitor `observations.csv` and changed raw snapshots under `recordings/`.
9. **Test suite** - pipeline, transport, mocked live transport, headless browser tests.
10. **Resource usage logging** - a `RESOURCES` line every `--resource-interval` seconds and a whole-run summary on shutdown.
11. **Endpoint data inventory** - every field and play code from recorded games (`docs/data-inventory.md`).
12. **Frontend foundation** - Tailwind v4 with the production tokens, React fast refresh, components under `src/components/`.
13. **Play-by-play burst reveal** - gradual reveal and highlighting when several events arrive at once.
14. **Readable events** - team on every event, paired substitutions, clear wording.
15. **Key moments and game clock** - key-moments view; clock/status for timeouts, TV timeouts, period ends, halftime, final.
16. **Top performers** - leaders by key box-score statistics.
17. **Shots and zones** - per-team zone heat map (14 zones classified from shot coordinates) and a per-team court shot chart.
18. **Overview page** - the Overview tab as four groups (Game flow, Players, Team stats, Shooting).
20. **Express server** - Express replaces the `node:http` request handler; routes and behavior unchanged.
21. **Finished game playback** - a finished game's compact timeline downloaded once (cacheable, no event stream) and played in the browser with each viewer's own controls.
22. **Live change updates** - full state once on join, then only changed endpoints; nothing beyond keep-alive when nothing changes.
23. **Start-time scheduling** - read the season schedule once from the v2 games endpoint; poll each configured game from 5 minutes before its UTC start until 10 minutes after final; show "starts at" for games not yet open.

24. **Main dashboard** - one-screen desktop dashboard from the layout sketch (`blueprint/reference/main-dashboard-layout.png`), each panel opening its own detail page. *Headline user-facing feature.*
    - 24a. **Dashboard layout and main header** - desktop grid that fits the viewport on load (home panels left, header and score evolution centre, away panels right); header with score, placeholder crests, period and clock, timeouts and TV timeouts, animated +1/+2/+3 under the team that scored.
    - 24b. **Key players and key plays** - per team: PTS, REB, AST leaders and that team's recent baskets, timeouts, and technical, unsportsmanlike, and disqualifying fouls.
    - 24c. **Animated shooting panel** - per team, zone heat map by default, click to switch to the shot chart (both teams together); new shots drop in as O or X, zone numbers count up and fade in.
    - 24d. **Animated score evolution** - the chart animates as new points arrive.
    - 24e. **Detail pages** - each panel opens a full detail view (Game summary, Score evolution, Players, Plays, Shooting); the Overview tab's content moved there.
25. **Recorded games 55–60 in playback** - `npm run record` turns a live recording folder into a playback recording in `data/`; playback serves every game found there, each with its own opening moment, selectable in the page.
26. **Live games strip** - game tiles replace the game dropdown: team codes, score or start time, period and clock, a LIVE indicator while in play, Final when done; live first, then upcoming by start time, then finished; click to switch; also in playback.

Next, in build-plan order:

19. **Faster concurrent polling** - concurrent requests toward a 5 s interval across 6 to 10 games without being blocked.
27. **Unattended hosting** - one always-on server that discovers and collects games by itself and can be hosted for staging; reviewed design in `blueprint/reference/unattended-hosting.md`; a 403/429 still stops all polling until restart.
    - 27a. **Hosting configuration** - `--host`, `--port`/`PORT`, `--public-origin` with a full normalized origin check for event streams, working with `--games`; `/healthz` with no upstream calls; local defaults unchanged.
    - 27b. **Schedule cache and service status** - injectable clock, cached schedule through failed reads, retry 60 s doubling to 1 h, configurable refresh, halt details; `/api/status` and a `status` event; the page shows loading, retrying, and halted (also before any game exists).
    - 27c. **Collection lifecycle** - per-game states (scheduled, collecting, excluded, finished, expired) applied every tick from the cached schedule; at most 12 collected, due games ahead of finished ones; configurable maximum tracking time; tiles show excluded and expired.
    - 27d. **Automatic discovery** - `--auto` lists games from 12 h before to 24 h after their start, keeps collected games after they leave the window, removes others safely after in-flight work, follows a changing list on server and page, shows a no-games state, documents the unattended command.
28. **Hosted staging release** - Render configuration for one instance, runtime dependencies (`tsx` at runtime or a compiled server build), health check on `/healthz`, graceful shutdown on deploy, SSE validated on the Render URL and then through Cloudflare.

> Delivery split: live games use a Server-Sent Events push (22); finished games use a cached download played in the browser (21). Over plain HTTP/1.1 a browser keeps about 6 connections per site, so more than about 5 live tabs in one browser stall locally; one tab follows every game through the strip, and production's HTTPS (HTTP/2) lifts the limit.

## Data model

No database yet: durable live state in Postgres is milestone 2. State is in memory per server process and rebuilt from the feed after a restart. From feature 27, each game also has a collection state, and the service keeps the cached schedule, schedule and collection status, and any restriction. Types live in `shared/model.ts` and are shared by server and client; later features (13 to 18) depend on these shapes, so extend them there rather than duplicating.

### GameState (one per configured game; sent whole as a `snapshot`)

- `key` (string) - `"<season>:<game>"`, e.g. `E2026:54`
- `season` (string, `E\d{4}`), `game` (string, 1 to 4 digits)
- `mode` (`"live" | "playback"`)
- `revision` (number) - increments on every applied observation
- `sourceTime` (ISO string) - time of the latest observation
- `phase` (`waiting | pregame | in-progress | finalizing | final`)
- `sources` (Record<Endpoint, SourceState>) - one per endpoint
- `data` (Partial<EndpointData>) - last valid normalized data per endpoint
- `halted` (boolean) - true after a 403/429

### SourceState (per endpoint)

- `status` (`waiting | ok | empty | error | blocked`)
- `checkedAt` (ISO | null) - last completed request, any result
- `validAt` (ISO | null) - last usable response, changed or not
- `changedAt` (ISO | null) - last time normalized data differed
- `nextCheckAt` (ISO | null) - next scheduled request; null when stopped
- `failures` (number) - consecutive failures; drives backoff
- `error` (string | null), `httpStatus` (number | null)

> Locked semantics: the meanings of checkedAt/validAt/changedAt are relied on by the UI and tests.

### EndpointData (normalized)

- `header` - `Header`: teams, codes, `score [home, away]`, `period` (`Q1`..`Q4`, `OTn`), `clock`, `elapsed`, `live`, venue, round, date
- `boxscore` - `TeamBox[2]`: `name`, `players: Player[]`, `totals: Player`, `quarters` (Quarter1.., Extra1..)
- `playbyplay` - `{plays: Play[], actualPeriod, ended}`; `Play`: `id` (`<period>:<number>`), `order`, `period`, `clock`, `team`, `player`, `description`, `type` (play code), `score [a,b] | null`
- `points` - `Shot[]`: `id`, `team`, `player`, `action`, `x/y` (nullable), `minute`, `clock`, `points`
- `evolution` - `{minutes[], home[], away[]}`
- `comparison`, `shootinggraphic` - `{label, home, away}[]`

`Player`: id, name, number, minutes, starter, playing, points, rebounds, assists, steals, blocks, turnovers, pir, plusMinus (nullable), two/three/ft (`made/attempted`).

### RecordingEvent / Recording (playback source and test fixture)

- `RecordingEvent`: `at` (ms), `endpoint`, `httpStatus`, `error?`, `data?` (raw JSON)
- `Recording`: `{season, game, events[]}`; game 66 is the test fixture, `data/E2026-66.json.gz` (4,308 observations, 852 snapshots), and any live recording folder becomes `data/<season>-<game>.json.gz` with `npm run record` (`data/` and `recordings/` are git-ignored)

### Schedule (feature 23; read-only, not stored)

Observed in one fetch of the games endpoint (`data[]`, 380 regular-season games), not a published contract:

- `gameCode` (number, 1 to 380) - the same code the live endpoints and `--games` use
- `utcDate` (ISO, UTC) - scheduled start; `localDate`, `localTimeZone` - arena local time
- `confirmedDate`, `confirmedHour` (boolean), `played` (boolean), `gameStatus` (e.g. `Confirmed`)
- `local.club.code`, `road.club.code` - team codes; `local.club.name`, `road.club.name` - team names
- `round` (number), `venue.name`, `venue.capacity` - shown before the game feed has data
- Each entry is the same record the single-game endpoint `/v2/competitions/E/seasons/<season>/games/<code>` returns (checked on game 81), so the season read covers pre-game facts without a request per game

The live Header returns empty bodies until about 8 minutes before the start, so it cannot supply the start time itself.

### Files on disk (live runs; optional, and off in the unattended command)

- `logs/<season>_<games>_<UTC start>.log` - every terminal line
- `recordings/monitor-<season>-<game>-live-only/observations.csv` - one row per request: timestamp, endpoint, http_status, response_ms, changed, first_observation, seconds_since_change, bytes, age, etag, cache_control, error
- `recordings/.../snapshots/live_<endpoint>-<UTC>.json` - raw body on first and changed responses
- Recordings run about 10 to 25 MB per game; one 7-game evening wrote 120 MB.

## Tech stack

- **Node.js 22.12+ / TypeScript via `tsx`** - server, no server build step today; hosting (28) confirms `tsx` at runtime or adds a compiled server build
- **Express 5 + Server-Sent Events** - REST `/api/games` and timelines, plus a native `EventSource` stream per live game; Express matches production (item 20)
- **React 19** - single-page game centre
- **Vite 7** - dev middleware inside the server (HMR on the same port); static `dist/` with `--production`
- **Tailwind v4** (`@tailwindcss/vite`) - production dark-theme tokens; no daisyUI; new UI uses Tailwind utilities. `@vitejs/plugin-react` for fast refresh
- **`node:test`** - tests, with a mocked upstream and a dependency-free headless Chrome driver
- **npm**
- **Hosting** - Render for staging, then behind Cloudflare; **Postgres** later for durable live state (milestone 2)

## Monetization

Not applicable; neither the demo nor the production project makes money at present.

## UI/UX

Visual first: charts and graphics wherever they read better than numbers, for both quick checks and advanced stats. Dark, broadcast-style ("The game, as it happens") with orange/blue team accents. Clock and scores shown exactly as reported, never simulated. Source conditions and service state (schedule loading or retrying, polling halted, no games) shown honestly. Users must never miss events when several arrive at once.

Single page at `/` (game selector when several games are configured or recorded; a games strip once 26 lands):

- Scoreboard - teams, score, period/clock, phase, last valid response
- Replay lab - playback controls (per-game title and tip-off shortcut)
- Tabs: **Dashboard** (the main screen below; each panel's `Details` button opens a view at `#/dashboard/<view>`: Game summary = quarters and team comparison, Score evolution, Players = top performers, Plays = key moments and latest possessions, Shooting = zone heat maps and shot charts), **Box score**, **Play-by-play** (period, scoring and key-moments filters), **Source health** (per-endpoint status and times; not in playback)
- `/api/games` - JSON state for all games

The main dashboard (24) is the main screen, fitting one desktop screen on load (sketch: `blueprint/reference/main-dashboard-layout.png`):

| Left (home) | Centre | Right (away) |
|---|---|---|
| Key players (PTS, REB, AST) | Score header: crests, period/clock, timeouts, TV timeouts, animated +1/+2/+3 under the scorer | Key players |
| Key plays | | Key plays |
| Shooting (zone heat map default, click for shot chart) | Score evolution | Shooting |

- Updates animate so the page feels live; each panel opens a detail page (24e), which is where the former Overview content now lives.
- Box score, Play-by-play, and Source health stay available.
- Phones get their own layout later (not yet planned).
- Crests and player photos are placeholders or initials: none of the seven live endpoints supply images, and no other v2/v3 APIs are used.

## Deployment

Local by default. Started from a terminal before games:

- Dev: `npm run dev -- --live --season E2026 --games <codes> --interval <s>`
- Compiled: `npm run build`, then `npm start -- --live ...`
- Port 3001 by default (`--port`); writes `logs/` and `recordings/` (`--no-log`, `--no-record`, `--record-dir`)
- No env vars, database, workers, or health path.

Hosted: the live service is deployed on its own, separate from the main JMP app. Unattended hosting (27, released in 28): one always-on Render instance proves automatic scheduling and hosted SSE delivery. Discovery (`--auto`) and hosting settings (`--host`, `--port`/`PORT`, `--public-origin`, `--no-log`, `--no-record`) are separate, so one manual game can be debugged on Render. The unattended command writes no logs or recordings to disk; stdout and RESOURCES remain. `/healthz` reports process health only, so a 403/429 never triggers a platform restart.

Staging limitations until durable state: state is rebuilt after a restart, a correction window may repeat, and an overlapping deploy can run two collectors. Run exactly one instance and avoid deploys during collection.

Later milestones, in order: (1) hosted staging release (28); (2) durable live state - latest valid snapshots, lifecycle, restart recovery, and a collector lease in Postgres; (3) warehouse handoff - live data removed only after permanent statistics, play-by-play, and shots are published and validated; (4) main-app integration - the React/TanStack Query frontend consumes SSE, then finalized data. Milestones 1 to 3 are built in this repository; milestone 4 is built in the main app, which keeps its own deployment and consumes this service.
