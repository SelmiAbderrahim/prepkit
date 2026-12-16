import { siteConfig } from "@/lib/seo/site";
import type { MetadataRoute } from "next";

export default function robots(): MetadataRoute.Robots {
  const base = siteConfig.url;
  return {
    rules: [
      {
        userAgent: [
          "*",
          "GPTBot",
          "OAI-SearchBot",
          "ClaudeBot",
          "PerplexityBot",
          "Google-Extended",
        ],
        allow: "/",
        // App routes are locale-prefixed (`/en/member`), so a bare
        // `/member` prefix rule never matches. These pages also carry
        // `robots: noindex` — this is defence in depth.
        disallow: [
          "/api/",
          "/*?*cursor=",
          "/*?*sort=",
          "/*?*category=",
          "/*?*type=",
          "/*?*topic=",
          "/*?*role=",
          "/*?*company=",
          "/*?*difficulty=",
          "/*?*price=",
          "/*?*language=",
          // Prompt 61: directory entity-kind views (`/search?kind=roadmap`).
          "/*?*kind=",
          // Prompt 61: question index practice-mode filter and page number.
          "/*?*mode=",
          "/*?*page=",
          // Prompt 61 P4.2: company AI-policy filter views.
          "/*?*policy=",
          "/*/member",
          "/*/sign-in",
          "/*/sign-out",
          "/*/session-expired",
        ],
      },
    ],
    sitemap: [`${base}/sitemap.xml`],
    host: base,
  };
}
