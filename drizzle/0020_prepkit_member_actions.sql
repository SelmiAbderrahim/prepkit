CREATE TABLE "prepkit_item_reports" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"target_type" text NOT NULL,
	"target_id" uuid NOT NULL,
	"reason" text NOT NULL,
	"details" text NOT NULL,
	"locale" text NOT NULL,
	"status" text DEFAULT 'open' NOT NULL,
	"request_id" text NOT NULL,
	"created_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "prepkit_item_reports_target_type_check" CHECK ("prepkit_item_reports"."target_type" in ('listing','company','question','roadmap')),
	CONSTRAINT "prepkit_item_reports_reason_check" CHECK ("prepkit_item_reports"."reason" in ('broken_link','incorrect','attribution','outdated_policy','other')),
	CONSTRAINT "prepkit_item_reports_status_check" CHECK ("prepkit_item_reports"."status" in ('open','resolved','dismissed')),
	CONSTRAINT "prepkit_item_reports_text_check" CHECK (length(trim("prepkit_item_reports"."details")) between 1 and 1000 and length("prepkit_item_reports"."request_id") between 8 and 120)
);
--> statement-breakpoint
CREATE TABLE "prepkit_listing_upvotes" (
	"user_id" uuid NOT NULL,
	"listing_id" uuid NOT NULL,
	"created_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "prepkit_listing_upvotes_user_id_listing_id_pk" PRIMARY KEY("user_id","listing_id")
);
--> statement-breakpoint
ALTER TABLE "prepkit_item_reports" ADD CONSTRAINT "prepkit_item_reports_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "prepkit_listing_upvotes" ADD CONSTRAINT "prepkit_listing_upvotes_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "prepkit_listing_upvotes" ADD CONSTRAINT "prepkit_listing_upvotes_listing_id_prepkit_listings_id_fk" FOREIGN KEY ("listing_id") REFERENCES "public"."prepkit_listings"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "prepkit_item_reports_request_idx" ON "prepkit_item_reports" USING btree ("user_id","request_id");--> statement-breakpoint
CREATE INDEX "prepkit_item_reports_queue_idx" ON "prepkit_item_reports" USING btree ("status","created_at");--> statement-breakpoint
CREATE INDEX "prepkit_item_reports_target_idx" ON "prepkit_item_reports" USING btree ("target_type","target_id");--> statement-breakpoint
CREATE INDEX "prepkit_listing_upvotes_listing_idx" ON "prepkit_listing_upvotes" USING btree ("listing_id");