# Feature: Animated shooting panel

**From build-plan:** feature 24c
**Build attempt:** 1
**Status:** verified
**Branch:** feature/animated-shooting-panel

## Goal

Fill the two Shooting panels on the Dashboard (home and away, currently "Coming soon")
with that team's zone heat map by default. A click switches the panel to that team's shot
chart. When new shots arrive, they drop onto the court as O (made) or X (missed), and the
zone numbers count up and fade in.

## Design reference

- Layout sketch: [main-dashboard-layout.png](../reference/main-dashboard-layout.png); the
  Shooting panels are the bottom (about 40% height) boxes of the left and right columns.
- Look: existing `ZoneCourt` (heat map) and `ShotChart` (dot = made, cross = missed, home
  `primary`, away `secondary`). Tailwind v4 utilities only.
- The court picture is nearly square (1580 × 1520 view units), so in a panel about 440 ×
  290 px it is sized by height and centred.

## In scope

- **Shooting panel** (per team, using that team's shots only: field goals whose `team`
  equals the team's header code; free throws and shots without a location are excluded,
  as on Overview):
  - Default view: zone heat map (the existing `ZoneCourt` drawing and numbers).
  - Switch: clicking the court switches between heat map and shot chart. A two-button
    control in the panel header (`Zones` / `Shots`, `aria-pressed`) does the same, so the
    switch works from the keyboard. The view is shared (user review): switching either
    team's panel switches both, since comparing a heat map with a shot chart makes no
    sense. The choice lives in the dashboard and resets to heat map on reload or game
    change.
  - Dashboard compaction (user review): panel padding and gaps are smaller, and the side
    columns are wider (1.25 : 2 : 1.25). Key players shows PTS, REB, AST side by side
    (label, number, name; no avatar). Key plays rows are fixed-height with no team chip
    (the panel header names the team); the list shows a whole number of rows, at least
    two. The Shooting court is as large as the column width allows, and Key plays takes
    the vertical space left over.
  - The court is sized by the panel width and keeps its aspect ratio (no page scroll).
  - Empty state before any located field goal: "Shots appear once they are recorded."
    The control is hidden then. If some field goals have no location, a small note says
    how many are not shown.
  - Screen readers keep the existing `role="img"` label and the hidden zone table.
- **Shot drop:** a field goal that arrives after the panel first rendered (or after the
  game changed) animates onto the shot chart: it drops in from slightly above, with a
  small scale settle, as a filled dot when made and a cross when missed. Shots already
  there on first render, and a jump of more than 20 new shots at once (joining late,
  seeking forward), appear without animation, as `useFreshIds` already decides. Shots
  that arrive while the heat map is showing are not animated on the hidden chart; the
  chart is simply correct when switched to.
- **Zone numbers:** in the heat map, when a zone's made or attempted count rises, its
  `made/attempted` and percent count up from the old value to the new over about 0.6 s. A
  zone that gets its first shot fades in. Zone colour follows the final value. Nothing
  animates on first render or on a game change.
  - Counts display as reported: the animation only moves the displayed number to the
    reported one. When a count falls (a correction or seeking back), it jumps without
    animation.
  - With `prefers-reduced-motion`: no drop, no count-up, no fade; values just update.
- The Overview tab's Shot zones and Shot chart panels look and behave as before.

## Out of scope

- Score evolution animation (24d), detail pages and panels opening them (24e).
- Other shot filters (player, quarter, made/missed), a shared legend, or new shot data.
- Changing the court geometry, zone classification, or the Overview layout.
- Server, socket, or model changes. Client-only.

## Build loop

`workflow.stepReview` is `feature`: build all steps, then present one review packet.
`workflow.checkpointCommits` is `disabled`: no commits per step. `/complete` makes the
single feature commit on `feature/animated-shooting-panel`.

## Build steps

- [x] **1. Count-up logic.**
  - Add the pure `countUpValue(from, to, progress)` in `src/lib/tween.ts`: an eased
    whole-number step from `from` to `to` for `progress` in 0 to 1 (clamped), reaching
    `to` exactly at 1; a `to` below `from` returns `to` at once.
  - Add `useCountUp(target)` in `src/count-up.ts`: shows `target` immediately on first
    render and under reduced motion; otherwise animates from the displayed value to a
    new, larger target with `requestAnimationFrame`, cancelling cleanly on change and
    unmount (StrictMode-safe). Returns the displayed whole number.
  - Add `tests/tween.test.ts`.

  *Done when* `npm test` passes new cases: start, end, midpoint monotonic, clamping,
  equal values, a falling target.
- [x] **2. Animated, panel-sized heat map.**
  - Add optional props to `ZoneCourt`: `fill` (court sized by the available height, caption
    omitted) and `animate` (count-up through `useCountUp` and fade-in for a zone that
    appears after first render). Default behaviour is unchanged, so Overview is
    untouched. Count-up needs a small per-zone label component inside the SVG
    (numbers via `useCountUp`), because hooks cannot run in a `.map`.
  - Add the fade keyframe in `src/index.css` with a reduced-motion fallback.

  *Done when* `npm run typecheck` passes and the existing Overview browser assertions
  (zone attempts add up to the located field goals) still pass under `npm test`.
- [x] **3. Animated shot chart.**
  - Move `TeamCourt` from `ShotChart.tsx` into a new `src/components/ShotCourt.tsx`
    (exported as `ShotCourt`) with optional `fill` and `animate` props. `ShotChart` keeps
    using it unchanged.
  - With `animate`, markers use `useFreshIds` on the shot ids (key: game key) and a
    marker mounted fresh gets the drop animation (a CSS keyframe on the marker group with
    reduced-motion fallback, added to `src/index.css`), following the `EventRow`
    `useState(fresh)` pattern so a marker animates once.

  *Done when* `npm run typecheck` passes, Overview's shot-chart assertions pass under
  `npm test`, and in game 48 playback new markers drop in while seeking does not animate
  (Playwright, sizes stated).
- [x] **4. Shooting panel on the dashboard.**
  - Add `src/components/ShootingPanel.tsx`: per-side content with the view state, the
    header control, click-to-switch on the court area, empty state, and the
    missing-location note. It filters `game.data.points` by team code (via the existing
    `isFieldGoal`, `summarizeZones`, and `chartShots`).
  - In `DashboardTab`, render it in the two Shooting panels. The placeholder
    "Coming soon" fallback in `TeamPanel` is then unused, so remove it. Add
    `data-testid="shooting-panel"` and `data-view` (`zones` or `shots`).

  *Done when* `npm run typecheck` passes and, in game 48 playback at 1280×720 and
  1920×1080 (Playwright screenshots; say which were taken), both panels show a heat map
  that fits without clipping, a click or the `Shots` button shows the shot chart, and
  zone numbers count up as playback advances.
- [x] **5. Browser tests.**
  - Extend `tests/browser.test.ts`: both Shooting panels start as `zones`, show the
    team's own zone numbers (attempts across both teams add up to the located field
    goals at the end), a click switches to `shots` with one marker per located field goal
    of that team, and a second click returns to `zones`. The dashboard has no "Coming
    soon" text left.

  *Done when* `npm run build` then `npm test` is fully green (browser tests may report
  skipped if no Chrome is found, and the review packet says so).

## Files / areas

- `src/lib/tween.ts` (new), `src/count-up.ts` (new), `tests/tween.test.ts` (new).
- `src/components/ZoneCourt.tsx`: `fill`, `animate`.
- `src/components/ShotCourt.tsx` (new), `src/components/ShotChart.tsx`.
- `src/components/ShootingPanel.tsx` (new), `src/components/DashboardTab.tsx`.
- `src/index.css`: fade and drop keyframes.
- `tests/browser.test.ts`.

## Data / contracts

- No server, socket, model, or URL changes. Reads `game.data.points` and
  `game.data.header` codes, the same sources as Overview.
- `countUpValue(from: number, to: number, progress: number): number`.
- Shots are matched to a team only by exact header code, as `chartShots` does; a shot of
  any other code appears in neither panel.
- Player names appear only in marker `<title>` text nodes, as today. No new HTML
  injection.

## Testing

- Unit: `tests/tween.test.ts` through `npm test`.
- Browser: `tests/browser.test.ts` after `npm run build`. DOM tests do not prove the
  animation looks right or the court fits; steps 3 and 4 use Playwright screenshots of
  the dev server on recorded game 48 playback only, and the review packet states which
  sizes were taken. Live delivery is not exercised. Verify: none configured.

## Notes for the AI

- Follow `coding-standards.md` React and Styling rules: component files export only
  components (the court pieces stay in their own files), pure helpers in `src/lib/`,
  utilities first, `@layer components` only for keyframes, text opacity at least 60%.
- Effects (`requestAnimationFrame`, timers) must clean up symmetrically for StrictMode.
- Never invent numbers: the displayed value is always the reported one or a step on the
  way to it.
- Reuse `useFreshIds`, `summarizeZones`, `chartShots`, `isFieldGoal`, and the existing
  court drawings. Add no dependency.
- Key plays and the header read the raw feed; shots come from the separate `points`
  endpoint, so in live games a shot may appear a poll before or after its play. That is
  expected, not a bug in this feature.


<!-- blueprint:completion {"schemaVersion":2,"specBytes":10150,"specSha256":"ebc2b22b708bcce55b142ce2ed13cad5d1df3c475b1a8f427f9b3ecd62f13e40","branch":"refs/heads/feature/animated-shooting-panel","head":"99a655e81a826864e35b049cb1a5a284800de0ac","baseRef":"refs/heads/main","baseCommit":"99a655e81a826864e35b049cb1a5a284800de0ac","sourceTree":"a4405a5b26ad96a1b0156a2ce75a2b260f077b89","landing":"local-merge","absentOptional":[]} -->
