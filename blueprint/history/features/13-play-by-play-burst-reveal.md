# Feature: Play-by-play burst reveal

**From build-plan:** feature 13
**Build attempt:** 1
**Branch:** feature/play-by-play-burst-reveal
**Status:** verified

## Goal

When several new plays arrive in one update (the feed often delivers 2–10 at once), viewers must not miss any. New plays appear one at a time, oldest first, with each new row highlighted for a few seconds, in Play-by-play and in Overview's "Latest possessions". The behaviour is the same in live, `--replay`, and finished-game playback, so it can be tested on recordings.

## In scope

- **Pure reveal logic** (`src/lib/reveal.ts`), independent of React and of the clock (the time is passed in):
  - **First state, or a different game key:** everything is shown at once, with nothing highlighted.
  - **One or more new plays** (ids not shown or queued before):
    - The oldest is revealed immediately.
    - The rest are queued in play order and revealed one at a time. The gap is `min(800 ms, 6000 ms / queued count)`, set whenever plays are queued, so the whole queue finishes within 6 s. (Recomputing it at each step from the remaining queue would let a 15-play burst take about 9.5 s.)
  - **More than 20 new plays in one update:** all are shown at once, without highlighting. This covers joining or reconnecting after a gap and seeking forward.
  - **A play that disappears upstream** (a correction, or seeking backwards) is removed at once, from the visible list and from the queue.
  - **A play whose content changes but whose id stays** shows the new content right away.
  - **Highlighting:** a revealed play is "fresh" for 5 s.
- **Hook** `useRevealedPlays(game)` in `src/reveal.ts`:
  - It feeds the reveal logic from `game.data.playbyplay.plays` and runs one timer for the next step.
  - It returns:
    - `plays`: revealed plays only, in their original order;
    - `fresh`: the set of play ids that are still highlighted;
    - `pending`: the number of plays still queued.
  - `App` calls it once and passes the results to `OverviewTab` and `PlayByPlayTab`, so both show the same plays.
- **UI:**
  - `EventRow` takes `fresh` and renders `data-fresh="true"` with a highlight: a primary-tinted background and a left accent that fade back when the 5 s end.
  - New rows slide in. With `prefers-reduced-motion`, there's no slide, only the highlight.
  - The Play-by-play header shows a "+N" badge (`data-testid="pbp-pending"`) while plays are queued.
  - A visually hidden `aria-live="polite"` status announces "N new events" once per burst.
  - The period and scoring filters apply to the revealed plays.
- Only play-by-play rows are delayed. The scoreboard, box score and charts keep updating instantly.

## Out of scope

- Team names on every event, paired substitutions, and clearer wording (feature 14).
- A key-moments view and game-clock states (feature 15).
- Any server or delivery change. Reveal is presentation only, in the browser.
- Delaying the scoreboard to match the revealed plays.
- Sound or notifications.

## Build loop

`workflow.stepReview` is `feature` and `workflow.checkpointCommits` is `disabled`:

- Build all steps and run each step's focused check.
- Run `npm run build` and `npm test` once at the end.
- Present one review packet.

`/complete` makes the commit.

## Build steps

- [x] **1. Reveal logic.**
  - Write `src/lib/reveal.ts` with `reconcile(state, key, plays, now)`, `step(state, plays, now)` and `view(state, plays, now)`, following the rules in In scope.
  - **Done when** `tests/reveal.test.ts` passes for each of these cases:
    - first state shown instantly;
    - one new play appears immediately;
    - 5 new plays are revealed at 0, 800, 1600, 2400 and 3200 ms;
    - 15 new plays finish within 6 s;
    - 21 new plays are shown instantly with no highlight;
    - a removed play leaves both the queue and the view;
    - a changed play's content updates in place;
    - a key change resets;
    - fresh expires after 5 s;
    - `pending` counts down.
- [x] **2. Hook and UI.**
  - Write `useRevealedPlays` in `src/reveal.ts` and wire it in `App`.
  - Make `OverviewTab` and `PlayByPlayTab` take the revealed `plays` and `fresh`.
  - Add the `EventRow` highlight and slide (the CSS goes in the `index.css` components layer, with a `prefers-reduced-motion` override), the "+N" badge, and the live status.
  - **Done when:**
    - `npm run typecheck` passes;
    - the existing browser tests pass;
    - the playback browser test also shows that, after Play, at least one row gets `data-fresh="true"` and later loses it, with no exceptions or console errors.
- [x] **3. Docs and final checks.**
  - Add a README note on burst reveal.
  - **Done when** `npm run build` and the full `npm test` pass.

## Files / areas

- `src/lib/reveal.ts` (new), `src/reveal.ts` (new).
- `src/App.tsx`, `src/components/PlayByPlayTab.tsx`, `src/components/OverviewTab.tsx`, `src/components/events.tsx`, `src/index.css`.
- `tests/reveal.test.ts` (new), `tests/browser.test.ts`.
- `README.md`. It has an uncommitted line-51 edit of yours (`--port 3001`). The feature leaves that line alone and doesn't commit it unless you say so.

## Data / contracts

```ts
type RevealState = { key: string; shown: string[]; queue: string[]; freshAt: Record<string, number>; lastAt: number; gap: number; burst: number };
reconcile(state: RevealState | null, key: string, plays: Play[], now: number): RevealState
step(state: RevealState, now: number): RevealState                         // reveals the next queued play when due
view(state: RevealState | null, key: string, plays: Play[], now: number): { plays: Play[]; fresh: Set<string>; pending: number; burst: number; nextAt: number | null }
```

The constants are exported for the tests: `STEP_MS = 800`, `BURST_MS = 6000`, `INSTANT_OVER = 20`, `FRESH_MS = 5000`.

Plays are identified by the existing `Play.id`, which is `<period>:<number>`.

## Testing

- Observed on 2026-10-16: `npm run build` passed and `npm test` passed 50/50 on this code (feature 11). The commit since then changed only the generated report.
- The new `tests/reveal.test.ts` covers the timing logic with explicit times, no real timers. The playback browser test checks the real highlight in Chrome.
- The pace was chosen by the user: 0.8 s per play, a burst within 6 s, highlight for 5 s, everywhere.

## Notes for the AI

- Keep the reveal logic pure and time-injected. The hook owns the one `setTimeout` and must clear it on unmount and on game change. React StrictMode runs effects twice in dev.
- Don't touch play data, filters, or the counts in other panels. Only the visible subset of play rows changes.
- Match the Prettier style in `src/` and use the existing Tailwind tokens: `primary`, `base-*`.


<!-- blueprint:completion {"schemaVersion":2,"specBytes":6728,"specSha256":"f916bb4fa3becb4dd27bc15ae62e782309f6fae5817e7889e3f2ceb7b92c7e8d","branch":"refs/heads/feature/play-by-play-burst-reveal","head":"29cd9b58e78d342aee409b1cfb71f379d137c331","baseRef":"refs/heads/main","baseCommit":"29cd9b58e78d342aee409b1cfb71f379d137c331","sourceTree":"bbf7f65f0766bdd5b9be0c131d93a485b8f078d0","landing":"local-merge","absentOptional":[]} -->
