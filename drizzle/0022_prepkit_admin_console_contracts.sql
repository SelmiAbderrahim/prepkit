CREATE TABLE "prepkit_license_exceptions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"kind" text NOT NULL,
	"entity_type" text NOT NULL,
	"entity_id" uuid NOT NULL,
	"source_repo" text,
	"evidence" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"status" text DEFAULT 'open' NOT NULL,
	"closed_at" timestamp (3) with time zone,
	"closed_by" uuid,
	"closure_note" text,
	"version" integer DEFAULT 1 NOT NULL,
	"detected_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "prepkit_license_exceptions_values_check" CHECK ("prepkit_license_exceptions"."kind" in ('missing_license','unverified_repository','link_only_violation','share_alike_outside_section') and "prepkit_license_exceptions"."entity_type" in ('listing','question','roadmap') and "prepkit_license_exceptions"."status" in ('open','resolved','retired') and "prepkit_license_exceptions"."version" > 0 and (("prepkit_license_exceptions"."status" = 'open' and "prepkit_license_exceptions"."closed_at" is null and "prepkit_license_exceptions"."closed_by" is null and "prepkit_license_exceptions"."closure_note" is null) or ("prepkit_license_exceptions"."status" <> 'open' and "prepkit_license_exceptions"."closed_at" is not null and "prepkit_license_exceptions"."closed_by" is not null and length(trim("prepkit_license_exceptions"."closure_note")) between 3 and 500)))
);
--> statement-breakpoint
ALTER TABLE "prepkit_listings" ADD COLUMN "promotion_ends_at" timestamp (3) with time zone;--> statement-breakpoint
ALTER TABLE "prepkit_roadmaps" ADD COLUMN "version" integer DEFAULT 1 NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "prepkit_license_exceptions_open_uniq" ON "prepkit_license_exceptions" USING btree ("kind","entity_type","entity_id") WHERE "prepkit_license_exceptions"."status" = 'open';--> statement-breakpoint
CREATE INDEX "prepkit_license_exceptions_status_idx" ON "prepkit_license_exceptions" USING btree ("status","detected_at");--> statement-breakpoint
ALTER TABLE "prepkit_listings" ADD CONSTRAINT "prepkit_listings_promotion_check" CHECK ("prepkit_listings"."promotion_ends_at" is null or "prepkit_listings"."featured" or "prepkit_listings"."sponsored");--> statement-breakpoint
ALTER TABLE "prepkit_roadmaps" ADD CONSTRAINT "prepkit_roadmaps_version_check" CHECK ("prepkit_roadmaps"."version" > 0);--> statement-breakpoint
CREATE OR REPLACE FUNCTION prepkit_validate_question_rights() RETURNS trigger AS $$
DECLARE
  source_classification text;
  source_license text;
BEGIN
  -- Prompt 39: a retired question is never public, so an admin can always
  -- retire one whose source rights changed after ingestion.
  IF NEW.status = 'retired' THEN
    RETURN NEW;
  END IF;
  SELECT classification, license_id INTO source_classification, source_license
  FROM prepkit_source_repositories WHERE id = NEW.source_repo;
  IF source_classification IS NULL OR source_classification = 'UNVERIFIED_BLOCKED' THEN
    RAISE EXCEPTION 'question source is not approved';
  END IF;
  IF source_license <> NEW.license THEN
    RAISE EXCEPTION 'question source and license do not match';
  END IF;
  IF source_classification = 'LINK_ONLY' AND NEW.body IS NOT NULL THEN
    RAISE EXCEPTION 'link-only question sources cannot store problem bodies';
  END IF;
  IF NEW.source_repo = 'neetcode-io' AND lower(NEW.external_url) ~ '^https?://([^/]+\.)?neetcode\.io([/:]|$)' THEN
    RAISE EXCEPTION 'link to the original problem, not a NeetCode solution';
  END IF;
  IF NEW.source_commit IS NOT NULL AND NEW.last_synced IS NULL THEN
    RAISE EXCEPTION 'derived questions require last_synced';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;--> statement-breakpoint
CREATE OR REPLACE FUNCTION prepkit_validate_roadmap_rights()
RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  source_classification text;
  source_license text;
  source_embeddable boolean;
  source_share_alike boolean;
BEGIN
  -- Prompt 39: retiring a derived roadmap must succeed even after its
  -- source rights changed; a retired roadmap is never public.
  IF NEW.origin = 'original' OR NEW.status = 'retired' THEN
    RETURN NEW;
  END IF;
  SELECT sr.classification, sr.license_id, l.embeddable, l.share_alike
    INTO source_classification, source_license, source_embeddable, source_share_alike
  FROM prepkit_source_repositories sr
  JOIN prepkit_licenses l ON l.id = sr.license_id
  WHERE sr.id = NEW.source_repo;
  IF source_classification IS NULL
     OR source_classification IN ('LINK_ONLY', 'UNVERIFIED_BLOCKED')
     OR NOT source_embeddable
     OR source_license <> NEW.license
     OR (source_share_alike AND source_classification <> 'SHARE_ALIKE_SECTION') THEN
    RAISE EXCEPTION 'roadmap source is not approved for derived content'
      USING ERRCODE = '23514';
  END IF;
  IF jsonb_typeof(NEW.attribution) <> 'object'
     OR NOT NEW.attribution ?& ARRAY['sourceUrl','party','notice','licenseSnapshotHash','acquisitionMethod','contentHash','modificationNote','section']
     OR NEW.attribution->>'sourceUrl' !~ '^https?://'
     OR NEW.attribution->>'party' = ''
     OR NEW.attribution->>'acquisitionMethod' NOT IN ('git','github-api')
     OR NEW.attribution->>'contentHash' !~ '^[a-f0-9]{64}$'
     OR NEW.attribution->>'licenseSnapshotHash' !~ '^[a-f0-9]{64}$'
     OR length(trim(NEW.attribution->>'notice')) = 0
     OR length(trim(NEW.attribution->>'modificationNote')) = 0
     OR NEW.attribution->>'section' <> (CASE WHEN source_share_alike THEN 'share-alike' ELSE 'directory' END) THEN
    RAISE EXCEPTION 'derived roadmap attribution is incomplete'
      USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $$;
