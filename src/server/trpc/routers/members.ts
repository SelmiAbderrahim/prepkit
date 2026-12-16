import { z } from "zod";

import {
  type FeatureFlags,
  PREPKIT_FEATURES,
  featureFlags,
} from "@/lib/prepkit/features";

import { createTRPCRouter, protectedProcedure } from "../init";

/** `members.*`: what the signed-in member may open. */

const accessOutput = z.object({
  features: z.custom<FeatureFlags>((value) =>
    PREPKIT_FEATURES.every(
      (key) => typeof (value as FeatureFlags | null)?.[key] === "boolean",
    ),
  ),
});

export const membersRouter = createTRPCRouter({
  /** The feature switches that are on for this deployment. */
  access: protectedProcedure
    .output(accessOutput)
    .query(() => ({ features: featureFlags() })),
});
