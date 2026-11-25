# Feature: Small screens

**From build-plan:** feature 40
**Build attempt:** 1
**Branch:** feature/small-screens
**Status:** verified

## Goal

Every fan-facing view is usable from 320 px wide and is checked at 320, 375, 425, 768 and 1024 px, the widths the main
project tests. At each width:

- the page never scrolls sideways;
- text wraps instead of being cut off;
- tap targets are at least 40 × 40 px;
- wide tables scroll inside their own box with the name column kept visible;
- the games strip works on a phone.

## In scope

- **An automated check that defines "usable"** (step 1), run in the browser tests at the five widths over every fan
  view:
  - the dashboard;
  - the tabs Overview, Box score, Game flow, Rotations, Team comparison, Shooting and Play-by-play;
  - the five `#/dashboard/<view>` detail pages;
  - the games strip.

  The rules:
  - **No page-level overflow:** `document.documentElement.scrollWidth <= clientWidth`.
  - **No cut-off text:** no visible element whose computed `text-overflow` is `ellipsis` has
    `scrollWidth > clientWidth`.
  - **Tap targets:** every visible `button`, `a[href]`, `input`, `select` and `[role=tab]` has a box of at least
    40 × 40 px. A box may be enlarged with padding and a matching negative margin, so the layout does not move.
  - **Wide tables:** a table wider than its container sits in an `overflow-x-auto` box, and its first column is sticky
    (`data-table-sticky`). The same applies to the Rotations timeline, a grid, whose player-name column is sticky.
- **Fixes the 2026-11-25 audit found, all still present after 38 and 39:**
  - the Shooting tab scrolls sideways at 320 and 375 px: the screen-reader table in `ZoneCourt.tsx:208` escapes
    `sr-only`;
  - Key plays rows are 8 px too wide (`events.tsx:25` grid, `KeyPlays.tsx`);
  - cut-off text in:
    - Rotations lineups and team names (`RotationsTab.tsx` 76, 153, 190, 205);
    - Play-by-play details (`PbpRow.tsx:80`);
    - shooter names (`ShootingTab.tsx:53`);
    - key-player names (`KeyPlayers.tsx:36`);
    - Game flow cards (`GameFlowTab.tsx` 22, 31);
    - the lead readout (`Evolution.tsx:76`);
    - the game tile status (`GameStrip.tsx:55`);
  - Team comparison bar labels that are cut off, and the "By area" comparison rows (`charts.tsx` `Compare`) that
    squeeze their label;
  - small tap targets:
    - the `Hint` "i" and "*" marks (`ui.tsx`, 16 px);
    - the dashboard panel link buttons (21 px);
    - the Zones/Shots toggles (26 px);
    - shooter list rows (20 px).
- The games strip on a phone: tiles stay in their own horizontal scroll box, which never widens the page; a whole tile
  is the tap target; the status wraps.
- Only the elements the check flags are changed, plus the audit items above. Desktop layout at 1024 px and up stays as
  it is today. The dashboard's one-screen desktop layout is checked by the existing tests.

## Out of scope

- Dev-only views (Source health, the Replay lab and playback controls). They are not in the production page, so the
  check skips them.
- A redesigned phone layout, new navigation, or hiding panels on phones.
- Wording. This includes the Rotations "N players differ from the box score" line noted in 38; that stays a `/fix`.
- Short names (done in 39) and anything about data or the server.

## Build loop

`workflow.stepReview` is `feature`: build every step, then present one review packet. Checkpoint commits are disabled,
and `/complete` makes the feature commit. While iterating, run only the new layout browser test and the tests of
components you touch. Run the full `npm test` once at the end.

## Build steps

- [x] **1. The layout check.**
  - Add `tests/browser.test.ts` cases that open a playback game on the dev page server (all views have full data
    there). At each width (320, 375, 425, 768, 1024; `mobile: true` below 768 so scrollbars overlay as on a phone),
    visit every fan view and collect violations of the four rules, skipping anything inside the Replay lab and the
    Source health tab.
  - A second case runs a mocked live run with three games (`--games 48,49,50`) for the games strip at 320 and 375.
  - The check reports all violations at once as `width · view · rule · selector · size`.
  - Record the first run's list in Implementation notes. It is expected to fail at this point.
  - *Done when* the cases run and list the violations, and their count is written in the notes.

- [x] **2. Page-level overflow.**
  - Fix the `ZoneCourt` screen-reader table: wrap it in an `sr-only` div so the table cannot escape.
  - Fix the Key plays row width: let the score column shrink or wrap.
  - Fix anything else the check lists under "page overflow".
  - *Done when* the check reports no page-overflow violation at any width.

- [x] **3. Wrap instead of cut.**
  - Replace `truncate` with wrapping (`break-words`, `min-w-0`, or two-line clamps where a fixed row height must stay
    on desktop, with the clamp applied only from `lg` up) on every element the check lists.
  - Stack the `Compare` rows below `sm` (label above the bars).
  - Drop the Team comparison in-bar labels below `sm`; the values stay in the table.
  - *Done when* the check reports no cut-text violation at any width.

- [x] **4. Tap targets and wide tables.**
  - Enlarge flagged controls to 40 × 40 px. For small inline marks (`Hint`), use padding with a negative margin so text
    does not move. Elsewhere use `min-h-10`/`min-w-10`.
  - Make the Rotations player-name column sticky inside its scroll box.
  - Add `data-table-sticky` to any wide table that lacks it.
  - *Done when* the check reports no tap-target or wide-table violation at any width, and both new browser cases pass.

- [x] **5. Final pass.**
  - Run `npm run typecheck`, `npm run lint`, `npm run build` and the full `npm test`. The existing desktop layout tests
    (one-screen dashboard at 1366 × 768 and up, the pregame start line, team-name fit) must still pass.
  - Save screenshots of the dashboard and of the Shooting and Rotations tabs at 320 and 1024 px to the system temp
    folder, as the existing tests do, for the review packet.
  - *Done when* all pass, with output and screenshot paths recorded in Implementation notes.

## Files / areas

- `tests/browser.test.ts` (new layout cases, using `tests/support/browser.ts` helpers).
- Components, as the check flags them:
  - known from the audit: `ZoneCourt.tsx`, `events.tsx`, `KeyPlays.tsx`, `RotationsTab.tsx`, `PbpRow.tsx`,
    `ShootingTab.tsx`, `KeyPlayers.tsx`, `GameFlowTab.tsx`, `Evolution.tsx`, `GameStrip.tsx`, `charts.tsx`,
    `TeamComparisonTab.tsx`, `ui.tsx`, `DashboardTab.tsx`;
  - `frontend/src/index.css`, only if a shared class needs a change.
- No backend, shared-model or data change.

## Data / contracts

- No API, payload or stored-data change.
- **UI contract**, enforced by the step 1 check:
  - **Widths:** 320, 375, 425, 768 and 1024 px.
  - **Overflow:** `scrollWidth <= clientWidth` on the document.
  - **Cut text:** no visible ellipsis that hides text.
  - **Tap targets:** at least 40 × 40 px box for visible `button`, `a[href]`, `input`, `select` and `[role=tab]`.
  - **Wide tables:** scroll in their own box, with a sticky first column.
- **Excluded:** dev-only views, and hidden elements (zero size, `display: none` or `visibility: hidden`).
- **Accessibility unchanged:** focus rings, labels, roles, live regions and the existing `sr-only` text stay. Hit-area
  enlargements must not cover a neighbouring control.

## Testing

- **Browser** (`node --import tsx --test tests/browser.test.ts`, needs Chrome or Edge): the two new layout cases plus
  every existing browser test. The existing tests guard the desktop layout.
- **Unit:** none expected. This is presentation only, and no logic changes.
- **Final:** `npm run typecheck`, `npm run lint`, `npm run build`, `npm test`. Verify is not configured.
- **Not claimed:** real phones. Chrome's device emulation stands in for them; a check on your own phone after deploy
  is the real proof.

## Notes for the AI

- Let the step 1 check drive the work; fix what it lists rather than guessing.
- Keep each fix local, using Tailwind breakpoint classes. No new components, dependencies or layout system.
- Never weaken a rule to make the check pass. If a violation looks intentional (for example a fixed-height desktop
  row), keep the desktop behaviour from `lg` up and fix it below `lg`, and note it.
- The existing browser tests save screenshots in the OS temp folder. Do the same; never write screenshots into the
  repository.

## Implementation notes

- 2026-11-25, step 1 baseline: 1,572 violations over the views and widths, plus 27 on the games strip page. They came
  down to these distinct problems:
  - Rotations stint segments: 365;
  - generic small buttons (Hint marks, chips 32 px tall): 324;
  - Play-by-play stat lines cut off: about 400;
  - shooter rows 20 px: 200;
  - theme toggle 36 px and logo link 32 px: 134;
  - dashboard detail chips 22 px: 56;
  - detail back 34 px, Play-by-play search 30 px, full-comparison button 26 px;
  - Rotations names cut off;
  - page overflow on Shooting and its detail page at 320 and 375 (the ZoneCourt screen-reader tables);
  - two wide tables without a sticky first column (`overview-periods`, the score header's `period-scores`).
- Fixes:
  - `ZoneCourt`'s screen-reader table sits in an `sr-only` div.
  - `Hint`, the dashboard detail chips and the Zones/Shots chips are now a 40 px transparent button around the
    unchanged visible chip, with negative margins so nothing moves. "Catching up" has the same treatment.
  - `toggleClass` gets `min-h-10 min-w-10`.
  - Back, full comparison, the Play-by-play search, the logo link and the theme toggle are now 40 px.
  - Play-by-play details, Rotations names, the stint detail line, team names and lineups wrap. Lineup rows grow to fit.
  - The `Compare` rows stack their label above the values below `sm`.
  - Team comparison in-bar labels are hidden below `sm`; the title and table keep the numbers.
  - The two tables get `data-table-sticky`.
  - Key plays: the box gets `-mx-2 px-2`, so the row tint (0.5rem past the text) is no longer clipped by 8 px, and
    compact rows may grow below `sm`.
- Rules added to the check while building, because the screenshots showed problems it missed:
  - text clipped vertically by a fixed-height box (overflow hidden), which caught the wrapped lineups and the
    Key-plays rows at 320;
  - Key plays rows clipped sideways.
- **Exemption (needs your OK):** Rotations stint segments are chart bars sized by playing time, so they are left out
  of the 40 px rule. Each one is keyboard-focusable, and its details show in the line under the chart.
- **Desktop trade-off:** shooter rows are 40 px tall up to 1279 px and compact from `xl` (1280 px) up. The existing
  test that keeps the Shooting tab on one screen at 1600 × 900 requires this.
- Evidence:
  - `npm run typecheck`, `npm run lint` and `npm run build` passed.
  - The full `npm test` gave 413 tests: 412 passed, and the one failure was the Shooting one-screen test, fixed by the
    `xl` change above.
  - After the last changes, `tests/browser.test.ts` passed 26 of 26, including both layout cases and every existing
    desktop layout test.
- Screenshots (OS temp folder): `jmp-small-dashboard-320.png`, `jmp-small-dashboard-1024.png`,
  `jmp-small-shooting-320.png`, `jmp-small-shooting-1024.png`, `jmp-small-rotations-320.png` and
  `jmp-small-rotations-1024.png`. In the full-page 320 shots the sticky header appears mid-page; that is a
  screenshot artifact.


<!-- blueprint:completion {"schemaVersion":2,"specBytes":11617,"specSha256":"fc1d5d029271a25313c0ee8eacdf1de201defd64351de3fa9bcb29dcb4333ea2","branch":"refs/heads/feature/small-screens","head":"c2de04471a41b27a190489a8c12aa9b69f6d187a","baseRef":"refs/heads/main","baseCommit":"c2de04471a41b27a190489a8c12aa9b69f6d187a","sourceTree":"3350860962d298db8184e4f217242dc64569856c","landing":"local-merge","absentOptional":[]} -->
