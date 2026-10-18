# Fix: Catching-up mark on lagging panels

**Type:** Fix
**Status:** verified
**Branch:** fix/catching-up-mark-on-lagging-panels

## The problem

The score, period table, score chart and key players now follow the freshest feed. Two dashboard panels cannot: each event exists in only one feed.

- **Key plays** (one per team) list baskets, timeouts and fouls from Play-by-Play (CDN age ~16 s average, up to ~36 s).
- **Shooting** (one per team, zones or shot chart) is drawn from Points (~20 s average, up to ~30 s).

When those feeds trail, the panels silently miss the latest basket while the scoreboard already shows it. In the user's screenshot (game 56, Q1 07:34), RED's key plays showed only one basket at 9:0. Measured over games 55, 57 and 58 (recorded with the old ~20 s polling gaps):

| Game | Key plays behind | Shooting behind |
|---|---|---|
| 55 | 21% of play, median 19 s, max 93 s | 25%, median 31 s, max 216 s |
| 57 | 14%, median 17 s, max 63 s | 34%, median 41 s, max 133 s |
| 58 | 15%, median 14 s, max 67 s | 26%, median 21 s, max 193 s |

Streaks last tens of seconds, so a mark would be steady, not flickering. Missing plays and shots cannot be filled in from another feed, and holding the fast panels back would make the whole page 20-50 s late.

## The fix

Show a small "Updating" chip in a team's Key plays and Shooting panel headers while that panel's feed has not yet caught up with what a fresher feed reports for that team. It is a pure display signal: no data is invented or delayed.

- Pure helpers in `src/lib/` (no React), per team index (0 home, 1 away):
  - `playsBehind(data, code, i)`: true when the points Play-by-Play has logged for that team (2 per `2FGM`, 3 per `3FGM`, 1 per `FTM`, by team code) are fewer than `currentScore` for that team. Counting the baskets, not reading the plays' own score fields, is deliberate: those fields are empty on some baskets in every recorded game (1 to 8 per game), so a "last scored play" rule marked the panel behind while it already listed every basket (found checking game 56 in the running app).
  - `shotsBehind(data, code, i)`: true when that team's field-goal attempts in Points (`isFieldGoal`, same team code) are fewer than the box score's team field-goal attempts (2PT plus 3PT attempts from `totals.two` and `totals.three`). Points being ahead of the box score (3-5% of play) is not marked.
- `DashboardTab.tsx`: the Key plays and Shooting panel headers of each team show the chip when their helper says so. Styling: a small rounded chip in the existing muted style, text "Updating", `title` explaining which feed is behind ("Play-by-play has not caught up with the score yet" / "Shot data has not caught up with the box score yet"), and `data-testid="catching-up"`. No animation.
- Applies in live, replay and playback alike (the helpers read the same game data).
- Out of scope: detail pages, Key players (box score, already fresh), and the score evolution chart (already carried to the current score).
- Must not break: the dashboard layout at the three breakpoints (the chip fits in the existing header row next to the title), and the browser tests.

## Build steps

- [x] 1. **Lag helpers.** Add `playsBehind` and `shotsBehind` with unit tests: play-by-play level, behind for one team only, baskets without score fields still counted, misses and assists counted as nothing, nothing scored, no plays at 2:0; shots level, behind, ahead (not marked), other team's shots ignored, no box score (not marked).
   *Done when:* `npm run typecheck` and the new tests pass.
- [x] 2. **Chip in the panel headers.** Wire the helpers into the Key plays and Shooting headers in `DashboardTab.tsx`.
   *Done when:* `npm run build` and `npm test` pass. In the running app, playback of game 56 shows the chip on RED's key plays while its play-by-play trails the score, and it disappears once the feed catches up. A replay of the recordings confirms each chip is on for roughly the shares in the table above.

Result: in the running app (game 56), the RED key plays chip is off at 9:0 with all four baskets listed, comes on at 11:3 before the new basket arrives, and the shooting chips come and go as shot data lands; the header row stays one line at 1600 px and 390 px with no sideways scroll. A replay of games 55-58 puts the key plays chip on for 14-21% of play (median streak 14-19 s) and the shooting chip for 24-34% (median 21-41 s), matching the table above.

## Verify

- `npm run build && npm test` green.
- Playback (`npm run dev`, 5-10x): during play, the chip appears briefly on a team's Key plays or Shooting after its baskets, then goes away when the missing play or shot arrives. It never appears before tip-off or when nothing has been scored.


<!-- blueprint:completion {"schemaVersion":2,"specBytes":4738,"specSha256":"8b71a6a1bbcc82121760cb6ba4e74f675bbe9700d0dc603082d5ab91952f8c04","branch":"refs/heads/fix/catching-up-mark-on-lagging-panels","head":"7dd5a0335535cab30ec402079e3bca066fd2ddf9","baseRef":"refs/heads/main","baseCommit":"7dd5a0335535cab30ec402079e3bca066fd2ddf9","sourceTree":"15e237a9134d52c7253ac725524bebfd6e35f4ba","landing":"local-merge","absentOptional":[]} -->
