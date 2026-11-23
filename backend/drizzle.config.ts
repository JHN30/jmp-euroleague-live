import { defineConfig } from "drizzle-kit";
import { databaseConfig } from "./src/db/env.ts";

// `npm run db:generate` writes reviewed SQL migrations into drizzle/; `npm run db:migrate` (scripts/migrate.ts) applies
// them. drizzle-kit only ever looks at the `live` schema, and its record of applied migrations lives there too. Never run
// `drizzle-kit push` against the shared database.
export default defineConfig({
  dialect: "postgresql",
  schema: "./src/db/schema.ts",
  out: "./drizzle",
  schemaFilter: ["live"],
  migrations: { schema: "live", table: "__drizzle_migrations" },
  dbCredentials: { url: databaseConfig().url ?? "" },
});
