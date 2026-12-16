CREATE TABLE "prepkit_account_audit_events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"event_type" text NOT NULL,
	"request_id" text NOT NULL,
	"payload" jsonb NOT NULL,
	"created_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "prepkit_account_audit_type_check" CHECK ("prepkit_account_audit_events"."event_type" in ('profile_updated','preferences_updated','data_exported','account_deleted')),
	CONSTRAINT "prepkit_account_audit_request_check" CHECK (length("prepkit_account_audit_events"."request_id") between 8 and 120)
);
--> statement-breakpoint
CREATE TABLE "prepkit_member_preferences" (
	"user_id" uuid PRIMARY KEY NOT NULL,
	"locale" text,
	"newsletter_opt_in" boolean DEFAULT false NOT NULL,
	"newsletter_consent_at" timestamp (3) with time zone,
	"submission_emails" boolean DEFAULT true NOT NULL,
	"updated_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "prepkit_member_preferences_locale_check" CHECK ("prepkit_member_preferences"."locale" is null or "prepkit_member_preferences"."locale" in ('en','es','fr','de','ar','ru','zh','ja')),
	CONSTRAINT "prepkit_member_preferences_consent_check" CHECK ("prepkit_member_preferences"."newsletter_opt_in" = ("prepkit_member_preferences"."newsletter_consent_at" is not null))
);
--> statement-breakpoint
ALTER TABLE "prepkit_submissions" DROP CONSTRAINT "prepkit_submissions_identity_check";--> statement-breakpoint
ALTER TABLE "prepkit_submissions" DROP CONSTRAINT "prepkit_submissions_guest_pending_check";--> statement-breakpoint
ALTER TABLE "prepkit_submissions" ADD COLUMN "submitter_deleted_at" timestamp (3) with time zone;--> statement-breakpoint
ALTER TABLE "prepkit_member_preferences" ADD CONSTRAINT "prepkit_member_preferences_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "prepkit_account_audit_request_uniq" ON "prepkit_account_audit_events" USING btree ("user_id","event_type","request_id");--> statement-breakpoint
CREATE INDEX "prepkit_account_audit_user_idx" ON "prepkit_account_audit_events" USING btree ("user_id","created_at");--> statement-breakpoint
ALTER TABLE "prepkit_submissions" ADD CONSTRAINT "prepkit_submissions_identity_check" CHECK (("prepkit_submissions"."submitter_user_id" is not null or "prepkit_submissions"."submitter_email" is not null or "prepkit_submissions"."submitter_deleted_at" is not null) and ("prepkit_submissions"."submitter_email" is null or "prepkit_submissions"."submitter_email" = lower(trim("prepkit_submissions"."submitter_email"))));--> statement-breakpoint
ALTER TABLE "prepkit_submissions" ADD CONSTRAINT "prepkit_submissions_guest_pending_check" CHECK ("prepkit_submissions"."status" = 'draft' or "prepkit_submissions"."submitter_user_id" is not null or "prepkit_submissions"."email_verified_at" is not null or "prepkit_submissions"."submitter_deleted_at" is not null);--> statement-breakpoint
CREATE FUNCTION prepkit_reject_account_audit_mutation() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'prepkit_account_audit_events is append-only';
END;
$$;
--> statement-breakpoint
CREATE TRIGGER prepkit_account_audit_events_append_only
BEFORE UPDATE OR DELETE ON prepkit_account_audit_events
FOR EACH ROW EXECUTE FUNCTION prepkit_reject_account_audit_mutation();
