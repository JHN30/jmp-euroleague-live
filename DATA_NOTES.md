# Recording findings — E2026 / game 48

Inputs: `observations(1).csv`, `snapshots(1).zip`, and `monitor-euroleague(1).ts`. The old five-endpoint script is context only and is not included as runtime code.

All 8,617 observations returned HTTP 200. There are 3,178 empty responses and 5,439 successful valid JSON observations. The archive contains 823 first/changed snapshots.

Times below are Europe/Belgrade on October 14, 2026 (UTC+02:00); replay displays browser-local times.

| Endpoint | First valid observed response | Subsequent changes | Saved snapshots |
| --- | --- | ---: | ---: |
| Header | 17:51:51 | 152 | 153 |
| BoxScore | 17:52:06 | 171 | 172 |
| PlaybyPlay | 17:52:37 | 163 | 164 |
| Points | 17:51:51 | 94 | 95 |
| Evolution | 17:52:37 | 97 | 98 |
| Comparison | 18:01:38 | 115 | 116 |
| ShootingGraphic | 17:53:08 | 24 | 25 |

These are polling observations from one game, not universal feed contracts.

Header mixes string scores, cumulative quarter fields, elapsed `GameTime`, and a remaining period clock. BoxScore has per-period `ByQuarter` values and team totals under `totr`, including team rebounds that do not necessarily equal summed player rebounds. Player identifiers and team codes have trailing whitespace.

PlaybyPlay uses the misspelled `ForthQuarter` key, `ActualQuarter`, and an `ExtraTime` array. Event `NUMBEROFPLAY` supplies identity/order; arrays can contain substitutions around period boundaries. `EG` is game-end evidence.

Points has shot/free-throw rows. Free throws can have `COORD_X = -1`, `COORD_Y = -1`; do not plot every row as a field-goal attempt. ShootingGraphic has aggregate scoring categories and no shot coordinates in these captures.

Evolution starts with nullable lists. Comparison initialized later than the other feeds and retained an `isLive` value that must not control the scoreboard phase. Endpoint clocks, scores, statistics, and completion flags are not synchronized.

When a team reaches its largest lead more than once, Comparison's `minuteMaxLeadA/B` and `puntosMaxLeadA/B` pick the first or the last of those moments inconsistently. In E2026-67, the home team's +10 reports the first moment (minute 26), while the away team's +1 reports the last (minute 34, 69-70), not the first (minute 9, 20-21). The sizes always match play-by-play; the app shows the first moment.
