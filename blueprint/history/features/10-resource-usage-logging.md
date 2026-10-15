# Feature: Resource usage logging

**From build-plan:** feature 10
**Build attempt:** 1
**Branch:** feature/resource-usage-logging
**Status:** verified

## Goal

Make every live run measure its own cost, so real games answer "how compute and storage heavy is
this?" (NOTES.txt item 10) and give evidence before faster polling (feature 19). A live server
prints one resource line per minute and a summary when it stops, through the existing `log()`
path, so the lines reach both the terminal and the `logs/` file.

## In scope

- New `server/resources.ts`: a `ResourceMonitor` that samples the process and keeps run counters.
- Periodic line in live mode, every 60 seconds by default:
  - memory: RSS and V8 heap used / heap total
  - CPU: process CPU time (user + system) over the interval as a percentage of one core
  - event loop delay: p99 and max over the interval (`perf_hooks.monitorEventLoopDelay`)
  - upstream: requests and response bytes in the interval
  - viewers: open Socket.IO connections
  - storage written this run (cumulative): log file bytes, recording bytes (CSV rows plus
    snapshot files), and snapshot count
- Summary line on SIGINT/SIGTERM shutdown: run duration, total requests and response bytes,
  average CPU, peak RSS, worst event loop delay, and total log/recording bytes and snapshots.
- New CLI option `--resource-interval <seconds>`: integer 1 to 3600, default 60, validated like
  the other options (missing or invalid value is a startup error). Also the test seam.
- `Recorder` counts the bytes it writes and the snapshots it saves.
- The `log()` function counts the bytes it writes to the log file.
- Startup prints the resource interval with the existing schedule lines.
- README terminal-log section documents the two new line types and the option.

## Out of scope

- Replay mode (no upstream requests, log file, or recordings). The monitor runs only with `--live`.
- Any UI change; resource data is not sent over Socket.IO.
- Measuring sizes of files from earlier runs or walking `recordings/` on disk (counters cover this
  run only, which is what a run costs).
- Alerts, thresholds, or automatic throttling based on the numbers.
- Concurrency or cadence changes (feature 19).

## Build loop

`workflow.stepReview` is `feature` and `workflow.checkpointCommits` is `disabled`: implement all
steps in order, keeping `npm run build` and `npm test` green, then present one feature-level
review packet. No step checkpoint commits. `/complete` creates the final commit on
`feature/resource-usage-logging`.

## Build steps

- [x] 1. **ResourceMonitor module.** Create the branch from `main`. Add `server/resources.ts`
  (formatted per coding standards) with: `countRequest(bytes)`, `addLogBytes(n)`,
  `addRecordingBytes(n, snapshot: boolean)`, `line(openSockets)` returning the periodic line and
  resetting interval counters, and `summary()` returning the shutdown line. Sampling of memory,
  CPU, event loop delay, and the clock is injectable so tests are deterministic; the defaults use
  `process.memoryUsage()`, `process.cpuUsage()`, `monitorEventLoopDelay`, and `Date.now()`.
  Add unit tests in `tests/resources.test.ts`.
  Done when: unit tests cover a periodic line (exact text from fixed samples), interval counters
  resetting while run totals keep growing, CPU percentage over an interval, peak RSS tracking,
  and the summary line; `npm test` passes.

- [x] 2. **Recorder and log byte counting.** `Recorder` gets `bytesWritten` and `snapshots`
  counters (CSV header, rows, and snapshot bodies, measured with `Buffer.byteLength`) and an
  optional callback so the monitor is told about each write. `log()` in `server/index.ts` reports
  the bytes it writes to the log file (not stdout).
  Done when: the existing recording test still passes and a new assertion shows `bytesWritten`
  equals the sum of `observations.csv` and snapshot file sizes after a run.

- [x] 3. **Wire into the live server.** Add `--resource-interval` to the CLI parser with
  validation. In live mode, create the monitor, count every upstream request through the existing
  Poller `observe` callback (alongside the recorder), log a resource line every interval via
  `setInterval` (cleared on shutdown), print the interval at startup, and log the summary line in
  `shutdown()` before closing. Update README.
  Done when: a spawned live server with `--resource-interval 1` and the mocked upstream logs at
  least two resource lines whose request counts add up to the fetch lines logged in the same
  period, and the resource lines also appear in the log file; an invalid `--resource-interval`
  stops startup with an error; replay mode prints no resource lines; `npm run build` and
  `npm test` pass.

## Files / areas

- `server/resources.ts` - new
- `server/index.ts` - option parsing, monitor wiring, interval timer, shutdown summary, log byte count
- `server/recorder.ts` - write counters and callback (small change; keep its existing dense style)
- `tests/resources.test.ts` - new unit tests
- `tests/live-transport.test.ts` - integration assertions for resource lines and recorder bytes
- `README.md` - terminal log section

## Data / contracts

- Periodic line format (one line, ISO UTC timestamp first, like every other log line):
  `<ISO> RESOURCES rss 85.2MB heap 31.0/45.6MB cpu 1.8% loop p99 12ms max 30ms | upstream 34 req 412.5kB | viewers 2 | written log 6.1kB rec 220.3kB (12 snapshots)`
- Summary line:
  `<ISO> RESOURCES SUMMARY 2h14m run | upstream 4512 req 54.1MB | cpu avg 1.6% | peak rss 96.4MB | loop max 45ms | written log 1.2MB rec 18.7MB (612 snapshots)`
- Sizes use decimal units (B, kB, MB, GB) with one decimal; CPU with one decimal; durations as
  `XhYm` from an hour up, otherwise `Ym Zs`.
- `--resource-interval`: integer seconds, 1 to 3600, default 60. Accepted as `--resource-interval 30`
  or `--resource-interval=30`.
- No change to Socket.IO events, `GameState`, `/api/games`, the fetch log line, or the recording
  file format.

## Testing

- `tests/resources.test.ts`: deterministic unit tests with injected samples and clock (step 1).
- `tests/live-transport.test.ts`: one spawned live server with `--resource-interval 1` and
  `--record-dir` in a temporary folder checks resource lines, request totals, the log file copy,
  and recorder byte counts (steps 2 and 3); an invalid value check through the existing server
  spawner.
- `npm run build` then `npm test` must pass at the end. The SIGINT summary path is covered by the
  unit test of `summary()`; on Windows the test spawner's kill cannot deliver SIGINT to a
  handler, so the summary is not asserted end to end.

## Notes for the AI

- Logging must stay cheap: no directory walks, no async I/O in the timer; counters are updated
  where the bytes are written.
- CPU percentage = (user + system microseconds delta) / (elapsed microseconds) x 100; it can
  exceed 100% on multiple cores, do not clamp.
- Reset the event loop histogram after each periodic line; keep a separate run maximum.
- The working tree on `main` carries unrelated uncommitted changes (`blueprint/config.json`,
  `.mcp.json`); leave them untouched and out of this feature.
- Tests must keep passing `--no-log --no-record` (or a temporary `--record-dir`) and never contact
  EuroLeague.


<!-- blueprint:completion {"schemaVersion":2,"specBytes":7281,"specSha256":"974f3ff9a0edf64d9cb42ac1be80652cedcbc459104426450d0eb26e33cbf163","branch":"refs/heads/feature/resource-usage-logging","head":"9dbeab29c123885b449806c285ce8ee04e6e0740","baseRef":"refs/heads/main","baseCommit":"9dbeab29c123885b449806c285ce8ee04e6e0740","sourceTree":"01ec07c2a19e6b259d8402bf35cb4a44fad4f4eb","landing":"local-merge","absentOptional":[]} -->
