# Fix: Team names wrap mid-word in the dashboard scoreboard

**Type:** Fix
**Status:** verified
**Branch:** fix/team-names-wrap-mid-word-in-the-dashboard-scoreboard

## The problem

In the dashboard scoreboard header (`Team` in `src/components/Scoreboard.tsx`, `compact` mode), long club names
render badly on wide desktops (seen at ~1880px, the `2xl` breakpoint, on game 102 Partizan vs Baskonia):

- **Mid-word breaks:** "Kosner Baskonia" shows as "Kosner / Baskoni / a". The `lg:wrap-anywhere` class
  (`overflow-wrap: anywhere`) lets the browser break inside any word, and it also shrinks the element's
  min-content width so the column squeezes down to a few characters.
- **Clipped names:** "Partizan Mozzart Bet Belgrade" shows as "Partizan / Mozzart / Bet…". At `2xl` the badge
  moves beside the name (`2xl:flex-row` / `2xl:flex-row-reverse`), taking ~4.5rem from an already narrow column, so
  the name needs more than the `lg:line-clamp-3` limit of three lines.

The existing browser test only checks 1024px, where the badge sits above the name, so neither case is caught.

## The fix

In `Team`'s compact classes only (the non-compact feed header stays as it is):

1. Replace `lg:wrap-anywhere` with `lg:break-words` (`overflow-wrap: break-word`): words break only when a single
   word is wider than the whole column, never just to save space, and min-content sizing keeps whole words.
2. Keep the badge stacked above the name at every desktop width: drop the `2xl:flex-row…`, `2xl:gap-4`, and
   `2xl:text-left/right` overrides so the `lg:flex-col lg:text-center` layout holds through `2xl`. The badge
   can keep its larger `2xl:size-14` size only if the header still fits its slot; otherwise drop that too.

Must not break: names stay inside the scoreboard panel and clear of the period table at 1024px (existing test),
the `title` attribute still carries the full name, and mobile/tablet layout (below `lg`) is unchanged.

## Build steps

1. [x] **Stop mid-word breaks and give names the full column.** Apply the two class changes above, and extend the
   existing browser test "on the narrowest desktop the longest team names stay inside…" to also run at a wide
   desktop (1880×900): each name is whole (not clipped), inside the panel, clear of the table, and no word is
   split across lines (every word's text range has a single client rect).
   - Done when: at 1024px and 1880px both game-66 names ("Partizan Mozzart Bet Belgrade", "Crvena Zvezda
     Meridianbet Belgrade") render in full with whole words, and the browser test passes.

## Verify

- `npm run build`, then `node --import tsx --test tests/browser.test.ts` (only the browser tests; this is a
  CSS-class change, so `tests/teams.test.ts` is unaffected).
- Manually: `npm run dev -- --games 66`, view the dashboard at ~1880px and at 1024px wide; each team name shows in
  full, centred under its badge, breaking only between words.


<!-- blueprint:completion {"schemaVersion":2,"specBytes":2924,"specSha256":"db77abd90bf43df6cd4a0b6403f80ecade4d74d56dec499f758218cc8876b1b6","branch":"refs/heads/fix/team-names-wrap-mid-word-in-the-dashboard-scoreboard","head":"985b753ffe698d208e0932a7a8b843c0903fc878","baseRef":"refs/heads/main","baseCommit":"985b753ffe698d208e0932a7a8b843c0903fc878","sourceTree":"40f5bdcb225b44b1961d12f2cd847d3902de3346","landing":"local-merge","absentOptional":[]} -->
