# Feature: Club names

**From build-plan:** feature 39
**Build attempt:** 1
**Branch:** feature/club-names
**Status:** verified

## Goal

Live runs already read the season clubs list for crests. They now also take each club's abbreviated name (for example
"Anadolu Efes", "Crvena Zvezda") and TV code (EFS, CZV), joined on club code. On narrow screens the page shows the
short name where it shows a full name today. Playback and a failed clubs read keep today's names and codes.

## In scope

- **Server** (`backend/src/schedule.ts`, `backend/src/live.ts`):
  - `fetchClubs` returns, per club code, the crest (unchanged rules) plus the trimmed `abbreviatedName` and `tvCode`
    when they are non-empty strings. A club without a usable crest can still give its name and code, and the reverse.
  - The poller keeps this club map instead of the crest-only map.
  - `GameSchedule` gains `shortNames?: [string, string]` (home, away).
  - Both sides take their short names from the clubs list joined on the schedule's club codes; a side with no short
    name uses its schedule name (`names`). The field is set only when at least one side has a short name.
  - When the schedule has no `tvCodes`, the clubs' TV codes fill them. The schedule's own TV codes win when present.
  - Opened games get the short names when the clubs list arrives, as crests do today. `addCrests` becomes the one
    place that adds club data. The log line becomes `… N crests, N short names`.
- **Page** (`frontend/src/lib/teams.ts` and the components listed below):
  - A helper picks a side's short name from `schedule.shortNames`, else nothing.
  - Where a full team name is rendered, show the full name from the `sm` breakpoint (640 px) up and the short name
    below it. Render both spans and hide one with Tailwind (`hidden sm:inline` / `sm:hidden`), so no JavaScript width
    measurement is needed and screen readers read only the visible one.
  - The places:
    - the Scoreboard team names (dashboard header and the other tabs);
    - the Overview "Teams" panel;
    - the Rotations team headers;
    - the period-score table (`charts.tsx`).
  - Without a short name, each place renders exactly what it does today.
- **Persistence:** the `schedule` JSON in `live.games` already stores the whole `GameSchedule`, so `shortNames`
  survives restart recovery with no migration. Rows written before this feature have no `shortNames` and fall back to
  full names.

## Out of scope

- Any other layout change for small screens: wrapping, truncation, tap targets, the 320 px pass (feature 40).
- The `editorialName` field ("Efes") or a third name length.
- Playback: no clubs data, so names stay as they are.
- Changing how TV codes are chosen when the schedule or Header supplies them.
- New stored columns or migrations.

## Build loop

`workflow.stepReview` is `feature`: build every step, then present one review packet. Checkpoint commits are disabled,
and `/complete` makes the feature commit. Run only the tests related to each step; run the full `npm test` once at the
end.

## Build steps

- [x] **1. Read names and codes from the clubs list.**
  - `fetchClubs` returns `clubs: Map<code, {crest?: string; shortName?: string; tvCode?: string}>`. Crest rules are
    unchanged; names and codes are trimmed non-empty strings. An entry with none of the three is skipped.
  - Extend the mock clubs body (`tests/support/mock-upstream.ts`, `MOCK_CLUBS=list`) with `abbreviatedName` and
    `tvCode` for CZV and MUN, plus an entry that has a name but no crest.
  - Update `tests/schedule.test.ts` for the new result shape: names and codes are trimmed, empty ones dropped, and a
    name with no crest is kept.
  - *Done when* `node --import tsx --test tests/schedule.test.ts` passes.

- [x] **2. Attach them to games.**
  - `GameSchedule.shortNames` is added in `shared/model.ts`.
  - `live.ts` builds `crests` and `shortNames` (and the `tvCodes` fallback) from the club map in `applySchedule` and
    in the opened-game path (renamed `addClubs`). Field order stays fixed, so equal schedules still serialize equally.
  - The clubs log line counts both crests and short names.
  - In `tests/live-transport.test.ts`, extend the existing MOCK_CLUBS cases:
    - `list`: the listed game's schedule has `shortNames` from the mock;
    - `404`: it has no `shortNames`;
    - playback: still none.
  - *Done when* those live-transport tests pass and `npm run typecheck` passes.

- [x] **3. Show short names on narrow screens.**
  - Add a `shortName(schedule, side)` helper in `lib/teams.ts`, with a unit test in `tests/teams.test.ts` covering:
    present, missing field, empty string, and playback without a schedule.
  - Use it in `Scoreboard.tsx` (team `h2`), `OverviewTab.tsx` (Teams panel), `RotationsTab.tsx` (team header) and
    `charts.tsx` (period table). Full name in `hidden sm:inline`, short name in `sm:hidden`. The `title` attribute
    keeps the full name where one exists today.
  - Browser test: a mocked live game with `MOCK_CLUBS=list`:
    - at 375 px wide the Scoreboard shows the mock's short names and not the full ones;
    - at 1024 px it shows the full names;
    - with `MOCK_CLUBS` unset, 375 px shows the full names.
  - *Done when* the teams test and that browser test pass.

- [x] **4. Final pass.**
  - Run `npm run typecheck`, `npm run lint`, `npm run build` and the full `npm test`.
  - Update the README crests paragraph and the AGENTS.md "Team crests" line to mention short names and the TV-code
    fallback.
  - *Done when* all pass, with output recorded in Implementation notes.

## Files / areas

- `shared/model.ts`, `backend/src/schedule.ts`, `backend/src/live.ts`
- `frontend/src/lib/teams.ts`; components `Scoreboard.tsx`, `OverviewTab.tsx`, `RotationsTab.tsx`, `charts.tsx`
- `tests/support/mock-upstream.ts`, `tests/schedule.test.ts`, `tests/live-transport.test.ts`, `tests/teams.test.ts`,
  `tests/browser.test.ts`
- `README.md`, `AGENTS.md`

## Data / contracts

- **Upstream:** `GET https://api-live.euroleague.net/v2/competitions/E/seasons/<season>/clubs`. It is read once per run
  as today, with no new request. The fields used are `data[].code` (join key), `images.crest`, `abbreviatedName` and
  `tvCode`. They were observed on 2026-11-25 for all 20 clubs; for example `IST` gives `EFS` and "Anadolu Efes", and
  `RED` gives `CZV` and "Crvena Zvezda".
- **`GameSchedule.shortNames?: [string, string]`:** home then away, each a non-empty string. It is present only when at
  least one side has a clubs short name; the other side then uses its schedule name. It is sent to the page in
  `/api/games` and the event stream, and stored inside `live.games.schedule` JSON.
- **Rendering:** names are plain text through React (no HTML). The page re-checks the value (non-empty string) because
  restored games come from the database.
- **Failure:** a failed clubs read or a 403/429 behaves as today (retry with the next schedule read, or halt). No short
  names means today's names.

## Testing

- Unit: `schedule.test.ts` (parsing), `teams.test.ts` (helper).
- Transport: `live-transport.test.ts` (schedule carries `shortNames` with the list, none on 404 or in playback).
- Browser: one test at 375 and 1024 px with and without the clubs list.
- Final: `npm run typecheck`, `npm run lint`, `npm run build`, `npm test`. Verify is not configured.
- Not claimed: real upstream behaviour. It is observed on the next live run (the clubs log line counts short names).

## Notes for the AI

- Keep one clubs request per run; never add a request per game or per visitor.
- Do not change crest behaviour or its tests beyond the new result shape.
- Never read `backend/.env`. Local live runs set `DB_TARGET=neon DB_URL=` in a shell where an empty value is kept.

## Implementation notes

- 2026-11-25, evidence:
  - `npm run typecheck`, `npm run lint` and `npm run build` passed (exit 0).
  - The full `npm test` gave 411 tests: 410 passed, and one failed only because it matched the old log wording
    ("crests added", now "club details added"). After the fix, `tests/poller-schedule.test.ts` passed 15 of 15.
  - New and changed tests:
    - `schedule.test.ts`: names and codes trimmed and kept independently of crests;
    - `live-transport.test.ts`:
      - `list` gives `shortNames` `['Crvena Zvezda','Bayern Munich']`, `tvCodes` `['CZV','BAY']` (the mocked
        schedule has none) and the log line `2 crests, 3 short names`;
      - `404` and playback give no `shortNames`;
    - `teams.test.ts`: the `shortName` helper;
    - a browser test of the score header at 375 and 1024 px, with and without the list.
- Shape choice: `fetchClubs` returns three maps (`crests`, `shortNames`, `tvCodes`) instead of the spec's single map of
  objects. The data and behaviour are the same, and the crest tests and callers stay unchanged.
- The opened-game path is renamed `addClubs`. Its log line is now `<key> club details added`.
- Not observed yet: a real clubs read on a live run. The log line `… N crests, N short names` shows it next time.


<!-- blueprint:completion {"schemaVersion":2,"specBytes":9054,"specSha256":"4f9447e7e50797bf98edeeb1b4086ecdfe42901e2903cb2f04952cd8f4b08cc5","branch":"refs/heads/feature/club-names","head":"d5f9e7d4c2bd5bbb3b41f7ffe7a1bd6dab455876","baseRef":"refs/heads/main","baseCommit":"d5f9e7d4c2bd5bbb3b41f7ffe7a1bd6dab455876","sourceTree":"0b291a23238c1f3a1bde72de8d91a5315be2b5fc","landing":"local-merge","absentOptional":[]} -->
