// The database foundation and the live data tables: migrations confined to the `live` schema, how a --live run starts with,
// without, and against a broken database, and how the writer stores a game's rows. The cases that need Postgres use LOCAL_DB_URL (backend/.env or the environment) and skip
// without it. They drop and recreate `live` in that database, so they refuse anything but a local host.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { existsSync, readFileSync } from "node:fs";
import { createServer, connect, type AddressInfo } from "node:net";
import { join } from "node:path";
import { parse } from "dotenv";
import pg from "pg";
import { QUERY_TIMEOUT_MS, migrateDatabase, migrationCount, openDatabase, pendingMigrations } from "../backend/src/db/migrate.ts";
import { createWriter, type WriterPool } from "../backend/src/db/writer.ts";
import { TABLES, rowsOf } from "../backend/src/db/rows.ts";
import { redact } from "../backend/src/db/env.ts";
import { loadRecording } from "../backend/src/recordings.ts";
import { GameStore } from "../backend/src/state.ts";
import { randomPort, root, startServer } from "./support/server.ts";
import { openStream } from "./support/events.ts";
import type { GameState } from "../shared/model.ts";

const envFile = join(root, "backend/.env");
const localUrl = process.env.LOCAL_DB_URL ?? (existsSync(envFile) ? parse(readFileSync(envFile)).LOCAL_DB_URL : undefined) ?? "";
const needsDatabase = localUrl ? false : "LOCAL_DB_URL is not set (backend/.env)";
const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]", "::1"]);
/**
 * The local database's URL; throws for any other host, before anything is dropped. pg lets a `host` (or `hostaddr`) query
 * parameter override the URL's host, so any such parameter is refused too.
 */
const checkLocal = (value: string) => {
  const url = new URL(value);
  const override = [...url.searchParams.keys()].find((k) => /^host(addr)?$/i.test(k));
  if (override) throw Error(`LOCAL_DB_URL must not set the ${override} parameter: these tests drop the live schema`);
  if (!LOCAL_HOSTS.has(url.hostname)) throw Error(`LOCAL_DB_URL must point at a local Postgres (localhost), not ${url.hostname}: these tests drop the live schema`);
  return value;
};
const local = () => checkLocal(localUrl);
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
  assert.throws(() => checkLocal("postgresql://u:p@ep-x.neon.tech/db?sslmode=require"), /not ep-x.neon.tech/);
  assert.throws(() => checkLocal("postgresql://u:p@localhost:5432/db?host=remote.example.com"), /must not set the host parameter/);
  assert.throws(() => checkLocal("postgresql://u:p@localhost/db?HostAddr=10.0.0.1"), /must not set the HostAddr parameter/);
  for (const ok of ["postgresql://u:p@localhost:5432/db", "postgresql://u:p@127.0.0.1/db", "postgresql://u:p@[::1]:5432/db"]) assert.equal(checkLocal(ok), ok);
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
    assert.deepEqual(tables, ["__drizzle_migrations", ...TABLES].sort());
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
/** A pool whose clients count their statements (BEGIN and COMMIT included). */
function countingPool() {
  const pool = new pg.Pool({ connectionString: local(), max: 2 });
  const counted = { statements: 0 };
  const wrapped: WriterPool = {
    connect: (async () => {
      const client = await pool.connect();
      if (wrappedClients.has(client)) return client;
      wrappedClients.add(client);
      const query = client.query.bind(client);
      client.query = ((...args: Parameters<typeof query>) => {
        counted.statements++;
        return query(...args);
      }) as typeof client.query;
      return client;
    }) as WriterPool["connect"],
  };
  return { pool, wrapped, counted };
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

/** Makes every insert or update of a comparisons row fail: comparisons is the last table written, so earlier tables' statements have run when it fails. */
/** Pooled clients come back on a later connect; each is wrapped once. */
const wrappedClients = new WeakSet<object>();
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
  const wrapped: WriterPool = {
    connect: (async () => {
      const client = await pool.connect();
      if (wrappedClients.has(client)) return client;
      wrappedClients.add(client);
      const query = client.query.bind(client);
      client.query = (async (...args: Parameters<typeof query>) => {
        const text = typeof args[0] === "string" ? args[0] : "";
        if (text === "begin") {
          seen.begins++;
          seen.most = Math.max(seen.most, ++seen.open);
          // Hold the transaction open briefly, so overlapping writes would be seen.
          await new Promise((r) => setTimeout(r, 50));
        }
        try {
          return await query(...args);
        } finally {
          if (text === "commit" || text === "rollback") seen.open--;
        }
      }) as typeof client.query;
      return client;
    }) as WriterPool["connect"],
  };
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

test("forget drops a game: its next update replaces its rows again, and a failed write of it is not retried", { skip: needsDatabase, timeout: 60000 }, async () => {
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

    // A failed write of a game that is then forgotten gets neither a timed retry nor a last attempt at close.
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
    assert.equal(await gameRows(), 0);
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
      withClient(async (c) => Number((await c.query(`select coalesce(sum(coalesce(seq_scan, 0) + coalesce(idx_scan, 0)), 0) as n from pg_stat_user_tables where schemaname = 'live' and relname <> '__drizzle_migrations'`)).rows[0].n));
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
