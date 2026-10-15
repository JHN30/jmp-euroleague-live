# Feature: Endpoint data inventory

**From build-plan:** feature 11
**Build attempt:** 1
**Branch:** feature/endpoint-data-inventory
**Status:** verified

## Goal

Know exactly what the seven endpoints provide before building features 13 to 17. A re-runnable, offline `npm run inventory` reads recorded games and writes `docs/data-inventory.md`, covering:

- every field each endpoint returned, with its types, how often it was present, and example values;
- whether the app already reads the field;
- every play-by-play code, shot action code and zone, with counts and examples.

The committed report covers the three recorded games available now: E2026 45, 46 and 48. Re-running it after today's six live games extends it with no code changes.

## In scope

- **`scripts/inventory.ts`**, run as `npm run inventory -- [folders...]`. It is read-only on its inputs and makes no network requests.
- **Inputs:**
  - The bundled `data/E2026-48.json.gz`, always included: each event that has a `data` body is one snapshot.
  - Each folder passed in the research-monitor format, which `server/recorder.ts` writes and `../euroleague-live-test` uses: `<folder>/snapshots/live_<endpoint>-<UTC>.json`.
    - The season and game come from the folder name `monitor-<season>-<game>-…`.
    - Files for anything other than the seven `live_*` endpoints (for example `v2_game`, `v2_stats`) are skipped and counted as skipped in the report.
    - A folder for a game already included is skipped with a note, so game 48 is never counted twice.
    - A folder that doesn't exist, or has no `snapshots/` directory or an unparseable name, stops the run with a clear message.
    - A snapshot file that isn't valid JSON is counted as unreadable and reported, and does not stop the run.
- **Field inventory** for each endpoint, across all snapshots of all games:
  - every field path (array elements as `[]`, e.g. `FirstQuarter[].PLAYTYPE`, `Rows[].COORD_X`);
  - the JSON types seen;
  - the number of snapshots containing it;
  - which games have it;
  - up to 3 distinct example values, trimmed for display and capped at 40 characters, with trailing whitespace padding flagged;
  - whether it was always null or empty;
  - whether `server/adapters.ts` reads it. A field counts as read when its last path segment appears in `adapters.ts` as a whole word; the report says that this check is text-based.
- **Code tables:**
  - **PlaybyPlay `PLAYTYPE`:** the count per game (plays de-duplicated by period and `NUMBEROFPLAY`, last version wins), example `PLAYINFO`, the periods seen, and whether `PLAYER_ID` and the scores are usually filled.
  - **Points `ID_ACTION`** with its `ACTION` text and counts per game, the `ZONE` values with counts, and the `COORD_X`/`COORD_Y` range with the number of `-1` sentinels.
  - Comparison and ShootingGraphic don't get separate code tables; their field lists already cover them.
- **`docs/data-inventory.md`**, generated with sorted, deterministic output and no timestamps. Its header lists the sources (game, endpoints, snapshot counts, skipped files) and the exact command that produced it.
- A short README section and the AGENTS.md command `npm run inventory -- ../euroleague-live-test/monitor-E2026-45-live ../euroleague-live-test/monitor-E2026-46-live`.

## Out of scope

- Converting recordings into new replay or playback fixtures (the user chose the report only).
- Changing adapters, normalized models, or any UI. Features 13 to 17 act on the findings.
- Copying raw recordings from `../euroleague-live-test` into this repository. Only the derived report is committed.
- `observations.csv` timing analysis. Polling behaviour is already covered by DATA_NOTES.md and the logs.
- Any endpoint outside the seven `live.euroleague.net/api/` endpoints.

## Build loop

`workflow.stepReview` is `feature` and `workflow.checkpointCommits` is `disabled`:

- Build all steps and run each step's focused check.
- Run `npm run build` and `npm test` once at the end.
- Present one review packet.

`/complete` makes the commit.

## Build steps

- [x] **1. Inventory logic and tests.**
  - Write pure functions in `scripts/inventory.ts`:
    - read the snapshots of a fixture or a folder;
    - walk the fields;
    - de-duplicate plays;
    - build the code tables;
    - render Markdown.
  - Add a `main` that runs only when the file is executed.
  - **Done when** the new `tests/inventory.test.ts`, run against the bundled game 48 and a temporary folder, shows that:
    - every `PLAYTYPE` in the fixture's final PlaybyPlay appears with the right count;
    - `Rows[].COORD_X` reports its `-1` sentinels;
    - Header `ScoreA` is reported as a string;
    - every raw key the adapter reads is marked read, and a field it doesn't read (e.g. `Rows[].FASTBREAK`) is not;
    - `v2_*` files are skipped;
    - a duplicate game is skipped;
    - an invalid JSON file is counted as unreadable;
    - a bad folder name stops with a message;
    - two runs produce identical Markdown.
- [x] **2. Generate the report and docs.**
  - Add the `inventory` npm script.
  - Generate `docs/data-inventory.md` from the fixture plus `../euroleague-live-test/monitor-E2026-45-live` and `…-46-live`.
  - Add a README section and the AGENTS.md command.
  - **Done when:**
    - the command exits 0;
    - the report lists games 45, 46 and 48 with their snapshot counts, the four `v2_*` files as skipped, and the game 48 folder (if passed) as a duplicate;
    - `npm run build` and the full `npm test` pass.

## Files / areas

- `scripts/inventory.ts` (new). Add `scripts` to the `tsconfig.json` `include` list so typecheck covers it.
- `tests/inventory.test.ts` (new).
- `docs/data-inventory.md` (new, generated).
- `package.json` (`inventory` script), `README.md`, `AGENTS.md` (Commands).

## Data / contracts

- Snapshot source: `{season, game, endpoint, body}` for each saved response body, from either the fixture or a folder.
- Report sections, in order:
  1. Sources.
  2. One section per endpoint, in the order of the `endpoints` list in `shared/model.ts`, each with a field table: path, types, snapshots, games, examples, always empty, read by the app.
  3. Play codes.
  4. Shot actions and zones.
- Inputs are only read; the only file written is `docs/data-inventory.md`, or the path given with `--out`.

## Testing

- Observed on 2026-10-16: `npm run build` passed and `npm test` passed 46/46 on this code, before the feature 22 commit. The only later changes are plan and history files.
- The new `tests/inventory.test.ts` uses only the bundled fixture and temporary folders. The tests never depend on `../euroleague-live-test` existing.

## Notes for the AI

- Match the compact one-line style of `server/*.ts` and the tests.
- Inputs are untrusted local files: read JSON with `JSON.parse` only, never `eval` or `import`, and render values as escaped Markdown table text, with `|` and newlines replaced.
- The committed report is generated; never edit it by hand.
- Don't try to explain what the play codes mean beyond the recorded `PLAYINFO` examples. Interpretation belongs to features 14 and 15.


<!-- blueprint:completion {"schemaVersion":2,"specBytes":7108,"specSha256":"578820ec33dc59eb51bd2d6d44df0ef14fa5f85b663e0fa42754cdb7dd314f49","branch":"refs/heads/feature/endpoint-data-inventory","head":"1a6b1d5ce26923643d90c15ea35f1a9cb4515a23","baseRef":"refs/heads/main","baseCommit":"1a6b1d5ce26923643d90c15ea35f1a9cb4515a23","sourceTree":"962df81f15d9fab19fd65e5f4ae6870c9c9ec607","landing":"local-merge","absentOptional":[]} -->
