ALTER TABLE "prepkit_interview_sessions" ADD COLUMN "question_id" uuid;--> statement-breakpoint
ALTER TABLE "prepkit_interview_sessions" ADD CONSTRAINT "prepkit_interview_sessions_question_id_prepkit_questions_id_fk" FOREIGN KEY ("question_id") REFERENCES "public"."prepkit_questions"("id") ON DELETE set null ON UPDATE no action;
