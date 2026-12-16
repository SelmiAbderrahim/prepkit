CREATE TABLE "prepkit_company_changes" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"company_id" uuid NOT NULL,
	"change_type" text NOT NULL,
	"field" text NOT NULL,
	"old_value" text,
	"new_value" text,
	"source_url" text,
	"source_date" date,
	"recorded_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	"note" text,
	"note_locale" text DEFAULT 'en' NOT NULL,
	"status" text DEFAULT 'draft' NOT NULL,
	"minor" boolean DEFAULT false NOT NULL,
	"origin" text NOT NULL,
	"published_by" uuid,
	"published_at" timestamp (3) with time zone,
	"idempotency_key" text NOT NULL,
	"created_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "prepkit_company_changes_shape_check" CHECK ("prepkit_company_changes"."change_type" in ('ai_policy') and "prepkit_company_changes"."field" in ('allowsAI','verificationStatus','policySourceUrl','sourcePublishedAt') and "prepkit_company_changes"."status" in ('draft','published') and "prepkit_company_changes"."origin" in ('admin','seed','backfill') and "prepkit_company_changes"."idempotency_key" ~ '^[a-f0-9]{64}$' and "prepkit_company_changes"."note_locale" in ('en','es','fr','de','ar','ru','zh','ja') and ("prepkit_company_changes"."note" is null or length(trim("prepkit_company_changes"."note")) between 1 and 600) and ("prepkit_company_changes"."source_url" is null or "prepkit_company_changes"."source_url" ~ '^https?://') and (("prepkit_company_changes"."status" = 'draft' and "prepkit_company_changes"."published_at" is null) or ("prepkit_company_changes"."status" = 'published' and "prepkit_company_changes"."published_at" is not null)))
);
--> statement-breakpoint
ALTER TABLE "prepkit_member_preferences" ADD COLUMN "policy_changes_seen_at" timestamp (3) with time zone;--> statement-breakpoint
ALTER TABLE "prepkit_company_changes" ADD CONSTRAINT "prepkit_company_changes_company_id_prepkit_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."prepkit_companies"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "prepkit_company_changes" ADD CONSTRAINT "prepkit_company_changes_published_by_users_id_fk" FOREIGN KEY ("published_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "prepkit_company_changes_key_uniq" ON "prepkit_company_changes" USING btree ("idempotency_key");--> statement-breakpoint
CREATE INDEX "prepkit_company_changes_company_idx" ON "prepkit_company_changes" USING btree ("company_id","published_at");--> statement-breakpoint
CREATE INDEX "prepkit_company_changes_status_idx" ON "prepkit_company_changes" USING btree ("status","published_at");