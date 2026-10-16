# Feature: Readable events

**From build-plan:** feature 14
**Build attempt:** 1
**Branch:** feature/readable-events
**Status:** verified

## Goal

Every play-by-play row says clearly what happened and for which team. Today a row shows a raw description such as `Missed Two Pointer (1/3 -  4 pt)` under an uppercase `SATORANSKY, TOMAS`, Overview hides the team, and substitutions come as separate `In`/`Out` rows. After this feature every row carries the team, uses plain wording, shows names like `T. Satoransky`, and turns each substitution into one row.

## In scope

- **Pure event wording** (`src/lib/events.ts`):
  - **`playerName(raw)`:**
    - `"SATORANSKY, TOMAS"` becomes `"T. Satoransky"`, using the initial of the first given name.
    - The surname is title-cased per word, also across `-` and `'` (`O'NEAL` becomes `O'Neal`, `SMITH-JONES` becomes `Smith-Jones`).
    - A name without a comma is title-cased whole.
    - An empty name gives `""`.
  - **`describe(play)`** returns `{ title, detail }` for each of the 31 codes in [docs/data-inventory.md](../../docs/data-inventory.md). See the wording table under Data / contracts.
    - The player-specific counters in `PLAYINFO` are parsed. The shot pattern `(a/b - n pt)` becomes `a/b 2PT · n pts`, and the event pattern `(n)` becomes an ordinal (`2nd`).
    - A play with a team but no player (for example a team rebound) gets `(team)`.
    - **Unknown codes** fall back to the recorded `PLAYINFO` text unchanged, with the code shown. Nothing is hidden.
  - **`eventRows(plays)`** turns plays, in order, into rows. A substitution is each maximal run of consecutive `IN`/`OUT` plays with the same team, period and clock. It becomes one row:
    - For one in and one out: `title: "Substitution"`, `detail: "D. Dotson in for B. Ugurlu"`.
    - Otherwise: `In: …` and `Out: …` lists.

      Upstream doesn't say who replaced whom in a multi-player change, so those aren't paired one-to-one.
    - The row's `id` is its first play's id. It is fresh if any of its plays is fresh, which keeps it working with the feature 13 reveal.
- **Team on every event:**
  - `EventRow` shows the team code as a chip in the side's color (home `primary`, away `secondary`) in both Play-by-play and Overview's Latest possessions.
  - The chip's `title` is the team's full name from Header.
  - Events with no team (period start and end, end of game, TV timeout) show no chip and read as game events.
- **Display:** the title is bold, followed by the detail with the player name. The score column is unchanged. Text renders through React only, never as HTML.
- **Filters and counts:** Play-by-play's count shows rows. "Scoring only" keeps rows with a score, so it excludes substitutions. The period filter works as now.

## Out of scope

- A key-moments view, clock and status states, or special styling for timeouts (feature 15).
- Box score names. They keep their current format.
- Changes to adapters, the normalized `Play` model, the server, or delivery.
- Pairing multi-player substitutions one-to-one.
- Translations; the UI is English only.

## Build loop

`workflow.stepReview` is `feature` and `workflow.checkpointCommits` is `disabled`:

- Build all steps and run each step's focused check.
- Run `npm run build` and `npm test` once at the end.
- Present one review packet.

`/complete` makes the commit.

## Build steps

- [x] **1. Wording and grouping logic.**
  - Write `src/lib/events.ts` with `playerName`, `describe` and `eventRows`.
  - **Done when** `tests/events.test.ts` passes for each of these cases:
    - each of the 31 inventory codes gets its specified title;
    - shot detail parses for 2-pointers, 3-pointers and free throws;
    - an ordinal works for 1st, 2nd, 3rd, 11th and 22nd;
    - a team rebound reads `(team)`;
    - an unknown code falls back to its `PLAYINFO`;
    - the name cases (comma, no comma, hyphen, apostrophe, empty) all format correctly;
    - substitutions group 1-for-1 (`in for`) and 3-for-3 (lists), but not across a different team, clock or period;
    - every play in the bundled game 48 gets a non-fallback title.
- [x] **2. Render.**
  - `EventRow` renders an event row: the team chip with its full-name title, the title, the detail and the score.
  - Wire `eventRows` into `PlayByPlayTab` (after the period and scoring filters) and `OverviewTab` (the last 6 rows).
  - **Done when:**
    - `npm run typecheck` passes;
    - the existing browser tests pass;
    - the playback browser test also finds, at Final state, a Play-by-play row reading `Substitution` and Latest possessions rows with team chips, and no `In`/`Out` text rows.
- [x] **3. Docs and final checks.**
  - Add a README note on event wording.
  - **Done when** `npm run build` and the full `npm test` pass.

## Files / areas

- `src/lib/events.ts` (new), `tests/events.test.ts` (new).
- `src/components/events.tsx`, `src/components/PlayByPlayTab.tsx`, `src/components/OverviewTab.tsx`.
- `tests/browser.test.ts`, `README.md`.

## Data / contracts

```ts
type EventRowData = {
  id: string;                // first play's id
  plays: Play[];             // one play, or every play of a substitution group
  period: string; clock: string; team: string;   // team code; "" for game events
  title: string; detail: string;                 // detail includes the formatted player name
  score: [number, number] | null;
};
playerName(raw: string): string
describe(play: Play): { title: string; detail: string }
eventRows(plays: Play[]): EventRowData[]
```

Wording (title, then detail) for the codes in the inventory:

| Code | Title | Detail |
|---|---|---|
| `2FGM` / `2FGA` | Two-pointer made / missed | player · `a/b 2PT · n pts` |
| `3FGM` / `3FGA` | Three-pointer made / missed | player · `a/b 3PT · n pts` |
| `FTM` / `FTA` | Free throw made / missed | player · `a/b FT · n pts` |
| `D` / `O` | Defensive / Offensive rebound | player · ordinal, or `(team)` |
| `AS` `ST` `TO` | Assist / Steal / Turnover | player · ordinal |
| `FV` / `AG` | Block / Shot blocked | player · ordinal |
| `CM` / `RV` / `OF` | Foul / Foul drawn / Offensive foul | player · ordinal |
| `CMT1` / `CMT2` | Technical foul / Second technical foul | player · ordinal |
| `B` / `C` | Bench technical / Coach technical | player or `(team)` · ordinal |
| `CMU_DI` / `CMU_FL` | Disruptive foul / Flagrant foul | player · ordinal |
| `IN` / `OUT` | Substitution (grouped) | `X in for Y`, or `In: … · Out: …` |
| `TOUT` / `TOUT_TV` | Timeout / TV timeout | team timeout ordinal / — |
| `CCH` | Coach's challenge | ordinal |
| `JB` | Jump ball | — |
| `BP` / `EP` / `EG` | Start of {period} / End of {period} / End of game | — |
| unknown | the `PLAYINFO` text as recorded | `code` |

The ordinal is the counter the feed puts in `PLAYINFO`, such as `Foul (2)`. The feed doesn't define what it counts, so the detail shows it plainly as `2nd`, without claiming more.

## Testing

- Observed on 2026-10-16: `npm run build` passed and `npm test` passed 57/57 on this code (feature 13).
- The new `tests/events.test.ts` covers wording, names and grouping, including every play of the bundled game. The browser test checks the rendered rows in Chrome.
- The name format was chosen by the user: `T. Satoransky`. Known limitation: title-casing gives `Mccollum`, not `McCollum`.

## Notes for the AI

- Base the wording on the recorded `PLAYINFO` patterns in the inventory, and don't invent meanings for counters.
- Keep `events.ts` pure, with no React. Components export components only (React fast refresh).
- Match the Prettier style in `src/` and use the existing Tailwind tokens.


<!-- blueprint:completion {"schemaVersion":2,"specBytes":7640,"specSha256":"357a06211af55d3d3827188faa32e1a48e2f6a0a661d41486b8d17477df693cf","branch":"refs/heads/feature/readable-events","head":"3552f8e1b2de673b97de56736c7693b4450fb088","baseRef":"refs/heads/main","baseCommit":"3552f8e1b2de673b97de56736c7693b4450fb088","sourceTree":"a3f59d5f16243fc11c79308928fc2b3c84e707e1","landing":"local-merge","absentOptional":[]} -->
