-- Prompt 62 P0-1: record which Polar environment every PrepKit billing row
-- came from. Until this migration POLAR_SERVER defaulted to `sandbox` and no
-- deployment had a production Polar organization, so existing Polar-sourced
-- rows are backfilled as `sandbox`. Manual grants carry no environment.
-- The temporary defaults only backfill existing rows: application writes
-- must name the environment explicitly.
ALTER TABLE "prepkit_entitlements" ADD COLUMN "polar_environment" text;--> statement-breakpoint
UPDATE "prepkit_entitlements" SET "polar_environment" = 'sandbox' WHERE "source" <> 'manual_grant';--> statement-breakpoint
ALTER TABLE "prepkit_orders" ADD COLUMN "polar_environment" text NOT NULL DEFAULT 'sandbox';--> statement-breakpoint
ALTER TABLE "prepkit_orders" ALTER COLUMN "polar_environment" DROP DEFAULT;--> statement-breakpoint
ALTER TABLE "prepkit_subscriptions" ADD COLUMN "polar_environment" text NOT NULL DEFAULT 'sandbox';--> statement-breakpoint
ALTER TABLE "prepkit_subscriptions" ALTER COLUMN "polar_environment" DROP DEFAULT;--> statement-breakpoint
ALTER TABLE "prepkit_webhook_events" ADD COLUMN "polar_environment" text NOT NULL DEFAULT 'sandbox';--> statement-breakpoint
ALTER TABLE "prepkit_webhook_events" ALTER COLUMN "polar_environment" DROP DEFAULT;--> statement-breakpoint
ALTER TABLE "prepkit_entitlements" ADD CONSTRAINT "prepkit_entitlements_polar_environment_check" CHECK (("prepkit_entitlements"."source" = 'manual_grant' and "prepkit_entitlements"."polar_environment" is null) or ("prepkit_entitlements"."source" <> 'manual_grant' and "prepkit_entitlements"."polar_environment" is not null and "prepkit_entitlements"."polar_environment" in ('sandbox','production')));--> statement-breakpoint
ALTER TABLE "prepkit_orders" ADD CONSTRAINT "prepkit_orders_polar_environment_check" CHECK ("prepkit_orders"."polar_environment" in ('sandbox','production'));--> statement-breakpoint
ALTER TABLE "prepkit_subscriptions" ADD CONSTRAINT "prepkit_subscriptions_polar_environment_check" CHECK ("prepkit_subscriptions"."polar_environment" in ('sandbox','production'));--> statement-breakpoint
ALTER TABLE "prepkit_webhook_events" ADD CONSTRAINT "prepkit_webhook_events_polar_environment_check" CHECK ("prepkit_webhook_events"."polar_environment" in ('sandbox','production'));
