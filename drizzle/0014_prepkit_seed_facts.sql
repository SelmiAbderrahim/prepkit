CREATE TABLE "prepkit_seed_evidence" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"run_id" uuid NOT NULL,
	"source_url" text NOT NULL,
	"entity_kind" text NOT NULL,
	"entity_id" uuid NOT NULL,
	"content_hash" text NOT NULL,
	"evidence" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "prepkit_seed_evidence_values_check" CHECK ("prepkit_seed_evidence"."entity_kind" in ('listing','company','question') and "prepkit_seed_evidence"."source_url" ~ '^https://' and "prepkit_seed_evidence"."content_hash" ~ '^[a-f0-9]{64}$')
);
--> statement-breakpoint
CREATE TABLE "prepkit_seed_link_checks" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"url" text NOT NULL,
	"checked_at" timestamp with time zone NOT NULL,
	"status" text NOT NULL,
	"http_status" integer,
	"review_required" boolean NOT NULL,
	CONSTRAINT "prepkit_seed_link_checks_status_check" CHECK ("prepkit_seed_link_checks"."status" in ('healthy','moved','broken','unverified') and "prepkit_seed_link_checks"."url" ~ '^https://' and ("prepkit_seed_link_checks"."status" = 'healthy' or "prepkit_seed_link_checks"."review_required"))
);
--> statement-breakpoint
ALTER TABLE "prepkit_ingestion_runs" ALTER COLUMN "source_repo" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "prepkit_ingestion_runs" ALTER COLUMN "pinned_commit" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "prepkit_listings" ALTER COLUMN "source_repo" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "prepkit_listings" ALTER COLUMN "license" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "prepkit_ingestion_runs" ADD COLUMN "source" text DEFAULT 'repository' NOT NULL;--> statement-breakpoint
ALTER TABLE "prepkit_ingestion_runs" ADD COLUMN "manifest_hash" text;--> statement-breakpoint
ALTER TABLE "prepkit_seed_evidence" ADD CONSTRAINT "prepkit_seed_evidence_run_id_prepkit_ingestion_runs_id_fk" FOREIGN KEY ("run_id") REFERENCES "public"."prepkit_ingestion_runs"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "prepkit_seed_evidence_run_url_uniq" ON "prepkit_seed_evidence" USING btree ("run_id","source_url");--> statement-breakpoint
CREATE INDEX "prepkit_seed_evidence_url_idx" ON "prepkit_seed_evidence" USING btree ("source_url","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "prepkit_seed_link_checks_retry_uniq" ON "prepkit_seed_link_checks" USING btree ("url","checked_at");--> statement-breakpoint
ALTER TABLE "prepkit_ingestion_runs" ADD CONSTRAINT "prepkit_ingestion_runs_origin_check" CHECK (("prepkit_ingestion_runs"."source" = 'repository' and "prepkit_ingestion_runs"."source_repo" is not null and "prepkit_ingestion_runs"."pinned_commit" is not null and "prepkit_ingestion_runs"."manifest_hash" is null) or ("prepkit_ingestion_runs"."source" = 'firecrawl' and "prepkit_ingestion_runs"."source_repo" is null and "prepkit_ingestion_runs"."pinned_commit" is null and "prepkit_ingestion_runs"."manifest_hash" is not null and "prepkit_ingestion_runs"."manifest_hash" ~ '^[a-f0-9]{64}$'));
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
      AND a->>'acquisitionMethod' = 'firecrawl' AND a->>'section' = 'directory'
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

--> statement-breakpoint
CREATE FUNCTION prepkit_ingestion_origin_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.source IS DISTINCT FROM OLD.source OR NEW.manifest_hash IS DISTINCT FROM OLD.manifest_hash
     OR NEW.source_repo IS DISTINCT FROM OLD.source_repo OR NEW.pinned_commit IS DISTINCT FROM OLD.pinned_commit THEN
    RAISE EXCEPTION 'ingestion origin is immutable' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER prepkit_ingestion_origin_guard BEFORE UPDATE ON prepkit_ingestion_runs FOR EACH ROW EXECUTE FUNCTION prepkit_ingestion_origin_guard();
--> statement-breakpoint
CREATE TRIGGER prepkit_seed_evidence_append_only BEFORE UPDATE OR DELETE OR TRUNCATE ON prepkit_seed_evidence FOR EACH STATEMENT EXECUTE FUNCTION prepkit_ingestion_append_only();
--> statement-breakpoint
CREATE TRIGGER prepkit_seed_link_checks_append_only BEFORE UPDATE OR DELETE OR TRUNCATE ON prepkit_seed_link_checks FOR EACH STATEMENT EXECUTE FUNCTION prepkit_ingestion_append_only();
