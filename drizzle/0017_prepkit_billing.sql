CREATE TABLE "prepkit_orders" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"polar_order_id" text NOT NULL,
	"polar_customer_id" text NOT NULL,
	"polar_subscription_id" text,
	"polar_checkout_id" text,
	"product_id" text NOT NULL,
	"plan" text NOT NULL,
	"status" text NOT NULL,
	"billing_reason" text NOT NULL,
	"total_amount" integer NOT NULL,
	"refunded_amount" integer DEFAULT 0 NOT NULL,
	"currency" text NOT NULL,
	"observed_via" text NOT NULL,
	"observed_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "prepkit_orders_status_check" CHECK ("prepkit_orders"."status" in ('paid','refunded','partially_refunded','void')),
	CONSTRAINT "prepkit_orders_plan_check" CHECK ("prepkit_orders"."plan" in ('monthly','lifetime')),
	CONSTRAINT "prepkit_orders_amount_check" CHECK ("prepkit_orders"."total_amount" >= 0 and "prepkit_orders"."refunded_amount" >= 0)
);
--> statement-breakpoint
CREATE TABLE "prepkit_subscriptions" (
	"user_id" uuid PRIMARY KEY NOT NULL,
	"polar_customer_id" text,
	"polar_subscription_id" text,
	"status" text NOT NULL,
	"plan" text,
	"product_id" text,
	"current_period_end" timestamp with time zone,
	"lifetime" boolean DEFAULT false NOT NULL,
	"cancel_at_period_end" boolean DEFAULT false NOT NULL,
	"last_reconciled_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "prepkit_subscriptions_status_check" CHECK ("prepkit_subscriptions"."status" in ('active','past_due','canceled','revoked','refunded','incomplete','unpaid','none')),
	CONSTRAINT "prepkit_subscriptions_plan_check" CHECK ("prepkit_subscriptions"."plan" is null or "prepkit_subscriptions"."plan" in ('monthly','lifetime')),
	CONSTRAINT "prepkit_subscriptions_lifetime_plan_check" CHECK ("prepkit_subscriptions"."lifetime" = ("prepkit_subscriptions"."plan" is not distinct from 'lifetime'))
);
--> statement-breakpoint
CREATE TABLE "prepkit_webhook_events" (
	"event_id" text PRIMARY KEY NOT NULL,
	"type" text NOT NULL,
	"status" text NOT NULL,
	"user_id" uuid,
	"polar_customer_id" text,
	"signature_sha256" text NOT NULL,
	"summary" jsonb NOT NULL,
	"event_timestamp" timestamp with time zone,
	"attempts" integer DEFAULT 1 NOT NULL,
	"last_error" text,
	"received_at" timestamp with time zone DEFAULT now() NOT NULL,
	"processed_at" timestamp with time zone,
	CONSTRAINT "prepkit_webhook_events_status_check" CHECK ("prepkit_webhook_events"."status" in ('received','processed','ignored','failed'))
);
--> statement-breakpoint
ALTER TABLE "prepkit_subscriptions" ADD CONSTRAINT "prepkit_subscriptions_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "prepkit_orders_order_status_uniq" ON "prepkit_orders" USING btree ("polar_order_id","status");--> statement-breakpoint
CREATE INDEX "prepkit_orders_user_idx" ON "prepkit_orders" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "prepkit_subscriptions_polar_customer_idx" ON "prepkit_subscriptions" USING btree ("polar_customer_id");--> statement-breakpoint
CREATE INDEX "prepkit_subscriptions_polar_subscription_idx" ON "prepkit_subscriptions" USING btree ("polar_subscription_id");--> statement-breakpoint
CREATE INDEX "prepkit_webhook_events_user_idx" ON "prepkit_webhook_events" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "prepkit_webhook_events_received_idx" ON "prepkit_webhook_events" USING btree ("received_at");--> statement-breakpoint
CREATE FUNCTION prepkit_reject_order_mutation() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'prepkit_orders is append-only';
END;
$$;
--> statement-breakpoint
CREATE TRIGGER prepkit_orders_append_only
BEFORE UPDATE OR DELETE ON prepkit_orders
FOR EACH ROW EXECUTE FUNCTION prepkit_reject_order_mutation();
