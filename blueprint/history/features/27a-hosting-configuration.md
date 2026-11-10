# Feature: Hosting configuration

**From build-plan:** feature 27a
**Build attempt:** 1
**Branch:** feature/hosting-configuration
**Status:** verified

## Goal

Let the server run on a host such as Render with manually chosen `--games`, so one game can be debugged there before
automatic discovery exists. Add a bind address, the host's `PORT`, and an explicit public origin with a full normalized
origin check for event streams. Add `/healthz` for process health, with no upstream calls. Local defaults stay exactly
as they are. This is the first of four sub-items of feature 27. The reviewed design is in
`blueprint/reference/unattended-hosting.md` §4 and §5 (`/healthz`).

## In scope

- **Options module:** argument parsing moves from the top of `server/index.ts` into `server/options.ts` as
  `parseOptions(argv: string[], env: NodeJS.ProcessEnv)`. It returns the parsed options or throws the same messages as
  today. The npm-consumed-flag guard moves with it and covers the new flags.
- **Settings and precedence:**

  | Setting | Flag | Env | Default (unchanged) | Validation |
  |---|---|---|---|---|
  | Bind address | `--host <ip>` | — | `127.0.0.1` | IPv4/IPv6 literal (`net.isIP` ≠ 0); a hostname is a startup error |
  | Port | `--port <n>` | `PORT` | 3001 | integer 1 to 65535; flag > `PORT` > default; an invalid `PORT` is a startup error that names `PORT` |
  | Public origin | `--public-origin <origin>` | — | none | `http:`/`https:` only; no credentials, query, hash, or path other than `/`; stored as `new URL(x).origin` |

  Each setting works in every mode (`--live` with `--games`, and playback). `--no-log`, `--no-record`, and
  `--record-dir` keep their current behavior and defaults.
- **Startup line:** unchanged (`… · http://localhost:3001`) when the host is `127.0.0.1` and no public origin is set.
  Otherwise it reads `… · listening on <host>:<port>`, plus `· public origin <origin>` when one is set.
- **Stream origin policy** (the event-stream route only, as today):
  - **Allowed origins:** `http://localhost:<port>`, `http://127.0.0.1:<port>` (`<port>` is the bound port), and the
    public origin when set.
  - **No `Origin` header:** accepted. Same-origin EventSource GETs and non-browser clients send none, and the data is
    public.
  - **`null`, unparsable, or non-http(s) Origin:** 403 `{ "error": "Forbidden origin" }`, logged as
    `stream rejected: malformed origin "<value>"` (JSON-quoted, at most 100 characters).
  - **Any other Origin:** normalized with `new URL(origin).origin` (lowercase scheme and host, default port dropped)
    and compared exactly with the allowed set. A mismatch keeps today's 403 and log line
    (`stream rejected: origin <origin> …`).
  - The `Host` header is never consulted, and no CORS headers are added.
- **`GET /healthz`:** returns `200 {"ok":true}` with `Cache-Control: no-store` whenever the process serves HTTP, in
  every mode. It ignores schedule, polling, and restriction state, so a 403/429 never fails it. It is registered before
  Vite and the static files, and makes no upstream calls.
- **Docs:** the AGENTS.md Commands section gains the hosting flags, `PORT`, `/healthz`, and the one-game debug command:
  `npm start -- --live --season E2026 --games <code> --interval 10 --host 0.0.0.0 --public-origin https://<service>.onrender.com --no-log --no-record`.

## Out of scope

- 27b: the schedule cache, retry policy, `/api/status`, the `status` event, and the page status states.
- 27c: collection states, the collection limit, and maximum tracking time.
- 27d: `--auto`, discovery, dynamic game membership, the no-games state, and the unattended command.
- 28: Render configuration, runtime dependencies, health-check wiring on Render, and the deploy.
- CORS, more than one public origin, and env vars for the host or public origin.

## Build loop

`workflow.stepReview` is `feature` and `checkpointCommits` is `disabled`. Build all steps and run the narrow check for
each one. At the end, run `npm run typecheck`, `npm run build`, and `npm test` once, then present one review packet.
`/complete` makes the commit.

## Build steps

- [x] **Step 1 - Options module.** Move parsing into `server/options.ts` unchanged, then add `--host`, `PORT`, and
      `--public-origin` with the validation above. `server/index.ts` uses `parseOptions(process.argv.slice(2),
      process.env)` and listens on the parsed host and port.
      *Done when:* a new `tests/options.test.ts` covers:
      - no flags give the current defaults (`127.0.0.1`, 3001, no origin);
      - `--port` wins over `PORT`, `PORT` wins over the default;
      - an invalid `PORT` (`abc`, `0`, `70000`) and an invalid `--host` (`localhost`, `999.1.1.1`) give startup
        errors;
      - `--public-origin` accepts `https://Demo.onrender.com` (stored lowercase) and `http://localhost:5173`, and
        rejects a path, a query, credentials, `ftp:`, and a missing scheme;
      - a trailing `/` is accepted and normalized away;
      - existing CLI messages, such as up to 12 games and an interval of at least 3, still throw.

      `tests/live-transport.test.ts` and `tests/stream.test.ts` pass unchanged.
- [x] **Step 2 - Origin check.** Export a pure `originCheck(port, publicOrigin)` from `server/routes/events.ts` that
      returns accept, reject, or malformed for an `Origin` value. Use it in the stream route, and pass it the bound
      port and public origin instead of the port alone.
      *Done when:* unit cases in `tests/stream.test.ts` cover:
      - accepted: an absent header, `http://localhost:<port>`, `http://127.0.0.1:<port>`, the exact public origin, and
        `HTTPS://DEMO.onrender.com` against `https://demo.onrender.com`;
      - rejected: the public host on another scheme or port, and `http://evil.example`;
      - malformed: `null`, `not a url`, and `file:///x`.

      An HTTP case through the in-process router shows 403 with the right log line for a foreign origin and for a
      malformed one, and 200 for the configured public origin, sent with `openStream` headers.
- [x] **Step 3 - `/healthz`.** Add the route in `server/index.ts` (or a small `server/routes/health.ts`) before Vite and
      the static files.
      *Done when:* a transport case in `tests/live-transport.test.ts` shows:
      - `/healthz` answers 200 `{"ok":true}` in live mode;
      - it adds no mock-upstream request (add a request counter or log to `tests/support/mock-upstream.ts` if none
        exists);
      - it still answers 200 after `MOCK_SCHEDULE=429` has halted polling.

      A playback-mode request also answers 200.
- [x] **Step 4 - Docs and full run.** Update the AGENTS.md Commands section as described in In scope.
      *Done when:* `npm run typecheck`, `npm run build`, and `npm test` pass, with browser tests passing or reported as
      skipped. A local `npm start -- --live --season E2026 --games <code> --public-origin http://localhost:3001` prints
      the extended startup line, and `/healthz` answers. That run is reported as observed. It does not use `--host
      0.0.0.0`, which would raise the Windows firewall prompt.

## Files / areas

- `server/options.ts` (new) - `parseOptions`, precedence, validation, npm guard
- `server/index.ts` - uses `parseOptions`; listen host and port; startup line; `/healthz` route (or
  `server/routes/health.ts`)
- `server/routes/events.ts` - `originCheck`; the stream route takes the bound port and public origin
- `tests/options.test.ts` (new); `tests/stream.test.ts`, `tests/live-transport.test.ts`,
  `tests/support/mock-upstream.ts` (request counter if needed)
- `AGENTS.md` - Commands

## Data / contracts

- CLI flags and precedence: see the table in In scope. Existing flags, messages, and defaults are unchanged.
- `GET /healthz` returns `200`, `application/json`, `{"ok":true}`, with `Cache-Control: no-store`.
- The stream route's 403 body stays `{ "error": "Forbidden origin" }`. There is one new log form,
  `stream rejected: malformed origin "<value>"`.
- No change to `shared/model.ts`, `/api/games`, or SSE event shapes.

## Testing

- Unit: `tests/options.test.ts`, plus the origin cases in `tests/stream.test.ts`.
- Transport: `/healthz` in `tests/live-transport.test.ts`.
- Full: `npm run typecheck`, `npm run build`, `npm test`. Browser tests skip without Chrome, Edge, or Chromium, and are
  reported as skipped. No Verify command is configured.
- Not covered: binding a non-loopback address and a real hosted run (feature 28).

## Notes for the AI

- Local behavior must stay identical when no new flag or `PORT` is set: the same bind, port, origins, startup line, log
  file, and recordings.
- `server/index.ts` uses the formatted multi-line style. The new module follows it.
- Tests keep binding `127.0.0.1`. Prove host precedence through `parseOptions` only; binding `0.0.0.0` on Windows can
  raise a Windows Defender Firewall prompt.
- Malformed-origin values come from request headers. Quote and truncate them before logging.


<!-- blueprint:completion {"schemaVersion":2,"specBytes":9006,"specSha256":"f905ebefefd65bc018ad594650777e3ccea4887d4b5398ed2e4c47daae922282","branch":"refs/heads/feature/hosting-configuration","head":"79defda31f46b696abe433e485d20bf99f65d724","baseRef":"refs/heads/main","baseCommit":"8e7bd27dc92bf6bca594ea98088ae52cccb64f63","sourceTree":"ff310a8145bc78ab9d1379183809bbc6ff22cb4b","landing":"local-merge","absentOptional":[]} -->

## Independent review

**Status:** passed
**Target commit:** 79defda31f46b696abe433e485d20bf99f65d724
**Base commit:** 8e7bd27dc92bf6bca594ea98088ae52cccb64f63
**Base ref:** main
**Spec hash:** f905ebefefd65bc018ad594650777e3ccea4887d4b5398ed2e4c47daae922282
**Prepared by:** claude
**Builder model:** claude-opus-5-5
**Requested reviewer:** claude
**Requested model:** runtime default (exact model not known until reviewer starts)
**Requested execution:** automatic
**Requested at:** 2026-11-10T16:35:00.317Z
**Workflow:** regular
**Check required:** no
**Reviewer adapter:** claude
**Reviewer model:** claude-opus-5-5
**Reviewer context:** fresh subagent
**Actual execution:** automatic
**Reviewed at:** 2026-11-10T16:45:03Z
**Scope:** current
**Lenses:** quality, security, performance, tests
**Verdict:** passed
**Check result:** not-required

### Commands

- `npm run typecheck`: pass
- `npm run build`: pass
- `node --import tsx --test tests/options.test.ts tests/stream.test.ts tests/live-transport.test.ts`: pass (26/26)
- `node --import tsx --test tests/http.test.ts tests/transport.test.ts tests/browser.test.ts`: pass (19/19; browser tests ran, none skipped)
- Loopback playback run `PORT=3917 node --import tsx server/index.ts --production --public-origin http://localhost:3917/` with curl probes: pass (startup line, `/healthz`, 403s observed; server stopped afterwards)
- `npm run env --no-log --no-record --host … --public-origin … --port …` in a scratch package (offline): run to confirm which `npm_config_*` names npm sets
- `npm test` (full suite): not run; the untouched unit test files were not executed in this pass

### Evidence

- Freshness checked before and after review: HEAD = target, `git merge-base main HEAD` = base, raw SHA-256 of `current-feature.md` = spec hash, only `review.md` and `findings.md` differ.
- Whole delta reviewed: `server/options.ts` (new), `server/index.ts`, `server/routes/events.ts`, `tests/options.test.ts` (new), `tests/stream.test.ts`, `tests/live-transport.test.ts`, `tests/support/mock-upstream.ts`, `AGENTS.md`, planning docs (`build-plan.md`, `project-plan.md`, `project-overview.md`, `reference/unattended-hosting.md`, spec), and `NOTES.txt` deletion. The implementation matches spec §In scope and design §4/§5 (`/healthz`).
- Runtime: the startup line read `listening on 127.0.0.1:3917 · public origin http://localhost:3917` (`PORT` honored, trailing `/` normalized). `/healthz` returned 200 `{"ok":true}` with `Cache-Control: no-store`. A foreign Origin got 403 and the log line `stream rejected: origin http://evil.example (open http://localhost:3917)`. `Origin: null` got 403 and the log line `stream rejected: malformed origin "null"`.
- `/healthz` is registered before `/api`, Vite, and static files. The transport test shows no added mock-upstream requests and 200 after a schedule 429.
- Tests: there are no skipped or focused tests in the changed files. Assertions check exact values, statuses, and log text.

### Findings

- F-01 [P3] open - a rejected parsable origin is logged raw and unbounded (server/routes/events.ts:81)
- F-02 [P3] open - the npm-consumed guard misses `--no-log`/`--no-record` (server/options.ts:62; pre-existing gap)

### Remaining risk

- Full `npm test` was not run. Only the six test files that start the server or cover the changed modules were run.
- Binding a non-loopback address (`--host 0.0.0.0`) and a real hosted run were not exercised, by design (feature 28).
- Dev mode (Vite middleware) on a non-loopback host would expose the Vite dev server. The documented hosting command uses `npm start` (production), so this is not a current requirement.
- On a public host, event streams without an Origin header are accepted with no per-client connection limit. This is accepted by the design (public data). Limits are not in 27a.
- Lint and Verify are not configured, so they are unavailable.
