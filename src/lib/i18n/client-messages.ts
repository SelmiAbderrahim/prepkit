import type { AbstractIntlMessages } from "next-intl";

import {
  NOT_FOUND_LEGAL_SLUGS,
  SLIM_FOOTER_POLICIES,
} from "@/lib/prepkit/legal";

function pick(messages: AbstractIntlMessages, keys: readonly string[]) {
  return Object.fromEntries(
    Object.entries(messages).filter(([key]) => keys.includes(key)),
  );
}
function namespace(
  value: AbstractIntlMessages[string] | undefined,
): AbstractIntlMessages {
  return typeof value === "object" && value !== null ? value : {};
}

/** Shared chrome and client leaves only: what every page sends. */
export function prepkitClientMessages(
  messages: AbstractIntlMessages,
): AbstractIntlMessages {
  const prepkit = namespace(messages.prepkit);
  return {
    theme: namespace(messages.theme),
    ui: pick(namespace(messages.ui), ["notifications", "loading"]),
    errors: pick(namespace(messages.errors), [
      "generic",
      "internal",
      "tryAgain",
    ]),
    prepkit: {
      // Prompt 70 P1-2: instant search is the only client reader of these
      // two sections; the rest of them is server-rendered copy.
      directory: pick(namespace(prepkit.directory), ["featured"]),
      search: pick(namespace(prepkit.search), [
        "errorTitle",
        "resultCount",
        "resultsHeading",
        "retry",
      ]),
      // Instant search results label each suggestion with its listing type
      // and first category. Category descriptions stay on the server.
      registries: {
        listingTypes: namespace(namespace(prepkit.registries).listingTypes),
        categories: Object.fromEntries(
          Object.entries(
            namespace(namespace(prepkit.registries).categories),
          ).map(([id, value]) => [id, pick(namespace(value), ["name"])]),
        ),
      },
      shell: {
        ...pick(namespace(prepkit.shell), [
          "boundary",
          // Prompt 70 P1-2: the root not-found boundary is a client leaf.
          "notFound",
          "skipToContent",
        ]),
        nav: pick(namespace(namespace(prepkit.shell).nav), ["search"]),
        footer: pick(namespace(namespace(prepkit.shell).footer), ["copyright"]),
      },
      legal: legalLinkMessages(namespace(prepkit.legal)),
      ui: pick(namespace(prepkit.ui), ["listing"]),
    },
  };
}

function legalLinkMessages(legal: AbstractIntlMessages): AbstractIntlMessages {
  const pages = namespace(legal.pages);
  return {
    ui: pick(namespace(legal.ui), ["allPolicies", "legal"]),
    pages: Object.fromEntries(
      [...new Set([...NOT_FOUND_LEGAL_SLUGS, ...SLIM_FOOTER_POLICIES])].map(
        (slug) => [slug, pick(namespace(pages[slug]), ["title"])],
      ),
    ),
  };
}

/**
 * Prompt 70 P1-2: the account screens' client catalog (sign-in, sent,
 * verify, sign-out, session expired, the landing sign-in dialog). The root
 * catalog no longer carries `prepkit.account` to every page.
 */
export function accountClientMessages(
  messages: AbstractIntlMessages,
): AbstractIntlMessages {
  const base = prepkitClientMessages(messages);
  return {
    ...base,
    prepkit: {
      ...namespace(base.prepkit),
      account: namespace(namespace(messages.prepkit).account),
    },
  };
}
