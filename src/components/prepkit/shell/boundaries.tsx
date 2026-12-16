"use client";

import { useTranslations } from "next-intl";
import Link from "next/link";
import * as React from "react";

import {
  type ShellName,
  reportShellError,
} from "@/lib/prepkit/shell-telemetry";

import { PkButton, pkButtonVariants } from "../button";
import { StatePanel } from "../state-panel";

/**
 * Recoverable error view shared by each shell's `error.tsx`. It reports a
 * PII-safe record, offers a retry, and links to that shell's own home, so a
 * return path never crosses into another role's area. The raw error message
 * is never rendered.
 */
export function ShellErrorView({
  shell,
  digest,
  reset,
  homeHref,
  homeLabel,
}: {
  shell: ShellName;
  digest?: string;
  reset: () => void;
  homeHref: string;
  homeLabel: string;
}) {
  const t = useTranslations("prepkit.shell.boundary");
  const reported = React.useRef(false);
  React.useEffect(() => {
    if (reported.current) return;
    reported.current = true;
    reportShellError(shell, digest);
  }, [shell, digest]);

  return (
    <div className="mx-auto w-full max-w-pk-content px-4 py-10 sm:px-6">
      <StatePanel
        kind="error"
        live
        headingLevel={1}
        title={t("errorTitle")}
        body={t("errorBody")}
        primaryAction={
          <PkButton type="button" onClick={reset}>
            {t("retry")}
          </PkButton>
        }
        secondaryAction={
          <Link
            href={homeHref}
            className={pkButtonVariants({ variant: "secondary" })}
          >
            {homeLabel}
          </Link>
        }
      />
    </div>
  );
}
