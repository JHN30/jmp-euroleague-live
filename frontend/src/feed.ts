import { useEffect, useRef, useState } from "react";
import type { GameListing, GameState, GameUpdate, ServiceStatus, StreamEnd } from "../../shared/model.ts";
import { applyUpdate } from "./lib/changes.ts";
import { addressFor, gameInAddress, resolveGame } from "./lib/address.ts";
import { newestOnly } from "./lib/latest.ts";
import { gameTiles } from "./lib/strip.ts";

// The server pings every 20s; silence beyond this means the stream is dead even if it looks open.
const STALL_MS = 60_000,
  RETRY_MS = 5_000,
  // A game weeks away would overflow setTimeout; asking again hourly also follows a moved start.
  MAX_WAIT_MS = 3_600_000,
  // With a game open but its stream ended by the server, the list is read this often.
  LIST_MS = 30_000,
  // On the games list no stream is open, so the list is read this often (the default polling interval).
  HOME_MS = 15_000;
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
 * What the header says about the connection: a stream is open, or on the games list the last read answered with a game
 * live (`live`); nothing has answered yet, or the open game's stream has not opened since it was chosen (`connecting`);
 * the list read failed or an open stream dropped (`reconnecting`); or the server answered with no live game (`idle`).
 */
export type Link = "live" | "connecting" | "reconnecting" | "idle";

/** The game the current address names, and whether its `game` parameter names none. */
const addressed = () => gameInAddress(location.href);

/**
 * Leaves a history entry whose game is not available, for the list: one pushed from the list steps back to the list's
 * own entry (the popstate that follows keeps the note), so the history holds no second list entry; any other has its
 * address replaced.
 */
function leaveUnavailable() {
  if ((history.state as { fromList?: boolean } | null)?.fromList) history.back();
  else history.replaceState(null, "", addressFor(location.href, ""));
}

/**
 * The server's game list, plus the event stream, connection state, and game state for the open game. The open game is
 * the one the address names (`?game=E2026-54`) while it is listed; without one the page shows the games list, with no
 * stream open. `select` opens a game (a new history entry), `back` returns to the list.
 */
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
  // Set when the address named a game that is not (or no longer) listed; the list says so until a game is opened.
  const [notice, setNotice] = useState(false);
  // The game the address names; it opens once the list holds it. A malformed `?game` names none.
  const [initial] = useState(addressed);
  const wanted = useRef(initial.key ?? "");
  const malformed = useRef(initial.malformed);
  // Lists and statuses arrive from reads and from the stream; only the newest asked for is applied. A failed read
  // carries no list, so it never takes a list's place: `reads` orders read outcomes, success or failure, for the
  // connection label alone.
  const lists = useRef(newestOnly());
  const statuses = useRef(newestOnly());
  const reads = useRef(newestOnly());
  // Whether any list has been applied; until then a failed read says the service cannot be reached.
  const loaded = useRef(false);
  // Every new list (first read, re-read, the stream's game list, the re-read after a stream error) decides what shows.
  // A game the list does not hold returns to the list with the note.
  const follow = (list: GameListing[]) => {
    loaded.current = true;
    setGames(list);
    const shown = resolveGame(list, wanted.current, malformed.current);
    malformed.current = false;
    wanted.current = shown.key;
    setKey(shown.key);
    if (!shown.unavailable) return;
    setNotice(true);
    leaveUnavailable();
  };
  // The latest list, for the popstate handler.
  const listRef = useRef<GameListing[]>([]);
  useEffect(() => {
    listRef.current = games;
  }, [games]);
  const select = (next: string) => {
    wanted.current = next;
    setNotice(false);
    setKey(next);
    history.pushState({ fromList: true }, "", addressFor(location.href, next));
  };
  // A game opened from the list goes back through the history; one opened from a link replaces the address, so the
  // page never leaves the site. Either way the list shows (here, or from the popstate that follows).
  const back = () => {
    if ((history.state as { fromList?: boolean } | null)?.fromList) {
      history.back();
      return;
    }
    wanted.current = "";
    setKey("");
    history.replaceState(null, "", addressFor(location.href, ""));
  };
  // Browser and phone Back and Forward: the address decides what shows.
  useEffect(() => {
    // The note stays on the list (it may have arrived with the step back) and goes when a game opens.
    const onPop = () => {
      const a = addressed();
      const shown = resolveGame(listRef.current, a.key ?? "", a.malformed);
      wanted.current = shown.key;
      setKey(shown.key);
      if (shown.unavailable) {
        setNotice(true);
        leaveUnavailable();
      } else if (shown.key) setNotice(false);
    };
    addEventListener("popstate", onPop);
    return () => removeEventListener("popstate", onPop);
  }, []);
  const listing = games.find((g) => g.key === key);
  const pushed = !!listing && listing.mode !== "playback";
  // Reads the list and the status: on load, and again while no stream brings them; `active` is false once the asking
  // effect ended. A status that arrived while a read was under way (an event, or a later read) is newer, so it is kept.
  const reload = (active: () => boolean) => {
    const n = lists.current.ask(),
      k = reads.current.ask(),
      m = statuses.current.ask();
    loadGames()
      .then((list) => {
        if (!active()) return;
        if (reads.current.take(k)) setListed(true);
        if (!lists.current.take(n)) return;
        // A list answers: a failed read before it no longer applies.
        setError("");
        follow(list);
      })
      .catch((e) => {
        if (!active()) return;
        if (reads.current.take(k)) setListed(false);
        if (loaded.current) return;
        // Fans get a plain message; the underlying error is for developers only.
        if (import.meta.env.DEV) console.error(e);
        setError("Can't reach the live service. Retrying…");
      });
    loadStatus()
      .then((s) => {
        if (active() && statuses.current.take(m)) setStatus(s);
      })
      .catch(() => {});
  };

  useEffect(() => {
    let active = true;
    reload(() => active);
    return () => {
      active = false;
    };
  }, []);

  // On the games list there is no stream to bring changes, so the list and the status are read every HOME_MS (--auto
  // lists games as their window opens).
  useEffect(() => {
    if (key) return;
    let active = true;
    const timer = setInterval(() => reload(() => active), HOME_MS);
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
    // A stream event is the newest answer as it arrives.
    const onStatus = (e: MessageEvent<string>) => {
      if (statuses.current.take(statuses.current.ask())) setStatus(JSON.parse(e.data) as ServiceStatus);
    };
    const onGames = (e: MessageEvent<string>) => {
      if (lists.current.take(lists.current.ask())) follow(JSON.parse(e.data) as GameListing[]);
    };
    // EventSource retries a dropped connection itself, but closes for good on an HTTP error, such as a 404 when the
    // server no longer offers this game (a restart with other --games). Then follow the server's current list.
    const onError = () => {
      setConnected(false);
      if (source?.readyState !== EventSource.CLOSED) return;
      const n = lists.current.ask();
      loadGames()
        .then((list) => {
          if (!active) return;
          // A newer list already applied kept this game open (one without it would have ended this effect): try again.
          const fresh = lists.current.take(n);
          if (fresh) follow(list);
          if (!fresh || list.some((g) => g.key === key)) retry = setTimeout(connect, RETRY_MS);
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
          ? !key && gameTiles(games).some((t) => t.live)
            ? "live"
            : "idle"
          : "reconnecting";
  // Only the open game's own state: right after opening another game, the last one's is still held until its stream starts.
  const shown = pushed && game?.key === key ? game : null;
  return { game: shown, games, key, select, back, notice, listed, listing, connected, link, ended, error, received, status };
}
