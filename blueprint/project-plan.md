# Project Plan

## 1. Problem - What problem are we solving?

JMP needs a reliable live EuroLeague game centre. This repository is the live service
that makes it possible. It polls the official live feed and survives its quirks (empty
pregame bodies, unsynchronized endpoints, late corrections, access limits). It then
delivers every possession, number, and source condition to viewers over Server-Sent
Events.

It has two roles:

- **Live data service:** the server collects games and streams their state. For now it
  stays a separate app from the main JMP EuroLeague repository. It is hosted on its own,
  and the main app will consume it (see §8 milestones).
- **Proving ground:** its page is where presentation, timing, and data handling are
  tested on real games and polished. The proven approach then moves into the main app's
  frontend.

## 2. Users - Who is this for?

- **Now:** the developer. Locally, they run the service during live games to validate
  data, timing, and presentation. On staging, they watch an unattended hosted instance
  discover and collect games by itself.
- **Next:** the main JMP app, which consumes the live service's stream.
- **Production:** anyone who wants to follow EuroLeague. Casual fans should be able to
  check a live game quickly and understand it at a glance. Fans who like advanced stats
  get deeper numbers, presented visually so they stay easy to understand.

The motivation is a better live experience than EuroLeague's own: easier to track,
easier to understand, and quick to read when you only want to check the game.

## 3. Features - What does the MVP need?

Already working (build-plan items 1 to 35, apart from 19 and 28):

- **Collection:** live polling of the seven `live.euroleague.net/api/` endpoints for up to
  10 games from one central scheduler, independent of visitor count.
  - Concurrent per-game bursts and start-time scheduling: each game is polled from 5
    minutes before its start until 10 minutes after its final.
  - The last valid data is kept through empty, invalid, and failed responses, with
    per-endpoint backoff and a full stop on 403/429.
- **Delivery:** real-time updates over Server-Sent Events. A viewer gets the full state
  once and then only changes, with reconnect and stall recovery. Finished games play back
  in the browser from one cached download.
- **Presentation:**
  - a one-screen desktop dashboard with detail pages;
  - box score, play-by-play with burst reveal and key moments, top performers;
  - shot chart and zone heat maps, score evolution;
  - source health (dev build only, from 38);
  - a games home screen listing every game, each opening its own game view (from 41;
    replaces the live games strip).
- **Operations:** request and resource logging, research-monitor recordings, a strict
  command line, an endpoint data inventory, and a test suite (unit, transport, mocked
  live transport, headless browser).
- **Unattended hosting (27a–27d):**
  - hosting configuration and process health;
  - a cached schedule and observable service status;
  - a per-game collection lifecycle with a 12-game collection limit;
  - automatic discovery of games from the schedule.

  The reviewed design is in `blueprint/reference/unattended-hosting.md`.
- **Shipping groundwork (29 to 35):** separate `backend/` and `frontend/` packages aligned
  with the main project, its daisyUI theme, the `live` Postgres schema with restart
  recovery and finished games, and a collector lease.

Next:

- **Polling rate tuning (19):** testing showed faster polling is not needed; instead the
  rates are adjusted. Supplementary endpoints every 1.5× the interval (default 10 s);
  failures back off 1.5× per consecutive failure up to 60 s (core) and 90 s
  (supplementary), never below the endpoint's normal wait; at most 10 games at once; a
  failed schedule read retries from 10 s, doubling up to 5 min.
- **Team crests (36):** live runs read the season's clubs list once, alongside the schedule,
  and show each team's real crest in place of the placeholder. Playback stays offline with
  placeholders.
- **Hosted staging release (28):** the Render release, last. See §5 and §8.

## 4. Data - What are we storing?

Live state is held in memory. With a database (build-plan 32 to 35) a live run also
writes it to Postgres, and a restart restores it from there; without one it is rebuilt
from the feed after a restart.

- **In memory, per game:**
  - normalized endpoint data;
  - source health (`checkedAt`, `validAt`, `changedAt`, `nextCheckAt`, failures, errors);
  - from feature 27, the game's collection state.
- **In memory, per service** (from feature 27): the cached season schedule, schedule and
  collection status, and any upstream restriction.
- **On disk, per live run:** `logs/<season>_<games>_<start>.log`. This is optional, and the
  unattended command turns it off.
- **On disk, per game:** `recordings/monitor-<season>-<game>-live-only/`, with
  `observations.csv` and raw JSON `snapshots/` written on first and changed responses. This
  is optional, and the unattended command turns it off.
- **Playback games:** `data/<season>-<game>.json.gz`, made from recordings with
  `npm run record`. Game 66 is the test fixture and the default playback game.

Recordings take about 10 to 25 MB per game; one 7-game evening wrote 120 MB.

**Postgres (build-plan 32 to 35).** The service writes to the main JMP website's
database (Neon), inside its own `live` schema, and never touches the main app's tables.
Local development and tests use a local Postgres through the same `pg` driver, selected by
`DB_TARGET` and `LOCAL_DB_URL` in `backend/.env` (the tests use `TEST_DB_URL`).

- **Tables (33):** the endpoint rows keyed by season and game: game and header, quarter
  scores, team and player box lines, plays, shots, and comparison. The feed's arrays hold
  flat rows, so each maps directly to a table.
- **Writes:** only when an endpoint's data changes, in one transaction per game.
- **Reads:** at startup for restart recovery and for finished games (34). Live viewers
  are served from memory over SSE, so visitors never cause database reads and upstream and
  database load do not grow with visitors.
- **Collector lease (35):** one row that lets only one instance poll at a time.
- **Migrations:** generated by drizzle-kit, limited to the `live` schema, and reviewed
  before they run. `drizzle-kit push` is never used against the shared database.

Permanent statistics, play-by-play, and shots are later handed to the warehouse (§8).

## 5. Tech - What stack are we using?

- **Layout (from build-plan 29):** `backend/` and `frontend/` packages, each with its own
  `package.json`, both ESM, plus `shared/` for the types both use. A root npm workspace
  runs them together. Package versions follow the main JMP project.
- **Server:** Node.js 22.12+ in TypeScript, today run directly with `tsx`. From build-plan
  30 all TypeScript uses TypeScript 7, and the backend is compiled with `tsc` to
  `backend/dist` and started from there, with nodemon in development (no automatic restart
  in `--live` runs).
- **Express** (matching the production app), with Server-Sent Events for real-time state
  delivery.
- **Database (from build-plan 32):** Postgres through `pg` and Drizzle ORM
  (`drizzle-orm`, `drizzle-kit`), configured with `dotenv`. It uses Neon when hosted and a
  local Postgres for development and tests.
- **Frontend:** a React 19 single-page app built with Vite. Today the server hosts Vite as
  middleware in dev; from build-plan 29, as in the main project, a separate Vite dev server
  serves the page and proxies `/api` to the backend. From 30 it moves to Vite 8. Other main-project libraries (TanStack Query, Zustand,
  React Router, Motion, Chart.js, Tabler icons, fonts) are added by the feature that first
  needs them.
- **Styling:** Tailwind v4 (`@tailwindcss/vite`) with the production dark-theme tokens
  (build-plan 12). From build-plan 31, daisyUI with the main project's `index.css` and
  `dark-euroleague` theme, so both apps look the same.
- **Linting (from build-plan 30):** oxlint with React hooks and refresh rules. ESLint's
  TypeScript parser (`typescript-eslint`) does not support TypeScript 7 yet.
- **Tests:** Node's built-in `node:test`, a mocked upstream, and a dependency-free headless
  Chrome driver.
- **Package manager:** npm.
- **Hosting:** one Render web service for staging (free instance for now), later behind
  Cloudflare once a domain exists.

## 6. Monetize - How will this make money?

Not applicable. Neither this service nor the main JMP project makes money at present.

## 7. UI/UX - How should this look and feel?

**Visual first.** Stats are shown as charts and graphics wherever that makes them easier
to read than numbers, so both quick checks and advanced stats are easy to follow.

**Look.** A dark, broadcast-style game centre ("The game, as it happens") with
orange/blue team accents.

**Main screen.** A dashboard that fits one desktop screen on load (layout sketch:
`blueprint/reference/main-dashboard-layout.png`):

- **Left:** home key players, key plays, and shooting.
- **Centre:** the score header (crests, period and clock, timeouts and TV timeouts, an
  animated +1/+2/+3 under the team that scored) and score evolution. Crests come from the
  clubs list in live runs (36); playback, a missing crest, or an image that fails to load
  shows the placeholder.
- **Right:** the away equivalents.

Updates animate so the page feels live. Each panel opens a detail page with the full
view. The Box score and Play-by-play views remain available; Source health and the
playback tools are developer views, present only in the dev build (38), so fans never see
diagnostics or internal wording. Every view works on phones from 320 px wide, checked at
320, 375, 425, 768, and 1024 px like the main project (40).

**Honesty.**

- The clock and scores are shown exactly as the feed reports them, never simulated.
- Source conditions and service state (schedule loading or retrying, polling halted, no
  games) are shown honestly rather than hidden.
- Users should never miss events when several arrive at once.

## 8. Deployment - Where and how will this ship?

**Local (default).** The server binds to `127.0.0.1` and accepts event streams from
localhost pages. It is started from a terminal before games (`npm run dev -- --live ...`,
or `npm run build` then `npm start -- --live ...`).

**Hosted.** The live service is deployed on its own, separate from the main JMP app. It
starts as one Render staging instance (free instance type for now) that proves automatic scheduling and hosted
SSE delivery. Game discovery (`--auto`) and hosting settings are separate, so one manually
chosen game can also be debugged on Render. The hosting settings are `--host`,
`--port`/`PORT`, `--public-origin`, `--no-log`, and `--no-record`. The documented
unattended command writes no logs or recordings to disk; stdout and the RESOURCES lines
remain. `/healthz` reports process health only, so a 403/429 never triggers a platform
restart.

**Staging limitations until durable state exists:**

- all state is rebuilt after a restart;
- a game's final correction window may repeat;
- an overlapping deploy can run two collectors until ownership protection exists.

Initial staging therefore runs exactly one instance and avoids deploys while games are
being collected.

**Milestones after feature 27, in order:**

1. **Project structure** (build-plan 29 to 31) - `backend/` and `frontend/` packages,
   tooling matching the main project, and its daisyUI theme.
2. **Durable live state** (build-plan 32 to 35) - the `live` schema, live data tables,
   restart recovery, finished games from the database, and a database-backed collector
   lease.
3. **Hosted staging release** (build-plan 28) - one Render web service that also serves
   the built frontend (same origin, so SSE needs no CORS), the compiled backend build,
   `DB_URL` as a secret, migrations in the start command (pre-deploy commands are paid
   only), health-check wiring, graceful shutdown that closes the database pool, and SSE
   validated on the Render URL. It uses the free instance type for now: it sleeps after
   about 15 minutes without visits, which pauses collection until restart recovery resumes
   it on the next visit; always-on hosting is a later plan. Cloudflare in front of it waits
   for a domain (build-plan 37).
4. **Warehouse handoff** - temporary live data is removed only after permanent statistics,
   play-by-play, and shots have been published and validated.
5. **Main-app integration** - the main app's React/TanStack Query frontend consumes this
   service's SSE stream and moves to finalized data when a game ends.

Milestones 1 to 4 are built in this repository. Milestone 5 is built in the main app,
which keeps its own deployment and consumes this service.

## 9. Usage model and constraints (optional)

- Local, single-operator use during live games, or one unattended hosted instance. No
  accounts or auth. From build-plan 32, Postgres in the `live` schema of the main JMP
  database only; no other schema is created, migrated, or written. Never more than one
  polling instance.
- Upstream: the seven `https://live.euroleague.net/api/` endpoints for live data, plus the
  season schedule at `https://api-live.euroleague.net/v2/competitions/E/seasons/E2026/games`.
  - The schedule is read only to discover games and to time each game's polling. It is
    read at startup, then on a configurable refresh (hourly by default), with retries from
    10 s after a failure, doubling up to 5 min. It is never read per poll.
  - From build-plan 36, live runs also read the season's clubs list at
    `https://api-live.euroleague.net/v2/competitions/E/seasons/E2026/clubs` once per season,
    alongside the schedule, for each club's crest link (`images.crest`, joined on club
    code), and from 39 its `tvCode` and `abbreviatedName` for short labels. The crest images load in the browser straight from their image server; the
    server never downloads them.
  - No other v2/v3 APIs are used.
  - Upstream request volume must not grow with visitors.
- A 403 or 429 from any upstream source stops all polling, with no automatic retry; the
  operator restarts the service after checking. Permitted upstream rates are unknown, so
  any rate increase must be raised gradually and watched; 7 games at a 10 s interval are
  proven.
- Up to 10 games are collected at once per server. Game codes are supplied manually and
  verified independently, or discovered with `--auto`: every game whose scheduled start (`utcDate`) falls on the
  current UTC day is listed.
  - The window only discovers games. A game being collected stays until its final
    correction window or its maximum tracking time ends, even after it leaves the window.
  - Due games take collection slots ahead of finished ones.
- Process health stays separate from collection status. Health and status checks make no
  upstream calls.
