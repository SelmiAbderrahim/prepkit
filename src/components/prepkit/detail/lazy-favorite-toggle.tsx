"use client";

import { useTranslations } from "next-intl";
import {
  type ComponentProps,
  Suspense,
  lazy,
  useEffect,
  useState,
} from "react";

import { pkButtonVariants } from "../button";
import { ClientButton } from "../hydration";
import type { FavoriteToggle as FavoriteToggleType } from "./favorite-toggle";

type Props = Omit<ComponentProps<typeof FavoriteToggleType>, "compact">;

const FavoriteToggle = lazy(() =>
  import("./favorite-toggle").then((module) => ({
    default: module.FavoriteToggle,
  })),
);

/**
 * Prompt 62 P0-4: the compact save toggle for result lists. The real
 * toggle brings the session client, tRPC hooks, and guest storage, and a
 * results page renders one per card; loading it after hydration keeps that
 * code and its per-card work off the path to an interactive page. Until it
 * arrives the server renders the same icon button, disabled and busy, which
 * is also the real toggle's first state while it checks the session. The
 * chunk is requested when the browser is first idle after hydration, so a
 * click right after the page becomes interactive is not queued behind it.
 */
export function LazyFavoriteToggle(props: Props) {
  const ready = useIdleAfterHydration();
  const placeholder = <FavoritePlaceholder title={props.title} />;
  if (!ready) return placeholder;
  return (
    <Suspense fallback={placeholder}>
      <FavoriteToggle {...props} compact />
    </Suspense>
  );
}

function useIdleAfterHydration(): boolean {
  const [ready, setReady] = useState(false);
  useEffect(() => {
    if (typeof window.requestIdleCallback === "function") {
      const id = window.requestIdleCallback(() => setReady(true), {
        timeout: 2_000,
      });
      return () => window.cancelIdleCallback(id);
    }
    const id = window.setTimeout(() => setReady(true), 200);
    return () => window.clearTimeout(id);
  }, []);
  return ready;
}

function FavoritePlaceholder({ title }: { title: string }) {
  const t = useTranslations("prepkit.detail.actions.favorite");
  return (
    <div className="flex flex-col" data-pk-favorite-placeholder>
      <ClientButton
        busy
        className={pkButtonVariants({ variant: "secondary", size: "icon" })}
      >
        {/* Prompt 70 P1-1: a CSS icon, not SVG markup in every card. */}
        <span aria-hidden className="pk-icon pk-icon-bookmark size-4" />
        <span className="sr-only">{t("save")}</span>
        <span className="sr-only" lang="en" dir="auto">
          {" "}
          {title}
        </span>
      </ClientButton>
    </div>
  );
}
