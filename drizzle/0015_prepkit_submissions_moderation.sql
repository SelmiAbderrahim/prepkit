CREATE TABLE "prepkit_moderation_events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"submission_id" uuid NOT NULL,
	"actor_user_id" uuid,
	"actor_kind" text NOT NULL,
	"action" text NOT NULL,
	"from_status" text,
	"to_status" text,
	"notes" text,
	"request_key" text,
	"request_hash" text,
	"metadata" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"created_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "prepkit_moderation_events_actor_check" CHECK ("prepkit_moderation_events"."actor_kind" in ('submitter','moderator','admin','system')),
	CONSTRAINT "prepkit_moderation_events_status_check" CHECK (("prepkit_moderation_events"."from_status" is null or "prepkit_moderation_events"."from_status" in ('draft','pending','approved','rejected','needs_changes')) and ("prepkit_moderation_events"."to_status" is null or "prepkit_moderation_events"."to_status" in ('draft','pending','approved','rejected','needs_changes')))
);
--> statement-breakpoint
CREATE TABLE "prepkit_submissions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"submitter_user_id" uuid,
	"submitter_email" text,
	"email_verified_at" timestamp (3) with time zone,
	"email_verification_token_hash" text,
	"email_verification_expires_at" timestamp (3) with time zone,
	"status_token_hash" text NOT NULL,
	"proposal" jsonb NOT NULL,
	"normalized_url" text NOT NULL,
	"status" text DEFAULT 'draft' NOT NULL,
	"listing_kind" text NOT NULL,
	"badge_status" text DEFAULT 'not_required' NOT NULL,
	"badge_last_checked_at" timestamp (3) with time zone,
	"badge_next_check_at" timestamp (3) with time zone,
	"badge_failure_reason" text,
	"badge_review_required" boolean DEFAULT false NOT NULL,
	"moderator_notes" text,
	"decision" text,
	"decided_by" uuid,
	"decided_at" timestamp (3) with time zone,
	"listing_id" uuid,
	"commercial_reference" uuid,
	"locale" text DEFAULT 'en' NOT NULL,
	"created_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "prepkit_submissions_email_verification_token_hash_unique" UNIQUE("email_verification_token_hash"),
	CONSTRAINT "prepkit_submissions_status_token_hash_unique" UNIQUE("status_token_hash"),
	CONSTRAINT "prepkit_submissions_listing_id_unique" UNIQUE("listing_id"),
	CONSTRAINT "prepkit_submissions_commercial_reference_unique" UNIQUE("commercial_reference"),
	CONSTRAINT "prepkit_submissions_status_check" CHECK ("prepkit_submissions"."status" in ('draft','pending','approved','rejected','needs_changes')),
	CONSTRAINT "prepkit_submissions_kind_check" CHECK ("prepkit_submissions"."listing_kind" in ('free_with_badge','paid','sponsored')),
	CONSTRAINT "prepkit_submissions_badge_status_check" CHECK ("prepkit_submissions"."badge_status" in ('not_required','pending','passed','missing','error')),
	CONSTRAINT "prepkit_submissions_identity_check" CHECK (("prepkit_submissions"."submitter_user_id" is not null or "prepkit_submissions"."submitter_email" is not null) and ("prepkit_submissions"."submitter_email" is null or "prepkit_submissions"."submitter_email" = lower(trim("prepkit_submissions"."submitter_email")))),
	CONSTRAINT "prepkit_submissions_guest_pending_check" CHECK ("prepkit_submissions"."status" = 'draft' or "prepkit_submissions"."submitter_user_id" is not null or "prepkit_submissions"."email_verified_at" is not null),
	CONSTRAINT "prepkit_submissions_commercial_check" CHECK (("prepkit_submissions"."listing_kind" = 'free_with_badge' and "prepkit_submissions"."commercial_reference" is null) or ("prepkit_submissions"."listing_kind" in ('paid','sponsored') and "prepkit_submissions"."commercial_reference" is not null)),
	CONSTRAINT "prepkit_submissions_decision_check" CHECK (("prepkit_submissions"."status" in ('draft','pending') and "prepkit_submissions"."decision" is null and "prepkit_submissions"."decided_by" is null and "prepkit_submissions"."decided_at" is null) or ("prepkit_submissions"."status" in ('approved','rejected','needs_changes') and "prepkit_submissions"."decision" = "prepkit_submissions"."status" and "prepkit_submissions"."decided_by" is not null and "prepkit_submissions"."decided_at" is not null)),
	CONSTRAINT "prepkit_submissions_listing_check" CHECK (("prepkit_submissions"."status" = 'approved' and "prepkit_submissions"."listing_id" is not null) or ("prepkit_submissions"."status" <> 'approved' and "prepkit_submissions"."listing_id" is null)),
	CONSTRAINT "prepkit_submissions_locale_check" CHECK ("prepkit_submissions"."locale" in ('en','es','fr','de','ar','ru','zh','ja'))
);
--> statement-breakpoint
ALTER TABLE "prepkit_moderation_events" ADD CONSTRAINT "prepkit_moderation_events_submission_id_prepkit_submissions_id_fk" FOREIGN KEY ("submission_id") REFERENCES "public"."prepkit_submissions"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "prepkit_submissions" ADD CONSTRAINT "prepkit_submissions_submitter_user_id_users_id_fk" FOREIGN KEY ("submitter_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "prepkit_submissions" ADD CONSTRAINT "prepkit_submissions_listing_id_prepkit_listings_id_fk" FOREIGN KEY ("listing_id") REFERENCES "public"."prepkit_listings"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "prepkit_moderation_events_submission_idx" ON "prepkit_moderation_events" USING btree ("submission_id","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "prepkit_moderation_events_idempotency_idx" ON "prepkit_moderation_events" USING btree ("actor_user_id","request_key") WHERE "prepkit_moderation_events"."actor_user_id" is not null and "prepkit_moderation_events"."request_key" is not null;--> statement-breakpoint
CREATE INDEX "prepkit_submissions_queue_idx" ON "prepkit_submissions" USING btree ("status","listing_kind","created_at","id");--> statement-breakpoint
CREATE INDEX "prepkit_submissions_normalized_url_idx" ON "prepkit_submissions" USING btree ("normalized_url");--> statement-breakpoint
CREATE INDEX "prepkit_submissions_badge_due_idx" ON "prepkit_submissions" USING btree ("badge_next_check_at","badge_status");
--> statement-breakpoint
CREATE OR REPLACE FUNCTION prepkit_moderation_events_append_only() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'prepkit_moderation_events is append-only' USING ERRCODE = '23514';
END $$;
--> statement-breakpoint
CREATE TRIGGER prepkit_moderation_events_append_only
BEFORE UPDATE OR DELETE OR TRUNCATE ON prepkit_moderation_events
FOR EACH STATEMENT EXECUTE FUNCTION prepkit_moderation_events_append_only();
--> statement-breakpoint
CREATE OR REPLACE FUNCTION prepkit_listing_license_valid(l prepkit_listings) RETURNS boolean LANGUAGE plpgsql AS $$
DECLARE s prepkit_source_repositories; lic prepkit_licenses; a jsonb;
BEGIN
  IF l.source_repo IS NULL OR l.license IS NULL THEN
    a := l.attribution;
    RETURN coalesce(l.source_repo IS NULL AND l.license IS NULL AND l.source_commit IS NULL
      AND l.content_mode = 'original' AND l.last_synced IS NOT NULL
      AND jsonb_typeof(a) = 'object' AND (SELECT count(*) FROM jsonb_object_keys(a)) = 8
      AND a ?& ARRAY['sourceUrl','party','notice','licenseSnapshotHash','acquisitionMethod','contentHash','modificationNote','section']
      AND a->>'acquisitionMethod' IN ('firecrawl','submission') AND a->>'section' = 'directory'
      AND a->>'contentHash' ~ '^[a-f0-9]{64}$' AND a->'licenseSnapshotHash' = 'null'::jsonb
      AND a->>'sourceUrl' ~ '^https://' AND l.url ~ '^https://'
      AND length(a->>'sourceUrl') <= 2048 AND length(trim(a->>'party')) BETWEEN 1 AND 200
      AND length(a->>'notice') <= 2000 AND length(a->>'modificationNote') <= 500
      AND NOT l.url ~* '^https://([^/]+\.)?(roadmap\.sh|neetcode\.io)([:/]|$)'
      AND NOT (a->>'sourceUrl') ~* '^https://([^/]+\.)?(roadmap\.sh|neetcode\.io)([:/]|$)'
      AND NOT l.url ~* '^https://github\.com/kamranahmedse/developer-roadmap([/#?]|$)'
      AND NOT (a->>'sourceUrl') ~* '^https://github\.com/kamranahmedse/developer-roadmap([/#?]|$)', false);
  END IF;
  SELECT * INTO s FROM prepkit_source_repositories WHERE id=l.source_repo FOR SHARE;
  SELECT * INTO lic FROM prepkit_licenses WHERE id=l.license FOR SHARE;
  a := l.attribution;
  IF s.id IS NULL OR lic.id IS NULL OR s.license_id <> l.license OR s.classification='UNVERIFIED_BLOCKED' THEN RETURN false; END IF;
  IF jsonb_typeof(a) IS DISTINCT FROM 'object' OR NOT a ?& ARRAY['sourceUrl','party','notice','licenseSnapshotHash','acquisitionMethod','contentHash','modificationNote','section'] THEN RETURN false; END IF;
  IF (SELECT count(*) FROM jsonb_object_keys(a)) <> 8 THEN RETURN false; END IF;
  IF NOT coalesce((a->>'sourceUrl') ~ '^https?://' AND length(a->>'sourceUrl') <= 2048 AND length(trim(a->>'party')) BETWEEN 1 AND 200 AND length(a->>'notice') <= 2000 AND length(a->>'modificationNote') <= 500 AND a->>'acquisitionMethod' IN ('manual','git','github-api') AND a->>'section' IN ('directory','share-alike'), false) THEN RETURN false; END IF;
  IF s.classification='LINK_ONLY' OR l.url ~* '^https?://([^/]+\.)?(roadmap\.sh|neetcode\.io)([:/]|$)' OR l.url ~* '^https?://github\.com/kamranahmedse/developer-roadmap([/#?]|$)' THEN
    IF l.content_mode <> 'original' OR length(l.description)>500 OR a->>'acquisitionMethod'<>'manual' THEN RETURN false; END IF;
  END IF;
  IF s.id='neetcode-150-blind-75' AND l.content_mode<>'original' THEN RETURN false; END IF;
  IF l.content_mode='derived' AND NOT coalesce(lic.embeddable AND s.classification IN ('EMBED_WITH_ATTRIBUTION','SHARE_ALIKE_SECTION') AND a->>'acquisitionMethod' IN ('git','github-api') AND (a->>'contentHash') ~ '^[a-f0-9]{64}$' AND (a->>'licenseSnapshotHash') ~ '^[a-f0-9]{64}$' AND (NOT lic.share_alike OR a->>'section'='share-alike'), false) THEN RETURN false; END IF;
  RETURN true;
END $$;
