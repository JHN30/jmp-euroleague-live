# Feature: Key players and key plays

**From build-plan:** feature 24b
**Build attempt:** 1
**Status:** verified
**Branch:** feature/key-players-and-key-plays

## Goal

Fill the four upper side panels of the Dashboard (home and away **Key players** and
**Key plays**, currently "Coming soon") with real content. Key players shows each team's
leader in points, rebounds, and assists. Key plays lists that team's recent baskets,
timeouts, and technical, unsportsmanlike, and disqualifying fouls, newest first.

## Design reference

- Layout sketch: [main-dashboard-layout.png](../reference/main-dashboard-layout.png).
- Look: existing tokens in `src/index.css` (`panel`, orange `primary` for home, cyan
  `secondary` for away) and the existing `EventRow` styling. No daisyUI, Tailwind v4
  utilities only.
- Each panel keeps the 24a frame: title plus team chip. The panels are about 30% of the
  column height each, so content must fit or scroll inside the panel.

## In scope

- **Key players panel** (per team), three rows: Points, Rebounds, Assists.
  - Each row: an initials avatar (a circle in the team colour, given-name initial plus
    surname initial, for example `SATORANSKY, TOMAS` gives `TS`), the player's display
    name (`T. Satoransky`, via `playerName`), the stat value large, and the stat label.
  - Leaders come from the existing `topPerformers(boxscore)`: team totals are not
    candidates, a zero value is not a leader, and ties keep all tied players. On a tie the
    row shows the first player's name plus `+N` for the others.
  - Empty states: before the box score has players, or when a stat has no leader yet, the
    row shows `—` in place of name and value. The panel never shows the "Coming soon"
    text again.
  - Updates in place when the box score changes. A leader value that changes briefly
    highlights (reduced motion: no movement).
- **Key plays panel** (per team): that team's plays of these kinds, newest first:
  - baskets: two-pointers and three-pointers made (`2FGM`, `3FGM`). Free throws are not
    baskets here.
  - timeouts: the team's own timeouts (`TOUT`). TV timeouts have no team and are not
    shown; coach's challenges are not shown.
  - technical, unsportsmanlike, and disqualifying fouls: the codes the existing
    `keyMoments` already classes as `technical` (`CMT1`, `CMT2`, `B`, `C`, `CMU_DI`,
    `CMU_FL`).
  - Plays are selected by `play.team` equal to the team's code from the header. A play
    with an empty team never lands on either side.
  - Rows render with the existing `EventRow` (period and clock, title, detail, running
    score on baskets), so wording matches Play-by-play and Overview.
  - Each panel shows the latest 12 plays, scrolling inside the panel (the panel never
    grows the grid). Newest on top.
  - Newly arrived plays flash and slide in via `useFreshIds` (all at once, as Key moments
    on Overview does). They are not queued through the play-by-play reveal, which delays
    plays by up to 0.8 s each and would trail the score header.
  - Empty state: "No key plays yet." before the first matching play.
- Key plays follow the same data as the score header (the raw play list), so the two
  update in the same render.

## Out of scope

- Shooting panel (24c), score evolution animation (24d), detail pages and click-through
  (24e). Panels do not link anywhere yet.
- Steals, blocks, PIR, or other stat categories; free throws, fouled-out (fifth foul),
  coach's challenges, and TV timeouts in Key plays.
- Real player photos (the feed has none), phone layout.
- Server, socket, or model changes. Client-only.

## Build loop

`workflow.stepReview` is `feature`: build all steps, then present one review packet.
`workflow.checkpointCommits` is `disabled`: no commits per step. `/complete` makes the
single feature commit on `feature/key-players-and-key-plays`.

## Build steps

- [x] **1. Pure logic.**
  - Add `initials(raw)` beside `playerName` in `src/lib/events.ts`: given-name initial
    plus surname initial, uppercase; a name without a comma uses first and last word;
    empty gives `""`.
  - Add `teamKeyPlays(plays, teamCode, limit)` in `src/lib/moments.ts`: runs
    `keyMoments`, keeps kinds `score`, `timeout` (only `TOUT`), and `technical` whose
    `play.team === teamCode` (empty code matches nothing), returns newest first, at most
    `limit`.
  - Add tests to `tests/events.test.ts` and `tests/moments.test.ts`.

  *Done when* `npm test` passes new cases: initials for comma, no-comma, single-word,
  empty; key plays filter by team, exclude TV timeouts, challenges, free throws, and
  empty-team plays, include all six technical codes, order newest first, and respect the
  limit.
- [x] **2. Key players panel.**
  - Add `src/components/KeyPlayers.tsx` rendering the three rows from `topPerformers`
    (keys `points`, `rebounds`, `assists`) for one side, with avatar, name, `+N` on ties,
    `—` empties, and a value highlight on change (a small hook or a keyed CSS animation;
    reuse `src/fresh.ts` if it fits).
  - In `DashboardTab`, render it in the two Key players panels in place of the
    placeholder. Add `data-testid="key-players"` per panel and `data-testid="leader-row"`
    per row.

  *Done when* `npm run typecheck` passes and, with game 48 playback in the dev server,
  both panels show three leaders each that match the Overview top-performers table, with
  nothing clipped at 1280×720 and 1920×1080 (Playwright screenshots; say which sizes
  were taken).
- [x] **3. Key plays panel.**
  - Add `src/components/KeyPlays.tsx`: scrollable list of `EventRow`s from
    `teamKeyPlays(...)` mapped through `momentRow`, empty state, `fresh` from the
    revealed set.
  - Add `data-testid="key-plays"` per panel.

  *Done when* `npm run typecheck` passes and, in game 48 playback, home plays appear only
  in the home panel and away plays only in the away panel, new ones appear on top and
  flash, the list scrolls inside the panel, and the grid height is unchanged.
- [x] **4. Browser tests.**
  - Extend `tests/browser.test.ts`: the four panels contain no "Coming soon", each Key
    players panel has three leader rows, and after playback has progressed the Key plays
    panels hold rows only for their own team code.
  - Remove the placeholder `TeamPanel` for these panels; keep it for Shooting (24c).

  *Done when* `npm run build` then `npm test` is fully green (browser tests may report
  skipped if no Chrome is found, and the review packet says so).

## Files / areas

- `src/lib/events.ts`: `initials`.
- `src/lib/moments.ts`: `teamKeyPlays`.
- `src/components/KeyPlayers.tsx` (new), `src/components/KeyPlays.tsx` (new).
- `src/components/DashboardTab.tsx`: wire panels, new props.
- `src/App.tsx`: pass revealed plays to the dashboard.
- `src/index.css`: value-change highlight only if utilities cannot do it.
- `tests/events.test.ts`, `tests/moments.test.ts`, `tests/browser.test.ts`.

## Data / contracts

- No server, socket, model, or URL changes. Reads `game.data.boxscore` (index 0 home,
  index 1 away, as `topPerformers` assumes), `game.data.header` codes, and the revealed
  plays.
- `initials(raw: string): string`; `teamKeyPlays(plays: Play[], teamCode: string,
  limit: number): Moment[]`.
- Feed text (player names, descriptions) renders only as React text nodes.

## Testing

- Unit: `node:test` cases in step 1, run with `npm test`.
- Browser: `tests/browser.test.ts` after `npm run build`.
- Visual fit and animation are shown with Playwright screenshots on recorded game 48
  playback only; live delivery is not exercised by this feature. Verify: none configured.

## Notes for the AI

- Follow `coding-standards.md` React and Styling rules: component files export only
  components, pure helpers in `src/lib/`, utilities first, text opacity at least 60%.
- Reuse `topPerformers`, `keyMoments`/`momentRow`, `EventRow`, and the reveal hook. Add no
  new dependency, state store, or config.
- Team matching uses the header team code, as `EventRow` and `chartShots` do.
- Placeholder or empty copy must not mention build steps or feature numbers.
- Wording caveat: the existing wording table titles `CMU_DI` "Disruptive foul" and
  `CMU_FL` "Flagrant foul". The brief's "disqualifying" and "unsportsmanlike" likely map to
  these codes. Check `docs/data-inventory.md` while building; if the wording is wrong,
  correct titles in `events.ts` (with its test) and tell the user in the review packet.


<!-- blueprint:completion {"schemaVersion":2,"specBytes":8615,"specSha256":"18f5ce69d6d8f186705ea5f3953230dd0e4b1435efe00b3ca8ec2b450f7fd28b","branch":"refs/heads/feature/key-players-and-key-plays","head":"999d8ae8b097d3010b2e2a3e0593b191e368a0a6","baseRef":"refs/heads/main","baseCommit":"999d8ae8b097d3010b2e2a3e0593b191e368a0a6","sourceTree":"d6d14cc299de7aba6872e291933def9fc5aae27b","landing":"local-merge","absentOptional":[]} -->
