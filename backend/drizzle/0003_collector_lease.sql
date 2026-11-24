CREATE TABLE "live"."collector_lease" (
	"id" integer PRIMARY KEY NOT NULL,
	"holder" text NOT NULL,
	"acquired_at" timestamp with time zone NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	CONSTRAINT "collector_lease_one_row" CHECK ("live"."collector_lease"."id" = 1)
);
