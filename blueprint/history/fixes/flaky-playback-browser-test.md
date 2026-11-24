# Fix: Flaky playback browser test

**Type:** Fix
**Status:** verified
**Branch:** fix/flaky-playback-browser-test

## The problem

`tests/browser.test.ts` — "a finished game downloads once and plays in the browser without an event stream" — fails
intermittently in full `npm test` runs (three of the last four) and passes on rerun. Every recorded failure is the same
assertion, [tests/browser.test.ts:255](../../tests/browser.test.ts#L255):

```
assert.equal(lead-chart count, 1)  →  0 !== 1
```

It runs right after `tab(browser,'Dashboard')` while the Shooting detail view is open. Clicking a tab from a detail
view calls `closeDetail()` ([frontend/src/App.tsx:51-55](../../frontend/src/App.tsx#L51-L55)), which, because this page
opened the view, calls `window.history.back()` ([frontend/src/detail.ts:21-24](../../frontend/src/detail.ts#L21-L24)).
The dashboard only returns on the asynchronous `hashchange` event, so the test reads the DOM before it is back. Under
the load of a full run the event usually arrives late enough to lose the race.

The app behaves correctly (Back and the tab agree, as designed); the defect is the test's missing wait.

## The fix

- After that `tab(browser,'Dashboard')`, wait for the dashboard to be back (the same `waitFor` as `backToDashboard`,
  5 s) before the lead-chart assertion.
- Check the file's other `tab(...)` calls made while a detail view is open and add the same wait where one is missing.
- Test-only change: no product code, no new helper beyond reusing the existing `waitFor` pattern, no timeout increases.

## Build steps

- [x] 1. Wait for the dashboard after tab switches that leave a detail view in `tests/browser.test.ts`.
  Done when: the playback test passes in the browser test file run
  (`node --import tsx --test tests/browser.test.ts`), and a temporary delay of the `hashchange` handling (or of the
  wait) reproduces the old `0 !== 1` failure without the fix and passes with it; the temporary change is reverted.

## Verify

- `node --import tsx --test tests/browser.test.ts` passes (after `npm run build`).
- One full `npm test` run passes with no playback-test failure.


<!-- blueprint:completion {"schemaVersion":2,"specBytes":2148,"specSha256":"678d6cd992bca8d1222df95b0fbea3e3f7d6db82ad945713029a0edd4615f299","branch":"refs/heads/fix/flaky-playback-browser-test","head":"955364eca80e98bbc7336acda67a2a2cf1cf4488","baseRef":"refs/heads/main","baseCommit":"955364eca80e98bbc7336acda67a2a2cf1cf4488","sourceTree":"9de9194f6681d24890899548189bcdd7eb00fc48","landing":"local-merge","absentOptional":[]} -->
