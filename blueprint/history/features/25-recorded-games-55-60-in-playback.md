# Feature: Recorded games 55-60 in playback

**From build-plan:** feature 25
**Build attempt:** 1
**Status:** verified
**Branch:** feature/recorded-games-55-60-in-playback

## Goal

Turn the live recordings of games 55 to 60 (`recordings/monitor-E2026-5N-live-only/`) into
playback recordings in `data/`, and let default playback mode serve every game found there,
each with its own opening moment, selectable in the page. Playback today serves one
hard-coded file, `data/E2026-48.json.gz`, opened at a hard-coded 14 Oct moment.

## In scope

- **Converter script** `npm run record -- <folder> [folder ...]` (`scripts/record.ts`):
  reads a live recording folder and writes `data/<season>-<game>.json.gz`, a `Recording`
  in the same compact format as game 48. Offline; never contacts EuroLeague; reads only the
  folders it is given.
  - One event per `observations.csv` row, in file order: `at` is the row's timestamp in
    Unix ms, `endpoint` is the row's endpoint without the `live_` prefix, `httpStatus` is
    the row's status, and `error` is the row's error text when it has one (an empty body
    is `"Empty response body"`).
  - A row with `changed` or `first_observation` `true` takes the next snapshot file of
    that endpoint, in name order, as `data` (parsed JSON). Other rows carry no `data`.
  - It stops with a message that names the folder and the problem when: the folder name
    does not look like `monitor-E2026-55-live-only`; `observations.csv` or `snapshots/` is
    missing; a row names an unknown endpoint; the number of snapshots for an endpoint does
    not equal the number of rows that need one; a snapshot is not valid JSON; or there are
    no rows. Nothing is written for that folder, and the other folders still convert.
  - It refuses to overwrite `data/E2026-48.json.gz` (the bundled fixture the tests use).
    Other existing files are replaced.
  - Prints one line per game: events, snapshots, first and last time, output size.
- **Per-game moments.** A pure function `gameMoments(recording)` in `server/replay.ts`
  returns `{ tipOff, open }`:
  - `tipOff` is the `at` of the first event after which the game has at least one
    play-by-play play (the existing `GameStore` decides this), or the recording start when
    it never has.
  - `open` is `tipOff` plus 20 minutes, clamped to the recording's start and end. It
    replaces the hard-coded 14 Oct time, so game 48 now opens about a minute later than
    before (tests that pin the old value are updated).
  - Used by `Replay` (the `--replay` socket mode), `buildTimeline`, and the Replay lab.
- **Playback serves every game in `data/`.** At startup the server loads each
  `data/<season>-<game>.json.gz` (names matching `E\d{4}-\d{1,4}.json.gz`, any other file
  ignored), builds each timeline once (on its first request, so a seven-game server still starts at once), and serves them all through the existing
  `GET /api/games/:season/:game/timeline` route and `/api/games` listing. The listing is
  ordered by season then numeric game, so game 48 stays the first and default selection.
  - A file that cannot be loaded or has no events is skipped with one warning line, and the
    other games still serve. If none can be loaded, the server stops with the existing
    style of startup error.
  - `--replay` (shared socket replay) keeps replaying game 48 only, as today.
  - Startup prints the games it serves.
- **Timeline carries `tipOff`** (new field next to `open`); the Replay lab uses it.
- **Replay lab** is no longer specific to game 48 (previously deferred):
  - The subtitle shows the game's own `HOME–AWAY · date` from its header (names as
    reported, date from the header), falling back to nothing when the header is absent.
  - The `Tip-off` shortcut seeks to the game's `tipOff` and is hidden when it is unknown
    (for example in a `--replay` state that has no tip-off).
- **Game selector.** The existing `Game` select already appears when more than one game is
  listed; its options show the game code, and now also `HOME–AWAY` codes when the listing
  has a header. Changing game loads that game's timeline with the existing loading, error
  and retry states, opens paused at its own `open`, and keeps the current tab.
- README and AGENTS.md Commands document `npm run record`, the multi-game `data/` folder,
  and that `data/` and `recordings/` are local (git-ignored).
- The six converted files are created locally in `data/` by running the script on the
  user's `recordings/` folders as part of the build; they are not committed (`data/` is
  ignored, like game 48).

## Out of scope

- Games 51 to 54 and the older research-monitor folders (the script converts any folder
  given, but only 55 to 60 are converted and checked here).
- Live mode, `--replay` for other games, the dashboard panels, or the source-health tab
  during playback (still hidden).
- Trimming dead time (long empty pregame stretches) or compressing timelines further.
- Committing recordings, or fetching anything from EuroLeague.
- New dependencies. Gzip and CSV parsing use `node:zlib` and a small in-file parser for
  the known quoted-field format of `observations.csv`.

## Build loop

`workflow.stepReview` is `feature`: build all steps, then present one review packet.
`workflow.checkpointCommits` is `disabled`: no commits per step. `/complete` makes the
single feature commit on `feature/recorded-games-55-60-in-playback`.

## Build steps

- [x] **1. Converter.**
  - Add `scripts/record.ts` and the `record` script in `package.json`. Keep the pure part
    (`rowsToEvents(csvText, snapshotsByEndpoint)` and CSV parsing) exported for tests and
    keep the file I/O in a small `main` that only runs when the file is the entry point,
    as `scripts/inventory.ts` does.
  - Add `tests/record.test.ts`: a synthetic folder in a temp dir covering the pairing rule
    (changed, first observation, unchanged, empty body, error row), every stop condition
    above, the refusal to overwrite game 48, and a round trip through `loadRecording`
    and `GameStore`. If `recordings/monitor-E2026-55-live-only` exists, also convert it and
    assert the final header has both teams and a final-looking phase (skipped when absent).

  *Done when* `npm test` passes the new tests, and
  `npm run record -- recordings/monitor-E2026-55-live-only` writes
  `data/E2026-55.json.gz` and prints its summary.
- [x] **2. Per-game moments.**
  - Add `gameMoments` to `server/replay.ts`; use it in `Replay` and `buildTimeline`; add
    `tipOff` to `Timeline` in `shared/model.ts`; update the tests that pinned the old
    opening moment.
  - Expose `tipOff` in the `replay` block of `GameState` only if the socket replay needs
    it for the Replay lab; otherwise leave the model alone (check `ReplayLab` callers).

  *Done when* `npm test` passes new cases: `tipOff` is the first play's event time,
  `open` is tip-off plus 20 minutes and is clamped at both ends, an empty or pre-play
  recording falls back to its start, and game 48's timeline has both fields.
- [x] **3. Convert 55 to 60 and serve every game.**
  - Run the script on the six folders (local files in `data/`).
  - In `server/index.ts`, replace the single `loadRecording` with loading every matching
    file (one small helper, in `server/replay.ts`), keep `--replay` on game 48, build
    `finished` from all, and print the served games. Keep `/api/games` ordering.

  *Done when* `npm run build` passes, and a started playback server's `/api/games` lists
  48 and 55 to 60 with `mode: "playback"` and each game's final scores, and each
  timeline URL returns 200 gzip (checked with a short `node` fetch script or the browser
  test in step 5, not by starting a long-lived server by hand).
- [x] **4. Page: selector and Replay lab.**
  - `ReplayLab`: subtitle from the header; `Tip-off` uses `tipOff` and is hidden without
    it. `App.tsx`: selector option text includes the team codes when known.
  - Check that switching games resets the playback clock to the new game's `open` and
    keeps working after a failed download (existing retry).

  *Done when* `npm run typecheck` passes and, in the dev server (user-started or
  Playwright on a server started for the check), switching between 48 and 58 shows each
  game's own teams in the header and Replay lab, `Tip-off` and `Final state` land
  correctly, and the dashboard works for both (Playwright screenshots; say which sizes
  and games were captured).
- [x] **5. Tests and docs.**
  - Browser test: the Game select lists more than one game when extra files are in
    `data/` (skipped when only game 48 exists), choosing another game loads its own
    final score. Update `tests/http.test.ts` expectations that assume a single playback
    game, if any.
  - README, AGENTS.md Commands, and the file map mention the new script and folder
    behaviour.

  *Done when* `npm run build` then `npm test` is fully green (tests that need the extra
  games report skipped when they are absent, and the review packet says so).

## Files / areas

- `scripts/record.ts` (new), `package.json`, `tests/record.test.ts` (new).
- `server/replay.ts`, `server/timeline.ts`, `server/index.ts`, `shared/model.ts`.
- `src/components/ReplayLab.tsx`, `src/App.tsx`, `src/playback.ts` (only if the clock reset
  on game change needs it).
- `tests/playback.test.ts`, `tests/http.test.ts`, `tests/browser.test.ts`.
- `README.md`, `AGENTS.md` (Commands).

## Data / contracts

- `Recording` is unchanged: `{season, game, events[]}`, event `{at, endpoint, httpStatus,
  error?, data?}`. File name `data/<season>-<game>.json.gz`, gzip JSON, UTF-8.
- `Timeline` gains `tipOff: number` (Unix ms), alongside `open`. Old clients are not a
  concern (the page and server ship together).
- `gameMoments(recording: Recording): { tipOff: number; open: number }`.
- Converter exit status: 0 when every folder converted, 1 when any failed; it prints each
  failure as one line.
- All displayed text (team names, dates, codes) comes from the feed and renders as React
  text nodes. File names are validated against the pattern above before they are read;
  nothing from `data/` is executed.

## Testing

- Unit and integration: `tests/record.test.ts`, updated `tests/playback.test.ts`, run with
  `npm test`.
- Browser: `tests/browser.test.ts` (selector, other game's score) after `npm run build`,
  skipped when the extra games are absent.
- The six conversions and the page behaviour for them are checked on the user's real
  recordings, locally. Playback of recorded games stands in for live; the live path is not
  exercised. Verify: none configured.

## Notes for the AI

- Follow `coding-standards.md`: pure logic in importable modules, `node:test` for tests,
  component files export only components, utilities first for styling.
- Reuse `loadRecording`, `GameStore`, `finishedGame`, and the existing route and
  listing. Add no dependency and no new route.
- Pairing relies on the monitor's own rule (a snapshot is written on first valid body and
  on every changed body), which is also how game 48's fixture was built (README,
  "Recording"). A count mismatch means the folder is damaged: stop, never guess.
- Do not edit or regenerate `data/E2026-48.json.gz`; tests read it.
- These folders hold long empty stretches; do not trim them here.


<!-- blueprint:completion {"schemaVersion":2,"specBytes":11512,"specSha256":"b4d3bcc9f32c6b8e66cd3d1d5a0a0729ff867a3c7d6b20fc065c806de5cfccf7","branch":"refs/heads/feature/recorded-games-55-60-in-playback","head":"101fb0e5689df27473e197753f9097d2778668d2","baseRef":"refs/heads/main","baseCommit":"101fb0e5689df27473e197753f9097d2778668d2","sourceTree":"74613b253834c8d1bf1f0c96d2f882de56b05884","landing":"local-merge","absentOptional":[]} -->
