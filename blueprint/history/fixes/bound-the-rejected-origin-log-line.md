# Fix: Bound the rejected-origin log line

**Type:** Fix
**Status:** verified
**Branch:** fix/bound-the-rejected-origin-log-line
**Fixes:** F-01

## The problem

`server/routes/events.ts:81` logs a rejected but parsable `Origin` header raw, path and all, with no length limit.
Malformed values are already JSON-quoted and capped at 100 characters, but a foreign `http(s)` origin with a long path
goes into stdout and the log file in full. The review measured an 8,099-byte line from one request, and Node accepts
headers up to about 16 KB. Once the server binds a public address (27a hosting, feature 28), any client can inflate the
log this way. CR and LF are rejected by Node, so lines cannot be injected; the problem is size only.

## The fix

Log the normalized origin instead of the raw header: `new URL(origin).origin`. That value is scheme, host, and port
only, which is all a browser's `Origin` ever carries. Cap it at 100 characters as well, because a hostname itself can
be long. The line keeps its current form, `stream rejected: origin <origin> (open <expected>)`, so existing log checks
still match.

Must not change:

- which origins are accepted or refused (`originCheck` stays as it is);
- the 403 body `{ "error": "Forbidden origin" }`;
- the malformed-origin line (already quoted and capped).

No new helper or option: the normalization happens where the line is built.

## Build steps

- [x] **Step 1 - Normalize and cap the rejected origin in the log.** In the stream route, build the rejection line from
      `new URL(origin).origin`, cut to 100 characters. A rejected value always parses, because unparsable ones are
      classed `malformed`.
      *Done when:* the HTTP case in `tests/stream.test.ts` also sends `Origin: http://evil.example/` followed by an
      8,000-character path, and a foreign origin with a 300-character hostname. It then asserts that:
      - both requests get 403;
      - the first logs exactly `stream rejected: origin http://evil.example (open https://demo.onrender.com)`;
      - the second logs at most 100 characters of origin.

      The existing assertions in that case and the origin unit tests still pass, as does
      `node --import tsx --test tests/stream.test.ts tests/live-transport.test.ts`. Then `npm run typecheck`,
      `npm run build`, and `npm test` pass.

## Verify

- `node --import tsx --test tests/stream.test.ts` shows the new assertions passing.
- By hand, with `npm start -- --public-origin https://demo.example` running:
  `curl.exe -i -H "Origin: https://evil.example/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa" http://localhost:3001/api/games/E2026/48/events`
  returns 403. The server terminal shows `stream rejected: origin https://evil.example (open https://demo.example)`,
  without the path.


<!-- blueprint:completion {"schemaVersion":2,"specBytes":2778,"specSha256":"6aa7642068fea519fbfc1d2b5092335d178524da5cef38b68ee0b7321de5e695","branch":"refs/heads/fix/bound-the-rejected-origin-log-line","head":"3c86d271088ac43ba39fb2d184cf498a409153d1","baseRef":"refs/heads/main","baseCommit":"b07c4221bea76d465a6596f21c21df25a885e98f","sourceTree":"0edcfc0d3ab4ad7c629cddd59956dfea198661c6","landing":"local-merge","absentOptional":[]} -->

## Findings

### bound-the-rejected-origin-log-line/F-01 [P3] closed - A rejected stream origin is logged raw and unbounded

**File:** server/routes/events.ts:81
**Found:** 2026-11-10 by /audit independent (scope: current; lens: security)
**Why it matters:** A malformed `Origin` is JSON-quoted and capped at 100 characters, but a parsable foreign
http(s) value goes into the log line in full, path included. When the server binds a public address, any client can
send one. A probe with `Origin: http://evil.example/` plus an 8,000-character path produced an 8,099-byte log line
for each request. Node accepts headers up to about 16 KB. Node rejects CR and LF in header values, so this cannot
inject log lines. It only inflates stdout and the log file. The spec keeps "today's log line", so no contract is
broken.
**Suggested fix:** Log the normalized `new URL(origin).origin`, which `originCheck` already computes. For example,
`originCheck` could return it, or the rejected value could get the same quote and 100-character cap. This still
matches the `stream rejected: origin <origin> …` form. No current requirement would be lost.
**Resolution:** Fixed on fix/bound-the-rejected-origin-log-line: the rejection line logs `new URL(origin).origin` cut to 100 characters; covered by the long-path and long-host cases in tests/stream.test.ts. Awaiting re-review.
Closed 2026-11-10 by /audit independent (scope: current; lenses: quality, security, performance, tests) at
3c86d27: server/routes/events.ts:83 now logs `new URL(origin!).origin.slice(0, 100)`. A `reject` result only follows a
successful parse with an http(s) protocol (events.ts:29-35), so the second parse cannot throw. URL.origin drops the
path, query, fragment, and credentials and punycodes the host, so only scheme, host, and port reach the log, capped at
100 characters. The malformed branch, the accept/reject decision, and the 403 body are unchanged. The new
tests/stream.test.ts assertions (8,000-character path logged as `http://evil.example`, 312-character host cut to 100,
every rejection line under 250 characters) pass, as do `npm run typecheck`, `npm run build`, and `npm test` (225/225).

## Independent review

**Status:** passed
**Target commit:** 3c86d271088ac43ba39fb2d184cf498a409153d1
**Base commit:** b07c4221bea76d465a6596f21c21df25a885e98f
**Base ref:** main
**Spec hash:** 6aa7642068fea519fbfc1d2b5092335d178524da5cef38b68ee0b7321de5e695
**Prepared by:** claude
**Builder model:** claude-opus-5-5
**Requested reviewer:** claude
**Requested model:** runtime default (exact model not known until reviewer starts)
**Requested execution:** automatic
**Requested at:** 2026-11-10T17:34:57.132Z
**Workflow:** regular
**Check required:** no
**Reviewer adapter:** claude
**Reviewer model:** claude-opus-5-5
**Reviewer context:** fresh subagent
**Actual execution:** automatic
**Reviewed at:** 2026-11-10T17:44:40Z
**Scope:** current
**Lenses:** quality, security, performance, tests
**Verdict:** passed
**Check result:** not-required

### Commands

- `git rev-parse HEAD`, `git merge-base main HEAD`, `sha256sum blueprint/context/current-feature.md`, `git status --porcelain --untracked-files=all`: pass (HEAD, merge base, and spec hash match the request; only review.md and findings.md differ)
- `npm run typecheck`: pass
- `npm run build`: pass
- `node --import tsx --test tests/stream.test.ts tests/live-transport.test.ts tests/transport.test.ts tests/http.test.ts`: pass (24/24)
- `npm test`: pass (225/225, 0 skipped)

### Evidence

- Delta b07c422..3c86d27 touches server/routes/events.ts, tests/stream.test.ts, and the spec only.
- server/routes/events.ts:83 logs `new URL(origin!).origin.slice(0, 100)`; `reject` is returned only after a successful parse with an http(s) protocol (events.ts:29-35), so the log-time parse cannot throw.
- A local `node -e` probe confirmed URL.origin drops path, query, fragment, and userinfo and punycodes hosts.
- Malformed branch, accept/reject decision, and the 403 body are unchanged; tests/transport.test.ts still matches the spawned-server rejection line.
- New stream.test.ts assertions cover the 8,000-character path, the 312-character host cut to 100, and the per-line length bound.
- No em dashes in the delta; server/options.ts (F-02) is untouched.

### Findings

- F-01 [P3] closed (repair verified)
- F-02 [P3] open (unchanged; not affected by this delta)
- No new findings

### Remaining risk

- The manual curl step in the spec's Verify section was not run (Check not required; no server was started on a configured public origin).
- blueprint/reference/unattended-hosting.md still says a mismatched origin is "logged as today"; it does not mention that only the normalized, capped origin is logged. Documentation only.
