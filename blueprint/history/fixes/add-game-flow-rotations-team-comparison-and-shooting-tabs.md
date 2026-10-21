# Fix: Add Game flow, Rotations, Team comparison, and Shooting tabs

**Type:** Fix
**Status:** verified
**Branch:** fix/add-game-flow-rotations-team-comparison-and-shooting-tabs

## The problem

The page has three game tabs (Dashboard, Box score, Play-by-play; plus Source health in live and replay modes). The
production game centre's tab row is Overview, Box score, Game flow, Rotations, Team comparison, Shooting,
Play-by-play. The demo should show the same row, with Dashboard in place of Overview.

## The fix

[Tabs.tsx:3](../../src/components/Tabs.tsx#L3) and [App.tsx](../../src/App.tsx) gain four tabs between Box score and
Play-by-play:

| Tab | Content |
|---|---|
| Dashboard | unchanged |
| Box score | unchanged |
| **Game flow** | placeholder panel: title and one line of plain text ("Coming soon: scoring runs, lead changes, and scoring by period.") |
| **Rotations** | placeholder panel: "Coming soon: who is on the court, stints, and lineups." |
| **Team comparison** | real data: the existing team comparison panel (`Compare` over the Comparison and Shooting graphic feeds), as on the Game summary detail view |
| **Shooting** | real data: the existing Shooting detail content (zone heat maps and shot chart), as on the Shooting detail view |
| Play-by-play | unchanged |
| Source health | unchanged: last, live and replay only |

- The Team comparison and Shooting tabs render the same components the detail views use: the detail page's Shooting
  content is exported and reused, not copied. The detail views stay as they are.
- Placeholders use the existing `Panel` / `PanelTitle` / `Empty` look; no made-up numbers.
- Playback's tab list (`playbackTabs`) gets the same six game tabs; Source health stays out of it.
- The tab row already scrolls sideways (`.tab-strip`), so eight tabs still fit at 390 px.
- **Same spacing as the dashboard on every page** (added on review): the page container and header drop the
  1280 px cap and 32 px desktop sides for the dashboard's full width and 24 px sides; `Panel` and the Replay lab use
  the dashboard panels' 12 px padding; detail-view, tab, and Source health grids use its 8 px gap.

Must not break: the Dashboard's detail views and focus return, Box score team choice, Play-by-play filters, Source
health in live mode, and the browser tests (the playback tab-list assertion is updated to the new row).

## Build steps

- [x] **Step 1 - Tabs and their content.** Tab names, `playbackTabs`, two placeholder panels, the Team comparison panel,
      and the reused Shooting content; update the browser test's tab list.
      *Done when:* in playback the row reads Dashboard, Box score, Game flow, Rotations, Team comparison, Shooting,
      Play-by-play; every page lines up with the dashboard's edges (24 px left at 1891 px); each tab opens its content (two placeholders, the comparison bars, the zone maps and shot chart);
      live mode still ends with Source health; no horizontal page scroll at 390 px; the build and all tests pass.

## Verify

- `npm run build`, then `npm test`.
- `npm run dev`: click through every tab for game 48; check Team comparison and Shooting match the detail views.


<!-- blueprint:completion {"schemaVersion":2,"specBytes":3217,"specSha256":"c90bcf81bb9797e898ddfe73ac8c6be2de47632a0406125a5449b946b06cbbbd","branch":"refs/heads/fix/add-game-flow-rotations-team-comparison-and-shooting-tabs","head":"de329ae91452e0047bcfda0b3a31961e3b612507","baseRef":"refs/heads/main","baseCommit":"de329ae91452e0047bcfda0b3a31961e3b612507","sourceTree":"9ca98a53a194bd89ac227a1b3a15838e75e42f0f","landing":"local-merge","absentOptional":[]} -->
