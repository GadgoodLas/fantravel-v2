CREATE TABLE "moderator_flag" (
	"club_id" uuid NOT NULL,
	"target_id" text NOT NULL,
	"reporter_id" text NOT NULL,
	"reason" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "moderator_flag_club_id_target_id_reporter_id_pk" PRIMARY KEY("club_id","target_id","reporter_id")
);
--> statement-breakpoint
CREATE TABLE "verification_vote" (
	"request_id" uuid NOT NULL,
	"moderator_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "verification_vote_request_id_moderator_id_pk" PRIMARY KEY("request_id","moderator_id")
);
--> statement-breakpoint
ALTER TABLE "moderator_flag" ADD CONSTRAINT "moderator_flag_club_id_club_id_fk" FOREIGN KEY ("club_id") REFERENCES "public"."club"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "moderator_flag" ADD CONSTRAINT "moderator_flag_target_id_user_id_fk" FOREIGN KEY ("target_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "moderator_flag" ADD CONSTRAINT "moderator_flag_reporter_id_user_id_fk" FOREIGN KEY ("reporter_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "verification_vote" ADD CONSTRAINT "verification_vote_request_id_verification_request_id_fk" FOREIGN KEY ("request_id") REFERENCES "public"."verification_request"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "verification_vote" ADD CONSTRAINT "verification_vote_moderator_id_user_id_fk" FOREIGN KEY ("moderator_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;