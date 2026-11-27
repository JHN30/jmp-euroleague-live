# Fix: Play-by-play polish

**Type:** Fix
**Status:** verified
**Branch:** fix/play-by-play-polish

## The problem

The Play-by-play tab (`frontend/src/components/PlayByPlayTab.tsx` and `PbpRow.tsx`), reviewed at game 66's final state
at 1366 px, 390 px, and 320 px. Desktop reads well; phones do not.

1. **The detail sits in its own squeezed column on phones.** Below `lg`, a row is clock, then the chip, sentence, and
   detail side by side, then the score. The sentence and the detail ("7 pts · 1/2 3PT · 1st assist") get about 100 px
   each and wrap word by word. A three with an assist is 120 px tall at 390 px; the tallest row is 171 px at 320 px.
2. **Tags ("LEAD CHANGE", "6–0 RUN") wrap onto lines of their own** in that narrow sentence column.
3. **The toolbar is 257 px tall at 390 px and 301 px at 320 px.** The Period, Show, Team, search, and Order choices
   each wrap onto rows of chips, so the first plays start almost half a screen down.
4. **The quarter heading doesn't stick on phones** (only from `lg`), so a reader 200 rows down can't see which quarter
   they are in.

Changes from the review, also in scope:

5. A phone row that reads as two short lines.
6. A compact phone toolbar.
7. A sticky quarter heading on phones.
8. A "Latest" button for long lists.
9. Desktop: a toolbar that fits on one line at 1366 px. The Order chips now wrap onto a second line, so the toolbar is
   101 px tall.
10. Desktop: say which side is which team.

## The fix

Layout only, from data the page already has. No change to `pbp.ts` rows, filters, the API, or the database.

- **Phone row (below `lg`):**
  - Three cells, as now: clock on the left, the play in the middle at full width, the score on the right.
  - The team chip sits inline at the start of the sentence. When the sentence wraps, it wraps under the chip.
  - The detail and the tags go on their own line under the sentence: small muted text, tags after the detail.
  - The score cell shows the score and "+2" on scoring rows only. Other rows have no right-hand cell content, so the
    sentence takes the width.
  - A shot with an assist becomes two lines plus the detail line, not five.
  - From `lg` a row looks and lines up as now (home plays end at the centre column, away plays start after it). The
    detail stays beside the sentence there.
- **Phone toolbar (below `lg`):**
  - Row 1: "Play-by-play", the count, "of N" when filtered, and the pending "+N".
  - Row 2: three native dropdowns side by side: Quarter (All, Q1…), Show (All, Key moments…), Team (Both, PAR, CZV).
    Each has a visible label or an accessible name, and the same values as the chips.
  - Row 3: the search box at full width, then one order button. The button reads "↓ Newest" or "↑ Oldest", has an
    accessible name saying what it does, and flips the order.
  - Target height: at most 140 px at 390 px and at 320 px, with no sideways scroll. Built at 137 px; the planned
    110 px would need the title, search, or order button to share a row with the dropdowns, which cuts their text at
    320 px.
  - The dropdowns use a small arrow of their own and, under 24 rem, smaller text, so "Full game", "Key moments", and
    "Both" fit at 320 px. Quarter and Team take their content's width; Show takes the rest.
  - From 640 px (`sm`) to `lg` the dropdowns keep their content's width beside the title and the search fills the next
    line (105 px at 768 px).
  - The toolbar stays where it is on phones (not sticky), so the list gets the screen.
- **Desktop toolbar (from `lg`):**
  - Keeps the Period, Show, and Team chips and the search box.
  - The two Order chips become the same single order button, so the toolbar is one line at 1366 px.
  - It stays sticky as now.
- **Sticky quarter heading on phones:** below `lg` the heading sticks under the site header. The header is 65 px tall
  at every width measured (the old 57 px constant left the desktop toolbar 8 px under it), so use its measured
  height, not a constant. From `lg` it sticks under the toolbar as now.
- **Team codes at the edges (from `lg`):** the quarter heading puts the home code at its left edge and the away code at
  its right, over their columns. The quarter's points, who won it, and "Score after" stay readable on one line. Phones
  keep the current heading text.
- **"Latest" button:**
  - A small floating button, bottom-right, appears once the reader has scrolled about 1.5 screens away from the newest
    play.
  - With newest first it scrolls to the top of the list; with oldest first, to its last row.
  - It hides again near the newest play, and when the tab isn't shown.
  - From far down it jumps to a screen short of the newest play, then scrolls smoothly the rest (smooth scrolling
    over 18,000 px took about 4 s). Reduced motion jumps.
  - It is a real `<button>` with an accessible name ("Back to the latest play"), at least 40 px, and keeps clear of the
    page edge on phones.
- **Must not break:**
  - The filters and how they combine.
  - The count and "of N".
  - Fresh rows sliding in.
  - Key moments rows.
  - The filter reset when another game opens.
  - Dashboard "Key plays" opening this tab.
  - Desktop row alignment and the sticky desktop toolbar and heading.
  - No sideways page scroll at 320 px.

## Build steps

- [x] **1. Phone row.** In `PbpRow.tsx`, below `lg`: the chip is inline in the sentence, the detail and tags are on a
      line under it, and the right-hand cell holds the score on scoring rows only. `lg` layout unchanged.
      **Done when:** at 390 px no row in game 66 is taller than 84 px (built: 80 px at most, a basket with its assist
      and two tags; most rows are two lines). The
      detail starts under the sentence's left edge. At 1366 px rows measure as before.
- [x] **2. Toolbar.** In `PlayByPlayTab.tsx`: phone dropdowns (Quarter, Show, Team) and a search row with the single
      order button; desktop keeps the chips with the single order button.
      **Done when:** the toolbar is at most 140 px tall at 390 px and 320 px, with no sideways scroll; at 1366 px
      it is one line (about 56 px); every choice still filters as before.
- [x] **3. Sticky heading and team edges.** The quarter heading sticks under the measured site header below `lg`. From
      `lg` it shows the team codes at its edges.
      **Done when:** at 390 px, scrolled mid-list, a quarter heading's top equals the header's bottom; at 1366 px the
      heading starts with the home code and ends with the away code.
- [x] **4. Latest button.**
      **Done when:** it is hidden at the top. After scrolling 1.5 screens it appears, and clicking it brings the newest
      play into view (top with newest first, end with oldest first). It hides again afterwards.
- [x] **5. Tests.** Update the Play-by-play browser test in `tests/browser.test.ts` for the new row, toolbar (dropdowns,
      order button), sticky phone heading, team edges, and the Latest button. Update the playback test's order check.
      **Done when:** `node --import tsx --test tests/browser.test.ts` passes after `npm run build`, along with
      `npm run typecheck` and `npm run lint`.

Added after the user's review of steps 1–5 ("there just isn't enough space"), at their request:

- [x] **6. Team chip under the time (below `lg`).** The chip moves from the start of the sentence to the clock cell,
      under the time, so every sentence starts at the same left edge with the full width. A trial on game 66 at 390 px
      changed the list's height by about 1% (17,664 to 17,876 px): rows without a detail line grow to two lines, and
      more sentences fit on one.
      **Done when:** at 390 px each team row's chip sits under its time in the left column. The sentence's left edge is
      the same on every row. Rows stay at most 84 px.
- [x] **7. Filters button (below `lg`).**
      - The toolbar closes to one line: the title and count on the left, a "Filters" button on the right. The button
        shows a count of the filters that differ from the defaults (quarter, Show, team, search), e.g. "Filters 2".
      - Tapping it opens the dropdowns, search, and order button under that line; tapping again closes them.
      - It is a real button with `aria-expanded` and `aria-controls`, at least 40 px. From `lg` the toolbar is as built
        in step 2.
      **Done when:** the closed toolbar is at most 60 px tall at 390 px and 320 px, and opening it shows the same
      dropdowns, search, and order button, which still filter.
      Built: 57 px closed at 390 px and 320 px (under 24 rem the title is a size smaller and the gaps narrower, so
      "89 of 403" and "Filters 1" share the line); 153 px open.
- [x] **8. Key moments by default.**
      - The Show choice starts on "Key moments" (`NO_PBP_FILTER`), on every width. It is also what another game resets to.
      - "of 403" still shows, since the list is not every play, and the Filters count treats Key moments as the default,
        not as a filter.
      - Choosing "All" shows every play as before.
      **Done when:** opening the tab at Final state shows the key moments with "N of 403". "All" gives 403 rows. Another
      game returns to Key moments.
      Since "of 403" now always shows, the desktop toolbar was 15 px too wide for one line at 1366 px. From `lg` its
      gaps are 12 px and the search box 9 rem, which keeps it one line (57 px).
- [x] **9. Tests.** Update the browser tests that assumed "All" by default and the phone toolbar: the Play-by-play test
      and any other that reads the tab's rows.
      **Done when:** the related browser tests pass after `npm run build`, along with `npm run typecheck` and
      `npm run lint`.

## Verify

After steps 6–9: at 390 px and 320 px the tab opens on key moments under a one-line toolbar; Filters opens the
dropdowns, search, and order button; team chips sit under the times. At 1366 px the toolbar is one line with Key moments
pressed.

- `npm run dev`, Final state, the Play-by-play tab:
  - At 390 px and 320 px: rows read as two short lines, the toolbar fits in about 110 px, and the quarter heading
    sticks under the header.
  - The dropdowns and the order button filter and flip the list.
  - Scroll down: "Latest" appears and returns to the newest play.
- At 1366 px: the toolbar is one line, and the heading has PAR at the left edge and CZV at the right. Rows look as
  before.
- `npm run build`, then `node --import tsx --test tests/browser.test.ts`, `npm run typecheck`, `npm run lint`.


<!-- blueprint:completion {"schemaVersion":2,"specBytes":10518,"specSha256":"58bb29ce634ad2a68fa636f90711289f5e37a79fb5ea8cbd5fb25c49e6615b8e","branch":"refs/heads/fix/play-by-play-polish","head":"fcdef5fe090f023d33ffcfcd71ef4696e42eb57b","baseRef":"refs/heads/main","baseCommit":"fcdef5fe090f023d33ffcfcd71ef4696e42eb57b","sourceTree":"ac491a2255c52d267fa3b1e48b7ebb2d7c868306","landing":"local-merge","absentOptional":[]} -->
