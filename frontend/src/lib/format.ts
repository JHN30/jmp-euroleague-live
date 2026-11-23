import type { GameSchedule, GameState } from "../../../shared/model.ts";

export const phaseLabels: Record<GameState["phase"], string> = {
  waiting: "Awaiting feed",
  pregame: "Pregame",
  "in-progress": "In progress",
  finalizing: "Finalizing",
  final: "Final",
};

export const stamp = (time: string | number | null) =>
  time
    ? new Date(time).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", second: "2-digit" })
    : "—";

/** The scheduled start in the viewer's local time with the zone name, e.g. "Fri 16 Oct, 20:30 CEST". */
export const startText = (schedule: GameSchedule) =>
  new Date(schedule.start).toLocaleString("en-GB", {
    weekday: "short",
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
    timeZoneName: "short",
  });

/** What to say about a game's start; `opens` only until polling opens. Null without a known start. */
export const startLabel = (schedule: GameSchedule | undefined, now: number) =>
  schedule
    ? {
        starts: `Starts ${startText(schedule)}`,
        opens: now < Date.parse(schedule.opensAt) ? `Polling opens ${stamp(schedule.opensAt)}` : null,
      }
    : null;

export const clockAge = (time: string | null, now: number) =>
  time ? `${Math.max(0, Math.round((now - Date.parse(time)) / 1000))}s ago` : "No valid data yet";

export const relative = (time: string | null, now: number) => {
  if (!time) return "";
  const seconds = Math.round((Date.parse(time) - now) / 1000);
  return seconds > 0 ? `in ${seconds}s` : seconds < 0 ? `${-seconds}s ago` : "now";
};

// Keep the selected game when the server still offers it; otherwise follow the server's current list
// (for example after a restart with other --games).
export const pick = (list: { key: string }[]) => (current: string) =>
  list.some((g) => g.key === current) ? current : (list[0]?.key ?? "");

/** Seconds of game time as minutes and seconds, "22:10". */
export const gameTime = (seconds: number) =>
  `${Math.floor(seconds / 60)}:${String(Math.round(seconds % 60)).padStart(2, "0")}`;
