# Feature: Live change updates

**From build-plan:** feature 22
**Build attempt:** 1
**Branch:** feature/live-change-updates
**Status:** verified

## Goal

Live games (and the `--replay` test mode, which exercises the same path) stop pushing the complete ~117 kB game state after every upstream request. A viewer gets the full state once when they start watching, then only what changed: the source status of the endpoint that was just checked, the game data of endpoints whose normalized data changed (play-by-play and shots as list patches), and the top-level fields that changed. When nothing changed, nothing is sent beyond Socket.IO's own keep-alive.

## In scope

- **Server diff** (`server/changes.ts`): `diffData(previous, next)` returns a `TimelineChange` with only the endpoints whose normalized data differs (lists as `ListPatch`). `diffState(previous, next)` returns a `GameUpdate`: changed sources, the `diffData` result, and changed top-level fields (`sourceTime`, `phase`, `halted`, `replay`). It returns `null` when nothing differs. `buildTimeline` (feature 21) switches to `diffData` instead of its own copy of the logic.
- **Client apply** (`src/lib/changes.ts`): `applyChanges(data, changes)` (used by playback's `applyFrame` and by live) and `applyUpdate(state, update)`, which returns the new state, or `null` when `update.from` doesn't equal the state's revision (a missed update).
- **Delivery** (`server/index.ts`):
  - On `watch`, the server still emits one full `snapshot`, as today.
  - After each observation it emits `update` to the game's room with the diff against the last state it delivered for that game. It keeps one deep copy of the last delivered state per game.
  - An empty diff emits nothing.
  - `replay-control` (seek, play, pause, speed in `--replay`) emits a full `snapshot` to the room, because a seek rebuilds the store and restarts its revision count.
- **Health-only checks** (the user's choice): a check whose data didn't change sends a small update with only that endpoint's source status, `revision`, and `sourceTime`. Source health stays as live as today.
- **Game list**: `games` is emitted to every socket only when the listing differs from the last one emitted, not after every observation.
- **Client** (`src/socket.ts`):
  - On `update` for the selected game, apply it. If it doesn't apply (no state yet, or a revision gap), re-send `watch` to get a fresh full snapshot.
  - `update` events count as "heard" for the stall check and for the header's "updated Xs ago".
- Tests and README for the new delivery contract.

## Out of scope

- Compression (Socket.IO `perMessageDeflate`) and binary encodings.
- Per-viewer byte accounting in the RESOURCES line.
- Changes to polling, backoff, the 403/429 stop, the 3 s minimum interval, or the 7-endpoint scope.
- Finished game playback (feature 21, unchanged apart from sharing `diffData` and `applyChanges`).

## Build loop

`workflow.stepReview` is `feature` and `workflow.checkpointCommits` is `disabled`:

- Build all steps and run each step's focused check.
- Run `npm run build` and `npm test` once at the end.
- Present one review packet.

`/complete` makes the commit.

## Build steps

- [x] **1. Diff and apply.**
  - Add `GameUpdate` to `shared/model.ts`.
  - Write `server/changes.ts` (`diffData`, `diffState`) and `src/lib/changes.ts` (`applyChanges`, `applyUpdate`).
  - Move `buildTimeline`'s per-endpoint comparison onto `diffData`, and `applyFrame` onto `applyChanges`.
  - **Done when** these tests pass:
    - New `tests/changes.test.ts`:
      - Feeding every event of the recording through a `GameStore` and sending each `diffState` through `applyUpdate` reproduces the server state exactly. Check deep-equality at every 100th event and at the end.
      - An unchanged-data observation produces an update with no `data` and only one source.
      - An update for the wrong `from` returns `null`.
      - An identical state gives `null` from `diffState`.
      - The total bytes of all updates are under 5% of the total bytes of full snapshots, with the measured figures printed as a diagnostic.
    - The existing `tests/playback.test.ts` still passes unchanged.
- [x] **2. Server delivery.**
  - Keep the last delivered state per game key.
  - `broadcast` emits `update` (or nothing) and stores a deep copy.
  - `replay-control` emits a full `snapshot` and resets the stored copy.
  - `games` is emitted only when the listing changed.
  - **Done when** these tests pass:
    - `tests/live-transport.test.ts` (live, mocked upstream):
      - Watching gives one `snapshot`, after which only `update` events arrive.
      - Health-only updates carry no `data`.
      - Applying every update to the snapshot gives a state that deep-equals a fresh `snapshot` from re-watching.
      - The 403/429 test still shows `halted` and the stop reaching the viewer.
    - `tests/transport.test.ts` (`--replay`) still passes: a seek still yields a full snapshot.
- [x] **3. Client and docs.**
  - `useGameFeed` applies `update`, re-watches on a gap, and counts updates as heard.
  - README "how it works" describes snapshot-on-join plus updates.
  - **Done when** `npm run typecheck` passes, the browser tests pass unchanged (every tab and Source health still update live without a refresh; restart following still works), and `npm run build` and the full `npm test` pass.

## Files / areas

- `shared/model.ts`: `GameUpdate`.
- `server/changes.ts` (new); `server/timeline.ts` (uses `diffData`); `server/index.ts` (delivery).
- `src/lib/changes.ts` (new); `src/lib/playback.ts` (uses `applyChanges`); `src/socket.ts`.
- `tests/changes.test.ts` (new); `tests/live-transport.test.ts`; `tests/transport.test.ts` only if needed.
- `README.md`.

## Data / contracts

```ts
type GameUpdate = {
  key: string;
  from: number;            // revision the viewer must hold; otherwise it re-watches
  revision: number;
  sourceTime: string;
  sources?: Partial<Record<Endpoint, SourceState>>;   // whole SourceState of each changed endpoint
  data?: TimelineChange;   // changed endpoints only; playbyplay plays and points as ListPatch
  phase?: GameState["phase"];
  halted?: boolean;
  replay?: GameState["replay"];
};
```

Socket events:

| Event | Sent | Payload |
|---|---|---|
| `snapshot` | on `watch`, and to the room after `replay-control` | full `GameState`, unchanged |
| `update` | to the game's room after an observation, only when something differs | `GameUpdate` |
| `games` | to every socket, only when the listing changed | `GameListing[]` |

- Socket.IO keeps per-connection order, so a gap only follows a dropped or reset connection. Reconnects already re-watch, and the `from` check covers anything else.
- A state is "unchanged" when the JSON of each compared field is equal, the same comparison the timeline uses.

## Testing

- Observed on 2026-10-16: `npm run build` passed and `npm test` passed 43/43 on this code, before the feature 21 commit. The only later changes were plan and history files.
- New `tests/changes.test.ts`; updated `tests/live-transport.test.ts`; the existing browser tests serve as end-to-end proof that the React app stays live.
- Nothing contacts EuroLeague: live tests use `tests/support/mock-upstream.ts`.

## Notes for the AI

- The re-watch equivalence check (state rebuilt from updates equals a fresh snapshot) is the main proof. Don't weaken it.
- The Poller calls `changed(store)` synchronously after mutating state. Diff in `broadcast`, not inside the Poller.
- Keep `snapshot` as a full `GameState`; the transport and browser tests rely on it.
- Match the compact one-line style in `server/*.ts` and tests, and Prettier-style formatting in `src/`.


<!-- blueprint:completion {"schemaVersion":2,"specBytes":7703,"specSha256":"b8b545854a27c7db761572a1eece35a233178a7168ccb4e344ee977c0e35a86c","branch":"refs/heads/feature/live-change-updates","head":"4148fb7c11ad6fd7d1aff23255e269aa0479b023","baseRef":"refs/heads/main","baseCommit":"4148fb7c11ad6fd7d1aff23255e269aa0479b023","sourceTree":"b81385985961004e5e3d215e780bafcd621a325b","landing":"local-merge","absentOptional":[]} -->
