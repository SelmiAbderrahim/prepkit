import { sitemapShard } from "@/server/prepkit/seo-sitemap";
export const dynamic = "force-dynamic";
export async function GET(
  _request: Request,
  { params }: { params: Promise<{ shard: string }> },
) {
  return sitemapShard((await params).shard);
}
