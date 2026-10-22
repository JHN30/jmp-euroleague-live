# Fix: Rotations tab

**Type:** Fix
**Status:** verified
**Branch:** fix/rotations-tab

## The problem

**Rotations** is a "Coming soon" placeholder (`ComingSoon` in `src/App.tsx`). The production app's Rotations page has, for each team:

- a row per player with bars for every stint on court across Q1–Q4;
- a minutes column;
- a "Matches the box score" badge.

The data for it is already polled. Play-by-play logs every substitution (`IN` and `OUT`, with player and clock), and the box score marks the starters and reports each player's minutes.

### Checked against the recordings

Minutes were rebuilt from the substitutions for every player in the 8 recorded games, with starters on court from 0:00:

| Result | Players | Detail |
|---|---|---|
| Exact match with the box score | 178 of 181 | within 1 second |
| Name mismatch | 2 | Both are the same player, Derrick Alston Jr. Play-by-play writes `ALSTON JR. , DERRICK` and the box score `ALSTON JR., DERRICK`; the player ID (`P014005`) is the same. The fix is to match by player ID, which `Play` does not keep today. |
| Real feed glitch | 1 | Game 56's Faye has an OUT (#269) numbered before the IN it closes (#287), so his rebuilt time is 2:48 over the box score's 17:38. The badge has to surface this, not hide it. |

**Left out on purpose: on-court plus/minus.** Rebuilt from the same stints, it did not reconcile with the box score's +/− in a first check. The cause is probably the order of free throws and substitutions logged at the same clock, but that is unproven. Points for and against while on court are left out until a later fix reconciles them. Points a player scores himself are counted from his own baskets and are not affected.

## The fix

### Data

- **Player ID on plays:** `Play` (`shared/model.ts`) gains `playerId: string`, mapped from `PLAYER_ID` (trimmed) in the `playbyplay` case of `server/adapters.ts`. It is empty for plays without a player.
- **Test fixtures:** existing `Play` literals in tests get `playerId: ''`.

### Calculations: new pure module `src/lib/rotations.ts`

`rotations(box, plays, codes, final)` returns, for each team, from that team's box score players. `codes` are the club codes, which are what plays carry.

**Stints**
- A player is matched to plays by `Player_ID`, trimmed on both sides.
- Starters (`IsStarter`) are on court from 0:00. An `IN` opens a stint and an `OUT` closes it, using game time from `elapsedSeconds` (`src/lib/flow.ts`).
- An `IN` while a stint is already open, or an `OUT` without one, is skipped; the minutes check then surfaces the problem.
- A stint still open at the end is closed at the game's end once it's final. During a live game it is closed at the latest play's game time and marked `open`.
- DNP players are listed after the others, with no bars.

**Minutes check**
- Rebuilt seconds are compared with the box score's "mm:ss" minutes.
- A difference of 2 s or less counts as a match.
- The team badge reads "Matches the box score" when every player matches. Otherwise it reads "N players differ", and each differing player's minutes cell shows the box score figure with a warning tone and a note such as "+2:48 rebuilt".

**Marks on the bars**
- **Baskets:** the player's own `2FGM`, `3FGM` and `FTM`, with points 2, 3 and 1.
- **Fouls:** personal (`CM`), offensive (`OF`), unsportsmanlike (`CMU*`) and technical (`CMT*`) fouls committed by the player, with the foul number from the play description's "(n)", as Key moments reads it. The 5th foul is highlighted.

**Stint details:** start and end (period and clock), length, and the points the player scored in it.

**Lineups**
- Each team's five-man units come from the stints: game time is split at every substitution, and each span is credited to the set of players on court for that team.
- Spans when a team does not have exactly 5 on court (feed glitches) are not credited to any lineup.
- The top 5 lineups by time together are shown with minutes:seconds. Players are listed by `playerName` ("T. Satoransky").

### Rotations tab

`src/components/RotationsTab.tsx` replaces the placeholder. It uses an eyebrow "Rotations", the title "Minutes on the court", and one `Panel` per team.

**Header**
- The team name (readable case) and a TV-code badge in the team colour, as on Game flow.
- The badge on the right: "Matches the box score" in the success tone, or "N players differ" in the warning tone.

**Grid**
- Columns: player name, the timeline across Q1–Q4 (overtime extends it, with period labels and divider lines), and MIN.
- Players are sorted by rebuilt minutes, most first, as production does.

**Bars**
- Stint bars in the team colour, rounded, positioned by game time.
- Basket marks are small dots above the bar: 1, 2 or 3 sized by points.
- Foul marks are small ticks below it; the 5th foul is a red tick with its title.

**Stint details**
- Each bar is a `button` with an `aria-label`, for example "Leday: Q1 10:00 – Q2 06:12, 13:48, 8 points".
- Hover or focus shows the same text in a small tooltip anchored to the bar.
- On a tap (touch), the detail shows in a line under the team's grid.

**Live**
- Players on court now (open stints) get the on-court dot (`Dot tone="live"`) next to their name.
- Their open bar grows with each update and has a pulsing right edge. The pulse is turned off under reduced motion.
- A line under the badge reads "On court: L. Leday, …".

**Lineups**
- Under each team's grid: "Most-used lineups", up to 5 rows of five names with time together and a bar scaled to the top lineup.

**Phones**
- Below `sm`, the timeline keeps a minimum width and the grid scrolls inside the panel, with the name column pinned like `data-table-sticky`. The page itself never scrolls sideways.

**Empty states**
- Before box score or play-by-play data arrives, each team panel shows `Empty` text.
- Before tip-off, the starters are listed with empty timelines.

### Decided during implementation

- **Minutes are only checked once the game is final.** While live, the box score's minutes trail the play-by-play clock, so mid-game mismatches would be false alarms. The badge reads "Checked against the box score at the end" until the final.
- **Stint details use the native tooltip and a detail line.** Hover shows the native `title` tooltip, and hover, focus or tap also fill the detail line under the grid. A floating tooltip inside the horizontally scrolling grid would be clipped at the top and bottom rows.
- **Names are readable.** Rows show "Zach Leday" (`fullName`) and lineups "Z. Leday" (`playerName`), in line with the readable-names choice on Overview.
- **Phones.** Below `sm`, the name column is 7.5rem and lineup names wrap instead of being cut off.
- **Shared helpers.** `gameSpan` (end and length of the game) moved into `flow.ts` for both tabs, and the minutes:seconds formatter became `gameTime` in `format.ts`.

### Must not break

- Key moments, the box score and Game flow are unchanged: they read `Play` but ignore `playerId`.
- `ComingSoon` stays in the codebase only if something else uses it. After this, no tab does, so remove it.

## Build steps

- [x] **1. Rotation calculations.**
  - Add `playerId` to `Play` and the adapter, and update the test fixtures.
  - Add `src/lib/rotations.ts` and `tests/rotations.test.ts`. The tests cover:
    - across all 8 recordings, rebuilt minutes match the box score for every player except game 56's Faye;
    - Faye is flagged, about 168 s over;
    - Alston Jr. matches by player ID despite the name spelling;
    - lineup spans total each team's game time, apart from spans without 5 on court;
    - a fifth foul is marked;
    - an open stint in a live game ends at the latest play.
  - **Done when:** typecheck and the unit tests pass.
- [x] **2. Rotations tab.**
  - Add `RotationsTab.tsx` and the wiring, and remove `ComingSoon`.
  - Update the browser test: the old Rotations placeholder check becomes a check of the real tab. On game 48's final state at 1440 px:
    - both team panels show "Matches the box score";
    - each player row's MIN equals the box score;
    - stint buttons have labels;
    - lineups are listed.
  - At 390 px there is no page-wide horizontal scroll.
  - **Done when:** the build and browser tests pass, and screenshots at 1440 px and 390 px look like the production layout.

## Verify

1. Run `npm run build` and `npm test`; all tests pass.
2. Restart the server, since `Play` changes.
3. Open **Rotations** on game 61 and compare with the production screenshots:
   - Leday 29:33 and Bryant 24:22 for Hapoel;
   - Edwards 24:18 for Virtus;
   - "Matches the box score" on both teams.
4. Hover a bar: it shows the span, length and points. Fouls and baskets are marked.
5. Open game 56 (Paris): Faye's minutes are flagged, and that team's badge says "1 player differs".
6. Play a game forward: the bars grow, and the on-court dots follow substitutions.


<!-- blueprint:completion {"schemaVersion":2,"specBytes":8894,"specSha256":"17d620eafebc6a5d2c3f4ed7ad28a9b10e1eca80e0af93b9c6a1645e21b00934","branch":"refs/heads/fix/rotations-tab","head":"45a28669a27e527dee1bc78a381f4f9146a2f432","baseRef":"refs/heads/main","baseCommit":"45a28669a27e527dee1bc78a381f4f9146a2f432","sourceTree":"60425183aae71f35ad102c2684617a95b616205f","landing":"local-merge","absentOptional":[]} -->
