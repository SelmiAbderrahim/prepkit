CREATE TABLE "prepkit_favorites" (
	"user_id" uuid NOT NULL,
	"target_type" text NOT NULL,
	"target_id" uuid NOT NULL,
	"created_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "prepkit_favorites_user_id_target_type_target_id_pk" PRIMARY KEY("user_id","target_type","target_id"),
	CONSTRAINT "prepkit_favorites_target_type_check" CHECK ("prepkit_favorites"."target_type" in ('listing','company','question','roadmap'))
);
--> statement-breakpoint
CREATE TABLE "prepkit_member_retention_audit_events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"event_type" text NOT NULL,
	"request_id" text NOT NULL,
	"payload" jsonb NOT NULL,
	"created_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "prepkit_member_retention_audit_type_check" CHECK ("prepkit_member_retention_audit_events"."event_type" in ('guest_merge','limit_hit'))
);
--> statement-breakpoint
CREATE TABLE "prepkit_roadmap_node_resources" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"node_id" uuid NOT NULL,
	"resource_type" text NOT NULL,
	"listing_id" uuid,
	"question_id" uuid,
	"external_url" text,
	"external_title" text,
	"position" integer NOT NULL,
	"attribution" jsonb DEFAULT '{}'::jsonb NOT NULL,
	CONSTRAINT "prepkit_roadmap_node_resources_shape_check" CHECK ("prepkit_roadmap_node_resources"."position" >= 0 and (("prepkit_roadmap_node_resources"."resource_type" = 'listing' and "prepkit_roadmap_node_resources"."listing_id" is not null and "prepkit_roadmap_node_resources"."question_id" is null and "prepkit_roadmap_node_resources"."external_url" is null and "prepkit_roadmap_node_resources"."external_title" is null) or ("prepkit_roadmap_node_resources"."resource_type" = 'question' and "prepkit_roadmap_node_resources"."listing_id" is null and "prepkit_roadmap_node_resources"."question_id" is not null and "prepkit_roadmap_node_resources"."external_url" is null and "prepkit_roadmap_node_resources"."external_title" is null) or ("prepkit_roadmap_node_resources"."resource_type" = 'external_link' and "prepkit_roadmap_node_resources"."listing_id" is null and "prepkit_roadmap_node_resources"."question_id" is null and "prepkit_roadmap_node_resources"."external_url" ~ '^https?://' and length(trim("prepkit_roadmap_node_resources"."external_title")) between 1 and 200 and jsonb_typeof("prepkit_roadmap_node_resources"."attribution") = 'object' and "prepkit_roadmap_node_resources"."attribution" ?& array['sourceUrl','party','notice'] and "prepkit_roadmap_node_resources"."attribution"->>'sourceUrl' = "prepkit_roadmap_node_resources"."external_url" and length(trim("prepkit_roadmap_node_resources"."attribution"->>'party')) > 0 and length(trim("prepkit_roadmap_node_resources"."attribution"->>'notice')) > 0)))
);
--> statement-breakpoint
CREATE TABLE "prepkit_roadmap_nodes" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"roadmap_id" uuid NOT NULL,
	"title" text NOT NULL,
	"parent_id" uuid,
	"position" integer NOT NULL,
	"direct_answer" text NOT NULL,
	"created_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "prepkit_roadmap_nodes_text_check" CHECK (length(trim("prepkit_roadmap_nodes"."title")) between 1 and 200 and length(trim("prepkit_roadmap_nodes"."direct_answer")) between 1 and 1000 and "prepkit_roadmap_nodes"."position" >= 0),
	CONSTRAINT "prepkit_roadmap_nodes_not_self_check" CHECK ("prepkit_roadmap_nodes"."parent_id" is null or "prepkit_roadmap_nodes"."parent_id" <> "prepkit_roadmap_nodes"."id")
);
--> statement-breakpoint
CREATE TABLE "prepkit_roadmap_progress" (
	"user_id" uuid NOT NULL,
	"roadmap_id" uuid NOT NULL,
	"completed_node_ids" uuid[] DEFAULT '{}'::uuid[] NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"updated_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "prepkit_roadmap_progress_user_id_roadmap_id_pk" PRIMARY KEY("user_id","roadmap_id"),
	CONSTRAINT "prepkit_roadmap_progress_version_check" CHECK ("prepkit_roadmap_progress"."version" > 0)
);
--> statement-breakpoint
CREATE TABLE "prepkit_roadmaps" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"slug" text NOT NULL,
	"title" text NOT NULL,
	"description" text NOT NULL,
	"role_id" text NOT NULL,
	"topic_id" text,
	"origin" text NOT NULL,
	"source_repo" text,
	"source_commit" text,
	"license" text,
	"last_synced" timestamp with time zone,
	"attribution" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"created_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "prepkit_roadmaps_slug_unique" UNIQUE("slug"),
	CONSTRAINT "prepkit_roadmaps_slug_check" CHECK ("prepkit_roadmaps"."slug" ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and length("prepkit_roadmaps"."slug") <= 80 and "prepkit_roadmaps"."slug" not in ('admin','api','best','interview','roadmap')),
	CONSTRAINT "prepkit_roadmaps_text_check" CHECK (length(trim("prepkit_roadmaps"."title")) between 1 and 200 and length(trim("prepkit_roadmaps"."description")) between 1 and 4000),
	CONSTRAINT "prepkit_roadmaps_origin_check" CHECK ("prepkit_roadmaps"."origin" in ('original','derived') and (("prepkit_roadmaps"."origin" = 'original' and "prepkit_roadmaps"."source_repo" is null and "prepkit_roadmaps"."source_commit" is null and "prepkit_roadmaps"."license" is null and "prepkit_roadmaps"."last_synced" is null) or ("prepkit_roadmaps"."origin" = 'derived' and "prepkit_roadmaps"."source_repo" is not null and "prepkit_roadmaps"."source_commit" ~ '^[a-f0-9]{40}$' and "prepkit_roadmaps"."license" is not null and "prepkit_roadmaps"."last_synced" is not null))),
	CONSTRAINT "prepkit_roadmaps_status_check" CHECK ("prepkit_roadmaps"."status" in ('pending','approved','retired'))
);
--> statement-breakpoint
ALTER TABLE "prepkit_favorites" ADD CONSTRAINT "prepkit_favorites_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "prepkit_roadmap_node_resources" ADD CONSTRAINT "prepkit_roadmap_node_resources_node_id_prepkit_roadmap_nodes_id_fk" FOREIGN KEY ("node_id") REFERENCES "public"."prepkit_roadmap_nodes"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "prepkit_roadmap_node_resources" ADD CONSTRAINT "prepkit_roadmap_node_resources_listing_id_prepkit_listings_id_fk" FOREIGN KEY ("listing_id") REFERENCES "public"."prepkit_listings"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "prepkit_roadmap_node_resources" ADD CONSTRAINT "prepkit_roadmap_node_resources_question_id_prepkit_questions_id_fk" FOREIGN KEY ("question_id") REFERENCES "public"."prepkit_questions"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "prepkit_roadmap_nodes" ADD CONSTRAINT "prepkit_roadmap_nodes_roadmap_id_prepkit_roadmaps_id_fk" FOREIGN KEY ("roadmap_id") REFERENCES "public"."prepkit_roadmaps"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "prepkit_roadmap_nodes" ADD CONSTRAINT "prepkit_roadmap_nodes_parent_id_prepkit_roadmap_nodes_id_fk" FOREIGN KEY ("parent_id") REFERENCES "public"."prepkit_roadmap_nodes"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "prepkit_roadmap_progress" ADD CONSTRAINT "prepkit_roadmap_progress_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "prepkit_roadmap_progress" ADD CONSTRAINT "prepkit_roadmap_progress_roadmap_id_prepkit_roadmaps_id_fk" FOREIGN KEY ("roadmap_id") REFERENCES "public"."prepkit_roadmaps"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "prepkit_roadmaps" ADD CONSTRAINT "prepkit_roadmaps_role_id_prepkit_roles_id_fk" FOREIGN KEY ("role_id") REFERENCES "public"."prepkit_roles"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "prepkit_roadmaps" ADD CONSTRAINT "prepkit_roadmaps_topic_id_prepkit_topics_id_fk" FOREIGN KEY ("topic_id") REFERENCES "public"."prepkit_topics"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "prepkit_roadmaps" ADD CONSTRAINT "prepkit_roadmaps_source_repo_prepkit_source_repositories_id_fk" FOREIGN KEY ("source_repo") REFERENCES "public"."prepkit_source_repositories"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "prepkit_roadmaps" ADD CONSTRAINT "prepkit_roadmaps_license_prepkit_licenses_id_fk" FOREIGN KEY ("license") REFERENCES "public"."prepkit_licenses"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "prepkit_favorites_dashboard_idx" ON "prepkit_favorites" USING btree ("user_id","target_type","created_at","target_id");--> statement-breakpoint
CREATE UNIQUE INDEX "prepkit_member_retention_audit_request_uniq" ON "prepkit_member_retention_audit_events" USING btree ("user_id","event_type","request_id");--> statement-breakpoint
CREATE INDEX "prepkit_member_retention_audit_user_idx" ON "prepkit_member_retention_audit_events" USING btree ("user_id","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "prepkit_roadmap_node_resources_position_uniq" ON "prepkit_roadmap_node_resources" USING btree ("node_id","position");--> statement-breakpoint
CREATE INDEX "prepkit_roadmap_node_resources_listing_idx" ON "prepkit_roadmap_node_resources" USING btree ("listing_id");--> statement-breakpoint
CREATE INDEX "prepkit_roadmap_node_resources_question_idx" ON "prepkit_roadmap_node_resources" USING btree ("question_id");--> statement-breakpoint
CREATE INDEX "prepkit_roadmap_nodes_roadmap_idx" ON "prepkit_roadmap_nodes" USING btree ("roadmap_id","parent_id");--> statement-breakpoint
CREATE INDEX "prepkit_roadmap_progress_dashboard_idx" ON "prepkit_roadmap_progress" USING btree ("user_id","updated_at");--> statement-breakpoint
CREATE INDEX "prepkit_roadmaps_role_status_idx" ON "prepkit_roadmaps" USING btree ("role_id","status","slug");--> statement-breakpoint
CREATE INDEX "prepkit_roadmaps_topic_status_idx" ON "prepkit_roadmaps" USING btree ("topic_id","status","slug");--> statement-breakpoint
CREATE INDEX "prepkit_roadmaps_source_idx" ON "prepkit_roadmaps" USING btree ("source_repo","source_commit");
--> statement-breakpoint
CREATE UNIQUE INDEX "prepkit_roadmap_nodes_sibling_position_uniq"
ON "prepkit_roadmap_nodes" ("roadmap_id", "parent_id", "position") NULLS NOT DISTINCT;
--> statement-breakpoint
CREATE UNIQUE INDEX "prepkit_roadmap_nodes_single_root_uniq"
ON "prepkit_roadmap_nodes" ("roadmap_id") WHERE "parent_id" IS NULL;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION prepkit_validate_roadmap_rights()
RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  source_classification text;
  source_license text;
  source_embeddable boolean;
  source_share_alike boolean;
BEGIN
  IF NEW.origin = 'original' THEN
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
--> statement-breakpoint
CREATE TRIGGER prepkit_roadmaps_rights_guard
BEFORE INSERT OR UPDATE ON prepkit_roadmaps
FOR EACH ROW EXECUTE FUNCTION prepkit_validate_roadmap_rights();
--> statement-breakpoint
CREATE OR REPLACE FUNCTION prepkit_guard_roadmap_source_change()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM prepkit_roadmaps r
    WHERE r.origin = 'derived' AND r.source_repo = NEW.id
      AND (NEW.classification IN ('LINK_ONLY','UNVERIFIED_BLOCKED') OR r.license <> NEW.license_id)
  ) THEN
    RAISE EXCEPTION 'source change would invalidate a derived roadmap'
      USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER prepkit_roadmap_source_reverse_guard
BEFORE UPDATE OF classification, license_id ON prepkit_source_repositories
FOR EACH ROW EXECUTE FUNCTION prepkit_guard_roadmap_source_change();
--> statement-breakpoint
CREATE OR REPLACE FUNCTION prepkit_guard_roadmap_license_change()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF (NOT NEW.embeddable OR NEW.share_alike <> OLD.share_alike) AND EXISTS (
    SELECT 1 FROM prepkit_roadmaps r
    JOIN prepkit_source_repositories sr ON sr.id = r.source_repo
    WHERE r.origin = 'derived' AND sr.license_id = NEW.id
  ) THEN
    RAISE EXCEPTION 'license change would invalidate a derived roadmap'
      USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER prepkit_roadmap_license_reverse_guard
BEFORE UPDATE OF embeddable, share_alike ON prepkit_licenses
FOR EACH ROW EXECUTE FUNCTION prepkit_guard_roadmap_license_change();
--> statement-breakpoint
CREATE OR REPLACE FUNCTION prepkit_assert_roadmap_tree(p_roadmap_id uuid)
RETURNS void LANGUAGE plpgsql AS $$
DECLARE
  root_count integer;
  node_count integer;
  visited_count integer;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM prepkit_roadmaps WHERE id = p_roadmap_id) THEN RETURN; END IF;
  IF EXISTS (
    SELECT 1 FROM prepkit_roadmap_nodes child
    JOIN prepkit_roadmap_nodes parent ON parent.id = child.parent_id
    WHERE child.roadmap_id = p_roadmap_id AND parent.roadmap_id <> child.roadmap_id
  ) THEN
    RAISE EXCEPTION 'roadmap node parent must belong to the same roadmap'
      USING ERRCODE = '23514';
  END IF;
  SELECT count(*), count(*) FILTER (WHERE parent_id IS NULL)
    INTO node_count, root_count
  FROM prepkit_roadmap_nodes WHERE roadmap_id = p_roadmap_id;
  IF node_count = 0 THEN
    IF EXISTS (SELECT 1 FROM prepkit_roadmaps WHERE id = p_roadmap_id AND status = 'approved') THEN
      RAISE EXCEPTION 'approved roadmap must have one root' USING ERRCODE = '23514';
    END IF;
    RETURN;
  END IF;
  IF root_count <> 1 THEN
    RAISE EXCEPTION 'roadmap must have exactly one root' USING ERRCODE = '23514';
  END IF;
  WITH RECURSIVE walk AS (
    SELECT id FROM prepkit_roadmap_nodes
    WHERE roadmap_id = p_roadmap_id AND parent_id IS NULL
    UNION
    SELECT n.id FROM prepkit_roadmap_nodes n JOIN walk w ON n.parent_id = w.id
    WHERE n.roadmap_id = p_roadmap_id
  ) SELECT count(*) INTO visited_count FROM walk;
  IF visited_count <> node_count THEN
    RAISE EXCEPTION 'roadmap tree contains a cycle or disconnected node'
      USING ERRCODE = '23514';
  END IF;
END $$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION prepkit_validate_roadmap_tree()
RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE target_roadmap uuid;
BEGIN
  IF TG_TABLE_NAME = 'prepkit_roadmaps' THEN
    target_roadmap := NEW.id;
  ELSIF TG_OP = 'DELETE' THEN
    target_roadmap := OLD.roadmap_id;
  ELSE
    target_roadmap := NEW.roadmap_id;
  END IF;
  PERFORM prepkit_assert_roadmap_tree(target_roadmap);
  IF TG_TABLE_NAME = 'prepkit_roadmap_nodes' THEN
    IF TG_OP = 'UPDATE' AND OLD.roadmap_id IS DISTINCT FROM NEW.roadmap_id THEN
      PERFORM prepkit_assert_roadmap_tree(OLD.roadmap_id);
    END IF;
  END IF;
  IF TG_OP = 'DELETE' THEN RETURN OLD; ELSE RETURN NEW; END IF;
END $$;
--> statement-breakpoint
CREATE CONSTRAINT TRIGGER prepkit_roadmap_nodes_tree_guard
AFTER INSERT OR UPDATE OR DELETE ON prepkit_roadmap_nodes
DEFERRABLE INITIALLY DEFERRED FOR EACH ROW
EXECUTE FUNCTION prepkit_validate_roadmap_tree();
--> statement-breakpoint
CREATE CONSTRAINT TRIGGER prepkit_roadmaps_tree_guard
AFTER INSERT OR UPDATE OF status ON prepkit_roadmaps
DEFERRABLE INITIALLY DEFERRED FOR EACH ROW
EXECUTE FUNCTION prepkit_validate_roadmap_tree();
--> statement-breakpoint
CREATE OR REPLACE FUNCTION prepkit_validate_progress_nodes()
RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE valid_count integer;
BEGIN
  IF cardinality(NEW.completed_node_ids) <> (SELECT count(DISTINCT id) FROM unnest(NEW.completed_node_ids) id) THEN
    RAISE EXCEPTION 'completed roadmap nodes must be unique' USING ERRCODE = '23514';
  END IF;
  SELECT count(*) INTO valid_count FROM prepkit_roadmap_nodes
  WHERE roadmap_id = NEW.roadmap_id AND id = ANY(NEW.completed_node_ids);
  IF valid_count <> cardinality(NEW.completed_node_ids) THEN
    RAISE EXCEPTION 'completed node does not belong to roadmap' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER prepkit_roadmap_progress_nodes_guard
BEFORE INSERT OR UPDATE ON prepkit_roadmap_progress
FOR EACH ROW EXECUTE FUNCTION prepkit_validate_progress_nodes();
--> statement-breakpoint
CREATE OR REPLACE FUNCTION prepkit_validate_favorite_target()
RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE target_exists boolean;
BEGIN
  CASE NEW.target_type
    WHEN 'listing' THEN SELECT EXISTS(SELECT 1 FROM prepkit_listings WHERE id = NEW.target_id) INTO target_exists;
    WHEN 'company' THEN SELECT EXISTS(SELECT 1 FROM prepkit_companies WHERE id = NEW.target_id) INTO target_exists;
    WHEN 'question' THEN SELECT EXISTS(SELECT 1 FROM prepkit_questions WHERE id = NEW.target_id) INTO target_exists;
    WHEN 'roadmap' THEN SELECT EXISTS(SELECT 1 FROM prepkit_roadmaps WHERE id = NEW.target_id) INTO target_exists;
    ELSE target_exists := false;
  END CASE;
  IF NOT target_exists THEN RAISE EXCEPTION 'favorite target does not exist' USING ERRCODE = '23503'; END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER prepkit_favorites_target_guard
BEFORE INSERT OR UPDATE ON prepkit_favorites
FOR EACH ROW EXECUTE FUNCTION prepkit_validate_favorite_target();
--> statement-breakpoint
CREATE OR REPLACE FUNCTION prepkit_member_retention_audit_append_only()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'prepkit_member_retention_audit_events is append-only';
END $$;
--> statement-breakpoint
CREATE TRIGGER prepkit_member_retention_audit_no_update
BEFORE UPDATE OR DELETE OR TRUNCATE ON prepkit_member_retention_audit_events
FOR EACH STATEMENT EXECUTE FUNCTION prepkit_member_retention_audit_append_only();
