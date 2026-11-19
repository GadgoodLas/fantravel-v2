CREATE TABLE "visit_source" (
	"day" text NOT NULL,
	"source" text NOT NULL,
	"arrivals" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "visit_source_day_source_pk" PRIMARY KEY("day","source")
);
