CREATE TABLE "prepkit_jobs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"request_id" uuid NOT NULL,
	"request_hash" text NOT NULL,
	"language" text NOT NULL,
	"title" text NOT NULL,
	"company_id" uuid,
	"company_name" text,
	"interview_date" date,
	"round_type" text,
	"job_post" text NOT NULL,
	"job_post_hash" text NOT NULL,
	"brief" jsonb NOT NULL,
	"includes_resume_lines" boolean NOT NULL,
	"resume_provided" boolean DEFAULT false NOT NULL,
	"question_set" jsonb,
	"gap_plan" jsonb,
	"gap_plan_full" boolean DEFAULT false NOT NULL,
	"prompt_versions" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"rounds_started" integer DEFAULT 0 NOT NULL,
	"consent_version" text NOT NULL,
	"consent_at" timestamp (3) with time zone NOT NULL,
	"created_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "prepkit_jobs_shape_check" CHECK ("prepkit_jobs"."language" in ('en','es','fr','de','ar','ru','zh','ja') and length(trim("prepkit_jobs"."title")) between 1 and 160 and ("prepkit_jobs"."company_name" is null or length("prepkit_jobs"."company_name") <= 160) and length("prepkit_jobs"."job_post") between 1 and 20000 and "prepkit_jobs"."job_post_hash" ~ '^[a-f0-9]{64}$' and jsonb_typeof("prepkit_jobs"."brief") = 'object' and ("prepkit_jobs"."question_set" is null or jsonb_typeof("prepkit_jobs"."question_set") = 'object') and ("prepkit_jobs"."gap_plan" is null or jsonb_typeof("prepkit_jobs"."gap_plan") = 'object') and "prepkit_jobs"."rounds_started" >= 0 and length("prepkit_jobs"."consent_version") between 1 and 40 and ("prepkit_jobs"."round_type" is null or "prepkit_jobs"."round_type" in ('recruiter_screen','coding','system_design','behavioral','ai_engineering','ai_allowed','take_home')))
);
--> statement-breakpoint
ALTER TABLE "prepkit_interview_sessions" ADD COLUMN "job_id" uuid;--> statement-breakpoint
ALTER TABLE "prepkit_jobs" ADD CONSTRAINT "prepkit_jobs_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "prepkit_jobs" ADD CONSTRAINT "prepkit_jobs_company_id_prepkit_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."prepkit_companies"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "prepkit_jobs_request_idx" ON "prepkit_jobs" USING btree ("user_id","request_id");--> statement-breakpoint
CREATE INDEX "prepkit_jobs_owner_idx" ON "prepkit_jobs" USING btree ("user_id","created_at");--> statement-breakpoint
ALTER TABLE "prepkit_interview_sessions" ADD CONSTRAINT "prepkit_interview_sessions_job_id_prepkit_jobs_id_fk" FOREIGN KEY ("job_id") REFERENCES "public"."prepkit_jobs"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "prepkit_interview_job_idx" ON "prepkit_interview_sessions" USING btree ("job_id");