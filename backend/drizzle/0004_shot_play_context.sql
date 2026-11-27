ALTER TABLE "live"."shots" ADD COLUMN "fast_break" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "live"."shots" ADD COLUMN "second_chance" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "live"."shots" ADD COLUMN "off_turnover" boolean DEFAULT false NOT NULL;