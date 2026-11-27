import type { ServiceStatus } from "../../../shared/model.ts";

export type ServiceMessage = {
  /** Shown above the game strip, with or without a selected game. */
  alert: { tone: "error" | "warning"; text: string } | null;
  /** Replaces the "Loading game state…" panel while there are no games. */
  panel: string | null;
};

/** The no-games panel's text; with a next game day the page shows that day instead. */
export const NO_GAMES = "No games today.";

/** Local hours and minutes of an ISO time. */
export const hourMinute = (iso: string) =>
  new Date(iso).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });

/**
 * What the page shows about the service itself: standby (another instance collects) first, then a halt over a schedule
 * retry, and with no games a panel says why. Fan-facing words only: the halt's HTTP status and source and the schedule's
 * error text stay in /api/status and Source health (dev build).
 */
export function serviceMessage(status: ServiceStatus | null, gamesCount: number): ServiceMessage {
  const none = { alert: null, panel: null };
  if (!status) return none;
  const { halt } = status.collection;
  // Another instance holds the collector lease: this one lists nothing until it takes over.
  if (status.collection.state === "standby")
    return { alert: null, panel: gamesCount ? null : "Live games will appear shortly." };
  if (status.collection.state === "halted" && halt)
    return {
      alert: {
        tone: "error",
        text: "Live data is unavailable right now. Scores shown are the last ones received.",
      },
      panel: gamesCount ? null : "No live games right now.",
    };
  const schedule = status.schedule;
  if (schedule?.state === "retrying")
    return {
      alert: {
        tone: "warning",
        text: schedule.nextAttemptAt
          ? `Today's games can't be loaded right now. Trying again at ${hourMinute(schedule.nextAttemptAt)}.`
          : "Today's games can't be loaded right now.",
      },
      panel: gamesCount ? null : "Loading today's games…",
    };
  if (schedule?.state === "loading" && !gamesCount) return { alert: null, panel: "Loading today's games…" };
  // Only --auto can have no games: manual runs always name at least one.
  if (status.mode === "auto" && schedule?.state === "ok" && !gamesCount)
    return { alert: null, panel: NO_GAMES };
  return none;
}
