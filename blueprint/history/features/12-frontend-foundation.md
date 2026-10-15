# Feature: Frontend foundation

**From build-plan:** feature 12
**Build attempt:** 1
**Branch:** feature/frontend-foundation
**Status:** verified

## Goal

Put the frontend on the same footing as the production JMP EuroLeague app before any new UI
features: Tailwind v4 (no daisyUI), React fast refresh, `src/main.tsx` split into focused
components, and the page restyled to the production visual language. Behavior stays exactly as it
is today: same data, same tabs, same live updates, same states.

## Design reference

- `reference/production-index.css` - the production stylesheet, kept as a reference only (never
  imported). Port the dark theme tokens and the patterns listed below; leave everything else.
- Tokens (dark theme only), same names as production so classes move over unchanged:
  `--color-base-100/200/300`, `--color-base-content`, `--color-primary(-content)` (orange),
  `--color-secondary(-content)` (cyan), `--color-accent(-content)` (teal), `--color-neutral`,
  `--color-info`, `--color-success`, `--color-warning`, `--color-error` (each with `-content`),
  `--color-rank-leader(-content)`, `--radius-field: 0.375rem`, `--radius-box: 0.5rem`,
  `--weight-display: 900`. Values are the production `dark-euroleague` oklch values.
- Patterns to reproduce with Tailwind utilities (plus a small component layer only where a pattern
  needs pseudo-elements or `color-mix`): `app-shell` background (base-200 with orange and teal
  corner glows and the 30px diagonal grid), `panel` (base-100, 1px base-300 border, radius-box),
  inset well (`rounded-field border border-base-300 bg-base-100/60 p-2 sm:p-3`), `eyebrow`,
  `micro-label`, the 60/65/70 text-opacity scale, level-1 and level-2 tab strips with the growing
  orange underline, `status-chip`, `stat-badge`, theme scrollbars, tabular numbers, and
  `viz-svg` chart styling.
- Layout: mobile first with three layouts (base, `sm` 40rem, `lg` 64rem). Page gutter
  `p-3 sm:p-5 lg:p-8`, container `mx-auto w-full max-w-7xl min-w-0`, panels `p-4 sm:p-5`, gaps
  2/3/4-5/6 as in production.
- Font stack and `font-synthesis: none` as production (Inter if installed locally, otherwise
  system UI; no web font download).

## In scope

- Dev dependencies: `tailwindcss` v4, `@tailwindcss/vite`, `@vitejs/plugin-react` (versions
  compatible with the installed Vite 7.3 and React 19.3).
- `vite.config.ts`: add the React and Tailwind plugins; keep `build.outDir: 'dist'` and the
  existing server settings.
- `src/index.css`: `@import "tailwindcss"`, the `@theme` tokens above, base styles, and the few
  component classes that utilities cannot express cleanly. Replaces `src/style.css`, which is
  deleted at the end.
- Split `src/main.tsx` into components and small modules (see Files / areas). The entry file only
  mounts `<App/>` in `React.StrictMode`.
- Restyle every existing surface to the design reference: header and connection indicator, page
  heading and mode tag, game selector, alerts, scoreboard, replay lab, tab strip, Overview
  (evolution chart, quarter table, team comparison, latest possessions), Box score (team toggle,
  player table, totals, footnote), Play-by-play (period select, scoring-only filter, event list),
  Source health (table, status, stale marker, next check, feed notes), footer.
- Box score and Source health tables scroll sideways inside their panel on a phone with the first
  column pinned (production `data-table-sticky` pattern).
- Tabs become an accessible tab strip: `role="tablist"`, `role="tab"` with `aria-selected`, the
  panel with `role="tabpanel"`; keyboard focus visible.
- Stable test hooks (`data-testid`) on the elements the browser tests read, and the tests moved
  from class selectors to those hooks before any restyling.
- `index.html` `theme-color` updated to the new base color.
- Commit `reference/production-index.css` with this feature as the design reference.
- Docs: `blueprint/context/coding-standards.md` Styling and Project Structure sections describe
  the new reality (Tailwind v4 now, component layout).

## Out of scope

- daisyUI and its components.
- The production light theme and a theme switcher.
- Any new data, view, or behavior: burst reveal (13), readable events (14), key moments and
  clock (15), top performers (16), shots and zones (17), overview page (18). Patterns such as
  `kpi-chip` are ported only if an existing surface uses them.
- Server, Socket.IO, polling, logging, recording, or `shared/model.ts` contract changes.
- Production-only styles: standings, race, leaderboards, lineups, rotations, explained tables,
  headshots, select picker styling.
- Downloading or bundling web fonts.

## Build loop

`workflow.stepReview` is `feature` and `workflow.checkpointCommits` is `disabled`: implement all
steps in order, keeping each step working (`npm run build` and `npm test` green), then present one
feature-level review packet. No step checkpoint commits. `/complete` creates the final commit on
`feature/frontend-foundation`.

## Build steps

- [x] 1. **Branch and tooling.** Create `feature/frontend-foundation` from `main`. Install
  `tailwindcss`, `@tailwindcss/vite`, `@vitejs/plugin-react` as dev dependencies (confirm the
  versions resolve against Vite 7.3 and React 19.3 before installing). Add both plugins to
  `vite.config.ts`. Create `src/index.css` with the Tailwind import and the `@theme` tokens, import
  it from the entry before `style.css`. Confirm the dev server (which loads `vite.config.ts`
  through `server/index.ts`) and `--production` both pick up the plugins.
  Done when: `npm run build` passes; `npm test` passes (23); the dev page renders in headless
  Chrome with no console errors; editing a component in dev updates it in place without a full
  page navigation (fast refresh), observed through the existing CDP driver.

- [x] 2. **Split components and add test hooks (no visual change).** Move `src/main.tsx` into the
  files listed under Files / areas, formatted per coding standards. Keep all behavior, effects,
  and StrictMode-safe socket handling identical. Add `data-testid` hooks and switch
  `tests/browser.test.ts` to them. Add `role`/`aria-selected` to the tabs.
  Done when: the page looks as before (before/after screenshots at 390px and 1280px);
  `npm run typecheck`, `npm run build`, and `npm test` pass; the browser tests no longer reference
  class names.

- [x] 3. **Shell and scoreboard restyle.** App shell background, header and connection indicator,
  page heading and mode tag, game selector, alerts (`role="alert"` kept), scoreboard, replay lab,
  and the level-1 tab strip, using Tailwind utilities and the ported tokens and patterns.
  Done when: screenshots at 390px, 640px, and 1280px match the design reference direction with no
  horizontal page scroll; the replay controls still work (play, seek, speed, shortcuts);
  `npm run build` and `npm test` pass.

- [x] 4. **Tab content restyle and remove `style.css`.** Overview panels (evolution chart as
  `viz-svg` in an inset well, quarter table, comparison bars, latest possessions), Box score
  (toggle as a level-2 strip, sticky first column, totals row, footnote), Play-by-play (filters,
  event list with team colors), Source health (table with status chips, stale marker, next check,
  sticky first column; feed notes), footer. Delete `src/style.css` and its import.
  Done when: every tab renders with live data and in replay at 390px and 1280px (screenshots);
  empty, loading, halted, stale, error, and replay states still render (checked against the replay
  fixture's pregame and final positions and the mocked upstream); no remaining reference to
  `style.css`; `npm run build` and `npm test` pass.

- [x] 5. **Docs and final verification.** Update coding standards (Styling: Tailwind v4 with the
  production tokens; Project Structure: component layout). Stage `reference/production-index.css`.
  Done when: `npm run typecheck`, `npm run build`, and `npm test` all pass; standards no longer
  say Tailwind is planned.

## Files / areas

- `package.json`, `package-lock.json` - three dev dependencies
- `vite.config.ts` - plugins
- `index.html` - `theme-color`
- `src/main.tsx` - entry only (createRoot + StrictMode + `index.css`)
- `src/App.tsx` - layout, tab state, composition
- `src/socket.ts` - the module-level Socket.IO client, `reconnect`, and the connection and
  subscription logic now in `App` (as a `useGameFeed` hook or equivalent), unchanged behavior
- `src/lib/format.ts` - `stamp`, `clockAge`, `relative`, `pick` (pure; no socket import)
- `src/components/` - `Header`, `Scoreboard`, `ReplayLab`, `Tabs`, `OverviewTab`, `BoxScoreTab`,
  `PlayByPlayTab`, `SourceHealthTab`, `Evolution`, `QuarterTable`, `Compare`, `PlayerRow`,
  `PanelTitle`, `Empty`, `Footer` (merge or rename where a split adds no clarity)
- `src/index.css` - Tailwind import, `@theme`, base and component layer
- `src/style.css` - deleted in step 4
- `tests/browser.test.ts` - selectors to `data-testid`
- `tests/format.test.ts` - new, for the extracted pure helpers
- `reference/production-index.css` - committed, not imported
- `blueprint/context/coding-standards.md`

## Data / contracts

- No change to `shared/model.ts`, Socket.IO events (`watch`, `snapshot`, `games`,
  `replay-control`), acknowledgements, `/api/games`, or server code.
- `GameState` is consumed exactly as today. Clock and scores are still displayed as reported.
- Test hooks (stable contract for tests): `data-testid` values `tabs` (tablist), `connection`,
  `score` (scoreboard), `panel-note` (panel subtitles), `box-table`, `pbp-count`, `sources-table`,
  `footer`. Alerts keep `role="alert"`.

## Testing

- Existing suite stays green after every step: `npm run build` then `npm test` (23 tests,
  including the dev-mode browser test that checks every tab updates live without a reload, and the
  production restart test).
- New `tests/format.test.ts` covers the extracted pure helpers: `relative` (future, past, now,
  null), `stamp` (null), `pick` (keeps a present key, falls back to the first game, empty list).
- Visual evidence is screenshots captured through `tests/support/browser.ts` (CDP
  `Page.captureScreenshot`) at 390px, 640px, and 1280px against replay mode and a mocked live
  server. These are review evidence, not automated assertions; no visual regression suite is added.
- Fast refresh is checked once in step 1 by editing a component during a dev session and observing
  no main-frame navigation.

## Notes for the AI

- Functionality outranks visuals: if a restyle risks a behavior change, keep the behavior.
- Keep every existing state: "Loading game state", "Awaiting feed", empty-panel texts, halted
  banner, error alert, stale/"Feed delayed" markers, "Reconnecting", replay-only sections, and
  the live/replay footers and notes.
- `React.StrictMode` stays; effects must subscribe and unsubscribe symmetrically. Do not reload the
  page to recover state.
- Use the production token names so utilities read `bg-base-100`, `text-primary`, etc. Prefer
  utilities; add a component class only for pseudo-elements (tab underline), `color-mix`
  backgrounds, or the scrollbar rules.
- Dynamic widths (comparison bars) may stay inline styles (data-driven values).
- Text opacity never below 60% for readable text.
- The dense one-line style is replaced by formatted code in every file this feature touches.
- Vite in dev runs inside `server/index.ts` with `root` set to the project, so `vite.config.ts`
  plugins apply there; production serves `dist/`.


<!-- blueprint:completion {"schemaVersion":2,"specBytes":11520,"specSha256":"ce152dd2f6c128386f5913d030c664cf07329a552c2b9138f1e30578fee8f7ed","branch":"refs/heads/feature/frontend-foundation","head":"89a5d193e3d10a05ad418c97c037ab41fb632980","baseRef":"refs/heads/main","baseCommit":"89a5d193e3d10a05ad418c97c037ab41fb632980","sourceTree":"88550455e21dc07619ae255d2fc9db1c679fd03f","landing":"local-merge","absentOptional":[]} -->
