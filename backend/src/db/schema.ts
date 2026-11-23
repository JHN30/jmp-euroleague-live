import { pgSchema } from "drizzle-orm/pg-core";

// Everything this service stores lives in one schema of the main JMP database, never touching the main app's tables. The
// live data tables arrive with build-plan 33 and the collector lease with 35.
export const live = pgSchema("live");
