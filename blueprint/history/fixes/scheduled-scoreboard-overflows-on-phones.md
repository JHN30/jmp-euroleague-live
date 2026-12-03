# Fix: Scheduled scoreboard overflows on phones

**Type:** Fix
**Status:** verified
**Branch:** fix/scheduled-scoreboard-overflows-on-phones

## The problem

Before a game opens (the `Scheduled` state, before pregame), the dashboard scoreboard (`Scoreboard` in
`frontend/src/components/Scoreboard.tsx`, `fill` mode) broke apart on phones (seen at ~390 px on game E2026 Efes vs
Valencia):

- **Teams pushed off the card:** the home crest, `HOME` label, and code were cut off at the left, and the away team
  did not show at all.
- **Start line running off the card:** "Starts Thu 3 Dec, 18:30 CET · TURKCELL BASKETBALL DEVELOPMENT CENTER" ran
  past the right edge.

Root cause: before Header has data, the `starts-at` line appended the schedule's venue and was a single
`truncate` (no-wrap) line. It sits in the score's middle grid column, which is `auto`, while the team columns are
`minmax(0,1fr)`. The `auto` column grew to the line's full one-line width and squeezed both team columns to zero.
The venue was also a duplicate: the card's footer already shows it.

A smaller blemish in the same view: the phone Leaders rows showed "- -" on each side before any stats (a dash for
the missing name plus a dash for the missing value).

## The fix

1. Drop the venue from both `starts-at` lines (dashboard and non-dashboard); the footer keeps showing it.
2. Below `sm`, cap the score's middle column (`max-w-[10.5rem] sm:max-w-none`) and let the dashboard start line wrap
   (`text-balance`). From `lg` it keeps its fixed one-line height and truncation (`lg:h-4 lg:truncate`), so the
   desktop header and its pregame period table spacing are unchanged.
3. In `LeaderSide` (`frontend/src/components/KeyPlayers.tsx`), show no name placeholder without a leader; the value's
   "-" alone says there is none. The desktop Key players cells are unchanged.

Must not break: the `starts-at` text still begins "Starts <weekday> <day> <month>, <hh:mm>" (browser tests), the
venue still appears on the card, the pregame start line stays clear of the period table at 1024 to 1600 px, and no
fan view scrolls sideways at 320 to 1024 px.

## Build steps

1. [x] **Keep the scheduled scoreboard inside the card on phones.** Apply the three changes above.
   - Done when: with a game that has not opened, the dashboard at 320 and 390 px shows both crests, `HOME`/`AWAY`,
     both codes, and the start time inside the card, with the venue in the footer; Leaders rows show a single "-"
     per side; desktop at 1024 px is unchanged apart from the start line no longer carrying the venue.

## Verify

- Done in the implementing session:
  - `npm run typecheck` and `npm run build` passed; `npm run lint` reports the same 45 warnings as on `main`, no errors.
  - `node --import tsx --test tests/browser.test.ts`: 30 of 30 passed (includes the start-time text, pregame period
    table clearance at 1024/1366/1536/1600 px, and the 320 to 1024 px no-sideways-scroll checks).
  - Screenshots of a mocked not-yet-open game (mock upstream, `MOCK_SCHEDULE='{"48":7200}'`, `--live --games 48`) at
    390 x 844, 320 x 700, and 1024 x 700: teams and start time inside the card at both phone widths; desktop as before.
- Not run: the full `npm test` suite.
- Manually: `npm run dev -- --live --season E2026 --games <code of a game starting later today> --interval 10 --no-log --no-record`,
  open the page at a phone width (DevTools device mode, 320 to 430 px) before the game opens; both teams, the start
  time, and the venue footer sit inside the scoreboard card.


<!-- blueprint:completion {"schemaVersion":2,"specBytes":3539,"specSha256":"1977e8acaf33fec8a4c84c48202a7387955068a64a45a0c84c8461958b10ea97","branch":"refs/heads/fix/scheduled-scoreboard-overflows-on-phones","head":"919e5cd7cf266dc25ed286d335e118035d543e53","baseRef":"refs/heads/main","baseCommit":"919e5cd7cf266dc25ed286d335e118035d543e53","sourceTree":"4cced40963d3a19a6a846f5d0911a30316c88649","landing":"local-merge","absentOptional":[]} -->
