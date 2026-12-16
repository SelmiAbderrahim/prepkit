import "server-only";

import { type PrepkitFeature, isFeatureOn } from "@/lib/prepkit/features";

/** A switched-off feature behaves as if it did not exist. */
export class FeatureOffError extends Error {
  constructor(readonly feature: PrepkitFeature) {
    super("notFound");
    this.name = "FeatureOffError";
  }
}

export function requireFeature(feature: PrepkitFeature): void {
  if (!isFeatureOn(feature)) throw new FeatureOffError(feature);
}
