ALTER TABLE "live"."games" ADD COLUMN "collection" text DEFAULT 'scheduled' NOT NULL;--> statement-breakpoint
ALTER TABLE "live"."games" ADD COLUMN "opened_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "live"."games" ADD COLUMN "final_since" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "live"."games" ADD COLUMN "schedule" json;--> statement-breakpoint
ALTER TABLE "live"."games" ADD COLUMN "data_endpoints" text[] DEFAULT '{}' NOT NULL;