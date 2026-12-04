# Fix: Pinned score bar on every tab

**Type:** Fix
**Status:** verified
**Branch:** fix/pinned-score-bar-on-every-tab

## The problem

Below `lg` (64rem), once the dashboard's scoreboard scrolls under the sticky page header, a pinned bar under the header
shows the score, the period, and the clock (`MiniScore` in `Scoreboard.tsx`, the `mini-score-bar` row in `Header.tsx`).
On every other tab the header is sticky as well, but no bar appears: when you scroll down the Box score, Play-by-play, or
any other tab on a phone, the score is gone.

The cause is that the dashboard alone wires it up:

- The scroll-away `IntersectionObserver` lives in `DashboardTab.tsx` (lines 300–315) and reports through
  `onScoreboardOut`.
- `App.tsx` passes `score` and `scoreShown` to `Header` only when `dashboard` is true.
- `SCOREBOARD_ID` is set only on the dashboard's scoreboard (`fill`), and `MiniScore`'s tap focuses the dashboard's
  Details button (`detail-open`), which the other tabs do not have.

## The fix

One pinned bar for every tab, driven from `App`:

- **Observer in App.** Move the scroll-away observer out of `DashboardTab` into `App`. It watches the scoreboard shown
  now: the dashboard's on the Dashboard tab, the one `App` renders above the tabs elsewhere. It re-attaches when the tab
  changes or a game first appears, and resets to hidden on cleanup. The rule stays the same: below `lg` only, "out" means
  the scoreboard is wholly above the header's bottom edge. `DashboardTab` loses its `onScoreboardOut` prop.
- **One id for every scoreboard.** `Scoreboard` sets the id on every instance, not only with `fill`. The constant moves to
  a `frontend/src/lib/` file, because component files export only components (fast refresh) and `App` now needs it too.
- **Header gets the bar on every tab.** `App` passes `MiniScore` whenever a game is shown, and `scoreShown` follows the
  observer on every tab.
- **Tap returns to the scoreboard on every tab.** As today, the tap scrolls the scoreboard back under the header. Focus
  goes to the Details button when there is one (the dashboard). Otherwise it goes to the scoreboard itself, which gets
  `tabIndex={-1}`, so keyboard and screen-reader users land there.
- **Play-by-play adds the latest play.** On the Play-by-play tab the bar adds a second, smaller line (`mini-latest`) with
  the newest revealed play: period and short clock, the team's TV code when the play has a team, and the row's text.
  For example, `Q4 · 3:12 · RMB · Llull 3PT made · 15 pts`. It is built from the last of the readable rows
  (`pbpRows` and `pbpText` in `lib/pbp.ts`) over `revealed.plays`, so pairs such as a basket and its assist read as one
  row, as in the list. Before the first play there is no second line. The aria-label carries the same text.
- **Play-by-play period headings stay visible.** The bar is positioned below the header, so it would cover the period
  heading that sticks under the header below `lg` (`--pbp-head`). While the bar shows, that heading sticks below the bar
  instead.

Must not break:

- The dashboard bar's look, its text (`PAR85–82CZV· Final` in the browser test), its fade, and that it stays invisible
  and cannot take focus while hidden.
- Desktop: no bar from `lg`. The dashboard header still scrolls away there.
- The Play-by-play toolbar, the "Latest" button, and the `lg` sticky offsets.
- No new dependency, hook library, or configuration.

## Build steps

1. [x] **Pinned bar on every tab, with the latest play on Play-by-play.** Make the changes above in `App.tsx`,
   `DashboardTab.tsx`, `Scoreboard.tsx` (`MiniScore` with an optional latest-play line, the id on every scoreboard, the
   focus fallback), `Header.tsx` if needed, `PlayByPlayTab.tsx` (heading offset while the bar shows), and a small pure
   helper in `lib/pbp.ts` for the latest-play text with a `node:test` case. Extend the phone part of
   `tests/browser.test.ts`:
   - On Box score, scrolling past the scoreboard shows the bar with the score, and a tap brings the scoreboard back.
   - On Play-by-play the bar shows `mini-latest` with the newest play, and a period heading sits below the bar, not
     under it.

   Done when the bar appears on every tab on a phone, and `npm run typecheck`, `npm run lint`, `npm run build`, and
   `npm test` pass.

## Verify

- `npm run dev -- --games 86`, with the browser at phone width (about 390 px):
  - Dashboard: scroll down. The bar shows, and a tap returns to the scoreboard, as before.
  - Box score, Game flow, Shooting, and the other tabs: scroll down. The bar shows the score, period, and clock. A tap
    brings the scoreboard back and focuses it.
  - Play-by-play: scroll down. The bar shows the score plus the newest play. While playback runs, that line changes
    with each new play, and the period heading stays readable below the bar.
- Desktop width: no bar on any tab.


<!-- blueprint:completion {"schemaVersion":2,"specBytes":4893,"specSha256":"1c554bba8a99652e821b30dd05d5a1be29bc7dba3d61a080465afec8a9198bb1","branch":"refs/heads/fix/pinned-score-bar-on-every-tab","head":"43b2c1bbd4ea7ce690d49aa1883d66c5fbd38304","baseRef":"refs/heads/main","baseCommit":"43b2c1bbd4ea7ce690d49aa1883d66c5fbd38304","sourceTree":"50328e3adc1c6d879e0637d80146963a068d99eb","landing":"local-merge","absentOptional":[]} -->
