// `npm run db:migrate`: applies the reviewed migrations in backend/drizzle/ to the database DB_TARGET selects (neon by
// default, local for LOCAL_DB_URL). Run it before starting a --live run with a database, and after reviewing new SQL.
import { databaseConfig, databaseHost, errorText, redact } from "../src/db/env.ts";
import { migrateDatabase } from "../src/db/migrate.ts";

let url: string | null = null;
try {
  const config = databaseConfig();
  url = config.url;
  if (!url) throw Error(`${config.variable} is not set for DB_TARGET=${config.target}: add it to backend/.env`);
  console.log(`Migrating the ${config.target} database at ${databaseHost(url)} (schema live)`);
  const applied = await migrateDatabase(url);
  console.log(applied ? `Applied ${applied} migration${applied === 1 ? "" : "s"}` : "No pending migrations");
} catch (e) {
  const message = errorText(e);
  console.error(`Migration failed: ${url ? redact(message, url) : message}`);
  process.exitCode = 1;
}
