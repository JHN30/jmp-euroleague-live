import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { mkdirSync, openSync, writeSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { resolve, relative, extname, isAbsolute } from "node:path";
import { Server } from "socket.io";
import { Replay, loadRecording } from "./replay.ts";
import { GameStore } from "./state.ts";
import { Poller, describeSchedule, timestamp } from "./live.ts";
import { Recorder } from "./recorder.ts";
import { ResourceMonitor } from "./resources.ts";
const root = fileURLToPath(new URL("../", import.meta.url));
const flags = new Set(["--live", "--production", "--no-log", "--no-record"]),
  options = new Set(["--season", "--games", "--interval", "--port", "--record-dir", "--resource-interval"]);
// `npm run dev --interval 10` (no `--`) hands the flag to npm, not the server, which would then run on defaults.
for (const name of [...flags, ...options]) {
  const value = process.env[`npm_config_${name.slice(2)}`];
  if (value !== undefined && !process.argv.slice(2).some((a) => a === name || a.startsWith(name + "=")))
    throw Error(`npm consumed ${name}. Put server arguments after --, e.g. npm run dev -- --live --games 54 --interval 10`);
}
const parsed = new Map<string, string>();
// Accept `--name value` and `--name=value`. Unknown flags and missing values are errors, never silent defaults.
for (let i = 0, args = process.argv.slice(2); i < args.length; i++) {
  const [name, inline] = args[i].split(/=(.*)/s, 2);
  if (flags.has(name) && inline === undefined) parsed.set(name, "true");
  else if (options.has(name)) {
    const value = inline ?? args[++i];
    if (value === undefined || value === "" || value.startsWith("--")) throw Error(`${name} needs a value`);
    parsed.set(name, value);
  } else throw Error(`Unknown argument ${args[i]}. Use --live --season E2026 --games 49,50 --interval 10 --port 3000`);
}
const arg = (name: string, fallback: string) => parsed.get(name) ?? fallback;
const live = parsed.has("--live"),
  production = parsed.has("--production");
const season = arg("--season", "E2026"),
  games = arg("--games", "48").split(",");
const intervalSeconds = Number(arg("--interval", "30")),
  interval = intervalSeconds * 1000,
  port = Number(arg("--port", "3000")),
  resourceSeconds = Number(arg("--resource-interval", "60"));
if (!/^E\d{4}$/.test(season) || !games.length || games.length > 12 || games.some((g) => !/^\d{1,4}$/.test(g)))
  throw Error("Use --season E2026 --games 49,50 (up to 12 games)");
if (!Number.isFinite(interval) || interval < 3000) throw Error("--interval must be a number of seconds, at least 3");
if (!Number.isInteger(port) || port < 1 || port > 65535) throw Error("Invalid --port");
if (!Number.isInteger(resourceSeconds) || resourceSeconds < 1 || resourceSeconds > 3600)
  throw Error("--resource-interval must be a whole number of seconds from 1 to 3600");
// Live runs measure their own cost: a RESOURCES line every --resource-interval seconds and a summary on shutdown.
const monitor = live ? new ResourceMonitor() : null;
// Live runs write every terminal line to logs/ as it is printed, so the file is complete even if the process is killed.
const logFile = live && !parsed.has("--no-log")
  ? resolve(root, "logs", `${season}_${games.join("-")}_${new Date().toISOString().replace(/[:.]/g, "-")}.log`)
  : null;
if (logFile) mkdirSync(resolve(root, "logs"), { recursive: true });
const logFd = logFile ? openSync(logFile, "a") : null;
const log = (line: string) => {
  const text = line + "\n";
  process.stdout.write(text);
  if (logFd !== null) {
    writeSync(logFd, text);
    monitor?.addLogBytes(Buffer.byteLength(text));
  }
};
const replay = live ? null : new Replay(loadRecording(resolve(root, "data/E2026-48.json.gz")));
const stores = live ? games.map((g) => new GameStore(season, g, "live")) : [];
// Live runs also record observations.csv and changed raw snapshots per game, in the research-monitor format.
const recordDir = resolve(root, arg("--record-dir", "recordings"));
const recorders = new Map(
  live && !parsed.has("--no-record")
    ? stores.map((s) => [
        s.state.key,
        new Recorder(resolve(recordDir, `monitor-${s.state.season}-${s.state.game}-live-only`), (bytes, snapshot) =>
          monitor?.addRecordingBytes(bytes, snapshot),
        ),
      ])
    : [],
);
const currentStores = () => (replay ? [replay.store] : stores);
const find = (key: string) => currentStores().find((s) => s.state.key === key);
const dist = resolve(root, "dist");
const server = createServer(async (req, res) => {
  try {
    const url = new URL(req.url ?? "/", `http://127.0.0.1:${port}`);
    if (url.pathname === "/api/games") {
      res.setHeader("Content-Type", "application/json");
      res.setHeader("Cache-Control", "no-store");
      res.end(JSON.stringify(currentStores().map((s) => s.state)));
      return;
    }
    if (vite) {
      vite.middlewares(req, res, () => {
        res.statusCode = 404;
        res.end("Not found");
      });
      return;
    }
    const raw = decodeURIComponent(url.pathname);
    const path = resolve(dist, raw === "/" ? "index.html" : raw.slice(1));
    // path.relative works with both separators; a string prefix check on "/" rejected every file on Windows.
    const inside = relative(dist, path);
    if (!inside || inside.startsWith("..") || isAbsolute(inside)) {
      res.statusCode = 403;
      res.end();
      return;
    }
    try {
      const data = await readFile(path);
      const types: Record<string, string> = {
        ".html": "text/html",
        ".js": "text/javascript",
        ".css": "text/css",
        ".svg": "image/svg+xml",
      };
      res.setHeader("Content-Type", types[extname(path)] ?? "application/octet-stream");
      res.end(data);
    } catch {
      res.statusCode = 404;
      res.end("Not found");
    }
  } catch {
    res.statusCode = 500;
    res.end("Request failed");
  }
});
// HMR shares the app's HTTP server instead of a fixed port 24678, which a second running instance cannot bind.
const vite = production
  ? null
  : await (await import("vite")).createServer({ root, server: { middlewareMode: true, hmr: { server } }, appType: "spa" });
const io = new Server(server, {
  maxHttpBufferSize: 16000,
  allowRequest: (req, cb) => {
    const origin = req.headers.origin;
    const allowed = !origin || origin === `http://127.0.0.1:${port}` || origin === `http://localhost:${port}`;
    if (!allowed) log(`${timestamp()} socket rejected: origin ${origin} (open http://localhost:${port})`);
    cb(null, allowed);
  },
});
const summaries = () =>
  currentStores().map((s) => ({ key: s.state.key, header: s.state.data.header, phase: s.state.phase }));
const broadcast = (store: GameStore) => {
  io.to(store.state.key).emit("snapshot", store.state);
  io.emit("games", summaries());
};
io.on("connection", (socket) => {
  log(`${timestamp()} socket ${socket.id} connected via ${socket.conn.transport.name} (${io.engine.clientsCount} open)`);
  socket.conn.once("upgrade", () => log(`${timestamp()} socket ${socket.id} upgraded to ${socket.conn.transport.name}`));
  socket.on("watch", (key: unknown, ack?: (x: unknown) => void) => {
    const store = typeof key === "string" ? find(key) : undefined;
    if (!store) {
      log(`${timestamp()} socket ${socket.id} watch ${String(key)} rejected: unknown game`);
      ack?.({ error: "Unknown game", games: summaries() });
      return;
    }
    for (const room of socket.rooms) if (room !== socket.id) socket.leave(room);
    socket.join(store.state.key);
    socket.emit("snapshot", store.state);
    ack?.({ ok: true, revision: store.state.revision });
    log(
      `${timestamp()} socket ${socket.id} watching ${store.state.key} at revision ${store.state.revision} (${io.sockets.adapter.rooms.get(store.state.key)?.size ?? 0} in room)`,
    );
  });
  socket.on("replay-control", (command: unknown, ack?: (x: unknown) => void) => {
    try {
      if (!replay) throw Error("Replay is unavailable in live mode");
      replay.control(command);
      broadcast(replay.store);
      ack?.({ ok: true });
    } catch (e) {
      ack?.({ error: e instanceof Error ? e.message : String(e) });
    }
  });
  socket.on("disconnect", (reason) =>
    log(`${timestamp()} socket ${socket.id} disconnected: ${reason} (${io.engine.clientsCount} open)`),
  );
});
let previous = Date.now();
const timer = replay
  ? setInterval(() => {
      const now = Date.now();
      if (replay.tick(now - previous)) broadcast(replay.store);
      previous = now;
    }, 250)
  : null;
const poller = live
  ? new Poller(stores, interval, broadcast, log, (store, endpoint, result) => {
      recorders.get(store.state.key)?.record(endpoint, result);
      monitor?.countRequest(result.bytes);
    })
  : null;
let resourceTimer: NodeJS.Timeout | null = null;
server.listen(port, "127.0.0.1", () => {
  log(`JMP Live · ${live ? "LIVE" : "REPLAY"} · ${production ? "production" : "dev"} · http://localhost:${port}`);
  if (poller) {
    log(`Games ${stores.map((s) => s.state.key).join(", ")} · --interval ${intervalSeconds}s`);
    log(`Schedule: ${describeSchedule(interval)}`);
    if (logFile) log(`Logging to ${logFile}`);
    for (const r of recorders.values()) log(`Recording to ${r.folder}`);
    if (monitor) {
      log(`Resources: a RESOURCES line every ${resourceSeconds}s and a summary on shutdown`);
      resourceTimer = setInterval(() => log(monitor.line(io.of("/").sockets.size)), resourceSeconds * 1000);
    }
    void poller.run().catch((e) => {
      log(`${timestamp()} POLLER STOPPED: ${e instanceof Error ? (e.stack ?? e.message) : String(e)}`);
      process.exitCode = 1;
    });
  }
});
let stopping = false;
const shutdown = async () => {
  if (stopping) return;
  stopping = true;
  if (timer) clearInterval(timer);
  if (resourceTimer) clearInterval(resourceTimer);
  if (monitor) log(monitor.summary());
  poller?.stop.abort();
  io.close();
  await vite?.close();
  server.close();
};
process.on("SIGINT", () => void shutdown());
process.on("SIGTERM", () => void shutdown());
