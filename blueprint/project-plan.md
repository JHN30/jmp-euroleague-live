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

Already working (build-plan items 1 to 26, apart from 19):

- **Collection:** live polling of the seven `live.euroleague.net/api/` endpoints for up to
  12 games from one central scheduler, independent of visitor count.
  - Concurrent per-game bursts and start-time scheduling: each game is polled from 10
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
  - source health;
  - a live games strip.
- **Operations:** request and resource logging, research-monitor recordings, a strict
  command line, an endpoint data inventory, and a test suite (unit, transport, mocked
  live transport, headless browser).

Next:

- **Faster concurrent polling (19):** 7 games are proven at a 10 s interval (2026-10-30).
  A 5 s interval is still untested.
- **Unattended hosting (27a–27d):**
  - hosting configuration and process health;
  - a cached schedule and observable service status;
  - a per-game collection lifecycle with a 12-game collection limit;
  - automatic discovery of games from the schedule.

  The reviewed design is in `blueprint/reference/unattended-hosting.md`.
- **Hosted staging release (28):** see §8.

## 4. Data - What are we storing?

No database yet. All live state is in memory and rebuilt from the feed after a restart.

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
  `npm run record`. Game 48 is bundled.

Recordings take about 10 to 25 MB per game; one 7-game evening wrote 120 MB.

Later milestones add durable storage (§8): the latest valid snapshots, lifecycle
information, and a collector lease in Postgres. Permanent statistics, play-by-play, and
shots are then handed to the warehouse.

## 5. Tech - What stack are we using?

- **Server:** Node.js 22.12+ in TypeScript, run directly with `tsx` (no server build step
  today). Hosting confirms `tsx` at runtime or adds a compiled server build (§8, milestone
  1).
- **Express** (matching the production app), with Server-Sent Events for real-time state
  delivery.
- **Frontend:** a React 19 single-page app, built and served by Vite 7 (middleware in dev,
  static `dist/` with `--production`).
- **Styling:** Tailwind v4 (`@tailwindcss/vite`) with the production dark-theme tokens,
  matching the production app (build-plan item 12). New UI uses Tailwind utilities.
- **Tests:** Node's built-in `node:test`, a mocked upstream, and a dependency-free headless
  Chrome driver.
- **Package manager:** npm.
- **Hosting:** Render for staging, then the same service behind Cloudflare.
- **Later:** Postgres for durable live state (§8, milestone 2).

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
  animated +1/+2/+3 under the team that scored) and score evolution.
- **Right:** the away equivalents.

Updates animate so the page feels live. Each panel opens a detail page with the full
view. The Box score, Play-by-play, and Source health views remain available. Phones get
their own layout later.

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
starts as one always-on Render staging instance that proves automatic scheduling and hosted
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

1. **Hosted staging release** (build-plan 28) - Render configuration, runtime dependencies,
   health-check wiring, graceful shutdown, and SSE validated first on the Render URL and
   then through Cloudflare. Confirm that `tsx` is available at runtime or plan a compiled
   server build.
2. **Durable live state** - latest valid snapshots in Postgres, persisted lifecycle
   information, restart recovery, and a database-backed collector lease.
3. **Warehouse handoff** - temporary live data is removed only after permanent statistics,
   play-by-play, and shots have been published and validated.
4. **Main-app integration** - the main app's React/TanStack Query frontend consumes this
   service's SSE stream and moves to finalized data when a game ends.

Milestones 1 to 3 are built in this repository. Milestone 4 is built in the main app,
which keeps its own deployment and consumes this service.

## 9. Usage model and constraints (optional)

- Local, single-operator use during live games, or one unattended hosted instance. No
  accounts or auth. No database until the durable live state milestone. Never more than one
  polling instance.
- Upstream: the seven `https://live.euroleague.net/api/` endpoints for live data, plus the
  season schedule at `https://api-live.euroleague.net/v2/competitions/E/seasons/E2026/games`.
  - The schedule is read only to discover games and to time each game's polling. It is
    read at startup, then on a configurable refresh (hourly by default), with retries from
    60 s after a failure. It is never read per poll.
  - No other v2/v3 APIs are used.
  - Upstream request volume must not grow with visitors.
- A 403 or 429 from any upstream source stops all polling, with no automatic retry; the
  operator restarts the service after checking. Permitted upstream rates are unknown,
  faster polling must be raised gradually and watched, and 7 games at a 10 s interval are
  proven.
- Up to 12 games are collected at once per server. Game codes are supplied manually and
  verified independently, or discovered with `--auto`: every game that started within the
  last 12 hours or starts within the next 24 hours is listed.
  - The window only discovers games. A game being collected stays until its final
    correction window or its maximum tracking time ends, even after it leaves the window.
  - Due games take collection slots ahead of finished ones.
- Process health stays separate from collection status. Health and status checks make no
  upstream calls.
