import "../styles/globals.css";
import { LocaleMessages } from "@/components/locale-messages";
import { NotFoundPanel } from "@/components/prepkit/shell/not-found-panel";
import { PublicHeader } from "@/components/prepkit/shell/public-header";
import { SkipToContent } from "@/components/prepkit/shell/skip-to-content";
import { SlimFooter } from "@/components/prepkit/shell/slim-footer";
import { Providers } from "@/components/providers";
import { uiFont } from "@/lib/fonts";
import { prepkitClientMessages } from "@/lib/i18n/client-messages";
import { localeConfigs, parseLocale } from "@/lib/i18n/config";
import { notFoundMetadata } from "@/lib/prepkit/not-found-metadata";
import { PREPKIT_PATH_HEADER } from "@/lib/prepkit/request-path";
import { NONCE_HEADER } from "@/lib/security/csp";
import { getShellViewer } from "@/server/prepkit/shell-viewer";
import type { Metadata } from "next";
import {
  getMessages,
  getTranslations,
  setRequestLocale,
} from "next-intl/server";
import { headers } from "next/headers";

/** Prompt 70 P3-7: the same localized title as every other 404. */
export async function generateMetadata(): Promise<Metadata> {
  const path = (await headers()).get(PREPKIT_PATH_HEADER);
  return notFoundMetadata(parseLocale(path?.split("/")[1]));
}

// The root layout is dynamic ([locale]). Unmatched URLs never enter it, so
// this document rebuilds the same shell: the UI font variable, the nonce'd
// theme provider (no light flash in dark mode), the client catalog, and the
// public header and footer around the shared 404 body.
export default async function GlobalNotFound() {
  const requestHeaders = await headers();
  const path = requestHeaders.get(PREPKIT_PATH_HEADER);
  const locale = parseLocale(path?.split("/")[1]);
  setRequestLocale(locale);
  const nonce = requestHeaders.get(NONCE_HEADER) ?? undefined;
  const [messages, shell, viewer] = await Promise.all([
    getMessages({ locale }),
    getTranslations({ locale, namespace: "prepkit.shell" }),
    getShellViewer(),
  ]);
  const cfg = localeConfigs[locale];
  return (
    <html
      lang={cfg.tag}
      dir={cfg.dir}
      className={uiFont.variable}
      suppressHydrationWarning
    >
      <body className="font-sans">
        <LocaleMessages
          locale={locale}
          messages={prepkitClientMessages(messages)}
        >
          <Providers nonce={nonce}>
            <div className="pk-root flex min-h-screen flex-col">
              <SkipToContent label={shell("skipToContent")} />
              {await PublicHeader({ locale, viewer })}
              {
                await NotFoundPanel({
                  locale,
                  signedIn: viewer.status === "member",
                })
              }
              {await SlimFooter({ locale })}
            </div>
          </Providers>
        </LocaleMessages>
      </body>
    </html>
  );
}
