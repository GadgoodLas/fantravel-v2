CREATE TABLE "visit_daily" (
	"day" text PRIMARY KEY NOT NULL,
	"visitors" integer DEFAULT 0 NOT NULL,
	"pageviews" integer DEFAULT 0 NOT NULL,
	"signed_in_visitors" integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE TABLE "visit_salt" (
	"day" text PRIMARY KEY NOT NULL,
	"salt" text NOT NULL
);
--> statement-breakpoint
CREATE TABLE "visit_unique" (
	"day" text NOT NULL,
	"hash" text NOT NULL,
	CONSTRAINT "visit_unique_day_hash_pk" PRIMARY KEY("day","hash")
);
