CREATE TABLE "prepkit_member_roadmap_listings" (
	"user_id" uuid NOT NULL,
	"roadmap_id" uuid NOT NULL,
	"listing_id" uuid NOT NULL,
	"created_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "prepkit_member_roadmap_listings_user_id_roadmap_id_listing_id_pk" PRIMARY KEY("user_id","roadmap_id","listing_id")
);
--> statement-breakpoint
ALTER TABLE "prepkit_member_roadmap_listings" ADD CONSTRAINT "prepkit_member_roadmap_listings_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "prepkit_member_roadmap_listings" ADD CONSTRAINT "prepkit_member_roadmap_listings_roadmap_id_prepkit_roadmaps_id_fk" FOREIGN KEY ("roadmap_id") REFERENCES "public"."prepkit_roadmaps"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "prepkit_member_roadmap_listings" ADD CONSTRAINT "prepkit_member_roadmap_listings_listing_id_prepkit_listings_id_fk" FOREIGN KEY ("listing_id") REFERENCES "public"."prepkit_listings"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "prepkit_member_roadmap_listings_listing_idx" ON "prepkit_member_roadmap_listings" USING btree ("user_id","listing_id");