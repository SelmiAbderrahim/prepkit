"use client";

// Prompt 71 P7.4: the live guide's part of the member pages' eager bundle (ported from Pulsy
// `components/guide/guide-mount.tsx`): the "Guide me" button, the `?guide=<id>` deep link and the lazy load of
// everything else. It reads only the bridge and this device's small records; the runtime, the guides, the topics and
// the words load with `guide-host` on the first request, a stored run or a deep link.
import { usePathname, useSearchParams } from "next/navigation";
import {
  Component,
  type ComponentType,
  type ReactNode,
  Suspense,
  lazy,
  useEffect,
  useState,
} from "react";

import type { Locale } from "@/lib/i18n/config";
import {
  provideGuideSearch,
  requestGuide,
  requestGuidePicker,
  stopGuideTypeAhead,
  takeGuideRequest,
  useGuideBusy,
  useGuideLauncherHidden,
  useGuideRequest,
} from "@/lib/prepkit/guide/bridge";
import { GUIDE_LINK_PARAM, guideLinkValue } from "@/lib/prepkit/guide/entry";
import { isLiveGuideId } from "@/lib/prepkit/guide/ids";
import {
  GUIDE_LAUNCHER_EVENT,
  guideRunIsStored,
  readGuideLauncherShown,
} from "@/lib/prepkit/guide/launcher-storage";
import type { GuideFeatures } from "@/lib/prepkit/guide/topics";

import { GuideLauncher } from "./guide-launcher";

const loadHost = () => import("./guide-host");
type HostComponent = ComponentType<{
  userId: string;
  locale: Locale;
  features: GuideFeatures;
}>;

export interface GuideMountProps {
  userId: string;
  locale: Locale;
  features: GuideFeatures;
  /** Server-rendered words: the launcher never waits for the guide's catalog. */
  label: string;
  name: string;
  /** Whether this mount draws the launcher (member pages); the public pages only resume a stored run. */
  launcher?: boolean;
  /** Whether a `?guide=<id>` link on this page starts a guide (member pages only). */
  deepLinks?: boolean;
}

export function GuideMount({
  userId,
  locale,
  features,
  label,
  name,
  launcher = true,
  deepLinks = true,
}: GuideMountProps) {
  const pathname = usePathname();
  const search = useSearchParams();
  const request = useGuideRequest();
  const busy = useGuideBusy();
  const hidden = useGuideLauncherHidden();
  const [wanted, setWanted] = useState(false);
  const [shown, setShown] = useState(false);
  // `lazy` keeps a failed import: after a failure the next request loads through a fresh one.
  const [Host, setHost] = useState<HostComponent>(() => lazy(loadHost));

  // This device's copy of the preference, and a stored run to resume, read after hydration.
  useEffect(() => {
    setShown(readGuideLauncherShown(userId));
    if (guideRunIsStored(userId)) setWanted(true);
    const onChange = (event: Event) =>
      setShown(
        (event as CustomEvent<{ launcher?: boolean }>).detail?.launcher !==
          false,
      );
    window.addEventListener(GUIDE_LAUNCHER_EVENT, onChange);
    return () => window.removeEventListener(GUIDE_LAUNCHER_EVENT, onChange);
  }, [userId]);

  // `?guide=<id>`: taken out of the address at once and started by the runtime once it has loaded.
  const linked = deepLinks
    ? guideLinkValue(search.get(GUIDE_LINK_PARAM))
    : undefined;
  useEffect(() => {
    if (!linked) return;
    if (isLiveGuideId(linked)) {
      requestGuide(linked, "deep_link");
      setWanted(true);
    }
    // The native history API (which Next keeps in sync with `useSearchParams`) rather than `router.replace`:
    // dropping one query parameter needs no server round trip, and a pending RSC fetch for the replace held the
    // whole update, so the guide sometimes never started.
    const rest = new URLSearchParams(search.toString());
    rest.delete(GUIDE_LINK_PARAM);
    const query = rest.toString();
    window.history.replaceState(
      window.history.state,
      "",
      `${query ? `${pathname}?${query}` : pathname}${window.location.hash}`,
    );
  }, [linked, pathname, search]);

  // The palette's "Guides" group: its rows load with the lazy chunk the first time the palette opens.
  useEffect(() => {
    provideGuideSearch(() =>
      loadHost().then((host) => host.loadGuideSearchRows(locale, features)),
    );
    return () => provideGuideSearch(null);
  }, [locale, features]);

  useEffect(() => {
    if (request) setWanted(true);
  }, [request]);

  const warm = () => {
    void loadHost()
      .then((host) => host.warmGuideWords(locale))
      .catch(() => undefined);
  };
  return (
    <>
      {launcher && shown && !busy && !hidden ? (
        <GuideLauncher
          label={label}
          name={name}
          onOpen={requestGuidePicker}
          onWarm={warm}
        />
      ) : null}
      {wanted ? (
        <GuideLoadBoundary
          onFail={() => {
            takeGuideRequest();
            setWanted(false);
            setHost(() => lazy(loadHost));
          }}
        >
          <Suspense fallback={null}>
            <Host userId={userId} locale={locale} features={features} />
          </Suspense>
        </GuideLoadBoundary>
      ) : null}
    </>
  );
}

/** The chunk failed to load (offline, a new deploy): nothing is drawn and the next press loads it again. */
class GuideLoadBoundary extends Component<
  { onFail: () => void; children: ReactNode },
  { failed: boolean }
> {
  override state = { failed: false };
  static getDerivedStateFromError(): { failed: boolean } {
    return { failed: true };
  }
  override componentDidCatch(): void {
    stopGuideTypeAhead();
    this.props.onFail();
  }
  override render(): ReactNode {
    return this.state.failed ? null : this.props.children;
  }
}
