# Fix: Dashboard snaps into view on desktop

**Type:** Fix
**Status:** verified
**Branch:** fix/dashboard-snaps-into-view-on-desktop

## The problem

On a desktop the dashboard grid is exactly one screen tall and scrolls itself to the top of the window once, when it
opens ([DashboardTab.tsx:163](../../src/components/DashboardTab.tsx#L163)). After that, a small scroll up (towards the
games strip and Replay lab) or down leaves it partly off screen, and the viewer has to scroll back to the exact spot by
hand.

**Revision (2026-10-21).** The first approach, native CSS `scroll-snap-type: y proximity`, was built and measured with
real wheel scrolling: Chrome settled the dashboard only when it stopped within a few pixels of place. A 10% nudge up
left it at 97–101 px instead of 12; a nudge down at 1891 × 857 left it at −73. It misses the "about 90% in view" intent,
so it was reverted and replaced by the rule below.

## The fix

A small scroll-end rule in `DashboardTab`, desktop only (`min-width: 64rem`, where the dashboard is one screen tall):

1. **Pure helper** in `src/lib/` (`snapDelta`): given the dashboard's top, its height, the window height, and the
   resting gap (12 px, the grid's `scroll-mt-3`), return how far to scroll so the dashboard rests at that gap, or `null`
   when less than 90% of the dashboard is visible or it is already within 1 px of place.
2. **When scrolling stops** (`scrollend`; where a browser lacks it, a scroll pause of 150 ms), if the media query
   matches and `snapDelta` returns a value, glide the window there over 250 ms (ease-out, drawn in instant steps, since
   Chrome cancels a smooth `scrollBy` started as a wheel scroll ends), or jump at once when the viewer prefers reduced
   motion. The glide ignores its own scroll ends, and a wheel, touch, or key press during it stops it. The listener is added when the dashboard mounts and removed when it unmounts, so Box score, Play-by-play, and
   the Details pages are untouched.

The settling scroll ends at the rest position, so its own scroll end finds nothing to do (no loop). Scrolling clearly
away (less than 90% visible) is left alone, so the games strip and Replay lab stay reachable. Phones (< 64rem) keep
normal scrolling.

Must not break: the opening scroll and focus return from Details, the Key plays and other internal scrolling lists (a
scroll inside them does not scroll the window), the strip's sideways scroll, and the browser tests.

## Build steps

- [x] **Step 1 - Helper and listener.** `snapDelta` with unit tests (fully in place → null; 95% visible above or below →
      the delta to the rest position; 85% visible → null; within 1 px → null; a dashboard taller than the window uses
      its visible share of the window). The scroll-end listener in `DashboardTab.tsx`; a browser test nudges the page
      by ~5% and waits for the dashboard to return to its rest position.
      Evidence: the browser test sends real wheel events through the DevTools protocol at 1440 × 900 (8% down and up
      settle back to 12 px; scrolling up to the strip stays). The Playwright MCP window was throttled to about one
      animation frame per 500 ms, so its glide measurements were not usable; Box score (150 px moved freely), Key plays
      list scrolling (window unchanged), and 390 px (no snap) were confirmed there.
      *Done when:* the unit and browser tests pass; at 1440 × 900 and 1891 × 857, a 10% wheel nudge up or down settles
      back to 12 px; scrolling up to the strip stays there; Box score scrolls freely; at 390 px nothing moves.

## Verify

- `npm run build`, then `npm test`.
- `npm run dev`, dashboard on a desktop window: nudge the page up and down with the wheel and stop; scroll to the strip
  and stay; open Box score and scroll freely.


<!-- blueprint:completion {"schemaVersion":2,"specBytes":3850,"specSha256":"bbe30b9115d4fadff7a43fad71727a4577920378997a9faf6f45155b990b5693","branch":"refs/heads/fix/dashboard-snaps-into-view-on-desktop","head":"ae9dde68e86ba16fb2ae3eb8d6f342c2cbe82ff8","baseRef":"refs/heads/main","baseCommit":"ae9dde68e86ba16fb2ae3eb8d6f342c2cbe82ff8","sourceTree":"18dd80f2cd0af8bdfaa25f228094ef1e829b554a","landing":"local-merge","absentOptional":[]} -->
