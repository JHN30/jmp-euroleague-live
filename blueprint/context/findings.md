# Findings

> **Generated file.** The findings ledger: review findings raised by `/audit`
> against the work in progress, each with a durable ID, severity (P0-P3), and
> status. `/implement` marks repaired findings `fixed`, a later `/audit` pass
> moves them to `closed`, and `/complete` refuses to land while any P0 or P1
> finding is `open` or `fixed`, then archives resolved findings with the work
> and resets this file.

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
