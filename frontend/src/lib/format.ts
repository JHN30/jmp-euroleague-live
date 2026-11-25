import type { GameSchedule, GameState } from "../../../shared/model.ts";

export const phaseLabels: Record<GameState["phase"], string> = {
  waiting: "Upcoming",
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

/** What to say about a game's start. Null without a known start. */
export const startLabel = (schedule: GameSchedule | undefined) =>
  schedule ? { starts: `Starts ${startText(schedule)}` } : null;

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

/** "E2026" -> "EuroLeague 2026-27"; any other code is shown as given. */
export const seasonLabel = (season: string) => {
  const year = /^E(\d{4})$/.exec(season)?.[1];
  return year ? `EuroLeague ${year}-${String((Number(year) + 1) % 100).padStart(2, "0")}` : season;
};
