# Fix: Clarify dashboard lead and shared controls

**Type:** Fix
**Status:** verified
**Branch:** fix/clarify-dashboard-lead-and-shared-controls

## The problem

- Score evolution draws two cumulative lines on a minimum 40-minute axis. Early play occupies little width, and arbitrary score ticks obscure runs and lead changes.
- Team panels repeat Updating chips for the same lagging feeds.
- Both shooting panels repeat a Zones/Shots switch although their state is already shared.

## The fix

- Replace the shared Score evolution visualization on the dashboard and its detail page with a signed lead chart: home score minus away score, home orange above zero and away cyan below zero. Clearly label zero as tied and explain the sign with team identities. Preserve the existing detail route and panel action.
- Fill between the lead and zero in the leading team's color, splitting correctly at ties and sign crossings. Use the existing reconciled score progression and feed catch-up logic; do not invent possessions or finer timing than the feed provides. Preserve animation, reduced-motion behavior, and resets on game changes and playback seeks.
- Fit the horizontal range to available progression, with a minimum one-minute span and readable round minute ticks, expanding as play advances through regulation and overtime. Show only period boundaries within that range. Do not reserve blank future quarters early in play.
- Use symmetric positive/negative vertical bounds and round integer tick steps (1, 2, or 5 times a power of ten), including a clear zero baseline. Handle no data, one point, and an all-tied series without invalid scales.
- Add a pointer hover readout for the nearest recorded progression point: game minute, both team scores, and which team leads by how much (or tied). Provide equivalent keyboard focus/arrow-key access and a readable chart description. Readouts use actual data, not intermediate animation values.
- Aggregate the existing per-team play and shot lag checks into one quiet Updating marker near the dashboard scoreboard. Its tooltip lists each affected team and feed with the existing explanation. Make the explanation available on keyboard focus. Hide the marker when nothing is behind; do not replace or conflate it with Feed delayed, connection, or service-halt warnings. Remove the per-panel Updating chips.
- Place one labeled Zones/Shots control in a shared dashboard toolbar near the scoreboard, clearly indicating that it changes both teams. Keep pressed-state semantics, keyboard operation, the existing shared state and game-change reset to Zones. Remove the two per-panel switches and reclaim their empty control rows for court space. Preserve shot legends and missing-location notes where relevant, detail-page controls, and the existing court-click shortcut.
- Retain the desktop one-screen layout, team column headings, all detail actions and return focus, responsive stacking, and no horizontal page overflow at 390px. Reuse existing tokens and chart helpers; no dependencies, server changes, or build-plan changes.

## Build steps

- [x] Replace Score evolution with the filled lead chart, round adaptive axes, and accessible data readout.
  - **Done when:** early play uses the chart width, positive and negative leads use the correct team colors, ties and overtime render correctly, and pointer/keyboard readouts show actual recorded values in both chart locations.
- [x] Consolidate dashboard lag reporting and shooting controls, reclaiming panel space.
  - **Done when:** any combination of lagging team feeds produces exactly one marker with complete explanations; clearing lag removes it; exactly one dashboard Zones/Shots control changes both courts; all six panel detail actions and focus restoration still work.

## Verify

- Add focused logic tests for signed lead values, zero crossings, round scales, empty/tied/single-point data, and regulation/overtime ranges. Reuse existing score reconciliation and lag tests.
- Update browser coverage that assumes cumulative lines, duplicate shooting switches, or per-panel lag chips. Verify chart hover and keyboard readouts, game changes and seeks, shared control pressed state, marker aggregation and clearing, and detail navigation without reloads. Use recordings and the existing mocked upstream only.
- Run `npm run build`, then `npm test`.
- Inspect screenshots at 1440x900 and 390x900 for early play, a lead change, and the shared control/marker layout. Confirm courts gain usable space, readouts fit, the desktop dashboard fits its viewport, and there is no horizontal page overflow.
- Manual review path: open Dashboard, inspect the lead chart, hover or focus it and use arrow keys, toggle the shared shooting control, inspect a lag marker explanation when present, then open the full chart detail and return.

## Verification results

- `npm run typecheck` and `npm run build`: passed.
- `node --import tsx --test tests/lead-chart.test.ts tests/lag.test.ts`: 5 passed, including signed values, round scales, empty/tied/overtime data, aggregated lag explanations and clearing.
- Focused playback and detail-action browser checks: 2 passed. Updated assertions cover the shared lead chart and keyboard Home/ArrowRight readouts, shared shooting state, and all six detail actions with focus restoration.
- Final `npm test`: 299 passed, 0 failed, 0 skipped.
- `git diff --check`: passed.
- Inspected screenshots at 1440x900 and 390x900 (`jmp-header-cleanup-1440.png`, `jmp-header-cleanup-390.png` in the system temporary directory), plus `jmp-lead-final.png` showing both lead colors and overtime. Desktop fits its viewport; mobile has no horizontal page overflow.
- Direct production-harness inspection confirmed pointer selection reports recorded values, the focused Updating marker exposes all three current team/feed explanations, and the final recorded state clears the marker. No browser exceptions were observed.
- The chart shows the feed's minute samples, not possession-level timing; filled crossings interpolate visually between those samples.
- Audit, Check and try guide remain manual and unselected. Independent review is not selected for this non-sensitive UI change. Findings and review ledgers are empty.
- No commits, merges, pushes, or deployments performed.


<!-- blueprint:completion {"schemaVersion":2,"specBytes":6341,"specSha256":"6b221953946d2289b990e37049408ac1ef3e1e4221b527710fb13ca269f17a42","branch":"refs/heads/fix/clarify-dashboard-lead-and-shared-controls","head":"22c5b9404d85a12e2095308472713f9d79a568f1","baseRef":"refs/heads/main","baseCommit":"22c5b9404d85a12e2095308472713f9d79a568f1","sourceTree":"71c1d56665f27d38a12b8f5b0084d06661ff1035","landing":"local-merge","absentOptional":[]} -->
