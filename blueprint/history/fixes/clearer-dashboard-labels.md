# Fix: Clearer dashboard labels

**Type:** Fix
**Status:** verified
**Branch:** fix/clearer-dashboard-labels

## The problem

Three dashboard panels make the viewer guess:

- **Details buttons.** All eight say "Details ›" ([ui.tsx:56](../../src/components/ui.tsx#L56)), so a button does
  not say what it opens. The views differ: Players opens team leaders (not a box score), Plays opens key moments and
  latest possessions, Shooting opens the zone map and shot chart.
- **Key players.** A tie shows "+1" next to the first name ([KeyPlayers.tsx:37](../../src/components/KeyPlayers.tsx#L37));
  only a hover over the whole name line lists the tied players, and nothing says "+1" means a tie. A category with no
  leader yet (no box score, or nobody above zero) shows "—" with no explanation.
- **Shooting.** The dashboard panel has no legend ([ShootingPanel.tsx:46](../../src/components/ShootingPanel.tsx#L46)).
  The shot view never says a dot is a make and a cross a miss (only the Details page does), and the zone view never says
  the labels are made/attempted with a shade that darkens with FG%.

## The fix

Display text only; no data, poller, or layout changes.

1. **Details buttons name their view.** Each button's visible text is the view it opens:

   | View | Button |
   |---|---|
   | game-summary | Summary › |
   | score-evolution | Full chart › |
   | players | All leaders › |
   | plays | Moments › |
   | shooting | Charts › |

   The labels live next to `DetailsButton` in `ui.tsx`. The accessible name (`Open … details (team)`) and the
   `data-testid` / `data-detail` / `data-from` attributes stay unchanged, so focus restore and the browser tests keep
   working.
2. **Key players explain ties and empty cells.** The "+N" gets its own `title` naming the tied players ("Tied with
   V. Micic") and accessible text "tied with N more"; the name line keeps listing every tied player on hover. When any of the team's three cells is tied, a one-line
   caption under the grid reads "+N: players tied for the lead". An empty cell's "—" gets the title "No leader yet".
3. **Shooting has a legend.** The panel's caption line becomes a legend for the current view:
   - Shots: a team-coloured dot "made" and cross "missed", drawn like the Details page legend.
   - Zones: "made/attempted · darker = higher FG%".

   A "N without a location not shown" note stays visible after the legend, separated by " · ". The line wraps to at
   most two lines on narrow panels (the zone legend does not fit one line at 1024 px), with its full text in a `title`.
4. **Team panel headers never overflow.** The "Updating" chip from the previous fix already pushed the team chip past
   the panel edge at 1024 px. The header now wraps: the chips move to a second line, right-aligned, only when they do
   not fit.
5. **Key plays keeps three rows on desktop.** The shooting court is sized by its width and Key plays took whatever
   height was left, so a short, wide window (1891 × 857) squeezed it to one row, and the tie caption made it worse. On
   `lg` Key plays now has a minimum of three whole rows (`min-h-49`: padding, title, 3 × 48 px), and the Shooting panel
   may shrink: its court scales down keeping its shape. Where everything fits (1440 × 900) nothing changes; phones are
   unaffected.

Must not break: the Updating chip, the team code chip, and the button row fitting in one line at the `lg` breakpoint
(1024 px wide, except while Updating shows) and on phones; the shooting view buttons and court click; existing browser tests.

## Build steps

- [x] **Step 1 - Details button labels.** Add the label map and render it in `DetailsButton`.
      *Done when:* each of the eight buttons shows its view's label, the accessible names and data attributes are
      unchanged, and the panel headers fit on one line at 1024 px and 390 px wide.
- [x] **Step 2 - Key players ties and empty cells.** Title and accessible text on "+N", the tie caption, the "No
      leader yet" title.
      *Done when:* a recorded game with a tie shows the caption and "+N" explains itself on hover; a pregame or
      no-box-score state shows "—" with its title; no caption without a tie.
- [x] **Step 3 - Shooting legend.** Per-view legend on the panel's caption line, missing-location note kept.
      *Done when:* the zones view shows the made/attempted legend, the shots view shows the dot/cross legend in the
      team colour, and a game with unlocated shots still shows the count.
- [x] **Step 4 - Header wrap.** Team panel header wraps instead of overflowing.
      *Done when:* no panel header overflows at 1024, 1440, or 390 px, with or without the Updating chip.
- [x] **Step 5 - Key plays room.** Minimum height for three rows on desktop; the shooting court shrinks instead.
      *Done when:* at 1891 × 857 and 1280 × 720 Key plays shows three rows and the court stays inside its panel; at
      1440 × 900 Key plays still shows five rows; 390 px unchanged.

## Verify

- `npm run build`, then `npm test` (browser tests included).
- With `npm run dev` (playback), open game 48 on the dashboard at 1440, 1024, and 390 px: read each Details button,
  open each to confirm it matches its label, hover a "+1", switch Shooting between Zones and Shots.


<!-- blueprint:completion {"schemaVersion":2,"specBytes":5358,"specSha256":"751247c7afefcdfb0cfeed323f9ce5e6afc014751a95fa7ceb4afbd5f47843ed","branch":"refs/heads/fix/clearer-dashboard-labels","head":"edf7065578bd3af5c2a456bdbd0ca73139ddeff9","baseRef":"refs/heads/main","baseCommit":"edf7065578bd3af5c2a456bdbd0ca73139ddeff9","sourceTree":"5eff2c4568e98fdb9b91b1ec43956ef61e898434","landing":"local-merge","absentOptional":[]} -->
