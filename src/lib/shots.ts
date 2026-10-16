import type { Header, Shot } from "../../shared/model.ts";
import { plotPosition } from "./court.ts";
import { hasLocation, isFieldGoal } from "./zones.ts";

export type ChartShot = {
  id: string;
  side: "home" | "away";
  made: boolean;
  // Position in the landscape picture frame (see `toScreen`).
  x: number;
  y: number;
  label: string;
};

const kind = (action: string) => (action.startsWith("3") ? "3PT" : "2PT");

// The located field goals of both teams as chart markers. Free throws, shots without a location and shots of any
// other team code are left out.
export function chartShots(shots: Shot[], header: Pick<Header, "homeCode" | "awayCode">): ChartShot[] {
  const out: ChartShot[] = [];
  for (const s of shots) {
    if (!isFieldGoal(s) || !hasLocation(s)) continue;
    const side = s.team === header.homeCode ? "home" : s.team === header.awayCode ? "away" : null;
    if (!side) continue;
    const made = s.action.endsWith("M");
    const { x, y } = plotPosition(s.x!, s.y!);
    out.push({ id: s.id, side, made, x, y, label: `${s.player}, ${s.clock}, ${kind(s.action)} ${made ? "made" : "missed"}` });
  }
  return out;
}
