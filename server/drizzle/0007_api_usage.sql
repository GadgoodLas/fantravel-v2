CREATE TABLE "api_usage" (
	"provider" text NOT NULL,
	"day" text NOT NULL,
	"requests" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "api_usage_provider_day_pk" PRIMARY KEY("provider","day")
);
