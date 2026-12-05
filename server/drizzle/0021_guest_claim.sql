ALTER TABLE "guest_attendance" ADD COLUMN "claimed_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "guest_attendance" ADD COLUMN "claim_code_hash" text;--> statement-breakpoint
ALTER TABLE "guest_attendance" ADD COLUMN "claim_expires_at" timestamp with time zone;--> statement-breakpoint
CREATE INDEX "guest_attendance_claim_idx" ON "guest_attendance" USING btree ("claim_code_hash");