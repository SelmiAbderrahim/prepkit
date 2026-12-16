import en from "@/../messages/en.json";
import { siteConfig } from "@/lib/seo/site";
export function GET() {
  // Deliberately allowlisted first-party copy only. No directory descriptions,
  // question bodies, source notices, licensed text or member content.
  const landing = en.prepkit.landing;
  return new Response(
    [
      "# PrepKit",
      "",
      landing.hero.answer,
      "",
      `Browse: ${siteConfig.url}/en/browse`,
      `Curation policy: ${siteConfig.url}/en/legal/editorial`,
      `AI-policy methodology: ${siteConfig.url}/en/legal/ai-policy`,
      "",
      en.prepkit.legal.pages.about.sections
        .map((section) => `## ${section.heading}\n\n${section.body}`)
        .join("\n\n"),
      "",
    ].join("\n"),
    { headers: { "Content-Type": "text/plain; charset=utf-8" } },
  );
}
