# Polling rates

How often the live server asks EuroLeague for data. Values are for the default `--interval 15`, the cadence used on real game nights;
the constants live in `backend/src/schedule.ts` (`OPEN_BEFORE_MS`, schedule refresh, `SCHEDULE_RETRY_MS`, `SCHEDULE_RETRY_MAX_MS`), `backend/src/live.ts`
(`FINAL_MIN_MS`, `FINAL_WINDOW_MS`, `SUPPLEMENTARY_FACTOR`, `BACKOFF_FACTOR`, `CORE_BACKOFF_MAX_MS`,
`SUPPLEMENTARY_BACKOFF_MAX_MS`, `MAX_IN_FLIGHT`, `GAME_IN_FLIGHT`), and `backend/src/options.ts`
(`MAX_GAMES`).

| What | How often |
|---|---|
| Opening | Polling starts **5 min before** the scheduled start; before that, no requests for the game |
| Core endpoints (Header, BoxScore, PlayByPlay) | every `--interval`: **15 s** |
| Supplementary (Points, Evolution, Comparison, ShootingGraphic) | 1.5 × interval: **22.5 s** |
| Failure or empty body | that endpoint's wait is multiplied by 1.5 per consecutive failure, capped at 60 s (core) or 90 s (supplementary), and never below its normal wait (core 22.5 → 33.75 → 50.6 → 60 s; supplementary 33.75 → 50.6 → 75.9 → 90 s); a valid response resets it. Pregame empty bodies back off the same way |
| After the final | each endpoint at most every **2 min** for **10 min** (correction window), then polling stops (finished) |
| No final at all (`--auto`) | polling stops **6 h after the start** (`--max-tracking`) |
| Concurrency | at most 2 requests in flight per game, 4 in total |
| Games at once | at most **10** collected; others that are due wait as `excluded` |
| Cost | about **0.38 requests/s per game** (3 core / 15 s + 4 supplementary / 22.5 s); 10 games about 3.8 requests/s. At `--interval 10`, 0.57 per game; that rate drew a 429 on Render with six games on 2026-12-03 |
| Season schedule | read at startup, then every 60 min (`--schedule-refresh`); a failed read retries after 10 s, doubling up to 5 min |
| Season clubs list (crests) | read once per run, right after the first successful schedule read; a failed read retries with the next schedule read; a 403/429 stops everything |
| After a restart (database) | collecting games resume polling (a correction window only for its remaining time); finished or expired games are never polled again, their data is read from the database |

`--interval` defaults to 15 s (minimum 3); every rate above that depends on it scales with it. `npm run dev -- --help`
lists every option.
