# Fix: Readable play-by-play with merged plays, visual levels, and quarter dividers

**Type:** Fix
**Status:** verified
**Branch:** fix/readable-play-by-play-with-merged-plays-visual-levels-and-quarter-dividers

## The problem

The Play-by-play tab is a stat log rather than a story:

- every feed event is its own row with the same weight ("Assist", "Two-pointer made", "Foul", "Foul drawn");
- counters are bare ("5th");
- every row repeats "Q4 00:05";
- nothing marks the key plays in the full list. Lead changes and fouling out are only visible after switching
  to "Key moments only".

## The fix

The Play-by-play tab gets a new row builder, `src/lib/pbp.ts`. `eventRows` and `describe` in
`src/lib/events.ts` are left unchanged: the dashboard's Latest possessions, Key moments, and Key plays keep
their rows, tests, and look.

### 1. One sentence per action

Two plays merge when they are adjacent in play order (either order), in the same period, and no more than
4 s apart on the clock. The thresholds were measured on all 8 recordings:

| Pair | Merged sentence | Measured |
| --- | --- | --- |
| Made 2FG/3FG + `AS`, same team | "**A. Coffey** hits a three · assist **T. Satoransky**" | 268 / 300 assists follow the shot; 0–4 s. The other 32 follow a free throw and stay their own row. |
| `CM`/`OF`/`CMU_*`/`CMT1` + `RV`, other team | "**V. Micic** fouls **A. Zizic**" ("offensive foul on", "unsportsmanlike foul on", …) | either order; 0 s |
| `TO` + `ST`, other team | "**X** steals it from **Y**" | 100 / 101; turnover first; 0–4 s |
| `AG` + `FV`, other team (and the shooter's missed 2FG/3FG right before `AG`, same player) | "**B** blocks **S**'s two" | either order; 0–4 s |

- **Unpaired plays** read as sentences too:
  - "**X** hits a two" / "misses a three" / "makes a free throw" / "misses a free throw";
  - "**X** grabs the rebound" / "grabs an offensive rebound", or "Team rebound" when there is no player;
  - "**X** turns it over", "**X** draws a foul", "**X** commits a foul";
  - "**X** technical foul", "**X** disruptive foul";
  - timeouts, challenges, and jump balls keep their titles.
- **Substitutions** stay grouped, as "**X** in for **Y**".
- **Game events** read "Start of Q2", "End of Q2 · Halftime", and "End of game".
- **Every play is rendered exactly once.** No play is dropped, and none appears in two rows.
- **Counters move to a muted detail line, with nouns:**
  - "15 pts · 3/6 3PT";
  - "5th foul · fouled out";
  - "4th assist";
  - "7th rebound" (defensive and offensive counters as the feed records them);
  - "3rd steal", "2nd turnover", "1st block".
- **Names** are rendered as separate bold elements, so the sentence reads by player.

### 2. Visual levels

Each row gets a `level`:

- **Scoring** (`2FGM`, `3FGM`, `FTM`):
  - a 3 px left bar in the team colour (primary = home, secondary = away);
  - the sentence at full strength;
  - the score in bold, with the change beside it ("+3") in the team colour.
- **Key moment:** the play carries a tag chip. Its row also gets a faint tint and a team-colour bar when the
  play is not already scoring. Tags:
  - from the existing `keyMoments` by play: **Lead change**, **Tied**, **Fouled out**, **Technical**,
    **Timeout**, **Challenge**, and period starts and ends;
  - **Run**, added here when a team's unanswered points reach 8 ("8–0 run"); the next scored point by the other
    team resets it.
- **Routine** (rebounds, misses, substitutions, ordinary fouls, turnovers): muted text (`text-base-content/70`),
  a smaller sentence, and no bar.

### 3. Quarter dividers and clock

- A divider row heads each period in the list. It reads "Q3 · HTA 24–19 BJK" (points in that period, from
  the plays' running scores) plus the score after the period ("End score 72–60"), and once the period has
  ended, which side won it.
- A live period shows its points so far.
- With the newest-first order, the divider sits above its period's plays.
- **Clock:** the row clock shows `m:ss` ("4:42", "0:05"). The period moves to the dividers. The divider period
  label repeats in an `sr-only` prefix, so a screen reader still hears "Q4 4:42".

### Unchanged

- The filters keep their meaning:
  - "Period" limits rows and dividers to one period;
  - "Scoring only" shows only scoring rows, with their merged assist;
  - "Key moments only" keeps today's `keyMoments` list, now with the new clock format and the same row style.
- The count badge counts rendered rows, not dividers.
- Live reveal and fresh-row highlight keep working: a merged row is fresh when any of its plays is fresh.
  Its id is its first play's id, so it doesn't remount when its partner arrives a poll later.
- TV codes show for teams; club codes are used for matching.

## Build steps

- [x] **1. Row builder.** `src/lib/pbp.ts`:
  - `pbpRows(plays, header, moments)` → `{ id, plays, period, clock, team, level, parts, detail, score, gained, tags }`.
    `parts` is the sentence as text and name segments, so names render bold without HTML.
  - `periodDividers(plays)`.

  `tests/pbp.test.ts` covers:
  - across all recordings, every play appears in exactly one row;
  - the merge counts are at least the measured counts (268 assists, 100 steals, 37 blocks);
  - the sentences for each pair type;
  - an 8–0 run tag;
  - fouled-out wording;
  - `m:ss` clock;
  - period points that add up to the final score.

  **Done when** `node --import tsx --test tests/pbp.test.ts` passes.
- [x] **2. Tab UI.** `PlayByPlayTab` renders `pbpRows` with a new `PbpRow` component (levels, tags, score and
  +points) and the period dividers. The "Key moments only" path keeps `momentRow` with the `m:ss` clock.

  **Done when** the build passes, and screenshots at 1920 px and 390 px show:
  - merged sentences;
  - scoring rows with bars and +points;
  - tagged key moments;
  - muted routine rows;
  - dividers with period scores.
- [x] **3. Tests.**
  - Update `tests/browser.test.ts` Play-by-play assertions:
    - rows contain a merged "assist" sentence and "in for";
    - at least one divider and one tag;
    - "Key moments only" still toggles;
    - the count is right.
  - The dashboard Latest possessions and Key moments assertions stay as they are.

  **Done when** `npm run build && npm test` passes.

## Notes from the build

- **Assists.** 267 assists merge within the 4 s window. The 268th in the measurement is 24 s from its basket and
  stays its own row; the test uses 267.
- **Row team.** A merged row belongs to the actor (the fouler, stealer, blocker, or shooter), not to whichever play
  the feed recorded first.
- **Period order.** The feed sometimes records a play after the next period has begun (games 58 and 59), so period
  headings are keyed by period name. Each heading shows once, above its newest row.

## Verify

- `npm run build && npm test`.
- Play-by-play tab on game 48, Q4 end:
  - "A. Coffey hits a three · assist T. Satoransky" is one scoring row with "+3" and 100–82.
  - "V. Micic fouls A. Zizic" shows "5th foul · fouled out" and the **Fouled out** tag.
  - Each period opens with its divider.
- Toggle "Scoring only" and "Key moments only", and pick a period: rows and dividers follow.
- The dashboard's Latest possessions and Key plays are unchanged.


<!-- blueprint:completion {"schemaVersion":2,"specBytes":7271,"specSha256":"5ecf313a6116a975bf20883301e41602d12c7d11f64f9d47d8406fc293a6f6f8","branch":"refs/heads/fix/readable-play-by-play-with-merged-plays-visual-levels-and-quarter-dividers","head":"6f7850fdb479fe3feef8e70e17e5ce328e23aabe","baseRef":"refs/heads/main","baseCommit":"6f7850fdb479fe3feef8e70e17e5ce328e23aabe","sourceTree":"a4714097dcace4412ab750603c4dbffb6ee3604c","landing":"local-merge","absentOptional":[]} -->
