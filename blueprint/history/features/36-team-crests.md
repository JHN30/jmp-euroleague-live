# Feature: Team crests

**From build-plan:** feature 36
**Build attempt:** 1
**Status:** verified
**Branch:** feature/team-crests

## Goal

Live runs show each team's real crest in the score header instead of the placeholder badge. Crests come from the
season's clubs list (`https://api-live.euroleague.net/v2/competitions/E/seasons/<season>/clubs`). Live runs read it
once per season, alongside the schedule, and join each crest to a team on its club code. The browser loads the images
straight from the image server; the server never downloads them. Playback stays offline with placeholders.

## In scope

- **Clubs read (server):**
  - Read once per run, right after the first successful schedule read. If it fails, it's retried with the next
    schedule read until it succeeds once.
  - Never read in playback, never per poll, never per visitor.
  - A failed read never affects the schedule, discovery, or polling: games simply keep the placeholder.
  - A 403 or 429 from the clubs endpoint stops all polling, exactly like the schedule's 403/429 (the project rule
    for any upstream source).
- **Parsing:**
  - `data[]` entries with a non-empty `code` and an `images.crest` that parses as an absolute `https:` URL give
    `code → crest`.
  - Anything else is skipped: other schemes, relative or malformed URLs, missing fields.
  - A read with no usable crest counts as a successful read with zero crests (logged), not a failure.
- **Joining:**
  - A game gets `schedule.crests: [home, away]` from its schedule club codes (`schedule.home` / `schedule.away`, from
    the games endpoint's `local/road.club.code`), with `""` for a side without a crest.
  - Set only when at least one side has a crest, and only for games whose schedule lists both club codes.
- **When crests are attached:**
  - Unopened games get them in `applySchedule`, as part of the schedule they already receive.
  - Games that already opened before the clubs read succeeded (for example a manual `--games` run started
    mid-game) get them once, when the clubs read succeeds, through the same `setSchedule` + change push.
  - A crest change is a real schedule change: logged and pushed once, not repeated on equal reads.
- **Persistence:**
  - Crests travel inside `GameSchedule`, so they're stored in `live.games.schedule` with no migration.
  - A restored game (collecting, finished, or expired) keeps its crests.
  - Older stored rows without `crests` restore unchanged.
- **Logging:** one line per clubs read in the schedule's style, for example
  `<time> clubs E2026 HTTP 200 312ms 20 crests` or `... HTTP 503 ...ms unavailable: <error>; retrying with the next
  schedule read`.
- **Page:**
  - `Scoreboard`'s `Team` badge shows the crest image when the game's schedule has an `https:` crest for that side.
  - It keeps the current badge (team code, or A/B) when there's no crest, and switches back to that badge if the
    image fails to load.
  - Same box size and border as the badge. The image fits inside (`object-contain`), loads with
    `referrerPolicy="no-referrer"`, and has empty `alt`: the team name is right beside it.
  - Both the dashboard header and the Overview tab use `Scoreboard`, so both get crests.
- **Docs:** README (what live runs read, where crests show), AGENTS.md Commands (the clubs read beside the schedule
  read), and POLLING.md (the season clubs list: read once per run with the schedule, retried with it after a
  failure).

## Out of scope

- Crests anywhere other than the score header: game strip, team panels, box score, detail pages.
- Downloading, caching, or proxying images, and an image route.
- Player photos.
- Crests in playback or in recordings (`npm run record` output).
- A new database column or migration.
- Refreshing crests later in a run: a club changing its crest mid-run shows after the next restart.

## Build loop

`workflow.stepReview: feature`: build every step, then one review packet. Checkpoint commits are disabled.
`/complete` makes the single feature commit, which also carries the uncommitted feature 36 plan and overview edits
already in the working tree.

## Build steps

- [x] 1. **Clubs read and parsing.** `fetchClubs(season, fetcher, signal)` and `clubsUrl(season)` in
  `backend/src/schedule.ts`: same request headers, timeout, and result style (`ok`, `httpStatus`, `durationMs`,
  `bytes`) as `fetchSchedule`, returning `crests: Map<clubCode, url>`. Add `crests?: [string, string]` to
  `GameSchedule` in `shared/model.ts`, with its doc comment updated.
  **Done when:** focused tests in `tests/schedule.test.ts` pass for:
  - a normal list;
  - non-https, relative, and malformed URLs skipped;
  - missing `code` or `images`;
  - zero usable crests (ok, empty);
  - HTTP 503, 403, and 429;
  - a non-JSON body.
  `npm run typecheck` passes.
- [x] 2. **Poller wiring.** In `backend/src/live.ts`: the read once per run after a successful schedule read, retried
  with later schedule reads after a failure, and the 403/429 halt. Crests are attached in `applySchedule` and, once,
  to already-opened stores; plus the log lines. Check that the database writer stores a changed `schedule` for an
  opened game; if it only writes it at opening, include the crest change in the next games-row write.
  **Done when:** focused tests (in `tests/poller-schedule.test.ts` or a new file in the same style, with a fake
  fetcher) pass for:
  - crests on an unopened game;
  - crests added once to an already-opened game;
  - exactly one clubs request across several schedule reads after a success;
  - a failed clubs read retried with the next schedule read while games keep polling;
  - a 403 halting everything;
  - no clubs request in playback;
  - one side without a crest giving `""`.

  `tests/db-rows.test.ts` covers a stored schedule with and without `crests` restoring unchanged.
  `npm run typecheck` passes.
- [x] 3. **Score header.** A small helper in `frontend/src/lib/teams.ts` returns a side's crest URL only when it's an
  `https:` URL. `Team` in `frontend/src/components/Scoreboard.tsx` renders it with the badge fallback and an
  `onError` switch back to the badge.
  **Done when:** a unit test for the helper passes (https accepted; empty, `http:`, `javascript:`, and malformed
  rejected), `npm run build` and `npm run lint` pass, and the existing Scoreboard browser checks still pass (playback
  keeps the badges).
- [x] 4. **Mock and docs.** `tests/support/mock-upstream.ts` answers `/clubs` with a small list (by default 404 as
  today, unless `MOCK_CLUBS` is set), so a spawned live server can be checked end to end without real network.
  Update the README, AGENTS.md, and POLLING.md.
  **Done when:** one spawned-server test (in `tests/live-transport.test.ts` style) passes. It runs a live game whose
  mock schedule carries club codes, with `MOCK_CLUBS` set, and finds the crest URL in the game's `schedule.crests`
  over `/api/games` and the event stream. A clubs 404 leaves the game crest-less and polling.

## Files / areas

| Area | Files |
|---|---|
| Server | `backend/src/schedule.ts` (clubs read), `backend/src/live.ts` (read timing, joining, logging, halt); the database writer in `backend/src/db/` only if step 2's check needs it |
| Shared | `shared/model.ts` (`GameSchedule.crests`) |
| Page | `frontend/src/lib/teams.ts`, `frontend/src/components/Scoreboard.tsx` |
| Tests | `tests/schedule.test.ts`, `tests/poller-schedule.test.ts` (or a sibling), `tests/db-rows.test.ts`, a frontend helper test, `tests/support/mock-upstream.ts`, one spawned-server test |
| Docs | README.md, AGENTS.md, POLLING.md |

## Data / contracts

- **Upstream (observed, not a published contract):** `GET …/seasons/<season>/clubs` returns
  `{ data: [{ code, name, tvCode, images: { crest }, … }] }`. The E2026 list has 20 clubs. Only `code` and
  `images.crest` are used.
- **`GameSchedule.crests?: [string, string]`:**
  - home then away;
  - each an absolute `https:` URL or `""`;
  - absent when no side has a crest or the clubs read hasn't succeeded;
  - stored as part of the existing `schedule` JSON in `live.games`, with no schema change.
- **Join key:** the club code (the permanent ID), never the TV code.

## Testing

- Unit tests with fake fetchers for parsing and poller behavior, a pure-helper test for the URL guard, a restore test
  for old and new schedule JSON, and one spawned-server check against the mock upstream.
- **Not automated:** what the crest image looks like, and the fallback after a real image error. Check by hand on a
  live run (`npm run dev -- --live --games <code> --interval 10 --no-log --no-record`) in both themes.
- No test fetches the real clubs endpoint or the real image server.

## Notes for the AI

- Keep the clubs read inside the existing schedule read cycle; no new timer.
- Reuse the schedule read's 403/429 path rather than adding a second halt mechanism.
- The URL guard exists on both sides on purpose:
  - the server filters at parse time, because upstream text ends up in an `img src`;
  - the page checks again, because restored rows come from the database.
- Don't touch the uncommitted feature 36 plan and overview edits. They belong to this feature's commit.


<!-- blueprint:completion {"schemaVersion":2,"specBytes":9186,"specSha256":"09c850de15767640d2158f0c484d1ad7cd4aecc9ebf20dd7332db7df35e12203","branch":"refs/heads/feature/team-crests","head":"b499c25931b486d70dd0bd7124600284ef8beaaa","baseRef":"refs/heads/main","baseCommit":"c94b1050833c37237bb7d5ddd6a288c02602885d","sourceTree":"21e9cbc7ef5a280bc878508acb8ba1533a303901","landing":"local-merge","absentOptional":[]} -->

## Independent review

**Status:** passed
**Target commit:** b499c25931b486d70dd0bd7124600284ef8beaaa
**Base commit:** c94b1050833c37237bb7d5ddd6a288c02602885d
**Base ref:** main
**Spec hash:** 09c850de15767640d2158f0c484d1ad7cd4aecc9ebf20dd7332db7df35e12203
**Prepared by:** claude
**Builder model:** claude-opus-5-5
**Requested reviewer:** claude
**Requested model:** claude-opus-5-5
**Requested execution:** automatic
**Requested at:** 2026-11-24T22:59:21Z
**Workflow:** regular
**Check required:** no
**Reviewer adapter:** claude
**Reviewer model:** claude-opus-5-5
**Reviewer context:** fresh subagent
**Actual execution:** automatic
**Reviewed at:** 2026-11-24T23:03:30Z
**Scope:** current
**Lenses:** quality, security, performance, tests
**Verdict:** passed
**Check result:** not-required

## Handoff

Review the active spec and the complete `c94b1050833c37237bb7d5ddd6a288c02602885d..b499c25931b486d70dd0bd7124600284ef8beaaa` delta in a fresh
session or isolated subagent without the builder conversation. Run all Audit lenses from scratch.
Run Check when required above. Do not edit product code, accept findings, or
reuse the existing findings as the review scope.

## Commands

- `git rev-parse HEAD` / `git merge-base main HEAD` / `sha256sum blueprint/context/current-feature.md` / `git status --porcelain --untracked-files=all`: pass (HEAD, merge base, and spec hash match the request; only `blueprint/context/review.md` dirty; spec tracked)
- `npm run typecheck`: pass
- `npm run lint`: pass (exit 0; existing React Compiler warnings in `frontend/src/playback.ts`, outside the delta)
- `node --import tsx --test tests/schedule.test.ts tests/teams.test.ts tests/poller-schedule.test.ts tests/db-rows.test.ts`: pass (43/43)
- `node --import tsx --test --test-name-pattern "crests" tests/live-transport.test.ts`: pass (1/1)
- `node --import tsx --test tests/poller-auto.test.ts`: fail (8/9; "repeated listing, collection, expiry, and removal..." times out at "cycle 0: collecting"; time-of-day dependent, see Remaining risk)
- `npm test` (full suite): not run

## Evidence

- `backend/src/schedule.ts` `fetchClubs`: same headers, 10 s timeout, and abort signal as `fetchSchedule`; keeps only entries with a trimmed non-empty `code` and an `images.crest` that parses as an absolute `https:` URL (stored as `URL.href`); non-JSON or missing `data` fails, zero crests is a success.
- `backend/src/live.ts` `readSchedule` -> `readClubs`: called only after a successful schedule read and only while `crests` is null, so one request per run after a success; every caller is the single `Poller.run` loop (no visitor or per-poll path); playback builds no `Poller` (`backend/src/index.ts:187`).
- 403/429 from clubs goes through the existing `restrict()` (halt recorded with source `clubs <season>`, stores halted, workers woken), and `readSchedule` returns on `blocked` or abort after the await.
- Joining: `applySchedule` adds `crests` for unopened games (including games `--auto` discovery lists later, since `this.crests` persists); `addCrests` updates opened games once when the read first succeeds, compared by serialization so equal reads neither log nor push.
- Persistence: crests live inside `GameSchedule`, written in the `live.games.schedule` json via `backend/src/db/rows.ts:111`; restore validates only `start`/`opensAt`, so rows with or without `crests` restore unchanged (`tests/db-rows.test.ts`). Restored unread finished/expired games get crests in memory only (writer skips `unread`), which is harmless.
- Page: `crestUrl` re-checks `https:`; `Team` renders `<img alt="" referrerPolicy="no-referrer" object-contain>` with per-URL `onError` fallback to the code badge; React attribute escaping plus the scheme guard rule out script URLs in `img src`.

## Findings

- F-19 [P3] open: `blueprint/context/coding-standards.md:75` still says browsers never call EuroLeague and upstream is only the seven endpoints
- F-20 [P3] open: no test proves playback makes no clubs request (`tests/poller-schedule.test.ts:310`)

## Remaining risk

- `npm test` (full suite, including browser and database tests) was not run; the Scoreboard browser checks were not re-run in this review.
- `tests/poller-auto.test.ts` "repeated listing, collection, expiry, and removal..." failed when run at 23:01 UTC: it sets `start = now + 1h` and lists the game at `start - 5 min`, which lands on the previous UTC day after 23:00 UTC, so the UTC-day listing window from base commit c94b105 excludes it. The test body is unchanged by this delta (only the fetcher's clubs 404 line was added), but this was not re-run at another time of day.
- The clubs read is awaited inside the run loop's schedule read: a slow or timing-out clubs endpoint delays new game bursts by up to 10 s on each successful schedule read until crests load (in `--auto`, hourly while it keeps failing). In-flight bursts are unaffected. Not measured.
- In a manual `--games` run where every game is already open after the first schedule read, a failed clubs read is never retried (no further schedule reads), so those games keep placeholders for the run; this matches the spec.
- Crest rendering in both themes and the real image-error fallback are not automated (spec says manual check on a live run).
