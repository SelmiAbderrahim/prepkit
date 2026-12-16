import { env } from "@/lib/env";
import { SECURITY_EXPIRES } from "@/lib/prepkit/legal";
import { siteConfig } from "@/lib/seo/site";

export const revalidate = 86400;
export function GET() {
  const base = siteConfig.url.replace(/\/$/, "");
  const contact = env.PREPKIT_SECURITY_EMAIL
    ? `mailto:${env.PREPKIT_SECURITY_EMAIL}`
    : `${base}/en/legal/contact`;
  return new Response(
    [
      `Contact: ${contact}`,
      `Expires: ${SECURITY_EXPIRES}`,
      `Canonical: ${base}/.well-known/security.txt`,
      `Policy: ${base}/en/legal/security`,
      "Preferred-Languages: en, es, fr, de, ar, ru, zh, ja",
      "",
    ].join("\n"),
    {
      headers: {
        "Content-Type": "text/plain; charset=utf-8",
        "Cache-Control": "public, max-age=86400",
      },
    },
  );
}
