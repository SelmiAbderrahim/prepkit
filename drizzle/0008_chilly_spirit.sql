CREATE TABLE "prepkit_categories" (
	"id" text PRIMARY KEY NOT NULL,
	"slug" text NOT NULL,
	"name_key" text NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"published_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"parent_id" text,
	"description_key" text NOT NULL,
	CONSTRAINT "prepkit_categories_slug_unique" UNIQUE("slug"),
	CONSTRAINT "prepkit_categories_name_key_unique" UNIQUE("name_key")
);
--> statement-breakpoint
CREATE TABLE "prepkit_difficulty_levels" (
	"id" text PRIMARY KEY NOT NULL,
	"slug" text NOT NULL,
	"name_key" text NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"published_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "prepkit_difficulty_levels_slug_unique" UNIQUE("slug"),
	CONSTRAINT "prepkit_difficulty_levels_name_key_unique" UNIQUE("name_key")
);
--> statement-breakpoint
CREATE TABLE "prepkit_languages" (
	"id" text PRIMARY KEY NOT NULL,
	"slug" text NOT NULL,
	"name_key" text NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"published_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "prepkit_languages_slug_unique" UNIQUE("slug"),
	CONSTRAINT "prepkit_languages_name_key_unique" UNIQUE("name_key")
);
--> statement-breakpoint
CREATE TABLE "prepkit_licenses" (
	"id" text PRIMARY KEY NOT NULL,
	"spdx_id" text NOT NULL,
	"display_name" text NOT NULL,
	"license_url" text NOT NULL,
	"attribution_template" text NOT NULL,
	"share_alike" boolean NOT NULL,
	"embeddable" boolean NOT NULL,
	"notice_text" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "prepkit_licenses_spdx_id_unique" UNIQUE("spdx_id"),
	CONSTRAINT "prepkit_licenses_share_alike_embeddable_check" CHECK (not "prepkit_licenses"."share_alike" or "prepkit_licenses"."embeddable")
);
--> statement-breakpoint
CREATE TABLE "prepkit_listing_types" (
	"id" text PRIMARY KEY NOT NULL,
	"slug" text NOT NULL,
	"name_key" text NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"published_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "prepkit_listing_types_slug_unique" UNIQUE("slug"),
	CONSTRAINT "prepkit_listing_types_name_key_unique" UNIQUE("name_key"),
	CONSTRAINT "prepkit_listing_types_id_check" CHECK ("prepkit_listing_types"."id" in ('resource','course','book','repo','tool','community','newsletter','youtube','jobboard'))
);
--> statement-breakpoint
CREATE TABLE "prepkit_registry_seed_versions" (
	"seed_name" text PRIMARY KEY NOT NULL,
	"version" text NOT NULL,
	"applied_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "prepkit_roles" (
	"id" text PRIMARY KEY NOT NULL,
	"slug" text NOT NULL,
	"name_key" text NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"published_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "prepkit_roles_slug_unique" UNIQUE("slug"),
	CONSTRAINT "prepkit_roles_name_key_unique" UNIQUE("name_key")
);
--> statement-breakpoint
CREATE TABLE "prepkit_slug_redirects" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"registry_type" text NOT NULL,
	"entity_id" text NOT NULL,
	"from_slug" text NOT NULL,
	"to_slug" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "prepkit_slug_redirects_changed_check" CHECK ("prepkit_slug_redirects"."from_slug" <> "prepkit_slug_redirects"."to_slug")
);
--> statement-breakpoint
CREATE TABLE "prepkit_source_repositories" (
	"id" text PRIMARY KEY NOT NULL,
	"repository_url" text NOT NULL,
	"owner_name" text NOT NULL,
	"default_branch" text NOT NULL,
	"license_id" text NOT NULL,
	"classification" text NOT NULL,
	"sync_cadence" text NOT NULL,
	"last_verified_license_commit" text NOT NULL,
	"notes" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "prepkit_source_repositories_repository_url_unique" UNIQUE("repository_url"),
	CONSTRAINT "prepkit_source_repositories_owner_name_unique" UNIQUE("owner_name"),
	CONSTRAINT "prepkit_source_repositories_classification_check" CHECK ("prepkit_source_repositories"."classification" in ('EMBED_WITH_ATTRIBUTION','SHARE_ALIKE_SECTION','LINK_ONLY','UNVERIFIED_BLOCKED'))
);
--> statement-breakpoint
CREATE TABLE "prepkit_topics" (
	"id" text PRIMARY KEY NOT NULL,
	"slug" text NOT NULL,
	"name_key" text NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"published_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "prepkit_topics_slug_unique" UNIQUE("slug"),
	CONSTRAINT "prepkit_topics_name_key_unique" UNIQUE("name_key")
);
--> statement-breakpoint
ALTER TABLE "prepkit_categories" ADD CONSTRAINT "prepkit_categories_parent_id_prepkit_categories_id_fk" FOREIGN KEY ("parent_id") REFERENCES "public"."prepkit_categories"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "prepkit_source_repositories" ADD CONSTRAINT "prepkit_source_repositories_license_id_prepkit_licenses_id_fk" FOREIGN KEY ("license_id") REFERENCES "public"."prepkit_licenses"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "prepkit_categories_parent_idx" ON "prepkit_categories" USING btree ("parent_id");--> statement-breakpoint
CREATE UNIQUE INDEX "prepkit_slug_redirects_source_uniq" ON "prepkit_slug_redirects" USING btree ("registry_type","from_slug");
--> statement-breakpoint
CREATE FUNCTION prepkit_enforce_source_license() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE selected_license prepkit_licenses%ROWTYPE;
BEGIN
  SELECT * INTO selected_license FROM prepkit_licenses WHERE id = NEW.license_id;
  IF NEW.classification IN ('LINK_ONLY', 'UNVERIFIED_BLOCKED') AND selected_license.embeddable THEN
    RAISE EXCEPTION 'blocked source classifications cannot use an embeddable license';
  END IF;
  IF selected_license.share_alike AND NEW.classification <> 'SHARE_ALIKE_SECTION' THEN
    RAISE EXCEPTION 'share-alike licenses require SHARE_ALIKE_SECTION';
  END IF;
  IF NEW.classification = 'SHARE_ALIKE_SECTION' AND NOT selected_license.share_alike THEN
    RAISE EXCEPTION 'SHARE_ALIKE_SECTION requires a share-alike license';
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE CONSTRAINT TRIGGER prepkit_source_license_guard
AFTER INSERT OR UPDATE OF license_id, classification ON prepkit_source_repositories
DEFERRABLE INITIALLY IMMEDIATE
FOR EACH ROW EXECUTE FUNCTION prepkit_enforce_source_license();
--> statement-breakpoint
CREATE FUNCTION prepkit_enforce_license_update() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM prepkit_source_repositories source
    WHERE source.license_id = NEW.id
      AND (
        (source.classification IN ('LINK_ONLY', 'UNVERIFIED_BLOCKED') AND NEW.embeddable)
        OR (NEW.share_alike AND source.classification <> 'SHARE_ALIKE_SECTION')
        OR (source.classification = 'SHARE_ALIKE_SECTION' AND NOT NEW.share_alike)
      )
  ) THEN
    RAISE EXCEPTION 'license update conflicts with a source classification';
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER prepkit_license_update_guard
BEFORE UPDATE OF embeddable, share_alike ON prepkit_licenses
FOR EACH ROW EXECUTE FUNCTION prepkit_enforce_license_update();
--> statement-breakpoint
CREATE FUNCTION prepkit_enforce_published_slug_redirect() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.published_at IS NOT NULL AND NEW.slug <> OLD.slug AND NOT EXISTS (
    SELECT 1 FROM prepkit_slug_redirects redirect
    WHERE redirect.registry_type = TG_TABLE_NAME
      AND redirect.entity_id = OLD.id
      AND redirect.from_slug = OLD.slug
      AND redirect.to_slug = NEW.slug
  ) THEN
    RAISE EXCEPTION 'published slugs require a redirect record before they change';
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER prepkit_categories_slug_guard BEFORE UPDATE OF slug ON prepkit_categories FOR EACH ROW EXECUTE FUNCTION prepkit_enforce_published_slug_redirect();
CREATE TRIGGER prepkit_topics_slug_guard BEFORE UPDATE OF slug ON prepkit_topics FOR EACH ROW EXECUTE FUNCTION prepkit_enforce_published_slug_redirect();
CREATE TRIGGER prepkit_roles_slug_guard BEFORE UPDATE OF slug ON prepkit_roles FOR EACH ROW EXECUTE FUNCTION prepkit_enforce_published_slug_redirect();
CREATE TRIGGER prepkit_languages_slug_guard BEFORE UPDATE OF slug ON prepkit_languages FOR EACH ROW EXECUTE FUNCTION prepkit_enforce_published_slug_redirect();
CREATE TRIGGER prepkit_difficulty_levels_slug_guard BEFORE UPDATE OF slug ON prepkit_difficulty_levels FOR EACH ROW EXECUTE FUNCTION prepkit_enforce_published_slug_redirect();
CREATE TRIGGER prepkit_listing_types_slug_guard BEFORE UPDATE OF slug ON prepkit_listing_types FOR EACH ROW EXECUTE FUNCTION prepkit_enforce_published_slug_redirect();
