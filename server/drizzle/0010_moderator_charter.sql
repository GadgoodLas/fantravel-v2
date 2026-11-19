ALTER TABLE "verification_request" ADD COLUMN "charter_version" integer;--> statement-breakpoint
ALTER TABLE "verification_request" ADD COLUMN "charter_accepted_at" timestamp with time zone;