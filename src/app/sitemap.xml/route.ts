import { sitemapIndex } from "@/server/prepkit/seo-sitemap";
export const revalidate = 0;
export async function GET() {
  return sitemapIndex();
}
