import type { CollectionState } from "../shared/model.ts";

/** One game as the planner sees it. Times are epoch ms; `start`/`opensAt` are null when the start is unknown. */
export type PlannedGame = {
  key: string;
  game: number;
  state: CollectionState;
  start: number | null;
  opensAt: number | null;
  openedAt: number | null;
  /** The phase is final: the game is in (or past) its correction window. */
  final: boolean;
};

export type CollectionPlan = {
  /** Scheduled games that start collecting now. */
  open: string[];
  /** Excluded games that get a freed slot now. */
  admit: string[];
  /** Due games newly left without a slot. */
  exclude: string[];
  /** Collecting games past their maximum tracking time without a final. */
  expire: string[];
};

/**
 * The collection transitions for this moment. Pure: no I/O, logging, or clock. Expiry runs first and frees its slots;
 * collecting games keep theirs; free slots go to due games by start (unknown starts first), then by game code.
 */
export function planCollection({
  games,
  now,
  limit,
  maxTrackingMs,
}: {
  games: PlannedGame[];
  now: number;
  limit: number;
  maxTrackingMs: number | null;
}): CollectionPlan {
  const expire =
    maxTrackingMs === null
      ? []
      : games.filter((g) => {
          const from = g.start ?? g.openedAt;
          return g.state === "collecting" && !g.final && from !== null && now >= from + maxTrackingMs;
        });
  const expiring = new Set(expire.map((g) => g.key));
  const collecting = games.filter((g) => g.state === "collecting" && !expiring.has(g.key)).length;
  const due = games
    .filter((g) => (g.state === "scheduled" || g.state === "excluded") && (g.opensAt === null || now >= g.opensAt))
    .sort((a, b) => (a.start ?? -Infinity) - (b.start ?? -Infinity) || a.game - b.game);
  const slots = Math.max(0, limit - collecting);
  const admitted = due.slice(0, slots),
    left = due.slice(slots);
  return {
    open: admitted.filter((g) => g.state === "scheduled").map((g) => g.key),
    admit: admitted.filter((g) => g.state === "excluded").map((g) => g.key),
    exclude: left.filter((g) => g.state === "scheduled").map((g) => g.key),
    expire: expire.map((g) => g.key),
  };
}
