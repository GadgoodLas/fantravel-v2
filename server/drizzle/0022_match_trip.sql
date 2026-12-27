CREATE TYPE "public"."away_status" AS ENUM('unknown', 'allowed', 'restricted', 'banned');--> statement-breakpoint
ALTER TYPE "public"."moderation_action" ADD VALUE 'trip_updated';--> statement-breakpoint
CREATE TABLE "match_follow" (
	"user_id" text NOT NULL,
	"match_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "match_follow_user_id_match_id_pk" PRIMARY KEY("user_id","match_id")
);
--> statement-breakpoint
ALTER TABLE "match_follow" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "match_trip" (
	"match_id" uuid PRIMARY KEY NOT NULL,
	"away_status" "away_status" DEFAULT 'unknown' NOT NULL,
	"ticket_count" integer,
	"ticket_info" text,
	"entrance" text,
	"gates_open_minutes" integer,
	"transport" text,
	"notes" text,
	"source_url" text NOT NULL,
	"expected_on" date,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" text
);
--> statement-breakpoint
ALTER TABLE "match_trip" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "match_follow" ADD CONSTRAINT "match_follow_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "match_follow" ADD CONSTRAINT "match_follow_match_id_match_id_fk" FOREIGN KEY ("match_id") REFERENCES "public"."match"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "match_trip" ADD CONSTRAINT "match_trip_match_id_match_id_fk" FOREIGN KEY ("match_id") REFERENCES "public"."match"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "match_trip" ADD CONSTRAINT "match_trip_updated_by_user_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "match_follow_match_idx" ON "match_follow" USING btree ("match_id");