-- The migrator creates "live" first for its own record table (live.__drizzle_migrations), so this must not fail when it exists.
CREATE SCHEMA IF NOT EXISTS "live";
