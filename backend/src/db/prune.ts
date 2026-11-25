import type pg from "pg";
import { TABLES } from "./rows.ts";

// Removes collected games from the `live` tables 7 days after their scheduled start: the data only bridges finished games
// until the main project's daily stats refresh. Only the collector lease holder removes, each game in one transaction
// fenced on the lease like the writer's writes. Identifiers come from TABLES; every value is a query parameter.

/** How long a game's rows are kept after its scheduled start. */
export const KEEP_MS = 7 * 24 * 60 * 60 * 1000;
/** Time between removal passes while a run holds the lease. */
export const PRUNE_EVERY_MS = 24 * 60 * 60 * 1000;

/** A games row as the removal pass reads it. */
export type AgedRow = { season: string; game: number; collection: string; schedule: unknown; updated_at: Date | string };

/** The scheduled start, or the last write when the row holds no readable schedule, so no game is kept forever. */
function startOf(row: AgedRow): number {
  const start = (row.schedule as { start?: unknown } | null)?.start;
  const t = typeof start === "string" ? Date.parse(start) : NaN;
  return Number.isNaN(t) ? new Date(row.updated_at).getTime() : t;
}

/**
 * The games whose rows go: started KEEP_MS or more before `now`, not being collected, and not held in this run's memory
 * (`held` holds `season:game` keys), so nobody watching a game has its rows removed under them.
 */
export function expiredGames(rows: AgedRow[], now: number, held: ReadonlySet<string>): { season: string; game: number }[] {
  return rows
    .filter((r) => r.collection !== "collecting" && !held.has(`${r.season}:${r.game}`) && now - startOf(r) >= KEEP_MS)
    .map(({ season, game }) => ({ season, game }));
}

/** A fenced removal found that this instance no longer holds the collector lease. */
export class PruneLeaseLost extends Error {
  constructor() {
    super("collector lease lost");
  }
}

/**
 * One removal pass over every season: each expired game is deleted from all `live` tables in one transaction that first
 * checks the lease is still `holder`'s. `stopped` is asked before each game, so a stopping run ends the pass at once
 * (before it releases the lease). Resolves to the number of games removed; rejects with PruneLeaseLost when the lease is
 * gone (nothing more is removed), or with the database error of a failed transaction (rolled back).
 */
export async function pruneGames(
  pool: Pick<pg.Pool, "connect" | "query">,
  holder: string,
  held: ReadonlySet<string>,
  { now = Date.now(), stopped = () => false }: { now?: number; stopped?: () => boolean } = {},
): Promise<number> {
  const { rows } = await pool.query<AgedRow>(`select "season", "game", "collection", "schedule", "updated_at" from "live"."games"`);
  let removed = 0;
  for (const { season, game } of expiredGames(rows, now, held)) {
    if (stopped()) break;
    const client = await pool.connect();
    let failure: Error | undefined;
    const onError = (e: Error) => (failure ??= e);
    client.on("error", onError);
    try {
      await client.query("begin");
      const lease = await client.query(`select 1 from "live"."collector_lease" where "id" = 1 and "holder" = $1 and "expires_at" > now() for share`, [holder]);
      if (!lease.rows.length) throw new PruneLeaseLost();
      // Re-checked inside the transaction: a game that went back to collecting since the read is kept.
      const { rowCount } = await client.query(`delete from "live"."games" where "season" = $1 and "game" = $2 and "collection" <> 'collecting'`, [season, game]);
      if (rowCount) {
        for (const table of TABLES) if (table !== "games") await client.query(`delete from "live"."${table}" where "season" = $1 and "game" = $2`, [season, game]);
        removed++;
      }
      await client.query("commit");
    } catch (e) {
      failure ??= e instanceof Error ? e : Error(String(e));
      throw e;
    } finally {
      // A failed transaction's connection is discarded, so Postgres rolls it back (as the writer does).
      client.off("error", onError);
      client.release(failure);
    }
  }
  return removed;
}
