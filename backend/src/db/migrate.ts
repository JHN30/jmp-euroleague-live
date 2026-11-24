import { join } from "node:path";
import pg from "pg";
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { readMigrationFiles, type MigrationConfig } from "drizzle-orm/migrator";
import { backendRoot } from "../paths.ts";
import { errorText, redact } from "./env.ts";

// The reviewed migrations in backend/drizzle/, and drizzle's record of the applied ones, kept inside `live` so nothing is
// created outside this service's schema.
export const MIGRATIONS: MigrationConfig = {
  migrationsFolder: join(backendRoot, "drizzle"),
  migrationsSchema: "live",
  migrationsTable: "__drizzle_migrations",
};
const RECORD = `"${MIGRATIONS.migrationsSchema}"."${MIGRATIONS.migrationsTable}"`;
// A database that does not answer within this stops startup instead of hanging it.
const CONNECT_TIMEOUT_MS = 10_000;
/**
 * A statement on the live pool that gets no answer within this fails (client side), so a half-open connection cannot hold a
 * game's writes or the shutdown forever; keep-alive lets the socket notice a dead peer.
 */
export const QUERY_TIMEOUT_MS = 30_000;

/** The number of migrations in backend/drizzle/. */
export const migrationCount = () => readMigrationFiles(MIGRATIONS).length;

/**
 * Migrations not yet applied, counted the way drizzle's migrator decides: every migration newer than the last one
 * recorded. A database without the record table (or without `live`) has every migration pending.
 */
export async function pendingMigrations(db: pg.Pool | pg.Client): Promise<number> {
  const files = readMigrationFiles(MIGRATIONS);
  const { rows } = await db.query<{ table: string | null }>(`select to_regclass($1) as "table"`, [RECORD]);
  if (!rows[0]?.table) return files.length;
  const last = await db.query<{ created_at: string }>(`select created_at from ${RECORD} order by created_at desc limit 1`);
  const lastMillis = last.rows.length ? Number(last.rows[0]!.created_at) : -Infinity;
  return files.filter((f) => f.folderMillis > lastMillis).length;
}

/** Applies the pending migrations to the database at `url` and returns how many were applied. */
export async function migrateDatabase(url: string): Promise<number> {
  const pool = new pg.Pool({ connectionString: url, max: 1, connectionTimeoutMillis: CONNECT_TIMEOUT_MS });
  try {
    const pending = await pendingMigrations(pool);
    await migrate(drizzle(pool), MIGRATIONS);
    return pending;
  } finally {
    await pool.end();
  }
}

/**
 * Opens the pool a --live run keeps until shutdown. It refuses a database that does not answer or still has pending
 * migrations; the message never holds the URL or its credentials.
 */
export async function openDatabase(url: string, onIdleError: (message: string) => void): Promise<{ pool: pg.Pool; applied: number }> {
  const pool = new pg.Pool({
    connectionString: url,
    connectionTimeoutMillis: CONNECT_TIMEOUT_MS,
    query_timeout: QUERY_TIMEOUT_MS,
    keepAlive: true,
  });
  // An idle connection the server drops (Neon closes idle ones) must not crash the process.
  pool.on("error", (e) => onIdleError(redact(e.message, url)));
  let pending: number;
  try {
    pending = await pendingMigrations(pool);
  } catch (e) {
    await pool.end().catch(() => {});
    throw Error(`Database unreachable: ${redact(errorText(e), url)}`);
  }
  if (pending > 0) {
    await pool.end();
    throw Error(`Database has ${pending} pending migration${pending === 1 ? "" : "s"}: run npm run db:migrate`);
  }
  return { pool, applied: migrationCount() };
}
