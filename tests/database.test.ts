// The database foundation and the live data tables: migrations confined to the `live` schema, how a --live run starts with,
// without, and against a broken database, and how the writer stores a game's rows. The cases that need Postgres use
// TEST_DB_URL (the environment or backend/.env), a local database of their own, and skip without it. They drop and
// recreate `live` there, so they refuse anything but a local host, and refuse the database that LOCAL_DB_URL or DB_URL
// (the live runs') names. Spawned servers get the test URL as their LOCAL_DB_URL.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { EventEmitter, once } from "node:events";
import { existsSync, readFileSync } from "node:fs";
import { createServer, connect, type AddressInfo } from "node:net";
import { join } from "node:path";
import { parse } from "dotenv";
import pg from "pg";
import { QUERY_TIMEOUT_MS, migrateDatabase, migrationCount, openDatabase, pendingMigrations } from "../backend/src/db/migrate.ts";
import { createWriter, type WriterPool } from "../backend/src/db/writer.ts";
import { createLease } from "../backend/src/db/lease.ts";
import { NO_LIFECYCLE, TABLES, rowsOf, type Lifecycle } from "../backend/src/db/rows.ts";
import { PruneLeaseLost, pruneGames } from "../backend/src/db/prune.ts";
import { redact } from "../backend/src/db/env.ts";
import { loadRecording } from "../backend/src/recordings.ts";
import { GameStore } from "../backend/src/state.ts";
import { randomPort, root, startServer, utcDay } from "./support/server.ts";
import { openStream } from "./support/events.ts";
import { endpoints, type GameListing, type GameState, type ServiceStatus } from "../shared/model.ts";

const envFile = join(root, "backend/.env");
const fileEnv: Record<string, string> = existsSync(envFile) ? parse(readFileSync(envFile)) : {};
const setting = (key: string) => process.env[key] ?? fileEnv[key] ?? "";
const testUrl = setting("TEST_DB_URL");
const needsDatabase = testUrl ? false : "TEST_DB_URL is not set (backend/.env)";
const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]", "::1"]);
const hostKey = (host: string) => {
  const name = host.toLowerCase().replace(/\.$/, "");
  return LOCAL_HOSTS.has(name) ? "localhost" : name;
};
const connectionTarget = (key: string, connectionString: string) => {
  try {
    const { host, port, database } = new pg.Client({ connectionString });
    return { host: hostKey(host), port, database };
  } catch {
    throw Error(`Could not resolve the database target for ${key}`);
  }
};
/** Compare the target node-postgres will use, including its environment defaults. Constructing clients does not connect. */
const sameDatabase = (a: ReturnType<typeof connectionTarget>, b: ReturnType<typeof connectionTarget>) =>
  a.host === b.host && a.port === b.port && a.database === b.database;
/**
 * The test database's URL; throws, before anything is dropped, for any host but a local one, for a `host` (or
 * `hostaddr`) query parameter (pg lets it override the URL's host), and for the database the live runs use.
 */
const liveUrls = () => ({ LOCAL_DB_URL: setting("LOCAL_DB_URL"), DB_URL: setting("DB_URL") });
const checkTest = (value: string, live: Record<string, string> = liveUrls()) => {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw Error("TEST_DB_URL must be a PostgreSQL URL with an explicit database name");
  }
  if (!["postgres:", "postgresql:"].includes(url.protocol) || url.pathname.length < 2)
    throw Error("TEST_DB_URL must be a PostgreSQL URL with an explicit database name");
  const override = [...url.searchParams.keys()].find((k) => /^host(addr)?$/i.test(k));
  if (override) throw Error(`TEST_DB_URL must not set the ${override} parameter: these tests drop the live schema`);
  const test = connectionTarget("TEST_DB_URL", value);
  if (hostKey(url.hostname) !== "localhost" || test.host !== "localhost")
    throw Error(`TEST_DB_URL must point at a local Postgres (localhost), not ${url.hostname}: these tests drop the live schema`);
  for (const [key, other] of Object.entries(live)) {
    if (other && sameDatabase(test, connectionTarget(key, other)))
      throw Error(`TEST_DB_URL names the same database as ${key}: these tests drop the live schema, so they need a database of their own`);
  }
  return value;
};
// Checked as the file loads, so a wrong TEST_DB_URL stops every test before any connection.
if (testUrl) checkTest(testUrl);
const local = () => testUrl;
async function withClient<T>(fn: (c: pg.Client) => Promise<T>): Promise<T> {
  const client = new pg.Client({ connectionString: local() });
  await client.connect();
  try {
    return await fn(client);
  } finally {
    await client.end();
  }
}
const dropLive = () => withClient((c) => c.query('drop schema if exists "live" cascade'));
const schemas = () =>
  withClient(async (c) => (await c.query<{ name: string }>("select nspname as name from pg_namespace order by 1")).rows.map((r) => r.name));
const liveArgs = ["--live", "--no-log", "--no-record", "--games", "48", "--interval", "3"];
/** Starts a server that is expected to stop at startup and returns its output. */
async function failedStart(args: string[], env: Record<string, string>): Promise<string> {
  try {
    const server = await startServer(args, { env });
    await server.stop();
  } catch (e) {
    assert.match((e as Error).message, /Server did not start \(exit code 1\)/);
    return (e as Error).message;
  }
  assert.fail("the server started");
}

test("a --live run with no database URL runs in memory, and says so", { timeout: 60000 }, async () => {
  const server = await startServer(liveArgs);
  try {
    assert.match(server.output(), /Database: none \(in memory only\)/);
    assert.equal((await fetch(`${server.base}/healthz`)).status, 200);
  } finally {
    await server.stop();
  }
});

test("an unknown DB_TARGET stops a --live run before it serves", { timeout: 60000 }, async () => {
  const output = await failedStart(liveArgs, { DB_TARGET: "staging" });
  assert.match(output, /DB_TARGET must be "neon" or "local", not "staging"/);
});

test("the test guard refuses a non-local host, including one hidden in a host parameter", () => {
  const none = {};
  assert.throws(() => checkTest("postgresql://u:p@ep-x.neon.tech/db?sslmode=require", none), /not ep-x.neon.tech/);
  assert.throws(() => checkTest("postgresql://u:p@localhost:5432/db?host=remote.example.com", none), /must not set the host parameter/);
  assert.throws(() => checkTest("postgresql://u:p@localhost/db?HostAddr=10.0.0.1", none), /must not set the HostAddr parameter/);
  for (const ok of ["postgresql://u:p@localhost:5432/db", "postgresql://u:p@127.0.0.1/db", "postgresql://u:p@[::1]:5432/db"]) assert.equal(checkTest(ok, none), ok);
});

test("the test guard refuses the database the live runs use, under any local host name and the default port", () => {
  const live = { LOCAL_DB_URL: "postgresql://jmp:pw@localhost:5432/jmp", DB_URL: "postgresql://u:p@ep-x.neon.tech/jmp?sslmode=require" };
  for (const same of ["postgresql://other:pw@127.0.0.1/jmp", "postgresql://jmp:pw@[::1]:5432/jmp", "postgresql://jmp:pw@localhost:5432/jmp?sslmode=disable"])
    assert.throws(() => checkTest(same, live), /TEST_DB_URL names the same database as LOCAL_DB_URL/);
  // Another database on the same server, or the same name on another port, is a database of its own.
  for (const own of ["postgresql://jmp:pw@localhost:5432/jmp_live_test", "postgresql://jmp:pw@localhost:5433/jmp"]) assert.equal(checkTest(own, live), own);
});

test("the test guard requires an explicit name and detects a live URL that defaults to the test database", () => {
  const original = process.env.PGDATABASE;
  try {
    process.env.PGDATABASE = "guard_regression";
    assert.throws(() => checkTest("postgres://audit@localhost/", {}), /explicit database name/);
    assert.throws(
      () => checkTest("postgres://audit@localhost/guard_regression", { LOCAL_DB_URL: "postgres://audit@localhost/" }),
      /same database as LOCAL_DB_URL/,
    );
  } finally {
    if (original === undefined) delete process.env.PGDATABASE;
    else process.env.PGDATABASE = original;
  }
});

test("a database on localhost that refuses the connection is named in the error, not as AggregateError", { timeout: 60000 }, async () => {
  const output = await failedStart(liveArgs, { DB_TARGET: "local", LOCAL_DB_URL: "postgresql://jmp:pw@localhost:1/jmp" });
  assert.match(output, /Database unreachable: connect ECONNREFUSED/);
  assert.doesNotMatch(output, /Database unreachable: AggregateError/);
});

test("an unreachable database stops a --live run, and the log never shows the URL's password", { timeout: 60000 }, async () => {
  const url = "postgresql://jmp:not-a-real-secret@127.0.0.1:1/jmp";
  const output = await failedStart(liveArgs, { DB_TARGET: "local", LOCAL_DB_URL: url });
  assert.match(output, /Database unreachable: connect ECONNREFUSED/);
  assert.doesNotMatch(output, /not-a-real-secret/);
});

test("playback never connects, even with an unreachable database configured", { timeout: 60000 }, async () => {
  const server = await startServer([], { env: { DB_TARGET: "local", LOCAL_DB_URL: "postgresql://jmp:pw@127.0.0.1:1/jmp" } });
  try {
    assert.doesNotMatch(server.output(), /Database/);
    assert.equal((await fetch(`${server.base}/api/games`)).status, 200);
  } finally {
    await server.stop();
  }
});

test("migrations create only the live schema and its record table, and a second run applies nothing", { skip: needsDatabase, timeout: 60000 }, async () => {
  await dropLive();
  try {
    const before = await schemas();
    assert.ok(!before.includes("live"));
    const count = migrationCount();
    assert.ok(count >= 1);
    assert.equal(await withClient((c) => pendingMigrations(c)), count, "every migration is pending on an empty database");
    assert.equal(await migrateDatabase(local()), count);
    const after = await schemas();
    assert.deepEqual(after.filter((s) => !before.includes(s)), ["live"], "no schema other than live is created");
    assert.equal(await withClient(async (c) => (await c.query(`select to_regclass('"live"."__drizzle_migrations"') as t`)).rows[0].t), "live.__drizzle_migrations");
    const tables = await withClient(async (c) => (await c.query<{ name: string }>("select tablename as name from pg_tables where schemaname = 'live' order by 1")).rows.map((r) => r.name));
    assert.deepEqual(tables, ["__drizzle_migrations", "collector_lease", ...TABLES].sort());
    assert.equal(await migrateDatabase(local()), 0);
    assert.equal(await withClient((c) => pendingMigrations(c)), 0);
  } finally {
    await dropLive();
  }
});

test("a --live run refuses pending migrations, and with them applied connects, serves /healthz, and exits on SIGTERM", { skip: needsDatabase, timeout: 90000 }, async () => {
  const env = { DB_TARGET: "local", LOCAL_DB_URL: local() };
  await dropLive();
  try {
    const count = migrationCount();
    const output = await failedStart(liveArgs, env);
    assert.match(output, new RegExp(`Database has ${count} pending migrations?: run npm run db:migrate`));
    await migrateDatabase(local());
    const server = await startServer(liveArgs, { env, gracefulStop: true });
    let stopped = false;
    try {
      const host = new URL(local()).hostname;
      assert.match(server.output(), new RegExp(`Database: connected · local · ${host.replace(/[[\].]/g, "\\$&")} · live schema · ${count} migrations? applied`));
      assert.doesNotMatch(server.output(), /postgres(ql)?:\/\//);
      const health = await fetch(`${server.base}/healthz`);
      assert.deepEqual([health.status, await health.json()], [200, { ok: true }]);
      // The pool closes with the server, so the process exits at once (an open pool would hold it for its 10 s idle timeout).
      const started = Date.now();
      await server.stop();
      stopped = true;
      assert.ok(Date.now() - started < 5000, `stopped in ${Date.now() - started} ms`);
    } finally {
      if (!stopped) await server.stop();
    }
  } finally {
    await dropLive();
  }
});

test("a stop during the startup database check ends the run without serving or polling", { skip: needsDatabase, timeout: 60000 }, async () => {
  // A proxy that holds each connection for 3 s before passing it to the local database, so the check is still running
  // when the stop arrives.
  const target = new URL(local());
  const sockets = new Set<import("node:net").Socket>();
  const track = (socket: import("node:net").Socket) => {
    sockets.add(socket);
    socket.on("error", () => {});
    socket.on("close", () => sockets.delete(socket));
    return socket;
  };
  const proxy = createServer((socket) => {
    track(socket);
    setTimeout(() => {
      if (socket.destroyed) return;
      const upstream = track(connect(Number(target.port || 5432), target.hostname.replace(/^\[|\]$/g, "")));
      socket.pipe(upstream).pipe(socket);
    }, 3000);
  });
  proxy.listen(0, "127.0.0.1");
  await once(proxy, "listening");
  const delayed = new URL(local());
  delayed.hostname = "127.0.0.1";
  delayed.port = String((proxy.address() as AddressInfo).port);
  await dropLive();
  await migrateDatabase(local());
  const port = randomPort();
  const child = spawn(process.execPath, ["--import", "tsx", "--import", "./tests/support/mock-upstream.ts", "backend/src/index.ts", ...liveArgs, "--port", String(port)], {
    cwd: root,
    env: { ...process.env, DB_URL: "", DB_TARGET: "local", LOCAL_DB_URL: delayed.href },
    stdio: ["ignore", "pipe", "pipe", "ipc"],
  });
  let output = "";
  child.stdout!.on("data", (d) => (output += d));
  child.stderr!.on("data", (d) => (output += d));
  try {
    await new Promise((r) => setTimeout(r, 1000));
    child.send("shutdown");
    const [code] = (await Promise.race([once(child, "exit"), new Promise((_, reject) => setTimeout(() => reject(Error(`still running 10 s after the stop:
${output}`)), 10000))])) as [number];
    assert.equal(code, 0, output);
    assert.doesNotMatch(output, /JMP Live ·|Database: connected/);
    await assert.rejects(fetch(`http://127.0.0.1:${port}/healthz`));
  } finally {
    if (child.exitCode === null) {
      child.kill();
      await once(child, "exit");
    }
    // Close every proxied connection too, so a failure here cannot keep the test process (or a lock on live) alive.
    for (const socket of sockets) socket.destroy();
    proxy.close();
    await dropLive();
  }
});

// The writer, against the migrated local database, with game 66's recording replayed through a GameStore.
const recording = loadRecording(join(root, "backend/data/E2026-66.json.gz"));
const replayed = (n = recording.events.length) => {
  const store = new GameStore(recording.season, recording.game, "live");
  for (const e of recording.events.slice(0, n)) store.apply(e);
  return store;
};
/** Pooled clients come back on a later connect; each is wrapped once. */
const wrappedClients = new WeakSet<object>();
/**
 * A pool whose clients pass each statement through `hook` first (each pooled client wrapped once). The hook may wait,
 * throw to fail the statement, or act on the client.
 */
function hookedPool(pool: pg.Pool, hook: (text: string, client: pg.PoolClient) => Promise<void> | void): WriterPool {
  return {
    connect: (async () => {
      const client = await pool.connect();
      if (wrappedClients.has(client)) return client;
      wrappedClients.add(client);
      const query = client.query.bind(client);
      client.query = (async (...args: Parameters<typeof query>) => {
        await hook(typeof args[0] === "string" ? args[0] : "", client);
        return query(...args);
      }) as typeof client.query;
      return client;
    }) as WriterPool["connect"],
  };
}
/** A pool whose clients count their statements (BEGIN and COMMIT included). */
function countingPool() {
  const pool = new pg.Pool({ connectionString: local(), max: 2 });
  const counted = { statements: 0 };
  return { pool, wrapped: hookedPool(pool, () => void counted.statements++), counted };
}
const tableCounts = () =>
  withClient(async (c) => {
    const out: Record<string, number> = {};
    for (const t of TABLES) out[t] = Number((await c.query(`select count(*) as n from "live"."${t}" where season = 'E2026' and game = 66`)).rows[0].n);
    return out;
  });
const expectedCounts = (store: GameStore) => Object.fromEntries(TABLES.map((t) => [t, rowsOf(store.state)[t].size]));

test("the writer stores a game's rows, writes nothing when nothing changed, and follows corrections", { skip: needsDatabase, timeout: 60000 }, async () => {
  await dropLive();
  await migrateDatabase(local());
  const { pool, wrapped, counted } = countingPool();
  const lines: string[] = [];
  try {
    // Rows left by an earlier run are replaced by the first write.
    await withClient((c) =>
      c.query(`insert into "live"."plays" (season, game, play_id, ord, period, clock, team_code, player, player_id, description, type, updated_at)
        values ('E2026', 66, 'stale:1', 0, 'Q1', '10:00', 'X', '', '', 'left over', 'X', now())`),
    );
    const store = replayed();
    const writer = createWriter(wrapped, (l) => lines.push(l));
    writer.update(store);
    await writer.flush();
    assert.deepEqual(await tableCounts(), expectedCounts(store));
    assert.equal(await withClient(async (c) => (await c.query(`select count(*) as n from "live"."plays" where play_id = 'stale:1'`)).rows[0].n), "0");
    const game = await withClient(async (c) => (await c.query(`select home_score, away_score, phase from "live"."games" where season = 'E2026' and game = 66`)).rows[0]);
    assert.deepEqual([game.home_score, game.away_score, game.phase], [...store.state.data.header!.score, "final"]);

    // Nothing changed: no statement at all.
    const before = counted.statements;
    writer.update(store);
    await writer.flush();
    assert.equal(counted.statements, before);

    // An upstream correction: one play removed, one player line changed. Exactly those rows move.
    const plays = store.state.data.playbyplay!;
    const removed = plays.plays[20]!;
    store.state.data.playbyplay = { ...plays, plays: plays.plays.filter((p) => p !== removed) };
    const box = structuredClone(store.state.data.boxscore!);
    box[0]!.players[0]!.points += 1;
    store.state.data.boxscore = box;
    writer.update(store);
    await writer.flush();
    const after = await withClient(async (c) => ({
      gone: (await c.query(`select count(*) as n from "live"."plays" where season = 'E2026' and game = 66 and play_id = $1`, [removed.id])).rows[0].n,
      points: (await c.query(`select points from "live"."player_box_lines" where season = 'E2026' and game = 66 and team = 'home' and player_id = $1`, [box[0]!.players[0]!.id])).rows[0].points,
    }));
    assert.deepEqual(after, { gone: "0", points: box[0]!.players[0]!.points });
    assert.deepEqual(await tableCounts(), expectedCounts(store));
    assert.deepEqual(lines, []);
  } finally {
    await pool.end();
    await dropLive();
  }
});

test("the games row carries the lifecycle the writer is given, the schedule in its own field order, and the endpoints with data", { skip: needsDatabase, timeout: 60000 }, async () => {
  await dropLive();
  await migrateDatabase(local());
  const pool = new pg.Pool({ connectionString: local(), max: 2 });
  try {
    const store = replayed();
    store.setSchedule({ start: "2026-10-22T18:45:00.000Z", opensAt: "2026-10-22T18:35:00.000Z", tvCodes: ["CZV", "PAN"], round: 9 });
    const lifecycle: Lifecycle = { collection: "collecting", openedAt: Date.parse("2026-10-22T18:35:00.250Z"), finalSince: null };
    const writer = createWriter(pool, () => {}, undefined, { lifecycle: () => lifecycle });
    writer.update(store);
    await writer.flush();
    const read = () =>
      withClient(async (c) => (await c.query(`select collection, opened_at, final_since, schedule::text as schedule, data_endpoints from "live"."games" where season = 'E2026' and game = 66`)).rows[0]);
    let row = await read();
    assert.equal(row.collection, "collecting");
    assert.equal(row.opened_at.toISOString(), "2026-10-22T18:35:00.250Z");
    assert.equal(row.final_since, null);
    assert.equal(row.schedule, JSON.stringify(store.state.schedule));
    assert.deepEqual(row.data_endpoints, ["header", "boxscore", "playbyplay", "points", "evolution", "comparison", "shootinggraphic"]);
    // A lifecycle change alone is written with the next update.
    lifecycle.collection = "finished";
    lifecycle.finalSince = Date.parse("2026-10-22T20:30:00.000Z");
    writer.update(store);
    await writer.flush();
    row = await read();
    assert.deepEqual([row.collection, row.final_since.toISOString()], ["finished", "2026-10-22T20:30:00.000Z"]);
  } finally {
    await pool.end();
    await dropLive();
  }
});

/** Makes every insert or update of a comparisons row fail: comparisons is the last table written, so earlier tables' statements have run when it fails. */
const breakComparisons = () => withClient((c) => c.query(`alter table "live"."comparisons" add constraint "test_fail" check (label = '') not valid`));
const fixComparisons = () => withClient((c) => c.query(`alter table "live"."comparisons" drop constraint if exists "test_fail"`));
const gameRows = () => withClient(async (c) => Number((await c.query(`select count(*) as n from "live"."games" where season = 'E2026' and game = 66`)).rows[0].n));

test("a failed write rolls back the statements that ran before it, logs no credentials, and the next update writes everything", { skip: needsDatabase, timeout: 60000 }, async () => {
  await dropLive();
  await migrateDatabase(local());
  const pool = new pg.Pool({ connectionString: local(), max: 2 });
  const lines: string[] = [];
  try {
    // A failing first write: the replace deletes and the inserts of games..evolution ran, then comparisons failed.
    await withClient((c) =>
      c.query(`insert into "live"."plays" (season, game, play_id, ord, period, clock, team_code, player, player_id, description, type, updated_at)
        values ('E2026', 66, 'stale:1', 0, 'Q1', '10:00', 'X', '', '', 'left over', 'X', now())`),
    );
    await breakComparisons();
    const store = replayed();
    const writer = createWriter(pool, (l) => lines.push(l), (m) => redact(m, local()));
    writer.update(store);
    await writer.flush();
    assert.equal(lines.length, 1, lines.join("\n"));
    assert.match(lines[0]!, /E2026:66 database write failed: .*test_fail/);
    const url = new URL(local());
    if (url.password) assert.ok(!lines[0]!.includes(decodeURIComponent(url.password)));
    assert.ok(!lines[0]!.includes(local()));
    assert.equal(await gameRows(), 0, "the game row inserted earlier in the transaction is rolled back");
    assert.equal(await withClient(async (c) => (await c.query(`select count(*) as n from "live"."plays" where play_id = 'stale:1'`)).rows[0].n), "1", "the replace delete is rolled back");

    // The next update writes everything.
    await fixComparisons();
    writer.update(store);
    await writer.flush();
    assert.deepEqual(await tableCounts(), expectedCounts(store));

    // A failing later write: the games row changes before comparisons fails, and keeps its old score.
    const before = [...store.state.data.header!.score];
    await breakComparisons();
    store.state.data.header = { ...store.state.data.header!, score: [before[0]! + 2, before[1]!] };
    store.state.data.comparison = store.state.data.comparison!.map((c, i) => (i === 0 ? { ...c, home: c.home + 1 } : c));
    writer.update(store);
    await writer.flush();
    assert.equal(lines.length, 2);
    const kept = await withClient(async (c) => (await c.query(`select home_score, away_score from "live"."games" where season = 'E2026' and game = 66`)).rows[0]);
    assert.deepEqual([kept.home_score, kept.away_score], before);
    await fixComparisons();
    writer.update(store);
    await writer.flush();
    const written = await withClient(async (c) => (await c.query(`select home_score from "live"."games" where season = 'E2026' and game = 66`)).rows[0]);
    assert.equal(written.home_score, before[0]! + 2);
  } finally {
    await pool.end();
    await dropLive();
  }
});

test("a failed write is retried on a timer when no update follows, and close makes one last attempt", { skip: needsDatabase, timeout: 60000 }, async () => {
  await dropLive();
  await migrateDatabase(local());
  const pool = new pg.Pool({ connectionString: local(), max: 2 });
  try {
    // Retry: the write fails, nothing else calls update, and the timer writes the game once the database accepts it.
    await breakComparisons();
    const store = replayed();
    const lines: string[] = [];
    const writer = createWriter(pool, (l) => lines.push(l), undefined, { retryMs: 300 });
    writer.update(store);
    await writer.flush();
    assert.equal(await gameRows(), 0);
    await fixComparisons();
    for (let i = 0; i < 50 && (await gameRows()) === 0; i++) await new Promise((r) => setTimeout(r, 100));
    await writer.flush();
    assert.deepEqual(await tableCounts(), expectedCounts(store));
    const failures = lines.length;
    await new Promise((r) => setTimeout(r, 700));
    assert.equal(lines.length, failures, "no retry after the write committed");

    // Close: a failed write with a long retry gets one more attempt at shutdown.
    await dropLive();
    await migrateDatabase(local());
    await breakComparisons();
    const closing = createWriter(pool, () => {}, undefined, { retryMs: 3_600_000 });
    closing.update(store);
    await closing.flush();
    assert.equal(await gameRows(), 0);
    await fixComparisons();
    await closing.close();
    assert.deepEqual(await tableCounts(), expectedCounts(store));
  } finally {
    await pool.end();
    await dropLive();
  }
});

test("updates that arrive during a write fold into exactly one more transaction, never two at once", { skip: needsDatabase, timeout: 60000 }, async () => {
  await dropLive();
  await migrateDatabase(local());
  const pool = new pg.Pool({ connectionString: local(), max: 4 });
  // Count transactions and how many are open at once through the clients the writer gets.
  const seen = { begins: 0, open: 0, most: 0 };
  // A transaction counts as open from its begin to the start of its commit or rollback.
  const wrapped = hookedPool(pool, async (text) => {
    if (text === "begin") {
      seen.begins++;
      seen.most = Math.max(seen.most, ++seen.open);
      // Hold the transaction open briefly, so overlapping writes would be seen.
      await new Promise((r) => setTimeout(r, 50));
    } else if (text === "commit" || text === "rollback") seen.open--;
  });
  try {
    const half = Math.floor(recording.events.length / 2);
    const store = replayed(half);
    const writer = createWriter(wrapped, () => {});
    writer.update(store);
    // While the first write runs, the game moves on to its end; both later updates fold into one more write.
    for (const e of recording.events.slice(half)) store.apply(e);
    writer.update(store);
    writer.update(store);
    await writer.flush();
    assert.deepEqual(seen, { begins: 2, open: 0, most: 1 });
    assert.deepEqual(await tableCounts(), expectedCounts(store));
  } finally {
    await pool.end();
    await dropLive();
  }
});

test("a connection dropped in the middle of a write is a logged failure, not a crash, and the next update writes everything", { skip: needsDatabase, timeout: 60000 }, async () => {
  await dropLive();
  await migrateDatabase(local());
  const pool = new pg.Pool({ connectionString: local(), max: 2 });
  pool.on("error", () => {}); // as openDatabase does for idle clients
  const lines: string[] = [];
  let terminated = false;
  try {
    // The server ends this client's connection between two statements of its transaction.
    const writer = createWriter(
      hookedPool(pool, async (text, client) => {
        if (terminated || !text.startsWith("delete")) return;
        terminated = true;
        const pid = (client as unknown as { processID: number }).processID;
        await withClient((c) => c.query("select pg_terminate_backend($1)", [pid]));
        await new Promise((r) => setTimeout(r, 300)); // the client sees its connection end before the next statement
      }),
      (l) => lines.push(l),
      (m) => redact(m, local()),
    );
    const store = replayed();
    writer.update(store);
    await writer.flush();
    assert.ok(terminated);
    assert.equal(lines.length, 1, lines.join("\n"));
    assert.match(lines[0]!, /E2026:66 database write failed: /);
    assert.equal(await gameRows(), 0);
    writer.update(store);
    await writer.flush();
    assert.deepEqual(await tableCounts(), expectedCounts(store));
    assert.equal(lines.length, 1);
  } finally {
    await pool.end();
    await dropLive();
  }
});

test("the live pool times statements out, so a stalled connection fails a write and close still resolves", { skip: needsDatabase, timeout: 60000 }, async () => {
  await dropLive();
  await migrateDatabase(local());
  // The startup pool carries the timeout and keep-alive.
  const opened = await openDatabase(local(), () => {});
  try {
    const options = opened.pool.options as { query_timeout?: number; keepAlive?: boolean };
    assert.equal(options.query_timeout, QUERY_TIMEOUT_MS);
    assert.equal(options.keepAlive, true);
  } finally {
    await opened.pool.end();
  }
  // A proxy that stops passing data on (sockets stay open), in front of a pool with a short timeout.
  const target = new URL(local());
  let stalled = false;
  const sockets = new Set<import("node:net").Socket>();
  const proxy = createServer((socket) => {
    sockets.add(socket);
    socket.on("error", () => {});
    const upstream = connect(Number(target.port || 5432), target.hostname.replace(/^\[|\]$/g, ""));
    sockets.add(upstream);
    upstream.on("error", () => {});
    socket.on("data", (d) => void (stalled || upstream.write(d)));
    upstream.on("data", (d) => void (stalled || socket.write(d)));
  });
  proxy.listen(0, "127.0.0.1");
  await once(proxy, "listening");
  const via = new URL(local());
  via.hostname = "127.0.0.1";
  via.port = String((proxy.address() as AddressInfo).port);
  const pool = new pg.Pool({ connectionString: via.href, max: 2, query_timeout: 1000, connectionTimeoutMillis: 1000 });
  pool.on("error", () => {});
  const lines: string[] = [];
  try {
    const writer = createWriter(pool, (l) => lines.push(l));
    const store = replayed(Math.floor(recording.events.length / 2));
    writer.update(store);
    await writer.flush();
    assert.deepEqual(lines, []);
    stalled = true;
    for (const e of recording.events.slice(Math.floor(recording.events.length / 2))) store.apply(e);
    const started = Date.now();
    writer.update(store);
    await writer.close();
    assert.ok(Date.now() - started < 10000, `close resolved in ${Date.now() - started} ms`);
    assert.ok(lines.length >= 1 && lines.every((l) => /database write failed/.test(l)), lines.join("\n"));
  } finally {
    for (const s of sockets) s.destroy();
    proxy.close();
    await pool.end().catch(() => {});
    await dropLive();
  }
});

test("close gives a game whose in-flight write fails one more attempt", { skip: needsDatabase, timeout: 60000 }, async () => {
  await dropLive();
  await migrateDatabase(local());
  const pool = new pg.Pool({ connectionString: local(), max: 2 });
  const lines: string[] = [];
  let release = () => {};
  const held = new Promise<void>((r) => (release = r));
  let begins = 0;
  try {
    // The first transaction waits at BEGIN until close() has been called, then fails on its comparisons insert.
    const writer = createWriter(
      hookedPool(pool, async (text) => {
        if (text === "begin" && ++begins === 1) await held;
        if (begins === 1 && text.startsWith('insert into "live"."comparisons"')) throw Error("simulated failure");
      }),
      (l) => lines.push(l),
      undefined,
      { retryMs: 3_600_000 },
    );
    const store = replayed();
    writer.update(store);
    const closed = writer.close();
    release();
    await closed;
    assert.equal(lines.length, 1, lines.join("\n"));
    assert.equal(begins, 2, "one last attempt");
    assert.deepEqual(await tableCounts(), expectedCounts(store));
  } finally {
    await pool.end();
    await dropLive();
  }
});

test("a removed game's in-flight write retries with its final lifecycle after a failure", { timeout: 5000 }, async () => {
  let attempts = 0;
  let rejectConnection!: (error: Error) => void;
  const initialConnection = new Promise<pg.PoolClient>((_, reject) => (rejectConnection = reject));
  let resolveCommit!: () => void;
  const done = new Promise<void>((resolve) => (resolveCommit = resolve));
  let persisted: unknown[] | undefined;
  const connection = Object.assign(new EventEmitter(), {
    async query(sql: string, values?: unknown[]) {
      if (sql.startsWith('insert into "live"."games"')) persisted = values;
      if (sql === "commit") resolveCommit();
    },
    release() {},
  }) as unknown as pg.PoolClient;
  const pool: WriterPool = { connect: (() => ++attempts === 1 ? initialConnection : Promise.resolve(connection)) as WriterPool["connect"] };
  let lifecycle: Lifecycle = { collection: "finished", openedAt: 0, finalSince: 1 };
  const writer = createWriter(pool, () => {}, undefined, { retryMs: 10, lifecycle: () => lifecycle });
  try {
    const game = new GameStore("E2026", "48", "live");
    writer.update(game);
    lifecycle = NO_LIFECYCLE;
    writer.forget(game.state.key);
    rejectConnection(Error("temporary database failure"));
    await Promise.race([done, new Promise<never>((_, reject) => {
      const timeout = setTimeout(() => reject(Error("the retry did not commit")), 2000);
      void done.then(() => clearTimeout(timeout));
    })]);
    await writer.flush();
    assert.equal(attempts, 2);
    assert.ok(persisted?.includes("finished"));
  } finally {
    await writer.close();
  }
});

test("forget drops a saved game and retains a failed write for retry", { skip: needsDatabase, timeout: 60000 }, async () => {
  await dropLive();
  await migrateDatabase(local());
  const pool = new pg.Pool({ connectionString: local(), max: 2 });
  let replaces = 0;
  const lines: string[] = [];
  try {
    const writer = createWriter(
      hookedPool(pool, (text) => {
        if (text.startsWith("delete from") && text.endsWith('where "season" = $1 and "game" = $2')) replaces++;
      }),
      (l) => lines.push(l),
      undefined,
      { retryMs: 200 },
    );
    const store = replayed();
    writer.update(store);
    await writer.flush();
    assert.equal(replaces, TABLES.length, "the first write replaces the game's rows");
    writer.update(store);
    await writer.flush();
    assert.equal(replaces, TABLES.length, "a remembered game is not replaced again");
    writer.forget(store.state.key);
    writer.update(store);
    await writer.flush();
    assert.equal(replaces, 2 * TABLES.length, "a forgotten game starts over with a full replace");

    // A failed write remains eligible for retry after the game leaves the list.
    await dropLive();
    await migrateDatabase(local());
    await breakComparisons();
    writer.forget(store.state.key);
    writer.update(store);
    await writer.flush();
    assert.equal(lines.length, 1);
    writer.forget(store.state.key);
    await fixComparisons();
    await new Promise((r) => setTimeout(r, 700));
    await writer.close();
    assert.equal(lines.length, 1);
    assert.equal(await gameRows(), 1);
  } finally {
    await pool.end();
    await dropLive();
  }
});

test("a --live run writes the streamed game to the live tables, viewers cause no reads, and it stops promptly", { skip: needsDatabase, timeout: 90000 }, async () => {
  await dropLive();
  await migrateDatabase(local());
  // `same` keeps the feed steady after the first answers, so nothing is written while the streams are read below.
  const env = { DB_TARGET: "local", LOCAL_DB_URL: local(), MOCK_UPSTREAM_PATTERN: "same" };
  const server = await startServer(liveArgs, { env, gracefulStop: true });
  let stopped = false;
  try {
    assert.match(server.output(), /Database: writing live data/);
    const stream = await openStream(server.base, "E2026:48");
    const snapshot = await stream.first<GameState>("snapshot", 20000);
    stream.close();
    // The first burst may still be arriving when the stream opens; wait until the game's plays are stored and match.
    const stored = async () =>
      withClient(async (c) => ({
        game: (await c.query(`select home_score, away_score from "live"."games" where season = 'E2026' and game = 48`)).rows[0],
        plays: Number((await c.query(`select count(*) as n from "live"."plays" where season = 'E2026' and game = 48`)).rows[0].n),
      }));
    const listing = async () => ((await (await fetch(`${server.base}/api/games`)).json()) as { key: string; header?: { score: [number, number] } }[]).find((g) => g.key === "E2026:48");
    let rows = await stored();
    for (let i = 0; i < 100 && !(rows.game && rows.plays > 0 && (await listing())?.header); i++) {
      await new Promise((r) => setTimeout(r, 100));
      rows = await stored();
    }
    const header = (await listing())!.header!;
    assert.deepEqual([rows.game.home_score, rows.game.away_score], header.score);
    assert.ok(rows.plays > 0 && rows.plays >= (snapshot.data.playbyplay?.plays.length ?? 0));
    await new Promise((r) => setTimeout(r, 4000)); // let in-flight bursts and their writes settle

    // Reading the game as viewers do touches no live table: the scan counters stay still.
    const scans = () =>
      withClient(async (c) => Number((await c.query(`select coalesce(sum(coalesce(seq_scan, 0) + coalesce(idx_scan, 0)), 0) as n from pg_stat_user_tables where schemaname = 'live' and relname not in ('__drizzle_migrations', 'collector_lease')`)).rows[0].n));
    const before = await scans();
    for (let i = 0; i < 3; i++) {
      const s = await openStream(server.base, "E2026:48");
      await s.first("snapshot", 10000);
      s.close();
      await fetch(`${server.base}/api/games`);
      await fetch(`${server.base}/api/status`);
    }
    await new Promise((r) => setTimeout(r, 2500)); // statistics reach pg_stat_user_tables after about a second
    assert.equal(await scans(), before, "no reads of the live tables while viewers read the game");
    // The counter does see a read: one SELECT by this test moves it.
    await withClient((c) => c.query(`select count(*) from "live"."plays"`));
    await new Promise((r) => setTimeout(r, 2500));
    assert.ok((await scans()) > before, "a SELECT moves the scan counter");

    const started = Date.now();
    await server.stop();
    stopped = true;
    assert.ok(Date.now() - started < 5000, `stopped in ${Date.now() - started} ms`);
  } finally {
    if (!stopped) await server.stop();
    await dropLive();
  }
});

// Restart recovery (build-plan 34): a --live run with a database starts from what the last run stored.
const HOUR_MS = 3_600_000;
/** Game 66's recording replayed as another game code, to its end or its `n`th observation. */
const gameAs = (code: string, n = recording.events.length) => {
  const store = new GameStore("E2026", code, "live");
  for (const e of recording.events.slice(0, n)) store.apply(e);
  return store;
};
/** Stores games as an earlier run's writer would have, each with its lifecycle. */
async function seed(entries: [GameStore, Lifecycle][]) {
  const pool = new pg.Pool({ connectionString: local(), max: 1 });
  try {
    for (const [store, lifecycle] of entries) {
      const writer = createWriter(pool, () => {}, undefined, { lifecycle: () => lifecycle });
      writer.update(store);
      await writer.flush();
    }
  } finally {
    await pool.end();
  }
}
/** Each endpoint's data as JSON in endpoint order (the store keeps endpoints in arrival order, which nothing compares). */
const canonical = (data: GameState["data"]) => JSON.stringify(Object.fromEntries(endpoints.filter((e) => data[e] !== undefined).map((e) => [e, data[e]])));
const listed = async (base: string) => (await (await fetch(`${base}/api/games`)).json()) as GameListing[];
/** Upstream game requests the mock answered for a game code (MOCK_UPSTREAM_TRACE=1). */
const requestsFor = (output: string, code: string) => [...output.matchAll(new RegExp(`^mock-upstream \\S+ gamecode=${code}$`, "gm"))].length;
const liveScans = () =>
  withClient(async (c) => Number((await c.query(`select coalesce(sum(coalesce(seq_scan, 0) + coalesce(idx_scan, 0)), 0) as n from pg_stat_user_tables where schemaname = 'live' and relname not in ('__drizzle_migrations', 'collector_lease')`)).rows[0].n));
const settleStats = () => new Promise((r) => setTimeout(r, 2500)); // statistics reach pg_stat_user_tables after about a second
const restartEnv = (extra: Record<string, string> = {}) => ({ DB_TARGET: "local", LOCAL_DB_URL: local(), MOCK_UPSTREAM_TRACE: "1", ...extra });

test("a restart restores a finished game without polling it and a collecting game with its data, which polls on", { skip: needsDatabase, timeout: 90000 }, async () => {
  await dropLive();
  await migrateDatabase(local());
  const now = Date.now();
  const done = gameAs("48"),
    playing = gameAs("49", Math.floor(recording.events.length / 2));
  await seed([
    [done, { collection: "finished", openedAt: now - 3 * HOUR_MS, finalSince: now - HOUR_MS }],
    [playing, { collection: "collecting", openedAt: now - HOUR_MS, finalSince: null }],
  ]);
  // Every game request fails, so the restored data stays as stored while the collecting game polls.
  const server = await startServer(["--live", "--no-log", "--no-record", "--games", "48,49", "--interval", "3"], { env: restartEnv({ MOCK_UPSTREAM_PATTERN: "503" }) });
  try {
    const output = server.output();
    assert.match(output, /E2026:48 restored: finished$/m);
    assert.match(output, /E2026:49 restored: collecting$/m);
    assert.match(output, /^Database: restored 2 games \(1 collecting, 1 finished, 0 expired\)$/m);
    const games = await listed(server.base);
    const [g48, g49] = ["E2026:48", "E2026:49"].map((k) => games.find((g) => g.key === k)!);
    assert.deepEqual([g48!.collection, g48!.phase, g48!.header?.score], ["finished", "final", done.state.data.header!.score]);
    assert.deepEqual([g49!.collection, g49!.header?.score], ["collecting", playing.state.data.header!.score]);
    await new Promise((r) => setTimeout(r, 4000));
    assert.ok(requestsFor(server.output(), "49") > 0, "the collecting game polls");
    assert.equal(requestsFor(server.output(), "48"), 0, "the finished game is never polled");
  } finally {
    await server.stop();
    await dropLive();
  }
});

test("a restored finished game's rows are read on its first view only; an expired one ends with expired; a failed read is a 503 the next request recovers from", { skip: needsDatabase, timeout: 90000 }, async () => {
  await dropLive();
  await migrateDatabase(local());
  const now = Date.now();
  const done = gameAs("48"),
    stopped = gameAs("50", Math.floor(recording.events.length / 2)),
    later = gameAs("51");
  await seed([
    [done, { collection: "finished", openedAt: now - 3 * HOUR_MS, finalSince: now - HOUR_MS }],
    [stopped, { collection: "expired", openedAt: now - 7 * HOUR_MS, finalSince: null }],
    [later, { collection: "finished", openedAt: now - 3 * HOUR_MS, finalSince: now - HOUR_MS }],
  ]);
  // No game here is polled: nothing writes while the scan counters are read.
  const server = await startServer(["--live", "--no-log", "--no-record", "--games", "48,50,51", "--interval", "3"], { env: restartEnv() });
  try {
    await settleStats();
    const before = await liveScans();
    const first = await openStream(server.base, "E2026:48");
    assert.equal(first.status, 200);
    const snapshot = await first.first<GameState>("snapshot", 10000);
    assert.equal(canonical(snapshot.data), canonical(done.state.data), "the final state as it was stored");
    assert.deepEqual(await first.first("end", 10000), { reason: "final" });
    first.close();
    await settleStats();
    const read = await liveScans();
    assert.ok(read > before, "the first view reads the game's rows");
    for (let i = 0; i < 3; i++) {
      const again = await openStream(server.base, "E2026:48");
      assert.equal(canonical((await again.first<GameState>("snapshot", 10000)).data), canonical(done.state.data));
      await again.first("end", 10000);
      again.close();
    }
    await settleStats();
    assert.equal(await liveScans(), read, "later views are served from memory");

    const expired = await openStream(server.base, "E2026:50");
    assert.equal(canonical((await expired.first<GameState>("snapshot", 10000)).data), canonical(stopped.state.data));
    assert.deepEqual(await expired.first("end", 10000), { reason: "expired" });
    expired.close();

    // A table that cannot be read fails the first view with 503; the game stays listed and the next request reads it.
    await withClient((c) => c.query(`alter table "live"."comparisons" rename to "comparisons_off"`));
    try {
      const failed = await fetch(`${server.base}/api/games/E2026/51/events`);
      assert.equal(failed.status, 503);
      assert.deepEqual(await failed.json(), { error: "Game unavailable" });
    } finally {
      await withClient((c) => c.query(`alter table "live"."comparisons_off" rename to "comparisons"`));
    }
    assert.match(server.output(), /stream rejected: E2026:51 could not be read from the database: /);
    assert.doesNotMatch(server.output(), /postgres(ql)?:\/\//, "no URL in the log");
    assert.ok((await listed(server.base)).some((g) => g.key === "E2026:51" && g.collection === "finished"));
    const recovered = await openStream(server.base, "E2026:51");
    assert.equal(recovered.status, 200);
    assert.equal(canonical((await recovered.first<GameState>("snapshot", 10000)).data), canonical(later.state.data));
    recovered.close();
  } finally {
    await server.stop();
    await dropLive();
  }
});

test("a 429 halt pushes every game, but a restored finished game whose rows were not read keeps them untouched", { skip: needsDatabase, timeout: 90000 }, async () => {
  await dropLive();
  await migrateDatabase(local());
  const now = Date.now();
  const done = gameAs("48");
  await seed([
    [done, { collection: "finished", openedAt: now - 3 * HOUR_MS, finalSince: now - HOUR_MS }],
    [gameAs("49", Math.floor(recording.events.length / 2)), { collection: "collecting", openedAt: now - HOUR_MS, finalSince: null }],
  ]);
  const snapshot = () =>
    withClient(async (c) => {
      const out: Record<string, unknown> = {};
      for (const t of TABLES) out[t] = Number((await c.query(`select count(*) as n from "live"."${t}" where season = 'E2026' and game = 48`)).rows[0].n);
      out.updated = (await c.query(`select updated_at from "live"."games" where season = 'E2026' and game = 48`)).rows[0].updated_at.toISOString();
      return out;
    });
  const stored = await snapshot();
  assert.deepEqual(Object.fromEntries(TABLES.map((t) => [t, stored[t]])), expectedCounts(done));
  const server = await startServer(["--live", "--no-log", "--no-record", "--games", "48,49", "--interval", "3"], { env: restartEnv({ MOCK_UPSTREAM_PATTERN: "429" }) });
  try {
    for (let i = 0; i < 100; i++) {
      const status = (await (await fetch(`${server.base}/api/status`)).json()) as { collection: { state: string } };
      if (status.collection.state === "halted") break;
      await new Promise((r) => setTimeout(r, 100));
    }
    assert.match(server.output(), /ACCESS RESTRICTED: HTTP 429/);
    await new Promise((r) => setTimeout(r, 2000)); // writes started by the halt settle
    assert.deepEqual(await snapshot(), stored);
  } finally {
    await server.stop();
    await dropLive();
  }
});

test("--auto restores a stored finished game still inside the listing window, not one that left it, and polls neither", { skip: needsDatabase, timeout: 90000 }, async () => {
  await dropLive();
  await migrateDatabase(local());
  const now = Date.now();
  const at = (ms: number) => new Date(ms).toISOString();
  const recent = gameAs("48"),
    old = gameAs("49");
  // `recent` started earlier today (UTC, up to 2 h ago); `old` at 23:00 UTC yesterday, so it left the listing window.
  const day = utcDay(now);
  const recentStart = now - Math.min(2 * HOUR_MS, day.since * 1000),
    oldStart = now - day.since * 1000 - HOUR_MS;
  recent.setSchedule({ start: at(recentStart), opensAt: at(recentStart - 600_000) });
  old.setSchedule({ start: at(oldStart), opensAt: at(oldStart - 600_000) });
  await seed([
    [recent, { collection: "finished", openedAt: recentStart - 600_000, finalSince: now }],
    [old, { collection: "finished", openedAt: oldStart - 600_000, finalSince: oldStart + 2 * HOUR_MS }],
  ]);
  const server = await startServer(["--live", "--auto", "--season", "E2026", "--no-log", "--no-record", "--interval", "3"], {
    env: restartEnv({ MOCK_SCHEDULE: JSON.stringify({ 48: Math.round((recentStart - now) / 1000), 49: Math.round((oldStart - now) / 1000) }) }),
  });
  try {
    assert.match(server.output(), /E2026:48 restored: finished$/m);
    assert.match(server.output(), /^Database: restored 1 game \(0 collecting, 1 finished, 0 expired\)$/m);
    for (let i = 0; i < 50 && !/schedule E2026 HTTP 200/.test(server.output()); i++) await new Promise((r) => setTimeout(r, 100));
    await new Promise((r) => setTimeout(r, 2000)); // discovery has run on the schedule read
    const games = await listed(server.base);
    assert.deepEqual(games.map((g) => [g.key, g.collection]), [["E2026:48", "finished"]]);
    assert.equal(requestsFor(server.output(), "48") + requestsFor(server.output(), "49"), 0, "neither game is polled");
  } finally {
    await server.stop();
    await dropLive();
  }
});

test("a restore query that fails stops the run with exit code 1, naming the restore and not the URL", { skip: needsDatabase, timeout: 60000 }, async () => {
  await dropLive();
  await migrateDatabase(local());
  await seed([[gameAs("48", Math.floor(recording.events.length / 2)), { collection: "collecting", openedAt: Date.now() - HOUR_MS, finalSince: null }]]);
  // The collecting game's rows cannot be read: one of its tables is missing.
  await withClient((c) => c.query(`alter table "live"."plays" rename to "plays_off"`));
  try {
    const output = await failedStart(["--live", "--no-log", "--no-record", "--games", "48", "--interval", "3"], restartEnv());
    assert.match(output, /Database restore failed: /);
    assert.doesNotMatch(output, /JMP Live ·/);
    assert.doesNotMatch(output, /postgres(ql)?:\/\//);
  } finally {
    await dropLive();
  }
});

test("a stop while the startup restore waits on the database ends the run cleanly, whether the restore then finishes or fails", { skip: needsDatabase, timeout: 90000 }, async () => {
  for (const after of ["finishes", "fails"] as const) {
    await dropLive();
    await migrateDatabase(local());
    // A finished game needs only the games read, so with the lock released the restore completes after the stop; a
    // collecting game needs a second read, which is the query terminated in the "fails" case.
    const collection = after === "finishes" ? "finished" : "collecting";
    await seed([[gameAs("48", Math.floor(recording.events.length / 2)), { collection, openedAt: Date.now() - HOUR_MS, finalSince: null }]]);
    // Another session holds live.games, so the restore's first read waits on it.
    const holder = new pg.Client({ connectionString: local() });
    await holder.connect();
    await holder.query(`begin; lock table "live"."games" in access exclusive mode`);
    const child = spawn(process.execPath, ["--import", "tsx", "--import", "./tests/support/mock-upstream.ts", "backend/src/index.ts", ...liveArgs, "--port", String(randomPort())], {
      cwd: root,
      env: { ...process.env, DB_URL: "", DB_TARGET: "local", LOCAL_DB_URL: local() },
      stdio: ["ignore", "pipe", "pipe", "ipc"],
    });
    let output = "";
    child.stdout!.on("data", (d) => (output += d));
    child.stderr!.on("data", (d) => (output += d));
    const waiting = () =>
      withClient(async (c) => (await c.query<{ pid: number }>(`select pid from pg_locks where not granted and relation = '"live"."games"'::regclass`)).rows.map((r) => r.pid));
    try {
      let pids: number[] = [];
      for (let i = 0; i < 200 && !pids.length; i++) {
        await new Promise((r) => setTimeout(r, 100));
        pids = await waiting();
      }
      assert.ok(pids.length, `the restore is waiting on the lock:\n${output}`);
      child.send("shutdown");
      await new Promise((r) => setTimeout(r, 500));
      // The restore's query then either completes or fails while the pool is already closing.
      if (after === "fails") await withClient((c) => c.query("select pg_terminate_backend(pid) from unnest($1::int[]) as pid", [pids]));
      await holder.query("rollback");
      const [code] = (await Promise.race([once(child, "exit"), new Promise((_, reject) => setTimeout(() => reject(Error(`still running 10 s after the stop:\n${output}`)), 10000))])) as [number];
      assert.equal(code, 0, `${after}: ${output}`);
      assert.doesNotMatch(output, /Called end on pool more than once|Database restore failed|JMP Live ·/, after);
    } finally {
      if (child.exitCode === null) {
        child.kill();
        await once(child, "exit");
      }
      await holder.end().catch(() => {});
      await dropLive();
    }
  }
});

test("stored games that cannot be restored are logged and start fresh; a restored game in its correction window says when it ends", { skip: needsDatabase, timeout: 90000 }, async () => {
  await dropLive();
  await migrateDatabase(local());
  const now = Date.now();
  const half = Math.floor(recording.events.length / 2);
  const finalSince = now - 4 * 60_000;
  await seed([
    [gameAs("48"), { collection: "collecting", openedAt: now - 2 * HOUR_MS, finalSince }],
    [gameAs("49", half), { collection: "collecting", openedAt: now - HOUR_MS, finalSince: null }],
    [gameAs("50", half), { collection: "collecting", openedAt: now - HOUR_MS, finalSince: null }],
  ]);
  // 49: a games row this service never writes; 50: play-by-play listed as data without its status.
  await withClient(async (c) => {
    await c.query(`update "live"."games" set schedule = '{"start":"soon"}' where season = 'E2026' and game = 49`);
    await c.query(`update "live"."games" set play_by_play_ended = null where season = 'E2026' and game = 50`);
  });
  const server = await startServer(["--live", "--no-log", "--no-record", "--games", "48,49,50", "--interval", "3"], { env: restartEnv({ MOCK_UPSTREAM_PATTERN: "503" }) });
  try {
    const output = server.output();
    assert.match(output, new RegExp(`E2026:48 restored: collecting, correction window ends ${new Date(finalSince + 600_000).toISOString().replace(/\./g, "\\.")}$`, "m"));
    assert.match(output, /E2026:49 not restored: bad schedule; starting fresh$/m);
    assert.match(output, /E2026:50 not restored: play-by-play without its status; starting fresh$/m);
    assert.match(output, /^Database: restored 1 game \(1 collecting, 0 finished, 0 expired\)$/m);
    const games = await listed(server.base);
    for (const key of ["E2026:49", "E2026:50"]) {
      const g = games.find((x) => x.key === key);
      assert.ok(g, `${key} is listed`);
      assert.equal(g!.header, undefined, `${key} starts with no data`);
      assert.equal(g!.collection, "collecting");
    }
    await new Promise((r) => setTimeout(r, 4000));
    assert.ok(requestsFor(server.output(), "49") > 0 && requestsFor(server.output(), "50") > 0, "both are polled as fresh games");
  } finally {
    await server.stop();
    await dropLive();
  }
});

// The collector lease (build-plan 35).
const leaseRow = () =>
  withClient(async (c) => (await c.query<{ holder: string; expires_at: Date }>(`select holder, expires_at from "live"."collector_lease" where id = 1`)).rows[0]);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

test("the collector lease is taken when free or expired, refused while held, renewed, and released only by its holder", { skip: needsDatabase, timeout: 60000 }, async () => {
  await dropLive();
  await migrateDatabase(local());
  const pool = new pg.Pool({ connectionString: local(), max: 2 });
  try {
    const a = createLease(pool, { holder: "a", ttlMs: 1500, renewMs: 200 });
    const b = createLease(pool, { holder: "b", ttlMs: 1500, renewMs: 200 });
    assert.deepEqual(await a.acquire(), { held: true });
    const refused = await b.acquire();
    assert.equal(refused.held, false);
    assert.equal(refused.held === false && refused.holder, "a");
    assert.ok(refused.held === false && Date.parse(refused.expiresAt) > Date.now());
    const first = (await leaseRow())!.expires_at.getTime();
    const lost: string[] = [];
    a.start((reason) => lost.push(reason));
    await sleep(700);
    assert.ok((await leaseRow())!.expires_at.getTime() > first, "renewal pushes the expiry ahead");
    assert.deepEqual(lost, []);
    // The holder stops renewing (it died): once the lease expires, another instance takes it.
    a.stop();
    assert.equal((await b.acquire()).held, false, "still held right after the last renewal");
    await sleep(1700);
    assert.deepEqual(await b.acquire(), { held: true });
    assert.equal((await leaseRow())!.holder, "b");
    // Release deletes only the caller's own lease.
    assert.equal(await a.release(), false);
    assert.equal((await leaseRow())!.holder, "b");
    assert.equal(await b.release(), true);
    assert.equal(await leaseRow(), undefined);
    // The table holds one row at most.
    await assert.rejects(withClient((c) => c.query(`insert into "live"."collector_lease" values (2, 'x', now(), now())`)));
  } finally {
    await pool.end();
    await dropLive();
  }
});

test("a holder learns it lost the lease when another instance holds it, or when no renewal succeeds for the TTL", { skip: needsDatabase, timeout: 60000 }, async () => {
  await dropLive();
  await migrateDatabase(local());
  const pool = new pg.Pool({ connectionString: local(), max: 2 });
  try {
    const taken = createLease(pool, { holder: "a", ttlMs: 3000, renewMs: 200 });
    await taken.acquire();
    const lost: string[] = [];
    taken.start((reason) => lost.push(reason));
    await withClient((c) => c.query(`update "live"."collector_lease" set holder = 'other'`));
    await sleep(600);
    assert.deepEqual(lost, ["another instance holds it"]);
    assert.equal(taken.lost(), "another instance holds it");
    assert.equal(await taken.release(), false, "a lost lease is not released");
    assert.equal((await leaseRow())!.holder, "other");

    // The database stops answering: errors are logged and retried until the TTL has passed since the last success.
    await withClient((c) => c.query(`delete from "live"."collector_lease"`));
    let down = false;
    const flaky = { query: ((...args: Parameters<pg.Pool["query"]>) => (down ? Promise.reject(Error("connection refused")) : pool.query(...args))) as pg.Pool["query"] };
    const lines: string[] = [];
    const stalled = createLease(flaky, { holder: "b", ttlMs: 1200, renewMs: 150, log: (l) => lines.push(l) });
    assert.deepEqual(await stalled.acquire(), { held: true });
    const reasons: string[] = [];
    stalled.start((reason) => reasons.push(reason));
    await sleep(300);
    down = true;
    await sleep(500);
    assert.deepEqual(reasons, [], "not lost before the TTL has passed");
    assert.ok(lines.some((l) => /Collector lease: renewal failed: connection refused/.test(l)));
    await sleep(900);
    assert.deepEqual(reasons, ["no renewal succeeded for 1.2 s"]);
  } finally {
    await pool.end();
    await dropLive();
  }
});

test("a fenced writer commits nothing once another instance holds the lease, and a takeover waits for a write in progress", { skip: needsDatabase, timeout: 60000 }, async () => {
  await dropLive();
  await migrateDatabase(local());
  const pool = new pg.Pool({ connectionString: local(), max: 3 });
  try {
    const lease = createLease(pool, { holder: "a" });
    await lease.acquire();
    const lost: string[] = [];
    const lines: string[] = [];
    const writer = createWriter(pool, (l) => lines.push(l), undefined, { fence: { holder: "a", onLost: (r) => lost.push(r) } });
    const store = replayed(Math.floor(recording.events.length / 2));
    writer.update(store);
    await writer.flush();
    assert.ok((await gameRows()) > 0, "written while the lease is held");
    const before = await withClient(async (c) => (await c.query(`select updated_at from "live"."games" where game = 66`)).rows[0].updated_at.getTime());

    await withClient((c) => c.query(`update "live"."collector_lease" set holder = 'b'`));
    for (const e of recording.events.slice(Math.floor(recording.events.length / 2))) store.apply(e);
    writer.update(store);
    await writer.flush();
    assert.deepEqual(lost, ["a write found another instance holds it"]);
    assert.deepEqual(lines, [], "a lost lease is not a write failure");
    const after = await withClient(async (c) => (await c.query(`select updated_at, phase from "live"."games" where game = 66`)).rows[0]);
    assert.equal(after.updated_at.getTime(), before, "nothing committed");
    writer.update(store);
    await writer.flush();
    await writer.close();
    assert.deepEqual(lost, ["a write found another instance holds it"], "reported once; no write or retry after it");
  } finally {
    await pool.end();
    await dropLive();
  }

  // A takeover statement blocks on the fenced write's lock until that write commits.
  await dropLive();
  await migrateDatabase(local());
  const held = new pg.Pool({ connectionString: local(), max: 2 });
  try {
    await createLease(held, { holder: "a" }).acquire();
    let release = () => {};
    const gate = new Promise<void>((r) => (release = r));
    let fenced = false;
    const writer = createWriter(
      hookedPool(held, async (text) => {
        if (text.includes("collector_lease")) fenced = true;
        else if (fenced && text.startsWith("insert")) await gate;
      }),
      () => {},
      undefined,
      { fence: { holder: "a", onLost: () => assert.fail("not lost") } },
    );
    writer.update(replayed());
    while (!fenced) await sleep(20);
    let takenAt = 0;
    const takeover = withClient((c) => c.query(`update "live"."collector_lease" set holder = 'b'`)).then(() => (takenAt = Date.now()));
    await sleep(400);
    assert.equal(takenAt, 0, "the takeover waits for the write");
    const releasedAt = Date.now();
    release();
    await writer.flush();
    await takeover;
    assert.ok(takenAt >= releasedAt);
    assert.equal((await leaseRow())!.holder, "b");
    assert.ok((await gameRows()) > 0, "the write that held the lock committed");
  } finally {
    await held.end();
    await dropLive();
  }
});

// End to end: --live runs against the local database with the collector lease.
const holdLease = (holder: string, seconds: number) =>
  withClient((c) => c.query(`insert into "live"."collector_lease" values (1, $1, now(), now() + $2 * interval '1 second')`, [holder, seconds]));
const leaseArgs = ["--live", "--no-log", "--no-record", "--games", "48", "--interval", "3"];
const game48Rows = () => withClient(async (c) => Number((await c.query(`select count(*) as n from "live"."games" where season = 'E2026' and game = 48`)).rows[0].n));
/** Waits until `check` holds, polling every 200 ms; fails with `what` after `ms`. */
async function until(check: () => boolean | Promise<boolean>, ms: number, what: string) {
  const end = Date.now() + ms;
  while (!(await check())) {
    if (Date.now() > end) assert.fail(`timed out waiting for ${what}`);
    await sleep(200);
  }
}
const statusOf = async (base: string) => ((await (await fetch(`${base}/api/status`)).json()) as ServiceStatus).collection.state;

test("a run that finds the lease held waits on standby, serving /healthz only, and takes over once the lease is free", { skip: needsDatabase, timeout: 90000 }, async () => {
  await dropLive();
  await migrateDatabase(local());
  await holdLease("elsewhere:1:abcd", 60);
  const server = await startServer(leaseArgs, { env: restartEnv({ MOCK_UPSTREAM_PATTERN: "same" }), gracefulStop: true });
  try {
    assert.match(server.output(), /Collector lease: held by elsewhere:1:abcd until \S+; standby, retrying every 5 s/);
    assert.equal((await fetch(`${server.base}/healthz`)).status, 200);
    assert.equal(await statusOf(server.base), "standby");
    assert.deepEqual(await listed(server.base), []);
    assert.equal((await fetch(`${server.base}/api/games/E2026/48/events`)).status, 404);
    await sleep(6000);
    assert.equal(requestsFor(server.output(), "48"), 0, "no upstream request on standby");
    assert.equal(await game48Rows(), 0, "no write on standby");

    await withClient((c) => c.query(`delete from "live"."collector_lease"`));
    await until(() => /Collector lease: acquired after standby; restoring and starting collection/.test(server.output()), 8000, "the takeover");
    // The line comes before the restore; "running" is reported only once the restore has finished.
    await until(async () => (await statusOf(server.base)) === "running", 8000, "the restore after the takeover");
    assert.deepEqual((await listed(server.base)).map((g) => g.key), ["E2026:48"]);
    await until(async () => requestsFor(server.output(), "48") > 0 && (await game48Rows()) === 1, 10000, "polling and writing");
    assert.match((await leaseRow())!.holder, /:\d+:[0-9a-f]{8}$/);
  } finally {
    await server.stop();
    await dropLive();
  }
});

test("when the holder stops gracefully it releases the lease and a standby run takes over; an expired lease is taken at startup", { skip: needsDatabase, timeout: 90000 }, async () => {
  await dropLive();
  await migrateDatabase(local());
  const env = restartEnv({ MOCK_UPSTREAM_PATTERN: "same" });
  const a = await startServer(leaseArgs, { env, gracefulStop: true });
  let b: Awaited<ReturnType<typeof startServer>> | null = null;
  try {
    assert.match(a.output(), /Collector lease: acquired \(\S+\); renewed every 10 s, expires 30 s after the last renewal/);
    b = await startServer(leaseArgs, { env, gracefulStop: true });
    assert.match(b.output(), /standby, retrying every 5 s/);
    await a.stop();
    assert.match(a.output(), /Collector lease: released/);
    await until(() => /acquired after standby/.test(b!.output()), 8000, "run B taking over");
    await until(async () => (await statusOf(b!.base)) === "running", 8000, "run B's restore");
    assert.deepEqual((await listed(b.base)).map((g) => g.key), ["E2026:48"]);
    await b.stop();
    b = null;
    assert.equal(await leaseRow(), undefined, "a graceful stop leaves no lease row");

    // A holder that died leaves an expired row: the next run takes it at once, with no standby.
    await holdLease("dead:1:0000", -1);
    const c = await startServer(leaseArgs, { env, gracefulStop: true });
    try {
      assert.match(c.output(), /Collector lease: acquired \(/);
      assert.doesNotMatch(c.output(), /standby/);
    } finally {
      await c.stop();
    }
  } finally {
    await a.stop();
    await b?.stop();
    await dropLive();
  }
});

test("a run whose lease another instance takes stops polling and writing at once and exits with code 1", { skip: needsDatabase, timeout: 90000 }, async () => {
  await dropLive();
  await migrateDatabase(local());
  const port = randomPort();
  // The recorded feed replays as it happened, so the game keeps changing and the run keeps writing.
  const child = spawn(process.execPath, ["--import", "tsx", "--import", "./tests/support/mock-upstream.ts", "backend/src/index.ts", ...leaseArgs, "--port", String(port)], {
    cwd: root,
    env: { ...process.env, DB_URL: "", DB_TARGET: "local", LOCAL_DB_URL: local(), MOCK_UPSTREAM_TRACE: "1" },
    // No IPC channel: the mock's message listener would keep the process alive after its own exit path.
    stdio: ["ignore", "pipe", "pipe"],
  });
  let output = "";
  child.stdout!.on("data", (d) => (output += d));
  child.stderr!.on("data", (d) => (output += d));
  const exited = once(child, "exit");
  try {
    await until(async () => (await game48Rows()) === 1, 20000, "the first write");
    await withClient((c) => c.query(`update "live"."collector_lease" set holder = 'thief:1:ffff'`));
    const updated = await withClient(async (c) => (await c.query(`select updated_at from "live"."games" where game = 48`)).rows[0].updated_at.getTime());
    const [code] = (await Promise.race([exited, sleep(20000).then(() => assert.fail(`still running 20 s after the takeover:\n${output}`))])) as [number];
    assert.equal(code, 1, output);
    assert.match(output, /Collector lease lost: (another instance holds it|a write found another instance holds it); polling stopped, exiting/);
    assert.doesNotMatch(output, /Collector lease: released/);
    assert.equal((await leaseRow())!.holder, "thief:1:ffff", "the new holder's lease is left alone");
    const after = await withClient(async (c) => (await c.query(`select updated_at from "live"."games" where game = 48`)).rows[0].updated_at.getTime());
    assert.equal(after, updated, "nothing written after the takeover");
    // Polling stops once the loss is found (at the next write or renewal): no new game request starts after that line.
    assert.equal(requestsFor(output.slice(output.indexOf("Collector lease lost")), "48"), 0, "no request after the loss");
  } finally {
    if (child.exitCode === null) {
      child.kill();
      await exited;
    }
    await dropLive();
  }
});

test("a renewal still in flight when the holder releases is not a loss", { skip: needsDatabase, timeout: 60000 }, async () => {
  await dropLive();
  await migrateDatabase(local());
  const pool = new pg.Pool({ connectionString: local(), max: 3 });
  try {
    let inFlight = false;
    // Renewals reach the database 400 ms late, so release's delete lands first.
    const slow = {
      query: (async (...args: Parameters<pg.Pool["query"]>) => {
        if (typeof args[0] === "string" && args[0].startsWith("update")) {
          inFlight = true;
          await sleep(400);
        }
        return pool.query(...args);
      }) as pg.Pool["query"],
    };
    const lease = createLease(slow, { holder: "a", ttlMs: 5000, renewMs: 100 });
    await lease.acquire();
    const lost: string[] = [];
    lease.start((reason) => lost.push(reason));
    await until(() => inFlight, 2000, "a renewal in flight");
    assert.equal(await lease.release(), true);
    await sleep(700);
    assert.deepEqual(lost, []);
    assert.equal(lease.lost(), null);
    assert.equal(await leaseRow(), undefined);
  } finally {
    await pool.end();
    await dropLive();
  }
});

/** A --live run on the local database, spawned without the test server helper, with an IPC channel for a graceful stop. */
function spawnLive(env: Record<string, string> = {}) {
  const child = spawn(process.execPath, ["--import", "tsx", "--import", "./tests/support/mock-upstream.ts", "backend/src/index.ts", ...leaseArgs, "--port", String(randomPort())], {
    cwd: root,
    env: { ...process.env, DB_URL: "", DB_TARGET: "local", LOCAL_DB_URL: local(), MOCK_UPSTREAM_PATTERN: "same", ...env },
    stdio: ["ignore", "pipe", "pipe", "ipc"],
  });
  let output = "";
  child.stdout!.on("data", (d) => (output += d));
  child.stderr!.on("data", (d) => (output += d));
  const exited = once(child, "exit");
  return {
    child,
    output: () => output,
    exit: async () => ((await Promise.race([exited, sleep(15000).then(() => assert.fail(`still running:\n${output}`))])) as [number])[0],
    kill: async () => {
      if (child.exitCode === null && child.signalCode === null) {
        child.kill();
        await exited;
      }
    },
  };
}

test("the lease is renewed while a slow startup restore runs", { skip: needsDatabase, timeout: 90000 }, async () => {
  await dropLive();
  await migrateDatabase(local());
  await seed([[gameAs("48", Math.floor(recording.events.length / 2)), { collection: "collecting", openedAt: Date.now() - HOUR_MS, finalSince: null }]]);
  // The restore's first read waits on this lock for longer than one renewal period.
  const holder = new pg.Client({ connectionString: local() });
  await holder.connect();
  await holder.query(`begin; lock table "live"."games" in access exclusive mode`);
  const run = spawnLive();
  try {
    await until(async () => !!(await leaseRow()), 15000, "the lease to be taken");
    const first = (await leaseRow())!.expires_at.getTime();
    await sleep(11500);
    assert.ok((await leaseRow())!.expires_at.getTime() > first, "renewed while the restore waited");
    assert.doesNotMatch(run.output(), /JMP Live ·/, "still restoring");
    await holder.query("rollback");
    await until(() => /JMP Live ·/.test(run.output()), 15000, "the server to start");
    run.child.send("shutdown");
    assert.equal(await run.exit(), 0, run.output());
    assert.equal(await leaseRow(), undefined);
  } finally {
    await holder.end().catch(() => {});
    await run.kill();
    await dropLive();
  }
});

test("a lease taken while the run stops, or before a failed startup restore, is released", { skip: needsDatabase, timeout: 90000 }, async () => {
  await dropLive();
  await migrateDatabase(local());
  // The startup acquire waits on a lock on the lease table; the stop arrives meanwhile, then the acquire completes.
  const holder = new pg.Client({ connectionString: local() });
  await holder.connect();
  await holder.query(`begin; lock table "live"."collector_lease" in access exclusive mode`);
  const run = spawnLive();
  try {
    await until(
      () => withClient(async (c) => (await c.query(`select 1 from pg_locks where not granted and relation = '"live"."collector_lease"'::regclass`)).rowCount! > 0),
      15000,
      "the acquire to wait on the lock",
    );
    run.child.send("shutdown");
    await sleep(500);
    await holder.query("rollback");
    assert.equal(await run.exit(), 0, run.output());
    assert.match(run.output(), /Collector lease: released/);
    assert.equal(await leaseRow(), undefined, "the lease taken during the stop is released");
  } finally {
    await holder.end().catch(() => {});
    await run.kill();
  }

  // A startup restore that fails releases the lease it took before stopping.
  await dropLive();
  await migrateDatabase(local());
  await seed([[gameAs("48", Math.floor(recording.events.length / 2)), { collection: "collecting", openedAt: Date.now() - HOUR_MS, finalSince: null }]]);
  await withClient((c) => c.query(`alter table "live"."plays" rename to "plays_off"`));
  try {
    const output = await failedStart(leaseArgs, restartEnv());
    assert.match(output, /Database restore failed: /);
    assert.equal(await leaseRow(), undefined, "released before the run stopped");
  } finally {
    await dropLive();
  }
});

// Removing games 7 days after their start (fix: delete live games after 7 days).
/** Rows per game code in every live table. */
const rowsPerGame = () =>
  withClient(async (c) => {
    const out: Record<string, Record<string, number>> = {};
    for (const t of TABLES)
      for (const r of (await c.query(`select game, count(*) as n from "live"."${t}" where season = 'E2026' group by game`)).rows) (out[String(r.game)] ??= {})[t] = Number(r.n);
    return out;
  });
/** Stores games started `days` ago, as an earlier run's writer would have. */
async function seedAged(games: [code: string, days: number, collection: "finished" | "collecting" | "expired"][]) {
  const now = Date.now();
  await seed(
    games.map(([code, days, collection]) => {
      const store = gameAs(code);
      const start = new Date(now - days * 86_400_000).toISOString();
      store.setSchedule({ start, opensAt: start });
      return [store, { collection, openedAt: now - days * 86_400_000, finalSince: collection === "collecting" ? null : now - days * 86_400_000 + 2 * HOUR_MS }];
    }),
  );
}

test("a removal pass deletes old games from all eight live tables, keeps recent, collecting, and held ones, and needs the lease", { skip: needsDatabase, timeout: 60000 }, async () => {
  await dropLive();
  await migrateDatabase(local());
  const pool = new pg.Pool({ connectionString: local(), max: 2 });
  try {
    await seedAged([["48", 8, "finished"], ["49", 6, "finished"], ["50", 30, "collecting"], ["51", 9, "expired"], ["52", 10, "finished"]]);
    const before = await rowsPerGame();
    for (const code of ["48", "49", "50", "51", "52"]) assert.deepEqual(Object.keys(before[code] ?? {}).sort(), [...TABLES].sort(), `game ${code} has rows in every table`);

    // Without the lease nothing is removed.
    await assert.rejects(pruneGames(pool, "a", new Set()), PruneLeaseLost);
    assert.deepEqual(await rowsPerGame(), before);

    const lease = createLease(pool, { holder: "a" });
    await lease.acquire();
    assert.equal(await pruneGames(pool, "a", new Set(["E2026:52"])), 2);
    const after = await rowsPerGame();
    assert.deepEqual(Object.keys(after).sort(), ["49", "50", "52"]);
    for (const code of ["49", "50", "52"]) assert.deepEqual(after[code], before[code]);
    // Nothing left to remove: a second pass removes nothing.
    assert.equal(await pruneGames(pool, "a", new Set(["E2026:52"])), 0);
    await lease.release();
  } finally {
    await pool.end();
    await dropLive();
  }
});

test("a removal pass keeps a game that went back to collecting after its read, ends on a lost lease, and stops when asked", { skip: needsDatabase, timeout: 60000 }, async () => {
  await dropLive();
  await migrateDatabase(local());
  const pool = new pg.Pool({ connectionString: local(), max: 2 });
  const lease = createLease(pool, { holder: "a" });
  const left = async () => Object.keys(await rowsPerGame()).sort();
  try {
    await lease.acquire();
    // Read as finished, collecting again by the time its transaction runs: kept, the other one removed.
    await seedAged([["48", 8, "finished"], ["49", 8, "finished"]]);
    const stale = {
      query: (async (...args: Parameters<pg.Pool["query"]>) => {
        const result = await pool.query(...args);
        await withClient((c) => c.query(`update "live"."games" set collection = 'collecting' where game = 48`));
        return result;
      }) as pg.Pool["query"],
      connect: () => pool.connect(),
    };
    assert.equal(await pruneGames(stale, "a", new Set()), 1);
    assert.deepEqual(await left(), ["48"]);

    // The lease is taken over after the first game: that game is gone, the pass ends with PruneLeaseLost, the other stays.
    await dropLive();
    await migrateDatabase(local());
    await lease.acquire();
    await seedAged([["48", 8, "finished"], ["49", 8, "finished"]]);
    let connects = 0;
    const takenOver = {
      query: pool.query.bind(pool) as pg.Pool["query"],
      connect: async () => {
        if (++connects === 2) await withClient((c) => c.query(`update "live"."collector_lease" set holder = 'other'`));
        return pool.connect();
      },
    };
    await assert.rejects(pruneGames(takenOver, "a", new Set()), PruneLeaseLost);
    assert.equal((await left()).length, 1);

    // A stopping run ends the pass before the next game.
    await dropLive();
    await migrateDatabase(local());
    await lease.acquire();
    await seedAged([["48", 8, "finished"], ["49", 8, "finished"], ["50", 8, "finished"]]);
    let asked = 0;
    assert.equal(await pruneGames(pool, "a", new Set(), { stopped: () => asked++ > 0 }), 1);
    assert.equal((await left()).length, 2);
  } finally {
    await lease.release().catch(() => {});
    await pool.end();
    await dropLive();
  }
});

test("a --live run removes games older than 7 days before its restore, says so, and keeps a recent one", { skip: needsDatabase, timeout: 90000 }, async () => {
  await dropLive();
  await migrateDatabase(local());
  const now = Date.now();
  const at = (ms: number) => new Date(ms).toISOString();
  const recent = gameAs("48"),
    old = gameAs("49");
  const recentStart = now - 2 * 86_400_000,
    oldStart = now - 8 * 86_400_000;
  recent.setSchedule({ start: at(recentStart), opensAt: at(recentStart - 600_000) });
  old.setSchedule({ start: at(oldStart), opensAt: at(oldStart - 600_000) });
  await seed([
    [recent, { collection: "finished", openedAt: recentStart - 600_000, finalSince: recentStart + 2 * HOUR_MS }],
    [old, { collection: "finished", openedAt: oldStart - 600_000, finalSince: oldStart + 2 * HOUR_MS }],
  ]);
  const server = await startServer(["--live", "--games", "48", "--season", "E2026", "--no-log", "--no-record", "--interval", "3"], { env: restartEnv({}) });
  try {
    const output = server.output();
    assert.match(output, /Database: removed 1 game older than 7 days$/m);
    assert.match(output, /E2026:48 restored: finished$/m);
    assert.doesNotMatch(output, /E2026:49 restored/);
    assert.ok(output.indexOf("removed 1 game") < output.indexOf("E2026:48 restored"), "removal runs before the restore");
    const left = await withClient(async (c) => (await c.query(`select game from "live"."plays" where game in (48, 49) group by game order by game`)).rows.map((r) => r.game));
    assert.deepEqual(left, [48]);
  } finally {
    await server.stop();
    await dropLive();
  }
});

test("a stop during a removal pass ends it after the current game, releases the lease, and exits 0 without a lost lease", { skip: needsDatabase, timeout: 90000 }, async () => {
  await dropLive();
  await migrateDatabase(local());
  await seedAged([["48", 8, "finished"], ["49", 8, "finished"], ["50", 8, "finished"]]);
  // Another session holds live.plays, so the pass's first game waits on its delete there.
  const holder = new pg.Client({ connectionString: local() });
  await holder.connect();
  await holder.query(`begin; lock table "live"."plays" in access exclusive mode`);
  const child = spawn(process.execPath, ["--import", "tsx", "--import", "./tests/support/mock-upstream.ts", "backend/src/index.ts", ...liveArgs, "--port", String(randomPort())], {
    cwd: root,
    env: { ...process.env, DB_URL: "", DB_TARGET: "local", LOCAL_DB_URL: local() },
    stdio: ["ignore", "pipe", "pipe", "ipc"],
  });
  let output = "";
  child.stdout!.on("data", (d) => (output += d));
  child.stderr!.on("data", (d) => (output += d));
  try {
    let waiting = 0;
    for (let i = 0; i < 200 && !waiting; i++) {
      await new Promise((r) => setTimeout(r, 100));
      waiting = await withClient(async (c) => (await c.query(`select count(*) as n from pg_locks where not granted and relation = '"live"."plays"'::regclass`)).rows[0].n);
      waiting = Number(waiting);
    }
    assert.ok(waiting, `the pass is waiting on the lock:\n${output}`);
    child.send("shutdown");
    await new Promise((r) => setTimeout(r, 500));
    await holder.query("rollback");
    const [code] = (await Promise.race([once(child, "exit"), new Promise((_, reject) => setTimeout(() => reject(Error(`still running 10 s after the stop:\n${output}`)), 10000))])) as [number];
    assert.equal(code, 0, output);
    assert.doesNotMatch(output, /Collector lease lost|removing games older than 7 days failed/, output);
    assert.equal(Object.keys(await rowsPerGame()).length, 2, "only the game in progress was removed");
    assert.equal(await leaseRow(), undefined, "the lease was released");
  } finally {
    if (child.exitCode === null) {
      child.kill();
      await once(child, "exit");
    }
    await holder.end().catch(() => {});
    await dropLive();
  }
});
