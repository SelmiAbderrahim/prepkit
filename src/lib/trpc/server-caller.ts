import "server-only";
import { createContext } from "@/server/trpc/context";
import { type AppRouter, createCaller } from "@/server/trpc/root";
import { cache } from "react";

export type { AppRouter };

/**
 * Creates a per-request tRPC caller for use in React Server Components.
 * Cached per-request via React's `cache()` so multiple calls in one render
 * share a single context.
 *
 * Usage in an async Server Component:
 *   const api = await createTRPCApi();
 *   const data = await api.example.hello({ name: "world" });
 */
export const createTRPCApi = cache(async () => {
  const context = await createContext();
  return createCaller(context);
});
