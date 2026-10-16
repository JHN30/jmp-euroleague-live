# Feature: Overview page

**From build-plan:** feature 18
**Build attempt:** 1
**Branch:** feature/overview-page
**Status:** verified

## Goal

The Overview tab is the headline view: one page where a viewer sees all key game data together and can read it top to bottom. Today it is a flat list of eight panels added one feature at a time. This feature redesigns its layout into deliberate groups, with a clear reading order, without adding new data, removing tabs, or changing what any panel shows.

## In scope

- **Grouped layout** in `src/components/OverviewTab.tsx` (splitting out a small group component only if the file gets hard to read): four labelled groups, each an `h3`-level heading (the tab panel already sits under the page `h1`/`h2`) followed by its panels, in this order:
  1. **Game flow:** Score evolution (wide) beside Key moments; below them Quarter by quarter and Latest possessions.
  2. **Players:** Top performers.
  3. **Team stats:** Team comparison.
  4. **Shooting:** Shot zones, then Shot chart (both unchanged, each already full width with a court per team).
- **Responsive behaviour:** one column on narrow screens in the same order; from the `lg` breakpoint the groups use two columns where the panels pair (Game flow, Players beside Team stats), and the shooting group stays full width. No horizontal page scroll at phone width (the existing panels already scroll their own tables).
- **Unchanged contracts:** every panel keeps its title, note, empty state, data and `data-testid` (`key-moments`, `top-performers`, `zone-courts`, `shot-chart`, and the existing `panel-note` usage that the live browser test reads). Panel components are not edited except for passing layout classes. Key moments still follow the latest plays and Latest possessions still follow the gradual reveal.
- **Group headings are real headings** with a visible label in the existing `micro-label` style, so the page can be navigated by heading.
- **No new box-score statistic strip.** The box-score summary a viewer needs is already covered by Top performers and Team comparison; adding another stat strip is a separate decision.

## Out of scope

- Removing or merging tabs, new routes, a separate summary view, anchor navigation, or collapsible sections.
- New data, new derived statistics, adapter, server, delivery or model changes.
- Restyling panels, charts or the scoreboard; changes to Box score, Play-by-play or Source health tabs.
- Performance work on rendering (the Overview already re-renders with the game state).

## Build loop

`workflow.stepReview` is `feature` and `workflow.checkpointCommits` is `disabled`:

- Build all steps and run each step's focused check.
- Run `npm run build` and `npm test` once at the end.
- Present one review packet.

`/complete` makes the commit.

## Build steps

- [x] **1. Grouped layout.**
  - Restructure `OverviewTab.tsx` into the four groups above with headings, moving panels without changing their content.
  - **Done when** `npm run typecheck` passes, the existing tests still pass (`npm test`), and a render of the Overview over the game 48 recording shows the four groups in the stated order with every panel present and unchanged inside.
- [x] **2. Responsive pairing.**
  - Set the column classes so the pairs sit side by side from `lg` and stack below it.
  - **Done when** rendered screenshots at about 1280 px and 390 px wide show the pairing and the stacked order, with no horizontal page scroll at 390 px (compare by eye; the document width is read from the page).
- [x] **3. Browser coverage.**
  - Extend the finished-game playback browser test with a check of the group headings.
  - **Done when** `node --import tsx --test tests/browser.test.ts` passes and asserts the four group headings in order (Game flow, Players, Team stats, Shooting) and that each existing panel test id is still inside its group, with no page exceptions.

## Files / areas

- Changed: `src/components/OverviewTab.tsx`, `tests/browser.test.ts`.
- Possibly new: one small group component in `src/components/` if it keeps `OverviewTab.tsx` readable.
- Untouched: all panel components, `src/lib/`, `server/`, `shared/`.

## Data / contracts

- No data or contract change. The page reads the same `GameState` and `RevealedPlays` as before.

## Testing

- Browser: the heading-order assertion in the existing playback test (skipped without Chrome, Edge or Chromium); the existing tests continue to cover each panel's content.
- Responsive and visual quality is checked by eye on rendered screenshots at two widths; no automated visual test and no live-game evidence is claimed.
- No Verify command; use `npm run build` and `npm test`.

## Notes for the AI

- Layout only. If a panel needs a change to fit (for example a fixed height), stop and report it instead of editing the panel.
- Use the existing Tailwind v4 tokens and the `micro-label` style; no daisyUI, no new dependencies.
- Keep the DOM order equal to the reading order so keyboard and screen-reader order match what is seen.


<!-- blueprint:completion {"schemaVersion":2,"specBytes":5033,"specSha256":"567790a3231b064046bb63b50d66af7056f47b04e9cc5a9521c62f0d8c8c49a2","branch":"refs/heads/feature/overview-page","head":"1b1109143fbf3713cee269a63e8f9d08714c00a2","baseRef":"refs/heads/main","baseCommit":"1b1109143fbf3713cee269a63e8f9d08714c00a2","sourceTree":"1d5f99a524aac8c38e17bbcee03f0aadb2f93534","landing":"local-merge","absentOptional":[]} -->
