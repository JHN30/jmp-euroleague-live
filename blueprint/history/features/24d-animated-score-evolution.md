# Feature: Animated score evolution

**From build-plan:** feature 24d
**Build attempt:** 1
**Status:** verified
**Branch:** feature/animated-score-evolution

## Goal

The score evolution chart on the Dashboard animates as new points arrive: the lines grow
smoothly to the newly reported values instead of jumping, and a dot marks the head of each
line. The Overview tab's chart stays as it is.

## In scope

- **What arrives.** The Evolution feed is cumulative points per game minute for each team.
  The newest minute's point is updated in place while that minute is played (for example
  27 to 30), and a new point is appended when the next minute starts. Both must animate.
- **Smooth growth** (dashboard chart only, `animate` prop on `Evolution`):
  - When the reported series changes, the drawn lines move from what is currently drawn to
    the new values over about 0.7 s, with an ease-out. A new point grows out of the line's
    previous end (its minute and its score both move from the previous end to the new
    values), and a rising last point climbs to its new value.
  - A change that arrives while an animation is running starts from what is drawn at that
    moment, so fast updates (playback at 60× or 300×) stay continuous and never jump back.
  - The vertical axis follows the drawn values, so a scale change (the highest score
    passing the current top tick) eases instead of snapping. The horizontal axis keeps its
    existing 0 to 40 (or beyond with overtime) minute marks.
  - A dot at the head of each line, in the team colour, shows where the line is now. It is
    decorative (`aria-hidden`) and is drawn only when there is at least one point.
- **No animation** (the chart just shows the reported values) on the first render, after a
  game change, and when the change is not a normal advance: a series that got shorter or a
  game that was switched, an earlier point that changed (a correction or a seek backward),
  or more than 3 new points at once (joining late, seeking forward). Also with
  `prefers-reduced-motion`.
- **Shown values stay the reported ones.** The animation only moves what is drawn toward
  the reported series. After it settles, the drawn points equal the reported points exactly.
  The accessible label of the chart is unchanged.
- **Empty and error states** are unchanged: "Waiting for scoring progression." while there
  is no series.
- The Overview tab's chart (`Evolution` without `animate`) and its legend look and behave
  as before.

## Out of scope

- Animating other panels (done in 24b and 24c) or adding hover tooltips, zoom, or new data.
- Changing the minute axis, colours, or legend, and phones' own layout.
- Server, socket, or model changes. Client-only.
- Detail pages (24e).

## Build loop

`workflow.stepReview` is `feature`: build all steps, then present one review packet.
`workflow.checkpointCommits` is `disabled`: no commits per step. `/complete` makes the
single feature commit on `feature/animated-score-evolution`.

## Build steps

- [x] **1. Series logic.**
  - In `src/lib/tween.ts` add two pure functions:
    - `canAnimateSeries(from, to)`: whether a change from the drawn series to the reported
      one is a normal advance. `from` and `to` are `{ minutes, home, away }`. True when
      `to` has the same length as `from` or up to 3 more points, no point before
      `from`'s last differs (in minutes, home, or away), and the series are not identical.
    - `blendSeries(from, to, progress)`: the series drawn at `progress` (0 to 1, clamped)
      on the way from `from` to `to`, eased out. A point of `to` that `from` lacks starts
      from `from`'s last point (its minute and each team's score). Point `i` of `from` that
      still exists moves linearly from `from[i]` to `to[i]`. At `progress` 1 it returns
      exactly `to`. Returns new arrays and never mutates its inputs.
  - Add cases to `tests/tween.test.ts`.

  *Done when* `npm test` passes new cases: identical series cannot animate, a rising last
  point can, one to three appended points can, four cannot, a shorter series cannot, a
  changed earlier point cannot; blend at 0 equals the start (with appended points sitting on
  the old end), blend at 1 equals the target exactly, midpoints are monotonic between the
  two, progress is clamped, and the inputs are not mutated.
- [x] **2. Animated chart.**
  - Add `useSeriesTween(series, resetKey, enabled)` in `src/series-tween.ts`: returns the
    series to draw. It shows `series` at once on first render, when `resetKey` changes,
    when `enabled` is false, when reduced motion is on, or when `canAnimateSeries` is
    false; otherwise it animates from the currently drawn series with
    `requestAnimationFrame` over 700 ms, cancelling cleanly on change and unmount
    (StrictMode-safe). It stores the drawn series and the animation start in refs and state
    the way `src/count-up.ts` does.
  - `Evolution` in `src/components/charts.tsx` gets an `animate` prop (default false),
    passes the reported series through the hook (key: `game.key`), draws from the returned
    series, and adds the head dots with `data-testid="evolution-head"` (one per team).
    `DashboardTab` passes `animate`. Hooks run before the early "Waiting" return.

  *Done when* `npm run typecheck` passes and Overview's chart still passes its existing
  browser assertions under `npm test`.
- [x] **3. Check and browser test.**
  - Extend `tests/browser.test.ts`: on the dashboard during playback, both head dots exist
    and, once the clock has advanced, each head dot sits on the end of its line
    (its centre equals the last point of that team's polyline after the animation has
    settled, which the test waits for after pausing); at the end the drawn points equal the
    recording's final evolution series for both teams.
  - Check in a dev server that playback of game 48 at 60× shows the lines growing and the
    axis easing (Playwright screenshots; say which games and sizes), and that seeking
    does not animate.

  *Done when* `npm run build` then `npm test` is fully green (browser tests may report
  skipped if no Chrome is found, and the review packet says so).

## Files / areas

- `src/lib/tween.ts`, `tests/tween.test.ts`.
- `src/series-tween.ts` (new).
- `src/components/charts.tsx` (`Evolution`), `src/components/DashboardTab.tsx`.
- `tests/browser.test.ts`.

## Data / contracts

- No server, socket, model, or URL changes. Reads `game.data.evolution`
  (`{minutes: number[], home: number[], away: number[]}`), the same source as today.
- `type Series = { minutes: number[]; home: number[]; away: number[] }`.
- `canAnimateSeries(from: Series, to: Series): boolean`.
- `blendSeries(from: Series, to: Series, progress: number): Series`.
- `useSeriesTween(series: Series | undefined, resetKey: string, enabled: boolean): Series | undefined`.
- Feed numbers render only as SVG coordinates and tick labels computed from numbers; no
  feed text is rendered.

## Testing

- Unit: `tests/tween.test.ts` through `npm test`.
- Browser: `tests/browser.test.ts` after `npm run build`. DOM tests do not prove the
  motion looks right; step 3 uses Playwright on recorded playback only. Live delivery is
  not exercised, and in live games the Evolution endpoint is the slowest-updating one
  (its response can be a minute old), so the lines will move in larger steps than in
  playback. Verify: none configured.

## Notes for the AI

- Follow `coding-standards.md` React and Styling rules: pure logic in `src/lib/`, hooks
  beside `src/count-up.ts`, effects clean up symmetrically for StrictMode, utilities first,
  text opacity at least 60%.
- Never invent values: the drawn series is always the reported one or a blend on the way to
  it. Do not add an easing or animation dependency.
- Reuse `useElementSize` and the existing chart geometry; do not redraw the chart in a
  different way. The reported series, not the drawn one, drives `aria-label` and any test
  that compares data.


<!-- blueprint:completion {"schemaVersion":2,"specBytes":7992,"specSha256":"a7c64969332cf99fa2e0a3f7cd972a0329fbd9b1f437e4a7a0f13ae7aab805f3","branch":"refs/heads/feature/animated-score-evolution","head":"2fb1f153efa9447351b139434fae77351db62172","baseRef":"refs/heads/main","baseCommit":"2fb1f153efa9447351b139434fae77351db62172","sourceTree":"a4100f5d80d47c0fe43543b807296b2e64680dc9","landing":"local-merge","absentOptional":[]} -->
