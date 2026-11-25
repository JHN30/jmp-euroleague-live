import { test } from "node:test";
import assert from "node:assert/strict";
import { copyFileSync, existsSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { request } from "node:http";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { loadRecordings } from "../backend/src/recordings.ts";
import { setTimeout as delay } from "node:timers/promises";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { randomPort, root, startServer, type RunningServer } from "./support/server.ts";
import { follow, openStream } from "./support/events.ts";
import { apiProxy } from "../frontend/dev-server.ts";
import { originCheck } from "../backend/src/routes/events.ts";

type Reply = { status: number; headers: Record<string, string | string[] | undefined>; body: string };

// fetch() normalizes "..", so traversal attempts go out as raw request paths.
const raw = (server: RunningServer, path: string, headers: Record<string, string> = {}) =>
  new Promise<Reply>((resolve, reject) => {
    const req = request({ host: "127.0.0.1", port: server.port, path, method: "GET", headers }, (res) => {
      let body = "";
      res.setEncoding("utf8");
      res.on("data", (chunk) => (body += chunk));
      res.on("end", () => resolve({ status: res.statusCode ?? 0, headers: res.headers, body }));
    });
    req.on("error", reject);
    req.end();
  });

const built = existsSync(join(root, "frontend/dist/index.html"));
const timeline = "/api/games/E2026/66/timeline";
const compiled = join(root, "backend/dist/backend/src/index.js");

test("compiled backend: plain node runs backend/dist with the same data paths, and refuses --production without --live", {
  skip: !(built && existsSync(compiled)) && "run npm run build first",
  timeout: 30000,
}, async () => {
  const port = randomPort();
  // No --import tsx: the build must run on its own and resolve data/ from the backend folder. The production server is
  // live only, and a live run here would reach EuroLeague, so the built page is checked in the production HTTP contract.
  const refused = spawn(process.execPath, [compiled, "--production", "--no-log", "--no-record", "--port", String(port)], {
    cwd: root,
    stdio: ["ignore", "ignore", "pipe"],
  });
  let refusal = "";
  refused.stderr.on("data", (d) => (refusal += d));
  const [code] = await once(refused, "close");
  assert.equal(code, 1);
  // One clear line, no stack trace.
  assert.equal(refusal, "Error: --production serves live games only; play recorded games with npm run dev\n");
  const child = spawn(process.execPath, [compiled, "--no-log", "--no-record", "--port", String(port)], {
    cwd: root,
    stdio: ["ignore", "pipe", "pipe"],
  });
  let output = "";
  child.stdout.on("data", (d) => (output += d));
  child.stderr.on("data", (d) => (output += d));
  const base = `http://127.0.0.1:${port}`;
  try {
    for (let i = 0; ; i++) {
      try {
        if ((await fetch(`${base}/healthz`)).ok) break;
      } catch {}
      if (child.exitCode !== null || i > 100) throw Error(`compiled backend did not start:\n${output}`);
      await delay(100);
    }
    assert.deepEqual(await (await fetch(`${base}/healthz`)).json(), { ok: true });
    const games = (await (await fetch(`${base}/api/games`)).json()) as { key: string }[];
    assert.deepEqual(games.map((g) => g.key), ["E2026:66"]);
    assert.match(output, /JMP Live · PLAYBACK · dev/);
  } finally {
    const exit = once(child, "exit");
    child.kill("SIGTERM");
    await exit;
  }
});

test("playback timeline: cacheable, gzip on request, ETag revalidation, 400 and 404", { timeout: 30000 }, async () => {
  const server = await startServer(["--no-log", "--no-record"]);
  try {
    const gz = await raw(server, timeline, { "Accept-Encoding": "gzip, deflate" });
    assert.equal(gz.status, 200);
    assert.match(String(gz.headers["content-type"]), /^application\/json/);
    assert.equal(gz.headers["content-encoding"], "gzip");
    assert.equal(gz.headers["cache-control"], "no-cache");
    assert.match(String(gz.headers.vary), /Accept-Encoding/);
    const plain = await raw(server, timeline);
    assert.equal(plain.status, 200);
    assert.equal(plain.headers["content-encoding"], undefined);
    const body = JSON.parse(plain.body);
    assert.equal(body.key, "E2026:66");
    assert.ok(body.frames.length > 100 && body.start < body.open && body.open < body.end);
    assert.ok(Number(gz.headers["content-length"]) < Number(plain.headers["content-length"]) / 10);
    const etag = String(plain.headers.etag);
    assert.ok(etag);
    const again = await raw(server, timeline, { "If-None-Match": etag });
    assert.equal(again.status, 304);
    assert.equal(again.body, "");
    for (const path of ["/api/games/2026/66/timeline", "/api/games/E2026/66x/timeline", "/api/games/E2026/12345/timeline"]) {
      const bad = await raw(server, path);
      assert.equal(bad.status, 400, path);
      assert.deepEqual(JSON.parse(bad.body), { error: "Invalid game" });
    }
    const unknown = await raw(server, "/api/games/E2026/49/timeline");
    assert.equal(unknown.status, 404);
    assert.deepEqual(JSON.parse(unknown.body), { error: "No playback for this game" });
  } finally {
    await server.stop();
  }
});

test("--live lists its games and serves no timeline", { timeout: 30000 }, async () => {
  const server = await startServer(["--no-log", "--no-record", "--production", "--live", "--games", "48", "--interval", "3"], {
    env: { MOCK_UPSTREAM_PATTERN: "same" },
  });
  try {
    const games = JSON.parse((await raw(server, "/api/games")).body);
    assert.equal(games[0].mode, "live");
    assert.equal(games[0].data, undefined);
    assert.equal((await raw(server, timeline)).status, 404);
  } finally {
    await server.stop();
  }
});

test("playback games list: every recording, game 66 first", { timeout: 30000 }, async () => {
  const server = await startServer(["--no-log", "--no-record"]);
  try {
    const games = JSON.parse((await raw(server, "/api/games")).body);
    // Every game file in data/ is a playback game; game 66 is first and so the default.
    const expected = loadRecordings(fileURLToPath(new URL("../backend/data", import.meta.url))).recordings.map((r) => `${r.season}:${r.game}`);
    assert.deepEqual(games.map((g: { key: string }) => g.key), expected);
    assert.equal(games[0].key, "E2026:66");
    assert.deepEqual(Object.keys(games[0]).sort(), ["game", "header", "key", "mode", "phase", "season"]);
    assert.equal(games[0].mode, "playback");
    assert.equal(games[0].phase, "final");
    assert.deepEqual(games[0].header.score, [85, 82]);
  } finally {
    await server.stop();
  }
});

test("production HTTP contract: API, static files, 404, traversal", { skip: !built && "run npm run build first", timeout: 30000 }, async () => {
  const server = await startServer(["--no-log", "--no-record", "--production", "--live", "--games", "48", "--interval", "3"], {
    env: { MOCK_UPSTREAM_PATTERN: "same" },
  });
  try {
    const api = await raw(server, "/api/games");
    assert.equal(api.status, 200);
    assert.match(String(api.headers["content-type"]), /^application\/json/);
    assert.equal(api.headers["cache-control"], "no-store");
    assert.equal(api.headers["x-powered-by"], undefined);
    assert.equal(JSON.parse(api.body)[0].key, "E2026:48");

    const page = await raw(server, "/");
    assert.equal(page.status, 200);
    assert.match(String(page.headers["content-type"]), /^text\/html/);
    assert.match(page.body, /<div id="root"><\/div>/);
    assert.match(page.body, /\/assets\/index-[\w-]+\.js/);

    const script = readdirSync(join(root, "frontend/dist/assets")).find((f) => f.endsWith(".js"))!;
    const asset = await raw(server, `/assets/${script}`);
    assert.equal(asset.status, 200);
    assert.match(String(asset.headers["content-type"]), /^(text|application)\/javascript/);

    const missing = await raw(server, "/no-such-page");
    assert.equal(missing.status, 404);
    assert.equal(missing.body, "Not found");

    for (const path of ["/../package.json", "/%2e%2e/package.json", "/..%2fpackage.json", "/assets/..%2f..%2fpackage.json"]) {
      const attempt = await raw(server, path);
      assert.notEqual(attempt.status, 200, path);
      assert.doesNotMatch(attempt.body, /jmp-euroleague-live-demo/, path);
    }
  } finally {
    await server.stop();
  }
});

test("dev HTTP contract: the Vite page server serves the page and proxies /api; the backend serves only the API", { timeout: 60000 }, async () => {
  const server = await startServer(["--no-log", "--no-record"]);
  try {
    const page = await server.page();
    const html = await fetch(`${page}/`);
    assert.equal(html.status, 200);
    assert.match(await html.text(), /\/src\/main\.tsx/);
    const proxied = await fetch(`${page}/api/games`);
    assert.equal(proxied.status, 200);
    assert.equal(proxied.headers.get("cache-control"), "no-store");
    const notFound = await raw(server, "/");
    assert.equal(notFound.status, 404);
    assert.equal(notFound.body, "Not found");
    assert.equal((await raw(server, "/api/games")).status, 200);
    assert.equal((await raw(server, "/healthz")).status, 200);
  } finally {
    await server.stop();
  }
});

test("dev proxy: the page's own origin opens a live stream that updates through Vite; a foreign origin is still rejected", { timeout: 60000 }, async () => {
  const server = await startServer(["--live", "--no-log", "--no-record", "--games", "48", "--interval", "3"], {
    env: { MOCK_UPSTREAM_PATTERN: "change,same" },
  });
  try {
    const page = await server.page();
    const own = await openStream(page, "E2026:48", { Origin: page });
    try {
      assert.equal(own.status, 200);
      const { states, updates } = follow(own);
      // Updates arrive as they happen (about every 3 s here), not held back until the 20 s keep-alive.
      for (let i = 0; i < 100 && !updates.length; i++) await delay(100);
      assert.ok(updates.length > 0, "an update arrived through the proxy");
      assert.equal(states[0].key, "E2026:48");
    } finally {
      own.close();
    }
    const foreign = await openStream(page, "E2026:48", { Origin: "http://evil.example" });
    foreign.close();
    assert.equal(foreign.status, 403);
    assert.match(server.output(), /stream rejected: origin http:\/\/evil\.example/);
    // Dev stays same-origin: a page on another localhost port gets no CORS grant through the proxy, as from the backend.
    for (const base of [page, server.base]) {
      const other = await fetch(`${base}/api/games`, { headers: { Origin: "http://localhost:9999" } });
      await other.body?.cancel();
      assert.equal(other.headers.get("access-control-allow-origin"), null, base);
    }
  } finally {
    await server.stop();
  }
});

test("dev proxy targets the backend's --host: loopback for the wildcards, brackets for IPv6; the page's origin is rewritten to one the backend accepts", () => {
  const target = (host?: string) => apiProxy(3001, host)["/api"].target;
  assert.equal(target(), "http://127.0.0.1:3001");
  assert.equal(target("0.0.0.0"), "http://127.0.0.1:3001");
  assert.equal(target("::"), "http://127.0.0.1:3001");
  assert.equal(target("192.168.1.5"), "http://192.168.1.5:3001");
  assert.equal(target("::1"), "http://[::1]:3001");
  // Whatever the target, the rewritten Origin is the one originCheck always accepts.
  const rewritten: string[] = [];
  const proxy = { on: (_event: string, fn: (req: { setHeader: (k: string, v: string) => void }, incoming: { headers: Record<string, string> }) => void) => {
    fn({ setHeader: (_k, v) => rewritten.push(v) }, { headers: { origin: "http://127.0.0.1:5173", host: "127.0.0.1:5173" } });
  } };
  (apiProxy(3001, "192.168.1.5")["/api"].configure as unknown as (p: typeof proxy) => void)(proxy);
  assert.deepEqual(rewritten, ["http://127.0.0.1:3001"]);
  assert.equal(originCheck(3001)(rewritten[0]), "accept");
});

test("loadRecordings with a file list reads only those files", () => {
  const dir = mkdtempSync(join(tmpdir(), "jmp-data-"));
  try {
    copyFileSync(join(root, "backend", "data", "E2026-66.json.gz"), join(dir, "E2026-66.json.gz"));
    // Not gzip: reading it would add a "skipped" warning.
    writeFileSync(join(dir, "E2026-1.json.gz"), "not a recording");
    const only = loadRecordings(dir, ["E2026-66.json.gz"]);
    assert.deepEqual(only.recordings.map((r) => r.game), ["66"]);
    assert.deepEqual(only.warnings, [], "the unlisted broken file was never opened");
    assert.equal(loadRecordings(dir).warnings.length, 1, "without a list every file is read");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("playback --games lists only those recordings, and an unknown game stops startup naming the available ones", { timeout: 30000 }, async () => {
  const server = await startServer(["--no-log", "--no-record", "--games", "66"]);
  try {
    const games = (await fetch(`${server.base}/api/games`).then((r) => r.json())) as { key: string }[];
    assert.deepEqual(games.map((g) => g.key), ["E2026:66"]);
  } finally {
    await server.stop();
  }
  await assert.rejects(
    startServer(["--no-log", "--no-record", "--games", "999"]),
    /No playback recording for E2026:999 in data\/\. Available: E2026:66\b.*Use --games all/s,
  );
});

test("a port already in use stops startup with one clear line and exit code 1", { timeout: 30000 }, async () => {
  const first = await startServer(["--no-log", "--no-record"]);
  try {
    // Spawned directly: startServer would take the first server answering on that port for the second one.
    const second = spawn(process.execPath, ["--import", "tsx", "backend/src/index.ts", "--no-log", "--no-record", "--port", String(first.port)], {
      cwd: root,
      env: { ...process.env, DB_URL: "", LOCAL_DB_URL: "" },
      stdio: ["ignore", "ignore", "pipe"],
    });
    let stderr = "";
    second.stderr.on("data", (d) => (stderr += d));
    const [code] = await once(second, "close");
    assert.equal(code, 1);
    assert.equal(stderr, `Error: Port ${first.port} on 127.0.0.1 is already in use: stop the other server or choose another --port
`);
  } finally {
    await first.stop();
  }
});
