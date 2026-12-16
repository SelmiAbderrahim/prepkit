import { describe, expect, it } from "vitest";

import en from "../../../messages/en.json";
import { CATEGORY_REGISTRY } from "../prepkit/registries";
import { LISTING_TYPE_LABEL_KEYS } from "../prepkit/taxonomy-labels";
import {
  accountClientMessages,
  prepkitClientMessages,
} from "./client-messages";

describe("client message catalog boundaries", () => {
  it("keeps only the namespaces a client component reads", () => {
    expect(
      prepkitClientMessages({
        common: { ok: "ok" },
        errors: { generic: "g", internal: "i", tryAgain: "t", hidden: "no" },
        secretServerCopy: { value: "no" },
        prepkit: {
          account: { label: "a" },
          directory: { label: "d" },
          search: { label: "s" },
          shell: { boundary: { loading: "l" }, hidden: "no" },
          ui: { listing: { label: "l" }, tier: { label: "t" }, hidden: "no" },
        },
      }),
    ).toMatchObject({
      errors: { generic: "g", internal: "i", tryAgain: "t" },
      prepkit: {
        shell: { boundary: { loading: "l" } },
      },
    });
    // Prompt 70 P1-2: the account screens bring their own catalog.
    expect(
      (
        prepkitClientMessages({ prepkit: { account: { label: "a" } } })
          .prepkit as Record<string, unknown>
      ).account,
    ).toBeUndefined();
    expect(
      (
        accountClientMessages({ prepkit: { account: { label: "a" } } })
          .prepkit as Record<string, unknown>
      ).account,
    ).toEqual({ label: "a" });
    expect(
      prepkitClientMessages({
        ui: { loading: "Loading", unread: "server copy" },
      }).ui,
    ).toEqual({ loading: "Loading" });
    expect(
      prepkitClientMessages({ prepkit: "invalid", errors: null as never }),
    ).toEqual({
      // Prompt 70 P1-1: `ui` is a picked list.
      theme: {},
      ui: {},
      errors: {},
      prepkit: {
        directory: {},
        search: {},
        registries: { categories: {}, listingTypes: {} },
        shell: { nav: {}, footer: {} },
        // Prompt 70 P1-2: the 404 boundaries' policy links and slim footer.
        legal: {
          ui: {},
          pages: {
            contact: {},
            privacy: {},
            terms: {},
            cookies: {},
            "do-not-sell": {},
            // Prompt 71 P2.3: the slim footer links the legal notice.
            "legal-notice": {},
          },
        },
        ui: {},
      },
    });
  });

  it("sends only the directory and search keys a client reads (prompt 70 P1-2)", () => {
    const client = prepkitClientMessages({
      prepkit: {
        directory: { featured: "Featured", heroTitle: "server copy" },
        search: { retry: "Retry", metaDescription: "server copy" },
      },
    });
    expect(client.prepkit).toMatchObject({
      directory: { featured: "Featured" },
      search: { retry: "Retry" },
    });
    expect(JSON.stringify(client)).not.toContain("server copy");
  });

  it("carries the registry labels the instant search results read (prompt 62 V.1)", () => {
    const client = prepkitClientMessages(en as never);
    const lookup = (key: string) =>
      key
        .split(".")
        .reduce<unknown>(
          (node, part) =>
            node && typeof node === "object"
              ? (node as Record<string, unknown>)[part]
              : undefined,
          client,
        );
    for (const key of Object.values(LISTING_TYPE_LABEL_KEYS))
      expect(typeof lookup(key), key).toBe("string");
    for (const entry of CATEGORY_REGISTRY)
      expect(typeof lookup(entry.nameKey), entry.nameKey).toBe("string");
    // Only the names: category descriptions stay on the server.
    const categories = (
      client.prepkit as { registries: { categories: Record<string, object> } }
    ).registries.categories;
    for (const value of Object.values(categories))
      expect(Object.keys(value)).toEqual(["name"]);
  });
});
