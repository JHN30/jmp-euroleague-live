# Feature: Court shot chart

**From build-plan:** feature 17b
**Build attempt:** 1
**Branch:** feature/court-shot-chart
**Status:** verified

## Goal

A viewer sees every field goal of the game where it was taken. Like the zone heat map, the chart is split between the teams: one half-court per team, side by side, each showing that team's shots as markers at their recorded coordinates: a filled dot for a made shot, a cross for a miss, in the team's colour. It updates as shots arrive and reuses the court drawing from the zone heat map (feature 17a).

## Design reference

- [blueprint/reference/court-shot-chart.png](../reference/court-shot-chart.png): one half-court (this feature draws one per team, side by side, like the zone heat map), hoop on the left, half-court line and "BACKCOURT" strip on the right, the shooter's right toward the top. Made shots are filled dots, misses are crosses, one colour per team (orange and cyan in the picture; use the project's primary for home and secondary for away, as the score-evolution chart does). Court lines only, no zone shading.
- Approximate look. Use the existing Overview panel style (Tailwind v4 tokens, no daisyUI).

## In scope

- **Coordinate check first.** "Once coordinates are verified": a test over the bundled game 48 recording confirms, for located field goals, that both teams' shots are in one frame (attacking the same hoop, shooter's right at `+x`) and inside the court: every made `2FGM` lies within the court bounds, three-pointers are at or beyond the three-point line (allowing a documented tolerance), and the share of located field goals outside the court (including past the half-court line, which `plotPosition` clamps onto the line) is reported. The zone heat map's rendering of both teams already looks consistent; this makes it an automated check.
- **Shared court floor.** Extract the floor lines and backcourt strip drawn inside `ZoneCourt` into one component (`src/components/CourtFloor.tsx`, the feed-frame group with the quarter-turn transform), used unchanged by `ZoneCourt` and the new chart. The zone heat map must render exactly as before.
- **Marker logic** in `src/lib/zones.ts` or a small `src/lib/shots.ts`: `chartShots(shots, homeCode, awayCode)` returns the located field goals (action `2FGM`, `2FGA`, `3FGM`, `3FGA`; free throws and unlocated shots excluded) as `{ id, side: "home" | "away", made, x, y, label }` with screen position from `plotPosition(x, y)` and a text label (player, clock, shot type, made or missed). Shots of any other team code are ignored.
- **Chart component** `src/components/ShotChart.tsx`: a court per team (heading with the team code), each the shared court floor plus that team's markers only: a filled circle for made, a cross for missed, home in primary, away in secondary, slightly transparent so overlaps read. Each marker carries an SVG `<title>` with its label for hover. Markers sit in the picture frame (not rotated), keyed by shot `id`.
- **Overview panel** (`src/components/OverviewTab.tsx`): "Shot chart", full width, after Shot zones, home and away courts side by side (stacked on narrow screens), with one legend (dot made, cross missed, team colours with codes). The note says how many field goals have no location and are not shown. Empty state when there are no located field goals or no header: "The shot chart appears once shots are recorded."
- **Accessibility:** the legend is real text and the markers differ by shape, not only colour. Each team's `svg` has `role="img"` and an `aria-label` with that team's made/attempted total; the individual markers are not announced (their data is in the box score and play-by-play).
- Updates with the data in live, replay and playback like the other Overview panels.

## Out of scope

- Filters (team, player, quarter, made or missed), click or selection behaviour, animation of new shots.
- Heat or density layers, shot zones changes, free-throw markers.
- Changes to the adapter, delivery, recordings or the `Shot` model.
- The Overview rebuild (feature 18).

## Build loop

`workflow.stepReview` is `feature` and `workflow.checkpointCommits` is `disabled`:

- Build all steps and run each step's focused check.
- Run `npm run build` and `npm test` once at the end.
- Present one review packet.

`/complete` makes the commit.

## Build steps

- [x] **1. Verify coordinates and build the marker logic.**
  - Write `chartShots` and `tests/shots.test.ts`.
  - **Done when** `node --import tsx --test tests/shots.test.ts` passes for: free throws, unlocated shots and other team codes excluded; made versus missed and home versus away assignment; screen position equal to `plotPosition`; a past-half-court shot clamped onto the line; and the game 48 coordinate check above, with its measured out-of-court count written in the test (any unexpected out-of-court shot beyond that count fails it).
- [x] **2. Share the court floor.**
  - Extract `CourtFloor.tsx` from `ZoneCourt.tsx` and use it there.
  - **Done when** `npm run typecheck` and the existing tests pass, and the zone courts render identically (compare a before and after render of the game 48 panel by eye).
- [x] **3. Chart component and panel.**
  - Add `ShotChart.tsx` and the "Shot chart" panel with legend and empty state to `OverviewTab.tsx`.
  - **Done when** `npm run typecheck` passes and, rendered over the game 48 recording, two courts show made dots and missed crosses, each in its team's colour, matching `chartShots`, hover titles carry player and clock, and the result is compared with the design reference by eye.
- [x] **4. Browser coverage.**
  - Extend the finished-game playback browser test with a `data-testid="shot-chart"` check.
  - **Done when** `node --import tsx --test tests/browser.test.ts` passes and asserts two courts at the end of playback whose marker counts add up to the located field goals of the recording, with both made and missed markers present and no page exceptions.

## Files / areas

- New: `src/components/CourtFloor.tsx`, `src/components/ShotChart.tsx`, `tests/shots.test.ts`, and `src/lib/shots.ts` unless the logic fits cleanly in `src/lib/zones.ts`.
- Changed: `src/components/ZoneCourt.tsx`, `src/components/OverviewTab.tsx`, `tests/browser.test.ts`.
- Reused: `src/lib/court.ts` (`COURT`, `plotPosition`, `toScreen`), `hasLocation` and `isFieldGoal` from `src/lib/zones.ts`, `Panel`, `PanelTitle`, `Empty`.

## Data / contracts

- `Shot` is unchanged: `{ id, team, player, action, x, y, minute, clock, points }`; `x`, `y` are centimetres from the hoop in the shooter's frame (`+y` toward the half-court line, `+x` to the shooter's right), `null` or `(-1, -1)` when unknown. `id` is unique per shot within a game.
- A shot is home when `team` equals `header.homeCode`, away when it equals `header.awayCode`.
- Made means the action ends with `M`.
- Feed text (player names, clocks) appears only in SVG `<title>` and the aria-label, rendered through React.

## Testing

- Logic and coordinate check: `tests/shots.test.ts` via `node --import tsx --test`, using the bundled `data/E2026-48.json.gz` only (other games in `recordings/` are git-ignored, so they are not part of the test; the spec makes no claim about them).
- Browser: one assertion in the existing playback test (skipped without Chrome, Edge or Chromium).
- Visual match is checked by eye on a rendered screenshot; no automated visual test and no live-game evidence is claimed.
- No Verify command; use `npm run build` and `npm test`.

## Notes for the AI

- Keep geometry in `court.ts`; do not retune the zone classifier or change the zone heat map's look.
- If the coordinate check shows the two teams are not in one frame in game 48, stop and report it instead of flipping one team's shots by guesswork.
- No dependencies; plain SVG.


<!-- blueprint:completion {"schemaVersion":2,"specBytes":7795,"specSha256":"eaf070db859576c73ecef08fc21b19b3bb1bdbec3b766fec3f1a30420a810694","branch":"refs/heads/feature/court-shot-chart","head":"ab0dd5e1d4bd4568edd353c25553edcbd95557cc","baseRef":"refs/heads/main","baseCommit":"ab0dd5e1d4bd4568edd353c25553edcbd95557cc","sourceTree":"8591190fc00e9aa863a25348fde2531c385b571a","landing":"local-merge","absentOptional":[]} -->
