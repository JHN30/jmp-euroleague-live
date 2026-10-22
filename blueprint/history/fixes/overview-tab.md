# Fix: Overview tab

**Type:** Fix
**Status:** verified
**Branch:** fix/overview-tab

## The problem

There is no single page that summarizes the game.

- **Header sends data the app throws away.** The Header adapter (`server/adapters.ts`) keeps only the teams, score, clock, venue, round and date. Every Header response also carries:
  - competition and phase;
  - tip-off hour;
  - both head coaches;
  - three referees;
  - attendance;
  - team fouls;
  - timeouts.
- **Nowhere to show it.** The tabs go straight from Dashboard to Box score.

**What the recordings show** (games 55, 60 and 61):

| Feed field | What it actually holds |
|---|---|
| `Capacity` | Despite the name, this is attendance, not arena capacity. It is `0` before tip-off and through the first half. It becomes the attendance figure around halftime: 432, 17015 and 5206 in those games. BoxScore `Attendance` matches it exactly. The feed never reports arena capacity. |
| `FoultsA` / `FoultsB` | Cumulative team fouls for the game, `""` before the first foul. They can step back on corrections (4 → 3 → 4). Game 61 ended at 26, while the box score total `FoulsCommited` was 24, so Header counts some fouls the box score doesn't (technicals or bench fouls, probably). |
| `TimeoutsA` / `TimeoutsB` | Cumulative timeouts taken, starting at 0. |
| Coaches, referees, `Stadium`, `Competition`, `Phase` | Present from the first pregame response. |
| `Hour` | "18:00" for game 61, which tipped off at 16:00 UTC. That is Central European time, not the venue's local time. |

## The fix

### Header data

`Header` in `shared/model.ts` gains the fields below, mapped in the `header` case of `normalize`:

| Field | Type | Feed source | Value when missing |
|---|---|---|---|
| `competition` | string | `Competition` | — |
| `phase` | string | `Phase` | — |
| `hour` | string | `Hour`, trimmed | — |
| `coaches` | `[string, string]` | `CoachA`, `CoachB` | — |
| `referees` | `string[]` | `Referee1..3` | empty ones dropped |
| `attendance` | `number \| null` | `Capacity` | `0`/empty → `null` |
| `fouls` | `[number \| null, number \| null]` | `FoultsA`, `FoultsB` | `""` → `null` |
| `timeouts` | `[number, number]` | `TimeoutsA`, `TimeoutsB` | — |

**Change tracking.** These fields are now meaningful, so a change to them marks Header changed. The pipeline test "non-semantic Header changes…" currently uses `Capacity` as its example of an unused field. Switch it to one that is still unused (for example `wid` or `TVCodeA`).

### Attendance (the requested behaviour, adjusted to the feed)

The request was "capacity before the game, attendance when it updates". The feed has no capacity figure: before the number is announced, the field is `0`. So:

- Before the figure arrives, the Attendance row reads "Announced during the game".
- Once it arrives, the row shows the number with thousands separators.

### Overview tab

New tab **Overview** between Dashboard and Box score, in both `tabNames` (`Tabs.tsx`) and `playbackTabs` (`App.tsx`). It is rendered by a new `src/components/OverviewTab.tsx`. The layout is a `grid gap-2 lg:grid-cols-2` of `Panel`s, matching the dashboard spacing.

| Panel | Contents |
|---|---|
| **Game** | Competition; phase · round; status; date and tip-off; arena; attendance. |
| **Teams and officials** | For each team, in home `primary` and away `secondary` colors: name, code, head coach, timeouts taken, team fouls. Below that, the referees list. |
| **Score by quarter** | Points per period, reusing `QuarterTable` with the same `reconcileBox` input that Game summary uses. A second row per team shows the running score after each period, computed in a new pure helper in `src/lib/quarters.ts`. |
| **Team stats** | Side-by-side `Compare` rows built from box score totals by a pure helper. |

**Game panel details:**
- **Status:**
  - Before tip-off: "Not started".
  - In progress: the scoreboard's period and clock (`displayPeriod` plus the Header clock) and the `gameStatus` label.
  - Finished: "Final".
- **Tip-off:** the schedule start in the browser's timezone when the game has a schedule. Otherwise Header's date and hour, labelled "Central European time".

**Team stats rows**, in this order:

| Rows | Source | Format |
|---|---|---|
| Points | box score totals | |
| FG%, 2P%, 3P%, FT% | box score totals, using the `boxstats.ts` parsing | one decimal |
| Offensive rebounds, defensive rebounds, rebounds | box score totals | |
| Assists, steals, blocks, turnovers | box score totals | |
| Team fouls | Header | omitted while Header has no figure |
| PIR | box score totals | |

**Empty states:**
- Before Header arrives, every panel shows `Empty` text.
- Before the box score arrives, Score by quarter and Team stats show the existing waiting texts.
- Missing single values show "—".
- Feed text is rendered as React text only.

### Decided during implementation

- **Running score lives in the bars.** Step 4 replaced the table on Overview with per-period bars, so the score after each period is the note under its label ("22–18 after Q1"). An earlier single "Score after" table row was removed again.
- **Breaks show only the break.** A period break shows just the break label ("End of Q1", "Halftime") instead of "Q1 · 00:00 · End of Q1". During play the status is the period and clock, plus what stopped play (timeout, challenge); the "Play on" label is left out.
- **Desktop layout (requested after review).** The left column stacks Game, Score by quarter, and Teams and officials; Team stats sits alone on the right. Both columns end level: the left column's last panel grows, or the grid stretches Team stats. On phones the panels follow the same order.
- **Teams stack on small screens.** Below `sm` the two teams stack, because side by side a coach's name did not fit at 390 px and widened the page by 14 px. Long values may also wrap.
- **`Compare` accepts the new rows.** It now takes the shared `StatRow` type, which the feed's `Comparison` rows still fit. A null value shows "—", and `decimals` fixes how many decimals a value shows.

### Must not break

- The Scoreboard and the games strip read `venue`, `round` and `date`, which are unchanged.
- The Dashboard's Game summary view keeps working.
- Every recording in `data/` still normalizes: the pipeline test covers all 823 snapshots.

## Build steps

- [x] **1. Header data.**
  - Add the new `Header` fields and their adapter mapping.
  - Fix the non-semantic-change pipeline test.
  - Add the running-totals and team-stat-row helpers with unit tests:
    - game 48's Header gives coaches, three referees and competition, with `attendance` null in the first response and a number in the last;
    - running totals add up period by period, overtime included;
    - team stat percentages show "—" for zero attempts;
    - the Team fouls row is left out while Header has no figure.
  - **Done when:** `npm run typecheck` and the unit tests pass.
- [x] **2. Overview tab.**
  - Add `OverviewTab.tsx` and the tab in both tab lists.
  - Update the browser test's expected tab order, and add a check that Overview shows referees, coaches and the quarter table for game 48.
  - **Done when:** in playback, the Overview tab sits between Dashboard and Box score and shows every panel above at 1440×900 and at 390 px with no page-wide horizontal scroll. Build and the browser tests pass.

- [x] **3. Arena capacity from the season schedule** (requested after review).
  - The schedule list the server already fetches (`/v2/competitions/E/seasons/<season>/games`) has `venue.capacity` for each game: 12,373 for game 61. No new endpoint is needed; the game-detail v2 endpoint stays out of scope.
  - `fetchSchedule` also returns a `capacities` map. `GameSchedule` gains `capacity?: number`, set by `live.ts` and compared in `setSchedule` and in the live re-schedule check.
  - The Attendance row shows "432 of 12,373" with a fill bar once both are known. Before attendance is announced it shows "Capacity 12,373". Without a schedule (recorded playback) it shows attendance only.
  - Update `tests/schedule.test.ts` for the capacity map.
  - **Done when:** the schedule unit tests pass with capacities. The Overview shows the capacity bar when a schedule with capacity exists (unit-tested formatting helper; there is no live fixture).
- [x] **4. More readable and more visual** (requested after review).
  - **Readable names:**
    - Coaches and referees as "Dimitris Itoudis", using a new `fullName` next to `playerName` in `events.ts`.
    - Competition, phase, arena and team names in title case, keeping "EuroLeague".
    - Header's date as "Wed 14 Oct 2026".
  - **Status chip:** the status shows as a chip, using the scoreboard tones: live green dot, pause, end.
  - **Timeouts as pips:** timeouts taken show as filled pips out of 5, adding more pips for overtime timeouts.
  - **Score by quarter:** shown as `Compare` bars, one per period. Each row notes the score after that period. A total row closes the list. This replaces the table on Overview, so `QuarterTable`'s `running` prop is removed again; Game summary keeps the table.
  - **Team stats:** grouped under small headings: Shooting, Rebounds, Playmaking and defense, Fouls and PIR. Shooting percentages show made/attempted under each value (via a `detail` pair on `StatRow`).
  - **Team fouls note:** labelled "Team fouls*", with a note: "* Includes technical and unsportsmanlike fouls, which the box score leaves out." Checked on games 48, 55, 60 and 61:
    - Header's count is personal + offensive + unsportsmanlike (CMU) + player technical (CMT) fouls;
    - coach technicals (C) are not counted;
    - the box score omits CMT and CMU.
  - **Done when:** the unit tests for `fullName`, the readable formats and the grouped rows pass. The browser test still passes with updated selectors. Screenshots at 1440 and 390 px show the visuals with no page-wide horizontal scroll.

## Verify

1. Run `npm run build` and `npm test`; all tests pass.
2. Restart the server, since this changes server code.
3. Run `npm run dev` and open **Overview**. Check that it shows:
   - competition, phase and round;
   - Final status;
   - tip-off, arena and attendance;
   - both coaches and timeouts;
   - team fouls;
   - three referees;
   - quarters with running score;
   - team stats.
4. Drag the replay to before tip-off and confirm that:
   - attendance reads "Announced during the game";
   - stats show waiting texts;
   - coaches and referees still show.
5. Tonight, live: confirm that attendance appears around halftime, and timeouts and fouls update.


<!-- blueprint:completion {"schemaVersion":2,"specBytes":10618,"specSha256":"b658559823527347a176d8dfc51cacd6e862530fb64185bab525339023fb2254","branch":"refs/heads/fix/overview-tab","head":"e0be605578766917cb9693565bc69269c556d1da","baseRef":"refs/heads/main","baseCommit":"e0be605578766917cb9693565bc69269c556d1da","sourceTree":"c491fb249ccbf1bc97944e19921a146c7a1ac319","landing":"local-merge","absentOptional":[]} -->
