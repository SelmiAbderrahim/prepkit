-- Prompt 60: reviewed listing editorial. Columns first, then rebuild the
-- generated search vector (PostgreSQL 16 cannot alter a generation
-- expression in place) and its GIN index.
ALTER TABLE "prepkit_listings" ADD COLUMN "editorial" jsonb;--> statement-breakpoint
ALTER TABLE "prepkit_listings" ADD COLUMN "editorial_search" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "prepkit_listings" DROP COLUMN "search_vector";--> statement-breakpoint
ALTER TABLE "prepkit_listings" ADD COLUMN "search_vector" "tsvector" GENERATED ALWAYS AS (setweight(to_tsvector('simple'::regconfig, title), 'A') || setweight(to_tsvector('simple'::regconfig, taxonomy_text), 'B') || setweight(to_tsvector('simple'::regconfig, description), 'C') || setweight(to_tsvector('simple'::regconfig, editorial_search), 'D')) STORED;--> statement-breakpoint
CREATE INDEX "prepkit_listings_search_idx" ON "prepkit_listings" USING gin ("search_vector");--> statement-breakpoint
ALTER TABLE "prepkit_listings" ADD CONSTRAINT "prepkit_listings_editorial_check" CHECK (("prepkit_listings"."editorial" is null and "prepkit_listings"."editorial_search" = '') or (jsonb_typeof("prepkit_listings"."editorial") = 'object' and "prepkit_listings"."editorial"->>'sourceContentHash' ~ '^[a-f0-9]{64}$' and length("prepkit_listings"."editorial_search") <= 4000));
