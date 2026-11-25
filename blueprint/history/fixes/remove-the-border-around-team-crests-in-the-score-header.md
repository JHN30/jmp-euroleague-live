# Fix: Remove the border around team crests in the score header

**Type:** Fix
**Status:** verified
**Branch:** fix/remove-the-border-around-team-crests-in-the-score-header

## The problem

Since feature 36, a real crest is drawn inside the same box as the placeholder badge
(`frontend/src/components/Scoreboard.tsx:112`): a rounded border in the team colour (`border-primary/40` or
`border-secondary/40`) on a `bg-base-100` background. On the dark card this frames each crest in a coloured square, and
the user wants it gone.

## The fix

In `Team` (`Scoreboard.tsx`), when `showCrest` is true:
- drop the border and the background, so the crest sits directly on the card;
- keep the same box size (`size-12` / `sm:size-16`, plus the compact `lg:` and `2xl:` sizes) and the `object-contain`
  image, so the header layout doesn't shift.

When there's no crest (playback, a missing crest, or an image that failed to load), the placeholder badge keeps its
rounded border and tinted background exactly as today.

No other component, style, or behavior changes.

## Build steps

- [x] 1. Make the border classes and the background conditional on `!showCrest`. Extend the browser check that
  already covers the score header, or add one if none fits:
  - in playback, the placeholder badge still has its border;
  - a crest image box has a computed `border-width` of 0 and a transparent background. Reaching a crest needs a live
    mock with `MOCK_CLUBS=list`, and the image only has to exist in the DOM, not load. If no existing browser test can
    reach a crest cheaply, cover it with a check in the spawned crest test instead and say so.

  **Done when:** `npm run build` and `npm run lint` pass (no new warnings), and the focused browser or transport
  test passes.

## Verify

- On a live run (`npm run dev -- --live --games <code> --interval 10 --no-log --no-record`): crests show without a
  coloured frame in both themes.
- Playback (`npm run dev`) still shows the bordered team-code badges.


<!-- blueprint:completion {"schemaVersion":2,"specBytes":1997,"specSha256":"605e3cc0ef137035053f9f434624ea524b467108bffae7e8771c26cf5a605574","branch":"refs/heads/fix/remove-the-border-around-team-crests-in-the-score-header","head":"792d7f690ba3f92d055bb36c6d82a42853d00d00","baseRef":"refs/heads/main","baseCommit":"792d7f690ba3f92d055bb36c6d82a42853d00d00","sourceTree":"8b2ee8eb3529cab7ad35055b002b9e1f6ac20192","landing":"local-merge","absentOptional":[]} -->

## Findings

### remove-the-border-around-team-crests-in-the-score-header/F-19 [P3] closed - The coding standards still say browsers never call EuroLeague and upstream is only the seven endpoints

**File:** blueprint/context/coding-standards.md:75
**Found:** 2026-11-24 by /audit independent (scope: current; lens: quality)
**Why it matters:** Feature 36 deliberately has the browser load crest images straight from EuroLeague's image server
(`frontend/src/components/Scoreboard.tsx` `<img src={crest}>`) and adds the v2 clubs read (`backend/src/schedule.ts`
`clubsUrl`). `coding-standards.md:75` still states "Browsers never call EuroLeague" and `:77` limits upstream access to
the seven `live.euroleague.net/api/` endpoints (the v2 schedule read already drifted from that line). The project
overview records the decision, but a later agent reading the standards first could treat the crest images or the
clubs read as a violation and "fix" them away. The spec's Docs list (README, AGENTS.md, POLLING.md) left this file out.
**Suggested fix:** Amend the two lines: browsers receive game data only from this server and load nothing from EuroLeague
except crest images in the score header; upstream API access is the seven endpoints plus the v2 season schedule and
clubs list, both read by the single `Poller`. Nothing current is lost.
**Resolution:** fixed by fix/coding-standards-describe-the-current-upstream-access - the two bullets now say browsers get game data only from this server, with crest images as the one exception loaded straight from the image server, and that upstream API access is the seven endpoints plus the v2 season schedule and clubs list, both read by the single `Poller`. Awaiting `/audit` re-review. Closed 2026-11-25 by /audit (scope: blueprint/context/coding-standards.md and the upstream code it describes; lenses: all): the two bullets match the code - the only EuroLeague URLs are `backend/src/live.ts:52` (the seven endpoints), `backend/src/schedule.ts:30` (schedule) and `:108` (clubs), the clubs read runs inside `Poller.readSchedule`, and the page fetches only `/api` routes plus crest images; no new defect from the edit.

### remove-the-border-around-team-crests-in-the-score-header/F-20 [P3] closed - No test proves playback makes no clubs request

**File:** tests/poller-schedule.test.ts:310
**Found:** 2026-11-24 by /audit independent (scope: current; lens: tests)
**Why it matters:** Step 2's Done-when lists "no clubs request in playback", but the delta adds no test for it. The
behavior holds today only structurally: playback never constructs a `Poller` (`backend/src/index.ts:187`
`poller = live ? ... : null`), and no existing test asserts that a playback server makes zero upstream requests. A
future change that reads the clubs list (or the schedule) outside the `Poller` would not be caught.
**Suggested fix:** Add one spawned-server playback check with `MOCK_UPSTREAM_TRACE=1` asserting no `mock-upstream` line
after the page and `/api/games` are fetched (the `tests/live-transport.test.ts` `/healthz` test shows the pattern).
Nothing current is lost.
**Resolution:** fixed by fix/prove-playback-makes-no-upstream-request - `tests/live-transport.test.ts` starts a playback server with `MOCK_UPSTREAM_TRACE=1` (the mock schedule and clubs list set, so a stray request would be answered), loads the page, `/api/games`, `/api/status`, and game 66's timeline, waits 2 s, and asserts no `mock-upstream` line and no `crests`; with a temporary clubs read added to the playback start path the test failed naming the clubs request. Awaiting `/audit` re-review. Closed 2026-11-25 by /audit (scope: tests/live-transport.test.ts playback test and the mock it relies on; lenses: all): the test starts playback with `MOCK_UPSTREAM_TRACE=1`, exercises the page, `/api/games`, `/api/status` and the timeline download, and asserts no `mock-upstream` line and no `crests`; it passed (1/1), and the mock traces every `*.euroleague.net` request (`tests/support/mock-upstream.ts:54`), so a schedule, clubs, or game-endpoint call in playback would fail it. No new defect.
