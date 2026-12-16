CREATE TABLE "prepkit_member_roles" (
	"user_id" uuid PRIMARY KEY NOT NULL,
	"role" text DEFAULT 'user' NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "prepkit_member_roles_role_check" CHECK ("prepkit_member_roles"."role" in ('user','moderator','admin'))
);
--> statement-breakpoint
CREATE TABLE "prepkit_entitlements" (
	"user_id" uuid PRIMARY KEY NOT NULL,
	"tier" text DEFAULT 'free' NOT NULL,
	"status" text NOT NULL,
	"source" text NOT NULL,
	"current_period_end" timestamp with time zone,
	"cancel_at_period_end" boolean DEFAULT false NOT NULL,
	"polar_customer_id" text,
	"polar_subscription_id" text,
	"product_id" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "prepkit_entitlements_tier_check" CHECK ("prepkit_entitlements"."tier" in ('free','pro','lifetime')),
	CONSTRAINT "prepkit_entitlements_status_check" CHECK ("prepkit_entitlements"."status" in ('active','past_due','canceled','revoked','refunded','incomplete','unpaid')),
	CONSTRAINT "prepkit_entitlements_source_check" CHECK ("prepkit_entitlements"."source" in ('polar_subscription','polar_order','manual_grant')),
	CONSTRAINT "prepkit_entitlements_tier_source_check" CHECK (("prepkit_entitlements"."tier" <> 'pro' or "prepkit_entitlements"."source" in ('polar_subscription','manual_grant')) and ("prepkit_entitlements"."tier" <> 'lifetime' or "prepkit_entitlements"."source" in ('polar_order','manual_grant')))
);
--> statement-breakpoint
CREATE TABLE "prepkit_role_audit_events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"target_user_id" uuid NOT NULL,
	"actor_user_id" uuid NOT NULL,
	"actor_kind" text NOT NULL,
	"from_role" text NOT NULL,
	"to_role" text NOT NULL,
	"reason" text NOT NULL,
	"idempotency_key" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "prepkit_role_audit_events_actor_kind_check" CHECK ("prepkit_role_audit_events"."actor_kind" in ('admin','superadmin_break_glass')),
	CONSTRAINT "prepkit_role_audit_events_roles_check" CHECK ("prepkit_role_audit_events"."from_role" in ('user','moderator','admin') and "prepkit_role_audit_events"."to_role" in ('user','moderator','admin'))
);
--> statement-breakpoint
ALTER TABLE "prepkit_member_roles" ADD CONSTRAINT "prepkit_member_roles_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "prepkit_entitlements" ADD CONSTRAINT "prepkit_entitlements_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "prepkit_entitlements_polar_customer_idx" ON "prepkit_entitlements" USING btree ("polar_customer_id");--> statement-breakpoint
CREATE UNIQUE INDEX "prepkit_entitlements_polar_subscription_uniq" ON "prepkit_entitlements" USING btree ("polar_subscription_id");--> statement-breakpoint
CREATE UNIQUE INDEX "prepkit_role_audit_events_idem_uniq" ON "prepkit_role_audit_events" USING btree ("actor_user_id","idempotency_key");--> statement-breakpoint
CREATE INDEX "prepkit_role_audit_events_target_idx" ON "prepkit_role_audit_events" USING btree ("target_user_id");--> statement-breakpoint
CREATE FUNCTION prepkit_reject_role_audit_mutation() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'prepkit_role_audit_events is append-only';
END;
$$;
--> statement-breakpoint
CREATE TRIGGER prepkit_role_audit_events_append_only
BEFORE UPDATE OR DELETE ON prepkit_role_audit_events
FOR EACH ROW EXECUTE FUNCTION prepkit_reject_role_audit_mutation();
