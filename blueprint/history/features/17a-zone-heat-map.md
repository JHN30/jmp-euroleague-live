# Feature: Zone heat map

**From build-plan:** feature 17a
**Build attempt:** 1
**Branch:** feature/zone-heat-map
**Status:** verified

## Goal

A viewer sees where each team is scoring and missing from. For each team, a half-court divided into 14 shot zones is shaded by field-goal percentage and labelled with made/attempted and percent, updating as shots arrive. Zones come from classifying each shot's coordinates with the production zone code, not from the feed's `ZONE` letter. Feature 17b (the shot-by-shot court chart) reuses the same court geometry later.

## Design reference

- Zone heat map: [blueprint/reference/zone-heat-map.png](../reference/zone-heat-map.png). Two half-courts side by side, one per team, hoop on the left, half-court line and a "BACKCOURT" strip on the right, the shooter's right toward the top; each zone is shaded orange by field-goal percentage and labelled `made/attempted` over `%`; zones with no attempts stay dark and unlabelled.
- Court shot chart (17b only, not built here): [blueprint/reference/court-shot-chart.png](../reference/court-shot-chart.png).
- Approximate look, as the user said; follow the existing Overview panel look (Tailwind v4 tokens, no daisyUI).

## Source code supplied by the user

The user pasted the production shot-zone module. Port it to TypeScript as given, changing only field names to this project's `Shot` (`coordX`/`coordY` become `x`/`y`, `actionCode` becomes `action`) and types:

- `COURT` constants (FIBA half-court in centimetres from the hoop, `+y` toward the half-court line, `+x` toward the shooter's right), `CORNER_THREE_MAX_Y`, `CORNER_ANGLE` 36, `WING_ANGLE` 72, `DEEP_THREE_DISTANCE` 914.
- `SHOT_ZONES`, the 14 names in order: Restricted area, In the paint, Left corner mid-range, Left wing mid-range, Central mid-range, Right wing mid-range, Right corner mid-range, Left corner 3, Left wing 3, Top of the key 3, Right wing 3, Right corner 3, Deep 3, Backcourt.
- `hasLocation` (a missing coordinate, a non-finite one, or `(-1, -1)` means no location), `isThreePointer` (action starts with `3`), `classifyShotZone`, `shotZone`, `summarizeZones` (one `{ zone, attempts, made }` row per zone; a shot is made when its action ends with `M`), `countWithoutLocation`, and the screen mapping `toScreen` and `plotPosition` (landscape: hoop left, shooter's right at the top).
- Keep the classifier's rules and thresholds exactly; do not retune them in this feature.

## In scope

- **No pipeline change.** `Shot` already carries `team`, `action`, `x`, `y` (nullable), so nothing changes in `shared/model.ts`, the adapter, recordings or delivery. The feed's `ZONE` letter is not used.
- **Court geometry and zone logic** in `src/lib/court.ts` (constants and screen mapping, reusable by 17b) and `src/lib/zones.ts` (classifier and summary), no React. Only field goals count: the panel passes shots whose action is `2FGM`, `2FGA`, `3FGM` or `3FGA`. Free throws are excluded before classification. A team's shots are those whose `team` equals the header's home or away code.
- **Court drawing** `src/components/ZoneCourt.tsx`: an inline SVG landscape half-court drawn from the `COURT` constants (baseline, lane, free-throw circle, restricted arc, backboard and rim, three-point line, half-court line with centre circle, a "BACKCOURT" strip), with each of the 14 zones as a region whose outline follows the classifier's rules (restricted arc, lane box, the 36° and 72° angle rays, the 3-point line, the deep-three radius, backcourt), filled by percentage, with a `made/attempted` and `%` label for zones with attempts. Zones with no attempts are dark and unlabelled. Shapes, fills and labels come from data through React only.
- **Overview panel** (`src/components/OverviewTab.tsx`): "Shot zones", full width, home and away courts side by side (stacked on narrow screens), each headed by the team code from the header. The note reads "Field goals by zone, free throws excluded" and, when any field goal has no location, adds how many are not shown (`countWithoutLocation`). Empty state when there are no field goals or no header: "Shot zones appear once shots are recorded."
- **Accessibility:** each court is an `svg` with `role="img"` and an `aria-label`; a visually hidden table lists every zone with attempts as made/attempted and percent, so the data is not only in colour; the percent is also in the visible label.
- Updates with the data in live, replay and playback, as the other Overview panels do.

## Out of scope

- The shot-by-shot chart and any shot markers (17b), though `toScreen` and `plotPosition` are ported now because they are part of the supplied module.
- Filters by player or quarter, free-throw zones, season aggregates, retuning the classifier.
- Changes to polling, delivery, recordings, the adapter, or the box score.
- The Overview rebuild (feature 18).

## Build loop

`workflow.stepReview` is `feature` and `workflow.checkpointCommits` is `disabled`:

- Build all steps and run each step's focused check.
- Run `npm run build` and `npm test` once at the end.
- Present one review packet.

`/complete` makes the commit.

## Build steps

- [x] **1. Port the zone module.**
  - Write `src/lib/court.ts` and `src/lib/zones.ts` from the supplied code, and `tests/zones.test.ts`.
  - **Done when** `node --import tsx --test tests/zones.test.ts` and `npm run typecheck` pass. Tests cover: one shot classified into each of the 14 zones (including both sides and the boundary cases: corner-three maximum y, 36° and 72° rays, the 914 cm deep three, a shot past the half-court line); `hasLocation` false for `null`, `NaN` and `(-1, -1)`; `summarizeZones` counting attempts and makes; and the bundled recording `data/E2026-48.json.gz` (loaded as in `tests/events.test.ts`), where field goals with a location sum across zones to their count, no field goal lands outside the 14 zones, and a three-pointer is never classified as a mid-range zone.
- [x] **2. Court drawing and panel.**
  - Add `ZoneCourt.tsx` and the "Shot zones" panel in `OverviewTab.tsx`, with labels and the hidden table.
  - **Done when** `npm run typecheck` passes and, in the dev server over the recording, both teams' courts show the shaded 14-zone layout with labels matching `summarizeZones`, and the empty state shows before data. Compare with the design reference by eye; if a zone region cannot be drawn faithfully from the classifier's rules, stop and report it.
- [x] **3. Browser coverage.**
  - Extend the finished-game playback browser test with a `data-testid="zone-courts"` check.
  - **Done when** `node --import tsx --test tests/browser.test.ts` passes and asserts two courts at the end of playback, whose labelled attempts sum to the located field goals of the recording, with no page exceptions.

## Files / areas

- New: `src/lib/court.ts`, `src/lib/zones.ts`, `src/components/ZoneCourt.tsx`, `tests/zones.test.ts`.
- Changed: `src/components/OverviewTab.tsx`, `tests/browser.test.ts`.
- Reused: `Panel`, `PanelTitle`, `Empty` (`src/components/ui.tsx`); `Shot` from `shared/model.ts`; header team codes.

## Data / contracts

- `Shot.x` and `Shot.y` are centimetres in the feed's frame; free throws and unlocated shots carry `(-1, -1)` or null. `Shot.action` is `ID_ACTION` (`2FGM`, `2FGA`, `3FGM`, `3FGA`, `FTM`).
- A shot belongs to the team whose code equals `Shot.team`; home is `header.homeCode`, away `header.awayCode`. Shots of any other code are ignored.
- Zone names are the 14 strings in `SHOT_ZONES`; they are labels and part of the accessible table, not stored data.

## Testing

- Logic: `tests/zones.test.ts` via `node --import tsx --test`.
- Browser: one assertion in the existing playback test (skipped without Chrome, Edge or Chromium).
- Visual match to the references is checked by eye in the dev server; no automated visual test and no live-game evidence is claimed.
- No Verify command; use `npm run build` and `npm test`.

## Notes for the AI

- The classifier is the user's production code: port, do not redesign. If a supplied line does not typecheck as written, adapt the types only and say so.
- Keep geometry in `court.ts` so 17b reuses it; build no markers here.
- Do not add dependencies; plain SVG.
- All feed text (team codes) renders through React only.


<!-- blueprint:completion {"schemaVersion":2,"specBytes":8270,"specSha256":"eba4ce0f22deaa69faaf28dc794050ecd690f61da4ce1fbc17efcff8b89875fb","branch":"refs/heads/feature/zone-heat-map","head":"ace6667945dba8aec6a2f6ebd8dcf65a7796069c","baseRef":"refs/heads/main","baseCommit":"ace6667945dba8aec6a2f6ebd8dcf65a7796069c","sourceTree":"13133df37ea1fe94f97be0c45841362df222c89e","landing":"local-merge","absentOptional":[]} -->
