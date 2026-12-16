import type * as React from "react";

import { cn } from "@/lib/utils";

import { AccountMessages } from "./account-messages";

/**
 * Centered column shared by the account-access screens. With `aside`, the
 * frame splits from `lg`: the form on the start side, the aside (a value
 * recap) on the end side; on phones the aside follows the form.
 */
export function AccountFrame({
  title,
  intro,
  aside,
  children,
}: {
  title: string;
  intro?: React.ReactNode;
  aside?: React.ReactNode;
  children: React.ReactNode;
}) {
  const column = (
    <div className="flex w-full max-w-md flex-col gap-6">
      <div className="flex flex-col gap-2">
        <h1 className="text-2xl font-semibold tracking-tight text-pk-ink">
          {title}
        </h1>
        {intro ? (
          <div className="text-sm text-pk-ink-muted">{intro}</div>
        ) : null}
      </div>
      {children}
    </div>
  );
  return (
    <AccountMessages>
      <main
        id="main-content"
        tabIndex={-1}
        className={cn(
          "mx-auto flex w-full flex-1 flex-col gap-10 px-4 py-10 outline-none sm:py-14",
          aside
            ? "max-w-5xl lg:grid lg:grid-cols-2 lg:items-start lg:gap-16"
            : "max-w-md",
        )}
      >
        {column}
        {aside ? (
          <div className="w-full max-w-md lg:max-w-none">{aside}</div>
        ) : null}
      </main>
    </AccountMessages>
  );
}
