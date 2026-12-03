# Fix: Default to the game in progress

**Type:** Fix
**Status:** verified
**Branch:** fix/default-to-the-game-in-progress

## The problem

The page opens whichever game the server lists first (`pick` in `frontend/src/lib/format.ts`, called from
`useGameFeed` in `frontend/src/feed.ts` on every list read and `games` stream event). The list order is the
`--games` order, the `--auto` discovery order (each batch by game code), or recordings by season and game. On a game
night with several games, a visitor can land on a game that has not started or has finished while another is live.
Once a game is selected it is kept while listed, so a page opened before tip-off never moves to the game that starts.

## The fix

Choose the default game by phase and start time, and keep following that choice until the visitor picks a game.

- **Best game** (a pure helper in `frontend/src/lib/format.ts`, replacing the "first in the list" fallback):
  1. a game whose listing `phase` is `in-progress`; with several, the earliest `schedule.start`
  2. otherwise the next game to start: the earliest `schedule.start` among games not `final`
  3. otherwise the earliest `schedule.start` of all
  - Ties, and games without a schedule (sorted last), go by game code (lower first). An empty list gives `""`.
- **Following** (`useGameFeed`): until the visitor selects a game in the game strip, every list update moves the
  selection to the best game. So a page opened at 18:00 moves to the first game when it tips off, and on to a later
  game once the earlier one is final.
- **The visitor's choice wins**: once they click a game in the strip, list updates keep that game while it is listed
  (today's behaviour). If it leaves the list, the selection goes to the best game and following resumes.
- Server, list order, and the game strip's order are unchanged. No address parameter, storage, or new option.
- Must not break: the selected game's stream and playback, the per-game resets in `App.tsx` (team, play-by-play
  filter), and a restart with other `--games` (a key that is no longer listed is replaced).

## Build steps

- [x] 1. **Best game and following.** Change `pick` to take the visitor's chosen key (empty until they pick) and
   otherwise return the best game; `useGameFeed` keeps that key in a ref, clears it when it leaves the list, and
   exposes a `select` for the game strip that sets it. Update `tests/format.test.ts`, and the browser test that relied
   on the first-listed default (it now checks the page opens the live game, then picks the one not opened).
   - Done when: `npm test` covers in progress over first-listed, earliest start among several in progress, next to
     start when none is live, all final, missing schedules, game-code ties, empty list, a kept manual choice, and a
     manual choice that left the list; `npm run typecheck` and `npm run lint` are clean.

## Verify

- `npm run build && npm test` green.
- Playback (`npm run dev -- --games all`): the page opens the earliest recording; clicking another game keeps it
  through list refreshes.
- Live (`--auto` on a night with several games): before tip-off the page shows the next game to start, moves to it
  when it goes in progress, and stays on a game you clicked.


<!-- blueprint:completion {"schemaVersion":2,"specBytes":3248,"specSha256":"7cb406b26332c3cf5b6a1b2a1c37c62cded293aae2f5c8a9503bdeccd5903ac1","branch":"refs/heads/fix/default-to-the-game-in-progress","head":"397d73a63d80f85a9089291bbdf7c68740c63493","baseRef":"refs/heads/main","baseCommit":"397d73a63d80f85a9089291bbdf7c68740c63493","sourceTree":"18f430a5f6fd9315e5ae7e20eea7cafa6e5c5c6c","landing":"local-merge","absentOptional":[]} -->
