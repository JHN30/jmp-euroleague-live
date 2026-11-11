# Fix: Simplify team headers and scoreboard metadata

**Type:** Fix
**Status:** verified
**Branch:** fix/simplify-team-headers-and-scoreboard-metadata

## The problem

- Each dashboard team column repeats its team chip in Key players, Key plays, and Shooting. The six chips add clutter beside the Details buttons.
- The scoreboard shows debugging metadata, including "Recorded clock" and "Recorded at", in the watching view.
- Source health is currently hidden during playback, so moving recording metadata there requires making that view available without implying that playback contains endpoint health history.

## The fix

- Add one team heading above each dashboard team column, using the existing team identity and home/away colors, with Home/Away fallbacks before team data arrives. Remove the six repeated panel team chips.
- Keep each panel title, Details button, team-specific accessible button name, Updating indicator, detail navigation, and return focus behavior.
- Move the clock provenance note ("Recorded clock" in playback, "Clock as reported" in live mode) and recording timestamp out of the scoreboard into Source health.
- Make Source health available during playback as a small recording metadata view showing the recorded clock provenance and current `game.sourceTime`, formatted as before and following playback position and game selection. Explain that endpoint health history is unavailable; do not display the seven-endpoint table or its count badge in playback.
- Preserve the live Source health table and add the clock provenance note there. Keep the live Last valid response timestamp/age and Feed delayed warning visible on the scoreboard, along with the actual period/clock, score, venue, and game status.
- Reuse existing components, formatting helpers, and responsive styling. No server, feed contract, dependency, or build-plan changes.

## Build steps

- [x] Simplify the dashboard headers and relocate scoreboard provenance metadata, including playback access to Source health.
  - **Done when:** each team column has one visible team heading and no repeated panel team chips; all six Details actions still work; the scoreboard has no clock provenance label or Recorded at timestamp; Source health shows the appropriate live or playback information; live freshness warnings remain visible.

- [x] Repair the verification blockers without changing the UI behavior: align the scroll browser assertion with the established 1px tolerance and stop the recording test through the server event loop so snapshot/CSV writes finish together.
  - **Done when:** focused scroll and recording checks pass with exact recording count assertions retained, and the final build and full test suite pass.

## Verify

- Run `npm run build`, then `npm test`. Adjust existing browser coverage where it assumes Source health is absent in playback; cover metadata visibility and detail navigation with the configured harness where practical.
- In recorded game playback, inspect Dashboard at desktop and 390px widths: team headings identify their panels, Updating indicators fit, and there is no horizontal page overflow. Confirm all six Details buttons open the correct view and Back restores focus.
- Open playback Source health, seek and switch games: Recorded at follows the current observation, the recording clock note is present, and no live endpoint table/count is shown.
- Using the existing mocked live server, confirm Source health retains its endpoint table and clock provenance note, and the scoreboard retains live response age and Feed delayed behavior while omitting the provenance note.
- Capture browser or screenshot evidence for layout changes; automated DOM assertions alone do not establish visual fit.

## Verification results

- `npm run typecheck`: passed.
- `npm run build`: passed.
- Focused browser checks for live provenance, playback metadata, all six detail actions, return focus, and timestamp changes after seeking: 3 passed.
- `npm test`: 296 passed, 0 failed, 0 skipped.
- `git diff --check`: passed.
- Inspected screenshots at 1440x900 and 390x900. Desktop team headings and Updating indicators fit; both widths have no horizontal page overflow. Screenshots saved to the system temporary directory as `jmp-header-cleanup-1440.png` and `jmp-header-cleanup-390.png`.
- Live freshness display remains in the scoreboard; playback metadata reads directly from the selected game's current `sourceTime`.
- Audit, Check, and try guide are manual and were not selected. Independent review is not selected for this small, non-sensitive UI change. No findings or pending review requests are recorded.
- No commit, merge, push, or deployment performed.

## Completion verification blocker

- Final `npm run build` passed during `/complete`.
- First final `npm test`: 295 passed, 1 failed. The recording test counted 9 snapshot files against 8 CSV observations. Its isolated rerun passed.
- Second final `npm test`, with no product changes: 295 passed, 1 failed. The desktop scroll-settling test timed out after a nudge up, reporting a dashboard top of 13px instead of the expected 12px (`tests/browser.test.ts:572`). The recording test passed in this run.
- All newly added UI checks passed in both runs. The earlier implementation run passed all 296 tests, but the current final gate is failing.
- Completion stopped before archival, live-state reset, staging, commit, or merge. Diagnose the scroll-settling failure through `/implement`, then rerun the final gates before resuming `/complete`.

## Verification blocker resolution

- The scroll browser assertion required exactly 12px, while `snapDelta` explicitly treats a position within 1px of rest as settled. Its three rest assertions now use that existing tolerance. Production scroll behavior is unchanged.
- The recording test's abrupt Windows termination could interrupt `Recorder.record` between its synchronous snapshot write and CSV append. That test now opts into IPC shutdown through the existing server signal handler, allowing the current event-loop callback to finish and waiting for process output to close. Other tests retain their existing stop behavior. No production server files changed, and exact CSV/snapshot count assertions remain.
- Focused scroll and recording tests: 2 passed, 0 failed.
- Final `npm run typecheck` and `npm run build`: passed.
- Final `npm test` after these repairs: 296 passed, 0 failed, 0 skipped. This resolves the completion verification blocker above.
- `git diff --check`: passed. No findings or independent review requests; configured manual gates remain unselected.


<!-- blueprint:completion {"schemaVersion":2,"specBytes":6672,"specSha256":"6ef2b5e994be236d3bf3a33c38c47a6dbe3dca0b221082d1cf9ad9e9d84ee3e5","branch":"refs/heads/fix/simplify-team-headers-and-scoreboard-metadata","head":"1f228ab475dfedf860649a68a865fd2a08c84728","baseRef":"refs/heads/main","baseCommit":"1f228ab475dfedf860649a68a865fd2a08c84728","sourceTree":"adbefff5ff1d0b2ea1844478cff4977d29518548","landing":"local-merge","absentOptional":[]} -->
