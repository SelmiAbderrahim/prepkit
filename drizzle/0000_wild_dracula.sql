CREATE TABLE "accounts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"account_id" text NOT NULL,
	"provider_id" text NOT NULL,
	"access_token" text,
	"refresh_token" text,
	"id_token" text,
	"access_token_expires_at" timestamp with time zone,
	"refresh_token_expires_at" timestamp with time zone,
	"scope" text,
	"password" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE "claim_tokens" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"token_hash" text NOT NULL,
	"email" text NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"consumed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE "document_lines" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"document_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"label" text NOT NULL,
	"rate_cents" bigint,
	"hours" numeric(10, 2),
	"amount_cents" bigint NOT NULL,
	"ytd_amount_cents" bigint,
	"sort_order" integer DEFAULT 0 NOT NULL
);

CREATE TABLE "documents" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"payer_profile_id" uuid NOT NULL,
	"payee_profile_id" uuid NOT NULL,
	"template_id" uuid NOT NULL,
	"jurisdiction" text NOT NULL,
	"pay_period_type" text NOT NULL,
	"period_start" timestamp with time zone NOT NULL,
	"period_end" timestamp with time zone NOT NULL,
	"pay_date" timestamp with time zone NOT NULL,
	"currency" text NOT NULL,
	"status" text DEFAULT 'preview' NOT NULL,
	"watermarked" boolean DEFAULT true NOT NULL,
	"label" text,
	"pdf_storage_key" text,
	"pdf_rendered_at" timestamp with time zone,
	"order_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE "entitlements" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"order_id" uuid,
	"type" text NOT NULL,
	"credits_remaining" integer,
	"renders_used" integer DEFAULT 0 NOT NULL,
	"period_start" timestamp with time zone,
	"period_end" timestamp with time zone
);

CREATE TABLE "guest_stubs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"token" text NOT NULL,
	"product_type" text NOT NULL,
	"model" jsonb NOT NULL,
	"attested_at" text,
	"locale" text DEFAULT 'en' NOT NULL,
	"email" text,
	"status" text DEFAULT 'pending' NOT NULL,
	"pdf_storage_key" text,
	"order_id" uuid,
	"user_id" uuid,
	"document_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"expires_at" timestamp with time zone,
	CONSTRAINT "guest_stubs_token_unique" UNIQUE("token")
);

CREATE TABLE "orders" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"polar_checkout_id" text NOT NULL,
	"dedup_key" text,
	"polar_checkout_url" text,
	"polar_order_id" text,
	"amount_cents" bigint NOT NULL,
	"currency" text NOT NULL,
	"status" text NOT NULL,
	"product_type" text NOT NULL,
	"quantity" integer DEFAULT 1 NOT NULL,
	"locale" text DEFAULT 'en' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE "pay_history" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"payee_profile_id" uuid NOT NULL,
	"year" integer NOT NULL,
	"gross_cents" bigint DEFAULT 0 NOT NULL,
	"net_cents" bigint DEFAULT 0 NOT NULL,
	"federal_tax_cents" bigint DEFAULT 0 NOT NULL,
	"state_tax_cents" bigint DEFAULT 0 NOT NULL,
	"social_security_cents" bigint DEFAULT 0 NOT NULL,
	"medicare_cents" bigint DEFAULT 0 NOT NULL,
	"other_tax_cents" bigint DEFAULT 0 NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE "payee_profiles" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"name" text NOT NULL,
	"address" text,
	"ssn_last4_encrypted" text,
	"employee_id" text,
	"classification" text NOT NULL,
	"country" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE "payer_profiles" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"type" text NOT NULL,
	"legal_name" text NOT NULL,
	"address" text,
	"ein_encrypted" text,
	"abn_encrypted" text,
	"logo_url" text,
	"country" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE "sessions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"token" text NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"ip_address" text,
	"user_agent" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "sessions_token_unique" UNIQUE("token")
);

CREATE TABLE "subscriptions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"polar_subscription_id" text NOT NULL,
	"status" text NOT NULL,
	"current_period_end" timestamp with time zone,
	"plan" text NOT NULL
);

CREATE TABLE "templates" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"key" text NOT NULL,
	"name" text NOT NULL,
	"jurisdiction" text NOT NULL,
	"type" text NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"schema_json" jsonb NOT NULL,
	CONSTRAINT "templates_key_unique" UNIQUE("key")
);

CREATE TABLE "users" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text,
	"email" text NOT NULL,
	"email_verified" boolean DEFAULT false NOT NULL,
	"image" text,
	"role" text DEFAULT 'user' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "users_email_unique" UNIQUE("email")
);

CREATE TABLE "verifications" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"identifier" text NOT NULL,
	"value" text NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE "webhook_events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"provider_event_id" text NOT NULL,
	"type" text NOT NULL,
	"payload" jsonb NOT NULL,
	"processed_at" timestamp with time zone DEFAULT now() NOT NULL
);

ALTER TABLE "accounts" ADD CONSTRAINT "accounts_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;
ALTER TABLE "document_lines" ADD CONSTRAINT "document_lines_document_id_documents_id_fk" FOREIGN KEY ("document_id") REFERENCES "public"."documents"("id") ON DELETE cascade ON UPDATE no action;
ALTER TABLE "documents" ADD CONSTRAINT "documents_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;
ALTER TABLE "documents" ADD CONSTRAINT "documents_payer_profile_id_payer_profiles_id_fk" FOREIGN KEY ("payer_profile_id") REFERENCES "public"."payer_profiles"("id") ON DELETE restrict ON UPDATE no action;
ALTER TABLE "documents" ADD CONSTRAINT "documents_payee_profile_id_payee_profiles_id_fk" FOREIGN KEY ("payee_profile_id") REFERENCES "public"."payee_profiles"("id") ON DELETE restrict ON UPDATE no action;
ALTER TABLE "documents" ADD CONSTRAINT "documents_template_id_templates_id_fk" FOREIGN KEY ("template_id") REFERENCES "public"."templates"("id") ON DELETE restrict ON UPDATE no action;
ALTER TABLE "documents" ADD CONSTRAINT "documents_order_id_orders_id_fk" FOREIGN KEY ("order_id") REFERENCES "public"."orders"("id") ON DELETE set null ON UPDATE no action;
ALTER TABLE "entitlements" ADD CONSTRAINT "entitlements_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;
ALTER TABLE "entitlements" ADD CONSTRAINT "entitlements_order_id_orders_id_fk" FOREIGN KEY ("order_id") REFERENCES "public"."orders"("id") ON DELETE set null ON UPDATE no action;
ALTER TABLE "guest_stubs" ADD CONSTRAINT "guest_stubs_order_id_orders_id_fk" FOREIGN KEY ("order_id") REFERENCES "public"."orders"("id") ON DELETE set null ON UPDATE no action;
ALTER TABLE "guest_stubs" ADD CONSTRAINT "guest_stubs_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;
ALTER TABLE "guest_stubs" ADD CONSTRAINT "guest_stubs_document_id_documents_id_fk" FOREIGN KEY ("document_id") REFERENCES "public"."documents"("id") ON DELETE set null ON UPDATE no action;
ALTER TABLE "orders" ADD CONSTRAINT "orders_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;
ALTER TABLE "pay_history" ADD CONSTRAINT "pay_history_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;
ALTER TABLE "pay_history" ADD CONSTRAINT "pay_history_payee_profile_id_payee_profiles_id_fk" FOREIGN KEY ("payee_profile_id") REFERENCES "public"."payee_profiles"("id") ON DELETE cascade ON UPDATE no action;
ALTER TABLE "payee_profiles" ADD CONSTRAINT "payee_profiles_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;
ALTER TABLE "payer_profiles" ADD CONSTRAINT "payer_profiles_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;
ALTER TABLE "sessions" ADD CONSTRAINT "sessions_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;
ALTER TABLE "subscriptions" ADD CONSTRAINT "subscriptions_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;
CREATE INDEX "accounts_user_id_index" ON "accounts" USING btree ("user_id");
CREATE UNIQUE INDEX "claim_tokens_token_hash_uniq" ON "claim_tokens" USING btree ("token_hash");
CREATE INDEX "claim_tokens_email_index" ON "claim_tokens" USING btree ("email");
CREATE INDEX "claim_tokens_expires_at_index" ON "claim_tokens" USING btree ("expires_at");
CREATE INDEX "document_lines_document_id_index" ON "document_lines" USING btree ("document_id");
CREATE INDEX "documents_user_id_index" ON "documents" USING btree ("user_id");
CREATE INDEX "documents_payer_profile_id_index" ON "documents" USING btree ("payer_profile_id");
CREATE INDEX "documents_payee_profile_id_index" ON "documents" USING btree ("payee_profile_id");
CREATE INDEX "documents_template_id_index" ON "documents" USING btree ("template_id");
CREATE INDEX "documents_order_id_index" ON "documents" USING btree ("order_id");
CREATE INDEX "documents_user_rendered_idx" ON "documents" USING btree ("user_id","pdf_rendered_at");
CREATE INDEX "entitlements_user_id_index" ON "entitlements" USING btree ("user_id");
CREATE INDEX "entitlements_order_id_index" ON "entitlements" USING btree ("order_id");
CREATE INDEX "entitlements_period_idx" ON "entitlements" USING btree ("user_id","type","period_end");
CREATE UNIQUE INDEX "guest_stubs_token_uniq" ON "guest_stubs" USING btree ("token");
CREATE INDEX "guest_stubs_user_id_index" ON "guest_stubs" USING btree ("user_id");
CREATE INDEX "orders_user_id_index" ON "orders" USING btree ("user_id");
CREATE INDEX "orders_polar_checkout_id_index" ON "orders" USING btree ("polar_checkout_id");
CREATE UNIQUE INDEX "orders_dedup_key_uniq" ON "orders" USING btree ("dedup_key") WHERE "orders"."dedup_key" IS NOT NULL;
CREATE INDEX "pay_history_user_id_index" ON "pay_history" USING btree ("user_id");
CREATE INDEX "pay_history_user_payee_year_idx" ON "pay_history" USING btree ("user_id","payee_profile_id","year");
CREATE INDEX "payee_profiles_user_id_index" ON "payee_profiles" USING btree ("user_id");
CREATE INDEX "payer_profiles_user_id_index" ON "payer_profiles" USING btree ("user_id");
CREATE INDEX "sessions_user_id_index" ON "sessions" USING btree ("user_id");
CREATE INDEX "subscriptions_user_id_index" ON "subscriptions" USING btree ("user_id");
CREATE UNIQUE INDEX "subscriptions_polar_id_uniq" ON "subscriptions" USING btree ("polar_subscription_id");
CREATE INDEX "users_email_index" ON "users" USING btree ("email");
CREATE INDEX "verifications_identifier_index" ON "verifications" USING btree ("identifier");
CREATE UNIQUE INDEX "webhook_events_provider_event_id_uniq" ON "webhook_events" USING btree ("provider_event_id");
