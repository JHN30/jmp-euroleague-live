import { createServer } from "node:http";
import { mkdirSync, openSync, writeSync } from "node:fs";
import { resolve } from "node:path";
import express, { type NextFunction, type Request, type Response } from "express";
import { loadRecordings, recordingFiles } from "./recordings.ts";
import { GameStore } from "./state.ts";
import { finishedGame } from "./timeline.ts";
import { gamesRouter } from "./routes/games.ts";
import { eventsRouter, type StreamWindow } from "./routes/events.ts";
import type { GameListing, ServiceStatus } from "../../shared/model.ts";
import { FINAL_WINDOW_MS, Poller, describeSchedule, timestamp } from "./live.ts";
import { OPEN_BEFORE_MS } from "./schedule.ts";
import { LIST_AFTER_MS, LIST_BEFORE_MS } from "./fixtures.ts";
import { Recorder } from "./recorder.ts";
import { ResourceMonitor } from "./resources.ts";
import { MAX_GAMES, parseOptions, usage } from "./options.ts";
import { backendRoot } from "./paths.ts";
import { databaseConfig, databaseHost, errorText, redact } from "./db/env.ts";
import { openDatabase } from "./db/migrate.ts";
import { createWriter, type Writer } from "./db/writer.ts";
import { dataFromRows, readGameRows, readStoredGames, restorable, restoredStore, storedGame, type StoredGame } from "./db/restore.ts";
// The backend package folder: data/, logs/, recordings/, and ../frontend/dist are relative to it.
const root = backendRoot;
const options = parseOptions(process.argv.slice(2), process.env);
// --help prints the options and exits before any file, server, or upstream request is opened.
if (options.help) {
  process.stdout.write(`${usage}\n`);
  process.exit(0);
}
// Two modes: playback (default; finished games downloaded once and played in the browser) and --live.
const { live, auto, production, season, games, intervalSeconds, host, port, publicOrigin, resourceSeconds } = options;
const mode = live ? "LIVE" : "PLAYBACK";
const interval = intervalSeconds * 1000;
// Live runs measure their own cost: a RESOURCES line every --resource-interval seconds and a summary on shutdown.
const monitor = live ? new ResourceMonitor() : null;
// Live runs write every terminal line to logs/ as it is printed, so the file is complete even if the process is killed.
const logFile = live && options.log
  ? resolve(root, "logs", `${season}_${auto ? "auto" : games.join("-")}_${new Date().toISOString().replace(/[:.]/g, "-")}.log`)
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
// Playback serves the --games recordings from data/ (every one with --games all); the others are never read.
const dataDir = resolve(root, "data");
const wanted = !live && games.length ? games.map((g) => `${season}-${g}.json.gz`) : undefined;
if (wanted) {
  const files = recordingFiles(dataDir);
  const missing = wanted.filter((f) => !files.includes(f));
  if (missing.length) {
    const key = (f: string) => f.replace(".json.gz", "").replace("-", ":");
    const names = files.sort((a, b) => a.localeCompare(b, undefined, { numeric: true })).map(key);
    throw Error(
      `No playback recording for ${missing.map(key).join(", ")} in data/. Available: ${names.join(", ")}. Use --games all to list every recording.`,
    );
  }
}
const available = live ? null : loadRecordings(dataDir, wanted);
if (available) {
  for (const warning of available.warnings) console.warn(`data/${warning}`);
  if (!available.recordings.length) throw Error("No recordings found in data/. Add a recording such as E2026-66.json.gz or run npm run record.");
}
const finished = new Map(available ? available.recordings.map(finishedGame).map((g) => [g.listing.key, g] as const) : []);
// The live games. With --auto the poller lists and removes them in place as the schedule and the clock say, so this
// array is shared, never replaced.
const stores = live ? games.map((g) => new GameStore(season, g, "live")) : [];
// Live runs also record observations.csv and changed raw snapshots per game, in the research-monitor format. Manual runs
// create every recorder at startup; --auto creates one on a game's first request and drops it when the game is removed.
const recordDir = resolve(root, options.recordDir);
const newRecorder = (s: GameStore) =>
  new Recorder(resolve(recordDir, `monitor-${s.state.season}-${s.state.game}-live-only`), (bytes, snapshot) =>
    monitor?.addRecordingBytes(bytes, snapshot),
  );
const recorders = new Map(live && options.record && !auto ? stores.map((s) => [s.state.key, newRecorder(s)]) : []);
const recorderFor = (store: GameStore) => {
  let recorder = recorders.get(store.state.key);
  if (!recorder && auto && options.record) {
    recorder = newRecorder(store);
    recorders.set(store.state.key, recorder);
    log(`${timestamp()} ${store.state.key} recording to ${recorder.folder}`);
  }
  return recorder;
};
// Created after the router and its listings (the poller reports to them), so read through this variable.
let poller: Poller | null = null;
const listings = (): GameListing[] => [
  ...stores.map(({ state: s }) => ({
    key: s.key,
    season: s.season,
    game: s.game,
    mode: s.mode,
    phase: s.phase,
    header: s.data.header,
    schedule: s.schedule,
    collection: poller?.collectionState(s.key) ?? "scheduled",
  })),
  ...[...finished.values()].map((g) => g.listing),
];
const app = express();
app.disable("x-powered-by");
// A game streams while it is polled: from its opening until its final correction window is over or it expires. A game
// waiting for a collection slot keeps its stream open and gets updates once it collects.
const windowOf = (store: GameStore): StreamWindow => {
  const { key, schedule } = store.state;
  if (poller?.expired.has(key)) return "expired";
  if (poller?.finished.has(key)) return "finished";
  const waiting = !poller?.opened.has(key) && !!schedule && Date.parse(schedule.opensAt) > Date.now();
  return waiting ? "before" : "open";
};
// Built from memory on every request and push: never an upstream call.
const serviceStatus = (): ServiceStatus => ({
  mode: auto ? "auto" : live ? "manual" : "playback",
  schedule: poller?.scheduleStatus() ?? null,
  collection: {
    state: poller?.halt ? "halted" : "running",
    halt: poller?.halt ?? null,
    limit: MAX_GAMES,
    collecting: poller?.collecting() ?? [],
    excluded: poller?.excludedKeys() ?? [],
  },
  window: auto
    ? {
        from: new Date(Date.now() - LIST_BEFORE_MS).toISOString(),
        to: new Date(Date.now() + LIST_AFTER_MS).toISOString(),
      }
    : null,
  maxTrackingHours: options.maxTrackingHours,
});
// Restored finished and expired games whose rows have not been read yet: they hold only their games row (header, phase,
// schedule), so they are never handed to the writer, whose first write of a game replaces its rows. The first stream
// request reads the rest, once (concurrent requests share the read), and keeps it.
const unread = new Set<string>();
const loading = new Map<string, Promise<void>>();
let redactDatabase = (message: string) => message;
const readRows = (store: GameStore): Promise<void> | null => {
  const { key, season: s, game } = store.state;
  if (!unread.has(key) || !database) return null;
  let read = loading.get(key);
  if (!read) {
    read = readGameRows(database.pool, s, [game])
      .then((rows) => {
        store.state.data = dataFromRows(rows.get(game)!);
        unread.delete(key);
      })
      .catch((e: unknown) => {
        throw Error(redactDatabase(errorText(e)));
      })
      .finally(() => loading.delete(key));
    loading.set(key, read);
  }
  return read;
};
const write = (store: GameStore) => {
  if (!unread.has(store.state.key)) writer?.update(store);
};
const events = eventsRouter(() => stores, listings, windowOf, port, log, publicOrigin, serviceStatus, readRows);
// Process health only: it answers while the server serves HTTP, whatever the schedule, the polling, or a 403/429 say, so
// a platform health check never restarts the service to resume polling. No upstream calls.
app.get("/api/status", (_req, res) => {
  res.set("Cache-Control", "no-store").json(serviceStatus());
});
app.get("/healthz", (_req, res) => {
  res.set("Cache-Control", "no-store").json({ ok: true });
});
app.use("/api", gamesRouter(listings, finished));
app.use("/api", events.router);
// Production serves the built page from frontend/dist with the API on one port. In dev the backend serves only the API;
// the page comes from the Vite dev server (`npm run dev` starts both), which proxies /api here.
if (production) app.use(express.static(resolve(root, "../frontend/dist")));
app.use((_req, res) => {
  res.status(404).type("text/plain").send("Not found");
});
app.use((_err: unknown, _req: Request, res: Response, _next: NextFunction) => {
  res.status(500).type("text/plain").send("Request failed");
});
const server = createServer(app);
// With a database, every change pushed to viewers is also written to the live tables (the writer is set after startup).
let writer: Writer | null = null;
poller = live
  ? new Poller(stores, interval, (store) => {
      events.broadcast(store);
      write(store);
    }, log, (store, endpoint, result) => {
      recorderFor(store)?.record(endpoint, result);
      monitor?.countRequest(result.bytes);
    }, {
      season,
      observe: (result) => monitor?.countRequest(result.bytes),
      refreshMs: options.scheduleRefreshMinutes * 60_000,
    }, {
      onStatus: () => events.pushStatus(),
      maxTrackingMs: options.maxTrackingHours === null ? null : options.maxTrackingHours * 3_600_000,
      auto,
      // A removed game's recorder goes with it; then the streams follow the list.
      onGames: (removed) => {
        for (const key of removed) {
          recorders.delete(key);
          writer?.forget(key);
          unread.delete(key);
        }
        events.sync();
      },
      // A new collection state, opening, or final first seen is stored for a restart (nothing goes to viewers).
      onLifecycle: write,
    })
  : null;
let resourceTimer: NodeJS.Timeout | null = null;
// The local default keeps its clickable address; any other bind names where it listens and the page's public origin.
const address =
  host === "127.0.0.1" && !publicOrigin
    ? `http://localhost:${port}`
    : `listening on ${host.includes(":") ? `[${host}]` : host}:${port}${publicOrigin ? ` · public origin ${publicOrigin}` : ""}`;
let database: Awaited<ReturnType<typeof openDatabase>> | null = null;
let databaseLine: string | null = null;
// Printed after the startup banner: one line per restored game, then the count.
const restoreLines: string[] = [];
/**
 * Puts the stored games this run restores (db/restore.ts `restorable`) in place before polling starts: a collecting game
 * with all its rows, a finished or expired one with its games row only. A failed query stops the run; a row that cannot
 * be restored is logged and its game starts fresh.
 */
async function restoreGames(pool: NonNullable<typeof database>["pool"]) {
  const candidates: StoredGame[] = [];
  for (const row of await readStoredGames(pool, season, auto ? null : games)) {
    try {
      candidates.push(storedGame(row));
    } catch (e) {
      restoreLines.push(`${timestamp()} ${season}:${String(row.game)} not restored: ${errorText(e)}; starting fresh`);
    }
  }
  const chosen = restorable(candidates, auto ? null : games, Date.now());
  const collecting = chosen.filter((g) => g.lifecycle.collection === "collecting").map((g) => g.game);
  const rows = collecting.length ? await readGameRows(pool, season, collecting) : new Map();
  const counts = { collecting: 0, finished: 0, expired: 0 };
  for (const stored of chosen) {
    const { collection, finalSince } = stored.lifecycle;
    const key = `${season}:${stored.game}`;
    let data = null;
    if (collection === "collecting") {
      try {
        data = dataFromRows(rows.get(stored.game));
      } catch (e) {
        restoreLines.push(`${timestamp()} ${key} not restored: ${errorText(e)}; starting fresh`);
        continue;
      }
    }
    const store = restoredStore(stored, data);
    const i = stores.findIndex((s) => s.state.key === key);
    if (i >= 0) stores[i] = store;
    else stores.push(store);
    if (collection !== "collecting") unread.add(key);
    poller!.restore(key, stored.lifecycle);
    counts[collection as keyof typeof counts]++;
    const window = collection === "collecting" && finalSince !== null ? `, correction window ends ${new Date(finalSince + FINAL_WINDOW_MS).toISOString()}` : "";
    restoreLines.push(`${timestamp()} ${key} restored: ${collection}${window}`);
  }
  events.sync();
  for (const store of stores) events.reset(store);
  const n = counts.collecting + counts.finished + counts.expired;
  restoreLines.push(`Database: restored ${n} game${n === 1 ? "" : "s"} (${counts.collecting} collecting, ${counts.finished} finished, ${counts.expired} expired)`);
}
// Installed before the startup database check, so a stop during it is not lost (see below).
let stopping = false;
// Startup and shutdown may both close the pool (a stop can land during the startup restore); pg refuses a second end().
let poolEnded: Promise<void> | null = null;
const endPool = () => (database ? (poolEnded ??= database.pool.end()) : Promise.resolve());
const shutdown = async () => {
  if (stopping) return;
  stopping = true;
  if (resourceTimer) clearInterval(resourceTimer);
  if (monitor) log(monitor.summary());
  poller?.stop.abort();
  events.close();
  if (server.listening) server.close();
  // Writes in flight finish, and a failed one gets a last attempt, before the pool closes.
  await writer?.close();
  await endPool();
};
process.on("SIGINT", () => void shutdown());
process.on("SIGTERM", () => void shutdown());
// --live with a database (DB_TARGET picks DB_URL or LOCAL_DB_URL, from backend/.env or the environment): connect and
// check the migrations before serving or polling, and stop if either fails; without one everything stays in memory.
// Playback never connects.
if (live) {
  const config = databaseConfig();
  if (config.url) {
    const url = config.url;
    database = await openDatabase(url, (message) => log(`${timestamp()} Database: idle connection error: ${message}`));
    redactDatabase = (message) => redact(message, url);
    writer = createWriter(database.pool, log, redactDatabase, { lifecycle: (key) => poller!.lifecycle(key) });
    if (!stopping)
      await restoreGames(database.pool).catch(async (e: unknown) => {
        // A stop during the restore closes the pool under it: that is the stop, not a failure.
        if (stopping) return;
        await endPool();
        throw Error(`Database restore failed: ${redactDatabase(errorText(e))}`);
      });
    const n = database.applied;
    databaseLine = `Database: connected · ${config.target} · ${databaseHost(config.url)} · live schema · ${n} migration${n === 1 ? "" : "s"} applied`;
  } else databaseLine = "Database: none (in memory only)";
}
// A stop that arrived during the database check: close what was opened and never serve or poll.
if (stopping) await endPool();
else server.listen(port, host, () => {
  log(`JMP Live · ${mode} · ${production ? "production" : "dev"} · ${address}`);
  if (databaseLine) log(databaseLine);
  if (writer) log("Database: writing live data");
  for (const line of restoreLines) log(line);
  for (const g of finished.values())
    log(`Playback ${g.listing.key}: ${g.listing.header?.homeCode ?? "?"}–${g.listing.header?.awayCode ?? "?"}, ${g.listing.phase} (timeline built on first request)`);
  if (poller) {
    log(
      auto
        ? `Games: discovered from the season schedule (started within ${LIST_BEFORE_MS / 3_600_000} h or starting within ${LIST_AFTER_MS / 3_600_000} h; at most ${MAX_GAMES} collected) · --interval ${intervalSeconds}s`
        : `Games ${stores.map((s) => s.state.key).join(", ")} · --interval ${intervalSeconds}s`,
    );
    log(`Schedule: ${describeSchedule(interval, auto ? MAX_GAMES : stores.length)}`);
    log(`Start times: the season schedule is read at startup; each game is polled from ${OPEN_BEFORE_MS / 60_000} min before its start`);
    if (options.maxTrackingHours !== null)
      log(`Max tracking: ${options.maxTrackingHours} h after a game's start without a final`);
    if (logFile) log(`Logging to ${logFile}`);
    for (const r of recorders.values()) log(`Recording to ${r.folder}`);
    if (monitor) {
      log(`Resources: a RESOURCES line every ${resourceSeconds}s and a summary on shutdown`);
      resourceTimer = setInterval(() => log(monitor.line(events.count())), resourceSeconds * 1000);
    }
    void poller.run().catch((e) => {
      log(`${timestamp()} POLLER STOPPED: ${e instanceof Error ? (e.stack ?? e.message) : String(e)}`);
      process.exitCode = 1;
    });
  }
});
