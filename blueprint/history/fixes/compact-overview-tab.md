# Fix: Compact Overview tab

**Type:** Fix
**Status:** verified
**Branch:** fix/compact-overview-tab

## The problem

The Overview tab spends far more height than its data needs. On game 66 at 1600 x 900 the tab is 1,056 px tall:

| Panel | Height | Why |
|---|---|---|
| Team stats | 1,056 px | 14 rows, each with a label line, a detail line, and a separate bar line ([charts.tsx:81](../../src/components/charts.tsx#L81)) |
| Score by quarter | 469 px | six full-width bar rows for six pairs of numbers |
| Teams and officials | 333 px | stacked fact lists, wide gaps, a footnote |
| Game | 238 px | six facts in one column |

It also repeats itself: "Points" in Team stats and "Total" in Score by quarter restate the scoreboard, team fouls sit
in two panels with the same footnote twice, and Team stats lists what the Team comparison tab already covers.
Nothing marks which team leads a statistic.

## The fix

Display only: no server, model, or adapter changes. Target: the whole Overview tab fits one screen at 1366 x 768
(at most 744 px tall) in a finished overtime game, with every value still readable (text sizes stay within the
coding standards).

1. **Score by quarter is a table.** One row per team with a column per period and the total, and a third row with
   the running score after each period ("31-21", "52-38"). It reuses the period table logic the dashboard scoreboard
   has (`periodColumns`, `periodPlayed`, `runningScores`); a period not played yet shows a dash.
2. **One-line stat rows.** `Compare` puts value, label, and value on one line, the made/attempted detail inline
   beside its percentage, and a thinner share bar directly under the line. This is the shared row, so the Team
   comparison tab and the Game summary detail get the same compact rows.
3. **Game facts in two columns** from `sm` up: status, competition, and phase on the left; tip-off, arena, and
   attendance on the right. One column on phones, as today.
4. **Teams and officials is one tight block.** Per team: name and code, then coach and timeouts on one line.
   Referees on one line. Team fouls leave this panel (they stay in Team stats).
5. **Panel notes move behind an info mark.** `PanelTitle` shows a small focusable "i" next to the title; the note
   appears on hover and on keyboard focus, and stays in the page for screen readers with its `panel-note` test hook.
   This is the shared title, so every tab's panel notes change the same way. The team fouls footnote becomes the
   explanation on the asterisk in the same manner, shown once.
6. **Repeats removed.** No "Points" row in Team stats. The table in step 1 keeps a total column, which replaces the
   separate "Total" bar row.
7. **The leading side is marked.** Overview's stat rows carry the existing better-side dot (`betterSide`), with
   turnovers and team fouls counted as lower-is-better.
8. **Team stats keeps the headline numbers.** Field goals %, two-pointers %, three-pointers %, free throws %,
   rebounds (with "13 off, 25 def" as its detail, replacing the three rebound rows), assists, steals, blocks,
   turnovers, team fouls, and PIR: 11 rows under the existing group headings. A "Full comparison" button under them
   opens the Team comparison tab.

Out of scope, each its own later fix: the slim scoreboard above non-dashboard tabs, and compacting the other tabs
beyond what the shared row and title bring them.

Must not break: the Team comparison tab and the Game summary detail (same data, compact rows, no overflow); the
dashboard, which does not use these pieces except panel titles in detail views; live updates of the status chip and
attendance bar; phones (no horizontal page scroll at 390 px; the quarter table scrolls inside its panel if an
overtime game needs it); keyboard access to every note; existing `data-testid` hooks (`overview`, `overview-status`,
`overview-crowd`, `overview-team`, `referees`, `team-stats`, `panel-note`).

## Build steps

- [x] **Step 1 - Compact shared rows and titles.** One-line `Compare` rows and the info mark in `PanelTitle`.
      *Done when:* Team comparison and the Game summary detail show one-line rows with nothing clipped at 1366 and
      390 px wide; every panel note opens on hover and on keyboard focus and is still in the DOM; the browser tests
      that read `panel-note` pass.
- [x] **Step 2 - Quarter table and game facts.** The period table with its running-score row, and the two-column
      facts.
      *Done when:* game 66 shows Q1 to OT1 and the total for both teams, the running scores end at 85-82, a live
      game shows dashes for periods not played, and the Game panel is two columns from `sm` up.
- [x] **Step 3 - Teams, officials, and trimmed team stats.** The tight teams block, the single fouls explanation,
      the 11 headline rows with better-side dots, and the "Full comparison" button; unit test for the trimmed rows
      and the lower-is-better stats.
      *Done when:* each team shows coach and timeouts on one line, referees are on one line, Team stats has no
      Points row and one rebounds row with its off/def detail, the dot sits on the better side (the lower one for
      turnovers and fouls), and the button opens the Team comparison tab.
- [x] **Step 4 - Fit and regression pass.** Measure and adjust spacing only.
      *Done when:* the Overview tab is at most 744 px tall at 1366 x 768 on game 66's final state, fits without
      horizontal scroll at 390 px, and the Overview browser test is updated to the new structure and passes.

## Verify

- `npm run build`, then `node --import tsx --test tests/overview.test.ts tests/boxstats.test.ts
  tests/comparison.test.ts tests/browser.test.ts`. Full `npm test` once before `/complete`.
- With `npm run dev` (game 66, Final state): Overview fits one screen at 1366 x 768; hover and tab to an info mark;
  press "Full comparison"; open Team comparison and the dashboard's Summary detail and check their rows.
- Seek to Q2: the quarter table shows dashes for Q3 and later, and the status chip and attendance still update.


<!-- blueprint:completion {"schemaVersion":2,"specBytes":6051,"specSha256":"ce2aa6bef8899307f6408ab4f4287db55eed06862258ebb4eb27401d2fb4ec70","branch":"refs/heads/fix/compact-overview-tab","head":"d9d2bf42304d30cbe2cb6aed1fcefe1d7268abdf","baseRef":"refs/heads/main","baseCommit":"d9d2bf42304d30cbe2cb6aed1fcefe1d7268abdf","sourceTree":"1d8ec1ca8e40f7a8702e925d04f9297178f7bdfe","landing":"local-merge","absentOptional":[]} -->
