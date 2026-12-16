CREATE TABLE "prepkit_scenario_attempts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"scenario_id" uuid NOT NULL,
	"session_id" uuid NOT NULL,
	"request_id" uuid NOT NULL,
	"findings" jsonb,
	"findings_at" timestamp (3) with time zone,
	"report" jsonb,
	"graded_at" timestamp (3) with time zone,
	"created_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "prepkit_scenario_attempts_shape_check" CHECK (("prepkit_scenario_attempts"."findings" is null) = ("prepkit_scenario_attempts"."findings_at" is null) and ("prepkit_scenario_attempts"."report" is null) = ("prepkit_scenario_attempts"."graded_at" is null))
);
--> statement-breakpoint
CREATE TABLE "prepkit_scenarios" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"slug" text NOT NULL,
	"mode" text NOT NULL,
	"language" text NOT NULL,
	"difficulty" text NOT NULL,
	"starter" boolean DEFAULT false NOT NULL,
	"copies" jsonb NOT NULL,
	"code" text NOT NULL,
	"answer_key" jsonb NOT NULL,
	"script" jsonb,
	"status" text NOT NULL,
	"verification" text NOT NULL,
	"license" text NOT NULL,
	"content_hash" text NOT NULL,
	"reviewed_at" timestamp with time zone NOT NULL,
	"created_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "prepkit_scenarios_slug_unique" UNIQUE("slug"),
	CONSTRAINT "prepkit_scenarios_shape_check" CHECK ("prepkit_scenarios"."mode" in ('review','direct_verify') and "prepkit_scenarios"."status" in ('draft','approved','retired') and "prepkit_scenarios"."difficulty" in ('easy','medium','hard') and "prepkit_scenarios"."verification" in ('machine-verified','not-machine-verified') and "prepkit_scenarios"."license" = 'prepkit-original' and "prepkit_scenarios"."content_hash" ~ '^[a-f0-9]{64}$' and length("prepkit_scenarios"."code") between 1 and 6000 and (("prepkit_scenarios"."mode" = 'direct_verify') = ("prepkit_scenarios"."script" is not null)))
);
--> statement-breakpoint
ALTER TABLE "prepkit_scenario_attempts" ADD CONSTRAINT "prepkit_scenario_attempts_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "prepkit_scenario_attempts" ADD CONSTRAINT "prepkit_scenario_attempts_scenario_id_prepkit_scenarios_id_fk" FOREIGN KEY ("scenario_id") REFERENCES "public"."prepkit_scenarios"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "prepkit_scenario_attempts" ADD CONSTRAINT "prepkit_scenario_attempts_session_id_prepkit_interview_sessions_id_fk" FOREIGN KEY ("session_id") REFERENCES "public"."prepkit_interview_sessions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "prepkit_scenario_attempts_session_uniq" ON "prepkit_scenario_attempts" USING btree ("session_id");--> statement-breakpoint
CREATE UNIQUE INDEX "prepkit_scenario_attempts_request_uniq" ON "prepkit_scenario_attempts" USING btree ("user_id","request_id");--> statement-breakpoint
CREATE INDEX "prepkit_scenario_attempts_member_idx" ON "prepkit_scenario_attempts" USING btree ("user_id","created_at");--> statement-breakpoint
CREATE INDEX "prepkit_scenarios_status_idx" ON "prepkit_scenarios" USING btree ("status","mode");