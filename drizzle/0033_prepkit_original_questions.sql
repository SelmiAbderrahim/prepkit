-- Content-depth program (2026-12-09): PrepKit-written practice questions.
-- New PrepKit-owned aggregate; no legacy table is touched. Rows carry no
-- source repository, commit or company link. The editorial audit table has no
-- aggregate check constraint, so aggregate 'original_question' needs no change.
CREATE TABLE "prepkit_original_questions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"slug" text NOT NULL,
	"kind" text NOT NULL,
	"topic_id" text NOT NULL,
	"pattern_id" text,
	"language_id" text,
	"role_ids" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"difficulty" text NOT NULL,
	"snippet" jsonb,
	"copies" jsonb NOT NULL,
	"license" text DEFAULT 'prepkit-original' NOT NULL,
	"content_hash" text NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"reviewed_at" timestamp (3) with time zone NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"search_text" text DEFAULT '' NOT NULL,
	"search_vector" "tsvector" GENERATED ALWAYS AS (to_tsvector('simple'::regconfig, search_text)) STORED,
	"created_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "prepkit_original_questions_slug_unique" UNIQUE("slug"),
	CONSTRAINT "prepkit_original_questions_kind_check" CHECK ("prepkit_original_questions"."kind" in ('concept','coding','system_design','behavioral','language')),
	CONSTRAINT "prepkit_original_questions_status_check" CHECK ("prepkit_original_questions"."status" in ('pending','approved','retired')),
	CONSTRAINT "prepkit_original_questions_difficulty_check" CHECK ("prepkit_original_questions"."difficulty" in ('easy','medium','hard')),
	CONSTRAINT "prepkit_original_questions_slug_check" CHECK ("prepkit_original_questions"."slug" ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and length("prepkit_original_questions"."slug") <= 120),
	CONSTRAINT "prepkit_original_questions_language_kind_check" CHECK ("prepkit_original_questions"."kind" <> 'language' or "prepkit_original_questions"."language_id" is not null),
	CONSTRAINT "prepkit_original_questions_shape_check" CHECK (jsonb_typeof("prepkit_original_questions"."role_ids") = 'array' and jsonb_typeof("prepkit_original_questions"."copies") = 'object' and ("prepkit_original_questions"."snippet" is null or jsonb_typeof("prepkit_original_questions"."snippet") = 'object') and "prepkit_original_questions"."content_hash" ~ '^[a-f0-9]{64}$' and "prepkit_original_questions"."version" >= 1)
);
--> statement-breakpoint
ALTER TABLE "prepkit_original_questions" ADD CONSTRAINT "prepkit_original_questions_topic_id_prepkit_topics_id_fk" FOREIGN KEY ("topic_id") REFERENCES "public"."prepkit_topics"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "prepkit_original_questions" ADD CONSTRAINT "prepkit_original_questions_pattern_id_prepkit_question_patterns_id_fk" FOREIGN KEY ("pattern_id") REFERENCES "public"."prepkit_question_patterns"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "prepkit_original_questions" ADD CONSTRAINT "prepkit_original_questions_language_id_prepkit_languages_id_fk" FOREIGN KEY ("language_id") REFERENCES "public"."prepkit_languages"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "prepkit_original_questions" ADD CONSTRAINT "prepkit_original_questions_difficulty_prepkit_difficulty_levels_id_fk" FOREIGN KEY ("difficulty") REFERENCES "public"."prepkit_difficulty_levels"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "prepkit_original_questions_topic_idx" ON "prepkit_original_questions" USING btree ("topic_id","status");--> statement-breakpoint
CREATE INDEX "prepkit_original_questions_language_idx" ON "prepkit_original_questions" USING btree ("language_id","status");--> statement-breakpoint
CREATE INDEX "prepkit_original_questions_search_idx" ON "prepkit_original_questions" USING gin ("search_vector");