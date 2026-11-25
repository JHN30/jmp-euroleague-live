# Build Plan

Ordered feature list. Run `/feature` to spec the next unchecked item, or `/feature 12`
to pick one. Keep completed items checked and append new features as the project grows.
Do not renumber completed features; their archived specs refer to those IDs.

Items 1 to 9 shipped before this project adopted the Blueprint workflow.

## Your features

- [x] 1. **Recorded replay** - replay E2026 game 48 from the bundled recording with shared play, seek, and speed controls
- [x] 2. **Live polling scheduler** - one sequential scheduler for up to 12 games and the seven live endpoints, core/supplementary intervals, per-endpoint backoff, final-game window, and a global stop on 403/429
- [x] 3. **Normalization and source health** - endpoint adapters, last-valid-data retention, checked/valid/changed/next-check times, and game phase derivation including overtime
- [x] 4. **Real-time delivery** - Socket.IO game rooms with full snapshots, resubscribe on reconnect and tab resume, stall detection, and following server game-list changes
- [x] 5. **Live game centre UI** - scoreboard plus Overview, Box score, Play-by-play, and Source health tabs
- [x] 6. **Strict CLI** - validated `--live`, `--season`, `--games`, `--interval` (minimum 3 s), `--port`, `--production`, with startup schedule summary
- [x] 7. **Request logging** - one terminal line per request plus connection events, mirrored to `logs/` as it happens
- [x] 8. **Live recording** - research-monitor `observations.csv` and changed raw snapshots per game under `recordings/`
- [x] 9. **Test suite** - pipeline, transport, mocked live transport, and headless browser tests
- [x] 10. **Resource usage logging** - periodic log line with memory, CPU, and recording/log size so real runs measure cost and storage
- [x] 11. **Endpoint data inventory** - document every field and play code from recorded games so later features build on known data and can be tested without waiting for live games
- [x] 12. **Frontend foundation** - Tailwind v4 via `@tailwindcss/vite` to match production, `@vitejs/plugin-react` for fast refresh, and `src/main.tsx` split into components, with the current look preserved
- [x] 13. **Play-by-play burst reveal** - reveal several simultaneous new events gradually and highlight them so none are missed
- [x] 14. **Readable events** - team on every event, paired substitutions, and clear wording across Overview and Play-by-play
- [x] 15. **Key moments and game clock** - key-moments view plus a richer clock and status for timeouts, TV timeouts, period ends, halftime, and final
- [x] 16. **Top performers** - leading players by key statistics from the box score
- [x] 17. **Shots and zones** - zone heat maps first, then a court shot chart once coordinates are verified
  - [x] 17a. **Zone heat map** - per-team half-court heat map of made/attempted and field-goal % by feed zone, free throws excluded
  - [x] 17b. **Court shot chart** - plot each shot by its coordinates (made dot, missed cross, per team) once coordinate orientation is verified
- [x] 18. **Overview page** - one page that shows all key game data together
- [x] 19. **Polling rate tuning** - supplementary endpoints every 1.5× the interval (default interval 10 s); failures back off 1.5× per consecutive failure up to 60 s core and 90 s supplementary, never below the normal wait; at most 10 games at once; a failed schedule read retries from 10 s, doubling up to 5 min
- [x] 20. **Express server** - replace the node:http request handler with Express to match production; Socket.IO, routes, and behavior unchanged
- [x] 21. **Finished game playback** - download a finished game's compact timeline once (cacheable, no socket) and play it in the browser with each viewer's own controls
- [x] 22. **Live change updates** - on join send the full state once, then only what changed per endpoint; nothing beyond keep-alive when nothing changes
- [x] 23. **Start-time scheduling** - read the season schedule once from the v2 games endpoint; poll each configured game from 10 minutes before its UTC start until 10 minutes after final; show "starts at" for games not yet open
- [x] 24. **Main dashboard** - one-screen desktop game dashboard from the layout sketch, each panel opening its own detail page
  - [x] 24a. **Dashboard layout and main header** - desktop grid that fits the viewport on load (home panels left, header and score evolution centre, away panels right); header with score, placeholder crests, period and clock, timeouts and TV timeouts, and an animated +1/+2/+3 under the team that scored
  - [x] 24b. **Key players and key plays** - per team: leaders in PTS, REB, AST (initials avatar, name, stat) and that team's recent baskets, timeouts, and technical, unsportsmanlike, and disqualifying fouls
  - [x] 24c. **Animated shooting panel** - per team, zone heat map by default and click to switch to the shot chart; new shots drop onto the court as O or X, zone numbers count up and fade in
  - [x] 24d. **Animated score evolution** - the score evolution chart animates as new points arrive
  - [x] 24e. **Detail pages** - each dashboard panel opens a full detail view; the current Overview content moves there
- [x] 25. **Recorded games 55–60 in playback** - a script that turns a live recording folder into a playback recording in data/, and playback mode serving every game found there, each with its own opening moment, selectable in the page
- [x] 26. **Live games strip** - replace the game dropdown with a strip of game tiles: team codes, score or start time, period and clock, a LIVE indicator while a game is in play, and Final when done; live games first, then upcoming by start time, then finished; click a tile to switch games; also used in playback
- [x] 27. **Unattended hosting** - one always-on server that discovers and collects games by itself and can be hosted for staging; reviewed design in `blueprint/reference/unattended-hosting.md`; a 403/429 still stops all polling until restart
  - [x] 27a. **Hosting configuration** - `--host`, `--port`/`PORT`, and `--public-origin` with a full normalized origin check for event streams, working with `--games`, so one game can be debugged on a host; `/healthz` for process health with no upstream calls; local defaults unchanged
  - [x] 27b. **Schedule cache and service status** - injectable clock, cached schedule kept through failed reads, retry from 60 s doubling to 1 h, configurable refresh, recorded halt details; `/api/status` and a `status` event; the page shows schedule loading, schedule retrying, and polling halted, including a halt before any game exists
  - [x] 27c. **Collection lifecycle** - per-game collection states (scheduled, collecting, excluded, finished, expired) applied every tick from the cached schedule, at most 12 games collected with due games ahead of finished ones, and a configurable maximum tracking time; tiles show excluded and expired games
  - [x] 27d. **Automatic discovery** - `--auto` lists games that started within the last 12 hours or start within the next 24 hours, keeps games being collected after they leave that window, removes others safely after in-flight work, follows a changing game list on the server and the page, shows a no-games state, and documents the unattended command
- [x] 29. **Backend and frontend folders** - move `server/`, `scripts/`, and `data/` into `backend/` and `src/`, `index.html`, and the Vite config into `frontend/`, each with its own `package.json` (ESM); `shared/` stays one folder both import; a root npm workspace runs them; `npm run dev` starts the backend API on 3001 and a separate Vite dev server for the page that proxies `/api`, as in the main project, with the same command-line options; tests stay one root suite; behavior, command-line options, and test results unchanged
- [x] 30. **Tooling alignment** - versions matching the main project (Vite 8, `@vitejs/plugin-react` 6, TypeScript 7 for all TypeScript code); oxlint with React hooks and refresh rules (ESLint's TypeScript parser does not support TypeScript 7); the backend compiled with `tsc` to `backend/dist` and started from there, replacing `tsx` at runtime; nodemon in dev restarting the backend on changes to `backend/src` and `shared/`, except in `--live` runs; the dev launcher exits non-zero when the page server fails (finding F-04); other main-project libraries are added by the features that first use them
- [x] 31. **Production theme** - daisyUI with the main project's current `index.css` (`dark-euroleague` theme; the user supplies a fresh copy when this starts, replacing the older `reference/production-index.css`) so both apps look the same; existing Tailwind tokens and custom classes mapped onto it without class-name collisions with daisyUI components; the current layout preserved
- [x] 32. **Database foundation** - `pg`, `drizzle-orm`, `drizzle-kit`, and `dotenv` in the backend; `DATABASE_URL` from `backend/.env` (Neon when hosted, local Postgres for development and tests, same driver); every table in one `live` Postgres schema; drizzle-kit limited to that schema (`schemaFilter`) with generated, reviewed migrations and never `push` against the shared database; playback mode and tests without database access still run with no database; `/healthz` makes no database calls
- [x] 33. **Live data tables** - the endpoint rows stored as tables keyed by season and game (game and header, quarter scores, team and player box lines, plays, shots, comparison), written only when an endpoint's data changes, in one transaction per game; live viewers keep receiving state from memory over SSE, so visitors never cause database reads
- [x] 34. **Restart recovery and finished games** - on start, games and their collection state are loaded from the database, so a restart or deploy resumes instead of rebuilding and does not repeat a final correction window; finished games are served from the database with their final state, so they stay available on the host where `data/` and `recordings/` do not exist; local `data/` playback is unchanged
- [x] 35. **Collector lease** - a one-row lease in the `live` schema so only one instance polls at a time, taken over safely when an overlapping deploy starts and released on shutdown
- [x] 36. **Team crests** - live runs read the clubs endpoint (api-live.euroleague.net/v2/competitions/E/seasons/<season>/clubs) once per season alongside the schedule and attach each team's crest link, joined on club code, to the game; the browser loads crests straight from the image server; a missing crest or failed image keeps the current placeholder; playback stays offline with placeholders
- [x] 28. **Hosted staging release** - one Render web service on the free instance type for now (it sleeps after about 15 minutes without visits, pausing collection until the next visit; always-on hosting comes with a later plan) that also serves the built frontend; a `render.yaml` Blueprint with build and start commands for the compiled backend, `DB_URL` as a secret, migrations in the start command before the server (Render runs pre-deploy commands only on paid instances), health check on `/healthz`, graceful shutdown on deploy or sleep that also closes the database pool, and SSE validated on the Render URL
- [ ] 37. **Cloudflare in front of staging** - once the user has a domain in Cloudflare: a proxied hostname for the Render service and SSE validated through Cloudflare (deferred from 28; the `onrender.com` URL cannot be proxied from the user's own Cloudflare account)
