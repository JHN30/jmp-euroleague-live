# Fix: Default polling interval of 15 seconds

**Type:** Fix
**Status:** verified
**Branch:** fix/default-polling-interval-of-15-seconds

## The problem

On 2026-12-03 the hosted Render service (`--auto --interval 10`) was blocked by EuroLeague. At 19:55:40 game 141's
`boxscore` and `playbyplay` got HTTP 429 (a 7110 B "access restricted" body), and the halt stopped all polling.
Four games had run cleanly at about 130–136 upstream requests a minute (about 2.2 per second). Games 148 and 149 opened
at 19:55:01, raising the load to about 3.4 per second, and the block came 40 seconds later. Locally, 7 to 9 games at 10 s
ran without a block, so the limit is most likely on the total rate from Render's outgoing address, which free instances
share with other services. Each game costs about 0.57 requests per second at `--interval 10` (3 core endpoints every
10 s, 4 supplementary every 15 s).

## The fix

Make 15 seconds the default core interval. Supplementary endpoints keep the existing 1.5× factor, so they poll every
22.5 s. A game then costs about 0.38 requests per second, a third less. Render passes `--interval 10` explicitly, so the
start command must change as well. No new option, budget logic, or constants. Backoff, the in-flight caps (4 in total,
2 per game), the 10-game cap and the 403/429 halt stay as they are. `--interval` still accepts any value of 3 or more.

Expected load (steady state, all endpoints returning data):

| Games | `--interval 10` (core 10 s / supp. 15 s) | `--interval 15` (core 15 s / supp. 22.5 s) |
| ---: | ---: | ---: |
| 1 | 0.57/s, 34/min | 0.38/s, 23/min |
| 4 | 2.27/s, 136/min | 1.51/s, 91/min |
| 6 | 3.40/s, 204/min | 2.27/s, 136/min |
| 10 | 5.67/s, 340/min | 3.78/s, 227/min |

## Build steps

1. [x] **Default and hosted command at 15 s.** In `backend/src/options.ts`, change the `--interval` default to `15` and update
   the `--help` text. In `render.yaml`, change the start command to `--interval 15`. In README, AGENTS.md (Commands) and
   `docs/operations.md`, change the default, the per-game rate (about 0.38 requests/s, 3 core every 15 s, 4 supplementary
   every 22.5 s), the example commands, and the backoff example where it quotes 10 s figures. Record the 2026-12-03 429 on
   Render at 10 s next to the existing run notes. Update the `tests/options.test.ts` assertions that expect the default 10.
   Done when `npm run dev -- --help` shows `default 15`, startup with `--auto` reports the cadence as core every 15 s and
   supplementary every 22.5 s, and `npm run typecheck`, `npm run build` and `npm test` pass.

## Verify

- `npm run dev -- --live --auto --season E2026 --no-log --no-record` with no `--interval`: the startup line reads
  `core header/boxscore/playbyplay every 15s, supplementary every 22.5s` and about 3.8 req/s for 10 games.
- Live request lines show `next 15.0s` for core and `next 22.5s` for supplementary endpoints.
- After the deploy, the Render log's `RESOURCES … upstream N req` lines stay around 23 per minute per open game.


<!-- blueprint:completion {"schemaVersion":2,"specBytes":3027,"specSha256":"4e5893d0fac6beb806211e8d0a02a61e28afea80f0641407b87399c364a7457f","branch":"refs/heads/fix/default-polling-interval-of-15-seconds","head":"7c59c863c476a05512d51189229871143ebe2b66","baseRef":"refs/heads/main","baseCommit":"7c59c863c476a05512d51189229871143ebe2b66","sourceTree":"5087f75c877cdb98c264fa70d757ad36427142d2","landing":"local-merge","absentOptional":[]} -->
