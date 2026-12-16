CREATE TABLE "prepkit_flashcard_progress" (
	"user_id" uuid NOT NULL,
	"question_id" uuid NOT NULL,
	"status" text NOT NULL,
	"review_count" integer DEFAULT 1 NOT NULL,
	"last_request_id" text,
	"version" integer DEFAULT 1 NOT NULL,
	"updated_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "prepkit_flashcard_progress_user_id_question_id_pk" PRIMARY KEY("user_id","question_id"),
	CONSTRAINT "prepkit_flashcard_progress_status_check" CHECK ("prepkit_flashcard_progress"."status" in ('known','review')),
	CONSTRAINT "prepkit_flashcard_progress_counts_check" CHECK ("prepkit_flashcard_progress"."review_count" >= 0 and "prepkit_flashcard_progress"."version" > 0 and ("prepkit_flashcard_progress"."last_request_id" is null or length("prepkit_flashcard_progress"."last_request_id") between 8 and 120))
);
--> statement-breakpoint
ALTER TABLE "prepkit_member_retention_audit_events" DROP CONSTRAINT "prepkit_member_retention_audit_type_check";--> statement-breakpoint
ALTER TABLE "prepkit_roadmap_nodes" ADD COLUMN "starter" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "prepkit_flashcard_progress" ADD CONSTRAINT "prepkit_flashcard_progress_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "prepkit_flashcard_progress" ADD CONSTRAINT "prepkit_flashcard_progress_question_id_prepkit_original_questions_id_fk" FOREIGN KEY ("question_id") REFERENCES "public"."prepkit_original_questions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "prepkit_flashcard_progress_user_idx" ON "prepkit_flashcard_progress" USING btree ("user_id","updated_at");--> statement-breakpoint
ALTER TABLE "prepkit_member_retention_audit_events" ADD CONSTRAINT "prepkit_member_retention_audit_type_check" CHECK ("prepkit_member_retention_audit_events"."event_type" in ('guest_merge','limit_hit','flashcard_merge'));