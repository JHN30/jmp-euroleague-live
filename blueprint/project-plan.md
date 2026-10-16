# Project Plan

## 1. Problem - What problem are we solving?

JMP needs a reliable live EuroLeague game centre. Before building it into the main JMP
EuroLeague project, this standalone demo proves the live data pipeline against real
games: polling the official live feed, surviving its quirks (empty pregame bodies,
unsynchronized endpoints, late corrections, access limits), and presenting every
possession, number, and source condition in one place.

The goal of this repository is to polish everything here, test it on real games, and
only then move the proven approach into production. It stays separate from the main
JMP EuroLeague project.

## 2. Users - Who is this for?

- Now: the developer, running the demo locally during live games to validate data,
  timing, and presentation.
- Production: anyone who wants to follow EuroLeague. Casual fans should be able to
  check a live game quickly and understand it at a glance; fans who like advanced
  stats get deeper numbers, presented visually so they stay easy to understand.

The motivation is a better live experience than EuroLeague's own: easier to track,
easier to understand, and quick to read when you only want to check the game.

## 3. Features - What does the MVP need?

Already working:

- Live polling of the seven `live.euroleague.net/api/` endpoints for up to 12 games
  from one central scheduler, independent of visitor count
- Retention of the last valid data through empty, invalid, and failed responses, with
  per-endpoint backoff and a full stop on 403/429
- Normalized scoreboard, box score, play-by-play, score evolution, quarter totals,
  team comparison, and per-endpoint source health
- Game phase tracking: waiting, pregame, in progress, finalizing, final, overtime
- Real-time updates to every open page over Socket.IO, with reconnect and stall recovery
- Replay of a recorded real game (E2026 game 48) with shared playback controls
- Terminal and file logging of every request, and research-monitor recordings
  (observations CSV plus changed raw snapshots) of every live game

Next (from `NOTES.txt`):

- Resource and storage measurement during real runs
- Inventory of every field each endpoint provides, using recorded games as test data
- Play-by-play that reveals bursts of new events gradually so nothing is missed
- Team shown on every event, readable substitutions, and a key-moments view
- A richer game clock and status: timeouts, TV timeouts, period ends, halftime, final
- Top performers
- Shot chart and zone heat maps
- One overview page showing all key data
- Finished games replayed in the browser from one cached download, with each viewer's own controls
- Live updates that send only what changed, so many viewers stay cheap
- Start-time scheduling: read the season schedule once and poll each game only from 10
  minutes before its start until 10 minutes after it is final, so staggered games do not
  all poll from the first tip-off
- Faster, concurrent polling (target: every endpoint every 5 seconds) tested against
  up to 10 simultaneous games without being blocked

## 4. Data - What are we storing?

No database. All live state is in memory and rebuilt from the feed.

- In memory, per game: normalized endpoint data and source health
  (`checkedAt`, `validAt`, `changedAt`, `nextCheckAt`, failures, errors)
- On disk, per live run: `logs/<season>_<games>_<start>.log`
- On disk, per game: `recordings/monitor-<season>-<game>-live-only/` with
  `observations.csv` and raw JSON `snapshots/` written on first and changed responses
- Bundled fixture: `data/E2026-48.json.gz` (8,617 observations, 823 snapshots)

Recordings run roughly 10 to 25 MB per game in earlier monitor runs.

## 5. Tech - What stack are we using?

- Node.js 22.12+ server in TypeScript, run directly with `tsx` (no server build step)
- Node `http` server plus Socket.IO 4.8 for real-time state delivery, moving to Express to match the production app (build-plan item 20)
- React 19 single-page frontend, built and served by Vite 7 (middleware in dev,
  static `dist/` with `--production`)
- Plain CSS, dark theme, moving to Tailwind v4 to match the production app (build-plan item 12)
- Tests with Node's built-in `node:test`, a mocked upstream, and a dependency-free
  headless Chrome driver
- npm

## 6. Monetize - How will this make money?

Not applicable. Neither this demo nor the production project makes money at present.

## 7. UI/UX - How should this look and feel?

Visual first: stats are shown as charts and graphics wherever that makes them easier
to read than numbers, so both quick checks and advanced stats are easy to follow.

A dark, broadcast-style game centre ("The game, as it happens"): a large scoreboard,
tabbed views (Overview, Box score, Play-by-play, Source health), and orange/blue team
accents. The clock and scores are shown exactly as the feed reports them, never
simulated. Source conditions are shown honestly rather than hidden, and users should
never miss events when several arrive at once.

## 8. Deployment - Where and how will this ship?

The demo runs locally only: the server binds to `127.0.0.1` and accepts Socket.IO
connections only from localhost pages. It is started from a terminal before games
(`npm run dev -- --live ...` or `npm run build` then `npm start -- --live ...`).

Production deployment belongs to the main JMP EuroLeague project, not this repository.

## 9. Usage model and constraints (optional)

- Local, single-operator use during live games; no accounts, auth, or database.
- Upstream: the seven `https://live.euroleague.net/api/` endpoints for live data, plus the
  season schedule at `https://api-live.euroleague.net/v2/competitions/E/seasons/E2026/games`,
  read only to time when each game's polling starts and stops (fetched at startup and then
  rarely, never per poll). No other v2/v3 APIs. Upstream request volume must not grow with
  visitors.
- A 403 or 429 stops all polling with no automatic retry. Permitted upstream rates are
  unknown; faster polling must be raised gradually and watched.
- Up to 12 games per server. Game codes are supplied manually and verified independently.
