"use client";

import { useEffect, useState } from "react";

/**
 * Read `token` from the URL fragment after hydration. Fragments are never
 * sent to a server, logged by proxies, or leaked in a referrer, which is
 * why private newsletter and submission links carry their token there.
 * `undefined` means "not read yet"; `null` means "no token in the link".
 */
export function useFragmentToken(): string | null | undefined {
  const [token, setToken] = useState<string | null | undefined>(undefined);
  useEffect(() => {
    const read = () => {
      const params = new URLSearchParams(window.location.hash.slice(1));
      const value = params.get("token");
      setToken(
        value && value.length >= 20 && value.length <= 512 ? value : null,
      );
    };
    read();
    window.addEventListener("hashchange", read);
    return () => window.removeEventListener("hashchange", read);
  }, []);
  return token;
}
