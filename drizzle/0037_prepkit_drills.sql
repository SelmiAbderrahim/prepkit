CREATE TABLE "prepkit_drill_attempts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"drill_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"session_id" uuid NOT NULL,
	"idempotency_key" uuid NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"answer" text,
	"score" smallint,
	"evidence" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"tips" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"feedback" text,
	"previous_score" smallint,
	"prompt_version" text,
	"created_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	"graded_at" timestamp (3) with time zone,
	CONSTRAINT "prepkit_drill_attempts_shape_check" CHECK ("prepkit_drill_attempts"."status" in ('pending','assessed','not_assessed') and jsonb_typeof("prepkit_drill_attempts"."evidence") = 'array' and jsonb_typeof("prepkit_drill_attempts"."tips") = 'array' and ("prepkit_drill_attempts"."answer" is null or length("prepkit_drill_attempts"."answer") between 1 and 12000) and ("prepkit_drill_attempts"."feedback" is null or length("prepkit_drill_attempts"."feedback") <= 600) and ("prepkit_drill_attempts"."previous_score" is null or "prepkit_drill_attempts"."previous_score" between 1 and 4) and (("prepkit_drill_attempts"."status" = 'pending' and "prepkit_drill_attempts"."answer" is null and "prepkit_drill_attempts"."score" is null and "prepkit_drill_attempts"."graded_at" is null) or ("prepkit_drill_attempts"."status" = 'assessed' and "prepkit_drill_attempts"."answer" is not null and "prepkit_drill_attempts"."score" between 1 and 4 and jsonb_array_length("prepkit_drill_attempts"."evidence") >= 1 and "prepkit_drill_attempts"."graded_at" is not null) or ("prepkit_drill_attempts"."status" = 'not_assessed' and "prepkit_drill_attempts"."answer" is not null and "prepkit_drill_attempts"."score" is null and jsonb_array_length("prepkit_drill_attempts"."evidence") = 0 and "prepkit_drill_attempts"."graded_at" is not null)))
);
--> statement-breakpoint
CREATE TABLE "prepkit_drills" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"origin" text NOT NULL,
	"source_session_id" uuid,
	"dimension" text NOT NULL,
	"mode" text NOT NULL,
	"language" text NOT NULL,
	"question_ref" text,
	"topic_id" text,
	"question_text" text NOT NULL,
	"weak_excerpt" text,
	"source_score" smallint,
	"tips" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"step" smallint DEFAULT 0 NOT NULL,
	"due_day" date NOT NULL,
	"state" text DEFAULT 'open' NOT NULL,
	"last_status" text,
	"last_score" smallint,
	"attempts" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	"retired_at" timestamp (3) with time zone,
	CONSTRAINT "prepkit_drills_shape_check" CHECK ("prepkit_drills"."origin" in ('report','topic') and (("prepkit_drills"."origin" = 'report') = ("prepkit_drills"."source_session_id" is not null)) and "prepkit_drills"."state" in ('open','retired') and "prepkit_drills"."dimension" ~ '^[a-z][a-z0-9_]{0,39}$' and "prepkit_drills"."mode" in ('technical','behavioral','system_design','genai') and "prepkit_drills"."language" in ('en','es','fr','de','ar','ru','zh','ja') and length("prepkit_drills"."question_text") between 1 and 2000 and ("prepkit_drills"."weak_excerpt" is null or length("prepkit_drills"."weak_excerpt") between 1 and 2000) and ("prepkit_drills"."source_score" is null or "prepkit_drills"."source_score" between 1 and 4) and jsonb_typeof("prepkit_drills"."tips") = 'array' and "prepkit_drills"."step" between 0 and 5 and "prepkit_drills"."attempts" >= 0 and ("prepkit_drills"."last_status" is null or "prepkit_drills"."last_status" in ('assessed','not_assessed')) and ("prepkit_drills"."last_score" is null or "prepkit_drills"."last_score" between 1 and 4))
);
--> statement-breakpoint
ALTER TABLE "prepkit_drill_attempts" ADD CONSTRAINT "prepkit_drill_attempts_drill_id_prepkit_drills_id_fk" FOREIGN KEY ("drill_id") REFERENCES "public"."prepkit_drills"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "prepkit_drill_attempts" ADD CONSTRAINT "prepkit_drill_attempts_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "prepkit_drill_attempts" ADD CONSTRAINT "prepkit_drill_attempts_session_id_prepkit_interview_sessions_id_fk" FOREIGN KEY ("session_id") REFERENCES "public"."prepkit_interview_sessions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "prepkit_drills" ADD CONSTRAINT "prepkit_drills_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "prepkit_drills" ADD CONSTRAINT "prepkit_drills_source_session_id_prepkit_interview_sessions_id_fk" FOREIGN KEY ("source_session_id") REFERENCES "public"."prepkit_interview_sessions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "prepkit_drill_attempts_session_uniq" ON "prepkit_drill_attempts" USING btree ("session_id");--> statement-breakpoint
CREATE UNIQUE INDEX "prepkit_drill_attempts_request_uniq" ON "prepkit_drill_attempts" USING btree ("user_id","idempotency_key");--> statement-breakpoint
CREATE INDEX "prepkit_drill_attempts_drill_idx" ON "prepkit_drill_attempts" USING btree ("drill_id","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "prepkit_drills_source_dimension_uniq" ON "prepkit_drills" USING btree ("source_session_id","dimension");--> statement-breakpoint
CREATE UNIQUE INDEX "prepkit_drills_topic_uniq" ON "prepkit_drills" USING btree ("user_id","question_ref","dimension") WHERE "prepkit_drills"."origin" = 'topic';--> statement-breakpoint
CREATE INDEX "prepkit_drills_member_due_idx" ON "prepkit_drills" USING btree ("user_id","state","due_day");