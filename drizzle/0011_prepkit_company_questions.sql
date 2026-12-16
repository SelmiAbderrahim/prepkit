CREATE TABLE "prepkit_companies" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"slug" text NOT NULL,
	"name" text NOT NULL,
	"logo" jsonb,
	"interview_process" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"allows_ai" text NOT NULL,
	"ai_policy_notes" text NOT NULL,
	"policy_source_url" text NOT NULL,
	"policy_evidence" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"source_published_at" timestamp with time zone NOT NULL,
	"verified_at" timestamp with time zone NOT NULL,
	"verified_by" uuid,
	"verification_status" text NOT NULL,
	"policy_stale_days" integer DEFAULT 90 NOT NULL,
	"salaries" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"search_text" text DEFAULT '' NOT NULL,
	"search_vector" "tsvector" GENERATED ALWAYS AS (setweight(to_tsvector('simple'::regconfig, name), 'A') || setweight(to_tsvector('simple'::regconfig, search_text), 'B') || setweight(to_tsvector('simple'::regconfig, ai_policy_notes), 'C')) STORED,
	"version" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "prepkit_companies_slug_unique" UNIQUE("slug"),
	CONSTRAINT "prepkit_companies_allows_ai_check" CHECK ("prepkit_companies"."allows_ai" in ('yes','some_rounds','no','unknown')),
	CONSTRAINT "prepkit_companies_verification_check" CHECK ("prepkit_companies"."verification_status" in ('verified','secondhand','unverified')),
	CONSTRAINT "prepkit_companies_status_check" CHECK ("prepkit_companies"."status" in ('pending','approved','retired')),
	CONSTRAINT "prepkit_companies_policy_check" CHECK (length(trim("prepkit_companies"."ai_policy_notes")) > 0 and "prepkit_companies"."policy_source_url" ~ '^https?://' and "prepkit_companies"."policy_stale_days" between 1 and 365 and not ("prepkit_companies"."verification_status" = 'unverified' and "prepkit_companies"."allows_ai" = 'yes'))
);
--> statement-breakpoint
CREATE TABLE "prepkit_company_questions" (
	"company_id" uuid NOT NULL,
	"question_id" uuid NOT NULL,
	"direct_answer" text NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "prepkit_company_questions_company_id_question_id_pk" PRIMARY KEY("company_id","question_id"),
	CONSTRAINT "prepkit_company_questions_answer_check" CHECK (length(trim("prepkit_company_questions"."direct_answer")) between 1 and 500)
);
--> statement-breakpoint
CREATE TABLE "prepkit_editorial_audit_events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"actor_user_id" uuid NOT NULL,
	"aggregate" text NOT NULL,
	"entity_id" uuid NOT NULL,
	"action" text NOT NULL,
	"reason" text NOT NULL,
	"idempotency_key" text NOT NULL,
	"request_hash" text NOT NULL,
	"verified_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "prepkit_question_patterns" (
	"id" text PRIMARY KEY NOT NULL,
	"slug" text NOT NULL,
	"name_key" text NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"published_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "prepkit_question_patterns_slug_unique" UNIQUE("slug"),
	CONSTRAINT "prepkit_question_patterns_name_key_unique" UNIQUE("name_key")
);
--> statement-breakpoint
CREATE TABLE "prepkit_questions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"slug" text NOT NULL,
	"title" text NOT NULL,
	"body" text,
	"topic_id" text NOT NULL,
	"pattern_id" text NOT NULL,
	"difficulty" text NOT NULL,
	"external_url" text NOT NULL,
	"source" text NOT NULL,
	"license" text NOT NULL,
	"source_repo" text NOT NULL,
	"source_commit" text,
	"last_synced" timestamp with time zone,
	"attribution" jsonb NOT NULL,
	"list_memberships" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"search_text" text DEFAULT '' NOT NULL,
	"search_vector" "tsvector" GENERATED ALWAYS AS (setweight(to_tsvector('simple'::regconfig, title), 'A') || setweight(to_tsvector('simple'::regconfig, search_text), 'B') || setweight(to_tsvector('simple'::regconfig, coalesce(body, '')), 'C')) STORED,
	"version" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "prepkit_questions_slug_unique" UNIQUE("slug"),
	CONSTRAINT "prepkit_questions_status_check" CHECK ("prepkit_questions"."status" in ('pending','approved','retired')),
	CONSTRAINT "prepkit_questions_source_check" CHECK ("prepkit_questions"."external_url" ~ '^https?://' and ("prepkit_questions"."source_commit" is null or "prepkit_questions"."source_commit" ~ '^[a-f0-9]{40}$')),
	CONSTRAINT "prepkit_questions_memberships_check" CHECK (jsonb_typeof("prepkit_questions"."list_memberships") = 'array' and "prepkit_questions"."list_memberships" <@ '["blind_75","grind_75","neetcode_150"]'::jsonb)
);
--> statement-breakpoint
ALTER TABLE "prepkit_companies" ADD CONSTRAINT "prepkit_companies_verified_by_users_id_fk" FOREIGN KEY ("verified_by") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "prepkit_company_questions" ADD CONSTRAINT "prepkit_company_questions_company_id_prepkit_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."prepkit_companies"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "prepkit_company_questions" ADD CONSTRAINT "prepkit_company_questions_question_id_prepkit_questions_id_fk" FOREIGN KEY ("question_id") REFERENCES "public"."prepkit_questions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "prepkit_questions" ADD CONSTRAINT "prepkit_questions_topic_id_prepkit_topics_id_fk" FOREIGN KEY ("topic_id") REFERENCES "public"."prepkit_topics"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "prepkit_questions" ADD CONSTRAINT "prepkit_questions_pattern_id_prepkit_question_patterns_id_fk" FOREIGN KEY ("pattern_id") REFERENCES "public"."prepkit_question_patterns"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "prepkit_questions" ADD CONSTRAINT "prepkit_questions_difficulty_prepkit_difficulty_levels_id_fk" FOREIGN KEY ("difficulty") REFERENCES "public"."prepkit_difficulty_levels"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "prepkit_questions" ADD CONSTRAINT "prepkit_questions_license_prepkit_licenses_id_fk" FOREIGN KEY ("license") REFERENCES "public"."prepkit_licenses"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "prepkit_questions" ADD CONSTRAINT "prepkit_questions_source_repo_prepkit_source_repositories_id_fk" FOREIGN KEY ("source_repo") REFERENCES "public"."prepkit_source_repositories"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "prepkit_companies_allows_ai_idx" ON "prepkit_companies" USING btree ("allows_ai");--> statement-breakpoint
CREATE INDEX "prepkit_companies_search_idx" ON "prepkit_companies" USING gin ("search_vector");--> statement-breakpoint
CREATE INDEX "prepkit_companies_name_trgm_idx" ON "prepkit_companies" USING gin (lower("name") public.gin_trgm_ops);--> statement-breakpoint
CREATE INDEX "prepkit_company_questions_question_idx" ON "prepkit_company_questions" USING btree ("question_id","company_id");--> statement-breakpoint
CREATE UNIQUE INDEX "prepkit_editorial_audit_idempotency_idx" ON "prepkit_editorial_audit_events" USING btree ("actor_user_id","idempotency_key");--> statement-breakpoint
CREATE INDEX "prepkit_editorial_audit_entity_idx" ON "prepkit_editorial_audit_events" USING btree ("aggregate","entity_id");--> statement-breakpoint
CREATE INDEX "prepkit_questions_topic_pattern_idx" ON "prepkit_questions" USING btree ("topic_id","pattern_id","status");--> statement-breakpoint
CREATE INDEX "prepkit_questions_search_idx" ON "prepkit_questions" USING gin ("search_vector");--> statement-breakpoint
CREATE INDEX "prepkit_questions_title_trgm_idx" ON "prepkit_questions" USING gin (lower("title") public.gin_trgm_ops);--> statement-breakpoint

CREATE OR REPLACE FUNCTION prepkit_validate_question_rights() RETURNS trigger AS $$
DECLARE
  source_classification text;
  source_license text;
BEGIN
  SELECT classification, license_id INTO source_classification, source_license
  FROM prepkit_source_repositories WHERE id = NEW.source_repo;
  IF source_classification IS NULL OR source_classification = 'UNVERIFIED_BLOCKED' THEN
    RAISE EXCEPTION 'question source is not approved';
  END IF;
  IF source_license <> NEW.license THEN
    RAISE EXCEPTION 'question source and license do not match';
  END IF;
  IF source_classification = 'LINK_ONLY' AND NEW.body IS NOT NULL THEN
    RAISE EXCEPTION 'link-only question sources cannot store problem bodies';
  END IF;
  IF NEW.source_repo = 'neetcode-io' AND lower(NEW.external_url) ~ '^https?://([^/]+\.)?neetcode\.io([/:]|$)' THEN
    RAISE EXCEPTION 'link to the original problem, not a NeetCode solution';
  END IF;
  IF NEW.source_commit IS NOT NULL AND NEW.last_synced IS NULL THEN
    RAISE EXCEPTION 'derived questions require last_synced';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;--> statement-breakpoint
CREATE CONSTRAINT TRIGGER prepkit_questions_rights_guard
AFTER INSERT OR UPDATE ON prepkit_questions
DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW EXECUTE FUNCTION prepkit_validate_question_rights();--> statement-breakpoint

CREATE OR REPLACE FUNCTION prepkit_editorial_audit_append_only() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'prepkit_editorial_audit_events is append-only';
END;
$$ LANGUAGE plpgsql;--> statement-breakpoint
CREATE TRIGGER prepkit_editorial_audit_append_only
BEFORE UPDATE OR DELETE OR TRUNCATE ON prepkit_editorial_audit_events
FOR EACH STATEMENT EXECUTE FUNCTION prepkit_editorial_audit_append_only();
