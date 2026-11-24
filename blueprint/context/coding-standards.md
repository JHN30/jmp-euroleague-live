# Coding Standards

> Conventions for the JMP Live EuroLeague demo: a Node.js + Express server pushing Server-Sent Events and a
> React 19 + Vite frontend, all TypeScript (TypeScript 7). These describe what the code does today.

## TypeScript

- `strict` mode (see `tsconfig.json`); `npm run typecheck` (TypeScript 7) and `npm run lint` (oxlint, frontend) must stay
  clean. A lint rule is disabled inline only with `oxlint-disable-next-line <rule> -- <reason>` when following it would
  change behavior
- The backend is compiled by `backend/tsconfig.json` (`rewriteRelativeImportExtensions`) to `backend/dist/`; the entry
  is `backend/dist/backend/src/index.js` because `shared/` is compiled with it. Tests, the offline scripts, and dev
  still run the sources through `tsx`
- ES modules everywhere (`"type": "module"`); relative imports include the `.ts`/`.tsx`
  extension (`allowImportingTsExtensions`)
- No `any`; use `unknown` at untrusted boundaries (upstream JSON, event stream payloads) and
  narrow it
- Shared data shapes live in `shared/model.ts` and are imported by both server and client;
  change the contract there, not with local copies

## Formatting

- Formatted code going forward: multi-line, 2-space indent, semicolons, double quotes,
  trailing commas, about 120 columns, matching `backend/src/index.ts`.
- `backend/src/live.ts`, `state.ts`, `adapters.ts`, `recordings.ts`,
  and most tests still use a dense one-line style. Reformat a dense file as
  part of the feature that substantially changes it; do not reformat untouched files.
- No formatter is installed. Adding one (for example Prettier) is a separate,
  explicit decision.

## Project Structure

An npm workspace with two packages, `backend/` and `frontend/`; the root holds the lockfile, `tsconfig.json`,
`dev.ts`, `shared/`, and `tests/`. Dependencies belong in the package that uses them.

- `dev.ts` - `npm run dev`: parses the options with the backend's `parseOptions`, spawns the backend, starts the Vite
  page server, and stops both
- `backend/src/index.ts` - entry point: CLI parsing, the Express app (API routes; `frontend/dist` with `--production`),
  logging, startup
- `backend/src/live.ts` - upstream fetching, scheduling, backoff, request log lines, start-time gating
- `backend/src/schedule.ts` - the season schedule read (game code to UTC start)
- `backend/src/adapters.ts` - raw endpoint JSON to normalized models; throws on unusable data
- `backend/src/state.ts` - `GameStore`: retention, source health, phase derivation
- `backend/src/recordings.ts` - loading `backend/data/` recordings and their opening moments
- `backend/src/routes/games.ts` - the game list and finished-game timelines
- `backend/src/routes/events.ts` - the per-game event stream (snapshot, updates, game list, ping) while the game is
  polled; outside that window it sends the state once and `end`
- `backend/src/recorder.ts` - research-monitor CSV and snapshot recording
- `backend/scripts/` - `record.ts` and `inventory.ts` (offline tools)
- `backend/src/db/` - Postgres: `env.ts` (`DB_TARGET`, `DB_URL`, `LOCAL_DB_URL` from `backend/.env`; nothing else is
  read), `schema.ts` (the `live` schema; every table goes in it), `migrate.ts` (migrations, pending check, startup
  connection), `rows.ts` (game state to table rows and their diff; pure, tested against the schema), `writer.ts` (changed
  rows only, one transaction per game, parameterized SQL; never reads for viewers); `backend/drizzle/` holds the reviewed SQL and `backend/drizzle.config.ts` limits drizzle-kit to `live`
- `backend/src/paths.ts` - `backendRoot`, the backend package folder, for source and compiled runs
- `shared/model.ts` - types and endpoint list shared with the client
- `frontend/dev-server.ts` - `startPage`: the Vite dev server with the `/api` proxy, used by `dev.ts` and the tests
- `frontend/vite.config.ts` - Vite config and the `/api` proxy (port 3001 when run alone)
- `frontend/src/main.tsx` - entry only (mounts `<App/>` in StrictMode, imports the fonts and `index.css`)
- `frontend/src/App.tsx` - layout, tab state, composition
- `frontend/src/feed.ts` - the `useGameFeed` hook: the game list and an `EventSource` per live game (connection, snapshots, recovery)
- `frontend/src/components/` - one file per view or piece (`Scoreboard`, `OverviewTab`, `SourceHealthTab`, `charts`, `ui`, ...)
- `frontend/src/lib/` - pure helpers (`format.ts`, `theme.ts`) and shared utility class strings (`styles.ts`)
- `frontend/src/index.css` - Tailwind and daisyUI, the production themes, base and component layer
- `reference/production-index.css` - the main app's current stylesheet, a design reference only (never imported)
- `tests/` - `*.test.ts` plus `tests/support/` helpers (mock upstream, server spawner with the dev page server,
  browser driver)
- `backend/data/` - bundled recording fixture

## Server and Data Flow

- HTTP routes are Express routes on the `app` in `backend/src/index.ts`, registered before the static
  middleware (production only) and the 404 handler. In dev the backend serves only the API; the page comes from the
  Vite dev server, which proxies `/api` and rewrites only its own `Origin` to the backend's. Add middleware
  only for a current requirement.
- The server is authoritative. Browsers get game data only from this server: complete
  `GameState` snapshots for the game room they watch. The one exception is crest images,
  which the score header loads straight from the image server named in the clubs list;
  the server never downloads or proxies them.
- Upstream API access is limited to the seven `https://live.euroleague.net/api/` endpoints
  in `shared/model.ts`, plus the v2 season schedule (`…/seasons/<season>/games`) and clubs
  list (`…/seasons/<season>/clubs`), both read by the single `Poller` on its schedule cycle.
  Do not add other EuroLeague APIs without an explicit decision.
- Upstream request volume must not depend on visitor count. All polling goes through
  the single `Poller`.
- A 403 or 429 stops all polling for every game. Never add automatic retries after an
  access restriction.
- Never replace last valid data with an empty, malformed, or schema-invalid response.
  Adapters throw; the store records the failure as source health.
- `checkedAt` changes on every response, `validAt` on every usable response, and
  `changedAt` only when normalized data differs. Keep those meanings stable.
- New behavior that changes cadence, request volume, or logging must show up in the
  terminal log so it is visible during live runs.

## CLI and Logging

- New flags or options go into `parseOptions` in `backend/src/options.ts`. Unknown
  arguments and missing values are errors, never silent defaults.
- Server output goes through `log()` (or the `Poller` `log` parameter) so it reaches
  both the terminal and the live log file. Lines start with an ISO UTC timestamp.

## React

- Function components and hooks, one view per file under `frontend/src/components/`.
- Component files export only components so React fast refresh (`@vitejs/plugin-react`)
  can hot-swap them; put constants and helpers in `frontend/src/lib/`.
- Pure logic goes in `frontend/src/lib/` with no `EventSource` or DOM imports, so `node:test` can import it.
- `React.StrictMode` is on: every effect must subscribe and unsubscribe symmetrically
  (event streams, DOM listeners, timers).
- One `EventSource` for the selected live game. Never reload the page to recover state; open
  a new stream instead, which starts from the full state.
- Display feed values as reported (clock, scores); never simulate or count down locally.

## Styling

- Tailwind v4 through `@tailwindcss/vite` with daisyUI 5 and the main app's two themes, copied verbatim from
  `reference/production-index.css`: `dark-euroleague` (the default) and `light-euroleague`. The header's toggle sets
  `data-theme` on `<html>` and stores it under `jmp-live-theme` (`lib/theme.ts`; `index.html` applies it before paint).
  Never hard-code a colour: every colour comes from a theme token, so both themes work.
- Use the theme's token utilities (`bg-base-100`, `border-base-300`, `text-primary`, `text-secondary`, `rounded-box`,
  `rounded-field`, ...). Panels (`base-100`) are lighter than the page (`base-200`). Home team is `primary` (orange),
  away team is `secondary` (cyan).
- Type follows production: Inter Variable for text, Barlow Condensed 700 (`font-display`) through the type roles
  `page-title`, `panel-title`, `subhead`, `eyebrow`, `micro-label`, and `stat-value` (a big number; its size is a
  utility at the call site). No `font-black`.
- Never give an element a daisyUI component class name for a demo pattern: the tab strips' buttons are `strip-tab`, not
  `tab`. daisyUI's stat component is excluded so production's `stat-value` role applies.
- Prefer utilities. Add to the `@layer components` block only for pseudo-elements, gradients,
  `color-mix`, or rules shared across many elements (`app-shell`, `panel`, the type roles,
  `tab-strip`, `data-table-sticky`, `viz-svg`).
- Readable text never below 60% opacity (`text-base-content/60`); 65 for secondary, 70 for body.
- Mobile first with three layouts: base, `sm` (40rem), `lg` (64rem). Page gutter
  `p-3 sm:p-5 lg:p-8`, panels `p-4 sm:p-5`. No horizontal page scroll at 390px; wide tables
  scroll inside their panel with the first column pinned.
- Inline styles only for data-driven values (for example bar widths).
- Browser tests select elements by `data-testid` or role, never by styling classes.

## Error Handling

- The event stream answers a request it refuses with a status and `{ error: "message" }` (400, 403, 404).
- Upstream and parsing failures become source state and log lines, not thrown server
  errors.
- Startup configuration errors throw with a message that says how to fix the command.

## Testing

`npm test` runs `node --import tsx --test tests/*.test.ts`, so **tests are a gate for
logic-bearing steps** (the opt-in switch is the `Test` command in `AGENTS.md`).

- Run `npm run build` before `npm test`: the transport test and the restart
  browser test use the compiled `frontend/dist/`; the other browser tests open the page through `page()`, which starts the Vite dev server.
- Test files live in `tests/` (not next to source), named `*.test.ts`.
- **What to test:** adapters, store/phase logic, scheduling and backoff, CLI behavior,
  logging and recording output, and event stream delivery (read with `tests/support/events.ts`). Use `tests/pipeline.test.ts` for
  pure logic and the spawned-server tests for integration.
- Tests must never contact EuroLeague. Live-mode tests spawn the real server through
  `tests/support/server.ts`, which preloads `tests/support/mock-upstream.ts`
  (`MOCK_UPSTREAM_PATTERN` gives deterministic change/same/empty/HTTP sequences).
- Spawned live servers pass `--no-log --no-record` (or a temporary `--record-dir`) so
  tests do not write into `backend/logs/` or `backend/recordings/`.
- The recording in `backend/data/E2026-66.json.gz` is the main fixture for real payloads; the tests that read every recording expect games 66 and 86 to 90 in `backend/data/`.
- A step that adds in-scope logic ships a passing test in the same diff; `npm test`
  must be green before the step is approved and before `/complete`.
- An empty suite should fail, not pass, so "no tests ran" never looks like "passed".

## Browser Verification

- `tests/browser.test.ts` drives the real React app in headless Chrome through
  `tests/support/browser.ts` (Chrome DevTools Protocol, no extra dependency). It runs
  in `npm test` and skips when no Chrome, Edge, or Chromium is found (`CHROME_PATH`
  overrides).
- Assert on rendered DOM and on page navigations (no reloads) for live-update behavior.
- Use dev mode to cover StrictMode and Vite, and `--production` when Vite's own reload
  would hide the behavior under test.
- It does not prove visual fidelity; use screenshots or manual review for layout work.

## Code Quality

- No commented-out code unless specified
- No unused imports or variables
- Keep functions under 50 lines when possible
- No new dependency when Node, the browser, or an installed package already covers it

## Comments

Write code that explains itself; comment only what the code cannot say.
Over-commenting is a common AI tell, so resist it.

- Comment the **why**, not the **what**. Delete any comment that restates the code.
- No banner/header blocks, section dividers, or step-by-step narration of obvious
  code. A file does not need a comment announcing each region.
- A comment earns its place only when it captures something the code can't: a
  non-obvious decision, a gotcha or workaround, why a value is what it is, or a
  link to a spec or issue.
- Prefer self-documenting names and small functions over explanatory comments.
- Keep doc comments minimal: a one-line purpose on an exported type or function is
  plenty; don't write JSDoc that just repeats the signature.
- When in doubt, leave the comment out.

## Writing

- No em dashes (U+2014) in generated content: docs, comments, commit messages,
  READMEs, specs. They read as AI-generated.
- Use a hyphen for `term - description` separators; rephrase prose with commas,
  parentheses, or a colon. Avoid en dashes and the ellipsis character too.
