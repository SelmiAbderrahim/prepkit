import type { ComponentPropsWithoutRef, ReactNode } from "react";
import { renderToReadableStream } from "react-dom/server.browser";
import { describe, expect, it, vi } from "vitest";

vi.mock("next-intl/server", () => ({
  getTranslations:
    async ({ namespace }: { namespace: string }) =>
    (key: string, values?: Record<string, unknown>) =>
      `${namespace}.${key}${values ? ` ${JSON.stringify(values)}` : ""}`,
}));
vi.mock("next/link", () => ({
  default: ({
    href,
    children,
    prefetch: _prefetch,
    ...props
  }: ComponentPropsWithoutRef<"a"> & { prefetch?: boolean }) => (
    <a href={href} {...props}>
      {children}
    </a>
  ),
}));

import { RoadmapCard } from "./roadmap-card";

async function html(node: ReactNode) {
  const stream = await renderToReadableStream(node);
  await stream.allReady;
  return new Response(stream).text();
}

const roadmap = {
  id: "11111111-1111-4111-8111-111111111111",
  slug: "cloud-data-engineering-roadmap",
  title: "Cloud Data Engineering roadmap",
  description: "Derived roadmap fixture.",
  roleId: "data-engineer",
  topicId: null,
  origin: "derived" as const,
  license: "mit",
  sourceRepo: "data-engineering-roadmap",
  sourceCommit: "7dc77bcf09905298402b58f6dee83e7926058a47",
  lastSynced: "2026-09-26T00:00:00.000Z",
  attribution: {
    party: "data-burst",
    sourceUrl: "https://github.com/data-burst/data-engineering-roadmap",
    modificationNote: "Titles only.",
    notice: "MIT License\n\nCopyright (c) data-burst",
  },
  nodeCount: 269,
  stepCount: 233,
  href: "/roadmaps/cloud-data-engineering-roadmap",
};

describe("RoadmapCard (prompt 62 P1-30)", () => {
  it("names a derived roadmap's license once, with the credit line", async () => {
    const markup = await html(
      await RoadmapCard({
        locale: "en",
        roadmap: roadmap as never,
        href: roadmap.href,
      }),
    );
    // The upstream notice keeps its own wording inside the folded
    // provenance; PrepKit's visible chrome names the license exactly once
    // (before: a facts row, a "License:" row and the notice summary).
    const node = document.createElement("div");
    node.innerHTML = markup;
    const chrome = (node.textContent ?? "").replace(
      "MIT License\n\nCopyright (c) data-burst",
      "",
    );
    expect(chrome.match(/MIT License/g)).toHaveLength(1);
    expect(chrome).not.toContain("prepkit.detail.facts.license");
    expect(markup).toContain("data-burst");
    expect(markup).toContain("Copyright (c) data-burst");
  });

  it("still names the license of an original roadmap that has one", async () => {
    const markup = await html(
      await RoadmapCard({
        locale: "en",
        roadmap: {
          ...roadmap,
          origin: "original",
          sourceRepo: null,
          attribution: {},
        } as never,
        href: roadmap.href,
      }),
    );
    expect(markup.match(/MIT License/g)).toHaveLength(1);
  });
});
