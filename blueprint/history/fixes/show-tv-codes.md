# Fix: Show TV codes

**Type:** Fix
**Status:** verified
**Branch:** fix/show-tv-codes

## The problem

Every visible team code outside Game flow and Rotations is the **club code**. The club code is the permanent identifier from the club's founding: Fenerbahçe is `ULK` after its old sponsor, Paris `PRS`, Besiktas `BES`. Fans know the teams by their **TV code**, this season's display code used on the EuroLeague website and livestreams: `FBT`, `PBB`, `BJK`.

`Header.tvCodes` exists since the Game flow fix (`TVCodeA` / `TVCodeB`, with the club code as fallback), but only Game flow and Rotations use it. Club codes are still shown here:

| Place | Source today |
|---|---|
| Scoreboard: team badges and the compact quarter table | `Scoreboard.tsx` |
| Games strip | `strip.ts`: Header codes, else schedule `club.code` before Header arrives |
| Box score team buttons | `BoxScoreTab.tsx` |
| Dashboard team panel titles and codes | `DashboardTab.tsx`, `ShootingPanel.tsx` |
| Score evolution legend and chart label | `charts.tsx` |
| Top performers header | `TopPerformers.tsx` |
| Shot chart and shot zones labels | `ShotChart.tsx`, `ShotZones.tsx` |
| Overview team codes | `OverviewTab.tsx` |
| Status chip: "Timeout · BES", "Coach's challenge · BES" | `gameStatus` in `moments.ts`, from `play.team` |
| Moment texts: "BES lead", "Timeout" details, foul-outs ("J. Nowell · BES") | `keyMoments` in `moments.ts`, from `play.team` |
| Play-by-play row team tag | `events.tsx`, from `row.team` |

## The fix

The rule, already saved as a project memory: **match on club codes, show TV codes.**

### Display helper

New `src/lib/teams.ts`:

- `tvCode(header, club)` returns the TV code for a club code: Header's `tvCodes[0]` when `club` is `homeCode`, `tvCodes[1]` when it is `awayCode`. Any other club code, including `""`, is returned unchanged.
- `sideCodes(header)` returns `[tvCodes[0] || "Home", tvCodes[1] || "Away"]` for labels that need both teams.

### Schedule TV codes

- `fetchSchedule` also keeps `local.club.tvCode` and `road.club.tvCode`, when both are present, as a `tvCodes` map.
- `GameSchedule` gains `tvCodes?: [string, string]`, set by `live.ts` and compared in `setSchedule` and the live re-schedule check, like `capacity`.
- The games strip shows Header `tvCodes`, else schedule `tvCodes`, else the club codes.

### Labels from Header

These read `sideCodes(header)` / `header.tvCodes` instead of `homeCode` / `awayCode`, **for display only**:

- the scoreboard: team badges and the compact quarter table;
- box score team buttons;
- dashboard panel codes and titles;
- the shooting panel label;
- the score evolution legend and `aria-label`;
- the top performers header;
- shot chart and shot zone labels;
- Overview team codes.

Where a component uses the same variable for matching and display (`DashboardTab`, `ShootingPanel`, `ShotZones`), it keeps two values. The **club** code is passed to `playsBehind`, `shotsBehind`, shot filtering, `teamKeyPlays` and `chartShots`. The **TV** code goes to the label.

### Texts built from plays

- `gameStatus(phase, header, plays)` already has the Header. The team in "Timeout · X" and "Coach's challenge · X" goes through `tvCode`.
- `keyMoments(plays, withFreeThrows, header?)` gains an optional Header and passes the team in its detail strings through `tvCode`: lead change "X lead", stoppage details, foul-out details. Its callers (dashboard key plays, the Plays detail view, Play-by-play's key-moments filter, `teamKeyPlays`) pass the game's Header. Without a Header, the club code is shown as today.
- `events.tsx` shows the play-by-play row's team tag with `tvCode(header, row.team)`. Its home/away colour test keeps comparing the club code.

### Must not break: matching stays on club codes

- `Play.team`, `Shot.team`, the Rotations codes, the lag checks, key-play filters and `chartShots` keep comparing club codes.
- `EventRowData.team` and `Moment.play` keep the club code; only the shown text changes.
- With identical codes (HTA / HTA), nothing changes visually.

## Build steps

- [x] **1. Helper, schedule and text mapping.**
  - Add `src/lib/teams.ts`.
  - Add the schedule `tvCodes` (schedule, live and state).
  - Map the `gameStatus` and `keyMoments` texts and update their callers.
  - Make the games strip prefer TV codes.
  - Unit tests:
    - `tvCode` and `sideCodes` (home, away, unknown and empty codes, fallbacks);
    - schedule `tvCodes` kept only when both are present;
    - strip tiles show `BJK` from Header and from schedule `tvCodes` before Header;
    - a game 48 timeout by Besiktas reads "Timeout · BJK";
    - a lead change by Besiktas reads "BJK lead";
    - `teamKeyPlays(plays, "BES", …)` still finds Besiktas plays.
  - **Done when:** typecheck and the unit tests pass.
- [x] **2. Labels everywhere.**
  - Switch every display site in the table above to TV codes, keeping club codes for matching.
  - Extend the browser test on game 48: the scoreboard, games strip tile, box score team button, dashboard and Overview show `BJK` and never `BES` as a team code. Shot charts and key plays still show Besiktas data (counts unchanged from before).
  - **Done when:** the build, all tests and the browser tests pass, and a screenshot of game 48's dashboard shows BJK.

### Decided during implementation

- **Older tests updated.** Two existing browser assertions expected club codes on screen: the dashboard's compact period table and the score evolution `aria-label`. Both now expect TV codes. The shooting checks next to them still count shots by club code, which is correct.
- **`sideCodes` fallback order.** It falls back to the club code when a TV code is empty, then to "Home" / "Away" without a Header.

## Verify

1. Run `npm run build` and `npm test`; all tests pass.
2. Restart the server, since the schedule and Header data change.
3. Open game 48 (HTA – BES). The scoreboard, strip, box score, dashboard panels, charts, Overview and Play-by-play show **BJK**. The shot charts, key plays and rotations still show Besiktas's data.
4. Open game 60 (PAN – HTA): it shows **PAO**.
5. Tonight, in live mode: upcoming games in the strip show TV codes from the schedule before their Header arrives.


<!-- blueprint:completion {"schemaVersion":2,"specBytes":6222,"specSha256":"245af54fc1ebbc4d6e38232e147b96efca5808b1089899e5a64d463e8a0489fb","branch":"refs/heads/fix/show-tv-codes","head":"e60367764fb5e962ab6aeef1d1a871b4e1eb6911","baseRef":"refs/heads/main","baseCommit":"e60367764fb5e962ab6aeef1d1a871b4e1eb6911","sourceTree":"96792e0fdd50cb7b2c4f99f3bceab883b76ee4c6","landing":"local-merge","absentOptional":[]} -->
