# Coding Standards

> Conventions for the JMP Live EuroLeague demo: a Node.js + Express server pushing Server-Sent Events and a
> React 19 + Vite frontend, all TypeScript. These describe what the code does today.

## TypeScript

- `strict` mode (see `tsconfig.json`); `npm run typecheck` must stay clean
- ES modules everywhere (`"type": "module"`); relative imports include the `.ts`/`.tsx`
  extension (`allowImportingTsExtensions`)
- No `any`; use `unknown` at untrusted boundaries (upstream JSON, event stream payloads) and
  narrow it
- Shared data shapes live in `shared/model.ts` and are imported by both server and client;
  change the contract there, not with local copies

## Formatting

- Formatted code going forward: multi-line, 2-space indent, semicolons, double quotes,
  trailing commas, about 120 columns, matching `server/index.ts`.
- `server/live.ts`, `server/state.ts`, `server/adapters.ts`, `server/recordings.ts`,
  and most tests still use a dense one-line style. Reformat a dense file as
  part of the feature that substantially changes it; do not reformat untouched files.
- No formatter is installed. Adding one (for example Prettier) is a separate,
  explicit decision.

## Project Structure

- `server/index.ts` - entry point: CLI parsing, the Express app (routes, Vite/static serving),
  logging, startup
- `server/live.ts` - upstream fetching, scheduling, backoff, request log lines, start-time gating
- `server/schedule.ts` - the season schedule read (game code to UTC start)
- `server/adapters.ts` - raw endpoint JSON to normalized models; throws on unusable data
- `server/state.ts` - `GameStore`: retention, source health, phase derivation
- `server/recordings.ts` - loading `data/` recordings and their opening moments
- `server/routes/games.ts` - the game list and finished-game timelines
- `server/routes/events.ts` - the per-game event stream (snapshot, updates, game list, ping) while the game is
  polled; outside that window it sends the state once and `end`
- `server/recorder.ts` - research-monitor CSV and snapshot recording
- `shared/model.ts` - types and endpoint list shared with the client
- `src/main.tsx` - entry only (mounts `<App/>` in StrictMode, imports `index.css`)
- `src/App.tsx` - layout, tab state, composition
- `src/feed.ts` - the `useGameFeed` hook: the game list and an `EventSource` per live game (connection, snapshots, recovery)
- `src/components/` - one file per view or piece (`Scoreboard`, `OverviewTab`, `SourceHealthTab`, `charts`, `ui`, ...)
- `src/lib/` - pure helpers (`format.ts`) and shared utility class strings (`styles.ts`)
- `src/index.css` - Tailwind import, `@theme` tokens, base and component layer
- `reference/production-index.css` - the production stylesheet, a design reference only (never imported)
- `tests/` - `*.test.ts` plus `tests/support/` helpers (mock upstream, server spawner,
  browser driver)
- `data/` - bundled recording fixture

## Server and Data Flow

- HTTP routes are Express routes on the `app` in `server/index.ts`, registered before the Vite/static
  middleware and the 404 handler. Vite HMR shares the same `http` server. Add middleware
  only for a current requirement.
- The server is authoritative. Browsers never call EuroLeague; they receive complete
  `GameState` snapshots for the game room they watch.
- Upstream access is limited to the seven `https://live.euroleague.net/api/` endpoints
  in `shared/model.ts`. Do not add other EuroLeague APIs without an explicit decision.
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

- New flags or options go into the `flags`/`options` sets in `server/index.ts`. Unknown
  arguments and missing values are errors, never silent defaults.
- Server output goes through `log()` (or the `Poller` `log` parameter) so it reaches
  both the terminal and the live log file. Lines start with an ISO UTC timestamp.

## React

- Function components and hooks, one view per file under `src/components/`.
- Component files export only components so React fast refresh (`@vitejs/plugin-react`)
  can hot-swap them; put constants and helpers in `src/lib/`.
- Pure logic goes in `src/lib/` with no `EventSource` or DOM imports, so `node:test` can import it.
- `React.StrictMode` is on: every effect must subscribe and unsubscribe symmetrically
  (event streams, DOM listeners, timers).
- One `EventSource` for the selected live game. Never reload the page to recover state; open
  a new stream instead, which starts from the full state.
- Display feed values as reported (clock, scores); never simulate or count down locally.

## Styling

- Tailwind v4 through `@tailwindcss/vite`, no daisyUI. Follow the production look in
  `reference/production-index.css`.
- Use the production token names from `@theme` in `src/index.css` (`bg-base-100`,
  `border-base-300`, `text-primary`, `text-secondary`, `rounded-box`, `rounded-field`, ...).
  Home team is `primary` (orange), away team is `secondary` (cyan).
- Prefer utilities. Add to the `@layer components` block only for pseudo-elements, gradients,
  `color-mix`, or rules shared across many elements (`app-shell`, `panel`, `eyebrow`,
  `micro-label`, `tab-strip`, `data-table-sticky`, `viz-svg`).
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
  browser test use the compiled `dist/` frontend.
- Test files live in `tests/` (not next to source), named `*.test.ts`.
- **What to test:** adapters, store/phase logic, scheduling and backoff, CLI behavior,
  logging and recording output, and event stream delivery (read with `tests/support/events.ts`). Use `tests/pipeline.test.ts` for
  pure logic and the spawned-server tests for integration.
- Tests must never contact EuroLeague. Live-mode tests spawn the real server through
  `tests/support/server.ts`, which preloads `tests/support/mock-upstream.ts`
  (`MOCK_UPSTREAM_PATTERN` gives deterministic change/same/empty/HTTP sequences).
- Spawned live servers pass `--no-log --no-record` (or a temporary `--record-dir`) so
  tests do not write into `logs/` or `recordings/`.
- The recording in `data/E2026-66.json.gz` is the main fixture for real payloads; the tests that read every recording expect games 66 and 86 to 90 in `data/`.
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
