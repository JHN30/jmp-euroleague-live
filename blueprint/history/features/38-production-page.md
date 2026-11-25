# Feature: Production page

**From build-plan:** feature 38
**Build attempt:** 1
**Branch:** feature/production-page
**Status:** verified

## Goal

The built page that fans see on Render carries no developer content. Source health and the playback tools exist only
in the dev build. Every fan-visible message uses plain words instead of internal terms such as polling, feed,
endpoint names, HTTP codes or raw error text, and honest states stay honest. Render runs with `NODE_ENV=production`.

## In scope

- **Dev-only views.**
  - `debugMode()` becomes `import.meta.env.DEV` only, and `?debug` is removed.
  - Source health and the Replay lab render only when `import.meta.env.DEV` is true, so the production bundle leaves
    them out.
  - The server refuses `--production` without `--live`. Playback is a development mode; the user confirmed on
    2026-11-25 that playback is dev-only. The new error says to use `npm run dev` for playback.
  - Production-build browser tests stop using `?debug`. They assert that the built page has neither Source health
    (with or without `?debug`) nor the Replay lab. The Source health checks move to the dev page server.
- **Fan-facing wording** for every string in the table under Data / contracts: service messages, phase labels,
  connection chip, page-heading chip, footer, scoreboard status lines, empty states, and dashboard and detail notes.
  Tooltips that only explain data reconciliation are removed.
- **Raw error text is never shown.** A failed games list or status read shows a plain message. The developer detail
  stays in the browser console in dev only.
- **Render with `NODE_ENV=production`.**
  - `render.yaml` sets `NODE_ENV: production`.
  - The build command becomes `npm ci --include=dev && npm run build`, so `tsc`, Vite and the `tsx` migration script
    are still installed.
  - The README "Deploying to Render" section and the AGENTS.md Commands lines are updated to match.
- **Docs:**
  - The README and AGENTS.md lines about `npm start` playback and `?debug` are updated.
  - `npm start` is documented as live-only.

## Out of scope

- Short club names and TV codes from the clubs list (39); any layout or width change (40).
- The JSON at `/api/status` and `/api/games`. It is not rendered for fans and remains the operator's diagnostic. Only
  the page's rendering of it changes.
- Removing playback from the dev build, the backend recorder, logs or recordings.
- New features, copy for marketing, or a legal disclaimer beyond the footer choice in Open questions.
- Cloudflare (37).

## Build loop

`workflow.stepReview` is `feature`: build every step, then present one review packet. Checkpoint commits are disabled,
and `/complete` makes the feature commit. Run only the tests related to each step while iterating. Run the full
`npm test` once at the end. The browser tests take about 7 minutes.

## Build steps

- [x] **1. Production means live.**
  - In `backend/src/options.ts`, parsing throws when `--production` is set without `--live`. The message is:
    `--production serves live games only; play recorded games with npm run dev`.
  - The `--help` text for `--production` says live only.
  - Update the README and AGENTS.md lines that describe `npm start` without `--live`.
  - *Done when* a new `tests/options.test.ts` case rejects `['--production']` with that message and accepts
    `['--production','--live','--games','48']`; `node --import tsx --test tests/options.test.ts` passes.

- [x] **2. Dev-only views.**
  - `frontend/src/debug.ts` returns `import.meta.env.DEV` only.
  - In `App.tsx`, `<ReplayLab>`, the Source health tab, its problem badge and the `dataChecks`/`problemCount` call sit
    behind that constant, so Vite removes them from the production bundle.
  - Rewrite the browser tests at `tests/browser.test.ts` around lines 365–415 and 925–968:
    - the production page (live mode) has no "Source health" tab and no "Replay lab", with and without `?debug`;
    - the same Source health assertions (tab, badge, panels) run on the dev page server (`server.page()` without
      `--production`).
  - *Done when* `npm run build` passes, `grep -c "Source health" frontend/dist/assets/*.js` finds 0 and
    `grep -c "Replay lab" frontend/dist/assets/*.js` finds 0 (each will be confirmed, not assumed), and the rewritten
    browser tests pass.

- [x] **3. Service and error messages.**
  - `frontend/src/lib/status.ts` uses the wording in the table.
  - `feed.ts` stores a plain message instead of `String(e)`, and logs the original with `console.error` only when
    `import.meta.env.DEV` is true.
  - Update `tests/status.test.ts` and the halt-text assertion near `tests/browser.test.ts:904`.
  - *Done when* the status and browser tests pass, and no rendered message contains `HTTP`, `polling`, `schedule E`,
    `Upstream` or `instance` (asserted in `status.test.ts`).

- [x] **4. Game-state wording.**
  - `format.ts`: the `waiting` phase label and the pre-open start line.
  - `strip.ts`: tile phase text.
  - `Header.tsx`: connection chip, its tooltip, and the `PageHeading` chip.
  - `Footer.tsx`.
  - `Scoreboard.tsx`: lines 201, 206, 302 and 305–308.
  - All follow the table. Update `tests/format.test.ts`, `tests/strip.test.ts` and the browser assertions on
    "Connected · updated", "Opens", "Polling opens" and "Awaiting feed" (around `tests/browser.test.ts:38-97, 137`).
  - *Done when* those tests pass, and the production page during a mocked live game shows none of: "Last valid
    response", "Polling", "Awaiting feed", "experimental demo", "research demo", or a season/game code pair like
    `E2026 / 48` (asserted in the production browser test from step 2).

- [x] **5. Panel notes and tooltips.** Reword or remove per the table in:
  - `DashboardTab.tsx` and `lib/lag.ts` (the "Updating" control and its notes);
  - `DetailPage.tsx`, `OverviewTab.tsx`, `BoxScoreTab.tsx`, `Evolution.tsx` and `charts.tsx`;
  - `RotationsTab.tsx` (remove the "Rebuilt … the box score says …" tooltip);
  - `TeamComparisonTab.tsx` (any visible hint naming a feed, such as "points by source" or graphic-feed wording; check
    the rendered text, not only comments).

  Update `tests/lag.test.ts` and any browser assertion on these strings.
  *Done when* the affected tests pass and a text search of `frontend/src/components` and `frontend/src/lib` finds no
  fan-rendered "feed", "Header" (as a data source), "endpoint" or "initialize". Strings that only Source health
  renders are exempt.

- [x] **6. Render in production mode.**
  - `render.yaml`: add `NODE_ENV: production` and change the build command to
    `npm ci --include=dev && npm run build`.
  - Update its comment, the README "Deploying to Render" section (replacing "do not set NODE_ENV=production") and
    the AGENTS.md Render line.
  - *Done when* a local `NODE_ENV=production npm ci --include=dev --dry-run` reports no packages removed (dev
    dependencies kept) and `npm run build` passes. Render itself is verified by the user after landing: the build log
    succeeds and the page shows no dev content.

- [x] **7. Final pass.**
  - Run `npm run typecheck`, `npm run lint`, `npm run build` and the full `npm test`.
  - In-memory smoke of the built page: `DB_TARGET=neon DB_URL= npm start -- --live --auto --season E2026
    --interval 10 --port 3099 --no-log --no-record`. Load `/` and `/?debug` and confirm neither shows Source health
    or Replay lab, and that the footer and chips use the new wording.
  - *Done when* every command passes, with output recorded in Implementation notes.

## Files / areas

- Backend: `backend/src/options.ts`.
- Frontend:
  - `frontend/src/debug.ts`, `App.tsx`, `feed.ts`;
  - `lib/status.ts`, `lib/format.ts`, `lib/strip.ts`, `lib/lag.ts`;
  - components `Header.tsx`, `Footer.tsx`, `Scoreboard.tsx`, `DashboardTab.tsx`, `DetailPage.tsx`, `OverviewTab.tsx`,
    `BoxScoreTab.tsx`, `Evolution.tsx`, `charts.tsx`, `RotationsTab.tsx`, `TeamComparisonTab.tsx`.
- Tests: `tests/options.test.ts`, `status.test.ts`, `format.test.ts`, `strip.test.ts`, `lag.test.ts`,
  `browser.test.ts`.
- Config and docs: `render.yaml`, `README.md`, `AGENTS.md`.
- `SourceHealthTab.tsx`, `ReplayLab.tsx`, `playback.ts` and `lib/health.ts` stay as they are. They remain dev-only, so
  their wording may stay technical.

## Data / contracts

No API, payload, schema or persisted-data change. The server option contract changes in one way: `--production`
requires `--live`.

Fan-facing wording. Times use the viewer's local `HH:MM`. Where a message has to say what is shown, `<start>` is the
existing `startText`.

| Where | Today | New |
|---|---|---|
| Halt (`status.ts`) | "Upstream access restricted: HTTP 429 from schedule E2026 at 19:02. All polling has stopped until the service is restarted." | "Live data is unavailable right now. Scores shown are the last ones received." |
| Halt, no games | "No games are being collected." | "No live games right now." |
| Schedule retry | "Schedule unavailable (<error>); retrying at 18:05." | "Today's games can't be loaded right now. Trying again at 18:05." (no error text) |
| Schedule loading / no fixtures | "Reading the season schedule…" / "No fixtures known yet." | "Loading today's games…" |
| Standby | "Another instance is collecting. This one takes over when it stops." | "Live games will appear shortly." |
| No games | "No games today." | unchanged |
| Games/status read failed (`feed.ts`) | raw `Error: …` | "Can't reach the live service. Retrying…" |
| Phase `waiting` (`format.ts`, tiles) | "Awaiting feed" | "Upcoming" |
| Pre-open line | "Polling opens 18:00:00" | removed; the existing "Starts <start>" stays |
| Connection chip, live | "Connected · updated 3s ago" / "Reconnecting…" | "Live" / "Reconnecting…" (no seconds, no tooltip) |
| Connection chip, ended | "Final · feed closed" / "Stopped · no final" / "Opens 18:30:00" | "Final" / "Updates stopped" / "Starts 18:35" (the game start, not the polling open) |
| Page-heading chip | "Live feed" · "E2026" | "EuroLeague 2026-27" (season `E2026` → `2026-27`) |
| Footer | "EuroLeague Live API · experimental demo · E2026 / 48" + "Standalone research demo" | "JMP LIVE" mark only (see Open questions) |
| Scoreboard stale | "Feed delayed" | "Data delayed" |
| Scoreboard status tooltip | "Derived from the latest play-by-play event…" | removed |
| Scoreboard venue fallback | "Waiting for the live feed to initialize" | "Game details appear shortly before tip-off" |
| Scoreboard footer | "Last valid response 18:42:10 · 4s ago" | removed |
| Lag control (`DashboardTab`, `lag.ts`) | "Updating" + "<TEAM>: Play-by-play has not caught up with the score yet" | "Catching up" + "Some stats are still updating" |
| Detail notes | "Independent feeds can update at different times", "carried to/follows the latest reported score" | "Some figures may update a few seconds apart"; the score notes removed |
| Pre-game empty states | "Waiting for the game header.", "Waiting for box score data. Last valid statistics are retained during interruptions.", "Waiting for scoring progression", "Waiting for period scores", "Waiting for box score and play-by-play data" | "Not available yet." or, for box score and play-by-play, "Appears once the game starts." |
| Play-by-play pre-game | "Play-by-play will appear when the feed initializes." | "Play-by-play appears once the game starts." |
| Overview note | "Box score totals, team fouls from Header; a dot marks the better side" | "A dot marks the better side" |
| Box score legend | "… Flags can remain set after the game." | that sentence removed |
| Rotations tooltip | "Rebuilt 21:30 (+0:42); the box score says 22:12" | removed |

Unchanged on purpose: "No games today.", "Finalizing", "Final", "Live", "N without a location not shown", "Round 12 ·
Game 54", the "Details" buttons, and the `#/dashboard/<view>` links.

## Testing

- **Unit:** `options`, `status`, `format`, `strip` and `lag` tests, updated as above.
- **Browser** (`node --import tsx --test tests/browser.test.ts`, needs Chrome or Edge):
  - production page with no dev views and no dev wording;
  - Source health on the dev page.
- **Final:** `npm run typecheck`, `npm run lint`, `npm run build`, `npm test`. Verify is not configured.
- **Not claimed:** Render behaviour with `NODE_ENV=production`. The user observes it after the push.

## Notes for the AI

- Gate dev views on the `import.meta.env.DEV` constant directly (or `debugMode()` returning only it), so the bundle
  check in step 2 can prove they are gone. Do not add a runtime flag, an environment variable or a server endpoint for
  this.
- Keep the honest states. Plain wording must not hide a halt, a delay or a missing game.
- Never read `backend/.env`. Local live runs set `DB_TARGET=neon DB_URL=`.
- If a string in the table turns out to be rendered only by Source health or playback, leave it and note that.

## Open questions

- **Footer:** Should the footer carry a line such as "Unofficial · not affiliated with EuroLeague Basketball"? Until
  you decide, it shows only the JMP LIVE mark, which is easy to extend later.

## Implementation notes

- 2026-11-25, evidence:
  - `npm run typecheck` passed, `npm run lint` passed (exit 0; warnings only, all in files this feature did not touch),
    and `npm run build` passed.
  - The full `npm test` passed: 407 of 407, none skipped.
  - Bundle check over `frontend/dist/assets/*.js`: 0 matches each for "Source health", "Replay lab", "Last valid
    response", "Polling opens", "experimental demo", "research demo" and "Awaiting feed".
  - In-memory smoke of the built server (`DB_TARGET=neon DB_URL=`): log `Database: none (in memory only)`;
    `/healthz` `{"ok":true}`; `/` and `/?debug` 200.
  - Plain `npm start` exits 1 with "--production serves live games only; play recorded games with npm run dev".
  - `NODE_ENV=production npm config get omit` is `dev`; with `--include=dev` it is empty (npm 11.6.0), so Render
    still installs dev dependencies.
- Mechanical additions beyond the listed files, all forced by the spec's contracts:
  - `frontend/src/debug.ts` was removed; `frontend/src/vite-env.d.ts` keeps the Vite type reference. Each dev gate is
    `import.meta.env.DEV`, so the build drops the code.
  - Playback-only messages in `App.tsx`, the playback hook's activation in `playback.ts`, and the Header playback chip
    are gated the same way.
  - Tests that started playback with `--production` (`tests/http.test.ts`, `tests/transport.test.ts`,
    `tests/live-transport.test.ts`) now run playback on the dev server. The compiled-backend test checks the refusal.
    The production HTTP contract runs live with the mock upstream.
  - Game-strip tile text that fans see: "Not collected · limit 12" became "Not followed live" (the limit is actually
    10), and "Stopped · no final" became "Updates stopped", matching the chip.
  - `feed.ts` clears the "Can't reach the live service. Retrying…" message when a later list read succeeds, so the
    message stays true.
- Left on purpose:
  - Rotations still colours a player's minutes in warning when the rebuilt minutes differ from the box score, and
    states "N players differ from the box score". That is a reconciliation detail outside this spec's table. It is
    worth a look in 40 or a `/fix`.
  - `lib/lag.ts` messages are unchanged but no longer rendered; the dashboard shows "Catching up".
- An earlier full run had one failure in "an unknown DB_TARGET stops a --live run before it serves" ("the server
  started"). It passed in the two runs after, with no related change. It may be timing-dependent; watch for it.
- 2026-11-25, user-requested addition: every startup failure prints one line and exits 1. That covers an invalid
  option, the `--production` refusal, a missing recording, an unreachable database, and a port in use ("Port <n> on
  <host> is already in use: stop the other server or choose another --port").
  - Implementation: a startup-only `uncaughtException` handler in `backend/src/index.ts`, removed once the server
    listens, so later crashes keep their full report.
  - Tests: `tests/http.test.ts` asserts the exact one-line stderr for the refusal and for a busy port.
  - Results: `options`, `http` and `database` tests pass (18, 11, 36); typecheck and build pass.


<!-- blueprint:completion {"schemaVersion":2,"specBytes":16346,"specSha256":"1ee4c2caac6a97294dd88f766c72f35d2b079d19c9beef0f8a974bb5f016bb42","branch":"refs/heads/feature/production-page","head":"483c1a3bc3bf66f02136d559e5f3d3d63db459bf","baseRef":"refs/heads/main","baseCommit":"483c1a3bc3bf66f02136d559e5f3d3d63db459bf","sourceTree":"96bb6af358741e094ebafe1fd7c003044cfd4bf9","landing":"local-merge","absentOptional":[]} -->
