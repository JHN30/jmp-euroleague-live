# Fix: Separate test database from live database

**Type:** Fix
**Status:** verified
**Branch:** fix/separate-test-database-from-live-database

## The problem

`tests/database.test.ts` takes its database from `LOCAL_DB_URL` (the environment or `backend/.env`, line 25), the same
URL the user's local `--live` runs write to (`DB_TARGET=local`). Every database test drops and recreates the `live`
schema there.

On 2026-11-24 test runs during a game night wiped a running collection twice:
- **21:00 UTC:** the run exited with "Collector lease lost: a write found another instance holds it";
- **22:33 UTC:** the next run failed with `relation "live.collector_lease" does not exist`.

Both restarts then restored 0 games, because the stored rows were gone. The README already warns that `npm test` clears
local `live` data, but nothing stops it from happening during a live run.

## The fix

Tests get their own database, and can never use the live run's.

- **Test database setting.** `tests/database.test.ts` reads `TEST_DB_URL` (environment first, then `backend/.env`,
  parsed the same way it reads it today) and never `LOCAL_DB_URL` or `DB_URL`. Without `TEST_DB_URL`, the database
  tests skip with "TEST_DB_URL is not set (backend/.env)".
- **Guards before anything is dropped.** Keep the existing local-host and no-`host`-parameter checks, renamed to
  `TEST_DB_URL`. Add one more: refuse when `TEST_DB_URL` names the same database as `LOCAL_DB_URL` or `DB_URL` (when
  set), comparing host, port (default 5432), and database name. The error says the tests drop `live` and need a
  database of their own.
- **Spawned servers** keep receiving the test URL as their `LOCAL_DB_URL` with `DB_TARGET=local`, as today. The server
  itself is unchanged: `backend/src/db/env.ts` still reads only `DB_TARGET`, `DB_URL`, and `LOCAL_DB_URL`.
- **Docs.**
  - The README testing note and the AGENTS.md Commands "Test" and "Database" lines: the tests use `TEST_DB_URL` (a
    separate local database, created once by the user), skip without it, and never touch the database live runs use.
  - The `database.test.ts` header comment.
  - The README note that `npm test` clears local `live` data, which no longer holds.
- **Not in this fix:** creating databases automatically, a new dependency, or changes to the live run's database
  handling.

**Your one-time step, outside the code** (I never read or edit `backend/.env`):
1. Create an empty local database, for example `createdb jmp_live_test`, or `CREATE DATABASE jmp_live_test;` in psql.
2. Add `TEST_DB_URL=postgresql://<user>:<password>@localhost:5432/jmp_live_test` to `backend/.env`.

The tests create the `live` schema there themselves.

## Build steps

- [x] 1. Switch `tests/database.test.ts` to `TEST_DB_URL` with the guards above, and update the docs.
  **Done when:**
  - `npm run typecheck` passes;
  - with `TEST_DB_URL` unset and `LOCAL_DB_URL` set (for example in the environment), every database test skips,
    giving the new reason;
  - with `TEST_DB_URL` set to the same URL as `LOCAL_DB_URL`, the file stops at the guard before any test connects;
  - `grep -n "LOCAL_DB_URL" tests/database.test.ts` shows only the values passed to spawned servers and the guard
    comparison;
  - once the user has added `TEST_DB_URL`, `node --import tsx --test tests/database.test.ts` passes against the new
    database, and the live database's `live` schema is untouched (its row counts before and after are equal). This
    runs only when no live collection is running.

## Verify

- The skip and guard checks above, with environment overrides, no live run active.
- After the user's one-time step: the full database test file passes on `jmp_live_test`, and `npm run db:migrate` is
  no longer needed after `npm test` for the live database.


<!-- blueprint:completion {"schemaVersion":2,"specBytes":3793,"specSha256":"3d39398b5dba78c12a48c9d8e9e0f4bb4dafe362a9af24cdef44f67d52cf543e","branch":"refs/heads/fix/separate-test-database-from-live-database","head":"5c0ced91765b059ebb7a07f79ea4474adbeede2e","baseRef":"refs/heads/main","baseCommit":"5c0ced91765b059ebb7a07f79ea4474adbeede2e","sourceTree":"031b1d8964bdb671b453632a60d63492b2a7410f","landing":"local-merge","absentOptional":[]} -->
