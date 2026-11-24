import { randomBytes } from "node:crypto";
import { hostname } from "node:os";
import type pg from "pg";
import { timestamp } from "../live.ts";
import { errorText } from "./env.ts";

// The collector lease (build-plan 35): one row in live.collector_lease names the only instance that may poll and write.
// Every time is the database's (now()), so clocks on different machines never disagree about who holds it.

/** The lease lasts this long after its last renewal, is renewed this often, and a standby instance retries this often. */
export const LEASE_TTL_MS = 30_000,
  LEASE_RENEW_MS = 10_000,
  LEASE_RETRY_MS = 5_000;

/** The part of a pg pool the lease uses. */
export type LeasePool = Pick<pg.Pool, "query">;
export type Acquired = { held: true } | { held: false; holder: string; expiresAt: string };

/** This process's holder id: host, pid, and a random suffix (a restarted process never reuses one). */
export const newHolder = () => `${hostname()}:${process.pid}:${randomBytes(4).toString("hex")}`;

const TABLE = `"live"."collector_lease"`;

/**
 * The lease for one process. `acquire` takes it when it is free, expired, or already ours; `start` renews it every
 * `renewMs` and calls `onLost` once when another instance holds it or no renewal has succeeded for `ttlMs` (counted
 * from when the last successful one was sent, on this process's monotonic clock); `release` deletes it if still ours.
 */
export function createLease(
  pool: LeasePool,
  {
    holder = newHolder(),
    ttlMs = LEASE_TTL_MS,
    renewMs = LEASE_RENEW_MS,
    log = () => {},
    redact = (m: string) => m,
    now = () => performance.now(),
  }: {
    holder?: string;
    ttlMs?: number;
    renewMs?: number;
    log?: (line: string) => void;
    redact?: (message: string) => string;
    now?: () => number;
  } = {},
) {
  let timer: NodeJS.Timeout | null = null;
  let lastOk = -Infinity;
  let renewing = false;
  let lost: string | null = null;
  // Set by release: a renewal still in flight then finds no row because we deleted it, which is not a loss.
  let releasing = false;
  let onLost: ((reason: string) => void) | null = null;

  const lose = (reason: string) => {
    if (lost !== null) return;
    lost = reason;
    stop();
    onLost?.(reason);
  };
  function stop() {
    if (timer) clearInterval(timer);
    timer = null;
  }

  async function renew() {
    if (lost !== null || releasing) return;
    // A renewal still waiting (a stalled connection) does not stop the deadline.
    if (now() - lastOk >= ttlMs) return lose(`no renewal succeeded for ${ttlMs / 1000} s`);
    if (renewing) return;
    renewing = true;
    const sent = now();
    try {
      const { rowCount } = await pool.query(`update ${TABLE} set "expires_at" = now() + $2 * interval '1 millisecond' where "id" = 1 and "holder" = $1`, [holder, ttlMs]);
      if (lost !== null || releasing) return;
      if (rowCount === 0) lose("another instance holds it");
      else lastOk = sent;
    } catch (e) {
      if (releasing) return;
      log(`${timestamp()} Collector lease: renewal failed: ${redact(errorText(e))}`);
      if (now() - lastOk >= ttlMs) lose(`no renewal succeeded for ${ttlMs / 1000} s`);
    } finally {
      renewing = false;
    }
  }

  return {
    holder,
    ttlMs,
    renewMs,
    /** Takes the lease when it is free, expired, or ours; otherwise says who holds it until when. */
    async acquire(): Promise<Acquired> {
      const sent = now();
      const { rows } = await pool.query(
        `insert into ${TABLE} ("id", "holder", "acquired_at", "expires_at") values (1, $1, now(), now() + $2 * interval '1 millisecond')
         on conflict ("id") do update set "holder" = excluded."holder", "acquired_at" = excluded."acquired_at", "expires_at" = excluded."expires_at"
         where ${TABLE}."expires_at" <= now() or ${TABLE}."holder" = excluded."holder"
         returning "holder"`,
        [holder, ttlMs],
      );
      if (rows.length) {
        lastOk = sent;
        lost = null;
        return { held: true };
      }
      const { rows: current } = await pool.query<{ holder: string; expires_at: Date }>(`select "holder", "expires_at" from ${TABLE} where "id" = 1`);
      // Released between the two statements: free now, taken on the next attempt.
      const row = current[0];
      return row ? { held: false, holder: row.holder, expiresAt: row.expires_at.toISOString() } : { held: false, holder: "(released)", expiresAt: new Date().toISOString() };
    },
    /** Renews every `renewMs` until stopped or lost; `lost` runs at most once. */
    start(lostHandler: (reason: string) => void) {
      onLost = lostHandler;
      stop();
      timer = setInterval(() => void renew(), renewMs);
      timer.unref();
    },
    /** Called by the writer when its fenced transaction found the lease gone. */
    lose,
    /** Why the lease was lost, or null while it is held (or was never taken). */
    lost: () => lost,
    stop,
    /** Deletes the lease row if it is still ours, so a standby instance takes over at once. */
    async release() {
      stop();
      if (lost !== null) return false;
      releasing = true;
      const { rowCount } = await pool.query(`delete from ${TABLE} where "id" = 1 and "holder" = $1`, [holder]);
      return rowCount === 1;
    },
  };
}
export type Lease = ReturnType<typeof createLease>;
