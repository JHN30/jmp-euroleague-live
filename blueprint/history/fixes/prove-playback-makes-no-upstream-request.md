# Fix: Prove playback makes no upstream request

**Type:** Fix
**Status:** verified
**Branch:** fix/prove-playback-makes-no-upstream-request
**Fixes:** F-20

## The problem

Feature 36's spec asked for a test that playback makes no clubs request, but none was added. The rule holds today
only because of how the code is built: playback never creates a `Poller` (`backend/src/index.ts`,
`poller = live ? … : null`), and only the `Poller` reads the schedule and the clubs list. No test asserts that a
playback server makes zero upstream requests. A later change that read the clubs list or the schedule outside the
`Poller`, for example to show crests in playback, would go unnoticed, even though the plans say playback stays offline.

## The fix

Test-only: one spawned-server check in `tests/live-transport.test.ts`, following the existing `/healthz` and
`/api/status` "no upstream request" tests there.

- Start a playback server (no `--live`, `--production`, `--no-log`, `--no-record`) with `MOCK_UPSTREAM_TRACE=1`,
  so the mock prints a `mock-upstream <host><path>` line for every EuroLeague request.
- Also set `MOCK_SCHEDULE` and `MOCK_CLUBS=list`, so a stray request would be answered rather than fail quietly.
- Then exercise what a viewer does:
  - fetch the page;
  - fetch `/api/games` and `/api/status`;
  - download the playback game (the existing playback download route) and wait about 2 s.
- **Assert** that no `mock-upstream` line was printed, and that the game's schedule has no `crests` (playback keeps
  the placeholders).
- No product code changes.

## Build steps

- [x] 1. Add the test, then show it can fail: temporarily add one clubs read to the playback start path, see the test
  fail on the `mock-upstream` line, and revert that change.
  **Done when:**
  - `npm run build` passes;
  - the new test passes;
  - it failed with the temporary clubs read in place;
  - that temporary change is fully reverted (`git diff` shows only the test file);
  - F-20 is marked `fixed` with a resolution line.

## Verify

- `node --import tsx --test --test-name-pattern "<the new test>" tests/live-transport.test.ts` passes.


<!-- blueprint:completion {"schemaVersion":2,"specBytes":2140,"specSha256":"383a179b6c4fbe012f0d3751a74771762b6ac8e17d0ada1e1e9218fec4cfd48b","branch":"refs/heads/fix/prove-playback-makes-no-upstream-request","head":"544fa563be88782fa29813452f3e74e1a49ea57c","baseRef":"refs/heads/main","baseCommit":"544fa563be88782fa29813452f3e74e1a49ea57c","sourceTree":"19486502ad2de63c87ed4563132ec44edf8a1547","landing":"local-merge","absentOptional":[]} -->
