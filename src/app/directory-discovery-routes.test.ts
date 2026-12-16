import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ index: vi.fn() }));

vi.mock("@/server/prepkit/directory-pages", () => ({
  directoryIndex: mocks.index,
}));
// Content-depth (2026-12-09): no approved original questions in these cases.
vi.mock("@/server/prepkit/original-questions", () => ({
  readOriginalQuestionDiscovery: async () => [],
}));
vi.mock("next-intl/server", () => ({
  getTranslations:
    async ({ namespace }: { namespace: string }) =>
    (key: string, values?: Record<string, string>) => {
      if (namespace === "prepkit.seo.llms" && key === "sourceLine")
        return `${values?.classification}; source version ${values?.version}; ${values?.license}. See each page for its exact source version, modifications, and notice.`;
      if (namespace === "prepkit.seo.llms" && key === "noReuseGrant")
        return "no reuse grant";
      return `${namespace}.${key}`;
    },
}));
vi.mock("@/lib/prepkit/registries", () => ({
  LICENSE_REGISTRY: [
    { id: "mit", licenseUrl: "https://example.invalid/license" },
  ],
  SOURCE_REPOSITORY_REGISTRY: [
    {
      id: "fixture/source",
      ownerName: "Fixture [Owner]\\\n",
      repositoryUrl: "https://example.invalid/source",
      classification: "EMBED_WITH_ATTRIBUTION",
      lastVerifiedLicenseCommit: "a".repeat(40),
      licenseId: "mit",
    },
    {
      id: "fixture/blocked",
      ownerName: "Blocked fixture",
      repositoryUrl: "https://example.invalid/blocked",
      classification: "UNVERIFIED_BLOCKED",
      lastVerifiedLicenseCommit: "b".repeat(40),
      licenseId: "missing",
    },
  ],
}));

import { GET as sitemap } from "./directory-sitemap.xml/route";
import { GET as llms } from "./llms.txt/route";

const page = {
  family: "best",
  slug: `fixture-<&>"'`,
  updatedAt: "2026-09-27T12:00:00.000Z",
  editorial: {
    copies: {
      en: {
        title: "Fixture [title]\\\n",
        description: "Fixture description ] with safe Markdown",
      },
    },
  },
};

beforeEach(() => mocks.index.mockReset());

describe("directory discovery responses", () => {
  it("generates eight localized sitemap entries plus hreflang and x-default", async () => {
    mocks.index.mockResolvedValue([page]);
    const response = await sitemap();
    const xml = await response.text();
    expect(response.headers.get("content-type")).toBe(
      "application/xml; charset=utf-8",
    );
    expect(xml.match(/<url>/g)).toHaveLength(16);
    expect(xml).toContain('<xhtml:link rel="alternate" hreflang="ar"');
    expect(xml).toContain('hreflang="x-default"');
    expect(xml).toContain("<lastmod>2026-09-27T12:00:00.000Z</lastmod>");
    expect(xml).toContain("fixture-&lt;&amp;&gt;&quot;&apos;");
    expect(xml).toContain("http://localhost:3000/en/browse");
    expect(xml).not.toContain("<lastmod></lastmod>");
  });

  it("publishes a Markdown-safe llms map with source versions and rights", async () => {
    mocks.index.mockResolvedValue([
      page,
      {
        ...page,
        family: "topic",
        slug: "fallback",
        updatedAt: "2026-09-27T13:00:00.000Z",
        editorial: { copies: {} },
      },
    ]);
    const response = await llms();
    const body = await response.text();
    expect(response.headers.get("content-type")).toBe(
      "text/plain; charset=utf-8",
    );
    expect(body).toContain("# PrepKit");
    expect(body).toContain(
      "[prepkit.directory.hubs.best.title](http://localhost:3000/en/best): prepkit.directory.hubs.best.description",
    );
    expect(body).toContain(
      "[prepkit.directory.hubs.topic.title](http://localhost:3000/en/topics): prepkit.directory.hubs.topic.description",
    );
    expect(body).toContain("Fixture  title");
    expect(body).toContain(
      "fallback](http://localhost:3000/en/topics/fallback): ",
    );
    expect(body).toContain("source version");
    expect(body).toContain("https://example.invalid/license");
    expect(body).toContain("no reuse grant");
    expect(body).toContain("/directory-sitemap.xml");
    expect(body).not.toContain("Fixture [title]");
    expect(body).not.toMatch(/\b2 (?:pages|guides)\b/i);
  });

  it("excludes guarded pages when the shared index is empty", async () => {
    mocks.index.mockResolvedValue([]);
    expect(await (await sitemap()).text()).not.toContain("/best/");
    expect(await (await llms()).text()).not.toContain("/best/");
  });
});
