import { useEffect, useMemo, useRef, useState } from "react";
import type { GameListing, GameState, Timeline } from "../shared/model.ts";
import { applyFrame, framesUntil, initialState } from "./lib/playback.ts";

const SPEEDS = [1, 2, 5, 10, 30, 50],
  TICK_MS = 250;
type Clock = { position: number; playing: boolean; speed: number };
// Messages for the failures this download expects; anything else is reported as a failed download.
class PlaybackError extends Error {}

/** Downloads a finished game's timeline once and plays it locally; every viewer has their own controls. */
export function usePlayback(listing: GameListing | undefined) {
  const key = listing?.mode === "playback" ? listing.key : "";
  const [timeline, setTimeline] = useState<Timeline | null>(null);
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  const [clock, setClock] = useState<Clock>({ position: 0, playing: false, speed: 10 });
  const applied = useRef<{ timeline: Timeline; count: number; state: GameState } | null>(null);

  useEffect(() => {
    setTimeline(null);
    setError("");
    if (!key) return;
    const [season, game] = key.split(":");
    const abort = new AbortController();
    // Always revalidate (a 304 while unchanged): a copy stored under an older cache policy must not hide a rebuilt timeline.
    fetch(`/api/games/${season}/${game}/timeline`, { signal: abort.signal, cache: "no-cache" })
      .then((r) => {
        if (r.status === 404) throw new PlaybackError("No playback is available for this game.");
        if (!r.ok) throw new PlaybackError(`Could not download the game timeline (HTTP ${r.status}).`);
        return r.json().catch(() => {
          throw new PlaybackError("The downloaded game timeline is not valid.");
        });
      })
      .then((t: Timeline) => {
        if (!Array.isArray(t?.frames) || t.key !== key) throw new PlaybackError("The downloaded game timeline is not valid.");
        setClock({ position: t.open, playing: false, speed: 10 });
        setTimeline(t);
      })
      .catch((e) => {
        if (abort.signal.aborted) return;
        setError(e instanceof PlaybackError ? e.message : "Could not download the game timeline. Check that the server is running.");
      });
    return () => abort.abort();
  }, [key, attempt]);

  useEffect(() => {
    if (!timeline || !clock.playing) return;
    let last = Date.now();
    const timer = setInterval(() => {
      const now = Date.now(),
        elapsed = now - last;
      last = now;
      setClock((c) => {
        const position = Math.min(timeline.end, c.position + elapsed * c.speed);
        return { ...c, position, playing: c.playing && position < timeline.end };
      });
    }, TICK_MS);
    return () => clearInterval(timer);
  }, [timeline, clock.playing]);

  // Moving forward applies only the new frames; seeking backwards rebuilds from the first frame.
  const game = useMemo(() => {
    if (!timeline) return null;
    const count = framesUntil(timeline, clock.position);
    let from = applied.current;
    if (!from || from.timeline !== timeline || from.count > count) from = { timeline, count: 0, state: initialState(timeline) };
    let state = from.state;
    for (let i = from.count; i < count; i++) state = applyFrame(state, timeline.frames[i]);
    applied.current = { timeline, count, state };
    return state;
  }, [timeline, clock.position]);

  // The same commands as the shared replay's replay-control, applied in this browser only.
  const control = (command: unknown) => {
    if (!timeline || !command || typeof command !== "object") return;
    const c = command as Record<string, unknown>;
    setClock((now) => {
      if (c.action === "seek" && typeof c.position === "number" && Number.isFinite(c.position))
        return { ...now, position: Math.max(timeline.start, Math.min(timeline.end, c.position)) };
      if (c.action === "play") return { ...now, playing: now.position < timeline.end };
      if (c.action === "pause") return { ...now, playing: false };
      if (c.action === "speed" && SPEEDS.includes(Number(c.speed))) return { ...now, speed: Number(c.speed) };
      return now;
    });
  };

  const replay = timeline ? { start: timeline.start, end: timeline.end, tipOff: timeline.tipOff, ...clock } : null;
  return {
    active: !!key,
    game,
    replay,
    control,
    loading: !!key && !timeline && !error,
    error,
    retry: () => setAttempt((n) => n + 1),
  };
}
