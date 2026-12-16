CREATE EXTENSION IF NOT EXISTS pg_trgm WITH SCHEMA public;
--> statement-breakpoint
CREATE TABLE "prepkit_listing_audit_events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"listing_id" uuid NOT NULL,
	"actor_user_id" uuid NOT NULL,
	"idempotency_key" text NOT NULL,
	"request_hash" text NOT NULL,
	"from_status" text,
	"to_status" text NOT NULL,
	"reason" text NOT NULL,
	"version" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "prepkit_listing_categories" (
	"listing_id" uuid NOT NULL,
	"category_id" text NOT NULL,
	CONSTRAINT "prepkit_listing_categories_listing_id_category_id_pk" PRIMARY KEY("listing_id","category_id")
);
--> statement-breakpoint
CREATE TABLE "prepkit_listing_languages" (
	"listing_id" uuid NOT NULL,
	"language_id" text NOT NULL,
	CONSTRAINT "prepkit_listing_languages_listing_id_language_id_pk" PRIMARY KEY("listing_id","language_id")
);
--> statement-breakpoint
CREATE TABLE "prepkit_listing_revision" (
	"id" integer PRIMARY KEY NOT NULL,
	"revision" bigint DEFAULT 0 NOT NULL,
	CONSTRAINT "prepkit_listing_revision_singleton" CHECK ("prepkit_listing_revision"."id" = 1)
);
--> statement-breakpoint
CREATE TABLE "prepkit_listing_roles" (
	"listing_id" uuid NOT NULL,
	"role_id" text NOT NULL,
	CONSTRAINT "prepkit_listing_roles_listing_id_role_id_pk" PRIMARY KEY("listing_id","role_id")
);
--> statement-breakpoint
CREATE TABLE "prepkit_listing_tags" (
	"listing_id" uuid NOT NULL,
	"topic_id" text NOT NULL,
	CONSTRAINT "prepkit_listing_tags_listing_id_topic_id_pk" PRIMARY KEY("listing_id","topic_id")
);
--> statement-breakpoint
CREATE TABLE "prepkit_listings" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"slug" text NOT NULL,
	"title" text NOT NULL,
	"description" text NOT NULL,
	"url" text NOT NULL,
	"type" text NOT NULL,
	"difficulty" text NOT NULL,
	"price_model" text NOT NULL,
	"price_minor" integer,
	"currency" text,
	"featured" boolean DEFAULT false NOT NULL,
	"sponsored" boolean DEFAULT false NOT NULL,
	"disclosure" text,
	"submitted_by" uuid,
	"status" text DEFAULT 'pending' NOT NULL,
	"upvotes" integer DEFAULT 0 NOT NULL,
	"source_repo" text NOT NULL,
	"source_commit" text,
	"license" text NOT NULL,
	"last_synced" timestamp with time zone,
	"content_mode" text NOT NULL,
	"attribution" jsonb NOT NULL,
	"taxonomy_text" text DEFAULT '' NOT NULL,
	"search_vector" "tsvector" GENERATED ALWAYS AS (setweight(to_tsvector('simple'::regconfig, title), 'A') || setweight(to_tsvector('simple'::regconfig, taxonomy_text), 'B') || setweight(to_tsvector('simple'::regconfig, description), 'C')) STORED,
	"version" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "prepkit_listings_slug_unique" UNIQUE("slug"),
	CONSTRAINT "prepkit_listings_status_check" CHECK ("prepkit_listings"."status" in ('pending','approved','rejected','retired')),
	CONSTRAINT "prepkit_listings_slug_check" CHECK ("prepkit_listings"."slug" ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and length("prepkit_listings"."slug") <= 80 and "prepkit_listings"."slug" not in ('admin','api','best','interview','roadmap')),
	CONSTRAINT "prepkit_listings_text_check" CHECK (length(trim("prepkit_listings"."title")) between 1 and 200 and length(trim("prepkit_listings"."description")) between 1 and 2000 and "prepkit_listings"."url" ~ '^https?://' and length("prepkit_listings"."url") <= 2048),
	CONSTRAINT "prepkit_listings_money_check" CHECK ("prepkit_listings"."price_model" in ('free','freemium','paid') and (("prepkit_listings"."price_minor" is null and "prepkit_listings"."currency" is null) or ("prepkit_listings"."price_minor" is not null and "prepkit_listings"."price_minor" >= 0 and "prepkit_listings"."currency" is not null and "prepkit_listings"."currency" ~ '^[A-Z]{3}$')) and ("prepkit_listings"."price_model" <> 'free' or "prepkit_listings"."price_minor" is null or "prepkit_listings"."price_minor" = 0)),
	CONSTRAINT "prepkit_listings_disclosure_check" CHECK (not "prepkit_listings"."sponsored" or length(trim("prepkit_listings"."disclosure")) > 0 and "prepkit_listings"."disclosure" is not null),
	CONSTRAINT "prepkit_listings_counters_check" CHECK ("prepkit_listings"."upvotes" >= 0 and "prepkit_listings"."version" > 0),
	CONSTRAINT "prepkit_listings_provenance_check" CHECK ("prepkit_listings"."content_mode" in ('original','derived') and ("prepkit_listings"."source_commit" is null or "prepkit_listings"."source_commit" ~ '^[a-f0-9]{40}$') and ("prepkit_listings"."content_mode" <> 'derived' or ("prepkit_listings"."source_commit" is not null and "prepkit_listings"."last_synced" is not null)))
);
--> statement-breakpoint
ALTER TABLE "prepkit_listing_categories" ADD CONSTRAINT "prepkit_listing_categories_listing_id_prepkit_listings_id_fk" FOREIGN KEY ("listing_id") REFERENCES "public"."prepkit_listings"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "prepkit_listing_categories" ADD CONSTRAINT "prepkit_listing_categories_category_id_prepkit_categories_id_fk" FOREIGN KEY ("category_id") REFERENCES "public"."prepkit_categories"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "prepkit_listing_languages" ADD CONSTRAINT "prepkit_listing_languages_listing_id_prepkit_listings_id_fk" FOREIGN KEY ("listing_id") REFERENCES "public"."prepkit_listings"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "prepkit_listing_languages" ADD CONSTRAINT "prepkit_listing_languages_language_id_prepkit_languages_id_fk" FOREIGN KEY ("language_id") REFERENCES "public"."prepkit_languages"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "prepkit_listing_roles" ADD CONSTRAINT "prepkit_listing_roles_listing_id_prepkit_listings_id_fk" FOREIGN KEY ("listing_id") REFERENCES "public"."prepkit_listings"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "prepkit_listing_roles" ADD CONSTRAINT "prepkit_listing_roles_role_id_prepkit_roles_id_fk" FOREIGN KEY ("role_id") REFERENCES "public"."prepkit_roles"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "prepkit_listing_tags" ADD CONSTRAINT "prepkit_listing_tags_listing_id_prepkit_listings_id_fk" FOREIGN KEY ("listing_id") REFERENCES "public"."prepkit_listings"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "prepkit_listing_tags" ADD CONSTRAINT "prepkit_listing_tags_topic_id_prepkit_topics_id_fk" FOREIGN KEY ("topic_id") REFERENCES "public"."prepkit_topics"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "prepkit_listings" ADD CONSTRAINT "prepkit_listings_type_prepkit_listing_types_id_fk" FOREIGN KEY ("type") REFERENCES "public"."prepkit_listing_types"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "prepkit_listings" ADD CONSTRAINT "prepkit_listings_difficulty_prepkit_difficulty_levels_id_fk" FOREIGN KEY ("difficulty") REFERENCES "public"."prepkit_difficulty_levels"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "prepkit_listings" ADD CONSTRAINT "prepkit_listings_submitted_by_users_id_fk" FOREIGN KEY ("submitted_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "prepkit_listings" ADD CONSTRAINT "prepkit_listings_source_repo_prepkit_source_repositories_id_fk" FOREIGN KEY ("source_repo") REFERENCES "public"."prepkit_source_repositories"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "prepkit_listings" ADD CONSTRAINT "prepkit_listings_license_prepkit_licenses_id_fk" FOREIGN KEY ("license") REFERENCES "public"."prepkit_licenses"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "prepkit_listing_audit_idempotency_idx" ON "prepkit_listing_audit_events" USING btree ("actor_user_id","idempotency_key");--> statement-breakpoint
CREATE INDEX "prepkit_listing_audit_listing_idx" ON "prepkit_listing_audit_events" USING btree ("listing_id");--> statement-breakpoint
CREATE INDEX "prepkit_listing_categories_category_idx" ON "prepkit_listing_categories" USING btree ("category_id","listing_id");--> statement-breakpoint
CREATE INDEX "prepkit_listing_languages_language_idx" ON "prepkit_listing_languages" USING btree ("language_id","listing_id");--> statement-breakpoint
CREATE INDEX "prepkit_listing_roles_role_idx" ON "prepkit_listing_roles" USING btree ("role_id","listing_id");--> statement-breakpoint
CREATE INDEX "prepkit_listing_tags_topic_idx" ON "prepkit_listing_tags" USING btree ("topic_id","listing_id");--> statement-breakpoint
CREATE INDEX "prepkit_listings_status_featured_idx" ON "prepkit_listings" USING btree ("status","featured");--> statement-breakpoint
CREATE INDEX "prepkit_listings_source_idx" ON "prepkit_listings" USING btree ("source_repo","source_commit");--> statement-breakpoint
CREATE INDEX "prepkit_listings_search_idx" ON "prepkit_listings" USING gin ("search_vector");--> statement-breakpoint
CREATE INDEX "prepkit_listings_title_trgm_idx" ON "prepkit_listings" USING gin (lower("title") public.gin_trgm_ops);
--> statement-breakpoint
INSERT INTO prepkit_listing_revision(id, revision) VALUES (1, 0);
--> statement-breakpoint
CREATE FUNCTION prepkit_listing_license_valid(l prepkit_listings) RETURNS boolean LANGUAGE plpgsql AS $$
DECLARE s prepkit_source_repositories; lic prepkit_licenses; a jsonb;
BEGIN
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
CREATE FUNCTION prepkit_listing_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP='INSERT' AND NEW.status<>'pending' THEN RAISE EXCEPTION 'Listings start pending' USING ERRCODE='23514'; END IF;
  IF TG_OP='UPDATE' THEN
    IF OLD.slug <> NEW.slug THEN RAISE EXCEPTION 'Listing slugs are stable' USING ERRCODE='23514'; END IF;
    IF OLD.status<>NEW.status AND NOT (
      (OLD.status='pending' AND NEW.status IN ('approved','rejected','retired')) OR
      (OLD.status='approved' AND NEW.status='retired') OR
      (OLD.status='rejected' AND NEW.status IN ('pending','retired')) OR
      (OLD.status='retired' AND NEW.status='pending')
    ) THEN RAISE EXCEPTION 'Invalid listing transition' USING ERRCODE='23514'; END IF;
  END IF;
  IF NOT prepkit_listing_license_valid(NEW) THEN RAISE EXCEPTION 'Invalid listing source or attribution' USING ERRCODE='23514'; END IF;
  SELECT coalesce(string_agg(label, ' ' ORDER BY label), '') INTO NEW.taxonomy_text FROM (
    SELECT replace(c.slug, '-', ' ') AS label FROM prepkit_listing_categories j JOIN prepkit_categories c ON c.id=j.category_id WHERE j.listing_id=NEW.id
    UNION ALL SELECT replace(t.slug, '-', ' ') FROM prepkit_listing_tags j JOIN prepkit_topics t ON t.id=j.topic_id WHERE j.listing_id=NEW.id
  ) labels;
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER prepkit_listing_guard BEFORE INSERT OR UPDATE ON prepkit_listings FOR EACH ROW EXECUTE FUNCTION prepkit_listing_guard();
--> statement-breakpoint
CREATE FUNCTION prepkit_listing_reverse_license_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF EXISTS(SELECT 1 FROM prepkit_listings l WHERE NOT prepkit_listing_license_valid(l)) THEN RAISE EXCEPTION 'Registry change invalidates listing rights' USING ERRCODE='23514'; END IF;
  RETURN NULL;
END $$;
--> statement-breakpoint
CREATE CONSTRAINT TRIGGER prepkit_listing_source_rights AFTER UPDATE ON prepkit_source_repositories DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION prepkit_listing_reverse_license_guard();
--> statement-breakpoint
CREATE CONSTRAINT TRIGGER prepkit_listing_license_rights AFTER UPDATE ON prepkit_licenses DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION prepkit_listing_reverse_license_guard();
--> statement-breakpoint
CREATE FUNCTION prepkit_listing_projection_refresh() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP<>'INSERT' THEN UPDATE prepkit_listings SET taxonomy_text='' WHERE id=OLD.listing_id; END IF;
  IF TG_OP<>'DELETE' THEN UPDATE prepkit_listings SET taxonomy_text='' WHERE id=NEW.listing_id; END IF;
  RETURN NULL;
END $$;
--> statement-breakpoint
CREATE TRIGGER prepkit_listing_categories_projection AFTER INSERT OR UPDATE OR DELETE ON prepkit_listing_categories FOR EACH ROW EXECUTE FUNCTION prepkit_listing_projection_refresh();
--> statement-breakpoint
CREATE TRIGGER prepkit_listing_tags_projection AFTER INSERT OR UPDATE OR DELETE ON prepkit_listing_tags FOR EACH ROW EXECUTE FUNCTION prepkit_listing_projection_refresh();
--> statement-breakpoint
CREATE FUNCTION prepkit_listing_registry_refresh() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  UPDATE prepkit_listings SET taxonomy_text='';
  RETURN NULL;
END $$;
--> statement-breakpoint
CREATE TRIGGER prepkit_listing_category_labels AFTER UPDATE OF slug ON prepkit_categories FOR EACH STATEMENT EXECUTE FUNCTION prepkit_listing_registry_refresh();
--> statement-breakpoint
CREATE TRIGGER prepkit_listing_topic_labels AFTER UPDATE OF slug ON prepkit_topics FOR EACH STATEMENT EXECUTE FUNCTION prepkit_listing_registry_refresh();
--> statement-breakpoint
CREATE FUNCTION prepkit_listing_invalidate() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  UPDATE prepkit_listing_revision SET revision=revision+1 WHERE id=1;
  RETURN NULL;
END $$;
--> statement-breakpoint
CREATE TRIGGER prepkit_listing_invalidate AFTER INSERT OR UPDATE OR DELETE ON prepkit_listings FOR EACH STATEMENT EXECUTE FUNCTION prepkit_listing_invalidate();
--> statement-breakpoint
CREATE TRIGGER prepkit_listing_roles_invalidate AFTER INSERT OR UPDATE OR DELETE ON prepkit_listing_roles FOR EACH STATEMENT EXECUTE FUNCTION prepkit_listing_invalidate();
--> statement-breakpoint
CREATE TRIGGER prepkit_listing_languages_invalidate AFTER INSERT OR UPDATE OR DELETE ON prepkit_listing_languages FOR EACH STATEMENT EXECUTE FUNCTION prepkit_listing_invalidate();
--> statement-breakpoint
CREATE FUNCTION prepkit_listing_audit_immutable() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'Listing audit is append-only' USING ERRCODE='23514';
END $$;
--> statement-breakpoint
CREATE TRIGGER prepkit_listing_audit_immutable BEFORE UPDATE OR DELETE OR TRUNCATE ON prepkit_listing_audit_events FOR EACH STATEMENT EXECUTE FUNCTION prepkit_listing_audit_immutable();
