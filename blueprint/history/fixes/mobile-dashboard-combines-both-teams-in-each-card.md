# Fix: Mobile dashboard combines both teams in each card

**Type:** Fix
**Status:** verified
**Branch:** fix/mobile-dashboard-combines-both-teams-in-each-card

## The problem

Below 1024 px the dashboard stacks every panel in one column
([DashboardTab.tsx](../../frontend/src/components/DashboardTab.tsx)): Scoreboard, the Zones/Shots switch, Score
evolution, then all three home panels (Key players, Key plays, Shooting), then all three away panels. With game 66 at
390 × 844:

- the dashboard is about 2,300 px tall;
- comparing the two teams' leaders, or their plays, means scrolling about 1,000 px between them;
- Key plays scrolls inside the page scroll (a fixed-height box sized for 48 px rows), and on a phone its rows wrap
  taller than 48 px, so the last row is cut in half;
- the "Both courts" Zones/Shots switch sits above Score evolution, far from the courts it controls.

## The fix

Below `lg` (64rem) the dashboard renders a second layout with **one card per topic, both teams in each card**, in
this order:

1. **Scoreboard**: unchanged (the existing `Scoreboard` with `fill`, and its Summary button).
2. **Leaders** (panel `leaders`): one row each for PTS, REB and AST, as a comparison: home leader name and value on the
   left, the stat label in the middle, away value and name on the right. The tie mark (`+1`) and the flash on a changed
   value work as in Key players today.
   - Each team's totals line (FG%, 3P%, REB, AST, STL, BLK, TO) stays, one line per team under the rows, starting with
     the team's TV code in its colour.
   - The Details button opens `players`.
3. **Key plays** (panel `key-plays`): one feed for both teams, newest first.
   - Each row shows the team chip (TV code in the team colour), so the team is named in text, not colour alone.
   - A filter switch above the feed: **All · home code · away code**, with `aria-pressed` and 40 px tap targets like
     the existing Zones/Shots switch. It resets to All for another game, as the shooting view does.
   - It shows the newest 5 rows at their natural height. Nothing scrolls inside the card and no row is cut off. The
     Details button (`Moments ›`) opens `plays` for more.
4. **Shooting** (panel `shooting`): the Zones/Shots switch moves into this card's header.
   - Below `sm` (40rem): one court, with a **home code · away code** team switch beside it (starts on home, resets for
     another game).
   - From `sm` to `lg` (tablet): both courts side by side, and the team switch is hidden. This uses CSS only: both
     `ShootingPanel`s render, and the one not chosen is `hidden sm:block`.
   - The Details button opens `shooting`.
5. **Score evolution**: unchanged.

**Pinned mini score.** On the mobile layout, once the dashboard's scoreboard has scrolled out from under the sticky
page header, the header shows a second thin row: `PAR 68–59 CZV · Q4 06:43`.

- It uses the same score, period and clock helpers as the Scoreboard (`currentScore`, `displayPeriod`, `sideCodes`),
  and the TV codes in their team colours.
- It is a button (at least 40 px tall) that scrolls the scoreboard back into view.
- It only shows on the dashboard below `lg`; on a desktop the header is already static there.
- The dashboard watches its scoreboard with an `IntersectionObserver` and tells `App`, which passes the row to
  `Header`. The observer disconnects when the dashboard unmounts (StrictMode-safe).

**How the code changes:**

- **Layout choice:** a small `useMediaQuery` hook (`frontend/src/media.ts`, `useSyncExternalStore` over
  `matchMedia`). `DashboardTab` picks the desktop grid or the mobile cards with it, so only one layout is in the DOM.
  The desktop grid, its scroll-settle and its focus restore stay exactly as they are.
- **Merged key plays:** `teamKeyPlays` in [moments.ts](../../frontend/src/lib/moments.ts) takes a list of team codes
  instead of one, so the same function builds one team's feed (desktop) or both (mobile). Free-throw trips still group
  per team.
- **Rows:** `EventRow`'s `compact` mode gets an option to keep the team chip.
- **Leaders:** a `Leaders` component next to `KeyPlayers`, reusing `topPerformers`, `teamLine` and the `StatValue`
  flash.
- **No new dependency**, and no change to the desktop panel names (`home-key-players` and so on) or to the detail
  views.

**Must not break:**

- the desktop dashboard at 1024 px and wider: same panels, names, layout and tests;
- the small-screens test at 320, 375, 425, 768 and 1024 px: no sideways scroll, no cut or clipped text, 40 px tap
  targets;
- focus returning to the Details button that opened a view, on the mobile cards too (their `from` names are `leaders`,
  `key-plays`, `shooting`, `score-evolution`);
- both themes; colours only from theme tokens;
- the production bundle.

## Build steps

- [x] 1. **Combined cards below 1024 px.** Add `useMediaQuery`, the mobile layout with Leaders, the merged Key plays
  with its filter, and Shooting with its switches inside, in the order above. Generalize `teamKeyPlays` to a list of
  codes.
  - Tests:
    - a `moments.test.ts` case: both codes give one newest-first feed with each team's free-throw trips still grouped,
      and one code matches today's result;
    - a browser test at 390 px: the panels are `leaders`, `key-plays`, `shooting`, `score-evolution` in that order
      after the scoreboard; Leaders has 3 rows; the feed has at most 5 rows with chips for both teams; the filter
      narrows it to one team; one court shows at 390 px and two at 768 px; each card's Details button opens its view
      and focus returns to it;
    - update the existing tests that read the old per-team panels or the shared switch at phone width (the 390 px
      pass in "team column headings keep all detail actions", the `key-plays` checks in the small-screens rules).
  - **Done when:**
    - typecheck, lint and build pass;
    - the related unit and browser tests pass, including the small-screens test;
    - at 390 × 844 the dashboard is about half its current height, and screenshots at 320, 390 and 768 px show the
      new cards with nothing cut off.
- [x] 2. **Pinned mini score.** Add the header row, the observer, and the scroll-back.
  - Browser test at 390 px: no mini score while the scoreboard is in view; after scrolling past it the header shows
    both codes and the current score; a tap brings the scoreboard back into view. At 1440 px it never shows.
  - **Done when:** the test passes, the small-screens test still passes, and a 320 px screenshot shows the row fitting
    under the header.
- [x] 3. **Review changes: scoreboard names, top line, period table, mini score fade.** Requested after review of steps 1
  and 2. These touch the scoreboard at every width, including the desktop dashboard.
  - **Top line:** "Round 7 · 22/10/2026", without "Game 66".
  - **Team names in the scoreboard:** the TV code below 640 px (it always fits); from 640 px the clubs list's
    abbreviated name (`schedule.shortNames`, from the v2 clubs list), else the full name as today (playback has no
    clubs list). Other views that use `TeamName` (Overview, Rotations, the quarter table) are unchanged.
  - **Period table fits without scrolling** at every width from 320 px, with overtime columns: no scroll box, tighter
    cells below 640 px. An overtime column shows only once that overtime is played (it no longer shows an empty OT2 at
    the end of OT1); the four quarters still show from the start.
  - **Mini score fades in:** the row sits just below the sticky header (absolutely positioned, so the header's height
    and the page never move) and fades and slides in over about 200 ms when it appears, and back out when it goes. No
    motion with reduced motion. While hidden it is not focusable.
  - Tests: update the short-names test (TV codes below 640 px; abbreviated names from 640 px with the list, full names
    without), the "Game 66" check, and the mini-score checks (shown state, its transition); add a check that the period
    table is no wider than its panel at 320 px in overtime (game 66 final has OT1).
  - **Done when:** typecheck, lint, build and the related browser tests pass, including the small-screens test, and
    screenshots at 320 and 375 px show the scoreboard with codes, the period table whole, and no sideways scroll.

## Verify

- `npm run typecheck`, `npm run lint`, `npm run build`, then
  `node --import tsx --test tests/moments.test.ts tests/browser.test.ts`.
- Manual: `npm run dev`, open the page in a phone-sized window (or the browser's device mode at 390 px), choose
  **Tip-off** or drag the replay to mid-game, then:
  - check the card order: Scoreboard, Leaders, Key plays, Shooting, Score evolution;
  - switch the Key plays filter and the Shooting team and Zones/Shots switches;
  - scroll down and check the mini score appears in the header, then tap it;
  - widen to 768 px for two courts side by side, then to 1024 px or more for the unchanged desktop dashboard.


<!-- blueprint:completion {"schemaVersion":2,"specBytes":8988,"specSha256":"0b1fa047bf3fe9915f541b4419ee8bdc0903ba146ad69beb3c6185578322c483","branch":"refs/heads/fix/mobile-dashboard-combines-both-teams-in-each-card","head":"797a57fd034424000dff303761f6d80e0363b3a4","baseRef":"refs/heads/main","baseCommit":"797a57fd034424000dff303761f6d80e0363b3a4","sourceTree":"0af37a887d933c6562ef4367142fff0e10706caf","landing":"local-merge","absentOptional":[]} -->
