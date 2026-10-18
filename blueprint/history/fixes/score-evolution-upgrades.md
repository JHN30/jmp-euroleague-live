# Fix: Score evolution upgrades

**Type:** Fix
**Status:** verified
**Branch:** fix/score-evolution-upgrades

## The problem

The Score evolution chart ([charts.tsx:14](../../src/components/charts.tsx#L14)) draws two cumulative lines over game
minutes and nothing else. On the dashboard panel and the Full chart page a viewer cannot tell:

- which period a run happened in (only minute labels 0′–40′ on the axis);
- the current score without reading it off the y axis;
- when each team had its biggest lead, the main story of a game.

## The fix

Drawing additions to `Evolution`, from the series it already draws (the Evolution feed carried to the current score).
No new feed data, no poller or scoring changes. The same chart serves the dashboard panel and the detail page, so both
get all three.

1. **Period dividers.** A faint dashed vertical line at each period boundary inside the drawn range (10′, 20′, 30′,
   and 40′, 45′, … when overtime is drawn), and a small period label (Q1–Q4, OT1…) centred at the top of each period.
   Minute labels on the axis stay.
2. **Score at the line ends.** Each line's last value is written just right of its end, in the team colour. When the
   two values would overlap (close scores), they are pushed apart vertically, the higher score on top; a tie shows
   one label each, still separated. The chart keeps enough right margin for a three-digit score.
3. **Biggest lead per team.** A pure helper in `src/lib/` returns, for each team, the largest positive margin in the
   series, the first minute it reached it, and its own points then (null when the team never led). The chart marks that
   point on the leading team's line with a small ring and a label "+N" in the team colour, up and to the left of the
   ring (cumulative lines only rise, so that side is clear of the line) with an outline so it reads over the other line. With both a home and an away lead, both show;
   a team that never led gets no marker. The helper takes the drawn target series, not the animated tween, so the
   marker does not jump while the lines move.

Accessibility: the SVG's `aria-label` adds the current score and each team's biggest lead ("HTA biggest lead 9 at
14′"). Must not break: the head dots and their animation, `fill` sizing on the dashboard, the waiting state, the
`evolution-head` browser test, and readability at 1024 px and 390 px.

## Build steps

- [x] **Step 1 - Biggest-lead helper.** `biggestLeads(series)` in `src/lib/` with unit tests: no lead, one team only,
      both teams, ties at the maximum keep the first minute, empty series.
      *Done when:* the tests pass.
      Browser test: the Score evolution view shows Q1–Q4, two end scores, and the score and lead in its `aria-label`.
- [x] **Step 2 - Chart additions.** Period dividers and labels, end-of-line scores with overlap separation, lead
      markers, extended `aria-label`.
      *Done when:* on game 48 (playback) the dashboard panel and the Full chart page show Q1–Q4 dividers, both end
      scores readable without overlap at a close score, and each team's biggest lead marked where it led; an overtime
      recording shows the OT divider; the waiting state still shows before any scoring.

## Verify

- `npm run build`, then `npm test` (unit and browser tests).
- With `npm run dev` (playback), open game 48: watch the panel during playback (labels follow the line ends, markers
  move only when a bigger lead happens), open "Full chart ›", check 1440, 1024, and 390 px.


<!-- blueprint:completion {"schemaVersion":2,"specBytes":3579,"specSha256":"b5e22652bdc5675319277fb132221d006210515358dfcc8128be46d72ddf1a65","branch":"refs/heads/fix/score-evolution-upgrades","head":"66fe44f5a25d4d8c05d96556c614b750fba23763","baseRef":"refs/heads/main","baseCommit":"66fe44f5a25d4d8c05d96556c614b750fba23763","sourceTree":"79fa10b02c1eecb462fa9404783a319d57249ecf","landing":"local-merge","absentOptional":[]} -->
