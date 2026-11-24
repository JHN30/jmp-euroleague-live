import type { ServiceStatus } from "../../../shared/model.ts";

export type ServiceMessage = {
  /** Shown above the game strip, with or without a selected game. */
  alert: { tone: "error" | "warning"; text: string } | null;
  /** Replaces the "Loading game state…" panel while there are no games. */
  panel: string | null;
};

/** Local hours and minutes of an ISO time. */
export const hourMinute = (iso: string) =>
  new Date(iso).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });

/**
 * What the page shows about the service itself: standby (another instance collects) first, then a halt over a schedule
 * retry, and with no games a panel says why.
 * Error and source text come from the server and are rendered as plain text.
 */
export function serviceMessage(status: ServiceStatus | null, gamesCount: number): ServiceMessage {
  const none = { alert: null, panel: null };
  if (!status) return none;
  const { halt } = status.collection;
  // Another instance holds the collector lease: this one lists nothing until it takes over.
  if (status.collection.state === "standby")
    return { alert: null, panel: gamesCount ? null : "Another instance is collecting. This one takes over when it stops." };
  if (status.collection.state === "halted" && halt)
    return {
      alert: {
        tone: "error",
        text: `Upstream access restricted: HTTP ${halt.httpStatus} from ${halt.source} at ${hourMinute(halt.at)}. All polling has stopped until the service is restarted.`,
      },
      panel: gamesCount ? null : "No games are being collected.",
    };
  const schedule = status.schedule;
  if (schedule?.state === "retrying")
    return {
      alert: {
        tone: "warning",
        text: schedule.nextAttemptAt
          ? `Schedule unavailable (${schedule.error}); retrying at ${hourMinute(schedule.nextAttemptAt)}.`
          : `Schedule unavailable (${schedule.error}).`,
      },
      panel: gamesCount ? null : "No fixtures known yet.",
    };
  if (schedule?.state === "loading" && !gamesCount) return { alert: null, panel: "Reading the season schedule…" };
  // Only --auto can have no games: manual runs always name at least one.
  if (status.mode === "auto" && schedule?.state === "ok" && !gamesCount)
    return { alert: null, panel: "No games in the last 12 hours or the next 24 hours." };
  return none;
}
