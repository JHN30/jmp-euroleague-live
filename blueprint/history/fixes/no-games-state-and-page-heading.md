# Fix: No-games state and page heading

**Type:** Fix
**Status:** verified
**Branch:** fix/no-games-state-and-page-heading

## The problem

Seen on the hosted `--auto` page on a day with no EuroLeague games:

1. **The header says "Reconnecting…" although nothing is wrong.**
   - `Header.tsx` knows two stream states: "Live" when an event stream is open, "Reconnecting…" otherwise.
   - With no game listed there is no stream to open (`feed.ts` reads `/api/games` and `/api/status` every 30 s
     instead), so a healthy page says it is reconnecting.
   - It also says "Reconnecting…" for the moment after load, before the first read or stream has been tried.
2. **"No games today." says nothing useful.**
   - The server already holds the whole season schedule (`scheduleCache`: starts, clubs, TV codes, names, rounds, and
     the clubs list's crests), but the page shows only that line (`status.ts`).
3. **The page heading is a slogan.**
   - "The game, as it happens / Live game centre. / Every possession. Every number. One place." (`PageHeading` in
     `Header.tsx`) repeats what the logo says.
   - The season pill beside it is the only fact.

## The fix

### 1. Header connection label

| Situation | Label | Dot |
|---|---|---|
| No game listed, and the last list read succeeded | No live games | idle |
| Before the first list read answers, or before a selected game's stream first opens | Connecting… | idle |
| The list read failed, or an open stream dropped | Reconnecting… | warn (as now) |
| Stream open; ended (final, expired, starts at); playback | as now | as now |

- `feed.ts` reports whether a list read has succeeded and whether the current game's stream has opened since it was
  selected.
- The Header picks the label from those flags.

### 2. Next round (`--auto` only)

Changed after review ("only next round, not all"): the panel shows the whole next round, over all its days, not only its
first day.

**Server**
- `ServiceStatus` gains `next`: the games of the next round, built from the cached schedule in memory, with no upstream
  call.
- In `--auto` with a read schedule, the first upcoming game is the one with the earliest start at or after the current
  window's end. `next` lists every game of its round that starts at or after the window's end, by start, then game code.
  When the schedule gives that game no round, `next` falls back to the games of its UTC day (the listing window's day
  rule).
- Each game carries its code and the same `GameSchedule` an opened game gets: start, clubs, TV codes, names, round,
  venue, and crests and short names once the clubs list has been read.
- The schedule-building code in `applySchedule` is shared, not copied.
- `next` is null in manual and playback runs, before the first successful schedule read, and when the season has no
  later game.
- The choice of games is a small pure function in `fixtures.ts` beside `listingWindow`.

**Page** (the no-games panel, shown only when `--auto` lists no games and the schedule has been read, as now)
- It shows:
  - "Next games", then "Round N" as the title (the first game's day when there is no round);
  - "First tip-off in 4 d 21 h 05 m", counting down by the minute;
  - with a round, the games grouped under each local day ("Tuesday 2 December");
  - one row per game: local tip-off time, home crest and name, "vs", away name and crest.
- Below 640 px the rows show TV codes instead of names, as the game strip does. Missing crests use the existing
  placeholder badge.
- With `next` null, the panel says "No games today." as now. When the countdown passes zero it says "Starting soon"
  until the list picks the games up.
- The standby, halt, and loading panels are unchanged.

### 3. Page heading

- **Eyebrow:** "EuroLeague 2026-27 · Round 12".
  - The round is the selected game's (`schedule.round`, else the header's round). With no game it is the next game
    day's round.
  - Without a round it shows the season alone. The separate season pill goes.
- **Title:** the day, "Thursday 27 November" (local, en-GB, no year). It is the selected game's start day, else today.
- **Subline:**
  - The listed games on that day by phase, zero parts left out: "4 games · 2 live · 1 final" or "1 game · upcoming".
    Live is `in-progress` or `finalizing`; upcoming is `waiting` or `pregame`.
  - With no games: "No games today · next on Tuesday 2 December", or "No games today" when `next` is null.
- The heading keeps its current place, styles, and phone layout. The dashboard tab still hides it.

### Must not break

- The "Live", "Final", "Updates stopped", "Starts HH:MM", and "Playback · downloaded" labels.
- The 30 s list and status reads with no stream.
- The standby, halt, and schedule-retry messages.
- The game strip.
- No sideways scroll at 320 px, and 40 px tap targets.
- No upstream request from `/api/status`.

## Build steps

- [x] **1. Header label.** `feed.ts` reports a successful list read and the stream's first open; `Header.tsx` shows
      "No live games", "Connecting…", or "Reconnecting…" by the table above.
      **Done when:** a browser test sees "No live games" on an `--auto` run with no game in the window. The existing
      test still sees "Reconnecting…" after the server stops and "Live" on a live game.
- [x] **2. Next round on the server.** A pure `nextRound` in `fixtures.ts`, `next` on `ServiceStatus` (shared
      type), built in the poller with the shared schedule builder.
      **Done when:** a unit test lists the next round across its days and no other round, falls back to the day
      without a round, orders ties by start then code, and returns none after the last game. `/api/status` on an `--auto` run with a mock schedule lists the next day's games
      with their facts, and `next` is null in manual mode.
- [x] **3. Next round panel.** The no-games panel shows the round, countdown, and matchups grouped by day.
      **Done when:** the no-games browser test reads the round, "First tip-off in", each day's heading, and one row
      per mock game with its time. At 390 px it shows TV codes, with no sideways scroll at 320 px. `status.test.ts` covers the
      fallback text.
- [x] **4. Page heading.** Eyebrow, day title, and subline as above; the season pill is removed.
      **Done when:** at Final state of game 66 (playback) the heading reads "EuroLeague 2026-27 · Round 7", that game's
      day, and "1 game · 1 final"-style counts. The no-games test reads "No games today · next on …".
- [x] **5. Tests and docs.** Update the browser and unit tests that read the old texts. Update README "Page states"
      and the `/api/status` description.
      **Done when:** the related tests pass after `npm run build`, along with `npm run typecheck` and `npm run lint`.

Built notes:

- The heading's helpers are pure (`frontend/src/lib/heading.ts`, tested in `tests/heading.test.ts`). The panel is
  `NextGameDay.tsx`. Crests that fail to load fall back to the TV-code badge.
- Live counts `in-progress` and `finalizing`; a single game reads "1 game · live", "1 game · final", or
  "1 game · upcoming".
- With no game selected, the eyebrow takes the next round, even while the schedule is still loading.
- At 1366 px the game rows span the panel: the time on the left and the matchup centred on "vs".

## Verify

1. `npm run dev -- --live --auto --season E2026 --interval 10 --no-log --no-record` on a day without games. Check:
   - the header reads "No live games";
   - the panel shows the next round with a countdown and matchups by day;
   - the heading shows the season and round, today's date, and "No games today · next on …".
2. `npm run dev`, at Final state of game 66. Check:
   - the heading shows that game's day and round;
   - the header still reads "Playback · downloaded".
3. Check 390 px and 320 px.
4. `npm run build`, then the related browser tests, `npm run typecheck`, and `npm run lint`.


<!-- blueprint:completion {"schemaVersion":2,"specBytes":7929,"specSha256":"ef6d1e3f0e3b372649db5149239b373aeef97a512e7b55af9288da7705d0dc60","branch":"refs/heads/fix/no-games-state-and-page-heading","head":"f542454f500ce97bc2fc6b41a1b8d422866be1ca","baseRef":"refs/heads/main","baseCommit":"f542454f500ce97bc2fc6b41a1b8d422866be1ca","sourceTree":"824a11238e851260006dd6efc45920f5ff3c6ef4","landing":"local-merge","absentOptional":[]} -->
