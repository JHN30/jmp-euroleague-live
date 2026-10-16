# Feature: Key moments and game clock

**From build-plan:** feature 15
**Build attempt:** 1
**Branch:** feature/key-moments-and-game-clock
**Status:** verified

## Goal

A viewer can tell at a glance what is happening in the game right now, and can follow only the moments that matter. Today the scoreboard shows the reported period and clock (`Q2 · 00:00`) and a coarse phase, so a timeout, a TV timeout, the end of a quarter, halftime and the final all look the same. After this feature the scoreboard names the current game state from the play-by-play, and Overview and Play-by-play can show key moments only.

## In scope

- **Pure derivation** in a new `src/lib/moments.ts`, with no React and no I/O, both functions taking the already revealed `Play[]`:
  - **`gameStatus(phase, header, plays)`** returns `{ label, tone } | null`, the one status chip for the scoreboard. `tone` is `"live" | "pause" | "end"`.
    - `phase` `waiting` or `pregame`, or no header: `null`. The existing phase badge already covers them.
    - `phase` `final`: `{ label: "Final", tone: "end" }`.
    - Otherwise it follows the **last play** in the list:
      - `TOUT` gives `Timeout · <team code>`. `TOUT_TV` gives `TV timeout`. `CCH` gives `Coach's challenge · <team code>`. These stay until the next play arrives, because the feed records no event for the stoppage ending. Tone `pause`.
      - `EP` for `Q2` gives `Halftime`. `EP` for any other period gives `End of <period>`. `EG` gives `End of game`. Tone `pause`, except `EG` which is `end`.
      - `BP` or any other code gives `Play on`, tone `live`, when `phase` is `in-progress`.
    - `phase` `finalizing` with no ending code yet gives `Finalizing`, tone `end`.
    - Overtime periods (`OT1`...) use the same rules. `End of Q4` with the score level does not claim overtime.
  - **`keyMoments(plays)`** returns `Moment[]`, in play order. A moment is `{ id, play, kind, title, detail }`. `play` is the source `Play`, `id` is that play's id, and `kind` is one of `period`, `timeout`, `challenge`, `technical`, `foulout`, `score`, `lead`. Each moment also carries `score`, the game score at that point (a scoring play's own, otherwise the latest scoring play's), which the row shows in its score column.
    - **Period boundaries:** `BP` gives `Start of <period>`, `EP` gives `End of <period>` (`Halftime` for Q2, spelled `End of Q2 · Halftime`), `EG` gives `End of game`. Wording reuses `describe()` from `src/lib/events.ts` where it already exists.
    - **Stoppages:** `TOUT`, `TOUT_TV`, `CCH`, with the team code in the detail when the play has one.
    - **Fouling out:** a `CM` or `OF` play whose counter is 5 (the feed's counter is the player's running personal-foul total, verified on game 48). Title `Fouled out`, detail the player and team.
        - **Baskets:** every `2FGM` and `3FGM`, titled by `describe()` (`Two-pointer made`) with the player and shot counter in the detail and the new score in the score column. Free throws are not key moments.
    - **Serious fouls:** `CMT1`, `CMT2`, `B`, `C`, `CMU_DI`, `CMU_FL`, using `describe()` for the title and player.
    - **Lead changes and ties,** from consecutive scoring plays (`score` not null, `[home, away]` cumulative):
      - Lead changes when the sign of `home - away` goes from positive to negative or the reverse. Title `Lead change`, detail `<team code> lead <score>`.
      - Tie when the difference becomes 0 after being nonzero. Title `Tied`, detail the score.
      - The first scoring play of the game is neither.
    - A play that is both a boundary and a scoring play cannot occur (scoring codes carry a player). A corrected or reordered play list is handled by recomputing from the whole list each time.
    - Jump ball, substitutions, ordinary fouls, shots and rebounds are **not** key moments.
- **Scoreboard status chip** (`src/components/Scoreboard.tsx`): shown beside the reported period and clock, tinted by `tone`, with a `title` of "Derived from the latest play-by-play event". The reported clock text is unchanged, never simulated or frozen by the UI. In playback and replay it follows the latest plays, like the scoreboard score. The existing phase badge stays.
- **Timing:** the status chip, the Overview panel and the Play-by-play moments filter follow the latest plays, not the gradual reveal (which releases one play per 0.8 s and made them lag behind the scoreboard score).
- **Key moments panel on Overview** (`src/components/OverviewTab.tsx`): the 6 most recent moments, newest first, rendered with the same row style as events (`EventRow`, including the team chip and the fresh highlight). Empty state: "No key moments yet."
- **Key moments filter in Play-by-play** (`src/components/PlayByPlayTab.tsx`): a "Key moments only" checkbox next to "Scoring only". When on, the list shows moments instead of events, still respecting the period filter, and the count shows moments. "Scoring only" is ignored while it is on (its checkbox is disabled) so the two never silently combine to an empty list. The state lives in `App.tsx` beside `scoring` and resets on game change like `period`.
- **Animation (added after review of the first build):**
  - Key moment rows are highlighted and slide in the moment they appear, through a new `useFreshIds` hook in `src/fresh.ts`. Their highlight no longer waits for the gradual reveal.
  - A row slides in (opening from zero height) only when it mounts fresh; a row that turns fresh later is tinted without replaying the entrance.
  - `src/reveal.ts` re-arms its timer on `now` as well as `nextAt`. A timer that fired a millisecond early used to leave highlights stuck and reveals stalled until the next update (a defect from feature 13).
- **Accessibility:** the status chip is a plain text element, not a live region, so the clock area stays quiet; the checkbox has a visible label; all text renders through React only.

## Out of scope

- Momentum, biggest lead, scoring runs, and other computed statistics beyond lead changes and ties.
- Using the Header's `TimeoutsA/B` or `FoultsA/B` counters (they are not in the normalized `Header`; changing adapters is a separate decision).
- Countdown or estimated stoppage durations, and any simulated clock.
- A new tab or page, and changes to adapters, `shared/model.ts`, the server, delivery, or recordings.
- Per-event "key" flags from upstream (none exist).
- The Overview page rebuild (feature 18).

## Build loop

`workflow.stepReview` is `feature` and `workflow.checkpointCommits` is `disabled`:

- Build all steps and run each step's focused check.
- Run `npm run build` and `npm test` once at the end.
- Present one review packet.

`/complete` makes the commit.

## Build steps

- [x] **1. Status and moment logic.**
  - Write `src/lib/moments.ts` with `gameStatus` and `keyMoments`, and `tests/moments.test.ts`.
  - **Done when** `node --import tsx --test tests/moments.test.ts` passes for:
    - each status rule above: timeout, TV timeout, challenge, `EP` Q1, `EP` Q2 as Halftime, `EP` Q4, `EG`, `BP`, `final`, `finalizing`, `waiting`, no header, empty plays, and an OT period;
    - a status that returns to `Play on` once any later play follows a timeout;
    - the moment kinds and titles for every included code, and no moment for excluded codes;
    - lead change, tie, and first-scoring-play cases, including a lead that changes twice;
    - a replay of the bundled recording `data/E2026-48.json.gz` (loaded as in `tests/events.test.ts`): at the end, status is `Final`/`End of game`-consistent, and moments include exactly the recorded count of `BP`, `EP`, `EG`, `TOUT`, `TOUT_TV`, `CCH` plays.
- [x] **2. Scoreboard status chip.**
  - Pass the revealed plays into `Scoreboard` from `App.tsx`, and render the chip from `gameStatus`.
  - **Done when** `npm run typecheck` passes and the chip shows the right label and tone in a browser test over the recording at a timeout and at the end (added in step 4); the existing scoreboard tests still pass.
- [x] **3. Key moments in Overview and Play-by-play.**
  - Add the Overview panel and the "Key moments only" filter with its state in `App.tsx`.
  - **Done when** `npm run typecheck` passes and, in the dev server over the recording, the Overview panel lists the latest 6 moments and the filter switches Play-by-play to moments with the count matching `keyMoments()`.
- [x] **4. Browser coverage.**
  - Extend `tests/browser.test.ts` (using `tests/support/browser.ts`) over the recorded game:
    - the status chip changes at a timeout and reads `Final` at the end;
    - Overview shows a Key moments panel with at most 6 rows;
    - "Key moments only" lists only moment rows, disables "Scoring only", and resets on game change.
  - **Done when** `npm run build` then `npm test` pass, with the browser tests running when Chrome or Edge is available (they skip otherwise, and the review packet says so).

## Files / areas

- New: `src/lib/moments.ts`, `tests/moments.test.ts`.
- Changed: `src/components/Scoreboard.tsx`, `src/components/OverviewTab.tsx`, `src/components/PlayByPlayTab.tsx`, `src/App.tsx`, `tests/browser.test.ts`.
- Reused, unchanged: `src/lib/events.ts` (`describe`, `playerName`), `src/components/events.tsx` (`EventRow`), `src/reveal.ts` (revealed plays), `docs/data-inventory.md` (code list).

## Data / contracts

- No change to `shared/model.ts`, the wire format, or the server. Everything is derived on the client from `GameState.phase`, `data.header`, and the revealed `data.playbyplay.plays`.
- Play codes come from `docs/data-inventory.md`. The feed has no code for a stoppage ending, so a stoppage status ends only when the next play arrives; it can therefore outlast the real stoppage briefly. This is stated in the chip's `title`.
- `Play.score` is `[home, away]`, cumulative, present only on scoring plays.
- Moments reuse `Play.id` as their id, so the Feature 13 fresh highlight works unchanged. A moment row's `EventRowData` is built by wrapping the play's `describe()` output with the moment's title and detail.

## Testing

- Unit: `tests/moments.test.ts` as in step 1, run by `npm test`.
- Browser: step 4, via `node --import tsx --test tests/browser.test.ts`; skipped without Chrome, Edge or Chromium. No live-game evidence is claimed. Live behavior for a real timeout is confirmed only when a live game is run.
- `npm run build` (typecheck plus Vite build) must pass. There is no Verify command or lint.

## Notes for the AI

- Keep `moments.ts` free of React so tests import it directly, as `events.ts` does.
- Wording follows the style of `src/lib/events.ts`. Do not duplicate its code table; call `describe()`.
- Display the reported clock exactly as before. The chip only adds a label.
- Key moments are code-based moments, fouling out, made field goals, lead changes and ties; substitutions, assists, rebounds and ordinary plays stay out.
- Browser coverage reads Final and the filter, and checks that fresh moments are the newest rows. A mid-game timeout label is covered by unit tests only, because playback cannot seek to a chosen timeout.
- Use the existing Tailwind v4 tokens and the `focusRing` and `selectClass` helpers; no daisyUI.
- Stay on the branch in this spec. Do not edit the build plan or other features' archives.


<!-- blueprint:completion {"schemaVersion":2,"specBytes":11377,"specSha256":"8148ee4c0aaa87bcd46de7ec7e81d2e7488e0f80f341cfedfeb156ba5d1ccb50","branch":"refs/heads/feature/key-moments-and-game-clock","head":"70c2c2aeaa8875232bd86f5144694615c76f527d","baseRef":"refs/heads/main","baseCommit":"70c2c2aeaa8875232bd86f5144694615c76f527d","sourceTree":"888e4a0db60c2ce2249cc7997dba1bb8c9361025","landing":"local-merge","absentOptional":[]} -->
