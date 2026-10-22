# Fix: Pulsing Updating chip on dashboard panels

**Type:** Fix
**Status:** verified
**Branch:** fix/pulsing-updating-chip-on-dashboard-panels

## The problem

When a team panel's feed is behind a fresher one, the dashboard shows an "Updating" chip
([DashboardTab.tsx](../../src/components/DashboardTab.tsx), `data-testid="catching-up"`). It's grey text in a grey
border, the same look as the panel's other chips, so it's easy to miss that the panel is lagging.

## The fix

- **Warning tint.** The chip uses the warning tone: an amber border and text (`border-warning/40 text-warning`) on a
  faint `bg-warning/10`, in place of the grey look.
- **Breathing dot.** A small amber dot (`size-1.5`, rounded) goes before "Updating".
  - A new `.lag-pulse` class in `src/index.css` fades its opacity 1 → 0.3 → 1 over 1.6 s, ease-in-out, on an
    infinite loop.
  - Only the dot animates. The text, border, and chip size stay still, so nothing shifts.
- **Reduced motion.** Under `prefers-reduced-motion: reduce`, `.lag-pulse` has no animation and the dot stays
  solid. This goes in the existing reduced-motion block.
- **Accessibility.**
  - The dot is `aria-hidden`.
  - The chip keeps its `title` (which feed is behind) and its text, so screen readers still hear "Updating".
- **Unchanged.**
  - The chip appears and disappears exactly as today; the `behind` logic in `src/lib/lag.ts` is not touched.
  - The chip's place in the panel header, and the narrow-panel wrap, stay the same.

## Build steps

- [x] **1. Chip and animation.** Update the chip markup in `DashboardTab.tsx`, and add `.lag-pulse` with its
  keyframes and the reduced-motion rule to `src/index.css`.

  **Done when** the build passes and `npm test` passes, and a screenshot of a dashboard panel with the chip forced on
  shows the amber chip with its dot. To force it, render the same markup through the browser harness. In that check,
  the dot's computed `animation-name` is `lag-pulse`, and `none` under emulated reduced motion.

## Verify

- `npm run build && npm test`.
- During a live game, when a panel lags behind (for example Key plays before play-by-play catches up to the
  scoreboard), its amber "Updating" chip shows a softly pulsing dot, then disappears once the feed catches up.
- With the system's reduce-motion setting on, the dot stays solid.


<!-- blueprint:completion {"schemaVersion":2,"specBytes":2335,"specSha256":"61e2e0fafc124d13df42cd1c85080bb513acb119d7331c402ffa90ef5b5c3529","branch":"refs/heads/fix/pulsing-updating-chip-on-dashboard-panels","head":"2f2eb4b0521899de0e65c9c62828fd37377520ea","baseRef":"refs/heads/main","baseCommit":"2f2eb4b0521899de0e65c9c62828fd37377520ea","sourceTree":"46093f141fd787cec5378ddc51b6bb94c8db942f","landing":"local-merge","absentOptional":[]} -->
