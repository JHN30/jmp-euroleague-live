import { createServer } from "node:http";
import { mkdirSync, openSync, writeSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { resolve } from "node:path";
import express, { type NextFunction, type Request, type Response } from "express";
import { Server } from "socket.io";
import { Replay, loadRecordings } from "./replay.ts";
import { GameStore } from "./state.ts";
import { finishedGame } from "./timeline.ts";
import { diffState } from "./changes.ts";
import { gamesRouter } from "./routes/games.ts";
import type { GameListing } from "../shared/model.ts";
import { Poller, describeSchedule, timestamp } from "./live.ts";
import { OPEN_BEFORE_MS } from "./schedule.ts";
import { Recorder } from "./recorder.ts";
import { ResourceMonitor } from "./resources.ts";
const root = fileURLToPath(new URL("../", import.meta.url));
const flags = new Set(["--live", "--replay", "--production", "--no-log", "--no-record"]),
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
// Three modes: playback (default; a finished game downloaded once and played in the browser), --replay (the same
// recording pushed over Socket.IO with shared controls, a test tool for the live path), and --live.
const live = parsed.has("--live"),
  replaying = parsed.has("--replay"),
  production = parsed.has("--production");
if (live && replaying) throw Error("Use either --live or --replay, not both");
const mode = live ? "LIVE" : replaying ? "REPLAY" : "PLAYBACK";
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
// Playback serves every game in data/; the shared --replay test tool replays the first, game 48 in the bundled set.
const available = live ? null : loadRecordings(resolve(root, "data"));
if (available) {
  for (const warning of available.warnings) console.warn(`data/${warning}`);
  if (!available.recordings.length) throw Error("No recordings found in data/. Add E2026-48.json.gz or run npm run record.");
}
const recording = available?.recordings[0] ?? null;
const replay = recording && replaying ? new Replay(recording) : null;
const finished = new Map(
  available && !replaying ? available.recordings.map(finishedGame).map((g) => [g.listing.key, g] as const) : [],
);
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
const listings = (): GameListing[] => [
  ...currentStores().map(({ state: s }) => ({
    key: s.key,
    season: s.season,
    game: s.game,
    mode: s.mode,
    phase: s.phase,
    header: s.data.header,
    schedule: s.schedule,
  })),
  ...[...finished.values()].map((g) => g.listing),
];
const app = express();
app.disable("x-powered-by");
app.use("/api", gamesRouter(listings, finished));
// Dev serves the app through Vite; production serves the built files from dist/. Vite is created after the HTTP server
// (its HMR socket shares that server), so it is read per request.
app.use((req, res, next) => (vite ? vite.middlewares(req, res, next) : next()));
if (production) app.use(express.static(resolve(root, "dist")));
app.use((_req, res) => {
  res.status(404).type("text/plain").send("Not found");
});
app.use((_err: unknown, _req: Request, res: Response, _next: NextFunction) => {
  res.status(500).type("text/plain").send("Request failed");
});
const server = createServer(app);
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
// Viewers get the full state once on watch, then only what changed since the last state delivered to the game's room.
// Nothing is sent when nothing changed; the game list goes to every socket only when it differs from the last one sent.
const delivered = new Map(currentStores().map((s) => [s.state.key, structuredClone(s.state)]));
let listed = JSON.stringify(listings());
const sendGames = () => {
  const now = JSON.stringify(listings());
  if (now !== listed) {
    listed = now;
    io.emit("games", JSON.parse(now));
  }
};
const broadcast = (store: GameStore) => {
  const previous = delivered.get(store.state.key);
  const update = previous ? diffState(previous, store.state) : null;
  if (previous && !update) return;
  delivered.set(store.state.key, structuredClone(store.state));
  if (update) io.to(store.state.key).emit("update", update);
  else io.to(store.state.key).emit("snapshot", store.state);
  sendGames();
};
// A shared replay seek rebuilds the store and restarts its revisions, so control changes resend the full state.
const resend = (store: GameStore) => {
  delivered.set(store.state.key, structuredClone(store.state));
  io.to(store.state.key).emit("snapshot", store.state);
  sendGames();
};
io.on("connection", (socket) => {
  log(`${timestamp()} socket ${socket.id} connected via ${socket.conn.transport.name} (${io.engine.clientsCount} open)`);
  socket.conn.once("upgrade", () => log(`${timestamp()} socket ${socket.id} upgraded to ${socket.conn.transport.name}`));
  socket.on("watch", (key: unknown, ack?: (x: unknown) => void) => {
    const store = typeof key === "string" ? find(key) : undefined;
    if (!store) {
      log(`${timestamp()} socket ${socket.id} watch ${String(key)} rejected: unknown game`);
      ack?.({ error: "Unknown game", games: listings() });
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
      if (!replay) throw Error("Shared replay controls need the --replay mode");
      replay.control(command);
      resend(replay.store);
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
    }, { season, observe: (result) => monitor?.countRequest(result.bytes) })
  : null;
let resourceTimer: NodeJS.Timeout | null = null;
server.listen(port, "127.0.0.1", () => {
  log(`JMP Live · ${mode} · ${production ? "production" : "dev"} · http://localhost:${port}`);
  for (const g of finished.values())
    log(`Playback ${g.listing.key}: ${g.listing.header?.homeCode ?? "?"}–${g.listing.header?.awayCode ?? "?"}, ${g.listing.phase} (timeline built on first request)`);
  if (poller) {
    log(`Games ${stores.map((s) => s.state.key).join(", ")} · --interval ${intervalSeconds}s`);
    log(`Schedule: ${describeSchedule(interval, stores.length)}`);
    log(`Start times: the season schedule is read at startup; each game is polled from ${OPEN_BEFORE_MS / 60_000} min before its start`);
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
