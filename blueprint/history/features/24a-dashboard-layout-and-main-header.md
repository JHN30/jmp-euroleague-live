# Feature: Dashboard layout and main header

**From build-plan:** feature 24a
**Build attempt:** 1
**Status:** verified
**Branch:** feature/dashboard-layout-and-main-header

## Goal

Add a **Dashboard** view as the default screen: a desktop grid that fits the viewport on
load, laid out from the user's sketch, with the score header as its centrepiece. The
header shows the score, placeholder crests, period and clock, timeouts and TV timeouts,
and an animated +1/+2/+3 under the team that just scored. This step sets up the frame
that 24b to 24e fill in.

## Design reference

- Layout sketch: [main-dashboard-layout.png](../reference/main-dashboard-layout.png)
- Look: the existing production tokens in `src/index.css` (`panel`, `micro-label`,
  orange `primary` for home, cyan `secondary` for away). The header stays "similar to
  now", meaning the current `Scoreboard`.

Desktop grid (`lg` and up), three columns of about 1 : 2 : 1:

| Left (home) | Centre | Right (away) |
|---|---|---|
| Key players (about 30% height) | Main header: score and crests (about 48%) | Key players |
| Key plays (about 30%) | | Key plays |
| Shooting (about 40%) | Score evolution (about 52%) | Shooting |

Revised after review (user requests): use nearly the whole window, a smaller header, and
on desktop show only the dashboard boxes on screen, with the page header, playback
controls, and tabs a scroll up.

## In scope

- A new `Dashboard` tab, listed first and selected by default in live, replay, and
  finished-game playback. The other tabs stay unchanged.
- On the Dashboard view, `PageHeading` and the standalone `Scoreboard` above the tabs are
  hidden. The score header lives inside the grid instead. Other tabs keep today's layout.
- **Desktop screen (`lg`, 64rem and wider):** the grid alone is one screen tall (the
  viewport height less 0.75rem above and below, at least 36rem), and panels never grow
  past it: content that cannot fit clips or scrolls inside its panel.
  - When the dashboard opens (page load or choosing the tab), it scrolls itself to the
    top of the window, so only the panels show. The app header (not pinned on the
    dashboard), alerts, game selector, replay controls, and tabs sit above it, a scroll
    up. The footer sits below.
  - The dashboard and the app header span the full window width with 1.5rem gutters,
    instead of the 80rem column the other tabs use.
- **Below `lg`:** a simple single-column stack (header, score evolution, home panels, away
  panels) with no horizontal scroll at 390px. The real phone layout is a later feature.
- **Main header** (the existing `Scoreboard`, with a dashboard variant that fills its
  slot):
  - Compact enough to fit its slot at 1280×720. Placeholder crests are the current
    team-code badge, slightly smaller. The score is `text-5xl`, or `text-6xl` from
    1536px. Names and Home/Away labels stay.
  - The clock and status chip share one row, and the "Recorded clock" / "Clock as
    reported" note (with "Feed delayed") moves into the bottom bar.
  - Score, with each team's number in its own element so a gain badge can sit under it.
  - Period and clock as reported, the phase badge, starts-at for scheduled games, round,
    game, date, venue, last valid response, and "Feed delayed", all kept from today.
  - Key match moments use the existing `gameStatus` chip: Timeout · team, TV timeout,
    Coach's challenge, End of Qn, Halftime, End of game, Final, Play on.
- **Score gain badge:** when a team's reported score rises by 1, 2, or 3 between two
  renders of the same game, show `+1`, `+2`, or `+3` under that team's score. It rises and
  fades out over about 1.6 s. Each team has its own badge, and both can show at once.
  - No badge on first render, on game switch, when the score falls (correction or seeking
    back), or on rises larger than 3 (joining late, seeking forward, or several baskets
    in one poll).
  - A new gain while a badge is showing restarts it with the new value.
  - With `prefers-reduced-motion`, the badge appears and fades without moving.
  - The badge is decorative: drawn from a data attribute via CSS `::after` with empty alt
    text, so it never changes the score's text content and is not read aloud.
- **Score evolution panel** (centre bottom): the existing `Evolution` chart and its
  home/away legend. On desktop it is drawn at the panel's measured size, so it fills the
  panel with normal-size labels. Below `lg` it keeps its usual shape. Animation is 24d.
- **Six side panels:** titled frames (Key players, Key plays, Shooting), each with a team
  chip in its team colour and an empty state saying the panel is coming soon. Their
  content is 24b and 24c.

## Out of scope

- Key players and key plays content (24b).
- Shooting panel content, toggle, and animations (24c).
- Score evolution animation (24d).
- Panels opening detail pages, and moving Overview content (24e). The Overview tab stays
  unchanged and reachable.
- The phone-specific layout, and real crests or player photos (no feed supplies them).
- Server, socket, or data model changes. This feature is client-only.

## Build loop

`workflow.stepReview` is `feature`: build all steps, then present one review packet.
`workflow.checkpointCommits` is `disabled`: no commits per step. `/complete` makes the
single feature commit on `feature/dashboard-layout-and-main-header`.

## Build steps

- [x] **1. Score gain logic.** Add the pure `scoreGains(prev, next)` in
  `src/lib/scoring.ts`. It takes two `[home, away]` scores or nulls and returns a
  per-team gain of 1 to 3, or null. Add the `useScoreGains(score, key)` hook in
  `src/score-gains.ts`, following the `src/fresh.ts` pattern: a ref that is reset when the
  game key changes, a per-team badge with a sequence number so repeats restart, and one
  timer that clears expired badges, cleaned up symmetrically for StrictMode. Add
  `tests/scoring.test.ts`.
  *Done when* `npm test` passes new cases for: first render, +1/+2/+3, both teams at
  once, unchanged, a fall, a rise above 3, and nulls.
- [x] **2. Dashboard view and grid shell.**
  - Add `Dashboard` to `Tabs` (first) and to `playbackTabs`, and make it the default `tab`
    in `App`.
  - Add `src/components/DashboardTab.tsx` with the grid, the evolution panel, and the six
    titled placeholder panels. The header slot renders `Scoreboard`.
  - In `App`, skip `PageHeading` and the top `Scoreboard` on the Dashboard view. At `lg`,
    size the grid to the screen and scroll it into view when it opens.
  - Add `data-testid`s: `dashboard`, `dashboard-panel` (with `data-panel` names such as
    `home-key-players`), and `dashboard-header`.

  *Done when* `npm run typecheck` passes, and the dev server (`npm run dev`) shows the
  grid matching the sketch with no page scroll at 1280×720 and 1920×1080, and a single
  column at 390px. Check with Playwright screenshots, and say which sizes were actually
  captured.
- [x] **3. Main header and gain animation.**
  - Give `Scoreboard` a dashboard variant prop: it fills its slot and centres content
    vertically, with larger crest badges and score.
  - Split the score into per-team elements, each carrying `data-gain` and a sequence key
    from `useScoreGains`.
  - Add the `.score-gain` rule and `@keyframes` in `@layer components` of `src/index.css`,
    with a `prefers-reduced-motion` fallback.
  - The `[data-testid=score]` text stays exactly as before (for example `100:82FINAL…`).

  *Done when* playing game 48 in the dev server shows `+2`/`+3`/`+1` under the scoring
  team, seeking does not show large jumps, the other tabs' scoreboard still looks as
  before, and `npm run typecheck` passes.
- [x] **4. Browser tests.**
  - Update `tests/browser.test.ts` for the new default view: the tab list includes
    `Dashboard` first, and the Overview assertions click the Overview tab first.
  - Add assertions that the dashboard renders the header, the evolution chart, and seven
    panels (header and evolution excluded, six side panels), and that a `score-gain`
    badge appears during finished-game playback.

  *Done when* `npm run build` then `npm test` is fully green, including the browser tests
  (or the browser tests report skipped, if no Chrome is found).

## Files / areas

- `src/App.tsx`: default tab, Dashboard view, hiding `PageHeading` and the top `Scoreboard`
  on it, full width at `lg`.
- `src/components/Tabs.tsx`: the `Dashboard` tab name.
- `src/components/DashboardTab.tsx` (new): grid, panels, empty states.
- `src/components/Scoreboard.tsx`: dashboard variant, per-team score elements, gain
  badges.
- `src/components/charts.tsx`: `Evolution` `fill` mode (measured size on desktop), and
  `EvolutionLegend` shared with `OverviewTab.tsx`.
- `src/components/Header.tsx`: `dashboard` prop (full width and not pinned on desktop).
- `src/lib/scoring.ts` (new): `scoreGains`.
- `src/score-gains.ts` (new): `useScoreGains` hook.
- `src/element-size.ts` (new): `useElementSize`, a ResizeObserver hook for the chart.
- `src/index.css`: `.score-gain` badge and keyframes.
- `tests/scoring.test.ts` (new), `tests/browser.test.ts`.

## Data / contracts

- No server, socket, model, or URL changes. Everything reads the existing `GameState`.
- The score source is `game.data.header.score` (`[home, away]`), the same value the header
  displays. Gains compare consecutive values the client actually received or played back,
  per `game.key`.
- `scoreGains(prev: [number, number] | null, next: [number, number] | null):
  [number | null, number | null]`. A team's gain is `next - prev` when it is 1 to 3,
  otherwise null. Null inputs give `[null, null]`.
- All displayed text comes from the feed and renders as React text nodes. No
  `dangerouslySetInnerHTML`. The `data-gain` attribute only ever holds `+1`, `+2`, or `+3`.

## Testing

- Unit: `tests/scoring.test.ts` with `node:test` (cases in step 1).
- Browser: `tests/browser.test.ts` through `npm test`, after `npm run build`.
- Visual fit is not proven by DOM tests. Steps 2 and 3 use Playwright MCP screenshots of
  the dev server at the named sizes, and the review packet states exactly which were
  taken. Live-game behaviour is not exercised. Playback of recorded game 48 stands in for
  it.

## Notes for the AI

- Follow `coding-standards.md` React and Styling rules:
  - Component files export only components; the pure helper goes in `src/lib/` and the
    hook beside `src/fresh.ts`.
  - Utilities first. `@layer components` only for the `::after` badge and keyframes.
  - Text opacity no lower than 60%.
- Never simulate the clock or score. The badge reflects a reported change only.
- Keep `Scoreboard` working unchanged on the non-dashboard tabs. The variant only adds
  sizing.
- The placeholder copy must not mention build steps or feature numbers.
- Avoid re-render storms. `useScoreGains` keeps one timer and redraws only when a badge
  expires.
- Playback at high speed can produce many small rises. Each one restarting the badge is
  the intended behaviour.


<!-- blueprint:completion {"schemaVersion":2,"specBytes":11025,"specSha256":"1d05d51fa12954c2336d09a4aad69a18841ff66e7c282186da8a19cb33ce3fee","branch":"refs/heads/feature/dashboard-layout-and-main-header","head":"b3cec4077dfae97d9b4b2487bb547a6a3711b652","baseRef":"refs/heads/main","baseCommit":"b3cec4077dfae97d9b4b2487bb547a6a3711b652","sourceTree":"862dff10dc7cc60cc47d748e1d50977a834c1d8e","landing":"local-merge","absentOptional":[]} -->
