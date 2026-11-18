ALTER TABLE "message" ADD COLUMN "client_id" text;--> statement-breakpoint
ALTER TABLE "stadium" ADD COLUMN "updated_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "stadium" ADD COLUMN "updated_by" text;--> statement-breakpoint
ALTER TABLE "stadium" ADD CONSTRAINT "stadium_updated_by_user_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "message_author_client_idx" ON "message" USING btree ("author_id","client_id");