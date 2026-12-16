CREATE TABLE "prepkit_directory_pages" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"family" text NOT NULL,
	"slug" text NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"editorial" jsonb NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "prepkit_directory_pages_family_check" CHECK ("prepkit_directory_pages"."family" in ('best','role','topic','company','language')),
	CONSTRAINT "prepkit_directory_pages_status_check" CHECK ("prepkit_directory_pages"."status" in ('pending','approved','retired')),
	CONSTRAINT "prepkit_directory_pages_slug_check" CHECK ("prepkit_directory_pages"."slug" ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and length("prepkit_directory_pages"."slug") <= 80)
);
--> statement-breakpoint
CREATE UNIQUE INDEX "prepkit_directory_pages_path_idx" ON "prepkit_directory_pages" USING btree ("family","slug");