import { test } from "node:test";
import assert from "node:assert/strict";
import { copyFileSync, existsSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { request } from "node:http";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { loadRecordings } from "../server/recordings.ts";
import { root, startServer, type RunningServer } from "./support/server.ts";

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

const built = existsSync(join(root, "dist/index.html"));
const timeline = "/api/games/E2026/48/timeline";

test("playback timeline: cacheable, gzip on request, ETag revalidation, 400 and 404", { timeout: 30000 }, async () => {
  const server = await startServer(["--no-log", "--no-record", "--production"]);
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
    assert.equal(body.key, "E2026:48");
    assert.ok(body.frames.length > 100 && body.start < body.open && body.open < body.end);
    assert.ok(Number(gz.headers["content-length"]) < Number(plain.headers["content-length"]) / 10);
    const etag = String(plain.headers.etag);
    assert.ok(etag);
    const again = await raw(server, timeline, { "If-None-Match": etag });
    assert.equal(again.status, 304);
    assert.equal(again.body, "");
    for (const path of ["/api/games/2026/48/timeline", "/api/games/E2026/48x/timeline", "/api/games/E2026/12345/timeline"]) {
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

test("production HTTP contract: API, static files, 404, traversal", { skip: !built && "run npm run build first", timeout: 30000 }, async () => {
  const server = await startServer(["--no-log", "--no-record", "--production"]);
  try {
    const api = await raw(server, "/api/games");
    assert.equal(api.status, 200);
    assert.match(String(api.headers["content-type"]), /^application\/json/);
    assert.equal(api.headers["cache-control"], "no-store");
    assert.equal(api.headers["x-powered-by"], undefined);
    const games = JSON.parse(api.body);
    // Every game file in data/ is a playback game; game 48 is first and so the default.
    const expected = loadRecordings(fileURLToPath(new URL("../data", import.meta.url))).recordings.map((r) => `${r.season}:${r.game}`);
    assert.deepEqual(games.map((g: { key: string }) => g.key), expected);
    assert.equal(games[0].key, "E2026:48");
    assert.deepEqual(Object.keys(games[0]).sort(), ["game", "header", "key", "mode", "phase", "season"]);
    assert.equal(games[0].mode, "playback");
    assert.equal(games[0].phase, "final");
    assert.deepEqual(games[0].header.score, [100, 82]);

    const page = await raw(server, "/");
    assert.equal(page.status, 200);
    assert.match(String(page.headers["content-type"]), /^text\/html/);
    assert.match(page.body, /<div id="root"><\/div>/);
    assert.match(page.body, /\/assets\/index-[\w-]+\.js/);

    const script = readdirSync(join(root, "dist/assets")).find((f) => f.endsWith(".js"))!;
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

test("dev HTTP contract: Vite serves the page and the API still answers", { timeout: 60000 }, async () => {
  const server = await startServer(["--no-log", "--no-record"]);
  try {
    const page = await raw(server, "/");
    assert.equal(page.status, 200);
    assert.match(page.body, /\/src\/main\.tsx/);
    const api = await raw(server, "/api/games");
    assert.equal(api.status, 200);
    assert.equal(api.headers["cache-control"], "no-store");
  } finally {
    await server.stop();
  }
});

test("loadRecordings with a file list reads only those files", () => {
  const dir = mkdtempSync(join(tmpdir(), "jmp-data-"));
  try {
    copyFileSync(join(root, "data", "E2026-48.json.gz"), join(dir, "E2026-48.json.gz"));
    // Not gzip: reading it would add a "skipped" warning.
    writeFileSync(join(dir, "E2026-1.json.gz"), "not a recording");
    const only = loadRecordings(dir, ["E2026-48.json.gz"]);
    assert.deepEqual(only.recordings.map((r) => r.game), ["48"]);
    assert.deepEqual(only.warnings, [], "the unlisted broken file was never opened");
    assert.equal(loadRecordings(dir).warnings.length, 1, "without a list every file is read");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("playback --games lists only those recordings, and an unknown game stops startup naming the available ones", { timeout: 30000 }, async () => {
  const server = await startServer(["--no-log", "--no-record", "--production", "--games", "48"]);
  try {
    const games = (await fetch(`${server.base}/api/games`).then((r) => r.json())) as { key: string }[];
    assert.deepEqual(games.map((g) => g.key), ["E2026:48"]);
  } finally {
    await server.stop();
  }
  await assert.rejects(
    startServer(["--no-log", "--no-record", "--production", "--games", "999"]),
    /No playback recording for E2026:999 in data\/\. Available: E2026:48\b.*Use --games all/s,
  );
});
