# Feature: Finished game playback

**From build-plan:** feature 21
**Build attempt:** 1
**Branch:** feature/finished-game-playback
**Status:** verified

## Goal

A finished game is watched without Socket.IO. The browser downloads the game's compact timeline once over HTTP (gzip, cacheable), then plays, pauses, seeks and changes speed locally. Each viewer has their own controls and the server does no per-viewer work after the download. `npm run dev` opens the bundled E2026 game 48 this way. The current shared socket replay stays available behind `--replay` as a test tool for the live path.

## In scope

- **Three server modes.**
  - The default is **playback**: game 48 from `data/E2026-48.json.gz` is served as a timeline. There is no replay timer, and the page opens no socket for it.
  - `--replay` is today's shared Socket.IO replay, unchanged.
  - `--live` is unchanged.
  - Passing both `--live` and `--replay` is a startup error.
- **The timeline** (server). It is built once at startup from the recording, and only game-data changes go into it.
  - The play-by-play and points lists are sent as list patches instead of full copies.
  - Each frame carries the derived `phase`.
  - Source-health observations (status, checkedAt/validAt/changedAt, errors) are not part of the timeline.
- **`GET /api/games/:season/:game/timeline`** in Express, in a new `server/routes/games.ts` router that `GET /api/games` moves into as well.
  - Parameters are validated.
  - The body is precomputed once at startup, both as JSON and gzipped.
  - Gzip is used when the client accepts it.
  - Headers: `Cache-Control: public, max-age=3600`, an ETag, and `304` on a matching `If-None-Match`.
- **`/api/games` returns a small listing in every mode**: `{key, season, game, mode, phase, header?}`. Today it returns full `GameState`s. The socket's `games` event sends the same listing. The client chooses socket or playback from `mode`.
- **Client playback** in a `usePlayback` hook plus pure apply and seek functions in `src/lib/playback.ts`.
  - The hook fetches the timeline once and keeps position, playing state and speed per viewer.
  - It ticks locally at 250 ms. Speeds are 1, 30, 60 and 300×, the default is 60×, and it opens paused at the same in-game moment as today.
  - It stops at the end.
- **No socket for playback.** The page fetches `/api/games` over HTTP and opens Socket.IO only when the selected game's mode is `live` or `replay`.
- **UI for playback**, reusing the existing components:
  - The Replay lab works with local controls. Its subtitle says the controls are the viewer's own, not shared.
  - The Source health tab is hidden.
  - The page heading badge reads "Finished game".
  - The header connection area shows playback status ("Playback · downloaded") instead of Connected or Reconnecting.
  - The scoreboard footer shows the recorded time of the latest applied frame.
  - Labels that today read `mode === "replay"` treat playback as recorded data too: Footer, Scoreboard clock note.
- **States**: loading ("Downloading game timeline…"); download, HTTP or parse failure (`role="alert"` message with a "Try again" button that fetches again with no page reload); 404 ("No playback is available for this game").
- Tests and docs (README and the AGENTS.md Commands) updated for the new default, `--replay`, the route and the listing shape.

## Out of scope

- Live change updates over Socket.IO (feature 22).
- Building timelines from live runs or from `recordings/` folders; turning a live game into playback when it ends; any game other than the bundled recording.
- Recorded source health during playback (the user chose to hide the tab).
- Making the hard-coded Replay lab labels generic: the "Hapoel–Beşiktaş · 14 Oct 2026" subtitle text and the Tip-off time.
- Following a server restart while on a playback page. There is no socket, so an open playback page keeps playing its downloaded timeline. A manual reload picks up the new server's games.
- Splitting into backend/frontend folders, controllers or middleware folders (declined for now). Only the single router file is added.
- New dependencies. Gzip uses `node:zlib`; ETag and 304 come from Express.

## Build loop

`workflow.stepReview` is `feature` and `workflow.checkpointCommits` is `disabled`:

- Build all steps.
- Run the focused check after each one.
- Run `npm run build` and `npm test` once at the end.
- Present one review packet.

`/complete` makes the commit.

## Build steps

- [x] **1. Timeline contract, builder, and pure playback.**
  - Add `Timeline`, `TimelineFrame`, `TimelineChange`, `ListPatch` and `GameListing` to `shared/model.ts`, and add `'playback'` to `GameState['mode']`.
  - `server/timeline.ts` gets `buildTimeline(recording)`. It runs a `GameStore` over every event. After each apply it compares every endpoint's normalized data and the phase with the last emitted values, and emits a frame for the differences. It compares everything, not only the endpoint that was just applied, because `derivePhase` can rewrite the header's OT period. Values are deep-cloned at emit time.
  - `src/lib/playback.ts` gets `applyFrame(state, frame)` and `stateAt(timeline, position)`. Both are pure and build a playback `GameState` with empty sources.
  - **Done when** focused tests in `tests/playback.test.ts` pass:
    - `stateAt(end)` deep-equals the `data` and `phase` of `Replay.seek(end)` (100–82, final).
    - The same holds at the opening moment and at 20 evenly spaced positions.
    - `stateAt(start)` has no header, and the phase is `waiting`.
    - The gzipped timeline is smaller than 25% of `data/E2026-48.json.gz`, with the measured size printed in the test name or a diagnostic.
- [x] **2. Server modes and HTTP contract.**
  - Add `--replay` and reject it together with `--live`.
  - The default mode builds and precomputes the timeline (JSON and gzip buffers) and lists the game as `mode: "playback", phase: "final"` with the final header. It starts no `Replay`, no replay timer and no log or record files.
  - `server/routes/games.ts` exports a router factory used as `app.use("/api", …)` and serves:
    - `GET /games`, the listing with `Cache-Control: no-store`.
    - `GET /games/:season/:game/timeline`. A season that doesn't match `^E\d{4}$` or a game that doesn't match `^\d{1,4}$` gets `400 {"error":"Invalid game"}`. An unknown game, or any mode other than playback, gets `404 {"error":"No playback for this game"}`.
  - The socket `games` event sends the same listing.
  - **Done when** `tests/http.test.ts` passes. Production playback must:
    - list `mode: "playback"`;
    - return a timeline with the cache header, an ETag, `Content-Encoding: gzip` when requested and plain JSON otherwise;
    - return `304` for a matching `If-None-Match`;
    - return 400 and 404 as specified;
    - fail traversal attempts as before.

    In addition, `--live --replay` exits with an error. `tests/transport.test.ts` passes after switching to `--replay` and reading the replay end from the watched snapshot.
- [x] **3. Client playback.**
  - The `/api/games` fetch picks the game.
  - `useGameFeed` connects the socket only when the selected listing's mode is `live` or `replay`.
  - `usePlayback(key)` downloads the timeline once per key and exposes `game`, `replay`-shaped position/playing/speed, `control(command)` (the same command objects as `replay-control`, applied locally), loading, error and retry.
  - `ReplayLab` takes a `shared` flag for its subtitle and stays enabled during playback.
  - `Tabs` accepts the visible tab list, and playback omits Source health.
  - Header, PageHeading, Scoreboard and Footer get the playback labels from In scope.
  - **Done when** `npm run typecheck` passes, and the existing browser tests (live mode) still pass unchanged.
- [x] **4. Browser test and docs.**
  - Add a headless test against the default dev server (playback). It checks that:
    - the scoreboard renders game 48;
    - the Source health tab is absent;
    - Play advances the clock or score;
    - the Final state shortcut shows 100–82 FINAL;
    - the server log shows no socket connection and the browser makes no `/socket.io` request;
    - the page never reloads and there are no exceptions or console errors.
  - Update the README (modes, timeline route, per-viewer controls, `/api/games` listing) and the AGENTS.md Commands (`npm run dev` is playback; add `npm run dev -- --replay`).
  - **Done when** `npm run build` and the full `npm test` pass.

## Files / areas

- `shared/model.ts`: timeline and listing types; the `'playback'` mode.
- `server/timeline.ts` (new): `buildTimeline`.
- `server/routes/games.ts` (new): the Express router for `/api/games` and the timeline.
- `server/index.ts`: CLI `--replay`, mode selection, listing, router mount, socket `games` listing.
- `server/replay.ts`: unchanged (used by `--replay` and the tests).
- `src/lib/playback.ts` (new), `src/playback.ts` (new hook), `src/socket.ts`, `src/App.tsx`.
- `src/components/ReplayLab.tsx`, `Tabs.tsx`, `Header.tsx`, `Scoreboard.tsx`, `Footer.tsx`, `SourceHealthTab.tsx` (playback wording only where it reads `mode`).
- `tests/playback.test.ts` (new), `tests/http.test.ts`, `tests/transport.test.ts`, `tests/browser.test.ts`.
- `README.md`, `AGENTS.md` (Commands).

## Data / contracts

```ts
type ListPatch<T> = { keep: number; add: T[] };          // next = previous.slice(0, keep).concat(add)
type TimelineChange = {
  header?: Header; boxscore?: TeamBox[]; evolution?: EndpointData["evolution"];
  comparison?: Comparison; shootinggraphic?: Comparison;
  playbyplay?: { plays: ListPatch<Play>; actualPeriod: number; ended: boolean };
  points?: ListPatch<Shot>;
};
type TimelineFrame = { at: number; phase: GameState["phase"]; changes: TimelineChange }; // at: epoch ms, ascending
type Timeline = { key: string; season: string; game: string; start: number; end: number; open: number; frames: TimelineFrame[] };
type GameListing = { key: string; season: string; game: string; mode: "live" | "replay" | "playback"; phase: GameState["phase"]; header?: Header };
```

- `keep` is the length of the common prefix (items compared as JSON) between the previous and the new list. This also covers upstream corrections of earlier plays.
- `start` and `end` are the first and last recorded event times. `open` is `2026-10-14T16:20:00Z`, clamped to the range.
- A position before the first frame gives a playback `GameState` with `phase: "waiting"` and no data.
- Timeline HTTP:
  - `200` with `Content-Type: application/json`, `Cache-Control: public, max-age=3600` and an ETag (the Express default).
  - `Vary: Accept-Encoding`, and `Content-Encoding: gzip` when `Accept-Encoding` allows gzip.
  - `304` for a fresh `If-None-Match`.
  - Errors are JSON `{error}` with 400 or 404.
- `/api/games` changes from `GameState[]` to `GameListing[]`. The client never used fields beyond these.
- Unchanged: the 7-endpoint scope, the 403/429 stop, the 3 s minimum interval, the localhost-only bind and origin check, and last-valid-data retention in live mode.

## Testing

- `npm run build`, then `npm test` (35 tests passing today, observed on 2026-10-16).
- New focused tests:
  - `tests/playback.test.ts` (timeline equivalence with `Replay`, size budget);
  - `tests/http.test.ts` additions;
  - one browser test for playback.
- The browser tests skip without Chrome, Edge or Chromium. Nothing contacts EuroLeague.

## Notes for the AI

- Match the existing code: the compact one-line style in `server/*.ts` and tests, and Prettier-style formatting in `src/`.
- The equivalence test against `Replay` is the main proof. Don't loosen it to make it pass. Fix the builder instead.
- The playback hook must not create a Socket.IO connection. `src/socket.ts` creates the `io()` client at module load with `autoConnect: false`, which opens nothing. Keep it that way and only call `connect()` for socket modes.
- No automatic page refresh, ever. Retry re-fetches the timeline only.
- React StrictMode runs effects twice in dev. Abort or ignore stale timeline fetches.


<!-- blueprint:completion {"schemaVersion":2,"specBytes":12084,"specSha256":"8412c448a0fd57724b2c44b4546af72349680b143e7b9a3516ca087afbf417ff","branch":"refs/heads/feature/finished-game-playback","head":"ab0266d6099fe30415e4ac3d8db744fe1c239285","baseRef":"refs/heads/main","baseCommit":"ab0266d6099fe30415e4ac3d8db744fe1c239285","sourceTree":"10f4d85854c57c1310177b89e65474c1be058a1e","landing":"local-merge","absentOptional":[]} -->
