import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readdirSync } from "node:fs";
import { request } from "node:http";
import { join } from "node:path";
import { root, startServer, type RunningServer } from "./support/server.ts";

type Reply = { status: number; headers: Record<string, string | string[] | undefined>; body: string };

// fetch() normalizes "..", so traversal attempts go out as raw request paths.
const raw = (server: RunningServer, path: string) =>
  new Promise<Reply>((resolve, reject) => {
    const req = request({ host: "127.0.0.1", port: server.port, path, method: "GET" }, (res) => {
      let body = "";
      res.setEncoding("utf8");
      res.on("data", (chunk) => (body += chunk));
      res.on("end", () => resolve({ status: res.statusCode ?? 0, headers: res.headers, body }));
    });
    req.on("error", reject);
    req.end();
  });

const built = existsSync(join(root, "dist/index.html"));

test("production HTTP contract: API, static files, 404, traversal", { skip: !built && "run npm run build first", timeout: 30000 }, async () => {
  const server = await startServer(["--no-log", "--no-record", "--production"]);
  try {
    const api = await raw(server, "/api/games");
    assert.equal(api.status, 200);
    assert.match(String(api.headers["content-type"]), /^application\/json/);
    assert.equal(api.headers["cache-control"], "no-store");
    assert.equal(api.headers["x-powered-by"], undefined);
    const games = JSON.parse(api.body);
    assert.equal(games.length, 1);
    assert.equal(games[0].mode, "replay");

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
