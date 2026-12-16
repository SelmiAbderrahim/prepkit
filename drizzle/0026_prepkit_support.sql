CREATE TABLE "prepkit_support_deliveries" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"ticket_id" uuid NOT NULL,
	"message_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"email_message_id" text NOT NULL,
	"provider_id" text,
 "state" text DEFAULT 'pending' NOT NULL,
 "lease_until" timestamp with time zone,
 "first_attempt_at" timestamp with time zone,
	"attempts" integer DEFAULT 0 NOT NULL,
	"sent_at" timestamp with time zone,
	"next_attempt_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "prepkit_support_deliveries_email_message_id_unique" UNIQUE("email_message_id")
);
--> statement-breakpoint
CREATE TABLE "prepkit_support_events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"actor_id" text NOT NULL,
	"request_id" text NOT NULL,
	"ticket_id" uuid NOT NULL,
	"action" text NOT NULL,
	"input_hash" text NOT NULL,
	"changes" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "prepkit_support_messages" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"ticket_id" uuid NOT NULL,
	"author_type" text NOT NULL,
	"author_id" uuid,
	"body" text NOT NULL,
	"source" text NOT NULL,
	"email_message_id" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "prepkit_support_messages_email_message_id_unique" UNIQUE("email_message_id"),
	CONSTRAINT "prepkit_support_author_check" CHECK ("prepkit_support_messages"."author_type" in ('member','staff','system')),
	CONSTRAINT "prepkit_support_source_check" CHECK ("prepkit_support_messages"."source" in ('web','email')),
	CONSTRAINT "prepkit_support_body_check" CHECK (length("prepkit_support_messages"."body") between 1 and 5000)
);
--> statement-breakpoint
CREATE TABLE "prepkit_support_receipts" (
	"id" text PRIMARY KEY NOT NULL,
	"email_id" text NOT NULL,
	"processed_at" timestamp with time zone,
 "lease_until" timestamp with time zone,
	"attempts" integer DEFAULT 0 NOT NULL,
	"next_attempt_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "prepkit_support_receipts_email_id_unique" UNIQUE("email_id")
);
--> statement-breakpoint
CREATE TABLE "prepkit_support_tickets" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"public_id" text NOT NULL,
	"user_id" uuid,
	"user_email" text NOT NULL,
	"locale" text DEFAULT 'en' NOT NULL,
	"subject" text NOT NULL,
	"category" text NOT NULL,
	"status" text DEFAULT 'awaiting_staff' NOT NULL,
	"priority" text DEFAULT 'normal' NOT NULL,
	"assigned_staff_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"last_message_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "prepkit_support_tickets_public_id_unique" UNIQUE("public_id"),
	CONSTRAINT "prepkit_support_status_check" CHECK ("prepkit_support_tickets"."status" in ('open','awaiting_staff','awaiting_member','resolved','closed')),
	CONSTRAINT "prepkit_support_category_check" CHECK ("prepkit_support_tickets"."category" in ('account','billing','content_issue','bug','feature_request','other')),
	CONSTRAINT "prepkit_support_priority_check" CHECK ("prepkit_support_tickets"."priority" in ('low','normal','high')),
	CONSTRAINT "prepkit_support_locale_check" CHECK ("prepkit_support_tickets"."locale" in ('en','es','fr','de','ar','ru','zh','ja')),
	CONSTRAINT "prepkit_support_subject_check" CHECK (length("prepkit_support_tickets"."subject") between 5 and 120)
);
--> statement-breakpoint
ALTER TABLE "prepkit_support_deliveries" ADD CONSTRAINT "prepkit_support_deliveries_ticket_id_prepkit_support_tickets_id_fk" FOREIGN KEY ("ticket_id") REFERENCES "public"."prepkit_support_tickets"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "prepkit_support_deliveries" ADD CONSTRAINT "prepkit_support_deliveries_message_id_prepkit_support_messages_id_fk" FOREIGN KEY ("message_id") REFERENCES "public"."prepkit_support_messages"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "prepkit_support_messages" ADD CONSTRAINT "prepkit_support_messages_ticket_id_prepkit_support_tickets_id_fk" FOREIGN KEY ("ticket_id") REFERENCES "public"."prepkit_support_tickets"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "prepkit_support_messages" ADD CONSTRAINT "prepkit_support_messages_author_id_users_id_fk" FOREIGN KEY ("author_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "prepkit_support_tickets" ADD CONSTRAINT "prepkit_support_tickets_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "prepkit_support_tickets" ADD CONSTRAINT "prepkit_support_tickets_assigned_staff_id_users_id_fk" FOREIGN KEY ("assigned_staff_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "prepkit_support_delivery_once_idx" ON "prepkit_support_deliveries" USING btree ("message_id","kind");--> statement-breakpoint
CREATE INDEX "prepkit_support_delivery_pending_idx" ON "prepkit_support_deliveries" USING btree ("sent_at","next_attempt_at");--> statement-breakpoint
CREATE UNIQUE INDEX "prepkit_support_request_once_idx" ON "prepkit_support_events" USING btree ("actor_id","request_id");--> statement-breakpoint
CREATE INDEX "prepkit_support_actor_activity_idx" ON "prepkit_support_events" USING btree ("actor_id","created_at");--> statement-breakpoint
CREATE INDEX "prepkit_support_message_thread_idx" ON "prepkit_support_messages" USING btree ("ticket_id","created_at","id");--> statement-breakpoint
CREATE INDEX "prepkit_support_owner_activity_idx" ON "prepkit_support_tickets" USING btree ("user_id","last_message_at");--> statement-breakpoint
CREATE INDEX "prepkit_support_status_activity_idx" ON "prepkit_support_tickets" USING btree ("status","last_message_at");
--> statement-breakpoint
CREATE FUNCTION prepkit_support_evidence_immutable() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN RAISE EXCEPTION 'support evidence is immutable'; END;
$$;
--> statement-breakpoint
CREATE TRIGGER prepkit_support_evidence_immutable BEFORE UPDATE OR DELETE ON prepkit_support_events
FOR EACH ROW EXECUTE FUNCTION prepkit_support_evidence_immutable();
