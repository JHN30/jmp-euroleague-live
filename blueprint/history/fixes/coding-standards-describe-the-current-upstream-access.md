# Fix: Coding standards describe the current upstream access

**Type:** Fix
**Status:** verified
**Branch:** fix/coding-standards-describe-the-current-upstream-access
**Fixes:** F-19

## The problem

`blueprint/context/coding-standards.md:75-78` still says:
- "Browsers never call EuroLeague";
- upstream access is limited to the seven `live.euroleague.net/api/` endpoints.

Both are out of date, and both were deliberate decisions recorded in the plans:
- Since feature 36 the score header loads crest images straight from EuroLeague's image server.
- The server already reads the v2 season schedule (since 27) and the v2 season clubs list (since 36).

A later agent reading the standards first could treat the crests or the clubs read as violations and remove them.

## The fix

Change those two bullets in `blueprint/context/coding-standards.md` only, keeping the rule they enforce:

- **The server is authoritative.** Browsers get game data only from this server: complete `GameState` snapshots
  for the game room they watch. The one exception is crest images, which the score header loads straight from the
  image server named in the clubs list; the server never downloads or proxies them.
- **Upstream API access** is limited to the seven `https://live.euroleague.net/api/` endpoints in `shared/model.ts`,
  plus the v2 season schedule (`…/seasons/<season>/games`) and clubs list (`…/seasons/<season>/clubs`). Both v2 reads
  are made by the single `Poller` on its schedule cycle. Do not add other EuroLeague APIs without an explicit
  decision.

The neighbouring bullet ("Upstream request volume must not depend on visitor count…") stays as it is. No code,
test, plan, or overview change.

## Build steps

- [x] 1. Edit the two bullets as above.
  **Done when:**
  - the file reads as above;
  - `grep -n "never call EuroLeague" blueprint/context/coding-standards.md` finds nothing;
  - the diff touches only those lines;
  - F-19 is marked `fixed` in `blueprint/context/findings.md`, with a resolution line.

## Verify

- Read the two bullets against `README.md` (upstream sources) and `blueprint/context/project-overview.md` (usage
  model): they describe the same three upstream sources and the same browser exception.


<!-- blueprint:completion {"schemaVersion":2,"specBytes":2237,"specSha256":"93c290c51da5944a50987b96f2fa8a1488c8271170b2836d525c89f17cb8e0ea","branch":"refs/heads/fix/coding-standards-describe-the-current-upstream-access","head":"a10495926b1c09af5dff63574906330e0f05a84f","baseRef":"refs/heads/main","baseCommit":"a10495926b1c09af5dff63574906330e0f05a84f","sourceTree":"ba67da0e536effaaaf299300f29985c64dd5870b","landing":"local-merge","absentOptional":[]} -->
