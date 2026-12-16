ALTER TABLE "prepkit_account_audit_events" DROP CONSTRAINT "prepkit_account_audit_type_check";--> statement-breakpoint
ALTER TABLE "prepkit_account_audit_events" ADD CONSTRAINT "prepkit_account_audit_type_check" CHECK ("prepkit_account_audit_events"."event_type" in ('profile_updated','preferences_updated','data_exported','account_deleted','legacy_data_exported'));--> statement-breakpoint
-- Prompt 48: QuickStub cutover. Additive and non-destructive: no legacy table,
-- column, constraint, or row is dropped, truncated, or rewritten here.
COMMENT ON TABLE "orders" IS 'Legacy QuickStub Polar SKU ledger (retired 2026-09-29, prompt 48). Retained read-only; never read or written by PrepKit billing.';--> statement-breakpoint
COMMENT ON TABLE "entitlements" IS 'Legacy QuickStub credit and subscription grants (retired 2026-09-29, prompt 48). Retained read-only; PrepKit access lives in prepkit_entitlements.';--> statement-breakpoint
COMMENT ON TABLE "subscriptions" IS 'Legacy QuickStub Polar subscriptions (retired 2026-09-29, prompt 48). Retained read-only; PrepKit uses prepkit_subscriptions.';--> statement-breakpoint
COMMENT ON TABLE "webhook_events" IS 'Legacy QuickStub webhook ledger (retired 2026-09-29, prompt 48). The legacy endpoint now archives without writing; PrepKit uses prepkit_webhook_events.';--> statement-breakpoint
COMMENT ON TABLE "documents" IS 'Legacy QuickStub paystub documents (retired 2026-09-29, prompt 48). Retained for owner export only.';--> statement-breakpoint
COMMENT ON TABLE "document_lines" IS 'Legacy QuickStub paystub line items (retired 2026-09-29, prompt 48). Retained for owner export only.';--> statement-breakpoint
COMMENT ON TABLE "payer_profiles" IS 'Legacy QuickStub saved payers (retired 2026-09-29, prompt 48). Retained for owner export only.';--> statement-breakpoint
COMMENT ON TABLE "payee_profiles" IS 'Legacy QuickStub saved payees (retired 2026-09-29, prompt 48). Retained for owner export only.';--> statement-breakpoint
COMMENT ON TABLE "pay_history" IS 'Legacy QuickStub year-to-date totals (retired 2026-09-29, prompt 48). Retained for owner export only.';--> statement-breakpoint
COMMENT ON TABLE "templates" IS 'Legacy QuickStub paystub templates (retired 2026-09-29, prompt 48). Retained read-only.';--> statement-breakpoint
COMMENT ON TABLE "guest_stubs" IS 'Legacy QuickStub guest checkout staging (retired 2026-09-29, prompt 48). Retained read-only.';--> statement-breakpoint
COMMENT ON TABLE "claim_tokens" IS 'Legacy QuickStub purchase-claim tokens (retired 2026-09-29, prompt 48). No new tokens are issued.';--> statement-breakpoint
-- Every foreign key or view that links a legacy QuickStub table with a PrepKit
-- table, in the current schema. Must always return zero rows; the migration
-- below, scripts/migrate.mjs, and scripts/check-legacy-isolation.mjs call it.
CREATE FUNCTION prepkit_legacy_isolation_violations()
RETURNS TABLE (kind text, detail text)
LANGUAGE sql STABLE AS $$
  WITH legacy(name) AS (
    VALUES ('orders'), ('entitlements'), ('subscriptions'), ('webhook_events'),
           ('documents'), ('document_lines'), ('payer_profiles'),
           ('payee_profiles'), ('pay_history'), ('templates'),
           ('guest_stubs'), ('claim_tokens')
  ),
  rels AS (
    SELECT c.oid, c.relname,
           c.relname IN (SELECT name FROM legacy) AS is_legacy,
           c.relname LIKE 'prepkit\_%' AS is_prepkit
    FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = current_schema()
  )
  SELECT 'foreign_key', con.conname || ': ' || src.relname || ' -> ' || dst.relname
  FROM pg_constraint con
  JOIN rels src ON src.oid = con.conrelid
  JOIN rels dst ON dst.oid = con.confrelid
  WHERE con.contype = 'f'
    AND ((src.is_legacy AND dst.is_prepkit) OR (src.is_prepkit AND dst.is_legacy))
  UNION ALL
  SELECT 'view', u.view_name
  FROM information_schema.view_table_usage u
  WHERE u.view_schema = current_schema()
  GROUP BY u.view_name
  HAVING bool_or(u.table_name IN (SELECT name FROM legacy))
     AND bool_or(u.table_name LIKE 'prepkit\_%')
$$;--> statement-breakpoint
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM prepkit_legacy_isolation_violations()) THEN
    RAISE EXCEPTION 'legacy QuickStub and PrepKit tables must not be linked';
  END IF;
END;
$$;--> statement-breakpoint
-- A Polar order or subscription belongs to exactly one ledger. A legacy SKU
-- purchase can never be projected into PrepKit access, and a PrepKit purchase
-- can never be written into the retired QuickStub ledger.
CREATE FUNCTION prepkit_reject_legacy_polar_ids() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_TABLE_NAME = 'prepkit_orders' THEN
    IF EXISTS (SELECT 1 FROM orders WHERE polar_order_id = NEW.polar_order_id) THEN
      RAISE EXCEPTION 'Polar order % belongs to the legacy QuickStub ledger', NEW.polar_order_id;
    END IF;
  END IF;
  IF NEW.polar_subscription_id IS NOT NULL THEN
    IF EXISTS (
      SELECT 1 FROM subscriptions WHERE polar_subscription_id = NEW.polar_subscription_id
    ) THEN
      RAISE EXCEPTION 'Polar subscription % belongs to the legacy QuickStub ledger', NEW.polar_subscription_id;
    END IF;
  END IF;
  RETURN NEW;
END;
$$;--> statement-breakpoint
CREATE TRIGGER prepkit_orders_not_legacy
BEFORE INSERT OR UPDATE OF polar_order_id, polar_subscription_id ON prepkit_orders
FOR EACH ROW EXECUTE FUNCTION prepkit_reject_legacy_polar_ids();--> statement-breakpoint
CREATE TRIGGER prepkit_subscriptions_not_legacy
BEFORE INSERT OR UPDATE OF polar_subscription_id ON prepkit_subscriptions
FOR EACH ROW EXECUTE FUNCTION prepkit_reject_legacy_polar_ids();--> statement-breakpoint
CREATE TRIGGER prepkit_entitlements_not_legacy
BEFORE INSERT OR UPDATE OF polar_subscription_id ON prepkit_entitlements
FOR EACH ROW EXECUTE FUNCTION prepkit_reject_legacy_polar_ids();--> statement-breakpoint
CREATE FUNCTION prepkit_reject_prepkit_polar_ids() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_TABLE_NAME = 'orders' THEN
    IF NEW.polar_order_id IS NOT NULL THEN
      IF EXISTS (
        SELECT 1 FROM prepkit_orders WHERE polar_order_id = NEW.polar_order_id
      ) THEN
        RAISE EXCEPTION 'Polar order % belongs to the PrepKit ledger', NEW.polar_order_id;
      END IF;
    END IF;
  ELSE
    IF EXISTS (
      SELECT 1 FROM prepkit_subscriptions WHERE polar_subscription_id = NEW.polar_subscription_id
      UNION ALL
      SELECT 1 FROM prepkit_entitlements WHERE polar_subscription_id = NEW.polar_subscription_id
    ) THEN
      RAISE EXCEPTION 'Polar subscription % belongs to the PrepKit ledger', NEW.polar_subscription_id;
    END IF;
  END IF;
  RETURN NEW;
END;
$$;--> statement-breakpoint
CREATE TRIGGER legacy_orders_not_prepkit
BEFORE INSERT OR UPDATE OF polar_order_id ON orders
FOR EACH ROW EXECUTE FUNCTION prepkit_reject_prepkit_polar_ids();--> statement-breakpoint
CREATE TRIGGER legacy_subscriptions_not_prepkit
BEFORE INSERT OR UPDATE OF polar_subscription_id ON subscriptions
FOR EACH ROW EXECUTE FUNCTION prepkit_reject_prepkit_polar_ids();
