# Feature: Tooling alignment

**From build-plan:** feature 30
**Build attempt:** 1
**Branch:** feature/tooling-alignment
**Status:** verified

## Goal

Bring the tooling to the main JMP project's versions and shape, so later features (theme, database, Render) start
from the same base: Vite 8 with `@vitejs/plugin-react` 6, TypeScript 7 for all TypeScript code, a linter with React
hooks and refresh rules, a compiled backend that runs without `tsx` in production, and nodemon restarting the backend
in dev. Linting uses oxlint because `typescript-eslint`, which ESLint needs for TypeScript, supports TypeScript only up
to 6.0 (user decision, 2026-11-23). The frontend stays TypeScript. No page, API, option, or log behavior changes, except
the dev restart and launcher exit code described below.

## In scope

- **Versions** (ranges as in the main project; `npm install` picks the latest within them):

  | Package | Where | From | To |
  |---|---|---|---|
  | `vite` | frontend | `^7.1.0` | `^8.3.0` |
  | `@vitejs/plugin-react` | frontend | `^5.2.0` | `^6.1.1` |
  | `tailwindcss`, `@tailwindcss/vite` | frontend | `^4.3.3` | unchanged range (already compatible with Vite 8) |
  | `typescript` | root | `^5.9.0` | `^7.0.2` |
  | `oxlint` | frontend (dev) | — | latest `^1` |
  | `nodemon` | backend (dev) | — | `^3.1.14` |
  | `tsx` | root, backend (dev) | `^4.20.0` | `^4.23.13` (kept for tests, the offline scripts, `dev.ts`, and nodemon) |

  Peer dependencies `npm install` reports for `@vitejs/plugin-react` 6 (for example the optional Babel and React
  Compiler peers) are added only if the build actually needs them.
- **TypeScript 7:** the root `tsconfig.json` keeps checking `dev.ts`, `backend/src`, `backend/scripts`, `frontend/src`,
  the frontend tooling files, `shared`, and `tests`. Options TypeScript 7 rejects or renames are adjusted with no change
  in strictness. `npm run typecheck` uses TypeScript 7's `tsc`.
- **oxlint** (frontend, as the main project lints its frontend):
  - `npm run lint` at the root runs oxlint over `frontend/` with a committed config file that enables the correctness
    defaults plus the React hooks rules (rules of hooks, exhaustive deps) and the React refresh rule
    (only-export-components), as errors.
  - Existing code is brought to zero lint errors. A violation is fixed when the fix keeps behavior; a rule hit that
    would need a behavior change (for example an intentionally omitted effect dependency) gets a one-line inline
    disable with the reason, and every such disable is listed in the review packet.
  - The backend, `shared/`, and tests are not linted, matching the main project.
- **Compiled backend:**
  - `backend/tsconfig.json` (extends the root options, overrides `noEmit`) emits ES2022 ESM JavaScript to
    `backend/dist` with `rewriteRelativeImportExtensions`, so `.ts` imports become `.js`. Its root is the repository
    root because the backend imports `shared/model.ts`, so the entry is `backend/dist/backend/src/index.js` and the
    shared module `backend/dist/shared/model.js`. (The plan's `node dist/index.js` is not reachable without moving
    `shared/`; this layout keeps `shared/` where it is.) Only `backend/src` and `shared` are compiled; the offline
    scripts keep running with `tsx`.
  - Backend scripts: `build` (`tsc -p tsconfig.json`), `start` (`node dist/backend/src/index.js --production`), `dev`
    (source with `tsx`, for nodemon). The root `build` runs typecheck, the backend build, then the frontend build;
    `npm start` (root) runs the compiled backend.
  - `backend/src/index.ts` finds the backend package folder the same way from source and from `dist/` (walk up from
    `import.meta.url` to the folder whose `package.json` is named `backend`), so `data/`, `logs/`, a relative
    `--record-dir`, and `../frontend/dist` resolve to the same places as today.
- **nodemon in dev:** `dev.ts` runs the backend through nodemon (its Node API, no shell quoting) watching `backend/src`
  and `shared` for `.ts` changes, with the same arguments, in every mode except `--live`, where the backend runs once
  with no automatic restart (user decision: a restart during a game drops live state and re-polls EuroLeague).
  Changes print nodemon's usual restart line. A crash in nodemon mode waits for the next file change, as nodemon does;
  option errors and `--help` still exit before anything starts. Ctrl+C stops nodemon, the backend, and Vite.
- **F-04 (from the feature 29 review):** when the page server fails to start, the launcher stops the backend and
  exits non-zero on every platform (the catch sets the exit code; the backend exit handler keeps it).
- **Docs:** README and the AGENTS.md Commands section (`Lint: npm run lint`, the compiled `npm start`, nodemon in dev,
  TypeScript 7) and the coding-standards tooling notes.

## Out of scope

- ESLint, `typescript-eslint`, or any JavaScript conversion of the frontend.
- Linting the backend, `shared/`, or tests; formatting tools.
- Main-project runtime libraries (TanStack Query, Zustand, React Router, Motion, Chart.js, icons, fonts), daisyUI (31),
  database work (32 to 35), Render configuration (28), and a `Verify` script or CI (`/ci`).
- Moving `shared/` into a package to shorten the compiled entry path.
- Any change to API, events, options, log lines, or UI.

## Build loop

`workflow.stepReview` is `feature`: implement all steps, running each step's checks, then present one review packet
for the whole feature. `workflow.checkpointCommits` is `disabled`: no commits between steps; `/complete` creates the
single feature commit. Each step leaves `npm run dev`, `npm run build`, and the tests working.

## Build steps

1. [x] **Vite 8 and plugin-react 6.** Upgrade the frontend packages and adjust `frontend/vite.config.ts` and
   `frontend/dev-server.ts` only where Vite 8 requires it (check that `server.cors: false`, the proxy `configure` hook,
   the `proxyReq` Origin rewrite, and the test-only watch setting still behave the same).
   Done when `npm install` completes, `npm ls --workspaces` exits 0 (also settles F-05), `npm run build` writes
   `frontend/dist`, the built CSS keeps every class (selector diff against the pre-upgrade build shows nothing
   missing), and `tests/http.test.ts` and `tests/browser.test.ts` pass.
2. [x] **TypeScript 7.** Upgrade `typescript` and `tsx`; adjust `tsconfig.json` only for options TypeScript 7 requires.
   Done when `npm run typecheck` passes with TypeScript 7 (`npx tsc -v` reports 7.x) and the non-browser tests pass.
3. [x] **oxlint.** Add oxlint, its config, and the root `lint` script; confirm its React plugin provides the hooks and
   refresh rules named above; fix violations as described.
   Done when `npm run lint` exits 0, a deliberately broken hook call in a scratch copy outside `frontend/src` is
   reported (rule wiring proven, scratch removed), and the inline disables, if any, are listed.
4. [x] **Compiled backend.** Add `backend/tsconfig.json`, the package-root lookup in `backend/src/index.ts`, and the
   build and start scripts.
   Done when `npm run build` writes `backend/dist/backend/src/index.js`; `npm start` (compiled, from the root) serves
   the page and API on 3001 with the same startup lines; `npm start -- --help` and `npm start -- --games 999` behave as
   today; no `tsx` is loaded in that process (started with plain `node`); a new test in `tests/http.test.ts` starts the
   compiled entry in production mode (skipped when not built) and checks `/healthz`, `/api/games`, and `/`; and the
   source-run tests still pass.
5. [x] **nodemon and F-04.** Run the backend through nodemon in `dev.ts` except with `--live`; fix the launcher exit code.
   Done when, by hand: `npm run dev` restarts the backend after a save in `backend/src` (restart line printed, page
   reconnects), `npm run dev -- --live …` under the mock-upstream preload does not restart on a save, `--help` and an
   invalid option still exit at once, Ctrl+C stops everything; and a page-server start failure (for example
   `--port` free but Vite's port blocked with `strictPort` in a scratch run) exits non-zero.
6. [x] **Docs and full run.** Update README, AGENTS.md Commands, and coding-standards.
   Done when `npm run lint`, `npm run typecheck`, `npm run build`, then `npm test` all pass, with no fewer passing tests
   than the 324 on `main`.

## Files / areas

- Edited: root `package.json` and `package-lock.json`, `backend/package.json`, `frontend/package.json`, `tsconfig.json`,
  `dev.ts`, `frontend/vite.config.ts` and `frontend/dev-server.ts` (only if Vite 8 requires), `backend/src/index.ts`
  (package-root lookup), `frontend/src/**` (lint fixes only), `tests/http.test.ts` (compiled-entry test), `README.md`,
  `AGENTS.md` (Commands), `blueprint/context/coding-standards.md`.
- New: `backend/tsconfig.json`, the oxlint config file at the root or in `frontend/`.
- Unchanged: `shared/model.ts`, API routes, options parsing, the test harness (tests keep running source through `tsx`).

## Data / contracts

- No API, event, option, stored-data, or UI change.
- Commands: `npm run dev` (two servers; nodemon restarts the backend on source changes except in `--live`),
  `npm start` (compiled backend, one port), `npm run build` (typecheck, backend build, frontend build),
  `npm run lint` (new), `npm run typecheck`, `npm test`, `npm run record`, `npm run inventory` (unchanged).
- Compiled layout: `backend/dist/backend/src/index.js` entry, `backend/dist/shared/model.js`; `backend/dist/` is
  git-ignored by the existing `dist/` pattern.
- Launcher exit codes: the backend's own code, or non-zero when the page server fails to start.

## Testing

- No Verify command is configured. Each step runs its named checks (only the related tests, per project preference);
  the full `npm run build` + `npm test` runs once in step 6.
- New test: the compiled entry in production mode (`tests/http.test.ts`, skipped when `backend/dist` is missing).
- nodemon and launcher behavior are checked by hand in step 5; a test is added only if one proves fragile.

## Notes for the AI

- TypeScript 7 is the native compiler. If it rejects an option the code relies on (`allowImportingTsExtensions`,
  `rewriteRelativeImportExtensions`, `moduleResolution: "Bundler"`), stop and report rather than loosening strictness.
- Vite 8 bundles with Rolldown; compare the built CSS selector set before and after step 1 as in feature 29.
- oxlint's React rules live in its `react` plugin; enable them by name in the config rather than relying on category
  defaults, and verify the names against `npx oxlint --rules` in step 3.
- nodemon's Node API (`require("nodemon")`/`import nodemon`) runs the child itself; keep `dev.ts`'s Windows Ctrl+C
  handling (no forwarded SIGINT on win32) and the exit-code propagation.
- Do not upgrade React, Express, or `@types/*` beyond what the listed upgrades require.


<!-- blueprint:completion {"schemaVersion":2,"specBytes":10922,"specSha256":"63aff3b27411cb6faf9abb30d170bd9a11fbc9231070e49085e0a242c941a048","branch":"refs/heads/feature/tooling-alignment","head":"921ddf1ce742be156ea4a65f342db8ed5304055b","baseRef":"refs/heads/main","baseCommit":"921ddf1ce742be156ea4a65f342db8ed5304055b","sourceTree":"905cace48f4b5f554627cde44371788f0508c45a","landing":"local-merge","absentOptional":[]} -->
