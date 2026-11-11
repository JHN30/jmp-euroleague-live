# Fix: Playback games filter

**Type:** Fix
**Status:** verified
**Branch:** fix/playback-games-filter

## The problem

Playback (`npm run dev` without `--live`) always reads and lists every recording in `data/`
(`server/index.ts:46`, `loadRecordings` in `server/recordings.ts:21`). With 20 or more recordings, every start gunzips
and parses all of them, and the selector is long.

`--games` exists but only affects live mode. Its default `48` also can't be told apart from an explicit `--games 48`
(`server/options.ts:148`), so the server can't know whether the user asked for a subset.

## The fix

- **`server/options.ts`:** without `--live`, `games` defaults to `["66"]` (user decision, 2026-11-11: plain
  `npm run dev` loads only game 66). `--games all` gives `[]`, meaning every recording, and an explicit list is used
  as given. Live mode keeps its default `48`, `--auto` keeps `[]`, and `all` is rejected with `--live`. The existing
  validation applies to playback lists as well: 1 to 4 digits, at most 12 games.
- **`server/recordings.ts`:** `loadRecordings(dir, only?)` takes an optional list of file names
  (`<season>-<game>.json.gz`) and reads only those. Files that aren't listed are never opened. The current call
  without `only` behaves as today.
- **`server/index.ts`:** in playback, unless `--games all`:
  - It loads only `<season>-<game>.json.gz` for each code, with `--season` defaulting to `E2026`.
  - When a requested file doesn't exist, startup stops with
    `No playback recording for E2026:999 in data/. Available: E2026:48, E2026:55, …`. The list comes from the file
    names, without loading them.
  - A file that exists but can't be loaded keeps today's behavior: it's reported and skipped, and startup fails only
    if nothing is left.
- **Help and docs:** the `--games` line in `usage`, the README options table and the "Run locally" paragraph, and
  AGENTS.md, which gets a one-game playback command such as `npm run dev -- --games 85`.
- **Must not change:**
  - playback with `--games all`: every recording, game 48 first, as plain `npm run dev` behaves today;
  - live and `--auto` handling;
  - the page.

  With one game listed, the page already hides the selector.

## Build steps

- [x] **Step 1 - options, loading, and startup.**
      *Done when:*
      - **`tests/options.test.ts`:**
        - no flags give `games: ["66"]`, and `--games all` gives `[]`;
        - `--games 85` without `--live` gives `["85"]`, and `--live --games all` is rejected;
        - `--live` alone still gives `["48"]`;
        - the "no flags" defaults case is updated to match.
      - **`tests/http.test.ts` (or a recordings unit case):**
        - `loadRecordings(dir, ["E2026-48.json.gz"])` returns only game 48;
        - files that aren't listed aren't read.
      - **A spawned `--games 48 --production` server:** `/api/games` lists only `E2026:48`.
      - **`--games 999`:** startup fails with a message naming `E2026:999` and listing the available games.
      - Spawned playback servers in tests that don't name games get `--games all` from `tests/support/server.ts`, so
        the existing playback tests keep seeing every recording.
      - `npm run typecheck` passes.
- [x] **Step 2 - help and docs.**
      *Done when:* `--help`, the README table, and AGENTS.md describe `--games` for playback, and the existing
      help-coverage test still passes.

## Verify

```
npm run typecheck
node --import tsx --test tests/options.test.ts tests/http.test.ts tests/transport.test.ts
npm run dev
npm run dev -- --games 85
```

Plain `npm run dev` opens game 66 alone; `--games 85` opens game 85 alone, with no game selector. Startup is quick because only that recording is read.


<!-- blueprint:completion {"schemaVersion":2,"specBytes":3715,"specSha256":"d023b04dd19e845e0a52f456dd56efbd15c3ec3e1ef133f024b226f793832e8c","branch":"refs/heads/fix/playback-games-filter","head":"da4b9a448db2d01b99593aa719f0bbce5e9c542c","baseRef":"refs/heads/main","baseCommit":"da4b9a448db2d01b99593aa719f0bbce5e9c542c","sourceTree":"16aff1350790a8e48e2b428f91dfb306abd7a64f","landing":"local-merge","absentOptional":[]} -->
