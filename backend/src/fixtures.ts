import type { CollectionState } from "../../shared/model.ts";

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
  /** Excluded games no longer due (a refreshed schedule moved their opening later): back to scheduled. */
  release: string[];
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
  const isDue = (g: PlannedGame) => g.opensAt === null || now >= g.opensAt;
  const due = games
    .filter((g) => (g.state === "scheduled" || g.state === "excluded") && isDue(g))
    .sort((a, b) => (a.start ?? -Infinity) - (b.start ?? -Infinity) || a.game - b.game);
  const slots = Math.max(0, limit - collecting);
  const admitted = due.slice(0, slots),
    left = due.slice(slots);
  return {
    open: admitted.filter((g) => g.state === "scheduled").map((g) => g.key),
    admit: admitted.filter((g) => g.state === "excluded").map((g) => g.key),
    exclude: left.filter((g) => g.state === "scheduled").map((g) => g.key),
    expire: expire.map((g) => g.key),
    release: games.filter((g) => g.state === "excluded" && !isDue(g)).map((g) => g.key),
  };
}

const DAY_MS = 24 * 3_600_000;
/** `--auto` lists the games of the UTC day containing `now` (the schedule's `utcDate`): from its 00:00 inclusive to the next 00:00 exclusive. */
export function listingWindow(now: number): { from: number; to: number } {
  const from = Math.floor(now / DAY_MS) * DAY_MS;
  return { from, to: from + DAY_MS };
}

/**
 * The games of the next round after the window containing `now`: every game of the first upcoming game's round (the
 * earliest start at or after the window's end) that starts at or after the window's end, over all its days. Without a
 * round for that game, the games of its UTC day (the listing window's rule). Ordered by start, then game code; empty
 * after the season's last game.
 */
export function nextRound(starts: Map<number, number>, rounds: Map<number, number | undefined>, now: number): number[] {
  const { to } = listingWindow(now);
  const upcoming = [...starts].filter(([, start]) => start >= to).sort((a, b) => a[1] - b[1] || a[0] - b[0]);
  if (!upcoming.length) return [];
  const [first, start] = upcoming[0];
  const round = rounds.get(first);
  const day = listingWindow(start);
  return upcoming
    .filter(([game, s]) => (round === undefined ? s >= day.from && s < day.to : rounds.get(game) === round))
    .map(([game]) => game);
}

/** One listed game as discovery sees it; `busy` while a burst for it is in flight. */
export type ListedGame = { key: string; game: number; state: CollectionState; busy: boolean };

/**
 * Which games `--auto` adds and removes at this moment. Pure: no I/O, logging, or clock. The window only adds: a
 * collecting game stays listed wherever its start is, and a game with a burst in flight waits for it to settle. Any other
 * listed game leaves once its cached start is outside the window or it is no longer in the schedule.
 */
export function planDiscovery({
  starts,
  listed,
  now,
}: {
  starts: Map<number, number>;
  listed: ListedGame[];
  now: number;
}): { add: number[]; remove: string[] } {
  const { from, to } = listingWindow(now);
  const inWindow = (start: number | undefined) => start !== undefined && start >= from && start < to;
  const present = new Set(listed.map((g) => g.game));
  const add: number[] = [];
  for (const [game, start] of starts) if (!present.has(game) && inWindow(start)) add.push(game);
  return {
    add: add.sort((a, b) => a - b),
    remove: listed
      .filter((g) => g.state !== "collecting" && !g.busy && !inWindow(starts.get(g.game)))
      .map((g) => g.key),
  };
}
