# Fix: Compact Rotations tab with plus/minus

**Type:** Fix
**Status:** verified
**Branch:** fix/compact-rotations-tab-with-plus-minus

## The problem

The Rotations tab ([RotationsTab.tsx](../../src/components/RotationsTab.tsx)) is 1,465 px tall at 1600 x 900 (game
66, final state): two team panels of 704 px each, one under the other. You cannot see both teams at once, so you
cannot compare who was on court against whom.

Where the height goes, per team:

- **Rows:** 12 players at 32 px each (384 px).
- **Lineups:** five rows of 30 px with a full-width bar under each (about 180 px with the heading).
- **Extra lines:** a 42 px page title, a 52 px team heading, the "On court" line, and a legend line under the chart.

The tab also says how long each player and lineup played, but not how the team did in that time, which is the
question a rotation chart is opened to answer.

## The fix

Display only, apart from two new figures worked out in [rotations.ts](../../src/lib/rotations.ts). No server, model,
or adapter changes. Target: the whole tab is no taller than 520 px at 1600 x 900 and 700 px at 1366 x 768, so both
teams show on one screen.

1. **Both teams side by side from `2xl`** (1536 px), stacked below that, as on the Box score tab. Below `2xl` and
   from `xl` (1280 px), a team's lineups sit to the right of its chart, not under it. (Planned from `lg`; at 1024 px
   the lineup names need 29rem, which leaves the chart too narrow, so narrower windows keep lineups under the chart.)
2. **Tighter rows.** 20 px per player with a 14 px bar. Names as "C. Jones" (`playerName`) in a narrower name column,
   with the full name in `title`. The stint's `aria-label` keeps the full name.
3. **Plus/minus (new).** The team's score margin change while the player or five was on court.
   - **Player:** a `+/-` column next to `MIN`, from the box score's own `plusMinus`. Green above zero, red below,
     muted at zero or when the feed has none.
   - **Stint:** worked out from the scored plays between the stint's start and end, and added to the stint text:
     "Carlik Jones: Q1 10:00 – Q1 05:31, 4:29, 5 points, +6".
   - **Lineup:** the same sum over the time that five was on court, shown after its minutes: "6:42 · +5".
4. **Compact lineups.** One 20 px line per five: names, minutes, plus/minus, with the minutes bar drawn as the line's
   background tint, not as a separate bar under it. Still the five most used.
5. **Fewer extra lines.**
   - The "Rotations / Minutes on the court" title block goes; the tab already says where you are.
   - The team heading becomes one 28 px line: code in the team colour, name, and the minutes check pill.
   - The legend ("Dots are baskets, ticks are fouls; a red tick is the fifth") moves into a `Hint` in the team
     heading. The detail line under the chart stays, empty until a bar is hovered, focused, or tapped.
   - The "On court" line goes. The live dot before a name already marks who is on court.

Kept as they are:

- Player order (minutes, DNP last), baskets and foul marks, the fifth-foul red tick, the open-stint style while live.
- The minutes check and its three texts, and the warning shown on a player whose rebuilt minutes differ.
- Period labels and dividers, overtime included.
- Sideways scroll of the chart inside its panel on phones, with the name column pinned.
- Hooks: `rotations`, `rotation-row`, `rotation-min`, `stint`, `stint-detail`, `minutes-check`, `lineups`.

Must not break:

- No page-wide horizontal scroll at 390 px.
- Live: minutes are only checked at the end; open stints run to the latest play.

## Build steps

- [x] **Step 1 - Stint and lineup plus/minus.** In `src/lib/rotations.ts`, follow the score through all plays and add
      `plusMinus` to each `Stint` and each `Lineup` (from the team's own side).
      *Done when:* unit tests in `tests/rotations.test.ts` pass: in every recorded game at the final, each
      player's stints add up to the box score's `plusMinus` and each team's stints to five times its final margin
      (the top-five lineup list does not cover the whole game, so the team check uses stints); a stint with no
      scoring is 0, and a live open stint counts up to the latest play. Result: all players in all six games agree.
- [x] **Step 2 - Compact rows, heading, and lineups.** Changes 2, 4, and 5, plus the `+/-` column and the new stint
      and lineup texts from change 3.
      *Done when:* on game 66 at the final, each row is 20 px tall, each team shows 12 `rotation-min` cells and a
      `+/-` cell per player who played, and clicking a stint puts its text, ending in its plus/minus, in the detail
      line.
- [x] **Step 3 - Two teams side by side.** Change 1.
      *Done when:* the `rotations` block is at most 520 px tall at 1600 x 900 with the two panels side by side, and
      at most 700 px at 1366 x 768 with lineups to the right of each chart.
- [x] **Step 4 - Browser test.** Update "the Rotations tab shows each player's stints, the minutes check, stint
      details, and lineups" in [browser.test.ts](../../tests/browser.test.ts#L547): the stint text pattern with its
      plus/minus, no `on-court` line, the height checks from step 3, and the tab title check at
      [browser.test.ts:321](../../tests/browser.test.ts#L321), which looks for "Minutes on the court".
      *Done when:* that test and the live polling test pass, with no horizontal scroll at 390 px.

## Verify

- `node --import tsx --test tests/rotations.test.ts`
- `npm run build`, then `node --import tsx --test tests/browser.test.ts`
- By eye on game 66 (`npm run dev`): at "Final state" both teams fit on one screen at 1600 x 900; partway through
  the game the on-court players show the live dot and their open bars grow.


<!-- blueprint:completion {"schemaVersion":2,"specBytes":5756,"specSha256":"e9691786da776b6f3feff57bb46b8e5924121f8d008210da4f1ce98d65374aa0","branch":"refs/heads/fix/compact-rotations-tab-with-plus-minus","head":"4f7bad30c7d3f2492b4b5e5f1fcfa7d2d2ad478d","baseRef":"refs/heads/main","baseCommit":"4f7bad30c7d3f2492b4b5e5f1fcfa7d2d2ad478d","sourceTree":"8170f2413daefd7e2169154563e9b50e2e1c2052","landing":"local-merge","absentOptional":[]} -->
