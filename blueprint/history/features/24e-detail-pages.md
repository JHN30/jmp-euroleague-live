# Feature: Detail pages

**From build-plan:** feature 24e
**Build attempt:** 1
**Status:** verified
**Branch:** feature/detail-pages

## Goal

Each Dashboard panel opens a full detail view, and the current Overview tab's content moves
into those detail views. The Overview tab goes away: its panels are reached from the
dashboard instead.

## In scope

- **Five detail views**, each a page of existing panels (nothing is redesigned), reached
  from the dashboard panel that matches it:

  | Dashboard panel (opens from) | Detail view | Content, moved from Overview |
  |---|---|---|
  | Score header | Game summary | Quarter by quarter, Team comparison |
  | Score evolution | Score evolution | The score evolution chart and its legend |
  | Key players (home or away) | Players | Top performers |
  | Key plays (home or away) | Plays | Key moments, Latest possessions |
  | Shooting (home or away) | Shooting | Shot zones, Shot chart |

  - Both teams' panels of one kind open the same view, which already shows both teams.
  - Each view shows what Overview showed for those panels, with the same test ids
    (`key-moments`, `top-performers`, `zone-courts`, `shot-chart`) and the same live
    behaviour (new key moments highlight, latest possessions follow the gradual reveal).
    The score evolution chart in its view is animated like the dashboard's.
- **Opening a view.** Every dashboard panel (the score header, score evolution, and the
  six team panels) has a small `Details` button in its title row (the score header has it
  in its top bar), with an accessible name such as "Open Shooting details".
  - It is a real button, so it works from the keyboard. Clicking elsewhere in a panel does
    nothing new (the Shooting court still toggles on click).
  - Opening a view keeps the Dashboard tab selected and scrolls the view itself to the top
    of the window, as the dashboard does (the page heading and controls are a scroll up).
- **A detail view page** uses the regular page layout (the page heading, score header,
  Replay lab, and tab strip above it, as the Overview tab had), then a bar with a
  `← Dashboard` button and the view's title as a heading, then its panels. The dashboard's
  full-window layout applies only to the dashboard itself.
  - `← Dashboard` returns to the dashboard.
  - Keyboard and screen readers: opening a view moves focus to its heading; returning moves
    focus to the `Details` button that opened it, when it still exists.
- **Address.** The open view is kept in the URL hash, `#/dashboard/<view>` with `<view>`
  one of `game-summary`, `score-evolution`, `players`, `plays`, `shooting`; the dashboard
  has no hash. So the browser's Back button returns to the dashboard, Forward reopens the
  view, and a reload or a shared link opens the same view of the selected game (the game
  itself is not in the URL). An unknown hash is ignored and shows the dashboard. Changing
  the selected game while a view is open keeps the view.
- **Overview tab removed.** The tab strip is Dashboard, Box score, Play-by-play (and
  Source health outside playback). `OverviewTab.tsx` is deleted once its panels live in the
  detail views; no content is dropped.
- **States.** While the game has not loaded, the detail views show the same loading and
  error messages as the other tabs. A panel with no data yet shows its existing empty text.
- Phone widths: the dashboard stack and the views have no horizontal page scroll at 390 px.
- README and the Commands in AGENTS.md mention the detail views where they describe the
  Overview tab.

## Out of scope

- Redesigning any panel, new data, or new charts. Per-team filtering inside a view.
- Putting the selected game or tab state in the URL, or a router library.
- Phone-specific dashboard layout.
- Changing Box score, Play-by-play, or Source health.
- Regenerating the project overview: its "current tabs" description still mentions the
  Overview tab, and `/overview` can refresh it afterwards (it is derived from the plans).

## Build loop

`workflow.stepReview` is `feature`: build all steps, then present one review packet.
`workflow.checkpointCommits` is `disabled`: no commits per step. `/complete` makes the
single feature commit on `feature/detail-pages`.

## Build steps

- [x] **1. View names and address.**
  - Add `src/lib/detail.ts` (pure): the five view names with their titles, `detailFromHash(hash)`
    (returns the view or null for anything else, including other tabs' hashes and extra
    path parts) and `hashFor(view)`.
  - Add `src/detail.ts`: `useDetail()` returns `[detail, open, close]`. It reads the hash
    at start and on `hashchange`; `open(view)` sets the hash (a new history entry) and
    `close()` goes back one entry when the view was opened from the dashboard in this
    session, otherwise clears the hash without leaving the page. Listeners are removed on
    cleanup (StrictMode-safe).
  - Add `tests/detail.test.ts` for the pure functions.

  *Done when* `npm test` passes new cases: each view round-trips through its hash, and
  an empty, unknown, partial, or differently-cased hash gives null.
- [x] **2. Detail pages.**
  - Add `src/components/DetailPage.tsx`: the back bar (button and heading with
    `tabIndex={-1}` that takes focus on open) and the five views, moving each panel's code
    out of `OverviewTab.tsx` unchanged except the Evolution `animate` flag. Delete
    `OverviewTab.tsx`.
  - `App.tsx`: use `useDetail`; with a view open, render `DetailPage` instead of
    `DashboardTab`, with the regular page layout (no full-window dashboard layout, page
    heading and score header shown). Remove `Overview` from `Tabs.tsx` and `playbackTabs`.

  *Done when* `npm run typecheck` passes and, in the dev server, opening each hash
  (`#/dashboard/players`, `#/dashboard/plays`, ...) directly shows that view with its
  panels filled for game 48, `← Dashboard` and the browser Back button return to the
  dashboard, and the tab strip no longer lists Overview (Playwright; say which hashes and
  sizes were captured).
- [x] **3. Open buttons on the dashboard.**
  - Add a small shared `DetailsButton` (view name, label) in `src/components/ui.tsx` or
    beside the dashboard code, and use it in the score header's top bar, the score
    evolution panel, and the six team panels. Give each button a stable
    `data-testid="detail-open"` and `data-detail="<view>"`.
  - On return from a view, focus the button that opened it.

  *Done when* `npm run typecheck` passes and, in the dev server, each button opens the
  matching view, the Shooting court still toggles when clicked, and focus lands on the
  heading when a view opens and back on the button after `← Dashboard`.
- [x] **4. Tests and docs.**
  - Update `tests/browser.test.ts`: the tab list becomes Dashboard, Box score,
    Play-by-play; its Overview assertions (key moments, top performers, zones, shot chart,
    group titles, latest possessions chips) move to the matching views, opened by clicking
    the dashboard buttons; add cases for the hash (open, Back, reload keeps the view,
    unknown hash shows the dashboard) and for the buttons being 8 in total.
  - Update the README and AGENTS.md mentions of the Overview tab.

  *Done when* `npm run build` then `npm test` is fully green (browser tests may report
  skipped if no Chrome is found, and the review packet says so).

## Files / areas

- `src/lib/detail.ts` (new), `src/detail.ts` (new), `tests/detail.test.ts` (new).
- `src/components/DetailPage.tsx` (new), `src/components/OverviewTab.tsx` (deleted).
- `src/App.tsx`, `src/components/Tabs.tsx`, `src/components/DashboardTab.tsx`,
  `src/components/Scoreboard.tsx` (the header's Details button), `src/components/ui.tsx`.
- `tests/browser.test.ts`; `README.md`, `AGENTS.md`.

## Data / contracts

- No server, socket, model, or API changes. Client-only.
- `type DetailView = "game-summary" | "score-evolution" | "players" | "plays" | "shooting"`.
- Hash form `#/dashboard/<view>`; no other hash is used or interpreted. The hash is read
  as untrusted input: only the five exact names are accepted, and it is never rendered.
- `TabName` loses `"Overview"`. Nothing persists the removed tab.

## Testing

- Unit: `tests/detail.test.ts` through `npm test`.
- Browser: `tests/browser.test.ts` after `npm run build`; hash behaviour (open, Back,
  reload) is covered there, since a reload keeps the same server. Layout and focus
  behaviour are checked with Playwright on recorded playback only. Live mode is not
  exercised, and its views use the same components. Verify: none configured.

## Notes for the AI

- Follow `coding-standards.md`: pure logic in `src/lib/`, hooks beside `src/count-up.ts`,
  component files export only components, utilities first, text opacity at least 60%.
- Move, don't rewrite: the panels keep their markup, test ids, and behaviour. Carry the
  `useFreshIds` key-moments highlight and the revealed-plays prop over exactly.
- Avoid a router dependency; `location.hash` and `hashchange` are enough.
- Defaults chosen here without asking, for the review to confirm: which panel opens which
  view (table above), the Overview tab being removed rather than kept next to the views,
  and the URL hash form.


<!-- blueprint:completion {"schemaVersion":2,"specBytes":9245,"specSha256":"39d9d2fb94941011019cbd70b8c90372d00d0041a6e0d04f86eca3ffbbd14515","branch":"refs/heads/feature/detail-pages","head":"4eb4adfb49351a1fe1b13ae6ea9c6dc36a5e3904","baseRef":"refs/heads/main","baseCommit":"4eb4adfb49351a1fe1b13ae6ea9c6dc36a5e3904","sourceTree":"f44143f45664c014c35211ef8be04c3a568c334a","landing":"local-merge","absentOptional":[]} -->
