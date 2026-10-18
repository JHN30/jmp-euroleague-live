# Fix: Pregame layout and whole-number labels

**Type:** Fix
**Status:** verified
**Branch:** fix/pregame-layout-and-whole-number-labels

## The problem

- **Pregame layout.** Before the first shot the Shooting panel replaces its court with one line, "Shots appear once
  they are recorded." ([ShootingPanel.tsx:55](../../src/components/ShootingPanel.tsx#L55)). On a desktop the panel
  then shrinks to a few lines and Key plays grows to fill the column, so the dashboard looks different from the
  moment the first shot arrives and the layout jumps.
- **Decimal end labels.** The Score evolution end labels read the animated line ([charts.tsx:58](../../src/components/charts.tsx#L58)),
  so while a line moves to a new score they show in-between values such as `2.9686742535271526`.
- **Wrong zone note.** The Zones view's caption says "made/attempted · darker = higher FG%", but on the dark theme a
  zone gets brighter (more orange) with a higher FG%. The zone map reads clearly without a note.
- **Baskets without a score.** The feed leaves `POINTS_A`/`POINTS_B` empty on some baskets: RED's first four in game 56
  (08:50 to 07:34) stay empty even at the final whistle. Key plays, Moments, and Play-by-play's "Scoring only" then
  show or keep nothing for them.
- **Biggest lead shrinks.** The previous fix took the biggest lead from the per-minute Evolution series. Game 56 led
  9–0 and then 9–3 inside minute 2; the series keeps only 9–3, so the marker went from +9 to +6.

## The fix

1. **Shooting keeps its in-game shape without shots.** No separate empty return: the panel always draws its caption
   line, the Zones/Shots buttons, and the court (an empty zone map or an empty shot chart). The caption line shows
   "Shots appear once they are recorded." in place of the legend until the team has a field goal. The panel keeps
   `data-view` set to the current view. Key players keeps the line of its "+N: players tied for the lead" note even
   without a tie (invisible), so both teams' columns line up and nothing moves when a tie comes or goes; Key plays then
   takes the same share of the column before and during a game.
2. **End labels count in whole numbers.** The label shows the animated value rounded, so it counts up 1, 2, 3 with
   the line and settles on the reported score. The lead markers and `aria-label` already use the reported series.
3. **No zone note.** The Zones view's caption drops the legend; it shows only the "N without a location not shown" note
   when there is one (or the waiting text before any shot). The Shots view keeps its dot/cross key: made versus missed
   is not obvious from the markers alone.
4. **The server fills a basket's missing score.** In the play-by-play adapter, a basket (2FGM, 3FGM, FTM) with an empty
   score and a team gets the previous score plus its points for that team (team codes from the feed's `CodeTeamA` /
   `CodeTeamB`); a reported score always wins and resets the count. Every consumer then sees it. Check across the 7
   recordings: no basket left empty, every basket raises its team by exactly its points, every final equals the box score.
5. **Biggest lead from every scored play.** `biggestLeads(plays, series)` takes the largest margin over all scored plays
   (the first play that reached it), so it never shrinks; the marker sits at that play's minute on the line.
6. **Browsers revalidate the playback timeline.** The timeline route sent `Cache-Control: public, max-age=3600`, so after
   a server restart with steps 4–5 the browser kept its stored timeline (without the filled scores) for up to an hour.
   It now sends `no-cache`: the browser keeps its copy but asks every time, and gets a 304 while the ETag is unchanged.
   The page's own request also asks for `cache: "no-cache"`, so a copy already stored under the old one-hour policy is
   revalidated too (a hard refresh does not cover requests the page makes after loading).
7. **Free throws in Key plays.** A team's Key plays panel also lists its made (FTM) and missed (FTA) free throws, with
   the score at that moment. `keyMoments(plays, withFreeThrows)` adds them only for that panel; the game-wide Key moments
   (Moments view, Play-by-play's "Key moments only") stay as they are.

Must not break: reported play-by-play scores (never overwritten), the shooting view switch and court click, the "N without a location" note, the Key plays minimum
height from the previous fix, the end-label overlap separation, and the browser tests.

## Build steps

- [x] **Step 1 - Shooting without shots.** Drop the empty return; caption shows the waiting text when there are no
      shots. Key players reserves its tie-note line.
      *Done when:* at tip-off of a recorded game (playback "Tip-off") both Shooting panels show an empty court with
      the waiting text, and the panel heights match the same game a few minutes in (1440 × 900 and 1891 × 857).
- [x] **Step 2 - Whole-number end labels.** Round the label value.
      *Done when:* during playback the end labels only ever show integers while the lines animate.
- [x] **Step 3 - Drop the zone note.** Zones caption empty unless there are unlocated shots or no shots yet.
      *Done when:* the Zones view shows no FG% note; the Shots view still shows its key; the caption line keeps its
      height so the buttons and court do not move when switching views.
- [x] **Step 4 - Fill missing basket scores.** In `server/adapters.ts`, with a pipeline test.
      *Done when:* the test passes and all 7 recordings check out as above.
- [x] **Step 5 - Biggest lead from plays.** With unit tests including the game 56 9–0 then 9–3 case.
      *Done when:* during game 56 playback the marker only grows (+6, +8, +9).
- [x] **Step 6 - Revalidate the timeline.** `no-cache` on the timeline route and on the page's request; the HTTP test
      asserts the header and the 304.
      *Done when:* after a server restart a reload shows the new timeline without a hard refresh.
- [x] **Step 7 - Free throws in Key plays.** With the moments unit test.
      *Done when:* game 56 Q1 shows "Free throw made" and "Free throw missed" rows (Davidovac 02:26) in Key plays.

## Verify

- `npm run build`, then `npm test`.
- Restart the dev server (timelines are built from the recordings on first request), reload the page, then check game 56's Key plays at 07:34 shows 9–0.
- With `npm run dev` (playback), pick game 56, press "Tip-off": compare the dashboard with a few minutes later; play
  at 5× and watch the Score evolution labels count up without decimals.


<!-- blueprint:completion {"schemaVersion":2,"specBytes":6643,"specSha256":"be560f499cd70f6bd5ea44f17d20b9c81f2f7f6bd59166e2a1c9a9ba4709b1d8","branch":"refs/heads/fix/pregame-layout-and-whole-number-labels","head":"1ac657a1bc04116175bfbe473e62d19b12e67305","baseRef":"refs/heads/main","baseCommit":"1ac657a1bc04116175bfbe473e62d19b12e67305","sourceTree":"cb5ec675b1a53a67aed386cf87264f3a5903bfc5","landing":"local-merge","absentOptional":[]} -->
