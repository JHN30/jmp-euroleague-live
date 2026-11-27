# Fix: Shooting polish

**Type:** Fix
**Status:** verified
**Branch:** fix/shooting-polish

## The problem

The Shooting tab (`frontend/src/components/ShootingTab.tsx`, with `TeamShooting.tsx`, `ZoneCourt.tsx`, `ShotCourt.tsx`,
and `frontend/src/lib/shots.ts`), reviewed at game 66's final state at 1440 px and 390 px:

1. **Phones keep the courts far apart.** The PAR court, By area, both shooter lists (480 px), then the CZV court about
   1,275 px into the panel.
2. **By area on phones uses two-line rows** (label above the values), unlike Team comparison's one-line table.
3. **Zone numbers are about 10 px on phones.** The backcourt strip also takes width there.
4. **The heat map has no key.** A zone's colour grows stronger with its percentage, but nothing says so.
5. **The centre column ends about 110 px above the courts on desktop.**
6. **The team line has no FG total** ("2PT · 3PT · eFG"), and on phones eFG wraps to a second line.

Ideas from the review, also in scope:

7. A team switch on phones, one court at a time.
8. Tapping a shot in Chart shows who took it.
9. Richer shooter rows.
10. A colour key under the zone courts.

## The fix

All from data the page already has; nothing new is fetched.

- **Team switch on phones** (below `sm`):
  - A PAR | CZV switch above the court, in the tab's own switch style (like its period and view switches).
  - Phones show that team's court, By area, and that team's shooters. The other team's court and list are hidden.
  - Starts on the home team. Like the player filter, it resets when another game opens.
  - From `sm` both courts show as now.
- **By area** uses `Compare`'s `compact` form with the team codes, like Team comparison. On phones it becomes the
  one-line table; from `sm` it looks as now. A `wide` option gives its value columns 5.75 rem on phones, since each
  value carries a detail ("7/25 28.0%").
- **Zone labels** in the Shooting tab are drawn half as large again at every width (`scale-150`, close to the
  dashboard panel's 58/68 view units).
  - They read about 15 px on phones and about 18 px at 1366 px.
  - At first this was phones only; the user then asked for larger court numbers on desktop too.
  - The backcourt strip stays, because it holds the backcourt shots (heaves). With one court per screen, the court
    takes the full width.
- **Heat key**: under each zone court, one line in that team's colour. It reads "Cold", then a small bar from the
  weakest fill (0%) to the strongest (100%), then "Hot by FG%". The bar uses the same colour mix as the zones. Zones
  view only.
- **Team line** (reworked after review, to match a reference the user liked):
  - 2PT, 3PT, FT, and eFG% in centred columns spread across the court, each label in the team colour over its value
    ("26-38 (68.4%)").
  - It goes two by two when the court is under 22 rem wide, as on phones.
  - No paint points (By area has them) and no FG total.
  - The team code is screen-reader text; the label colour and the full name on hover say which team it is.
  - FT follows the period and player filters. It is counted from play-by-play (FTM made, FTA missed), which matches
    the box score in every recording; the shots feed lists only made free throws.
- **Richer shooters**:
  - Each team's shooters become a small table: name, FG ("10/17"), FG % ("59%"), 3PT ("2/6"), under a header line.
  - One team's table at a time, at full centre-column width, behind a PAR | CZV switch. The switch is the same one that
    picks the phone court. The first row is the team ("PAR · All players 33/65 51% 7/27").
  - Stacking both tables was the plan, but that made the centre about 640 px tall at 1366 px, past the 580 px fit.
  - From `xl` the table keeps room for the longer team's list, so switching doesn't move the page. The centre now ends
    level with the courts.
  - The rows stay buttons that pick the player. `Shooter` gains `three: MadeAttempted`.
- **Tap a shot** (Chart view, Shooting tab only; the dashboard's courts are unchanged):
  - A marker is a button: tap, click, or Enter.
  - Picking one shows a line under that court: "C. Jones · Q3 05:12 · 3PT made". The marker gets a ring.
  - Tapping it again, or another filter change, clears it.
  - Each marker's hit area is larger than its dot, so it is easy to tap. Its `aria-label` is the same text.
  - The label uses the period the filter uses and `playerName`.

Must not break:
- the period and player filters and their reset on another game;
- the dashboard's Shooting card (`ShootingPanel`, its own team switch and courts);
- no sideways scroll at 320-1024 px;
- 40 px tap targets below `xl` (markers excepted: their hit area grows, but a dense chart can't give each one 40 px);
- the Shooting browser test's one-screen fit on desktop;
- no em dashes.

## Build steps

- **Court size**: `FIT_SCREEN_WIDTH` leaves 26 rem instead of 23 rem for the rest of the screen. That makes room for the
  two-line team line and the key or shot line under each court.

- [x] 1. **Data.** In `frontend/src/lib/shots.ts`:
  - `Shooter.three`;
  - a shot's readable label ("C. Jones · Q3 05:12 · 3PT made") on each `ChartShot`;
  - `freeThrows` (a team's, by period and player, from play-by-play).
  - Unit tests in `tests/shots.test.ts`: game 66's top shooter's FG and 3PT, and one shot's label.
  - Done when `node --import tsx --test tests/shots.test.ts` passes.
- [x] 2. **Layout.**
  - The phone team switch;
  - compact By area;
  - the four-column team line;
  - the stacked shooter tables;
  - the larger phone zone labels;
  - the heat key;
  - picking a shot (Shooting tab only).
  - Done when:
    - at 390 px one court shows with the switch, then its By area and shooters, with no sideways scroll;
    - at 1440 px both courts show with the stacked tables, ending near the courts' bottom;
    - tapping a shot shows its line.
- [x] 3. **Browser tests.** Update the Shooting test:
  - the team switch at 390 px;
  - the team line's four figures;
  - the shooter table's columns;
  - the heat key;
  - picking a shot and clearing it;
  - keep the desktop fit and filter checks.
  - Done when the Shooting, small-screens, em-dash, finished-game playback, and dashboard browser tests pass.

## Added after review: ideas from the main site's Shooting page

The user asked for the stat line over each court in one row on every screen, the main site's five colour steps, and
four of its sections under the courts.

- **Stat line in one row**:
  - It moves out of the court's max-width wrapper and spans its whole grid column.
  - It always has four columns.
  - Under 22 rem (phones), each value splits into the count over a smaller percentage, so it stays one row of four.
  - It is no wider than the larger of the court and 24 rem, so on a wide screen it stays over its court.
- **Zone colours**: the five steps were tried and then dropped after review. Every zone at 60% or better looked the
  same (60% beside 100%), so the continuous gradient stays.
  - One legend under the courts replaces the per-court key: "Cold", a gradient bar in each team's colour, "Hot by FG%".
    On phones it sits under the one court.
  - `frontend/src/lib/zoneFill.ts` holds the fill, shared by the courts and the legend.
- **Sections under the courts** (Shooting tab), each a panel:
  - **Zone comparison**: zones grouped Paint, Mid-range, and Threes, each group with a total row; Backcourt sits with
    Threes when shot from.
    - Per team: Share (the zone's part of the team's located shots) and FG% with made-attempted.
    - The higher FG% is shaded in its team's colour where both teams took at least 3 shots.
    - Zones neither team shot from are left out.
    - It follows the period filter.
  - **Shooting by quarter**: one row per period with shots, per team FG% (made-attempted) and 3PT; the higher FG% shaded.
  - **Play context**: fast breaks, second chances, and off turnovers. Per team: baskets and points from made field
    goals (free throws aren't counted); the more points shaded. It follows the period filter.
  - **Each player's shooting**: both teams side by side from `lg`.
    - Columns: Player, FG, FG%, 3PT, eFG%, and Most made from (the zone with the most makes, ties to the better
      percentage, then the zone order: "In the paint (4-7)").
    - The player's name is a button that sets the player filter, like the centre table.
    - It follows the period filter.
  - Phones never scroll them sideways (changed after review; the sticky scrolling column was hard to use):
    - each table shows only the team the PAR | CZV switch picks, and a second switch sits above the tables;
    - made-attempted goes under its percentage;
    - the players' FG% goes under the FG count and Most made from under the name;
    - long zone names wrap.
    - They fit at 320 px.
  - The players' tables sit side by side from `lg`.
  - Figures are centred under their headings.
- **Play context data**:
  - `Shot` gains `fastBreak`, `secondChance`, and `offTurnover` (the points feed's `FASTBREAK`, `SECOND_CHANCE`, and
    `POINTS_OFF_TURNOVER`, "1" is true). They are optional in the type; absent means false.
  - `live.shots` gains `fast_break`, `second_chance`, and `off_turnover`: boolean, not null, default false. This is
    migration `0004`, made with `npm run db:generate`.
  - `rows.ts` writes them and `restore.ts` reads them.
  - Local databases need `npm run db:migrate` before the next `--live` run. Render runs it on start.

Build steps added:

- [x] 4. **Data.**
  - Shot flags in `adapters.ts`, `schema.ts` with migration `0004`, `rows.ts`, and `restore.ts`.
  - In `shots.ts`: `zoneComparison`, `quarterShooting`, `playContext`, and `playerShooting`.
  - Tests:
    - `tests/shots.test.ts`: game 66's group totals add up to each team's located shots; quarters add up to the box
      score; play context agrees with the flags; one player's Most made from.
    - The adapter and database row tests for the new columns.
  - Done when `node --import tsx --test tests/shots.test.ts tests/db-rows.test.ts` passes and `tests/database.test.ts`
    passes or skips.
- [x] 5. **Courts.** The one-row stat line and the shared legend.
  - Done when the stat line is one row at 320, 390, 1366, and 1880 px, and the legend shows under the zone courts.
- [x] 6. **Sections.** The four panels under the courts.
  - Done when they show game 66's figures and a player name filters the court.
- [x] 7. **Browser tests.** Shooting test updates for steps 5 and 6.
  - Done when the Shooting, playback, dashboard, small-screens, and em-dash tests pass.

## Repairs from the independent review

The first independent review (target `f4c1d9e`) requested changes.

- [x] 8. **Review findings.**
  - F-19 [P1]: the inventory test expects the three play context flags to be read. The data inventory's three "Read by
    app" cells now say `yes`.
  - F-20 [P2]: a keyboard-focused shot marker shows its ring.
  - F-21 [P3]: TeamShooting's doc comment is back on the component.
  - Done when `node --import tsx --test tests/inventory.test.ts` passes and the Shooting browser test checks the focus
    ring.

## Verify

- `npm run typecheck`, `npm run lint`, `node --import tsx --test tests/shots.test.ts`, `npm run build`, and the related
  browser tests.
- Game 66 → Final state → Shooting:
  - at 1440 px: the team lines with FG, the heat key under each zone court, PAR's and CZV's shooter tables stacked in
    the centre; in Chart, clicking a shot shows its line.
  - at 390 px: the PAR | CZV switch, one court with readable zone numbers, one-line By area, and that team's shooters;
    switching to CZV shows CZV's.


<!-- blueprint:completion {"schemaVersion":2,"specBytes":11649,"specSha256":"246799c939bfc312909faeb7c26c4b4aed5a307517d184fc61629066bc051a63","branch":"refs/heads/fix/shooting-polish","head":"181fbfdcadb65524aebc41c5484f00e091962107","baseRef":"refs/heads/main","baseCommit":"a666136df7d9451b3f97c5904d50a3919125d5ff","sourceTree":"15151b969343c9823f3deebdef9c4a191ceca149","landing":"local-merge","absentOptional":[]} -->


## Findings

### shooting-polish/F-20 [P2] closed - Pickable shot markers have no visible keyboard focus

**File:** frontend/src/components/ShotCourt.tsx:39
**Found:** 2026-11-27 by /audit independent (scope: current; lens: quality)
**Why it matters:** The spec makes each Chart marker a button that works with Enter, so markers are keyboard tab stops
(`tabIndex: 0`), but the class `focus-visible:outline-none` removes the browser's focus outline and nothing replaces it:
the ring is drawn only for the picked shot (`picked`), not the focused one. A keyboard user tabbing through a court
(about 60 to 70 markers per team in game 66) cannot see which shot Enter will pick. Every other control the tab adds
keeps a visible `focus-visible:outline-2 focus-visible:outline-primary`.
**Suggested fix:** Drop `focus-visible:outline-none` (the native ring then shows), or draw the same ring circle while the
marker has focus (for example a `focus-visible` style on the ring element via a group class). Nothing current is lost.
**Resolution:** Fixed in step 8 (2026-11-27). Each pickable marker always carries its ring circle, hidden until the marker has keyboard focus (`group-focus-visible`) and kept visible while picked. The Shooting browser test tabs onto the first marker and checks the ring shows.
Closed 2026-11-27 by /audit independent (target 181fbfd): `frontend/src/components/ShotCourt.tsx:33-64` gives every
pickable marker (`group`, `tabIndex: 0`) a theme-token ring circle that is `opacity-0 group-focus-visible:opacity-100`
unless picked, so the removed outline has a visible stand-in; the dashboard's courts (no `onPick`) are unchanged. The
Shooting browser test (`tests/browser.test.ts:1365-1368`) tabs onto a marker and reads the ring's opacity as 1, and it
passed in this review. No new defect found.

### shooting-polish/F-21 [P3] closed - TeamShooting's doc comment is detached from its component and misdescribes the screen-reader text

**File:** frontend/src/components/TeamShooting.tsx:11
**Found:** 2026-11-27 by /audit independent (scope: current; lens: quality)
**Why it matters:** The component's doc comment (`:11-16`, one line about 170 columns against the 120-column standard)
now sits directly above a second doc comment for the new `Line` helper (`:17-20`), so it documents nothing and readers
and editors attach it to `Line`. `Line`'s comment says the text "stays '26-38 (68.4%)' for screen readers", but under
22 rem the brackets are `@max-[22rem]:hidden` (`display: none`), which also removes them from the accessibility tree.
**Suggested fix:** Move the component comment down onto `export function TeamShooting`, wrap it at 120 columns, and drop
or correct the screen-reader sentence in `Line`'s comment. Nothing current is lost.
**Resolution:** Fixed in step 8 (2026-11-27). The component's comment is back on `TeamShooting`, wrapped at 120 columns. `Line`'s comment no longer makes the screen-reader claim.
Closed 2026-11-27 by /audit independent (target 181fbfd): `frontend/src/components/TeamShooting.tsx:28-33` sits directly
on `export function TeamShooting`, every comment line is within 120 columns, and `Line`'s comment (`:11-14`) describes
only the layout. The component comment's remaining screen-reader claim is accurate: the team code is an `sr-only` span.
No new defect found.

## Independent review

**Status:** passed
**Target commit:** 181fbfdcadb65524aebc41c5484f00e091962107
**Base commit:** a666136df7d9451b3f97c5904d50a3919125d5ff
**Base ref:** main
**Spec hash:** 246799c939bfc312909faeb7c26c4b4aed5a307517d184fc61629066bc051a63
**Prepared by:** claude
**Builder model:** claude-opus-5-5
**Requested reviewer:** claude
**Requested model:** claude-opus-5-5
**Requested execution:** automatic
**Requested at:** 2026-11-27T01:51:17.467Z
**Workflow:** regular
**Check required:** no
**Reviewer adapter:** claude
**Reviewer model:** claude-opus-5-5
**Reviewer context:** fresh subagent
**Actual execution:** automatic
**Reviewed at:** 2026-11-27T01:58:28.000Z
**Scope:** current
**Lenses:** quality, security, performance, tests
**Verdict:** passed
**Check result:** not-required

### Commands

- `git rev-parse HEAD`, `git merge-base main HEAD`, `sha256sum blueprint/context/current-feature.md`, `git status --porcelain=v1 --untracked-files=all`: pass (HEAD, merge base, spec hash match; only review.md and findings.md differ)
- `npm run typecheck`: pass
- `npm run lint`: pass (0 errors; warnings only in files outside this delta, plus the pre-existing `ZoneCourt.tsx` set-state-in-effect warning)
- `node --import tsx --test tests/shots.test.ts tests/db-rows.test.ts tests/inventory.test.ts tests/zones.test.ts tests/pipeline.test.ts tests/database.test.ts`: pass (91/91, 0 skipped, so the database tests ran against `TEST_DB_URL` with migration 0004)
- `node --import tsx --test --test-name-pattern="Shooting tab fits one screen|finished game downloads once|em dash|small screens: every fan view|below a desktop the dashboard is one card" tests/browser.test.ts`: pass (5/5)
- Added-line search of the delta for em dash, en dash, and ellipsis: pass (none)

### Evidence

- Reviewed the full `a666136..181fbfd` delta (23 files): migration `0004_shot_play_context.sql` is three additive `boolean DEFAULT false NOT NULL` columns; the 0004 snapshot differs from 0003 only by those columns and the id chain; the journal entry is idx 4
- Adapter (`backend/src/adapters.ts:185-188`), schema, `rows.ts` (`!!flag`), and `restore.ts` agree; the db-rows schema/columns test and the every-state round trip cover the new columns
- `frontend/src/lib/shots.ts`: `freeThrows`, `zoneComparison`, `quarterShooting`, `playContext`, `playerShooting` are pure and tested against game 66's box score and every recording's Comparison feed
- Shooting tab components: team switch resets with the game key, picked shot clears on any filter change, markers are buttons only where `onPick` is passed (dashboard courts unchanged); no new trust boundary, network call, or unbounded work
- Re-reviewed fixed findings: F-20 and F-21 closed; F-19's test repair verified, its doc repair left malformed table rows (re-graded P3, open)

### Findings

- F-19 [P3] open: `docs/data-inventory.md:282,291,292` end `|  || yes |` (8 cells for a 7-column table), so "Read by app" still renders empty; the P1 cause (red inventory test) is fixed
- F-20 [P2] closed
- F-21 [P3] closed
- No new P0, P1, or P2 findings

### Remaining risk

- Full `npm test` and `npm run build` were not run; only the focused unit, database, and related browser tests above
- Not verified at runtime: finished games restored from rows written before migration 0004 read the three flags as false, so their Play context panel shows zeros until the 7-day prune removes them
- Visual fidelity (zone label size, team line, legend) was checked only through the browser tests' geometry assertions, not screenshots
- Pre-existing open or unverified ledger entries outside this delta (F-04, F-05, F-10, F-18) were not re-examined
