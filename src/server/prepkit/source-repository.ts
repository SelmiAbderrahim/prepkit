import "server-only";

import { unstable_cache } from "next/cache";
import { cache } from "react";

import { env } from "@/lib/env";

/**
 * The public source repository, read from `PREPKIT_SOURCE_REPOSITORY_URL`.
 * Nothing renders until the operator sets it. For a github.com URL the
 * star count comes from GitHub's public REST API, cached for an hour and
 * read with a short timeout; any failure leaves the count out rather than
 * showing a stale or invented number.
 */
export type SourceRepository = {
  url: string;
  /** "owner/name" for a GitHub repository, else null. */
  github: string | null;
  stars: number | null;
  /** Last repository push, from GitHub; omitted when unavailable. */
  updatedAt?: string;
};

const GITHUB_PATH =
  /^\/([A-Za-z0-9-]{1,39})\/([A-Za-z0-9._-]{1,100}?)(?:\.git)?\/?$/;

export function githubSlug(url: string): string | null {
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== "https:" || parsed.hostname !== "github.com")
      return null;
    const match = GITHUB_PATH.exec(parsed.pathname);
    return match ? `${match[1]}/${match[2]}` : null;
  } catch {
    return null;
  }
}

const cachedMetadata = unstable_cache(
  async (
    slug: string,
  ): Promise<{ stars: number | null; updatedAt?: string }> => {
    const response = await fetch(`https://api.github.com/repos/${slug}`, {
      headers: {
        accept: "application/vnd.github+json",
        "x-github-api-version": "2022-11-28",
      },
      signal: AbortSignal.timeout(2000),
      cache: "no-store",
    });
    if (!response.ok) return { stars: null };
    const body = (await response.json()) as {
      stargazers_count?: unknown;
      pushed_at?: unknown;
    };
    const stars = body.stargazers_count;
    const pushedAt =
      typeof body.pushed_at === "string" ? new Date(body.pushed_at) : null;
    return {
      stars:
        typeof stars === "number" && Number.isInteger(stars) && stars >= 0
          ? stars
          : null,
      ...(pushedAt && Number.isFinite(pushedAt.getTime())
        ? { updatedAt: pushedAt.toISOString() }
        : {}),
    };
  },
  ["prepkit:source-repository:metadata:v2"],
  { revalidate: 3600 },
);

export const sourceRepository = cache(
  async (): Promise<SourceRepository | null> => {
    const url = env.PREPKIT_SOURCE_REPOSITORY_URL;
    if (!url) return null;
    const github = githubSlug(url);
    let metadata: { stars: number | null; updatedAt?: string } = {
      stars: null,
    };
    if (github) {
      try {
        metadata = await cachedMetadata(github);
      } catch {
        metadata = { stars: null };
      }
    }
    return { url, github, ...metadata };
  },
);
