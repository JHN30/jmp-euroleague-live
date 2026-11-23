import type { Player, TeamBox } from "../../../shared/model.ts";

export type Leader = { value: number; players: Player[] };
export type Performer = { key: string; label: string; teams: [Leader | null, Leader | null] };

// PIR is the only category where 0 or a negative maximum is a real result.
const categories: { key: keyof Player & string; label: string; keepZero?: boolean }[] = [
  { key: "points", label: "Points" },
  { key: "rebounds", label: "Rebounds" },
  { key: "assists", label: "Assists" },
  { key: "steals", label: "Steals" },
  { key: "blocks", label: "Blocks" },
  { key: "pir", label: "PIR", keepZero: true },
];

function leader(players: Player[] | undefined, key: string, keepZero = false): Leader | null {
  if (!players?.length) return null;
  const value = Math.max(...players.map((p) => p[key as keyof Player] as number));
  if (value <= 0 && !keepZero) return null;
  return { value, players: players.filter((p) => p[key as keyof Player] === value) };
}

// Team totals are not candidates: they include team rebounds and are not a player.
export function topPerformers(boxscore: TeamBox[] | undefined): Performer[] {
  return categories.map(({ key, label, keepZero }) => ({
    key,
    label,
    teams: [leader(boxscore?.[0]?.players, key, keepZero), leader(boxscore?.[1]?.players, key, keepZero)],
  }));
}
