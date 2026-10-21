# Fix: Shot chart mirrored top to bottom

**Type:** Fix
**Status:** verified
**Branch:** fix/shot-chart-mirrored-top-to-bottom

## The problem

Compared with EuroLeague's own shot chart for the live game (HTA–VIR, 2026-10-21), our Shots and Zones views are
flipped top to bottom for both teams: HTA's miss on the upper-left arc is drawn at the bottom, its make below the paint
at the top, the cluster just under the basket just above it; VIR's upper-arc shots (right basket on EuroLeague's chart,
so the bottom once turned to our left basket) are drawn at the top.

Cause: the feed-to-picture turn in [court.ts:33](../../src/lib/court.ts#L33) uses `y = -coordX`, and the court and
zone drawing use the same turn (`FLOOR_TRANSFORM = "matrix(0 -1 1 0 0 0)"`, line 44). The sign is wrong, so every
shot and zone sits on the opposite side of the basket line.

The zone names follow the same mistake: `classifyShotZone` calls `coordX < 0` "Left", but once drawn correctly those
zones are on the shooter's right (a player facing our left-hand basket has his right toward the top).

## The fix

1. **Flip the turn.** `toScreen` returns `{ x: coordY, y: coordX }` and `FLOOR_TRANSFORM` becomes
   `"matrix(0 1 1 0 0 0)"`, so shots, the floor lines, and zone fills move together. Everything symmetric (paint, arcs,
   restricted area, backcourt strip) looks the same.
2. **Swap the side names.** `coordX < 0` is "Right", `coordX > 0` "Left", in `classifyShotZone` and in `ZoneCourt`'s
   fills and label anchors, so each name labels the zone where it is drawn. The zone list, attempts, and makes are
   unchanged; only which side is called Left or Right.

Client-only: the server, polling, recordings, and the raw coordinates are untouched, so tonight's recording stays valid
and a page reload picks the fix up.

Must not break: zone counts (every located shot still lands in a zone; threes never in mid-range), the backcourt strip,
markers' drop animation, the Details page Shot chart and Zones, and the browser tests.

## Build steps

- [x] **Step 1 - Flip the turn and the names.** `court.ts`, `zones.ts`, `ZoneCourt.tsx`; update `tests/zones.test.ts`
      for the swapped names and add a test that a shot with `coordX < 0` is drawn in the top half (`toScreen` y < 0)
      and named Right.
      *Done when:* the unit tests pass; tonight's game on the dashboard matches EuroLeague's chart shot by shot
      (HTA as drawn there, VIR turned 180°), and Zones shows each team's busy side where Shots does.

## Verify

- `npm run build`, then `npm test`.
- Reload the live dashboard; compare Shots for both teams with EuroLeague's shot chart, then switch to Zones.


<!-- blueprint:completion {"schemaVersion":2,"specBytes":2660,"specSha256":"7d2f83420c91f72a5c1b74cca9ed53c73e98796a7bd904810ad74d228b494e54","branch":"refs/heads/fix/shot-chart-mirrored-top-to-bottom","head":"5d80c7c6765ea4e3a0d5ae906835eaf936ffa4bb","baseRef":"refs/heads/main","baseCommit":"5d80c7c6765ea4e3a0d5ae906835eaf936ffa4bb","sourceTree":"a630a9d69ef421230476161359e40c4a2d637713","landing":"local-merge","absentOptional":[]} -->
