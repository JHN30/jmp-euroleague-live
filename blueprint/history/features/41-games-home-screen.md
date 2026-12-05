# Feature: Games home screen

**From build-plan:** feature 41
**Build attempt:** 1
**Branch:** feature/games-home-screen
**Status:** verified

## Goal

The page opens on a list of every listed game, as on a scores site such as Sofascore. It replaces the games strip that
sits above the tabs today. Choosing a game opens that game's view and nothing else, and puts the game in the address.
Back returns to the list, from the browser, the phone's Back gesture, or a control on the page. A link that names a
game opens it directly. While the list shows, no event stream is open; the list is re-read every 15 s.

## In scope

- **Home screen (no `?game`).**
  - The page heading (today's day and game counts, from `pageHeading` with no game), the service alerts, and the games
    in three groups: Live, Upcoming, Finished. The order matches `gameTiles` today: live and finalizing first, then
    upcoming by start time, then finished.
  - A group with no games is left out.
  - Each game is one card and one button: both teams (crest or placeholder badge, team name), the score once the game
    is under way, the start time for upcoming games, the status (period and clock, a break, Finalizing, Final, Not
    followed live, Updates stopped), and the LIVE chip for a live game in play.
  - Names follow the scoreboard's rules: the Header names, else the schedule names, else the codes. Below 640 px the
    short name (`shortName`) shows instead of the full name, as in the scoreboard.
- **Home screen states.**
  - Loading before the first list read: "Loading games…".
  - Failed first read: the existing "Can't reach the live service. Retrying…" alert, and the list keeps retrying every
    15 s.
  - No games: today's panels, `NextGameDay` when the schedule names a next game day, else the service panel text.
  - A halt or schedule retry: the existing service alert, above the list.
- **Opening a game.**
  - A card press pushes `?game=<season>-<code>` (for example `?game=E2026-54`) onto the browser history.
  - The view shows only that game: the scoreboard, the tabs, and the footer, with no list and no strip. It opens on the
    Dashboard tab, scrolled to the top.
  - The game's event stream (live) or timeline download (playback) starts exactly as a strip click does today.
- **Back to the list.**
  - **Browser or phone Back:** a `popstate` without `?game` shows the list.
  - **On-page control:** a "Games" back control in the page header while a game is open. It has an icon and text from
    `sm`, and an icon only below `sm` with the accessible name "All games". It is at least 40 px.
    - A game opened from the list in this page session goes back with `history.back()`, so the history does not grow.
    - A game opened from a link replaces the address with the list (`history.replaceState`), so the control never
      leaves the site.
  - On return, the game's stream closes, the list shows scrolled to the top, and focus moves to the card of the game
    just left.
- **Links.**
  - `/?game=E2026-54` opens that game once the list has loaded and contains it.
  - A `?game` value that is malformed or not in the list shows the list with a polite status line: "That game isn't
    available. Choose one below." The address is replaced with `/`.
  - Other parameters and the hash are kept. The `index.html` theme script already keeps them when it strips `?theme`.
- **Game leaves the list.** When the open game leaves the server's list (`--auto` removal, restart with other games),
  the page returns to the list with the same status line and replaces the address.
- **Header connection label on the list.**
  - "Live" when the last list read answered and a game is live.
  - "No live games" when it answered and none is.
  - "Connecting…" before the first answer.
  - "Reconnecting…" after a failed read.
  - With a game open, the label is unchanged from today.
- **Playback.** `npm run dev` (playback) uses the same home screen and address. With one recording (the default game
  66) the list has one card.
- **Docs.** Update README wherever it describes the games strip, and the `AGENTS.md` Commands lines that describe what
  the page opens on.

## Out of scope

- Any backend change: no list event stream, no new route, no change to `/api/games` or the per-game stream.
- Opening a single listed game automatically (the user chose the list first, always).
- Filters, search, favourites, dates other than the server's list, or a split list-and-game desktop layout.
- Keeping the chosen tab, box score team, or play-by-play filter when moving between games: a game opens on the
  Dashboard as described.
- Fixing open finding F-10 (previous game's score shown briefly). This feature must not make it worse. Note in the final
  packet whether the new selection flow changes it. (F-08 was raised to P1 because the selection flow made a stale list
  change navigation, so step 6 repairs it here.)

## Build loop

`workflow.stepReview` is `feature`: build all steps, then present one review packet. `workflow.checkpointCommits` is
`disabled`: no step commits. `/complete` makes the one feature commit.

## Build steps

1. [x] **Selection from the address.**
   - Add pure helpers in `frontend/src/lib/` for the address: game key (`E2026:54`) to the `game` value (`E2026-54`)
     and back, splitting on the last hyphen and rejecting anything else. Add `node:test` cases for round trips,
     malformed values, and a season code containing no hyphen.
   - Change `useGameFeed` (`frontend/src/feed.ts`):
     - `key` is the game named by the address while it is listed, else empty. There is no automatic pick, so `pick` and
       its tests are removed if nothing else uses them.
     - `select(key)` pushes the address and `back()` returns as described in In scope. A `popstate` listener follows
       the address.
     - While no game is open, the list and status are re-read every 15 s, replacing the 30 s used today with no stream.
       The 30 s re-read after a server-ended stream stays.
     - A missing or unlisted game sets a `notice` the page shows once.
   - Until step 2, `App` shows the existing `GameStrip` (without a selected tile) as the list when no game is open.

   Done when:
   - `/` shows the list with no `EventSource` open, `/?game=E2026-66` in playback opens game 66, and browser Back
     returns to the list.
   - `npm run typecheck`, `npm run lint`, and the new unit tests pass.
2. [x] **Home screen and back control.**
   - Add `frontend/src/components/GamesHome.tsx` with the groups, cards, and states from In scope. Extend `GameTile`
     (`frontend/src/lib/strip.ts`) with names, short names, and crests, with unit tests in `tests/strip.test.ts`.
   - Reuse the scoreboard's crest and placeholder badge. If it is not exported, move it to `ui.tsx`, since component
     files export only components.
   - Add the header's "Games" control and the list-state connection label (`Header.tsx`, `feed.ts` `link`).
   - In `App.tsx`: the home screen when no game is open, only the game view when one is, the Dashboard tab and top
     scroll on open, and focus on the left card after Back.
   - Delete `GameStrip.tsx`.

   Done when:
   - At 320, 375, 768, and 1440 px the list has no page-level sideways scroll, cards are whole tap targets of at least
     40 px, and text wraps rather than being cut off.
   - `npm run typecheck`, `npm run lint`, and `npm run build` pass.
3. [x] **Tests and docs.**
   - In `tests/browser.test.ts`, open games through `?game=` in every test that expects a game today (about 27
     navigations to `/`). Find the key `/` used to open in each one (the old `pick`: the earliest game in progress,
     else not final, else the earliest), and keep each test's subject unchanged.
   - Rewrite the strip tests (tile order and status, switching games, phone strip box) as home-screen tests:
     - group order and card contents;
     - a card opens the game and sets the address;
     - the "Games" control and browser Back both return to the list, with focus on the left card;
     - a `?game` link opens the game directly, and the control then replaces the address;
     - an unknown or malformed `?game` shows the list with the status line;
     - no `EventSource` while the list shows, and the list re-read happens without one;
     - a game leaving the list (the existing `--auto` removal test) returns to the list;
     - the 320 px checks from step 2.
   - Update the test "an old detail-view address opens the page on the dashboard": `/#/dashboard/players` now opens the
     home screen without errors.
   - Update README and `AGENTS.md` as in In scope.

   Done when `npm run build` then `npm test` pass with no skipped browser tests on this machine.

4. [x] **Repair F-18: no duplicate list entry after the open game leaves the list.**
   - In `useGameFeed`, a game opened from the list (`history.state.fromList`) that leaves the server's list returns
     with `history.back()`, not `replaceState`. The note still shows, and the popstate that follows keeps it.
   - A game opened from a link keeps the `replaceState` path.
   - Done when the restart browser test also asserts that one Back from the list after the return leaves the page's
     list history (no second list entry), and `npm run typecheck` and that test pass.
5. [x] **Repair F-19: cover every route by which the open game leaves the list.**
   - Move the decision "show the wanted game, or return to the list with the note" into one pure helper in
     `lib/address.ts`. It is used by every list arrival (first read, re-read, the stream's `games` event, and the
     re-read after a stream error) and by the popstate handler.
   - Unit-test it for a listed game, an unlisted game, a malformed value, and an empty wish.
   - The `games`-event route cannot be produced by the mock server: in `--auto` a collected game stays listed, and the
     day window needs a clock seam. So the unit test covers the decision, and the restart browser test covers the
     end-to-end return.
   - Done when the new unit tests pass and every caller uses the helper.
6. [x] **Repair F-08 (P1): an older game list or status never replaces a newer one.**
   - Number every list and status source in `useGameFeed` when it is asked for (a read) or when it arrives (a stream
     `games` or `status` event). A response older than the last one applied is dropped before it can change the list,
     the open game, the note, or the history. This covers the first read, the 15 s re-read, the stream's events, the
     re-read after a stream error, and the re-read after a server-ended stream.
   - Unit-test the ordering helper. Add a browser test that holds the first `/api/games` answer, opens a game from the
     15 s re-read, then delivers the held empty list, and checks that the game stays open with its address.
   - Done when `npm run typecheck`, the unit test, and the browser test pass.
7. [x] **Repair F-18: Forward to a removed game leaves one list entry.**
   - The `popstate` handler leaves an unavailable entry the same way a list refresh does: `history.back()` for an entry
     pushed from the list, `replaceState` otherwise.
   - Done when the restart browser test also goes Forward to the removed game and asserts the note, the list, and no
     two adjacent list entries.
8. [x] **Repair F-20: a game opens on Dashboard at the top by every route.**
   - `App` resets the tab when the open game changes, during render, and scrolls to the top in its key effect, so
     Forward and links behave like a card press.
   - Done when the home screen browser test switches to Box score before Back, and Forward opens on Dashboard.
9. [x] **Repair F-21: every spelling of the `game` parameter is read and cleaned alike.**
   - A pure `gameInAddress(href)` in `lib/address.ts` reads the game and whether the parameter is present but malformed
     (an empty `?game=` included). `addressFor` compares decoded parameter names and keeps other entries as written.
   - Done when unit tests cover an empty value and a percent-encoded name, and the link browser test covers `?game=`.
10. [x] **Repair F-22: a card without team data names its game.**
    - With neither names nor codes, the card's status line starts with the game number (`Game 48 · …`). The card stays
      one button.
    - Done when a browser test with no schedule and a delayed feed shows `Game 48` and `Game 49` on distinct cards.
11. [x] **Repair F-23: a failed read never hides a usable list asked for earlier.**
    - Only a successful read takes a list number; the connection label follows the newest read's outcome on its own
      counter. A failed read before any list has loaded shows the retry alert. The first read and the re-read share one
      function.
    - F-24 (Forward before the first list loads) stays open for a later fix, as the user chose.
    - Done when a browser test holds the first list read, fails the 15 s re-read and status, shows the retry alert, then
      releases the first read and shows its list without the alert.

## Files / areas

- `frontend/src/feed.ts`: selection from the address, history, 15 s list re-read, notice, list-state `link`.
- `frontend/src/lib/` (new or existing small module): game key and address helpers. `lib/format.ts`: `pick` removed if
  unused. `lib/strip.ts`: tile names and crests.
- `frontend/src/components/GamesHome.tsx` (new), `Header.tsx`, `ui.tsx` (crest badge, if it moves), and
  `GameStrip.tsx` (deleted).
- `frontend/src/App.tsx`: home screen or game view, tab reset, focus and scroll.
- `tests/browser.test.ts`, `tests/strip.test.ts`, `tests/format.test.ts` (if `pick` goes), and a new or extended
  unit test for the address helpers.
- `README.md` and `AGENTS.md` (Commands).

## Data / contracts

- Address: `?game=<season>-<code>`, where season is the game key's part before `:` and code is the game number as
  listed. For example `E2026:54` becomes `E2026-54`. Parsing splits on the last `-`. A value that does not round-trip to
  a listed key is treated as not available. No other parameter is added or removed by the app.
- `history.state` marks entries pushed from the list (`{ fromList: true }`), so the back control knows whether
  `history.back()` stays on the site. The theme script's `replaceState(history.state, …)` keeps it.
- No change to `shared/model.ts`, `/api/games`, `/api/status`, or the event stream. The list uses the existing
  `GameListing` fields: header, schedule (names, short names, crests, TV codes, start), phase, mode, and collection.
- The `?game` value is read only to match a listed key. It is never rendered, put into HTML, or sent to the server as
  anything other than the matched key's existing route.

## Testing

- Unit (`npm test`, `node:test`): the address helpers; `gameTiles` names, short names, and crests; removal of the
  `pick` tests if `pick` goes.
- Browser (`tests/browser.test.ts`, run by `npm test` after `npm run build`; it skips without Chrome, Edge, or
  Chromium): the flows in step 3.
- Typecheck, lint, and build as in `AGENTS.md`. No Verify command is configured; the final gate is `npm run
  typecheck`, `npm run lint`, `npm run build`, and `npm test`.

## Notes for the AI

- Keep one `EventSource` for the open game and none on the list (coding standards, React section). Effects must
  subscribe and unsubscribe symmetrically under StrictMode. That includes the `popstate` listener and the 15 s timer.
- The page never reloads to change games. The logo link (`href="/"`) may stay a full load of the list.
- Selecting by `data-testid` or role only in tests. Keep the `game-tile` test id on cards, with `data-key`, so the
  rewritten tests stay readable.
- Readable text at 60 % opacity or more. Mobile first with base, `sm`, and `lg` layouts. Use theme token utilities.
  No new dependency.
- The pinned score bar (the previous fix) and dashboard behaviour must be unchanged once a game is open.


<!-- blueprint:completion {"schemaVersion":2,"specBytes":15948,"specSha256":"bd52e87d68c5f209e9c96cf31f496b0d7a8c4f132b022a435c2291bac15404f5","branch":"refs/heads/feature/games-home-screen","head":"a8b910b420b7ffe4713f66c7f515c4b5ae425e8d","baseRef":"refs/heads/main","baseCommit":"a8b910b420b7ffe4713f66c7f515c4b5ae425e8d","sourceTree":"d42eca4489f5bb503182f17088eb4aec859eb341","landing":"local-merge","absentOptional":[]} -->

## Findings

### 41/F-08 [P1] closed - An older game list can close the current game and rewrite its address

**File:** frontend/src/feed.ts:122, frontend/src/feed.ts:141
**Found:** 2026-12-03 by /audit (scope: full, lens: quality)
**Why it matters:** A slow initial list request can finish after the first 15-second refresh shows a newer list. If a visitor opened a game from that list and the initial response omits it, the initial response still calls `follow`, which closes the game, sets the unavailable notice, and changes browser history. A later fresh response cannot restore the selection because `follow` cleared it. An ended-stream refresh can also still overwrite a newer stream list or status.
**Suggested fix:** Discard superseded list and status responses across first reads, refreshes, and stream updates before they can change the view or history. Test delivering an older list after a newer one and selecting a game between the responses.
**Resolution:** Reproduced on 2026-12-04 in Chrome with playback game 66. The 15-second refresh listed game 66, the card opened it, and delivering the held initial empty response returned to the list with the unavailable notice. Raised from P2 because the stale list now changes navigation. Fixed on 2026-12-04: `useGameFeed` numbers every list and status source when asked (first read, 15 s re-read, re-read after a stream error or a server-ended stream) or as it arrives (stream `games` and `status` events), through `newestOnly` in `lib/latest.ts`. An answer older than the last one applied is dropped before it can change the list, the open game, the note, or the history. Unit test for the ordering; a new browser test holds the first list reads, opens game 66 from the 15 s re-read, releases them as an empty list, and checks the game, address, and history are unchanged. It fails with the old first-read path. Re-reviewed on 2026-12-04. The Chrome regression test held the initial empty list until after a newer refresh opened game 66. The game and its history remained intact. Kept fixed pending re-review because the ordering change introduced the failed-refresh regression in F-23. Re-reviewed after the F-23 repair on 2026-12-04. Chrome confirmed that a stale empty list leaves game 66 and its address intact after a newer successful refresh. Failed reads now use a separate counter, and the F-23 regression test passed.

### 41/F-18 [P3] closed - Forward to a removed game duplicates the list entry

**File:** frontend/src/feed.ts:106
**Found:** 2026-12-04 by /audit (scope: current; lens: quality)
**Why it matters:** The automatic return after a game disappears now goes Back to the original list. Its game entry remains reachable through Forward. The `popstate` handler replaces that unavailable entry with the list, putting two identical list entries next to each other. The next Back stays on the list.
**Suggested fix:** Use the same history handling for an unavailable entry found by `popstate` as for one found by a list refresh. Extend the restart browser test to exercise Forward to the removed game.
**Resolution:** Re-examined on 2026-12-04. The restart browser test passed for the initial return. In a separate Chrome run, Forward to an unavailable entry produced two adjacent entries with the same list address. Fixed on 2026-12-04: `follow` and the `popstate` handler leave an unavailable entry through one `leaveUnavailable` (`history.back()` for an entry pushed from the list, `replaceState` otherwise). The restart browser test now goes Forward to the removed game and checks the note and an unchanged navigation history. Re-reviewed on 2026-12-04. The restart test confirmed that Forward to the removed game returns to the original list entry without rewriting navigation history.

### 41/F-19 [P3] closed - No browser test covers the open game leaving the list through the stream's game list

**File:** tests/browser.test.ts:478
**Found:** 2026-12-04 by /audit (scope: current; lens: tests)
**Why it matters:** The spec names `--auto` removal while a game is open as a tested path. The browser tests cover the restart case only, where the stream answers 404 and `onError` re-reads the list. The `games` event path (`onGames` → `follow`) that `--auto` uses has no browser test. Both paths share `follow()`, so the risk is low, but the spec's test claim is not met as written.
**Suggested fix:** Add a browser test with a mock `--auto` schedule that removes the open game while its stream is open. Assert the list, the note, and the cleaned address. Alternatively, record in the spec that the restart test stands in for it.
**Resolution:** Re-reviewed on 2026-12-04. Both list delivery paths call `follow` and its shared `resolveGame` decision. The four address unit tests and the amended spec's restart browser test passed. The server closes a removed game's stream before broadcasting the updated list, which supports testing the disconnect and re-read path end to end.

### 41/F-20 [P2] closed - Forward reopens a game on the previously selected tab

**File:** frontend/src/App.tsx:43
**Found:** 2026-12-04 by /audit (scope: current; lens: quality and tests)
**Why it matters:** Open a card, switch to Box score, go Back, then go Forward. The address reopens the game through `popstate`, which bypasses the card handler that resets the tab and scroll position. The prior tab persists in App. The spec says an opened game starts on Dashboard.
**Suggested fix:** Reset the tab and scroll when a game opens by any navigation path. Extend the Forward browser test to switch tabs before going Back.
**Resolution:** Reproduced in Chrome on 2026-12-04. Forward reopened playback game 66 with Box score selected. Fixed on 2026-12-04: `App` resets the tab to Dashboard while rendering whenever the open game changes, and its key effect scrolls to the top for every open, so cards, links, and Forward behave alike. The home screen browser test switches to Box score before Back and checks Forward opens on Dashboard at the top; it fails without the reset. Re-reviewed on 2026-12-04. The Chrome home-screen test switched to Box score before Back, then confirmed Dashboard and the top of the page on Forward.

### 41/F-21 [P2] closed - Some malformed game parameters remain in the address

**File:** frontend/src/feed.ts:65, frontend/src/lib/address.ts:24
**Found:** 2026-12-04 by /audit (scope: current; lens: quality and tests)
**Why it matters:** `?game=` leaves the list visible without the unavailable notice because the code treats an empty value as absent. URLSearchParams recognizes a percent-encoded spelling of the parameter name, but the address helper compares the raw spelling. A malformed link with that spelling stays malformed after cleanup and can take precedence over the next game selection on reload.
**Suggested fix:** Distinguish an absent parameter from an empty value and compare decoded parameter names during cleanup while preserving the original spelling of other query entries. Add tests for an empty value and a percent-encoded name.
**Resolution:** Reproduced in Chrome on 2026-12-04. The empty parameter produced no notice. The encoded parameter produced the notice but remained in the address. Fixed on 2026-12-04: `gameInAddress` in `lib/address.ts` reads the parameter as the browser decodes it and marks one present without a valid game (an empty `?game=` included) as malformed. `addressFor` compares decoded names, keeping other entries as written. Unit tests cover an empty value, a bare name, and `%67ame`; the link browser test covers `?game=` and `?%67ame=nonsense`. Re-reviewed on 2026-12-04. The address unit tests and Chrome link test passed for empty and percent-encoded game parameters and query preservation.

### 41/F-22 [P2] closed - Cards for games without team data look identical

**File:** frontend/src/components/GamesHome.tsx:70
**Found:** 2026-12-04 by /audit (scope: current; lens: quality)
**Why it matters:** The backend lists every explicitly requested live game before schedule or Header data arrives. If several games still have neither, the cards can show identical Home and Away placeholders and the same status. The old strip displayed the game number, which `gameTiles` still supplies in `title`. The home screen leaves viewers without a way to tell these games apart.
**Suggested fix:** Show the existing game number fallback when team names and codes are unavailable. Keep the card as a single button.
**Resolution:** Reproduced in Chrome on 2026-12-04. With the mocked schedule restricted, games 48 and 49 both rendered the same Upcoming, Home, and Away text. Fixed on 2026-12-04: with neither names nor codes, a card's status line starts with the game number (`Game 48 · …`); the card stays one button. A new browser test with no schedule and a delayed feed checks distinct `Game 48` and `Game 49` cards. Re-reviewed on 2026-12-04. Chrome confirmed the two cards show different game numbers while team data is unavailable.

### 41/F-23 [P2] closed - A failed refresh can hide a usable first list and its error state

**File:** frontend/src/feed.ts:143
**Found:** 2026-12-04 by /audit (scope: current; lens: quality and tests)
**Why it matters:** If the first list request is still pending and a periodic read fails, the refresh consumes the newest list number and sets the header to Reconnecting. The initial request can then deliver a usable list, but its result is discarded even though no newer list was applied. When status also fails, the home panel stays on Loading games with no retry alert. A late initial failure is suppressed by the same ordering.
**Suggested fix:** Track the newest usable list independently from connection health, and show the retry alert on a failed read if no list has loaded. Add coverage for a failed refresh arriving before the first successful list.
**Resolution:** Reproduced in Chrome on 2026-12-04 with accelerated refresh timers, a delayed valid initial response, and subsequent list and status requests returning 503. Fixed on 2026-12-04: only a successful read takes a list number (`lists`); read outcomes, success or failure, are ordered on their own counter (`reads`) for the connection label alone. A failed read shows the retry alert while no list has loaded, and any applied list clears it. The first read and the re-read now share `reload`. A new browser test holds the first list read, answers the 15 s re-read and status with 503, checks the alert and Reconnecting, then releases the first read and checks its list shows without the alert; it fails when a failed read takes the list number again. Re-reviewed on 2026-12-04. Chrome held the first list through a failed 15-second refresh, showed the retry alert, then rendered the held valid list and cleared the alert. The stale-list navigation regression test also passed.
