CREATE TABLE "prepkit_interview_attempts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"session_id" uuid NOT NULL,
	"request_id" uuid NOT NULL,
	"content" text NOT NULL,
	"status" text NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"accepted_at" timestamp with time zone,
	CONSTRAINT "prepkit_interview_attempt_check" CHECK ("prepkit_interview_attempts"."status" in ('reserved','accepted','released','expired') and length(trim("prepkit_interview_attempts"."content")) between 1 and 12000 and "prepkit_interview_attempts"."expires_at" > "prepkit_interview_attempts"."created_at" and (("prepkit_interview_attempts"."status" = 'accepted') = ("prepkit_interview_attempts"."accepted_at" is not null)))
);
--> statement-breakpoint
CREATE TABLE "prepkit_interview_daily_usage" (
	"user_id" uuid NOT NULL,
	"day" text NOT NULL,
	"accepted" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "prepkit_interview_daily_usage_user_id_day_pk" PRIMARY KEY("user_id","day"),
	CONSTRAINT "prepkit_interview_usage_check" CHECK ("prepkit_interview_daily_usage"."accepted" >= 0 and "prepkit_interview_daily_usage"."day" ~ '^\d{4}-\d{2}-\d{2}$')
);
--> statement-breakpoint
CREATE TABLE "prepkit_interview_reports" (
	"session_id" uuid PRIMARY KEY NOT NULL,
	"report" jsonb NOT NULL,
	"provenance" text DEFAULT 'untrusted_browser_feedback' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "prepkit_interview_report_check" CHECK ("prepkit_interview_reports"."provenance" = 'untrusted_browser_feedback' and jsonb_typeof("prepkit_interview_reports"."report") = 'object')
);
--> statement-breakpoint
CREATE TABLE "prepkit_interview_sessions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"request_id" uuid NOT NULL,
	"request_hash" text NOT NULL,
	"mode" text NOT NULL,
	"persona" text NOT NULL,
	"language" text NOT NULL,
	"company_id" uuid,
	"provider" text NOT NULL,
	"model" text NOT NULL,
	"status" text DEFAULT 'active' NOT NULL,
	"started_at" timestamp with time zone DEFAULT now() NOT NULL,
	"ended_at" timestamp with time zone,
	CONSTRAINT "prepkit_interview_settings_check" CHECK ("prepkit_interview_sessions"."mode" in ('technical','behavioral','system_design','genai') and "prepkit_interview_sessions"."persona" in ('supportive','neutral','challenging') and "prepkit_interview_sessions"."language" in ('en','es','fr','de','ar','ru','zh','ja') and "prepkit_interview_sessions"."provider" = 'openrouter' and length("prepkit_interview_sessions"."model") between 3 and 160),
	CONSTRAINT "prepkit_interview_status_check" CHECK (("prepkit_interview_sessions"."status" = 'active' and "prepkit_interview_sessions"."ended_at" is null) or ("prepkit_interview_sessions"."status" in ('completed','abandoned') and "prepkit_interview_sessions"."ended_at" is not null))
);
--> statement-breakpoint
CREATE TABLE "prepkit_interview_turns" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"session_id" uuid NOT NULL,
	"attempt_id" uuid NOT NULL,
	"sequence" integer NOT NULL,
	"role" text NOT NULL,
	"content" text NOT NULL,
	"asked_question_fingerprint" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "prepkit_interview_turn_check" CHECK ("prepkit_interview_turns"."sequence" >= 0 and "prepkit_interview_turns"."role" in ('user','assistant') and length(trim("prepkit_interview_turns"."content")) between 1 and 12000 and (("prepkit_interview_turns"."role" = 'assistant' and "prepkit_interview_turns"."asked_question_fingerprint" is not null and "prepkit_interview_turns"."asked_question_fingerprint" ~ '^[a-f0-9]{64}$') or ("prepkit_interview_turns"."role" = 'user' and "prepkit_interview_turns"."asked_question_fingerprint" is null)))
);
--> statement-breakpoint
ALTER TABLE "prepkit_interview_attempts" ADD CONSTRAINT "prepkit_interview_attempts_session_id_prepkit_interview_sessions_id_fk" FOREIGN KEY ("session_id") REFERENCES "public"."prepkit_interview_sessions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "prepkit_interview_daily_usage" ADD CONSTRAINT "prepkit_interview_daily_usage_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "prepkit_interview_reports" ADD CONSTRAINT "prepkit_interview_reports_session_id_prepkit_interview_sessions_id_fk" FOREIGN KEY ("session_id") REFERENCES "public"."prepkit_interview_sessions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "prepkit_interview_sessions" ADD CONSTRAINT "prepkit_interview_sessions_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "prepkit_interview_sessions" ADD CONSTRAINT "prepkit_interview_sessions_company_id_prepkit_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."prepkit_companies"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "prepkit_interview_turns" ADD CONSTRAINT "prepkit_interview_turns_session_id_prepkit_interview_sessions_id_fk" FOREIGN KEY ("session_id") REFERENCES "public"."prepkit_interview_sessions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "prepkit_interview_turns" ADD CONSTRAINT "prepkit_interview_turns_attempt_id_prepkit_interview_attempts_id_fk" FOREIGN KEY ("attempt_id") REFERENCES "public"."prepkit_interview_attempts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "prepkit_interview_attempt_request_idx" ON "prepkit_interview_attempts" USING btree ("session_id","request_id");--> statement-breakpoint
CREATE INDEX "prepkit_interview_attempt_expiry_idx" ON "prepkit_interview_attempts" USING btree ("expires_at");--> statement-breakpoint
CREATE UNIQUE INDEX "prepkit_interview_request_idx" ON "prepkit_interview_sessions" USING btree ("user_id","request_id");--> statement-breakpoint
CREATE INDEX "prepkit_interview_owner_idx" ON "prepkit_interview_sessions" USING btree ("user_id","started_at");--> statement-breakpoint
CREATE UNIQUE INDEX "prepkit_interview_turn_sequence_idx" ON "prepkit_interview_turns" USING btree ("session_id","sequence");--> statement-breakpoint
CREATE UNIQUE INDEX "prepkit_interview_turn_attempt_idx" ON "prepkit_interview_turns" USING btree ("attempt_id","role");