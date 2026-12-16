CREATE TABLE "prepkit_visitor_days" (
	"kind" text NOT NULL,
	"day" date NOT NULL,
	"country" text DEFAULT '' NOT NULL,
	"source" text DEFAULT '' NOT NULL,
	"medium" text DEFAULT '' NOT NULL,
	"campaign" text DEFAULT '' NOT NULL,
	"content" text DEFAULT '' NOT NULL,
	"path" text DEFAULT '' NOT NULL,
	"visits" integer DEFAULT 0 NOT NULL,
	"pageviews" integer DEFAULT 0 NOT NULL,
	"clicks" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "prepkit_visitor_days_pkey" PRIMARY KEY("kind","day","country","source","medium","campaign","content","path"),
	CONSTRAINT "prepkit_visitor_days_kind_check" CHECK ("prepkit_visitor_days"."kind" in ('total','tagged','country','source','campaign','path')),
	CONSTRAINT "prepkit_visitor_days_counts_check" CHECK ("prepkit_visitor_days"."visits" >= 0 and "prepkit_visitor_days"."pageviews" >= 0 and "prepkit_visitor_days"."clicks" >= 0)
);
--> statement-breakpoint
CREATE TABLE "prepkit_visitor_sessions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"started_at" timestamp with time zone DEFAULT now() NOT NULL,
	"day" date NOT NULL,
	"country" text DEFAULT '' NOT NULL,
	"source" text DEFAULT '' NOT NULL,
	"medium" text DEFAULT '' NOT NULL,
	"campaign" text DEFAULT '' NOT NULL,
	"content" text DEFAULT '' NOT NULL,
	"referrer" text DEFAULT '' NOT NULL,
	"landing_path" text NOT NULL
);
--> statement-breakpoint
CREATE INDEX "prepkit_visitor_days_read_idx" ON "prepkit_visitor_days" USING btree ("kind","day","country","source","path","visits","pageviews","clicks");--> statement-breakpoint
CREATE INDEX "prepkit_visitor_sessions_started_idx" ON "prepkit_visitor_sessions" USING btree ("started_at");--> statement-breakpoint
CREATE INDEX "prepkit_visitor_sessions_day_idx" ON "prepkit_visitor_sessions" USING btree ("day");