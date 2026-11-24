# Fix: Score evolution minute lines

**Type:** Fix
**Status:** verified
**Branch:** fix/score-evolution-minute-lines

## The problem

The score evolution chart (`frontend/src/components/Evolution.tsx`, used on the dashboard and in the Score
evolution view) has horizontal guides for the lead and dashed dividers at period starts. It has no per-minute
reference, so you can't tell at a glance which minute a swing happened in. The user wants a faint vertical line at
every minute: "quite tame, nothing too big".

## The fix

- Draw one thin vertical line at each whole game minute from 1 to the chart's last minute. Skip the minutes that
  already have a period divider (10, 20, 30, 40, and the overtime starts) and minute 0.
- Same vertical extent as the period dividers (`y1=16`, `y2=height - 30`).
- Draw the lines behind the lead areas and lines, right after the horizontal guides, so the data stays on top.
- Style them in `frontend/src/index.css` as `.viz-svg .minute-line`: solid, 1 px wide, at a lower opacity than the
  period dividers (about 0.07 against 0.18), so the quarter lines still stand out. Mark them `aria-hidden`; they are
  decoration only.
- One change covers both the dashboard and the detail view.
- Don't change the scale, ticks, readout, keyboard or pointer behavior, or the animation.

## Build steps

- [x] 1. Add the minute lines and their style, and extend the overtime browser test (Score evolution view,
  `tests/browser.test.ts` near line 296) to check that a 45-minute game draws 41 minute lines (minutes 1 to 45,
  without 10, 20, 30, 40).
  **Done when:** `npm run build` passes, then `node --import tsx --test --test-name-pattern "<that test>"
  tests/browser.test.ts` passes, and `npm run lint` is clean.

## Verify

- `npm run dev`, open game 66: the dashboard's Score evolution panel and its Full chart show faint minute lines,
  with the quarter dividers still clearly stronger. Check both the light and dark themes.
- The browser test above passes.


<!-- blueprint:completion {"schemaVersion":2,"specBytes":1991,"specSha256":"568809a4c22380ff6ea9f846d10e1aa46e55cceddea4775e6aebaaa1ec568391","branch":"refs/heads/fix/score-evolution-minute-lines","head":"a47371845e4de32c9476082cd1dfb5cc979a0eb0","baseRef":"refs/heads/main","baseCommit":"a47371845e4de32c9476082cd1dfb5cc979a0eb0","sourceTree":"0471a6d43a0432be81362b14cd5783c3fb43703c","landing":"local-merge","absentOptional":[]} -->
