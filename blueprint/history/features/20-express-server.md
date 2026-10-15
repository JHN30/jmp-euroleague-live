# Feature: Express server

**From build-plan:** feature 20
**Build attempt:** 1
**Branch:** feature/express-server
**Status:** verified

## Goal

Replace the hand-written `node:http` request handler in `server/index.ts` with an Express app, to
match the production JMP EuroLeague server and make later HTTP routes (such as the finished game
download in feature 21) ordinary Express routes. Behavior stays the same: the same routes,
responses, Socket.IO delivery, Vite dev serving, and CLI.

## In scope

- Runtime dependency `express` (v5, currently 5.3) and dev dependency `@types/express`.
- An Express `app` passed to `http.createServer(app)`. The same `server` keeps hosting Socket.IO
  and the Vite HMR WebSocket (`hmr: { server }`), so neither changes.
- Routes, in this order:
  - `GET /api/games`: JSON array of every current `GameState`, `Cache-Control: no-store`,
    `Content-Type: application/json`, unchanged body.
  - Dev mode: `vite.middlewares`.
  - Production mode: `express.static(dist)` with `index.html` served for `/`.
  - Fallback: 404 with plain-text body `Not found`.
  - Error handler: 500 with plain-text body `Request failed`.
- `x-powered-by` header disabled.
- Characterization tests written first against the current server, so the switch is proven to
  keep behavior.
- Docs: README layout line for `server/index.ts` and coding standards (Server and Data Flow,
  Project Structure) mention Express.

## Out of scope

- New routes or API changes (feature 21 adds the finished-game download).
- Socket.IO, polling, logging, recording, replay, or CLI changes.
- Express middleware with no current requirement (CORS, body parsers, compression, helmet,
  sessions). The server stays bound to `127.0.0.1` with the existing Socket.IO origin check.
- A single-page-app fallback (unknown paths keep returning 404, as today).

## Build loop

`workflow.stepReview` is `feature` and `workflow.checkpointCommits` is `disabled`: implement all
steps in order, keeping `npm run build` and `npm test` green, then present one feature-level
review packet. No step checkpoint commits. `/complete` creates the final commit on
`feature/express-server`.

## Build steps

- [x] 1. **Characterization tests first.** Create the branch from `main`. Add `tests/http.test.ts`
  covering the current HTTP contract against spawned servers (no upstream traffic):
  production replay server: `/api/games` status 200, `application/json`, `no-store`, one
  `replay` game; `/` returns the built `index.html`; a built `/assets/*.js` file returns a
  JavaScript content type; an unknown path returns 404 `Not found`; traversal attempts
  (`/../package.json`, `/%2e%2e/package.json`, `/..%2fpackage.json`) never return
  `package.json` content or 200; dev server: `/` returns HTML referencing `/src/main.tsx` and
  `/api/games` works.
  Done when: the new tests pass against the current `node:http` server.

- [x] 2. **Switch to Express.** Install `express` and `@types/express`. Replace the
  `createServer(async (req, res) => ...)` handler with the Express app and routes above; remove
  the now-unused manual static code (`readFile`, MIME table, `relative`/`isAbsolute` guard) and
  imports. Add the assertion that `x-powered-by` is absent.
  Done when: `tests/http.test.ts` and every existing test pass unchanged (including Socket.IO
  transport, live-mode, recording, logging, and both browser tests in dev and production);
  `npm run build` passes.

- [x] 3. **Docs.** Update the README layout entry for `server/index.ts` and the coding standards
  sections that describe the HTTP layer.
  Done when: no doc says the server uses `node:http` request handling; `npm test` passes.

## Files / areas

- `package.json`, `package-lock.json`: `express` (dependency), `@types/express` (dev dependency)
- `server/index.ts`: HTTP layer only
- `tests/http.test.ts`: new
- `README.md`, `blueprint/context/coding-standards.md`

## Data / contracts

- `GET /api/games`: unchanged JSON body and headers (`application/json`, `Cache-Control: no-store`).
- Static files: `dist/` only; `/` serves `index.html`; content types now come from Express's MIME
  lookup (a superset of today's four types).
- Unknown path: 404, body `Not found`. Unexpected error: 500, body `Request failed`.
- Files outside `dist/` are never served; a traversal attempt answers 403 or 404 (Express's
  static module chooses), never 200.
- Socket.IO events, CLI, logging, and recording formats unchanged.

## Testing

- `tests/http.test.ts` (new) uses `tests/support/server.ts` to spawn replay servers with
  `--no-log --no-record`; the production cases need `npm run build` first, like the existing
  transport test.
- Final gate: `npm run typecheck`, `npm run build`, then `npm test` (all existing tests unchanged).

## Notes for the AI

- Keep the order: `/api/games` before Vite or static, so Vite never handles the API route.
- `express.static` must not serve dotfiles or anything above `dist/`; do not add an SPA catch-all.
- Express 5 requires Node 18+; the project requires 22.12+.
- The `vite` variable is created after the HTTP server (HMR needs `server`); the Express middleware
  reads it at request time, as the current handler does.
- If production turns out to use Express 4, the routes here are compatible; only the version pin
  would change.


<!-- blueprint:completion {"schemaVersion":2,"specBytes":5314,"specSha256":"2319475375e5b135687edddd2b608a82825189e72595ca7d9de2a6e11a78d881","branch":"refs/heads/feature/express-server","head":"5971c504a52808460db0932ce9e2b5e55b6c0c3e","baseRef":"refs/heads/main","baseCommit":"5971c504a52808460db0932ce9e2b5e55b6c0c3e","sourceTree":"65670f65bf9684056da90ed24f89e09ae64f5ffc","landing":"local-merge","absentOptional":[]} -->
