CREATE TABLE "prepkit_derived_records" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"source_repo" text NOT NULL,
	"source_key" text NOT NULL,
	"entity_type" text NOT NULL,
	"entity_id" uuid NOT NULL,
	"source_commit" text NOT NULL,
	"source_path" text NOT NULL,
	"license" text NOT NULL,
	"last_synced" timestamp (3) with time zone NOT NULL,
	"content_hash" text NOT NULL,
	"section" text NOT NULL,
	"state" text DEFAULT 'active' NOT NULL,
	"attribution" jsonb NOT NULL,
	"last_run_id" uuid NOT NULL,
	"created_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "prepkit_derived_records_values_check" CHECK ("prepkit_derived_records"."entity_type" in ('listing','question','roadmap') and "prepkit_derived_records"."section" in ('directory','share-alike') and "prepkit_derived_records"."state" in ('active','removed','quarantined') and "prepkit_derived_records"."source_commit" ~ '^[a-f0-9]{40}$' and "prepkit_derived_records"."content_hash" ~ '^[a-f0-9]{64}$' and length("prepkit_derived_records"."source_key") between 1 and 300 and jsonb_typeof("prepkit_derived_records"."attribution") = 'object' and "prepkit_derived_records"."attribution" ?& array['author','repositoryUrl','licenseName','licenseUrl','licenseText','licenseSha256','sourceUrl','workTitle','modificationNote','section'])
);
--> statement-breakpoint
CREATE TABLE "prepkit_ingestion_audit_events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"source_repo" text NOT NULL,
	"run_id" uuid,
	"actor_user_id" uuid,
	"actor_kind" text NOT NULL,
	"action" text NOT NULL,
	"requested_commit" text,
	"resolved_commit" text,
	"prior_license_sha256" text,
	"new_license_sha256" text,
	"classification" text,
	"counts" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"reason" text,
	"created_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "prepkit_ingestion_audit_values_check" CHECK ("prepkit_ingestion_audit_events"."actor_kind" in ('system','admin') and "prepkit_ingestion_audit_events"."action" in ('sync_requested','sync_started','sync_succeeded','sync_failed','sync_quarantined','dead_lettered','dead_letter_resolved') and ("prepkit_ingestion_audit_events"."actor_kind" <> 'admin' or "prepkit_ingestion_audit_events"."actor_user_id" is not null) and ("prepkit_ingestion_audit_events"."reason" is null or length("prepkit_ingestion_audit_events"."reason") <= 500))
);
--> statement-breakpoint
CREATE TABLE "prepkit_ingestion_dead_letters" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"source_repo" text NOT NULL,
	"last_run_id" uuid NOT NULL,
	"failed_attempts" integer NOT NULL,
	"error_code" text NOT NULL,
	"error_summary" text NOT NULL,
	"resolved_at" timestamp (3) with time zone,
	"resolved_by" uuid,
	"resolution_note" text,
	"created_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "prepkit_ingestion_dead_letters_values_check" CHECK ("prepkit_ingestion_dead_letters"."failed_attempts" >= 1 and length("prepkit_ingestion_dead_letters"."error_summary") <= 500 and (("prepkit_ingestion_dead_letters"."resolved_at" is null and "prepkit_ingestion_dead_letters"."resolved_by" is null and "prepkit_ingestion_dead_letters"."resolution_note" is null) or ("prepkit_ingestion_dead_letters"."resolved_at" is not null and "prepkit_ingestion_dead_letters"."resolved_by" is not null and length(trim("prepkit_ingestion_dead_letters"."resolution_note")) between 3 and 500)))
);
--> statement-breakpoint
CREATE TABLE "prepkit_ingestion_runs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"source_repo" text NOT NULL,
	"trigger" text NOT NULL,
	"status" text DEFAULT 'queued' NOT NULL,
	"attempt" integer DEFAULT 1 NOT NULL,
	"pinned_commit" text NOT NULL,
	"upstream_head_commit" text,
	"license_sha256" text,
	"requested_by" uuid,
	"idempotency_key" text,
	"request_reason" text,
	"inserted_count" integer DEFAULT 0 NOT NULL,
	"updated_count" integer DEFAULT 0 NOT NULL,
	"unchanged_count" integer DEFAULT 0 NOT NULL,
	"rejected_count" integer DEFAULT 0 NOT NULL,
	"retired_count" integer DEFAULT 0 NOT NULL,
	"rejection_summary" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"error_code" text,
	"error_summary" text,
	"started_at" timestamp (3) with time zone,
	"finished_at" timestamp (3) with time zone,
	"created_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "prepkit_ingestion_runs_status_check" CHECK ("prepkit_ingestion_runs"."status" in ('queued','running','succeeded','failed','quarantined')),
	CONSTRAINT "prepkit_ingestion_runs_trigger_check" CHECK ("prepkit_ingestion_runs"."trigger" in ('schedule','manual','cli','retry')),
	CONSTRAINT "prepkit_ingestion_runs_values_check" CHECK ("prepkit_ingestion_runs"."pinned_commit" ~ '^[a-f0-9]{40}$' and ("prepkit_ingestion_runs"."upstream_head_commit" is null or "prepkit_ingestion_runs"."upstream_head_commit" ~ '^[a-f0-9]{40}$') and ("prepkit_ingestion_runs"."license_sha256" is null or "prepkit_ingestion_runs"."license_sha256" ~ '^[a-f0-9]{64}$') and "prepkit_ingestion_runs"."attempt" between 1 and 10 and "prepkit_ingestion_runs"."inserted_count" >= 0 and "prepkit_ingestion_runs"."updated_count" >= 0 and "prepkit_ingestion_runs"."unchanged_count" >= 0 and "prepkit_ingestion_runs"."rejected_count" >= 0 and "prepkit_ingestion_runs"."retired_count" >= 0 and ("prepkit_ingestion_runs"."error_summary" is null or length("prepkit_ingestion_runs"."error_summary") <= 500) and ("prepkit_ingestion_runs"."request_reason" is null or length("prepkit_ingestion_runs"."request_reason") <= 500) and ("prepkit_ingestion_runs"."finished_at" is null or "prepkit_ingestion_runs"."started_at" is not null)),
	CONSTRAINT "prepkit_ingestion_runs_manual_check" CHECK (("prepkit_ingestion_runs"."trigger" <> 'manual') or ("prepkit_ingestion_runs"."requested_by" is not null and "prepkit_ingestion_runs"."idempotency_key" is not null and "prepkit_ingestion_runs"."request_reason" is not null))
);
--> statement-breakpoint
CREATE TABLE "prepkit_source_license_snapshots" (
	"source_repo" text NOT NULL,
	"commit" text NOT NULL,
	"license_path" text NOT NULL,
	"sha256" text NOT NULL,
	"license_text" text NOT NULL,
	"created_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "prepkit_source_license_snapshots_source_repo_commit_pk" PRIMARY KEY("source_repo","commit"),
	CONSTRAINT "prepkit_source_license_snapshots_values_check" CHECK ("prepkit_source_license_snapshots"."commit" ~ '^[a-f0-9]{40}$' and "prepkit_source_license_snapshots"."sha256" ~ '^[a-f0-9]{64}$' and length("prepkit_source_license_snapshots"."license_text") between 1 and 65536)
);
--> statement-breakpoint
CREATE TABLE "prepkit_source_snapshots" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"source_repo" text NOT NULL,
	"commit" text NOT NULL,
	"file_path" text NOT NULL,
	"content_hash" text NOT NULL,
	"git_blob_sha" text NOT NULL,
	"byte_size" integer NOT NULL,
	"run_id" uuid NOT NULL,
	"created_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "prepkit_source_snapshots_values_check" CHECK ("prepkit_source_snapshots"."commit" ~ '^[a-f0-9]{40}$' and "prepkit_source_snapshots"."content_hash" ~ '^[a-f0-9]{64}$' and "prepkit_source_snapshots"."git_blob_sha" ~ '^[a-f0-9]{40}$' and "prepkit_source_snapshots"."byte_size" >= 0 and length("prepkit_source_snapshots"."file_path") between 1 and 512)
);
--> statement-breakpoint
ALTER TABLE "prepkit_derived_records" ADD CONSTRAINT "prepkit_derived_records_source_repo_prepkit_source_repositories_id_fk" FOREIGN KEY ("source_repo") REFERENCES "public"."prepkit_source_repositories"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "prepkit_derived_records" ADD CONSTRAINT "prepkit_derived_records_license_prepkit_licenses_id_fk" FOREIGN KEY ("license") REFERENCES "public"."prepkit_licenses"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "prepkit_derived_records" ADD CONSTRAINT "prepkit_derived_records_last_run_id_prepkit_ingestion_runs_id_fk" FOREIGN KEY ("last_run_id") REFERENCES "public"."prepkit_ingestion_runs"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "prepkit_ingestion_dead_letters" ADD CONSTRAINT "prepkit_ingestion_dead_letters_source_repo_prepkit_source_repositories_id_fk" FOREIGN KEY ("source_repo") REFERENCES "public"."prepkit_source_repositories"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "prepkit_ingestion_dead_letters" ADD CONSTRAINT "prepkit_ingestion_dead_letters_last_run_id_prepkit_ingestion_runs_id_fk" FOREIGN KEY ("last_run_id") REFERENCES "public"."prepkit_ingestion_runs"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "prepkit_ingestion_runs" ADD CONSTRAINT "prepkit_ingestion_runs_source_repo_prepkit_source_repositories_id_fk" FOREIGN KEY ("source_repo") REFERENCES "public"."prepkit_source_repositories"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "prepkit_source_license_snapshots" ADD CONSTRAINT "prepkit_source_license_snapshots_source_repo_prepkit_source_repositories_id_fk" FOREIGN KEY ("source_repo") REFERENCES "public"."prepkit_source_repositories"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "prepkit_source_snapshots" ADD CONSTRAINT "prepkit_source_snapshots_source_repo_prepkit_source_repositories_id_fk" FOREIGN KEY ("source_repo") REFERENCES "public"."prepkit_source_repositories"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "prepkit_source_snapshots" ADD CONSTRAINT "prepkit_source_snapshots_run_id_prepkit_ingestion_runs_id_fk" FOREIGN KEY ("run_id") REFERENCES "public"."prepkit_ingestion_runs"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "prepkit_derived_records_key_uniq" ON "prepkit_derived_records" USING btree ("source_repo","source_key");--> statement-breakpoint
CREATE UNIQUE INDEX "prepkit_derived_records_entity_uniq" ON "prepkit_derived_records" USING btree ("entity_type","entity_id");--> statement-breakpoint
CREATE INDEX "prepkit_derived_records_commit_idx" ON "prepkit_derived_records" USING btree ("source_repo","source_commit");--> statement-breakpoint
CREATE INDEX "prepkit_ingestion_audit_source_idx" ON "prepkit_ingestion_audit_events" USING btree ("source_repo","created_at");--> statement-breakpoint
CREATE INDEX "prepkit_ingestion_audit_run_idx" ON "prepkit_ingestion_audit_events" USING btree ("run_id");--> statement-breakpoint
CREATE UNIQUE INDEX "prepkit_ingestion_dead_letters_open_uniq" ON "prepkit_ingestion_dead_letters" USING btree ("source_repo") WHERE "prepkit_ingestion_dead_letters"."resolved_at" is null;--> statement-breakpoint
CREATE INDEX "prepkit_ingestion_runs_source_idx" ON "prepkit_ingestion_runs" USING btree ("source_repo","created_at");--> statement-breakpoint
CREATE INDEX "prepkit_ingestion_runs_status_idx" ON "prepkit_ingestion_runs" USING btree ("status","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "prepkit_ingestion_runs_active_uniq" ON "prepkit_ingestion_runs" USING btree ("source_repo") WHERE "prepkit_ingestion_runs"."status" in ('queued','running');--> statement-breakpoint
CREATE UNIQUE INDEX "prepkit_ingestion_runs_request_uniq" ON "prepkit_ingestion_runs" USING btree ("requested_by","idempotency_key");--> statement-breakpoint
CREATE UNIQUE INDEX "prepkit_source_snapshots_file_uniq" ON "prepkit_source_snapshots" USING btree ("source_repo","commit","file_path");--> statement-breakpoint
CREATE FUNCTION prepkit_ingestion_run_transition() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'ingestion runs are retained evidence' USING ERRCODE = '23514';
  END IF;
  IF TG_OP = 'INSERT' THEN
    IF NEW.status NOT IN ('queued','running') THEN
      RAISE EXCEPTION 'ingestion runs start queued or running' USING ERRCODE = '23514';
    END IF;
    RETURN NEW;
  END IF;
  IF OLD.status IN ('succeeded','failed','quarantined') THEN
    RAISE EXCEPTION 'finished ingestion runs are immutable' USING ERRCODE = '23514';
  END IF;
  IF OLD.status <> NEW.status AND NOT (
    (OLD.status = 'queued' AND NEW.status IN ('running','failed')) OR
    (OLD.status = 'running' AND NEW.status IN ('succeeded','failed','quarantined'))
  ) THEN
    RAISE EXCEPTION 'invalid ingestion run transition' USING ERRCODE = '23514';
  END IF;
  IF NEW.source_repo <> OLD.source_repo OR NEW.pinned_commit <> OLD.pinned_commit
     OR NEW.trigger <> OLD.trigger OR NEW.requested_by IS DISTINCT FROM OLD.requested_by
     OR NEW.idempotency_key IS DISTINCT FROM OLD.idempotency_key THEN
    RAISE EXCEPTION 'ingestion run identity is immutable' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER prepkit_ingestion_run_transition BEFORE INSERT OR UPDATE OR DELETE ON prepkit_ingestion_runs FOR EACH ROW EXECUTE FUNCTION prepkit_ingestion_run_transition();
--> statement-breakpoint
CREATE FUNCTION prepkit_ingestion_append_only() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION '% is append-only', TG_TABLE_NAME USING ERRCODE = '23514';
END $$;
--> statement-breakpoint
CREATE TRIGGER prepkit_ingestion_audit_append_only BEFORE UPDATE OR DELETE OR TRUNCATE ON prepkit_ingestion_audit_events FOR EACH STATEMENT EXECUTE FUNCTION prepkit_ingestion_append_only();
--> statement-breakpoint
CREATE TRIGGER prepkit_source_license_snapshots_append_only BEFORE UPDATE OR DELETE OR TRUNCATE ON prepkit_source_license_snapshots FOR EACH STATEMENT EXECUTE FUNCTION prepkit_ingestion_append_only();
--> statement-breakpoint
CREATE TRIGGER prepkit_source_snapshots_append_only BEFORE UPDATE OR DELETE OR TRUNCATE ON prepkit_source_snapshots FOR EACH STATEMENT EXECUTE FUNCTION prepkit_ingestion_append_only();
--> statement-breakpoint
CREATE TRIGGER prepkit_derived_records_no_delete BEFORE DELETE OR TRUNCATE ON prepkit_derived_records FOR EACH STATEMENT EXECUTE FUNCTION prepkit_ingestion_append_only();
--> statement-breakpoint
CREATE FUNCTION prepkit_derived_record_rights() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE s prepkit_source_repositories; lic prepkit_licenses;
BEGIN
  SELECT * INTO s FROM prepkit_source_repositories WHERE id = NEW.source_repo;
  SELECT * INTO lic FROM prepkit_licenses WHERE id = NEW.license;
  IF NEW.state = 'active' AND (
       s.id IS NULL OR lic.id IS NULL OR s.license_id <> NEW.license
       OR s.id IN ('developer-roadmap','neetcode-io')
       OR s.classification NOT IN ('EMBED_WITH_ATTRIBUTION','SHARE_ALIKE_SECTION')
       OR NOT lic.embeddable
       OR (lic.share_alike <> (NEW.section = 'share-alike'))
       OR NEW.attribution->>'section' <> NEW.section
       OR NEW.attribution->>'sourceCommit' <> NEW.source_commit
       OR length(trim(NEW.attribution->>'licenseText')) = 0
       OR NEW.attribution->>'licenseSha256' !~ '^[a-f0-9]{64}$') THEN
    RAISE EXCEPTION 'derived record source, license, or attribution is not approved' USING ERRCODE = '23514';
  END IF;
  IF TG_OP = 'UPDATE' AND (NEW.source_repo <> OLD.source_repo OR NEW.source_key <> OLD.source_key
     OR NEW.entity_type <> OLD.entity_type OR NEW.entity_id <> OLD.entity_id) THEN
    RAISE EXCEPTION 'derived record identity is immutable' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER prepkit_derived_record_rights BEFORE INSERT OR UPDATE ON prepkit_derived_records FOR EACH ROW EXECUTE FUNCTION prepkit_derived_record_rights();
