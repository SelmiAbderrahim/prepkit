CREATE TABLE "prepkit_roadmap_node_practice" (
	"node_id" uuid NOT NULL,
	"question_id" uuid NOT NULL,
	"position" smallint NOT NULL,
	CONSTRAINT "prepkit_roadmap_node_practice_node_id_question_id_pk" PRIMARY KEY("node_id","question_id"),
	CONSTRAINT "prepkit_roadmap_node_practice_position_check" CHECK ("prepkit_roadmap_node_practice"."position" between 0 and 2)
);
--> statement-breakpoint
ALTER TABLE "prepkit_roadmap_node_practice" ADD CONSTRAINT "prepkit_roadmap_node_practice_node_id_prepkit_roadmap_nodes_id_fk" FOREIGN KEY ("node_id") REFERENCES "public"."prepkit_roadmap_nodes"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "prepkit_roadmap_node_practice" ADD CONSTRAINT "prepkit_roadmap_node_practice_question_id_prepkit_original_questions_id_fk" FOREIGN KEY ("question_id") REFERENCES "public"."prepkit_original_questions"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "prepkit_roadmap_node_practice_position_uniq" ON "prepkit_roadmap_node_practice" USING btree ("node_id","position");--> statement-breakpoint
CREATE INDEX "prepkit_roadmap_node_practice_question_idx" ON "prepkit_roadmap_node_practice" USING btree ("question_id");