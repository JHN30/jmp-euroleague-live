import { useEffect, useRef, useState } from "react";
import { io } from "socket.io-client";
import type { GameListing, GameState, GameUpdate } from "../shared/model.ts";
import { applyUpdate } from "./lib/changes.ts";
import { pick } from "./lib/format.ts";

// Created without connecting; only live and replay games open the connection. Finished games are played from a download.
const socket = io({ autoConnect: false });
type WatchAck = { ok?: boolean; error?: string; games?: GameListing[] };
// Server pings every 25s and allows 20s for the reply; silence beyond this means the connection is dead even if it looks open.
const STALL_MS = 60_000,
  ACK_MS = 5_000;
const reconnect = () => {
  socket.disconnect();
  socket.connect();
};

/** The server's game list, plus connection, subscription, and snapshot state for a selected live or replay game. */
export function useGameFeed() {
  const [game, setGame] = useState<GameState | null>(null);
  const [games, setGames] = useState<GameListing[]>([]);
  const [key, setKey] = useState("");
  const [connected, setConnected] = useState(false);
  const [error, setError] = useState("");
  const [received, setReceived] = useState<number | null>(null);
  const heard = useRef(Date.now());
  const listing = games.find((g) => g.key === key);
  const pushed = !!listing && listing.mode !== "playback";

  useEffect(() => {
    let active = true;
    fetch("/api/games")
      .then((r) => {
        if (!r.ok) throw Error("Cannot load games");
        return r.json();
      })
      .then((list: GameListing[]) => {
        if (active) {
          setGames(list);
          setKey(pick(list));
        }
      })
      .catch((e) => {
        if (active) setError(String(e));
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!pushed) return;
    const onConnect = () => {
      heard.current = Date.now();
      setConnected(true);
    };
    const onDisconnect = () => setConnected(false);
    const onError = () => setConnected(false);
    const onGames = (list: GameListing[]) => {
      setGames(list);
      setKey(pick(list));
    };
    const onPing = () => {
      heard.current = Date.now();
    };
    socket.on("connect", onConnect);
    socket.on("disconnect", onDisconnect);
    socket.on("connect_error", onError);
    socket.on("games", onGames);
    socket.io.on("ping", onPing);
    socket.connect();
    return () => {
      socket.off("connect", onConnect);
      socket.off("disconnect", onDisconnect);
      socket.off("connect_error", onError);
      socket.off("games", onGames);
      socket.io.off("ping", onPing);
      socket.disconnect();
      setConnected(false);
    };
  }, [pushed]);

  useEffect(() => {
    if (!key || !pushed) return;
    setGame(null);
    // An unanswered watch while "connected" means a half-open socket (sleep, network change): force a fresh connection.
    const watch = () =>
      socket.timeout(ACK_MS).emit("watch", key, (err: Error | null, a?: WatchAck) => {
        if (err) {
          if (socket.connected) reconnect();
          return;
        }
        if (a?.error) {
          setError(a.error);
          if (a.games) {
            setGames(a.games);
            setKey(pick(a.games));
          }
        }
      });
    // The full state arrives once per watch; after that only changes. `current` mirrors the rendered state so an
    // update can be checked against it synchronously.
    let current: GameState | null = null,
      resyncing = false;
    const show = (s: GameState) => {
      current = s;
      heard.current = Date.now();
      setReceived(Date.now());
      setGame(s);
      setError("");
    };
    const snapshot = (s: GameState) => {
      if (s.key !== key) return;
      resyncing = false;
      show(s);
    };
    const update = (u: GameUpdate) => {
      if (u.key !== key || resyncing) return;
      const next = applyUpdate(current, u);
      if (next) show(next);
      else {
        // Built on a revision this page does not hold (a missed update): ask once for the full state again.
        resyncing = true;
        watch();
      }
    };
    // Frozen or background tabs can miss updates while the socket still reports connected. Resubscribing on resume
    // returns the authoritative state immediately; the periodic check catches connections that went silent.
    const resume = () => {
      if (document.visibilityState === "visible" && socket.connected) watch();
    };
    const check = () => {
      if (socket.connected && Date.now() - heard.current > STALL_MS) reconnect();
    };
    socket.on("snapshot", snapshot);
    socket.on("update", update);
    socket.on("connect", watch);
    if (socket.connected) watch();
    document.addEventListener("visibilitychange", resume);
    window.addEventListener("pageshow", resume);
    window.addEventListener("online", resume);
    const timer = setInterval(check, 5000);
    return () => {
      socket.off("snapshot", snapshot);
      socket.off("update", update);
      socket.off("connect", watch);
      document.removeEventListener("visibilitychange", resume);
      window.removeEventListener("pageshow", resume);
      window.removeEventListener("online", resume);
      clearInterval(timer);
    };
  }, [key, pushed]);

  const control = (command: unknown) =>
    socket.emit("replay-control", command, (a: { error?: string }) => {
      if (a?.error) setError(a.error);
    });

  return { game: pushed ? game : null, games, key, setKey, listing, connected, error, received, control };
}
