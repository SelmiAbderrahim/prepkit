"use client";

// Prompt 71 P7.4: the public pages' part of "Guide me". The public pages render the same HTML for every visitor, so
// this island only checks, after hydration, whether a signed-in member has a guide running on this device (a step
// on `/search`, a resource, a roadmap, flashcards or `/submit`). Only then does it load the mount and the runtime;
// it never draws the launcher and never reads a deep link here.
import { Suspense, lazy, useEffect, useState } from "react";

import { useSession } from "@/lib/auth-client";
import type { Locale } from "@/lib/i18n/config";
import { guideRunIsStored } from "@/lib/prepkit/guide/launcher-storage";
import type { GuideFeatures } from "@/lib/prepkit/guide/topics";

const GuideMount = lazy(() =>
  import("./guide-mount").then((module) => ({ default: module.GuideMount })),
);

export function GuideResume({
  locale,
  features,
}: {
  locale: Locale;
  features: GuideFeatures;
}) {
  const session = useSession();
  const userId = session.data?.user?.id ?? null;
  const [running, setRunning] = useState(false);
  useEffect(() => {
    setRunning(Boolean(userId && guideRunIsStored(userId)));
  }, [userId]);
  if (!userId || !running) return null;
  return (
    <Suspense fallback={null}>
      <GuideMount
        userId={userId}
        locale={locale}
        features={features}
        label=""
        name=""
        launcher={false}
        deepLinks={false}
      />
    </Suspense>
  );
}
