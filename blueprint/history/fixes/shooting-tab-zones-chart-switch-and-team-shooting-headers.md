# Fix: Shooting tab Zones/Chart switch and team shooting headers

**Type:** Fix
**Status:** verified
**Branch:** fix/shooting-tab-zones-chart-switch-and-team-shooting-headers

## The problem

The Shooting tab and the dashboard's Shooting detail (`#/dashboard/shooting`) stack two full-width panels:
Shot zones, then Shot chart. The production reference shows one view at a time. It also puts a short header
above each team's court: the team name, 2PT made-attempted (%), 3PT made-attempted (%), and eFG%.

## The fix

Both places render `Shooting` in [DetailPage.tsx](../../src/components/DetailPage.tsx).

- **Switch.**
  - `Shooting` gets `view` and `onView` props. It shows a Zones / Chart switch above the courts, in the Box
    score's toggle pattern: `tab` buttons with `aria-pressed`, in a labelled group.
  - Only the chosen panel renders: `ShotZones` for Zones, `ShotChart` for Chart.
  - `App.tsx` holds the choice the way it holds `boxView`: a `useState`, defaulting to "Zones", so it
    survives tab changes and opening or closing the detail view.
  - The tab and `DetailPage` share that state; `DetailPage` gets a new pass-through prop.
  - The view type and its options live next to the component. No new state module.
- **Team header.** A small `TeamShooting` header sits above each team's court in both views, replacing the
  bare TV-code caption.
  - It shows the team name (`readable(h.home/away)`) with the TV code.
  - Under the name, three label/value pairs with small uppercase accent labels, as in the reference:
    - **2PT**, shown as `23-43 (53.5%)`;
    - **3PT**, shown as `11-20 (55.0%)`;
    - **eFG%**, shown as `62.7%`.
  - The values come from the box score totals, via the existing `shots` and `advancedStats(...).efgPct`.
  - A shot type with zero attempts shows `0-0 (—)`. Without a box score, the header shows the name only.
- **Placement.**
  - `ZoneCourt` and `ShotCourt` keep their drawing.
  - `ShotZones` and `ShotChart` render the header inside each grid cell, directly above its own court.
  - `ZoneCourt` and `ShotCourt` drop their non-dashboard `figcaption`, since `ShotZones` and `ShotChart` are its
    only users and the header replaces it. This is simpler than the planned `caption` flag, with the same result;
    the dashboard form never had a caption.

Must not break:

- The dashboard's small Shooting panels (`ShootingPanel`, with its own heat map / shot chart toggle).
- Shot counts and markers, the "without a location" notes, the empty states, and the `#/dashboard/shooting`
  address.

## Build steps

- [x] **1. Switch and headers.**
  - Add the view state in `App.tsx` and pass it to the Shooting tab and `DetailPage`.
  - Add the switch to `Shooting`.
  - Add `TeamShooting` and use it in `ShotZones` and `ShotChart`.

  **Done when** the build passes, and screenshots of the Shooting tab at 1440 px and 390 px show:
  - Zones by default, and the chart after switching;
  - a header with 2PT, 3PT, and eFG% above each court;
  - no horizontal overflow.
- [x] **2. Tests.** Update `tests/browser.test.ts`, where the Shooting detail and tab currently expect both
  panels at once:
  - Zones show by default.
  - The switch shows the chart with the same marker count.
  - The choice is still Chart after visiting another tab and coming back.
  - Game 48's header text matches the recording's box score totals.
  - The `#/dashboard/shooting` address shows Zones by default.

  **Done when** `npm run build && npm test` passes.
- [x] **3. Fit the courts to the screen (review change).** On a wide window each court grows with its column and
  is taller than the screen.
  - Cap each team block (header plus court) at the width whose court fits the viewport height, less the site
    header, panel title, and team header: `max(18rem, calc((100dvh - 17rem) · court aspect))`, using
    `COURT_VIEW`.
  - Centre the block in its column. Phones stay width-limited as now.

  **Done when** a 1920×1080 screenshot of the Shooting tab shows the panel title, both team headers, and both
  full courts within one screen; 1440 px and 390 px still look right; and `npm run build && npm test` passes.
- [x] **4. Visible zone edges (review change).** Adjacent zone fills left thin orange anti-aliasing seams, and zones
  had no edge of their own.
  - `ZoneCourt` draws the zone edges over the fills, in base-content at 45% opacity (1.5 px, non-scaling):
    - the wing rays, the corner-3 line, and the deep-3 circle outside the arc;
    - the corner and wing rays inside it, under the paint and restricted area.
  - The dashboard heat maps get the same edges.

  **Done when** a screenshot shows light edges between every pair of zones with no orange seams, and
  `npm run build && npm test` passes.

## Verify

- `npm run build && npm test`.
- Shooting tab on game 48:
  - Zones show first, and Chart swaps the courts.
  - Going to Dashboard and back keeps Chart.
  - HTA's header reads `2PT 23-43 (53.5%) · 3PT 11-20 (55.0%) · eFG% 62.7%`, matching the Team comparison.
- The dashboard's Shooting "Charts" detail shows the same switch.


<!-- blueprint:completion {"schemaVersion":2,"specBytes":5089,"specSha256":"764a8e04aac6faaa4417f9f94dd62b475488b2455dbd487b31a57ee70b7cf2fc","branch":"refs/heads/fix/shooting-tab-zones-chart-switch-and-team-shooting-headers","head":"164d2fa84d710a48d42be2032e0b6e13d43a131c","baseRef":"refs/heads/main","baseCommit":"164d2fa84d710a48d42be2032e0b6e13d43a131c","sourceTree":"b45fdcea26ef383980857bd4ef1e3d577960efff","landing":"local-merge","absentOptional":[]} -->
