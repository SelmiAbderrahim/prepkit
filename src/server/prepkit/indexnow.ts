import "server-only";
import { createHash, randomUUID } from "node:crypto";
import { env } from "@/lib/env";
import { siteConfig } from "@/lib/seo/site";
import Redis from "ioredis";

async function publicationSnapshot(origin: string) {
  const result: Record<string, string> = {};
  const visited = new Set<string>();
  async function read(url: string) {
    if (visited.has(url)) return;
    if (new URL(url).origin !== origin || visited.size >= 1000)
      throw new Error("Invalid sitemap inventory");
    visited.add(url);
    const response = await fetch(url, {
      redirect: "error",
      signal: AbortSignal.timeout(30000),
    });
    if (!response.ok) throw new Error("Sitemap unavailable");
    const xml = await response.text();
    if (xml.includes("<sitemapindex")) {
      for (const match of xml.matchAll(/<loc>([^<]+)<\/loc>/g)) {
        // Image entries repeat page URLs without their content revision.
        if (!match[1]?.endsWith("/image-sitemap.xml"))
          await read(match[1] as string);
      }
    } else {
      for (const match of xml.matchAll(/<url>([\s\S]*?)<\/url>/g)) {
        const entry = match[1] as string;
        const location = /<loc>([^<]+)<\/loc>/.exec(entry)?.[1];
        if (!location || new URL(location).origin !== origin)
          throw new Error("Invalid sitemap URL");
        result[location] =
          /<lastmod>([^<]+)<\/lastmod>/.exec(entry)?.[1] ?? "static-v1";
      }
    }
  }
  await read(`${origin}/sitemap.xml`);
  if (!Object.keys(result).length)
    throw new Error("Empty publication inventory");
  return result;
}

/** Reconcile committed publication state outside the write request. This also
 * observes CLI ingestion, approval, edits, slug changes and removals. The Redis
 * snapshot and pending set commit together; failed deliveries remain pending.
 */
export async function submitIndexNowChanges() {
  if (!env.PREPKIT_INDEXNOW_KEY) return { state: "unconfigured", submitted: 0 };
  if (!env.REDIS_URL) throw new Error("IndexNow requires durable Redis");
  const origin = new URL(siteConfig.url).origin;
  if (!origin.startsWith("https://"))
    throw new Error("IndexNow requires a public HTTPS origin");
  const redis = new Redis(env.REDIS_URL, { maxRetriesPerRequest: 2 });
  const namespace = `prepkit:indexnow:${createHash("sha256").update(origin).digest("hex")}`;
  const lock = `${namespace}:lock`;
  const owner = randomUUID();
  try {
    if (!(await redis.set(lock, owner, "EX", 600, "NX")))
      return { state: "busy", submitted: 0 };
    const current = await publicationSnapshot(origin);
    const snapshotKey = `${namespace}:snapshot`;
    const pendingKey = `${namespace}:pending`;
    const previous = await redis.hgetall(snapshotKey);
    const changed = new Set(
      [...Object.keys(current), ...Object.keys(previous)].filter(
        (url) => current[url] !== previous[url],
      ),
    );
    // A lease lost during a slow database read must not overwrite another run.
    if ((await redis.get(lock)) !== owner)
      throw new Error("IndexNow lease expired");
    const transaction = redis.multi();
    for (const url of changed)
      transaction.zadd(pendingKey, "NX", Date.now(), url);
    transaction.del(snapshotKey);
    if (Object.keys(current).length) transaction.hset(snapshotKey, current);
    const committed = await transaction.exec();
    if (!committed || committed.some(([error]) => error))
      throw new Error("IndexNow queue commit failed");
    const urls = await redis.zrangebyscore(
      pendingKey,
      0,
      Date.now(),
      "LIMIT",
      0,
      500,
    );
    if (!urls.length) return { state: "idle", submitted: 0 };
    // The queue is internal, but revalidate before allowing any outbound URL.
    if (
      urls.some(
        (url) =>
          new URL(url).origin !== origin ||
          new URL(url).search ||
          !/^\/(en|es|fr|de|ar|ru|zh|ja)(\/|$)/.test(new URL(url).pathname),
      )
    )
      throw new Error("Invalid IndexNow queue URL");
    let accepted = false;
    try {
      const response = await fetch("https://api.indexnow.org/indexnow", {
        method: "POST",
        redirect: "error",
        signal: AbortSignal.timeout(10000),
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          host: new URL(origin).host,
          key: env.PREPKIT_INDEXNOW_KEY,
          keyLocation: `${origin}/indexnow.txt`,
          urlList: urls,
        }),
      });
      accepted = response.status === 200 || response.status === 202;
      await response.body?.cancel();
    } catch {
      /* Retain failed work; never log keys or response bodies. */
    }
    if (accepted) {
      await redis.zrem(pendingKey, ...urls);
      await redis.del(`${namespace}:attempts`);
      return { state: "accepted", submitted: urls.length };
    }
    const attempt = await redis.incr(`${namespace}:attempts`);
    const next =
      Date.now() + Math.min(3600000, 30000 * 2 ** Math.min(attempt, 7));
    await redis.zadd(pendingKey, ...urls.flatMap((url) => [next, url]));
    return { state: "retry", submitted: 0 };
  } finally {
    await redis.eval(
      "if redis.call('get',KEYS[1]) == ARGV[1] then return redis.call('del',KEYS[1]) else return 0 end",
      1,
      lock,
      owner,
    );
    await redis.quit();
  }
}
