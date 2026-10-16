# Feature: Top performers

**From build-plan:** feature 16
**Build attempt:** 1
**Branch:** feature/top-performers
**Status:** verified

## Goal

A viewer sees at a glance who is leading the game in the statistics that matter, for both teams, without scanning two box-score tables. The box score already carries every player's points, rebounds, assists, steals, blocks and PIR; this feature derives the leaders and shows them on Overview, updating with every box-score change.

## In scope

- **Pure derivation** in a new `src/lib/performers.ts` (no React, no I/O), `topPerformers(boxscore)` taking `GameState["data"]["boxscore"]` (may be undefined) and returning one entry per category, in this order: Points, Rebounds, Assists, Steals, Blocks, PIR. Each entry is `{ key, label, teams: [Leader, Leader] }` (home, away), where `Leader` is `{ value, players: Player[] } | null`.
  - Candidates are `TeamBox.players` only, never `totals` (team totals include team rebounds).
  - The leader is the maximum value of the category within that team. All players tied at the maximum are kept, in box-score order.
  - A maximum of 0 gives `null` (nobody has a steal yet), except PIR, where 0 and negative maxima are real values and are kept.
  - Missing boxscore, or a team without players, gives `null` for that team; the function never throws.
- **Top performers panel** on Overview (`src/components/OverviewTab.tsx`, new `src/components/TopPerformers.tsx`), titled "Top performers" with the note "Team leaders from the box score":
  - One row per category with the label, then the home leader and the away leader, each as `value` and player name (ties joined with ", " and wrapped, never truncated), with the team code (`homeCode`/`awayCode` from the header, falling back to "Home"/"Away") as the column heading.
  - The larger of the two values in a row is emphasised; equal values are not.
  - `null` leaders render "—".
  - Empty state when there is no box score: "Top performers appear once the box score is available."
  - Rendered as a real table with column headers so it reads correctly for assistive technology; names are rendered through React only.
- Updates automatically with the box score in live, replay and finished-game playback, as the other Overview panels do. No new data, endpoint, socket field or server change.

## Out of scope

- A game-wide top-N ranking, per-player cards, photos, season averages, or any statistic not in the normalized `Player` (rebound split, shooting percentages, efficiency formulas of our own).
- Changes to `server/`, `shared/model.ts`, adapters, recordings or delivery.
- A link from a leader to the box-score row, or sorting of the box-score table.
- The Overview page rebuild (feature 18) and the shots and zones work (feature 17).

## Build loop

`workflow.stepReview` is `feature` and `workflow.checkpointCommits` is `disabled`:

- Build all steps and run each step's focused check.
- Run `npm run build` and `npm test` once at the end.
- Present one review packet.

`/complete` makes the commit.

## Build steps

- [x] **1. Leader logic.**
  - Write `src/lib/performers.ts` and `tests/performers.test.ts`.
  - **Done when** `node --import tsx --test tests/performers.test.ts` passes for: the category order; a single leader per team; a tie at the maximum keeping all tied players; a zero steals maximum giving `null` while a zero or negative PIR maximum is kept; team `totals` ignored; undefined boxscore and an empty players list; and the bundled recording `data/E2026-48.json.gz` (loaded as in `tests/events.test.ts`), where each category's leader values equal the maximum computed independently from the final box score.
- [x] **2. Overview panel.**
  - Add `TopPerformers.tsx` and place it in `OverviewTab.tsx`, after Team comparison.
  - **Done when** `npm run typecheck` passes and, in the dev server over the recording (`npm run dev`), Overview shows six rows with both teams' leaders, the larger value emphasised, and the empty state text before data is present; the table has column headers.
- [x] **3. Browser coverage.**
  - Extend the existing finished-game playback browser test in `tests/browser.test.ts` (it already reaches the final state of game 48) with a `data-testid="top-performers"` check.
  - **Done when** `node --import tsx --test tests/browser.test.ts` passes (or reports skipped without a browser) and asserts six rows at the end of playback, with no page exceptions.

## Files / areas

- New: `src/lib/performers.ts`, `src/components/TopPerformers.tsx`, `tests/performers.test.ts`.
- Changed: `src/components/OverviewTab.tsx`, `tests/browser.test.ts`.
- Reused: `Panel`, `PanelTitle`, `Empty` from `src/components/ui.tsx`, table classes from `src/lib/styles.ts`, `Player` and `GameState` from `shared/model.ts`.

## Data / contracts

- Input is the existing normalized `boxscore: TeamBox[2]`; `Player` fields `points`, `rebounds`, `assists`, `steals`, `blocks`, `pir` are numbers (`rebounds` is the feed's `TotalRebounds`, `blocks` is `BlocksFavour`).
- Nothing is persisted or sent; the result is derived on every render.
- Home is `boxscore[0]`, away is `boxscore[1]`, matching the box-score tab and header.

## Testing

- Logic: `tests/performers.test.ts`, run with `node --import tsx --test`.
- Browser: one added assertion in the existing finished-game playback test; skipped automatically without Chrome, Edge or Chromium. No live-game evidence is claimed.
- Visual look is not verified by tests; check it in the dev server.
- Verify command is not configured; use `npm run build` and `npm test`.

## Notes for the AI

- Follow the production look already used by the Overview panels (Tailwind v4 only, no daisyUI); functionality first.
- Match `moments.ts` for style: small pure functions with explicit types.
- Do not add team totals, abbreviations of names, or new dependencies.
- Replay and playback show the box score as it was at that time, so the panel must work from the passed `game` and not cache anything.


<!-- blueprint:completion {"schemaVersion":2,"specBytes":6002,"specSha256":"9c355a59b10047d1a2b00caf768b55ef503f67c6830678ce4b22667b45e11771","branch":"refs/heads/feature/top-performers","head":"9dc7fedf84a286c0e5dca088f102d3752fc96398","baseRef":"refs/heads/main","baseCommit":"9dc7fedf84a286c0e5dca088f102d3752fc96398","sourceTree":"2027e60e673b70682441d8fbe058cc2d1b136e02","landing":"local-merge","absentOptional":[]} -->
