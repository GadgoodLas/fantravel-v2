ALTER TABLE "attendance" ADD COLUMN "club_id" uuid;--> statement-breakpoint
-- Présences existantes : le club est celui des deux équipes dont la personne est membre.
UPDATE "attendance" AS a SET "club_id" = (
	SELECT cm."club_id" FROM "club_member" cm JOIN "match" m ON m."id" = a."match_id"
	WHERE cm."user_id" = a."user_id" AND cm."club_id" IN (m."home_club_id", m."away_club_id")
	LIMIT 1
);--> statement-breakpoint
DELETE FROM "attendance" WHERE "club_id" IS NULL;--> statement-breakpoint
ALTER TABLE "attendance" ALTER COLUMN "club_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "attendance" ADD CONSTRAINT "attendance_club_id_club_id_fk" FOREIGN KEY ("club_id") REFERENCES "public"."club"("id") ON DELETE no action ON UPDATE no action;