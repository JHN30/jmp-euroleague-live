import { Router, type Response } from "express";
import type { GameListing, ServiceStatus, StreamEnd } from "../../../shared/model.ts";
import { diffState } from "../changes.ts";
import { timestamp } from "../live.ts";
import type { GameStore } from "../state.ts";

/** Where a game is in its polling window: not opened yet, polled, done after its correction window, or expired. */
export type StreamWindow = "before" | "open" | "finished" | "expired";

// EventSource hides SSE comments from the page, so the keep-alive is a named event the page can use to detect silence.
const PING_MS = 20_000;
// Built once per event and written to every stream; `json` is already serialized.
const frame = (event: string, json: string) => `event: ${event}\ndata: ${json}\n\n`;
const ping = frame("ping", "{}");

export type OriginResult = "accept" | "reject" | "malformed";

/**
 * Which event-stream `Origin` values are allowed: none at all (same-origin EventSource requests and non-browser clients
 * send none, and the data is public), the localhost pages on the bound port, and the configured public origin. Values
 * are normalized with `new URL(x).origin` and compared whole, scheme and port included; the Host header is never used.
 */
export function originCheck(port: number, publicOrigin: string | null = null) {
  const allowed = new Set([`http://localhost:${port}`, `http://127.0.0.1:${port}`]);
  if (publicOrigin) allowed.add(publicOrigin);
  return (origin: string | undefined): OriginResult => {
    if (origin === undefined) return "accept";
    let url: URL;
    try {
      url = new URL(origin);
    } catch {
      return "malformed";
    }
    if (url.protocol !== "http:" && url.protocol !== "https:") return "malformed";
    return allowed.has(url.origin) ? "accept" : "reject";
  };
}

/**
 * `/games/:season/:game/events` streams one pushed game as Server-Sent Events while it is polled: the full state once on
 * open, then only what changed since the last state delivered for that game, the game list when it changes, and a
 * periodic ping. Outside the polling window a stream gets the state once and `end`, and a push that leaves the window
 * ends the game's open streams; the page closes its EventSource on `end`, which would otherwise reconnect. The games
 * come from a getter: `sync()` follows a changed list, closing a removed game's streams without `end`, so the page's
 * EventSource reconnects, gets 404 with the current list, and follows it. `prepare` (build-plan 34) runs before a game's
 * snapshot is sent: a restored finished game reads its rows from the database there, once; when it fails the request
 * gets 503 and the page retries.
 */
export function eventsRouter(
  games: () => GameStore[],
  listings: () => GameListing[],
  windowOf: (store: GameStore) => StreamWindow,
  port: number,
  log: (line: string) => void,
  publicOrigin: string | null = null,
  status: () => ServiceStatus | null = () => null,
  prepare: (store: GameStore) => Promise<void> | null = () => null,
) {
  // The status last pushed to every open stream, serialized; a new stream gets the current one on open. Read lazily:
  // the getter may depend on things created after the router.
  let sentStatus: string | null = null;
  const checkOrigin = originCheck(port, publicOrigin);
  // Each open response with its id for the log.
  const viewers = new Map<string, Map<Response, number>>();
  const delivered = new Map<string, GameStore["state"]>();
  const track = (store: GameStore) => {
    viewers.set(store.state.key, new Map());
    delivered.set(store.state.key, structuredClone(store.state));
  };
  for (const store of games()) track(store);
  const open = () => [...viewers.values()].flatMap((streams) => [...streams.keys()]);
  let listed = JSON.stringify(listings()),
    next = 0;
  // The game list goes to every stream only when it differs from the last one sent.
  const pushGames = () => {
    const now = JSON.stringify(listings());
    if (now === listed) return;
    listed = now;
    const text = frame("games", now);
    for (const res of open()) res.write(text);
  };
  const end = (res: Response, id: number, store: GameStore, window: Exclude<StreamWindow, "open">) => {
    const data: StreamEnd =
      window === "finished"
        ? { reason: "final" }
        : window === "expired"
          ? { reason: "expired" }
          : { reason: "not-open", opensAt: store.state.schedule!.opensAt };
    res.end(frame("end", JSON.stringify(data)));
    log(`${timestamp()} stream ${id} ended ${store.state.key} (${data.reason})`);
  };
  const router = Router();
  router.get("/games/:season/:game/events", async (req, res) => {
    const { season, game } = req.params;
    if (!/^E\d{4}$/.test(season) || !/^\d{1,4}$/.test(game)) {
      res.status(400).json({ error: "Invalid game" });
      return;
    }
    // Same-origin EventSource requests carry no Origin; a foreign page's request does.
    const origin = req.headers.origin,
      allowed = checkOrigin(origin);
    if (allowed !== "accept") {
      // A header value is untrusted and can be long: a malformed one is quoted and cut short; a rejected one parses, so
      // only its normalized origin (scheme, host, port) is logged, also cut short.
      const expected = publicOrigin ?? `http://localhost:${port}`;
      log(
        allowed === "malformed"
          ? `${timestamp()} stream rejected: malformed origin ${JSON.stringify(origin!.slice(0, 100))}`
          : `${timestamp()} stream rejected: origin ${new URL(origin!).origin.slice(0, 100)} (open ${expected})`,
      );
      res.status(403).json({ error: "Forbidden origin" });
      return;
    }
    const key = `${season}:${game}`;
    let store = games().find((s) => s.state.key === key);
    const pending = store && viewers.has(key) ? prepare(store) : null;
    if (pending) {
      try {
        await pending;
      } catch (e) {
        log(`${timestamp()} stream rejected: ${key} could not be read from the database: ${e instanceof Error ? e.message : String(e)}`);
        res.status(503).json({ error: "Game unavailable" });
        return;
      }
      // The rows are in the store now; streams start from them. The game may have left the list meanwhile.
      store = games().find((s) => s.state.key === key);
      if (store && delivered.has(key)) delivered.set(key, structuredClone(store.state));
    }
    const state = delivered.get(key),
      watching = viewers.get(key);
    if (!store || !state || !watching) {
      log(`${timestamp()} stream rejected: unknown game ${key}`);
      res.status(404).json({ error: "Unknown game", games: listings() });
      return;
    }
    const id = ++next,
      window = windowOf(store);
    res.status(200).set({ "Content-Type": "text/event-stream", "Cache-Control": "no-store" }).flushHeaders();
    // The last state pushed, not the store's: mid-burst the store is ahead, and the next update builds on what was pushed.
    res.write(frame("snapshot", JSON.stringify(state)));
    // The list as it is now, so a page whose stream ends here still starts from current tiles.
    res.write(frame("games", JSON.stringify(listings())));
    // The service status too, so a page shows a schedule retry or a halt from its first frame.
    const current = status();
    if (current) {
      const text = JSON.stringify(current);
      sentStatus ??= text;
      res.write(frame("status", text));
    }
    if (window !== "open") {
      end(res, id, store, window);
      return;
    }
    watching.set(res, id);
    log(`${timestamp()} stream ${id} opened ${key} at revision ${state.revision} (${watching.size} watching)`);
    // A removed game's streams are dropped (and logged) by sync() before they close.
    res.on("close", () => {
      if (!watching.delete(res)) return;
      log(`${timestamp()} stream ${id} closed ${key} (${watching.size} watching)`);
    });
  });
  const timer = setInterval(() => {
    for (const res of open()) res.write(ping);
  }, PING_MS);
  // Nothing is sent when nothing changed; the game list goes to every stream only when it differs from the last one sent.
  const broadcast = (store: GameStore) => {
    const key = store.state.key,
      watching = viewers.get(key);
    // A game removed from the list (or not yet synced) has nothing to send to.
    if (!watching) return;
    const update = diffState(delivered.get(key)!, store.state);
    if (update) {
      delivered.set(key, structuredClone(store.state));
      const text = frame("update", JSON.stringify(update));
      for (const res of watching.keys()) res.write(text);
      pushGames();
    }
    // A finished game ends its streams; so does a schedule read after startup that puts the opening ahead.
    const window = windowOf(store);
    if (window === "open") return;
    for (const [res, id] of watching) {
      watching.delete(res);
      end(res, id, store, window);
    }
  };
  return {
    router,
    broadcast,
    /**
     * Follows the current games: tracks new ones, closes a removed game's streams without `end` and forgets it, then
     * pushes the list when it changed (a game added, removed, or its collection state changed).
     */
    sync() {
      const current = new Set<string>();
      for (const store of games()) {
        current.add(store.state.key);
        if (!viewers.has(store.state.key)) track(store);
      }
      for (const [key, watching] of viewers) {
        if (current.has(key)) continue;
        for (const [res, id] of watching) {
          watching.delete(res);
          res.end();
          log(`${timestamp()} stream ${id} closed ${key} (removed)`);
        }
        viewers.delete(key);
        delivered.delete(key);
      }
      pushGames();
    },
    /** Sends the service status to every open stream when it differs from the last one sent. */
    pushStatus() {
      const now = JSON.stringify(status());
      if (now === sentStatus) return;
      sentStatus = now;
      const text = frame("status", now);
      for (const res of open()) res.write(text);
    },
    /** Starts a game's streams from its current state: a game restored at startup, before any stream opened. */
    reset(store: GameStore) {
      if (delivered.has(store.state.key)) delivered.set(store.state.key, structuredClone(store.state));
    },
    count: () => open().length,
    /** Tracked games, for tests: both maps return to their size when a game is added and removed again. */
    size: () => ({ viewers: viewers.size, delivered: delivered.size }),
    // An open response keeps the HTTP server from closing.
    close() {
      clearInterval(timer);
      for (const res of open()) res.end();
    },
  };
}
