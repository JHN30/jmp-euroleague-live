# JMP Live EuroLeague demo - Project Overview

<!-- blueprint:source-hash 2eb05e859b331ba20bed7640bfaac42fce3d3a67d7aa9703b1ee6d540936785c -->

> The JMP live EuroLeague service: one server polls the official live feed and pushes game state over Server-Sent Events. A separate app from the main JMP repository for now, hosted on its own and consumed by the main app later; its page is the proving ground for presentation.

## Problem

EuroLeague's own live experience is hard to track and slow to read. JMP wants a live game centre that is easier to follow at a glance and richer for stat-minded fans. This repository is that live service: it polls the official feed, survives its quirks (empty pregame bodies, unsynchronized endpoints, late corrections, access limits), and delivers every possession, number, and source condition honestly. Two roles: the **live data service** (collector plus SSE, a separate app for now) and the **proving ground** whose page polishes presentation before the approach moves into the main app's frontend.

## Users

- **Developer (now)** - runs the service locally during live games to validate data, timing, and presentation; on staging, watches an unattended hosted instance discover and collect games by itself.
- **Main JMP app (next)** - consumes the live service's stream (milestone 5).
- **Fans (production, via the main app)** - casual fans need an at-a-glance read; stat-minded fans want advanced numbers shown visually.

No accounts or access tiers.

## Usage model

- Local, single-operator use (server binds `127.0.0.1`, the event stream accepts only localhost origins), or one unattended hosted instance. No auth or accounts. Never more than one polling instance.
- Database (from 32): Postgres in the `live` schema of the main JMP database only; no other schema is created, migrated, or written.
- Upstream: the seven `https://live.euroleague.net/api/` endpoints (Header, BoxScore, PlaybyPlay, Points, Evolution, Comparison, ShootingGraphic), plus the season schedule `https://api-live.euroleague.net/v2/competitions/E/seasons/E2026/games`, read only to discover games and time polling: at startup, then on a configurable refresh (hourly by default), retrying from 10 s after a failure, doubling up to 5 min; never per poll. From 36, live runs also read the season's clubs list `https://api-live.euroleague.net/v2/competitions/E/seasons/E2026/clubs` once per season alongside the schedule, for crest links only; the browser loads the images, the server never downloads them. No other v2/v3 APIs.
- Upstream request volume never grows with visitors: one central scheduler.
- 403 or 429 from any upstream source stops all polling, with no automatic retry; the operator restarts after checking. Permitted rates are unknown, so raise any rate increase gradually. 7 games at a 10 s interval are proven (2026-10-30).
- Up to 10 games collected at once. Codes supplied manually, or discovered with `--auto` (scheduled start, `utcDate`, on the current UTC day). The window only discovers: a collected game stays until its final correction window or maximum tracking time ends. Due games take slots ahead of finished ones.
- Process health is separate from collection status: a 403/429 never triggers a restart; health and status checks make no upstream calls.

## Features

Shipped, in build-plan order (1 to 9 adopted from existing code):

1. **Recorded replay** - superseded by finished-game playback (21).
2. **Live polling scheduler** - up to 12 games x 7 endpoints; per-game bursts with one update each, at most 2 requests per game and 4 in total at once; core every interval, supplementary every 2x; per-endpoint backoff; 10-minute final window; global stop on 403/429.
3. **Normalization and source health** - adapters, last-valid-data retention, checked/valid/changed/next-check times, phase including overtime.
4. **Real-time delivery** - one SSE stream per watched game (`/api/games/<season>/<game>/events`), full snapshot on open, reopened on reconnect, tab resume, a missed update, or 60 s silence (ping every 20 s). Outside the polling window a stream sends state once and `end`; the Scoreboard shows the schedule's teams, round, venue, and start. With no stream the page re-reads `/api/games` every 30 s.
5. **Live game centre UI** - scoreboard plus Box score, Play-by-play, Source health tabs.
6. **Strict CLI** - validated arguments, minimum 3 s interval, startup schedule summary.
7. **Request logging** - one line per request and stream event, mirrored to `logs/`.
8. **Live recording** - `observations.csv` and changed raw snapshots under `recordings/`.
9. **Test suite** - pipeline, transport, mocked live transport, headless browser.
10. **Resource usage logging** - `RESOURCES` line every `--resource-interval` s and a run summary on shutdown.
11. **Endpoint data inventory** - every field and play code (`docs/data-inventory.md`).
12. **Frontend foundation** - Tailwind v4 with production tokens, fast refresh, `src/components/`.
13. **Play-by-play burst reveal** - gradual reveal and highlight of simultaneous events.
14. **Readable events** - team on every event, paired substitutions, clear wording.
15. **Key moments and game clock** - timeouts, TV timeouts, period ends, halftime, final.
16. **Top performers** - leaders by key box-score statistics.
17. **Shots and zones** - per-team zone heat map (14 zones from coordinates) and court shot chart.
18. **Overview page** - Game flow, Players, Team stats, Shooting groups.
20. **Express server** - replaces `node:http`; routes and behavior unchanged.
21. **Finished game playback** - compact timeline downloaded once (cacheable, no stream), played with each viewer's own controls.
22. **Live change updates** - full state once, then only changed endpoints; keep-alive otherwise.
23. **Start-time scheduling** - poll each game from 5 minutes before its UTC start until 10 minutes after final; "starts at" before opening.
24. **Main dashboard** (24a-24e) - one-screen desktop dashboard: header with animated +1/+2/+3, key players and key plays, animated shooting panel (heat map, click for shot chart), animated score evolution, and a detail page per panel.
25. **Recorded games in playback** - `npm run record` turns a live recording folder into `data/<season>-<game>.json.gz`; playback serves every game found.
26. **Live games strip** - game tiles (codes, score or start, period and clock, LIVE, Final), live first; also in playback.
27. **Unattended hosting** (27a-27d; design in `blueprint/reference/unattended-hosting.md`) - `--host`, `--port`/`PORT`, `--public-origin`; `/healthz`; cached schedule with retry and `/api/status` plus a `status` event; collection states (scheduled, collecting, excluded, finished, expired) with a 12-game limit and `--max-tracking`; `--auto` discovery with a no-games state.
29. **Backend and frontend folders** - `server/`, `scripts/`, `data/` into `backend/`; `src/`, `index.html`, Vite config into `frontend/`; each with its own ESM `package.json`; `shared/` imported by both; a root npm workspace runs them; `npm run dev` starts the backend API on 3001 and a separate Vite dev server proxying `/api`, with the same options; tests stay one root suite; behavior, options, and test results unchanged.
30. **Tooling alignment** - Vite 8, `@vitejs/plugin-react` 6, TypeScript 7 for all TypeScript; oxlint with React hooks and refresh rules (typescript-eslint does not support TS 7); backend compiled with `tsc` to `backend/dist` and started from there, replacing `tsx` at runtime; nodemon in dev except in `--live` runs; the dev launcher exits non-zero when the page server fails (F-04). Other main-project libraries are added by the feature that first uses them.
31. **Production theme** - daisyUI with the main project's current `index.css` (`dark-euroleague`; the user supplies a fresh copy when this starts); existing tokens and classes mapped without collisions with daisyUI component classes; layout preserved.
32. **Database foundation** - `pg`, `drizzle-orm`, `drizzle-kit`, `dotenv`; `DB_URL` from `backend/.env` (Neon hosted, local Postgres for dev and tests); everything in the `live` schema; drizzle-kit limited by `schemaFilter`, generated reviewed migrations, never `push`; playback and database-free tests still run without a database; `/healthz` makes no database calls.
33. **Live data tables** - endpoint rows keyed by season and game, written only on change, one transaction per game; live viewers keep reading memory over SSE.
34. **Restart recovery and finished games** - games and collection state loaded at start so a restart resumes without repeating a final window; finished games served from the database where `data/` and `recordings/` do not exist; local `data/` playback unchanged.
35. **Collector lease** - one row so only one instance polls; safe takeover on an overlapping deploy, released on shutdown.
19. **Polling rate tuning** - Supplementary endpoints every 1.5x the interval (default interval 10 s); failures back off 1.5x per consecutive failure up to 60 s core and 90 s supplementary, never below the endpoint's normal wait; at most 10 games at once; a failed schedule read retries from 10 s, doubling up to 5 min.

Next, in build-plan order:

36. **Team crests** - live runs read the clubs endpoint once per season alongside the schedule and attach each team's crest link (joined on club code) to the game; the browser loads crests from the image server; a missing crest or failed image keeps the placeholder; playback stays offline with placeholders.
28. **Hosted staging release** (last) - one free-instance Render web service (`render.yaml`) that also serves the built frontend; compiled backend; `DB_URL` secret; migrations in the start command; `/healthz`; graceful shutdown closing the database pool; SSE validated on the Render URL. Cloudflare waits for a domain (37).

> Delivery split: live games use SSE (22); finished games use a cached download (21). Over plain HTTP/1.1 a browser keeps about 6 connections per site, so more than about 5 live tabs stall locally; HTTPS (HTTP/2) in production lifts the limit.

## Data model

Live state is in memory per server process. With a database (32 to 35) a live run also writes it to Postgres and a restart restores it from there; without one it is rebuilt from the feed after a restart. Per game: normalized endpoint data, source health, and collection state. Per service: the cached schedule, schedule and collection status, and any restriction. Types live in `shared/model.ts`, shared by server and client; extend them there rather than duplicating.

### GameState (one per game; sent whole as a `snapshot`)

- `key` (`"<season>:<game>"`, e.g. `E2026:54`), `season` (`E\d{4}`), `game` (1 to 4 digits)
- `mode` (`"live" | "playback"`), `revision` (number, +1 per applied observation), `sourceTime` (ISO)
- `phase` (`waiting | pregame | in-progress | finalizing | final`)
- `sources` (Record<Endpoint, SourceState>), `data` (Partial<EndpointData>), `halted` (boolean, after 403/429)

### SourceState (per endpoint)

- `status` (`waiting | ok | empty | error | blocked`)
- `checkedAt` (last completed request), `validAt` (last usable response), `changedAt` (last normalized change), `nextCheckAt` (null when stopped) - ISO | null
- `failures` (consecutive; drives backoff), `error` (string | null), `httpStatus` (number | null)

> Locked semantics: checkedAt/validAt/changedAt meanings are relied on by the UI and tests.

### EndpointData (normalized)

- `header` - teams, codes, `score [home, away]`, `period` (`Q1`..`Q4`, `OTn`), `clock`, `elapsed`, `live`, venue, round, date
- `boxscore` - `TeamBox[2]`: `name`, `players: Player[]`, `totals: Player`, `quarters` (Quarter1.., Extra1..)
- `playbyplay` - `{plays: Play[], actualPeriod, ended}`; `Play`: `id` (`<period>:<number>`), `order`, `period`, `clock`, `team`, `player`, `description`, `type`, `score [a,b] | null`
- `points` - `Shot[]`: `id`, `team`, `player`, `action`, `x/y` (nullable), `minute`, `clock`, `points`
- `evolution` - `{minutes[], home[], away[]}`; `comparison`, `shootinggraphic` - `{label, home, away}[]`

`Player`: id, name, number, minutes, starter, playing, points, rebounds, assists, steals, blocks, turnovers, pir, plusMinus (nullable), two/three/ft (`made/attempted`).

### Postgres `live` schema (32 to 35)

One row set per game, keyed by `(season, game)`; the feed's arrays hold flat rows, so each maps to a table:

| Table (33) | Rows | Source |
|---|---|---|
| game / header | one per game: teams, score, period, clock, phase, collection state | `header`, `GameState` |
| quarter scores | one per team and quarter | `boxscore.quarters` |
| team box lines | one per team | `boxscore.totals` |
| player box lines | one per player | `boxscore.players` (`Player`) |
| plays | one per play, key `(season, game, id)` | `playbyplay.plays` (`Play`) |
| shots | one per shot, key `(season, game, id)` | `points` (`Shot`) |
| comparison | one per label | `comparison` |
| collector lease (35) | one row | - |

- Writes only on changed endpoint data, one transaction per game. Reads at startup (recovery) and for finished games (34); visitors never cause reads.
- > TODO: exact columns, types, and whether `evolution` and `shootinggraphic` are stored or derived - decided in 33's spec. Lease fields - decided in 35.

### RecordingEvent / Recording (playback source and test fixture)

- `RecordingEvent`: `at` (ms), `endpoint`, `httpStatus`, `error?`, `data?` (raw JSON)
- `Recording`: `{season, game, events[]}`; game 66 is the test fixture (`data/E2026-66.json.gz`); `data/` and `recordings/` are git-ignored

### Schedule (read-only, not stored)

From the v2 games endpoint (`data[]`, 380 regular-season games), observed rather than a published contract: `gameCode` (same code as the live endpoints and `--games`), `utcDate`, `localDate`, `localTimeZone`, `confirmedDate`, `confirmedHour`, `played`, `gameStatus`, `local`/`road.club.code` and `.name`, `round`, `venue.name`, `venue.capacity`. The live Header is empty until about 8 minutes before the start, so it cannot supply the start time.

From the v2 clubs endpoint (36; `data[]`, 20 clubs observed): `code` (club code, the join key), `name`, `tvCode`, `images.crest` (an absolute image URL on the image server). Only the crest link is used.

### Files on disk (live runs; optional, off in the unattended command)

- `logs/<season>_<games>_<UTC start>.log` - every terminal line
- `recordings/monitor-<season>-<game>-live-only/observations.csv` (one row per request) and `snapshots/` (raw bodies on first and changed responses); about 10 to 25 MB per game

## Tech stack

- **Layout (from 29)** - `backend/` and `frontend/` ESM packages plus `shared/`, run together by a root npm workspace; versions follow the main JMP project
- **Node.js 22.12+ / TypeScript** - server run with `tsx` today; from 30 TypeScript 7, compiled with `tsc` to `backend/dist`, nodemon in dev (not in `--live` runs)
- **Express 5 + Server-Sent Events** - REST `/api/games` and timelines, plus a native `EventSource` stream per live game
- **Postgres (from 32)** - `pg` + Drizzle ORM (`drizzle-orm`, `drizzle-kit`), `dotenv`; Neon hosted, local Postgres for dev and tests
- **React 19 + Vite** - Vite 7 middleware in the server today; from 29 a separate Vite dev server proxies `/api`; Vite 8 and `@vitejs/plugin-react` 6 from 30. TanStack Query, Zustand, React Router, Motion, Chart.js, Tabler icons, and fonts arrive with the feature that first needs them
- **Tailwind v4** (`@tailwindcss/vite`) with production tokens; **daisyUI** with the main project's `dark-euroleague` theme from 31
- **oxlint** from 30 (React hooks and refresh rules)
- **`node:test`** - mocked upstream and a dependency-free headless Chrome driver
- **npm**
- **Hosting** - one Render web service, then behind Cloudflare

## Monetization

Not applicable; neither the demo nor the production project makes money at present.

## UI/UX

Visual first: charts and graphics wherever they read better than numbers. Dark, broadcast-style ("The game, as it happens") with orange/blue team accents; from 31 the main project's daisyUI theme so both apps look the same. Clock and scores shown exactly as reported, never simulated. Source conditions and service state (schedule loading or retrying, polling halted, no games) shown honestly. Users must never miss events when several arrive at once.

Single page at `/` with the games strip, Scoreboard, Replay lab (playback controls), and tabs: **Dashboard** (each panel's `Details` opens `#/dashboard/<view>`: Game summary, Score evolution, Players, Plays, Shooting), **Box score**, **Play-by-play**, **Source health** (not in playback).

The dashboard fits one desktop screen on load (sketch: `blueprint/reference/main-dashboard-layout.png`):

| Left (home) | Centre | Right (away) |
|---|---|---|
| Key players (PTS, REB, AST) | Score header: crests, period/clock, timeouts, TV timeouts, animated +1/+2/+3 | Key players |
| Key plays | | Key plays |
| Shooting (heat map, click for shot chart) | Score evolution | Shooting |

Updates animate. Phones get their own layout later (not yet planned). Crests come from the clubs list in live runs (36); playback, a missing crest, or an image that fails to load shows the placeholder. Player photos are initials: no endpoint used supplies them.

## Deployment

Local by default, started from a terminal before games:

- Dev: `npm run dev -- --live --season E2026 --games <codes> --interval <s>`; compiled: `npm run build`, then `npm start -- --live ...`
- Port 3001 by default; writes `logs/` and `recordings/` (`--no-log`, `--no-record`, `--record-dir`)
- From 32: `DB_URL` in `backend/.env` (git-ignored)

Hosted (28, built last): one Render web service on the **free** instance type for now (it sleeps after ~15 min without visits, pausing collection until restart recovery resumes it; always-on later) that also serves the built frontend, so SSE is same-origin.

- Build the frontend and compile the backend; start with `npm run db:migrate && npm start --` and the unattended options (`--live --auto --season E2026 --interval 10 --host 0.0.0.0 --public-origin https://<service>.onrender.com --no-log --no-record`)
- `DB_URL` as a Render secret; migrations run in the start command (pre-deploy is paid only)
- Health check `/healthz` (process health only, so a 403/429 never triggers a restart); graceful shutdown closes the database pool
- SSE validated on the Render URL; Cloudflare waits for a domain (37)

Until the lease (35) exists, run exactly one instance and avoid deploys during collection.

Milestones after 27, in order: (1) project structure (29 to 31); (2) durable live state (32 to 35); (3) hosted staging release (28); (4) warehouse handoff - live data removed only after permanent statistics, play-by-play, and shots are published and validated; (5) main-app integration - its React/TanStack Query frontend consumes SSE, then finalized data. Milestones 1 to 4 are built here; 5 is built in the main app, which keeps its own deployment.
