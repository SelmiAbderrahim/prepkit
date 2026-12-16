"use client";

import { cn } from "@/lib/utils";
import { useTranslations } from "next-intl";
import * as React from "react";

type ToastItem = { id: number; message: string };

type ToastContextValue = {
  toast: (message: string) => void;
};

const ToastContext = React.createContext<ToastContextValue | null>(null);

export function useToast(): ToastContextValue {
  const ctx = React.useContext(ToastContext);
  if (!ctx) {
    throw new Error("useToast must be used within <ToastProvider>");
  }
  return ctx;
}

export type ToastProviderProps = {
  children: React.ReactNode;
  /** How long each toast stays visible, ms. */
  durationMs?: number;
};

let nextToastId = 0;

export function ToastProvider({
  children,
  durationMs = 2200,
}: ToastProviderProps) {
  const [items, setItems] = React.useState<ToastItem[]>([]);
  const t = useTranslations("ui");

  const toast = React.useCallback(
    (message: string) => {
      const id = ++nextToastId;
      setItems((prev) => [...prev, { id, message }]);
      window.setTimeout(() => {
        setItems((prev) => prev.filter((t) => t.id !== id));
      }, durationMs);
    },
    [durationMs],
  );

  const value = React.useMemo(() => ({ toast }), [toast]);

  return (
    <ToastContext.Provider value={value}>
      {children}
      <section
        aria-live="polite"
        aria-label={t("notifications")}
        // Prompt 62 SF.6: one placement for every toast, set in globals.css
        // (`.pk-toast-region`): the inline-end bottom corner, above the
        // member tab bar and clear of the sidebar, mirrored in RTL.
        className="pk-toast-region"
      >
        {items.map((t) => (
          <output
            key={t.id}
            className={cn(
              "pk-root rounded-pk border border-pk-line bg-pk-ink px-4 py-3 text-sm font-medium text-pk-surface shadow-pk-md",
              "opacity-100 transition-opacity duration-200 motion-reduce:transition-none",
            )}
          >
            {t.message}
          </output>
        ))}
      </section>
    </ToastContext.Provider>
  );
}
