ALTER TYPE "public"."moderation_action" ADD VALUE 'guest_removed';--> statement-breakpoint
CREATE TABLE "guest_attendance" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"match_id" uuid NOT NULL,
	"club_id" uuid NOT NULL,
	"first_name" text NOT NULL,
	"token_hash" text NOT NULL,
	"source" text,
	"removed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "guest_attendance_token_hash_unique" UNIQUE("token_hash")
);
--> statement-breakpoint
ALTER TABLE "guest_attendance" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "guest_attendance" ADD CONSTRAINT "guest_attendance_match_id_match_id_fk" FOREIGN KEY ("match_id") REFERENCES "public"."match"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "guest_attendance" ADD CONSTRAINT "guest_attendance_club_id_club_id_fk" FOREIGN KEY ("club_id") REFERENCES "public"."club"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "guest_attendance_match_club_idx" ON "guest_attendance" USING btree ("match_id","club_id");