"use client";

import * as DropdownMenuPrimitive from "@radix-ui/react-dropdown-menu";
import { Check, Monitor, Moon, Sun } from "lucide-react";
import { useTranslations } from "next-intl";
import { useTheme } from "next-themes";
import { useId } from "react";

import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";

import { pkButtonVariants } from "../button";
import { PkRadio } from "../choice";
import { ClientButton, useHydrated } from "../hydration";

/** Prompt 62 P1-2: the three choices, in menu order. */
export const THEME_CHOICES = ["light", "dark", "system"] as const;
export type ThemeChoice = (typeof THEME_CHOICES)[number];

const ICONS = { light: Sun, dark: Moon, system: Monitor } as const;

/** next-themes stores the choice; anything unknown counts as "system". */
function useThemeChoice(): [ThemeChoice | null, (next: ThemeChoice) => void] {
  const { theme, setTheme } = useTheme();
  const hydrated = useHydrated();
  const current: ThemeChoice | null = hydrated
    ? THEME_CHOICES.includes(theme as ThemeChoice)
      ? (theme as ThemeChoice)
      : "system"
    : null;
  return [current, setTheme];
}

/**
 * Header theme menu: Light, Dark or System (follows `prefers-color-scheme`).
 * The inline next-themes script (nonce'd in `providers.tsx`) puts the class
 * on `<html>` before first paint, so no choice flashes the other theme. The
 * trigger shows the theme in effect; until hydration it is the shared busy
 * gate, because only the browser knows the stored choice.
 */
export function PublicThemeToggle({ className }: { className?: string }) {
  const t = useTranslations("theme");
  const [current, setTheme] = useThemeChoice();
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <ClientButton
          aria-label={t("toggle")}
          className={cn(
            pkButtonVariants({ variant: "ghost", size: "icon" }),
            "text-pk-ink-muted hover:text-pk-ink [&_svg]:size-5",
            className,
          )}
        >
          <Sun aria-hidden className="block dark:hidden" />
          <Moon aria-hidden className="hidden dark:block" />
        </ClientButton>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="end"
        data-pk-portal
        className="pk-root min-w-[11rem] border-pk-line bg-pk-surface"
      >
        <DropdownMenuPrimitive.RadioGroup
          value={current ?? undefined}
          onValueChange={(value) => setTheme(value as ThemeChoice)}
        >
          {THEME_CHOICES.map((choice) => {
            const Icon = ICONS[choice];
            return (
              <DropdownMenuPrimitive.RadioItem
                key={choice}
                value={choice}
                className="flex min-h-11 cursor-pointer select-none items-center gap-2 rounded-sm px-2 text-sm text-pk-ink outline-none focus:bg-pk-sunken data-[highlighted]:bg-pk-sunken data-[state=checked]:font-semibold"
              >
                <Icon aria-hidden className="size-4 text-pk-ink-muted" />
                <span className="me-auto">{t(choice)}</span>
                <DropdownMenuPrimitive.ItemIndicator>
                  <Check aria-hidden className="size-4 text-pk-accent-text" />
                </DropdownMenuPrimitive.ItemIndicator>
              </DropdownMenuPrimitive.RadioItem>
            );
          })}
        </DropdownMenuPrimitive.RadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export { PublicThemeToggle as PkThemeToggle };

/**
 * The same three choices as native radios, for Settings and the mobile
 * menu. Before hydration they render disabled (the choice is stored in the
 * browser) and nothing is checked.
 */
export function PkThemeRadios({
  legend,
  className,
  legendClassName,
}: {
  legend: string;
  className?: string;
  legendClassName?: string;
}) {
  const t = useTranslations("theme");
  const [current, setTheme] = useThemeChoice();
  const name = useId();
  return (
    <fieldset className={cn("flex flex-col", className)}>
      <legend
        className={cn("text-sm font-medium text-pk-ink", legendClassName)}
      >
        {legend}
      </legend>
      {THEME_CHOICES.map((choice) => (
        <PkRadio
          key={choice}
          name={name}
          value={choice}
          label={t(choice)}
          checked={current === choice}
          disabled={current === null}
          onChange={() => setTheme(choice)}
        />
      ))}
    </fieldset>
  );
}
