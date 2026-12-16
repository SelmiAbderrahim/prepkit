CREATE TABLE "prepkit_admin_audit_events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"actor_user_id" uuid NOT NULL,
	"target_user_id" uuid,
	"action" text NOT NULL,
	"request_id" text NOT NULL,
	"reason" text,
	"payload" jsonb NOT NULL,
	"created_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "prepkit_admin_audit_action_check" CHECK ("prepkit_admin_audit_events"."action" in ('orders_exported','sessions_revoked','member_suspended','member_unsuspended','member_deleted')),
	CONSTRAINT "prepkit_admin_audit_request_check" CHECK (length("prepkit_admin_audit_events"."request_id") between 8 and 120),
	CONSTRAINT "prepkit_admin_audit_reason_check" CHECK ("prepkit_admin_audit_events"."reason" is null or length("prepkit_admin_audit_events"."reason") between 3 and 500)
);
--> statement-breakpoint
CREATE TABLE "prepkit_member_suspensions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"suspended_by" uuid NOT NULL,
	"reason" text NOT NULL,
	"suspended_at" timestamp with time zone DEFAULT now() NOT NULL,
	"lifted_at" timestamp with time zone,
	"lifted_by" uuid,
	"lift_reason" text,
	CONSTRAINT "prepkit_member_suspensions_reason_check" CHECK (length("prepkit_member_suspensions"."reason") between 3 and 500 and ("prepkit_member_suspensions"."lift_reason" is null or length("prepkit_member_suspensions"."lift_reason") between 3 and 500)),
	CONSTRAINT "prepkit_member_suspensions_lift_check" CHECK (("prepkit_member_suspensions"."lifted_at" is null) = ("prepkit_member_suspensions"."lifted_by" is null) and ("prepkit_member_suspensions"."lifted_at" is null) = ("prepkit_member_suspensions"."lift_reason" is null))
);
--> statement-breakpoint
CREATE UNIQUE INDEX "prepkit_admin_audit_request_uniq" ON "prepkit_admin_audit_events" USING btree ("actor_user_id","action","request_id");--> statement-breakpoint
CREATE INDEX "prepkit_admin_audit_target_idx" ON "prepkit_admin_audit_events" USING btree ("target_user_id","created_at");--> statement-breakpoint
CREATE INDEX "prepkit_admin_audit_created_idx" ON "prepkit_admin_audit_events" USING btree ("created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "prepkit_member_suspensions_active_uniq" ON "prepkit_member_suspensions" USING btree ("user_id") WHERE "prepkit_member_suspensions"."lifted_at" is null;--> statement-breakpoint
CREATE INDEX "prepkit_member_suspensions_user_idx" ON "prepkit_member_suspensions" USING btree ("user_id","suspended_at");--> statement-breakpoint
CREATE INDEX "prepkit_users_email_lower_prefix_idx" ON "users" USING btree (lower("email") text_pattern_ops);--> statement-breakpoint
CREATE FUNCTION prepkit_reject_admin_audit_mutation() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'prepkit_admin_audit_events is append-only';
END;
$$;
--> statement-breakpoint
CREATE TRIGGER prepkit_admin_audit_events_append_only
  BEFORE UPDATE OR DELETE ON "prepkit_admin_audit_events"
  FOR EACH ROW EXECUTE FUNCTION prepkit_reject_admin_audit_mutation();
