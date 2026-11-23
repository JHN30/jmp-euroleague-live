# Feature: Database foundation

**From build-plan:** feature 32
**Build attempt:** 1
**Branch:** feature/database-foundation
**Status:** verified

## Goal

Give the backend a Postgres connection and a pipeline for reviewed migrations, all confined to one `live` schema in the main JMP database. That database is Neon when hosted and a local Postgres for development and tests. Feature 33 then adds the live data tables on top of this.

- A `--live` run with a database URL connects at startup to the database `DB_TARGET` selects. It refuses to poll if that database is unreachable or has migrations that have not been applied yet.
- Without a URL for the selected target, and in playback, everything runs in memory exactly as today.
- No game data is stored yet.

## In scope

1. **Dependencies** in `backend/`, at the main project's versions:
   - runtime: `pg` `^8.23.0`, `drizzle-orm` `^0.45.2`, `dotenv` `^17.4.2`;
   - dev: `drizzle-kit` `^0.31.10`, `@types/pg` `^8.23.1`.
2. **Configuration.** The user's `backend/.env` (git-ignored) follows the structure of their `backend/.env.example`.
   - **Read from it:** exactly three variables, `DB_TARGET`, `DB_URL` and `LOCAL_DB_URL`.
     - They are parsed with `dotenv` from the backend package folder, not the working directory.
     - Real environment variables win, such as Render secrets or test overrides.
     - The parse does not inject into `process.env`. The file's other keys (`PORT`, `NODE_ENV`, `FRONTEND_URL`, `LOCAL_DB_SCHEMA`) are ignored, so the backend and the dev launcher keep agreeing on the port.
   - **`DB_TARGET`** is `neon` (the default, and what Render uses) or `local`.
     - `neon` uses `DB_URL`; `local` uses `LOCAL_DB_URL`.
     - Any other value stops a `--live` run or `db:migrate` with exit code 1 and a message naming the allowed values.
     - An empty URL for the selected target means no database.
   - **`LOCAL_DB_URL`** is also the database the database tests use.
   - **The example file:** the user's `backend/.env.example` stays local, untracked and unchanged, at the user's request. The README documents the three variables instead.
3. **One `live` schema.**
   - `backend/src/db/schema.ts` declares `pgSchema("live")` and nothing else yet. Tables arrive in 33 and the collector lease in 35.
   - Every object this project creates lives in `live`, including drizzle's migration record table, `live.__drizzle_migrations`. No `drizzle` or other schema is ever created in the shared database.
4. **Migrations.**
   - **`backend/drizzle.config.ts`:**
     - dialect `postgresql`;
     - schema file `src/db/schema.ts`, output folder `drizzle/`;
     - `schemaFilter: ["live"]`;
     - migrations table `__drizzle_migrations` in schema `live`;
     - credentials from the URL `DB_TARGET` selects, read from `backend/.env`.
   - **`npm run db:generate`** runs drizzle-kit generate. It writes SQL into `backend/drizzle/`, which is committed and reviewed by hand.
   - **`npm run db:migrate`** applies pending migrations with drizzle-orm's migrator, through the same `migrateDatabase` code the tests use.
     - It migrates the database `DB_TARGET` selects, prints the target (`neon` or `local`) and its host, then prints how many migrations it applied.
     - Without a URL for that target, it stops with a message naming the variable and `backend/.env`.
   - **The first migration** creates the schema as `CREATE SCHEMA IF NOT EXISTS "live"`, because the migrator creates the schema for its record table before it runs any migration.
   - **No push:** there is no `push` script, and the docs say never to run `drizzle-kit push` against the shared database.
5. **Startup in `--live`.**
   - **The selected target has a URL:** open one `pg` pool, check the connection, and compare the migrations in `backend/drizzle/` with those recorded in `live.__drizzle_migrations`.
     - **All applied:** log `Database: connected · <target> · <host> · live schema · <n> migrations applied` and start. The log shows the host name only, never the URL or password.
     - **Unreachable or authentication failed:** stop before listening or polling, with exit code 1 and `Database unreachable: <driver message without the URL>`.
     - **Pending migrations**, including a database where `live` does not exist yet: stop with exit code 1 and `Database has <n> pending migrations: run npm run db:migrate`.
   - **No URL for the selected target:** log `Database: none (in memory only)` and run as today.
   - **Playback** (no `--live`) never opens a connection, whatever `.env` holds. **`--help`** opens nothing.
6. **Shutdown.** On SIGINT or SIGTERM the pool closes after the HTTP server and streams close, so the process exits as it does today.
7. **`/healthz` and `/api/status`** make no database calls, as today. A test checks that `/healthz` answers in a live run with a database.
8. **Tests stay database-free by default.** The test server spawner passes `DB_URL: ""` and `LOCAL_DB_URL: ""` unless a test supplies one. A developer's `backend/.env` therefore never makes the existing suite connect to Neon or the local database.
9. **Docs:**
   - README: a Database section covering `.env` and `DB_TARGET`, generating, reviewing and applying migrations, never using push, and the startup behavior;
   - AGENTS.md Commands: `db:generate`, `db:migrate`, `DB_TARGET`, and the tests' use of `LOCAL_DB_URL`;
   - `coding-standards.md` Project Structure;
   - the root `package.json` delegates `db:generate` and `db:migrate` to the backend.

## Out of scope

- **Later features:**
  - any table, write, or read of game data (33);
  - restart recovery and finished games from the database (34);
  - the collector lease (35);
  - Render configuration and running migrations on deploy (28).
- **Other database use:** in playback, from the page, or in `/api/status`.
- **Connection handling after startup:** pool tuning, retries and reconnects. No queries run after startup in 32.
- **Database setup:** creating the local database or Neon roles. The user provides both connection strings.
- **The main app's settings:** `LOCAL_DB_SCHEMA` and the rest. This project's schema is always `live`.

## Build loop

- `workflow.stepReview: feature`, `workflow.checkpointCommits: disabled`: build every step, then present one review packet.
- While iterating, run narrow checks: `npm run typecheck` or one test file.
- There is no declared Verify command, so the final gate is `npm run typecheck`, `npm run lint`, `npm run build` and `npm test`.
- The database tests run only when `LOCAL_DB_URL` is set. When it is not, the packet says they were skipped, and the user runs them.
- `/complete` makes the feature commit.

## Build steps

- [x] 1. **Dependencies, configuration, and the schema.**
  - Add the five packages to `backend/package.json` and install from the root: edit the file, then run `npm install`. (`npm install -w` crashes in this checkout; that is finding F-05.)
  - Add `backend/src/db/schema.ts`.
  - Add `backend/src/db/env.ts`:
    - `databaseConfig(env)` reads the three variables from `backend/.env` in the package folder, with the real environment winning;
    - it returns `{ target, url }`, or throws a clear error for an invalid `DB_TARGET`.
  - Add focused unit tests for the target selection in `tests/db-env.test.ts`.
  - Add `backend/drizzle.config.ts`.
  - Check that drizzle-orm and drizzle-kit typecheck and load under TypeScript 7 and in the compiled build.
  - **Done when:**
    - `npm run typecheck` and `npm run build` pass;
    - `backend/dist` contains the db modules;
    - `git check-ignore backend/.env` still matches;
    - the unit tests show `neon` as the default, `local` selecting `LOCAL_DB_URL`, an invalid target rejected, and the real environment winning over the file.
- [x] 2. **First migration and `migrateDatabase`.**
  - Run `db:generate` to produce the schema-only migration. Review it, and make its statement `CREATE SCHEMA IF NOT EXISTS "live"`.
  - Add `backend/src/db/migrate.ts`:
    - `migrateDatabase(url)` uses migrations schema `live` and table `__drizzle_migrations`;
    - `pendingMigrations(pool)` compares `drizzle/` with the record table, and treats a missing record table as all pending.
  - Add `backend/scripts/migrate.ts` behind `npm run db:migrate`.
  - Add `tests/database.test.ts`:
    - it is skipped without `LOCAL_DB_URL`;
    - it refuses any host other than `localhost`, `127.0.0.1` or `::1`;
    - it drops `live` (cascade) before and after.
  - The test checks that:
    - on an empty database, the pending count equals the number of migrations;
    - `migrateDatabase` creates `live` and `live.__drizzle_migrations`;
    - a second run applies nothing, and the pending count is then zero;
    - no schema other than `live` was added (schema list compared before and after).
  - **Done when:**
    - with `LOCAL_DB_URL` set, `node --import tsx --test tests/database.test.ts` passes, and without it the test reports skipped;
    - `npm run db:migrate` with no URL for its target exits 1 with the `backend/.env` message.
- [x] 3. **Startup and shutdown.**
  - In `backend/src/index.ts`, for `--live` only, read the database config:
    - with a URL for the selected target: open the pool, check the connection and pending migrations before the server listens, and log the result. Stop with exit code 1 for an invalid target, an unreachable database or pending migrations, as specified;
    - without one: log the in-memory line;
    - on shutdown: close the pool.
  - The test spawner passes `DB_URL: ""` and `LOCAL_DB_URL: ""` by default.
  - Tests in `tests/database.test.ts`; the database ones skip without `LOCAL_DB_URL`, and pass it to the server with `DB_TARGET=local`:
    - a `--live` server with no URL logs the in-memory line and serves;
    - an invalid `DB_TARGET` stops a `--live` run with exit code 1;
    - with an unreachable URL (a closed local port) it exits 1 with `Database unreachable`, and the log holds no password;
    - with the local database unmigrated it exits 1 and names the pending count;
    - with it migrated it logs `connected`, `/healthz` answers, and SIGTERM exits with the pool closed;
    - playback with an unreachable URL starts normally.
  - **Done when:** those tests pass (the database ones with `LOCAL_DB_URL`), and `npm test` passes without it.
- [x] 4. **Docs.**
  - Update the README Database section and AGENTS.md Commands.
  - In `coding-standards.md` Project Structure, add `backend/src/db/`, `backend/drizzle/` and `drizzle.config.ts`.
  - Add the root `package.json` scripts.
  - **Done when:** the docs name `DB_TARGET`, `DB_URL` and `LOCAL_DB_URL`, generating, reviewing and applying migrations, never using push, and the startup behavior; and the full gate passes.
- [x] 5. **Repair the independent review's findings (F-06 to F-09).**
  - **F-06 (P1):** install the SIGINT/SIGTERM handlers before the startup database check. `shutdown` closes the server only when it is listening. After the check, a stop that already began ends the pool and skips `listen`, so nothing is served or polled.
  - **F-07:** report a driver error by its message, then the first inner error of an `AggregateError`, then its code (`errorText` in `env.ts`), in startup and `db:migrate`.
  - **F-08:** the test guard also refuses a `host` or `hostaddr` query parameter.
  - **F-09:**
    - the spawner names the exit code, and the failing-start tests assert exit code 1;
    - the connected test stops gracefully and must exit within 5 s;
    - a new test sends a stop during a startup check delayed by a proxy, and asserts exit code 0 with nothing served.
  - **Done when:** `tests/database.test.ts` and `tests/db-env.test.ts` pass with `LOCAL_DB_URL`, the F-06 test fails against the previous `index.ts`, and the full gate passes.

## Files / areas

- `backend/package.json`, root `package.json` and `package-lock.json`
- New: `backend/drizzle.config.ts` and the generated `backend/drizzle/`
- New: `backend/src/db/schema.ts`, `backend/src/db/env.ts`, `backend/src/db/migrate.ts`, `backend/scripts/migrate.ts`
- Changed: `backend/src/index.ts`
- `tests/support/server.ts`, and the new `tests/database.test.ts` and `tests/db-env.test.ts`
- `README.md`, `AGENTS.md`, `blueprint/context/coding-standards.md`

## Data / contracts

- **Postgres objects created:**
  - schema `live`;
  - table `live.__drizzle_migrations`, drizzle's own, with `id`, `hash` and `created_at`.

  Nothing outside `live` is created, altered or read.
- **Environment:**
  - `DB_TARGET` is `neon` (the default) or `local`.
  - `DB_URL` (Neon, with `sslmode=require`) and `LOCAL_DB_URL` are standard Postgres connection strings.
  - An unset or empty URL for the selected target means none.
  - Real environment variables win over `backend/.env`. No other key in the file is read.
- **Startup output**, on stdout and in the live log:
  - `Database: none (in memory only)`, or
  - `Database: connected · <target> · <host> · live schema · <n> migrations applied`, showing the host name only.

  Error messages never print the URL, user or password.
- **Exit codes:**
  - `--live` exits 1 for an invalid `DB_TARGET`, an unreachable database, or pending migrations;
  - `db:migrate` exits 1 for an invalid target, no URL for its target, or a failed migration, and 0 otherwise.

## Testing

- **`tests/db-env.test.ts`** runs under `npm test`: target selection and precedence, with no database needed.
- **`tests/database.test.ts`** runs under `npm test`.
  - The no-URL, invalid-target and playback cases always run.
  - The migration and connected cases need `LOCAL_DB_URL` and skip without it.
  - The local-host guard runs before any drop.
  - **These tests drop and recreate `live` in the `LOCAL_DB_URL` database,** so `npm test` clears `live` data left by local `--live` runs with `DB_TARGET=local`. Other schemas, such as the main app's `gold`, are never touched.
- **The existing suite** runs unchanged and never connects, because the spawner defaults both URLs to `""`.
- **Not tested here: Neon itself.** After review, the user runs `npm run db:migrate` with `DB_TARGET=neon` and one `--live` run. That is manual evidence, not a test.

## Notes for the AI

- **Secrets:** never read, print or commit `backend/.env`; refer to its variables only by name. Run nothing against `DB_URL` (Neon) during implementation; database work uses `LOCAL_DB_URL` only.
- **`.env` parsing:** use `dotenv.parse` on the file's bytes, not `config()`, so nothing is injected into `process.env` and dotenv prints no banner. A missing file means no values.
- **Migrator:**
  - drizzle-orm's pg migrator takes `migrationsSchema` and `migrationsTable`;
  - `readMigrationFiles` from `drizzle-orm/migrator` lists the folder's migrations (hash and `folderMillis`) for the pending check;
  - resolve the `drizzle/` folder from the backend package root (`packageRoot` in `index.ts`), so both source and compiled runs find it.
- **Error messages:** use only the driver's `message` and `code`. A `pg` connection error can include the host, which is fine, but never echo the connection string.
- **Keep `index.ts` changes small:** one awaited check before `server.listen`, and one `await pool.end()` in `shutdown`. Top-level await is available, since the backend is ESM.
- **Local-host guard:** this is what stops a test from dropping `live` on Neon. Parse the URL with `new URL()` and compare the hostname.


<!-- blueprint:completion {"schemaVersion":2,"specBytes":15427,"specSha256":"aead1f0682cf446955025f5d6512519c43147283dc9a803823ec712984635e31","branch":"refs/heads/feature/database-foundation","head":"11de2955e50462ff10ee47684a13be45485f7ab5","baseRef":"refs/heads/main","baseCommit":"00c0185074bcd65100247ce8565b1b9f804c22ef","sourceTree":"168294d4aa117024c8d795a67d3eecba66c9b283","landing":"local-merge","absentOptional":[]} -->

## Findings

### 32/F-06 [P1] closed - A stop signal during the startup database check is lost, and the server then starts and ignores every later SIGINT/SIGTERM

**File:** backend/src/index.ts:181
**Found:** 2026-11-23 by /audit independent (scope: current; lens: quality)
**Why it matters:** `await openDatabase(...)` (line 181) is the first await before `server.listen` (line 192), so a
`--live` run now spends up to the 10 s connect timeout (a Neon cold start, a slow network) with the signal handlers
already installed. If SIGINT or SIGTERM arrives in that window, `shutdown` (line 220) sets `stopping = true`, aborts the
poller, and calls `server.close()` on a server that is not listening yet; `database` is still null, so no pool is ended.
When the check then succeeds, startup carries on: the server listens, logs `Database: connected ...`, and the pool stays
open. Every later Ctrl+C or SIGTERM returns at `if (stopping) return`, so the process can only be killed. Reproduced
locally: a `--live` server pointed through a 4 s delaying TCP proxy at the migrated local database got the test
spawner's IPC `shutdown` (which emits SIGTERM) at 1.5 s; 9 s later it had not exited and `/healthz` answered 200, with
`JMP Live · LIVE`, `Database: connected · local · 127.0.0.1 ...` and `Games E2026:48` logged after the stop. This breaks
the spec's shutdown contract ("the process exits as it does today"); before this feature there was no await before
`listen`, so the window did not exist.
**Suggested fix:** After the awaited check, stop instead of starting when a shutdown already began, for example
`if (stopping) { await database?.pool.end(); process.exit(0); }` before `server.listen`, or have `shutdown` exit directly
when the server is not yet listening (and end the pool once `openDatabase` resolves). Add a test that sends the stop
during a delayed check. Nothing current is lost.
**Resolution:** Fixed 2026-11-23 (feature 32, step 5): the SIGINT/SIGTERM handlers are installed before the startup database check, `shutdown` closes the server only when it is listening, and after the check a stop that already began ends the pool and skips `listen` (backend/src/index.ts). Test: tests/database.test.ts "a stop during the startup database check..." holds the connection 3 s through a proxy, sends the stop at 1 s, and asserts exit code 0, no `JMP Live`/`Database: connected` line, and no listener; it fails against the previous index.ts (still running 10 s after the stop). Closed 2026-11-23 by /audit independent (scope: current; all lenses): re-reviewed backend/src/index.ts: the handlers are installed at lines 193-194, before the check at 198-205; `shutdown` closes the server only when it is listening (190); a stop during the check ends the pool and skips `listen` (207). No double `pool.end()` (lines 201-208 run synchronously after the await), and `--host` is always an IP literal, so there is no new listen-before-bind window. The test "a stop during the startup database check ends the run without serving or polling" passed in this review (exit 0, no listener).

### 32/F-07 [P3] closed - An unreachable `localhost` database is reported as `Database unreachable: AggregateError`

**File:** backend/src/db/migrate.ts:61
**Found:** 2026-11-23 by /audit independent (scope: current; lens: quality)
**Why it matters:** For a host that resolves to several addresses (`localhost` gives `::1` and `127.0.0.1`), Node's
connect fails with an `AggregateError` whose `message` is empty, so `e.message || String(e)` prints only
`AggregateError`; the `code` (`ECONNREFUSED`) is dropped. Probed: `openDatabase("postgresql://u:<pw>@localhost:1/db")`
throws `Database unreachable: AggregateError`, while the same URL with `127.0.0.1` gives `connect ECONNREFUSED
127.0.0.1:1`. A stopped local Postgres on the usual `localhost` URL therefore gives no hint of the cause. The spec's notes
say to use the driver's `message` and `code`. `db:migrate` has the same message path (backend/scripts/migrate.ts:15).
**Suggested fix:** Build the text from `message`, then `code`, then the first inner error's message (for example
`e.message || (e as { code?: string }).code || (e as AggregateError).errors?.[0]?.message`), still passed through
`redact`. Nothing current is lost.
**Resolution:** Fixed 2026-11-23 (feature 32, step 5): `errorText` (backend/src/db/env.ts) uses the message, then the first inner error of an AggregateError, then the code; used by `openDatabase` and `db:migrate`, still redacted. Test: a `localhost:1` URL now reports `Database unreachable: connect ECONNREFUSED ...`. Closed 2026-11-23 by /audit independent (scope: current; all lenses): re-reviewed `errorText` (backend/src/db/env.ts:58-63) and both callers (backend/src/db/migrate.ts:61, backend/scripts/migrate.ts:15); the localhost test passed, and a `db:migrate` probe with a `localhost:1` URL printed `Migration failed: connect ECONNREFUSED ::1:1` without the password. The doc comment's stale fallback order is tracked separately as F-10.

### 32/F-08 [P3] closed - The test local-host guard checks the URL host, but pg honours a `host` query parameter

**File:** tests/database.test.ts:19
**Found:** 2026-11-23 by /audit independent (scope: current; lens: security)
**Why it matters:** The guard is what keeps the database tests from dropping `live` on a remote database. It compares
`new URL(localUrl).hostname`, but `pg` parses connection strings with `pg-connection-string`, which lets a `host` query
parameter override the authority. Probed: for `postgresql://u:p@localhost:5432/db?host=remote.example.com`, `new URL`
gives `localhost` and `pg-connection-string` gives `remote.example.com`, so such a `LOCAL_DB_URL` passes the guard and
the tests drop `live` cascade on the remote host. The trigger is contrived (a Neon URL does not have this shape), hence P3.
**Suggested fix:** Check the host `pg` will actually use: `parse(localUrl).host` from `pg-connection-string` (installed with
`pg`), or also reject any URL with a `host` search parameter. Nothing current is lost.
**Resolution:** Fixed 2026-11-23 (feature 32, step 5): the test guard (`checkLocal` in tests/database.test.ts) also refuses any `host` or `hostaddr` query parameter, case-insensitively; a unit test covers a Neon host, both parameters, and the three local forms. Closed 2026-11-23 by /audit independent (scope: current; all lenses): re-reviewed `checkLocal` (tests/database.test.ts:24-31): `host`/`hostaddr` query parameters are refused in any case, and other override shapes (multi-host `a,b`, percent-encoded or upper-case hosts, socket paths, an empty host) fail the hostname set; every destructive helper goes through `local()`. The guard's unit test passed.

### 32/F-09 [P3] closed - Database startup tests do not assert exit code 1 or a graceful pool close

**File:** tests/database.test.ts:37
**Found:** 2026-11-23 by /audit independent (scope: current; lens: tests)
**Why it matters:** `failedStart` only checks that the spawner threw `Server did not start`, which it does for any exit
code, so the spec's "exits with code 1" for an invalid `DB_TARGET`, an unreachable database and pending migrations is
not asserted (verified manually in this review: both the invalid-target and unreachable cases exit 1). The connected
test's `server.stop()` (line 116) uses the default `child.kill('SIGTERM')`, which is a forced kill on Windows, and on
POSIX the process would still exit within the pool's 10 s idle timeout without `pool.end()`, inside the 90 s test
timeout, so the test cannot detect a missing pool close. Nothing covers a signal during the startup check (F-06).
**Suggested fix:** Expose the child's exit code from the spawner (for example in the `Server did not start` message) and
assert 1; stop the connected server with `gracefulStop: true` and assert it exits promptly (well under 10 s) and with
code 0. Nothing current is lost.
**Resolution:** Fixed 2026-11-23 (feature 32, step 5): the spawner's start failure now names the exit code and `failedStart` asserts `exit code 1`; the connected test stops through the graceful IPC path and asserts the process exits within 5 s (an open pool would hold it for its 10 s idle timeout); the F-06 test covers a stop during the check. Closed 2026-11-23 by /audit independent (scope: current; all lenses): re-reviewed tests/support/server.ts:26 and tests/database.test.ts: `failedStart` asserts `exit code 1`, the connected test stops through the graceful IPC path and asserts exit within 5 s (an open pool's idle client would hold the process about 10 s), and the F-06 test covers a stop during the check. All passed in this review.

## Independent review

**Status:** passed
**Target commit:** 11de2955e50462ff10ee47684a13be45485f7ab5
**Base commit:** 00c0185074bcd65100247ce8565b1b9f804c22ef
**Base ref:** refs/heads/main
**Spec hash:** aead1f0682cf446955025f5d6512519c43147283dc9a803823ec712984635e31
**Prepared by:** claude
**Builder model:** claude-opus-5-5
**Requested reviewer:** claude
**Requested model:** claude-opus-5-5
**Requested execution:** automatic
**Requested at:** 2026-11-23T22:46:32Z
**Workflow:** regular
**Check required:** no
**Reviewer adapter:** claude
**Reviewer model:** claude-opus-5-5
**Reviewer context:** fresh subagent
**Actual execution:** automatic
**Reviewed at:** 2026-11-23T22:56:00Z
**Scope:** current
**Lenses:** quality, security, performance, tests
**Verdict:** passed
**Check result:** not-required

### Commands

- `git rev-parse HEAD`, `git merge-base refs/heads/main HEAD`, `sha256sum blueprint/context/current-feature.md`, `git status --porcelain --untracked-files=all`: pass (HEAD, merge base and spec hash match the request; only review.md differed; the spec is tracked, so no snapshot applies)
- `npm run typecheck`: pass
- `npm run lint`: pass (0 errors; existing React Compiler warnings in frontend files outside this delta)
- `npm run build`: pass (`backend/dist/backend/src/db/` holds env.js, migrate.js, schema.js)
- `node --import tsx --test tests/db-env.test.ts tests/database.test.ts tests/http.test.ts`: pass (24 tests, 0 skipped; database cases ran against `LOCAL_DB_URL` on localhost)
- `npm test`: pass (345 tests, 0 failed, 0 skipped)
- `node --import tsx scripts/migrate.ts` (in backend/, `DB_TARGET=local`, empty URLs; then `DB_TARGET=staging`; then an unreachable `localhost:1` URL): pass (exit 1 with the backend/.env message, the allowed-values message, and `connect ECONNREFUSED ::1:1` without the password)
- `npx drizzle-kit check` (in backend/, `DB_TARGET=local`, empty URLs): pass (config loads, migrations consistent)
- `--live` startup with an unreachable `localhost:1` URL: pass (exit 1, `Database unreachable: connect ECONNREFUSED ::1:1`, password absent)

### Evidence

- Reviewed the full `00c0185..11de295` delta: backend/src/index.ts, backend/src/paths.ts, backend/src/db/{env,migrate,schema}.ts, backend/scripts/migrate.ts, backend/drizzle.config.ts, backend/drizzle/ (0000_live_schema.sql and meta), backend/package.json, root package.json, tsconfig.json, package-lock.json, tests/database.test.ts, tests/db-env.test.ts, tests/support/server.ts, README.md, AGENTS.md, coding-standards.md.
- Pending-migration logic matches drizzle-orm 0.45.4's pg migrator (node_modules/drizzle-orm/pg-core/dialect.js:54-67): it creates only `migrationsSchema`, records in `live.__drizzle_migrations`, and applies a migration when `Number(created_at) < folderMillis`; `pendingMigrations` counts `folderMillis > last created_at` and treats a missing record table as all pending.
- Nothing outside `live` is created: the migrator's `CREATE SCHEMA` and record table use the configured schema, the first migration is `CREATE SCHEMA IF NOT EXISTS "live"`, and the database test compares the schema list before and after.
- Secrets: backend/.env and .env.example are git-ignored (`.gitignore:5`) and absent from the delta; only the host is printed; driver messages pass through `redact`; uncaught startup errors print the redacted message and source line only. backend/.env contents were never printed in this review.
- Startup/shutdown: handlers precede the awaited check (index.ts:193-205); a stop during the check ends the pool and skips `listen` (207); shutdown ends the pool after closing the server (183-192); `--host` must be an IP literal (options.ts:167), so no listen-before-bind window. Exit code 1 for invalid target, unreachable database and pending migrations comes from the top-level rejection, asserted by `failedStart`.
- Test isolation: the spawner defaults `DB_URL` and `LOCAL_DB_URL` to "" (tests/support/server.ts:16), and an empty env value reaches the child on Windows (probed); the only other server spawns are playback (http.test.ts) or set both URLs explicitly (database.test.ts F-06 test). Every destructive test helper goes through the `checkLocal` guard.
- Lockfile: 24 new packages, all dependencies of pg, drizzle-orm, drizzle-kit, dotenv and @types/pg; no existing package changed version or was removed.
- Re-examined F-06, F-07, F-08 and F-09 against the current code; all four repairs are correct and covered, and are now closed.

### Findings

- F-10 [P3] open: `errorText`'s doc comment (backend/src/db/env.ts:55) gives the fallback order as message, code, inner error, while the code (and spec) use message, inner error, code.
- F-06 [P1], F-07 [P3], F-08 [P3], F-09 [P3]: closed this pass.
- No P0 or P1 finding is open or fixed.

### Remaining risk

- Neon itself was not exercised (by design): `npm run db:migrate` with `DB_TARGET=neon` and one `--live` run against Neon remain the user's manual evidence.
- A stop during the startup check followed by a failed check (unreachable or pending migrations) exits 1 with the database error rather than 0; not covered by a test and judged acceptable.
- Unverified: once connected, the startup queries have no statement timeout, so a server that completes the handshake but never answers a query could hold startup; `connectionTimeoutMillis` bounds only the connection. Out of scope per the spec (no pool tuning in 32).
- No Verify command or CI is configured; the gate was run by hand as listed above.
