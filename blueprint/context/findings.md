# Findings

> **Generated file.** The findings ledger: review findings raised by `/audit`
> against the work in progress, each with a durable ID, severity (P0-P3), and
> status. `/implement` marks repaired findings `fixed`, a later `/audit` pass
> moves them to `closed`, and `/complete` refuses to land while any P0 or P1
> finding is `open` or `fixed`, then archives resolved findings with the work
> and resets this file.

### F-01 [P3] open - A rejected stream origin is logged raw and unbounded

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
**Resolution:**

### F-02 [P3] open - The npm-consumed guard misses `--no-log` and `--no-record`

**File:** server/options.ts:62
**Found:** 2026-11-10 by /audit independent (scope: current; lens: quality)
**Why it matters:** npm stores a consumed `--no-log` as `npm_config_log=""` and `--no-record` as
`npm_config_record=""`. This was checked with `npm run` in a scratch package, with no network. The guard only
looks up `npm_config_no-log` and `npm_config_no_log`, so a misplaced `--no-log` or `--no-record` (before `--`) is
dropped without warning, and logs or recordings are written anyway. This gap predates the feature and was moved
into the new module unchanged. The new flags (`--host`, `--port`, `--public-origin`) are caught correctly. It
matters more once `--no-log --no-record` are part of the documented hosting command.
**Suggested fix:** For `--no-<x>` flags, also check `npm_config_<x>`, and add one case to `tests/options.test.ts`.
No current requirement would be lost.
**Resolution:**
