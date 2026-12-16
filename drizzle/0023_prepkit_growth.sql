CREATE TABLE "prepkit_analytics_events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	"journey_id" uuid,
	"locale" text,
	"channel" text,
	"campaign" text,
	"referrer_host" text,
	"props" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"occurred_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "prepkit_analytics_events_values_check" CHECK ("prepkit_analytics_events"."name" ~ '^[a-z][a-z_]{2,39}$' and ("prepkit_analytics_events"."locale" is null or "prepkit_analytics_events"."locale" in ('en','es','fr','de','ar','ru','zh','ja')) and ("prepkit_analytics_events"."channel" is null or "prepkit_analytics_events"."channel" ~ '^[a-z]{1,16}$') and ("prepkit_analytics_events"."campaign" is null or "prepkit_analytics_events"."campaign" ~ '^[a-z0-9][a-z0-9_-]{0,31}$') and ("prepkit_analytics_events"."referrer_host" is null or "prepkit_analytics_events"."referrer_host" ~ '^[a-z0-9.-]{1,64}$') and jsonb_typeof("prepkit_analytics_events"."props") = 'object' and length("prepkit_analytics_events"."props"::text) <= 1024)
);
--> statement-breakpoint
CREATE TABLE "prepkit_newsletter_consent_events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"subscriber_id" uuid NOT NULL,
	"action" text NOT NULL,
	"source" text NOT NULL,
	"consent_version" text NOT NULL,
	"locale" text NOT NULL,
	"created_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "prepkit_newsletter_consent_action_check" CHECK ("prepkit_newsletter_consent_events"."action" in ('requested','confirmed','preferences_updated','unsubscribed'))
);
--> statement-breakpoint
CREATE TABLE "prepkit_newsletter_sponsors" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	"url" text NOT NULL,
	"disclosure" text NOT NULL,
	"starts_at" timestamp (3) with time zone NOT NULL,
	"ends_at" timestamp (3) with time zone NOT NULL,
	"created_by" uuid NOT NULL,
	"retired_at" timestamp (3) with time zone,
	"created_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "prepkit_newsletter_sponsors_values_check" CHECK (length(trim("prepkit_newsletter_sponsors"."name")) between 1 and 120 and "prepkit_newsletter_sponsors"."url" ~ '^https://' and length("prepkit_newsletter_sponsors"."url") <= 2048 and length(trim("prepkit_newsletter_sponsors"."disclosure")) between 3 and 300 and "prepkit_newsletter_sponsors"."ends_at" > "prepkit_newsletter_sponsors"."starts_at")
);
--> statement-breakpoint
CREATE TABLE "prepkit_newsletter_subscribers" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"email" text,
	"email_hash" text NOT NULL,
	"user_id" uuid,
	"status" text DEFAULT 'pending' NOT NULL,
	"locale" text DEFAULT 'en' NOT NULL,
	"source" text NOT NULL,
	"frequency" text DEFAULT 'weekly' NOT NULL,
	"consent_version" text NOT NULL,
	"consented_at" timestamp (3) with time zone NOT NULL,
	"confirmation_sent_at" timestamp (3) with time zone,
	"confirmed_at" timestamp (3) with time zone,
	"unsubscribed_at" timestamp (3) with time zone,
	"token_version" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "prepkit_newsletter_subscribers_email_hash_unique" UNIQUE("email_hash"),
	CONSTRAINT "prepkit_newsletter_status_check" CHECK ("prepkit_newsletter_subscribers"."status" in ('pending','confirmed','unsubscribed')),
	CONSTRAINT "prepkit_newsletter_values_check" CHECK ("prepkit_newsletter_subscribers"."locale" in ('en','es','fr','de','ar','ru','zh','ja') and "prepkit_newsletter_subscribers"."source" in ('home','detail','interview_report','newsletter_page','member_settings') and "prepkit_newsletter_subscribers"."frequency" in ('weekly','monthly') and "prepkit_newsletter_subscribers"."token_version" > 0 and "prepkit_newsletter_subscribers"."email_hash" ~ '^[0-9a-f]{64}$' and length("prepkit_newsletter_subscribers"."consent_version") between 1 and 40),
	CONSTRAINT "prepkit_newsletter_state_check" CHECK (("prepkit_newsletter_subscribers"."status" = 'pending' and "prepkit_newsletter_subscribers"."email" is not null and "prepkit_newsletter_subscribers"."confirmed_at" is null and "prepkit_newsletter_subscribers"."unsubscribed_at" is null) or ("prepkit_newsletter_subscribers"."status" = 'confirmed' and "prepkit_newsletter_subscribers"."email" is not null and "prepkit_newsletter_subscribers"."confirmed_at" is not null and "prepkit_newsletter_subscribers"."unsubscribed_at" is null) or ("prepkit_newsletter_subscribers"."status" = 'unsubscribed' and "prepkit_newsletter_subscribers"."email" is null and "prepkit_newsletter_subscribers"."unsubscribed_at" is not null)),
	CONSTRAINT "prepkit_newsletter_email_check" CHECK ("prepkit_newsletter_subscribers"."email" is null or ("prepkit_newsletter_subscribers"."email" = lower(trim("prepkit_newsletter_subscribers"."email")) and length("prepkit_newsletter_subscribers"."email") between 3 and 320))
);
--> statement-breakpoint
ALTER TABLE "prepkit_submissions" ADD COLUMN "badge_verified_at" timestamp (3) with time zone;--> statement-breakpoint
ALTER TABLE "prepkit_newsletter_subscribers" ADD CONSTRAINT "prepkit_newsletter_subscribers_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "prepkit_analytics_events_name_idx" ON "prepkit_analytics_events" USING btree ("name","occurred_at");--> statement-breakpoint
CREATE INDEX "prepkit_analytics_events_time_idx" ON "prepkit_analytics_events" USING btree ("occurred_at");--> statement-breakpoint
CREATE INDEX "prepkit_newsletter_consent_subscriber_idx" ON "prepkit_newsletter_consent_events" USING btree ("subscriber_id","created_at");--> statement-breakpoint
CREATE INDEX "prepkit_newsletter_consent_action_idx" ON "prepkit_newsletter_consent_events" USING btree ("action","created_at");--> statement-breakpoint
CREATE INDEX "prepkit_newsletter_sponsors_window_idx" ON "prepkit_newsletter_sponsors" USING btree ("starts_at","ends_at");--> statement-breakpoint
CREATE INDEX "prepkit_newsletter_status_idx" ON "prepkit_newsletter_subscribers" USING btree ("status","consented_at");--> statement-breakpoint
UPDATE "prepkit_submissions" SET "badge_verified_at" = "badge_last_checked_at" WHERE "badge_status" = 'passed' AND "badge_verified_at" IS NULL;--> statement-breakpoint
CREATE FUNCTION prepkit_reject_newsletter_consent_mutation() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'prepkit_newsletter_consent_events is append-only';
END;
$$;--> statement-breakpoint
CREATE TRIGGER prepkit_newsletter_consent_events_append_only
BEFORE UPDATE OR DELETE ON prepkit_newsletter_consent_events
FOR EACH ROW EXECUTE FUNCTION prepkit_reject_newsletter_consent_mutation();
