import { useEffect, useRef, useState } from "react";
import type { GameListing, GameState, GameUpdate, ServiceStatus, StreamEnd } from "../../shared/model.ts";
import { applyUpdate } from "./lib/changes.ts";
import { pick } from "./lib/format.ts";

// The server pings every 20s; silence beyond this means the stream is dead even if it looks open.
const STALL_MS = 60_000,
  RETRY_MS = 5_000,
  // A game weeks away would overflow setTimeout; asking again hourly also follows a moved start.
  MAX_WAIT_MS = 3_600_000,
  // With no stream (outside the selected game's window), the game strip follows the list by reading it this often.
  LIST_MS = 30_000;
const loadGames = () =>
  fetch("/api/games").then((r) => {
    if (!r.ok) throw Error("Cannot load games");
    return r.json() as Promise<GameListing[]>;
  });

// The service status (schedule read, halt); a failed read keeps the last one, since a list error already shows.
const loadStatus = () =>
  fetch("/api/status").then((r) => {
    if (!r.ok) throw Error("Cannot load status");
    return r.json() as Promise<ServiceStatus>;
  });

/**
 * What the header says about the connection: a stream is open (`live`); nothing has answered yet, or the selected game's
 * stream has not opened since it was chosen (`connecting`); the list read failed or an open stream dropped
 * (`reconnecting`); or the server answered with no game to stream (`idle`).
 */
export type Link = "live" | "connecting" | "reconnecting" | "idle";

/** The server's game list, plus the event stream, connection state, and game state for a selected live game. */
export function useGameFeed() {
  const [game, setGame] = useState<GameState | null>(null);
  const [games, setGames] = useState<GameListing[]>([]);
  const [key, setKey] = useState("");
  const [connected, setConnected] = useState(false);
  // Whether the last list read answered (null before the first), and whether the selected game's stream has opened.
  const [listed, setListed] = useState<boolean | null>(null);
  const [opened, setOpened] = useState(false);
  const [error, setError] = useState("");
  const [received, setReceived] = useState<number | null>(null);
  const [status, setStatus] = useState<ServiceStatus | null>(null);
  // Set while the server has ended the stream: the game is final, or polling has not opened yet.
  const [ended, setEnded] = useState<StreamEnd | null>(null);
  // The game the visitor picked in the game strip; until then (or once it leaves the list) the selection follows `pick`.
  const chosen = useRef("");
  const follow = (list: GameListing[]) => {
    if (!list.some((g) => g.key === chosen.current)) chosen.current = "";
    setKey(pick(list, chosen.current));
  };
  const select = (next: string) => {
    chosen.current = next;
    setKey(next);
  };
  const listing = games.find((g) => g.key === key);
  const pushed = !!listing && listing.mode !== "playback";
  // Reads the list and the status again while no stream brings them; `active` is false once the asking effect ended.
  const reload = (active: () => boolean) => {
    loadGames()
      .then((list) => {
        if (!active()) return;
        // The list answers again: a failed first read no longer applies.
        setError("");
        setListed(true);
        setGames(list);
        follow(list);
      })
      .catch(() => {
        if (active()) setListed(false);
      });
    loadStatus()
      .then((s) => {
        if (active()) setStatus(s);
      })
      .catch(() => {});
  };

  useEffect(() => {
    let active = true;
    loadGames()
      .then((list) => {
        if (active) {
          setListed(true);
          setGames(list);
          follow(list);
        }
      })
      .catch((e) => {
        // Fans get a plain message; the underlying error is for developers only.
        if (import.meta.env.DEV) console.error(e);
        if (active) {
          setListed(false);
          setError("Can't reach the live service. Retrying…");
        }
      });
    // A status event that arrived while this read was under way is newer, so it is kept.
    loadStatus()
      .then((s) => {
        if (active) setStatus((current) => current ?? s);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  // With no game listed there is no stream to bring changes, so the list and the status are read every LIST_MS until a
  // game appears (--auto lists games as their window opens).
  useEffect(() => {
    if (key) return;
    let active = true;
    const timer = setInterval(() => reload(() => active), LIST_MS);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [key]);

  useEffect(() => {
    if (!key || !pushed) return;
    setGame(null);
    const [season, number] = key.split(":");
    // The full state arrives once per stream; after that only changes. `current` mirrors the rendered state so an
    // update can be checked against it synchronously.
    let source: EventSource | null = null,
      current: GameState | null = null,
      heard = Date.now(),
      retry: ReturnType<typeof setTimeout> | undefined,
      listTimer: ReturnType<typeof setInterval> | undefined,
      active = true,
      closed = false;
    const show = (s: GameState) => {
      current = s;
      setReceived(Date.now());
      setGame(s);
      setError("");
    };
    const onSnapshot = (e: MessageEvent<string>) => {
      const s = JSON.parse(e.data) as GameState;
      if (s.key === key) show(s);
    };
    const onUpdate = (e: MessageEvent<string>) => {
      const u = JSON.parse(e.data) as GameUpdate;
      if (u.key !== key) return;
      const next = applyUpdate(current, u);
      // Built on a revision this page does not hold (a missed update): a new stream starts from the full state.
      if (next) show(next);
      else connect();
    };
    const refresh = () => reload(() => active);
    // Ended by the server: keep the last state and close, since EventSource would reconnect to a closed stream.
    const onEnd = (e: MessageEvent<string>) => {
      const info = JSON.parse(e.data) as StreamEnd;
      closed = true;
      source?.close();
      setConnected(false);
      setEnded(info);
      clearInterval(listTimer);
      listTimer = setInterval(refresh, LIST_MS);
      if (info.reason === "not-open")
        retry = setTimeout(connect, Math.min(MAX_WAIT_MS, Math.max(0, Date.parse(info.opensAt) - Date.now()) + 1000));
    };
    const onStatus = (e: MessageEvent<string>) => setStatus(JSON.parse(e.data) as ServiceStatus);
    const onGames = (e: MessageEvent<string>) => {
      const list = JSON.parse(e.data) as GameListing[];
      setGames(list);
      follow(list);
    };
    // EventSource retries a dropped connection itself, but closes for good on an HTTP error, such as a 404 when the
    // server no longer offers this game (a restart with other --games). Then follow the server's current list.
    const onError = () => {
      setConnected(false);
      if (source?.readyState !== EventSource.CLOSED) return;
      loadGames()
        .then((list) => {
          if (!active) return;
          setGames(list);
          follow(list);
          if (list.some((g) => g.key === key)) retry = setTimeout(connect, RETRY_MS);
        })
        .catch(() => {
          if (active) retry = setTimeout(connect, RETRY_MS);
        });
    };
    const connect = () => {
      source?.close();
      clearTimeout(retry);
      clearInterval(listTimer);
      heard = Date.now();
      closed = false;
      source = new EventSource(`/api/games/${season}/${number}/events`);
      source.addEventListener("open", () => {
        setConnected(true);
        setOpened(true);
        setEnded(null);
      });
      source.addEventListener("error", onError);
      source.addEventListener("end", onEnd);
      source.addEventListener("snapshot", onSnapshot);
      source.addEventListener("update", onUpdate);
      source.addEventListener("games", onGames);
      source.addEventListener("status", onStatus);
      // Any event, the ping included, shows the stream is alive.
      for (const name of ["snapshot", "update", "games", "status", "ping"]) source.addEventListener(name, () => (heard = Date.now()));
    };
    // Frozen or background tabs can miss events while the stream still reports open. A new stream on resume returns the
    // authoritative state immediately; the periodic check catches streams that went silent.
    const resume = () => {
      if (document.visibilityState !== "visible") return;
      if (closed) void refresh();
      else connect();
    };
    const check = () => {
      if (source?.readyState === EventSource.OPEN && Date.now() - heard > STALL_MS) connect();
    };
    connect();
    document.addEventListener("visibilitychange", resume);
    window.addEventListener("pageshow", resume);
    window.addEventListener("online", resume);
    const timer = setInterval(check, 5000);
    return () => {
      active = false;
      source?.close();
      clearTimeout(retry);
      clearInterval(listTimer);
      setConnected(false);
      setOpened(false);
      setEnded(null);
      document.removeEventListener("visibilitychange", resume);
      window.removeEventListener("pageshow", resume);
      window.removeEventListener("online", resume);
      clearInterval(timer);
    };
  }, [key, pushed]);

  const link: Link = connected
    ? "live"
    : key && pushed
      ? opened
        ? "reconnecting"
        : "connecting"
      : listed === null
        ? "connecting"
        : listed
          ? "idle"
          : "reconnecting";
  return { game: pushed ? game : null, games, key, select, listing, connected, link, ended, error, received, status };
}
