# Fix: Document every CLI option and add help

**Type:** Fix
**Status:** verified
**Branch:** fix/document-every-cli-option-and-add-help

## The problem

The user-facing docs fell behind features 27a–27d, and the server can't describe its own options.

- **README.md** never mentions:
  - `--auto`, `--host`, `--public-origin`, the `PORT` env var, `--schedule-refresh`, or `--max-tracking`;
  - `/healthz` and `/api/status`;
  - unattended mode: the 12 h / 24 h listing window, the 12-game limit, excluded and expired games, the no-games
    panel, and the schedule-retry and halt alerts;
  - the auto log file name.

  Some of its text is now wrong:
  - "The server listens on `127.0.0.1` and is intended for local use" (line 82).
  - Runtime behavior item 1 describes the old one-request-at-a-time scheduler with a 400 ms gap. Polling is now
    parallel per game: at most 2 requests per game and 4 in total.
  - The schedule paragraph (line 48) and the "Boundaries" section say discovery and hosting are later work, and
    that the schedule is re-read only "while some game has not opened".
  - The Layout list is missing these files:
    - `server/options.ts`, `fixtures.ts`, `resources.ts`, `recorder.ts`;
    - `src/lib/status.ts`.
- **AGENTS.md** Commands is missing `--record-dir` and `--resource-interval`.
- **No single place lists every option** with its default and range. The only guidance from the CLI is the
  "Unknown argument" error's example line, and there's no `--help`.
- **VALIDATION.md** is a dated log, and its last entry is from October. Feature 27's verification isn't recorded there.

## The fix

### `--help` (code)

- **Where the text lives:** `server/options.ts` exports a plain-text `usage` string and adds `--help` (and `-h`) to the
  accepted flags. The text gives one line per option with its value, default and range, grouped like this:
  - Mode: `--live`, `--auto`, `--production`;
  - Games: `--season`, `--games`, `--interval`;
  - Schedule and collection: `--schedule-refresh`, `--max-tracking`;
  - Hosting: `--host`, `--port`/`PORT`, `--public-origin`;
  - Output: `--no-log`, `--no-record`, `--record-dir`, `--resource-interval`.

  It ends with two reminders: `npm run dev -- …` needs the `--`, and `/healthz` and `/api/status` exist.
- **What `--help` does:**
  - `parseOptions` returns `help: true` when `--help` or `-h` is present.
  - It returns before any other validation, so `--help` works next to an otherwise invalid line.
  - The npm guard still runs first, so a swallowed `npm run dev --help` is reported rather than ignored.
- **In `server/index.ts`:** when `help` is set, print `usage` to stdout and exit with code 0 before anything else.
  That means:
  - no log file is opened, no recordings load, and no server starts;
  - no upstream request is made.
- **Error message:** the "Unknown argument" error ends with `Run with --help for every option.`
- **Must not change:** every other flag, default, validation message, and the existing tests.

### Docs (no code)

- **README.md:**
  - **New "Command-line options" section:** a table with option, value, default, range or validation, and the modes it
    works in. It covers every flag, `PORT`, and `--help`, and gets a pointer from "Run locally".
  - **New "Unattended mode (`--auto`)" section:**
    - what is listed and when;
    - retention and removal;
    - the 12-game limit with excluded games and their tile text;
    - maximum tracking with expired games;
    - schedule refresh and retry;
    - the four page states (loading, no games, retrying, halted);
    - the `--auto` log file name;
    - the local try command.
  - **New "Running on a host" section:**
    - `--host`, `PORT`, `--public-origin` and the stream origin rule;
    - `/healthz` versus `/api/status`;
    - a 403/429 stopping polling until restart without failing `/healthz`;
    - the documented unattended command;
    - a note that Render deployment is feature 28 and not done yet.
  - **Corrections:**
    - line 82 (bind address);
    - Runtime behavior item 1 (the current parallel per-game scheduler, at most 2 requests per game and 4 in total,
      worded from `describeSchedule` and the constants in `server/live.ts`, without the old timing table);
    - the schedule paragraph (startup read, refresh, retry policy);
    - Layout (the missing files);
    - "Boundaries and next validation" (what was verified live on 2026-10-30, and what is still untested: a real
      `--auto` game night, Render, `--interval 5`).
- **AGENTS.md** Commands: add `--record-dir`, `--resource-interval` and `--help`.
- **VALIDATION.md:** add one dated entry for feature 27 (27a–27d and the F-02/F-05 fix). It lists only evidence
  recorded in the archives and this session: the test files and counts that ran, the local `--auto` run on
  2026-11-10, and what isn't verified.
- **Left alone:**
  - DATA_NOTES.md and docs/data-inventory.md are a historical recording analysis and a generated file;
  - the earlier VALIDATION.md entries are history;
  - `project-plan.md` and `build-plan.md` already describe 27;
  - `project-overview.md` is generated and close to its 20 kB limit.

## Build steps

- [x] **Step 1 - `--help`.** Add `usage`, `help` in `parseOptions`, the early exit in `index.ts`, and the pointer in
      the error message.
      *Done when:* new cases in `tests/options.test.ts` show:
      - `--help` and `-h` give `help: true`, including next to an invalid flag;
      - `usage` names every flag that `parseOptions` accepts, which a test derives from the parser's flag sets, so
        the help text can't drift;
      - the unknown-argument error mentions `--help`.

      A spawned `node --import tsx server/index.ts --help` exits 0, prints the usage, and writes nothing under
      `logs/`. The existing options tests pass, and `npm run typecheck` passes.
- [x] **Step 2 - README.md.** Add the three new sections and the corrections above. Every default and range must
      match `server/options.ts`.
      *Done when:* every option in the `usage` text appears in the README table with the same default, and none of
      the stale sentences listed under The problem remain.
- [x] **Step 3 - AGENTS.md and VALIDATION.md.**
      *Done when:* AGENTS.md Commands names every option. VALIDATION.md has the feature 27 entry, which lists only
      evidence that was actually run.

## Verify

```
npm run typecheck
node --import tsx --test tests/options.test.ts
node --import tsx server/index.ts --help
```

Read the README "Command-line options" table next to the `--help` output: the same options, defaults and ranges.


<!-- blueprint:completion {"schemaVersion":2,"specBytes":6620,"specSha256":"a0884698f7b693713c0edf44744483feabc04dbe0b1ff101f9c97f964fb83cec","branch":"refs/heads/fix/document-every-cli-option-and-add-help","head":"150b7bfa9759fc7c9b2e634c70de514d0278144c","baseRef":"refs/heads/main","baseCommit":"150b7bfa9759fc7c9b2e634c70de514d0278144c","sourceTree":"81e93b6efca5697a2c5f5a19ec7255286cce283d","landing":"local-merge","absentOptional":[]} -->
