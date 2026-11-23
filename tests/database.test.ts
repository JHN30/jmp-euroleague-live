// The database foundation: migrations confined to the `live` schema, and how a --live run starts with, without, and
// against a broken database. The cases that need Postgres use LOCAL_DB_URL (backend/.env or the environment) and skip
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
import { migrateDatabase, migrationCount, pendingMigrations } from "../backend/src/db/migrate.ts";
import { randomPort, root, startServer } from "./support/server.ts";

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
