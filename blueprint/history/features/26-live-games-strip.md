# Feature: Live games strip

**From build-plan:** feature 26
**Build attempt:** 1
**Branch:** feature/live-games-strip
**Status:** verified

## Goal

Replace the page's game dropdown with a strip of game tiles so every configured or recorded game is visible at once:
team codes, the score or the start time, the period and clock, a LIVE indicator while a game is in play, and Final when
it is done. Live games come first, then upcoming games by start time, then finished games. Clicking a tile switches the
page to that game. The same strip serves live, replay, and playback modes.

## In scope

- **Team codes for games that have not opened.** The server already reads the season schedule once from the v2 games
  endpoint (`server/schedule.ts`). The overview records that each entry carries `local.club.code` and `road.club.code`.
  Keep those two codes with the start time, so a scheduled tile reads `HTA – VIR` before polling opens. Same request,
  no extra upstream calls.
- **Tile content by state:**

  | State | Shown |
  |---|---|
  | Upcoming (`waiting` / `pregame`) | `HOME – AWAY` · start time (e.g. `Wed 22 Oct, 20:05`); no start time → `Awaiting feed` / `Pregame` |
  | Live (`mode: live`, phase `in-progress` / `finalizing`) | green LIVE dot · `HOME 15 : 17 AWAY` · `Q1 · 03:08`; a break → `Halftime` / `End of Q3`; `finalizing` → `Finalizing` |
  | Replay (`mode: replay`, in progress) | as live, without the LIVE dot |
  | Final | score · `Final` |

  Codes fall back to the schedule codes, then to `Game <N>`. The period and clock come from the game's Header in the
  game list, as reported.
- **Order:** live and finalizing first, then upcoming by start time (games without a start time after those), then
  finished. Within a group the server's list order is kept, so playback still lists game 48 first.
- **Selection:** a click switches the game exactly as the dropdown did (`setKey`). The selected tile is highlighted and
  marked `aria-current`.
- **Layout:** the strip sits where the dropdown was. It is shown when there are two or more games (the dropdown's rule)
  and the tiles share its full width (each at least 10rem); it scrolls sideways only when they would be narrower,
  including at 390 px. Tiles are buttons in a labelled `nav` ("Games"),
  so Tab and Enter work.

## Out of scope

- Any new upstream request or polling change; feature 19's ramp-up test.
- Games beyond the configured `--games` or the recordings in `data/`: the strip shows only what the server lists today.
- Crests or logos (placeholders remain, as on the scoreboard).
- Changing the scoreboard, the dashboard, or the URL (the selected game stays out of the URL, as with the dropdown).

## Build loop

`workflow.stepReview` is `feature` and `checkpointCommits` is `disabled`: build all steps, run the narrow check per
step, run the full build and tests once at the end, then present one review packet. `/complete` makes the commit.

## Build steps

- [x] **Step 1 - Team codes from the schedule.** `fetchSchedule` keeps `local.club.code` and `road.club.code` per game
      with the start; `GameSchedule` gains optional `home` and `away` codes; `GameStore.setSchedule` treats a code
      change as a change. First confirm against a real schedule response (a recorded one if available, else one
      request) that those fields exist; if they do not, keep the codes absent and record that the tiles fall back to
      `Game <N>`.
      *Done when:* `tests/schedule.test.ts` covers codes present, codes missing (start still used), and an entry
      without a start skipped; `/api/games` for a not-yet-open live game includes `schedule.home` / `schedule.away`.
- [x] **Step 2 - Strip logic and component.** A pure helper in `src/lib/` orders the listings and derives each tile's
      label (codes, score or start, status text, live flag); `src/components/GameStrip.tsx` renders the tiles. The
      break label reuses the scoreboard's break rule from `src/lib/moments.ts` (exported, not copied).
      *Done when:* unit tests cover the order (live, then upcoming by start, then final, server order within a group),
      each state's text, the code fallbacks, and that only live mode gets the LIVE flag.
- [x] **Step 3 - Replace the dropdown.** `App.tsx` renders `GameStrip` instead of the `select`; the browser test that
      switched games through the `select` switches through a tile.
      *Done when:* in playback all recorded games show as Final tiles and a click opens that game; with `--live` and
      tomorrow's game numbers each tile shows its teams and start time before polling opens; no horizontal page scroll at
      1024 px and 390 px; the build and all tests pass.

## Files / areas

- `server/schedule.ts` - parse the two team codes alongside `utcDate`.
- `server/live.ts` (around line 168) - pass the codes into `store.setSchedule`.
- `server/state.ts` - `setSchedule` equality includes the codes.
- `shared/model.ts` - `GameSchedule = {start; opensAt; home?; away?}`.
- `src/lib/strip.ts` (new) - ordering and tile labels; `src/lib/moments.ts` - export the break label.
- `src/components/GameStrip.tsx` (new); `src/App.tsx` - replace the `select` at lines 91-104.
- Tests: `tests/schedule.test.ts`, `tests/strip.test.ts` (new), `tests/browser.test.ts` (game switch at lines 265-267).

## Data / contracts

- `GameSchedule` stays read-only and in memory; the new fields are optional, so finished-game listings (no schedule)
  and older clients are unaffected.
- `GameListing` is unchanged otherwise: `{key, season, game, mode, phase, header?, schedule?}`. Live scores reach the
  strip through the existing `games` socket event, which the server sends when the list changes.
- Team codes and names come from the feed and are rendered as React text, never as HTML.

## Testing

- Unit: `node --import tsx --test tests/schedule.test.ts tests/strip.test.ts`.
- Final gate: `npm run build`, then `npm test` (includes the headless browser tests).
- Manual: playback (`npm run dev`) for finished tiles; tonight, `npm run dev -- --live --season E2026 --games <tomorrow's
  numbers> --interval 10` for scheduled tiles; tomorrow's live run for the LIVE state. Live and break tiles are not
  observable before tomorrow, so the unit tests pin them.

## Notes for the AI

- Keep the existing listing order as the tiebreaker so game 48 stays first in playback.
- The LIVE dot follows the scoreboard's rule: only `mode === "live"`, green as on the scoreboard's badge.
- Reuse `startText` from `src/lib/format.ts` for the start time.
- Match the dashboard's chip and focus styles (`focusRing`, `rounded-field`, team accent colours).


<!-- blueprint:completion {"schemaVersion":2,"specBytes":6660,"specSha256":"f8c2d4cfc57d3cf7115d412379d1d494bb4f68b4ee54dcf74142e26bb9f9bf78","branch":"refs/heads/feature/live-games-strip","head":"5314fb61474e7edde42d0c491def962d76c2a1f8","baseRef":"refs/heads/main","baseCommit":"5314fb61474e7edde42d0c491def962d76c2a1f8","sourceTree":"b5290d0a2c6065942b231a728081754b05cc7bb3","landing":"local-merge","absentOptional":[]} -->
