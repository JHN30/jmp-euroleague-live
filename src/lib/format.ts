import type { GameState, Header } from "../../shared/model.ts";

export type GameSummary = { key: string; header?: Header; phase: GameState["phase"] };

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

export const clockAge = (time: string | null, now: number) =>
  time ? `${Math.max(0, Math.round((now - Date.parse(time)) / 1000))}s ago` : "No valid data yet";

export const relative = (time: string | null, now: number) => {
  if (!time) return "";
  const seconds = Math.round((Date.parse(time) - now) / 1000);
  return seconds > 0 ? `in ${seconds}s` : seconds < 0 ? `${-seconds}s ago` : "now";
};

// Keep the selected game when the server still offers it; otherwise follow the server's current list
// (for example after a restart with other --games).
export const pick = (list: GameSummary[]) => (current: string) =>
  list.some((g) => g.key === current) ? current : (list[0]?.key ?? "");
