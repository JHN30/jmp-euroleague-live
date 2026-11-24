import type pg from "pg";
import type { GameStore } from "../state.ts";
import { timestamp } from "../live.ts";
import { NO_LIFECYCLE, PRIMARY_KEYS, TABLES, diffRows, isEmpty, rowsOf, type GameRows, type Lifecycle, type Row, type TableName } from "./rows.ts";
import { errorText } from "./env.ts";

// Writes each live game's rows to the `live` tables (build-plan 33): after a poll burst, only the rows that are new or
// changed are upserted and the rows that are gone are deleted, in one transaction per game. Nothing is read back; viewers
// are served from memory. Identifiers come from the constants in rows.ts; every value is a query parameter.

/** The part of a pg pool the writer uses (tests wrap it to count statements). */
export type WriterPool = Pick<pg.Pool, "connect">;
type GameEntry = {
  store: GameStore;
  /** The rows of the last commit; null until the game's first write in this process, which replaces all its rows. */
  committed: GameRows | null;
  writing: Promise<void> | null;
  /** A burst finished during the write: write the latest state once more after it. */
  again: boolean;
  /** The last write failed and nothing has committed since. */
  failed: boolean;
  /** The timed retry of a failed write, when no newer update has started one. */
  retry: NodeJS.Timeout | null;
  /** Forgotten by the poller: no retry is scheduled for it any more. */
  gone: boolean;
};
/** Time between retries of a failed write while the game gets no newer update (its polling may have ended). */
export const RETRY_MS = 60_000;

const quote = (name: string) => `"${name}"`;
const target = (table: TableName) => `"live".${quote(table)}`;

/** One multi-row INSERT ... ON CONFLICT DO UPDATE for a table's new and changed rows. */
function upsertStatement(table: TableName, rows: Row[], updatedAt: Date): { text: string; values: unknown[] } {
  const columns = [...Object.keys(rows[0]!), "updated_at"];
  const keys = PRIMARY_KEYS[table];
  const values: unknown[] = [];
  const tuples = rows.map((row) => {
    const start = values.length;
    for (const c of columns) values.push(c === "updated_at" ? updatedAt : row[c]);
    return `(${columns.map((_, i) => `$${start + i + 1}`).join(", ")})`;
  });
  const updates = columns.filter((c) => !keys.includes(c)).map((c) => `${quote(c)} = excluded.${quote(c)}`);
  return {
    text: `insert into ${target(table)} (${columns.map(quote).join(", ")}) values ${tuples.join(", ")} on conflict (${keys.map(quote).join(", ")}) do update set ${updates.join(", ")}`,
    values,
  };
}

/** One DELETE for a table's rows that are gone, by primary key. */
function deleteStatement(table: TableName, rows: Row[]): { text: string; values: unknown[] } {
  const keys = PRIMARY_KEYS[table];
  const values: unknown[] = [];
  const tuples = rows.map((row) => {
    const start = values.length;
    for (const k of keys) values.push(row[k]);
    return `(${keys.map((_, i) => `$${start + i + 1}`).join(", ")})`;
  });
  return { text: `delete from ${target(table)} where (${keys.map(quote).join(", ")}) in (${tuples.join(", ")})`, values };
}

/**
 * The writer for a --live run with a database. `update` is called after each poll burst; `flush` waits for every write in
 * flight; `close` (shutdown, before the pool closes) stops the retries, gives each game whose last write failed one more
 * attempt, and waits; `forget` drops a game the poller removed. A failed write is logged (the message passed through
 * `redact`) and rolled back; the game's next update retries everything still missing, or, when none comes (its polling
 * ended), a retry every `retryMs` does. `lifecycle` gives each game's collection state for its games row (the poller's).
 */
export function createWriter(
  pool: WriterPool,
  log: (line: string) => void,
  redact: (message: string) => string = (m) => m,
  {
    retryMs = RETRY_MS,
    lifecycle = () => NO_LIFECYCLE,
    fence,
  }: {
    retryMs?: number;
    lifecycle?: (key: string) => Lifecycle;
    /** The collector lease (build-plan 35): each transaction first checks that `holder` still holds it. */
    fence?: { holder: string; onLost: (reason: string) => void };
  } = {},
) {
  const games = new Map<string, GameEntry>();
  let closing = false;
  // Set when a fenced transaction found the lease gone: nothing is written or retried after it.
  let fenced = false;

  /** Writes the entry's current state; false when the transaction failed. */
  async function writeOnce(entry: GameEntry): Promise<boolean> {
    if (fenced) return false;
    const { season, game, key } = entry.store.state;
    const next = rowsOf(entry.store.state, lifecycle(key));
    const first = entry.committed === null;
    const diff = diffRows(entry.committed ?? (Object.fromEntries(TABLES.map((t) => [t, new Map()])) as GameRows), next);
    if (!first && isEmpty(diff)) return true;
    let client: pg.PoolClient | null = null;
    let failure: Error | null = null;
    // A checked-out client has no pool listener: a connection that drops mid-write (a server restart, a failover, a reset)
    // emits `error` on it, which would crash the process unheard. The failing statement rejects with it as well.
    const onError = (e: Error) => {
      failure ??= e;
    };
    try {
      client = await pool.connect();
      client.on("error", onError);
      const updatedAt = new Date();
      await client.query("begin");
      // Fenced: the lease row is locked for share until commit, so no takeover lands in the middle of this write, and a
      // write from an instance that lost the lease commits nothing.
      if (fence) {
        const { rows } = await client.query(
          `select 1 from "live"."collector_lease" where "id" = 1 and "holder" = $1 and "expires_at" > now() for share`,
          [fence.holder],
        );
        if (!rows.length) throw new LeaseLost();
      }
      // The first write in this process replaces the game's rows, so nothing from an earlier run lingers.
      if (first) for (const table of TABLES) await client.query(`delete from ${target(table)} where "season" = $1 and "game" = $2`, [season, Number(game)]);
      for (const table of TABLES) {
        const { upsert, remove } = diff[table];
        if (!first && remove.length) {
          const s = deleteStatement(table, remove);
          await client.query(s.text, s.values);
        }
        if (upsert.length) {
          const s = upsertStatement(table, upsert, updatedAt);
          await client.query(s.text, s.values);
        }
      }
      await client.query("commit");
      entry.committed = next;
      return true;
    } catch (e) {
      failure ??= e instanceof Error ? e : Error(String(e));
      if (e instanceof LeaseLost) {
        if (!fenced) {
          fenced = true;
          fence!.onLost("a write found another instance holds it");
        }
        return false;
      }
      log(`${timestamp()} ${key} database write failed: ${redact(errorText(e))}`);
      return false;
    } finally {
      // After a failure the connection is discarded, not reused: Postgres rolls the open transaction back when it closes,
      // and a dropped or timed-out connection never returns to the pool.
      client?.off("error", onError);
      client?.release(failure ?? undefined);
    }
  }

  async function run(entry: GameEntry) {
    let ok: boolean;
    do {
      entry.again = false;
      ok = await writeOnce(entry);
    } while (entry.again && !fenced);
    entry.failed = !ok;
    // A failure is retried later even if no burst follows; a newer update would start a write sooner.
    if (!ok && !closing && !fenced && !entry.retry && !entry.gone) {
      entry.retry = setTimeout(() => {
        entry.retry = null;
        if (!entry.writing && entry.failed) start(entry);
      }, retryMs);
      entry.retry.unref();
    }
  }

  function start(entry: GameEntry) {
    if (entry.retry) {
      clearTimeout(entry.retry);
      entry.retry = null;
    }
    entry.writing = run(entry).finally(() => {
      entry.writing = null;
    });
  }

  async function flush() {
    for (;;) {
      const pending = [...games.values()].map((e) => e.writing).filter((w): w is Promise<void> => w !== null);
      if (!pending.length) return;
      await Promise.all(pending);
    }
  }

  return {
    /** Writes the store's game once its current write (if any) is done; called after each poll burst. */
    update(store: GameStore) {
      if (fenced) return;
      let entry = games.get(store.state.key);
      if (!entry) {
        entry = { store, committed: null, writing: null, again: false, failed: false, retry: null, gone: false };
        games.set(store.state.key, entry);
      }
      entry.store = store;
      if (entry.writing) entry.again = true;
      else start(entry);
    },
    /** Resolves when no write is in flight. */
    flush,
    /**
     * Shutdown: no more retries. The writes in flight finish first; then each game whose last write failed (including one
     * that failed while this waited) gets one more attempt; resolves when those are done.
     */
    async close({ lastAttempt = true }: { lastAttempt?: boolean } = {}) {
      closing = true;
      if (!lastAttempt) fenced = true;
      for (const entry of games.values())
        if (entry.retry) {
          clearTimeout(entry.retry);
          entry.retry = null;
        }
      await flush();
      if (fenced) return;
      for (const entry of games.values()) if (entry.failed && !entry.writing) start(entry);
      await flush();
    },
    /** Forgets a game the poller removed (its rows stay in the database), once any write in flight for it is done. */
    forget(key: string) {
      const entry = games.get(key);
      if (!entry) return;
      entry.gone = true;
      if (entry.retry) {
        clearTimeout(entry.retry);
        entry.retry = null;
      }
      if (!entry.writing) games.delete(key);
      else
        void entry.writing.finally(() => {
          if (games.get(key) === entry && !entry.writing) games.delete(key);
        });
    },
  };
}
export type Writer = ReturnType<typeof createWriter>;

/** A fenced transaction found that this instance no longer holds the collector lease. */
class LeaseLost extends Error {
  constructor() {
    super("collector lease lost");
  }
}
