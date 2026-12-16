CREATE TABLE "prepkit_notification_deliveries" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"category" text NOT NULL,
	"item_key" text NOT NULL,
	"channel" text NOT NULL,
	"status" text NOT NULL,
	"attempts" smallint DEFAULT 1 NOT NULL,
	"created_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "prepkit_notification_shape_check" CHECK ("prepkit_notification_deliveries"."category" in ('drill_reminder','policy_alert','policy_digest','lifecycle') and "prepkit_notification_deliveries"."channel" in ('email','in_app') and "prepkit_notification_deliveries"."status" in ('claimed','sent','failed','seen') and "prepkit_notification_deliveries"."attempts" between 1 and 10 and "prepkit_notification_deliveries"."item_key" ~ '^[a-z0-9][a-z0-9:._-]{0,119}$')
);
--> statement-breakpoint
CREATE TABLE "prepkit_rubric_scores" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"session_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"mode" text NOT NULL,
	"rubric_version" integer NOT NULL,
	"dimension" text NOT NULL,
	"scope" text NOT NULL,
	"status" text NOT NULL,
	"score" smallint,
	"evidence" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"question_ref" text,
	"topic_id" text,
	"graded_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "prepkit_rubric_scores_shape_check" CHECK ("prepkit_rubric_scores"."kind" in ('mock','job','drill','ai_round') and "prepkit_rubric_scores"."mode" in ('technical','behavioral','system_design','genai') and "prepkit_rubric_scores"."scope" in ('core','extension','round','job') and "prepkit_rubric_scores"."rubric_version" >= 1 and "prepkit_rubric_scores"."dimension" ~ '^[a-z][a-z0-9_]{0,39}$' and jsonb_typeof("prepkit_rubric_scores"."evidence") = 'array'),
	CONSTRAINT "prepkit_rubric_scores_score_check" CHECK (("prepkit_rubric_scores"."status" = 'assessed' and "prepkit_rubric_scores"."score" between 1 and 4 and jsonb_array_length("prepkit_rubric_scores"."evidence") >= 1) or ("prepkit_rubric_scores"."status" = 'not_assessed' and "prepkit_rubric_scores"."score" is null and jsonb_array_length("prepkit_rubric_scores"."evidence") = 0))
);
--> statement-breakpoint
ALTER TABLE "prepkit_interview_reports" ADD COLUMN "rubric_version" integer DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE "prepkit_interview_sessions" ADD COLUMN "kind" text DEFAULT 'mock' NOT NULL;--> statement-breakpoint
ALTER TABLE "prepkit_interview_sessions" ADD COLUMN "parent_session_id" uuid;--> statement-breakpoint
ALTER TABLE "prepkit_interview_sessions" ADD COLUMN "original_question_id" uuid;--> statement-breakpoint
ALTER TABLE "prepkit_interview_sessions" ADD COLUMN "question_plan" jsonb;--> statement-breakpoint
ALTER TABLE "prepkit_interview_sessions" ADD COLUMN "rubric" jsonb;--> statement-breakpoint
ALTER TABLE "prepkit_interview_sessions" ADD COLUMN "prompt_version" text;--> statement-breakpoint
ALTER TABLE "prepkit_member_preferences" ADD COLUMN "drill_reminders" text DEFAULT 'off' NOT NULL;--> statement-breakpoint
ALTER TABLE "prepkit_member_preferences" ADD COLUMN "drill_reminders_consent_at" timestamp (3) with time zone;--> statement-breakpoint
ALTER TABLE "prepkit_member_preferences" ADD COLUMN "policy_alerts" text DEFAULT 'off' NOT NULL;--> statement-breakpoint
ALTER TABLE "prepkit_member_preferences" ADD COLUMN "policy_alerts_consent_at" timestamp (3) with time zone;--> statement-breakpoint
ALTER TABLE "prepkit_member_preferences" ADD COLUMN "lifecycle_emails" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "prepkit_member_preferences" ADD COLUMN "lifecycle_consent_at" timestamp (3) with time zone;--> statement-breakpoint
ALTER TABLE "prepkit_member_preferences" ADD COLUMN "drill_daily_cap" smallint DEFAULT 5 NOT NULL;--> statement-breakpoint
ALTER TABLE "prepkit_notification_deliveries" ADD CONSTRAINT "prepkit_notification_deliveries_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "prepkit_rubric_scores" ADD CONSTRAINT "prepkit_rubric_scores_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "prepkit_rubric_scores" ADD CONSTRAINT "prepkit_rubric_scores_session_id_prepkit_interview_sessions_id_fk" FOREIGN KEY ("session_id") REFERENCES "public"."prepkit_interview_sessions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "prepkit_notification_item_uniq" ON "prepkit_notification_deliveries" USING btree ("user_id","item_key","channel");--> statement-breakpoint
CREATE INDEX "prepkit_notification_status_idx" ON "prepkit_notification_deliveries" USING btree ("status","updated_at");--> statement-breakpoint
CREATE UNIQUE INDEX "prepkit_rubric_scores_session_dimension_uniq" ON "prepkit_rubric_scores" USING btree ("session_id","dimension");--> statement-breakpoint
CREATE INDEX "prepkit_rubric_scores_member_idx" ON "prepkit_rubric_scores" USING btree ("user_id","dimension","graded_at");--> statement-breakpoint
ALTER TABLE "prepkit_interview_sessions" ADD CONSTRAINT "prepkit_interview_sessions_parent_session_id_prepkit_interview_sessions_id_fk" FOREIGN KEY ("parent_session_id") REFERENCES "public"."prepkit_interview_sessions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "prepkit_interview_sessions" ADD CONSTRAINT "prepkit_interview_sessions_original_question_id_prepkit_original_questions_id_fk" FOREIGN KEY ("original_question_id") REFERENCES "public"."prepkit_original_questions"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "prepkit_interview_parent_idx" ON "prepkit_interview_sessions" USING btree ("parent_session_id");--> statement-breakpoint
ALTER TABLE "prepkit_interview_reports" ADD CONSTRAINT "prepkit_interview_report_version_check" CHECK ("prepkit_interview_reports"."rubric_version" >= 1);--> statement-breakpoint
ALTER TABLE "prepkit_interview_sessions" ADD CONSTRAINT "prepkit_interview_kind_check" CHECK ("prepkit_interview_sessions"."kind" in ('mock','job','drill','ai_round') and ("prepkit_interview_sessions"."parent_session_id" is null or "prepkit_interview_sessions"."kind" = 'drill'));--> statement-breakpoint
ALTER TABLE "prepkit_interview_sessions" ADD CONSTRAINT "prepkit_interview_plan_check" CHECK (("prepkit_interview_sessions"."question_plan" is null or jsonb_typeof("prepkit_interview_sessions"."question_plan") = 'object') and ("prepkit_interview_sessions"."rubric" is null or jsonb_typeof("prepkit_interview_sessions"."rubric") = 'object'));--> statement-breakpoint
ALTER TABLE "prepkit_member_preferences" ADD CONSTRAINT "prepkit_member_preferences_notifications_check" CHECK ("prepkit_member_preferences"."drill_reminders" in ('off','daily','three_weekly') and "prepkit_member_preferences"."policy_alerts" in ('off','each','weekly') and ("prepkit_member_preferences"."drill_reminders" <> 'off') = ("prepkit_member_preferences"."drill_reminders_consent_at" is not null) and ("prepkit_member_preferences"."policy_alerts" <> 'off') = ("prepkit_member_preferences"."policy_alerts_consent_at" is not null) and "prepkit_member_preferences"."lifecycle_emails" = ("prepkit_member_preferences"."lifecycle_consent_at" is not null) and "prepkit_member_preferences"."drill_daily_cap" between 1 and 10);