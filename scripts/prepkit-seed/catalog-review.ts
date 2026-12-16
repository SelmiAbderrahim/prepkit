import { z } from "zod";
import { SOURCE_REPOSITORY_REGISTRY } from "../../src/lib/prepkit/registries";
import { SEED_MANIFEST_MAX_RECORDS } from "./import";

export const identity = z.object({
  sourceId: z
    .string()
    .refine((id) => SOURCE_REPOSITORY_REGISTRY.some((s) => s.id === id)),
  sourceKey: z.string().min(1),
  kind: z.enum(["listing", "question", "roadmap"]),
  contentHash: z.string().regex(/^[a-f0-9]{64}$/),
  title: z.string().min(1),
  url: z.string().url(),
});
export const catalogReview = z
  .object({
    version: z.literal(1),
    entries: z
      .array(
        identity
          .extend({
            review: z
              .object({
                status: z.enum(["pending", "approved", "rejected"]),
                reason: z.string().min(3).max(500),
              })
              .strict(),
            link: z
              .object({
                url: z.string().url(),
                checkedAt: z.string().datetime(),
                status: z.enum(["healthy", "moved", "broken", "unverified"]),
                httpStatus: z.number().int().nullable(),
                reviewRequired: z.boolean(),
              })
              .strict()
              .nullable(),
          })
          .strict(),
      )
      .max(SEED_MANIFEST_MAX_RECORDS),
  })
  .strict();
export type CatalogReview = z.infer<typeof catalogReview>;
export type Identity = z.infer<typeof identity>;
