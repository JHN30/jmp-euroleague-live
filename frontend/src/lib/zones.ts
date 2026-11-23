import type { Shot } from "../../../shared/model.ts";
import { COURT, CORNER_ANGLE, CORNER_THREE_MAX_Y, DEEP_THREE_DISTANCE, WING_ANGLE } from "./court.ts";

export const SHOT_ZONES = [
  "Restricted area",
  "In the paint",
  "Left corner mid-range",
  "Left wing mid-range",
  "Central mid-range",
  "Right wing mid-range",
  "Right corner mid-range",
  "Left corner 3",
  "Left wing 3",
  "Top of the key 3",
  "Right wing 3",
  "Right corner 3",
  "Deep 3",
  "Backcourt",
] as const;

export type ShotZone = (typeof SHOT_ZONES)[number];
export type ZoneRow = { zone: ShotZone; attempts: number; made: number };
type Located = Pick<Shot, "x" | "y">;
type Action = Pick<Shot, "action">;

// The feed marks a shot without a location as (-1, -1).
export function hasLocation(shot: Located): boolean {
  if (shot.x == null || shot.y == null || !Number.isFinite(shot.x) || !Number.isFinite(shot.y)) return false;
  return !(shot.x === -1 && shot.y === -1);
}

export const isThreePointer = (shot: Action) => shot.action.startsWith("3");
export const isFieldGoal = (shot: Action) => /^[23]FG[MA]$/.test(shot.action);

export function classifyShotZone(coordX: number, coordY: number, isThree: boolean): ShotZone {
  if (coordY > COURT.halfCourtY) return "Backcourt";
  // Negative COORD_X is the shooter's right (see `toScreen`).
  const side = coordX < 0 ? "Right" : "Left";
  const distance = Math.hypot(coordX, coordY);
  const angle = (Math.atan2(Math.max(coordY, 0), Math.abs(coordX)) * 180) / Math.PI;

  if (isThree) {
    if (distance >= DEEP_THREE_DISTANCE) return "Deep 3";
    if (coordY <= CORNER_THREE_MAX_Y) return `${side} corner 3`;
    return angle >= WING_ANGLE ? "Top of the key 3" : `${side} wing 3`;
  }
  if (distance <= COURT.restrictedRadius || (coordY < 0 && Math.abs(coordX) <= COURT.restrictedRadius)) {
    return "Restricted area";
  }
  if (Math.abs(coordX) <= COURT.laneHalfWidth && coordY <= COURT.freeThrowY) return "In the paint";
  if (angle < CORNER_ANGLE) return `${side} corner mid-range`;
  return angle < WING_ANGLE ? `${side} wing mid-range` : "Central mid-range";
}

// The zone of a shot, or null when it has no usable location.
export function shotZone(shot: Located & Action): ShotZone | null {
  return hasLocation(shot) ? classifyShotZone(shot.x!, shot.y!, isThreePointer(shot)) : null;
}

// One row per zone, over the shots that have a location.
export function summarizeZones(shots: (Located & Action)[]): ZoneRow[] {
  const rows = new Map<ShotZone, ZoneRow>(SHOT_ZONES.map((zone) => [zone, { zone, attempts: 0, made: 0 }]));
  for (const shot of shots) {
    const zone = shotZone(shot);
    const row = zone && rows.get(zone);
    if (!row) continue;
    row.attempts += 1;
    if (shot.action.endsWith("M")) row.made += 1;
  }
  return [...rows.values()];
}

export const countWithoutLocation = (shots: Located[]) => shots.filter((shot) => !hasLocation(shot)).length;
