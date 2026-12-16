import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  index: vi.fn(),
  pages: vi.fn(),
  fallback: vi.fn(),
}));

vi.mock("react", async (importOriginal) => ({
  ...(await importOriginal<typeof import("react")>()),
  cache: <T>(fn: T) => fn,
}));
vi.mock("@/server/db/client", () => ({ db: {} }));
vi.mock("./roadmaps", () => ({ roadmapIndex: mocks.index }));
vi.mock("./directory-pages", () => ({
  directoryIndex: mocks.pages,
  readRoadmapFallback: mocks.fallback,
}));

import {
  ROADMAP_FALLBACK_MIN_NODES,
  ROADMAP_FALLBACK_MIN_RESOURCES,
  qualifiesRoadmapFallback,
  readRoadmapIndex,
  readRoadmapPage,
} from "./roadmap-pages";

const row = (slug: string, overrides: Record<string, unknown> = {}) => ({
  id: `id-${slug}`,
  slug,
  title: `Title ${slug}`,
  description: "Synthetic roadmap.",
  roleId: "backend-engineer",
  topicId: null,
  origin: "original",
  attribution: {},
  license: null,
  sourceRepo: null,
  sourceCommit: null,
  lastSynced: null,
  updatedAt: new Date("2026-10-01T00:00:00.000Z"),
  nodeCount: 9,
  resourceCount: 6,
  ...overrides,
});
const node = (resources: number, children: unknown[] = []) => ({
  id: "n",
  title: "n",
  position: 0,
  directAnswer: "n",
  resources: Array.from({ length: resources }, () => ({})),
  children,
});

beforeEach(() => {
  vi.clearAllMocks();
  mocks.pages.mockResolvedValue([]);
});

describe("roadmap index read model (prompt 61 P1.4)", () => {
  it("links embedded roadmaps to their role page and others to their own slug", async () => {
    mocks.index.mockResolvedValue([
      row("embedded"),
      row("standalone", {
        origin: "derived",
        sourceRepo: "tech-interview-handbook",
        lastSynced: new Date("2026-09-30T00:00:00.000Z"),
      }),
      row("thin", { nodeCount: 3, resourceCount: 0 }),
      row("shadowed"),
      row("link-only", { origin: "derived", sourceRepo: "developer-roadmap" }),
    ]);
    mocks.pages.mockResolvedValue([
      {
        family: "role",
        slug: "backend-engineer",
        roadmap: { id: "id-embedded" },
      },
      { family: "role", slug: "second-page", roadmap: { id: "id-embedded" } },
      { family: "role", slug: "shadowed", roadmap: null },
      { family: "topic", slug: "standalone", roadmap: null },
    ]);
    const { items } = await readRoadmapIndex();
    expect(
      items.map((item) => [
        item.slug,
        item.href,
        item.linkKind,
        item.indexable,
      ]),
    ).toEqual([
      ["embedded", "/roadmaps/backend-engineer", "directory", true],
      ["standalone", "/roadmaps/standalone", "roadmap", true],
      ["thin", "/roadmaps/thin", "roadmap", false],
    ]);
    expect(items[1]).toMatchObject({
      origin: "derived",
      lastSynced: "2026-09-30T00:00:00.000Z",
      updatedAt: "2026-10-01T00:00:00.000Z",
    });
    expect(mocks.index).toHaveBeenCalledWith({}, { limit: 100 });
  });

  it("applies the role-family thin-page thresholds", () => {
    expect(ROADMAP_FALLBACK_MIN_NODES).toBe(8);
    expect(ROADMAP_FALLBACK_MIN_RESOURCES).toBe(5);
    expect(qualifiesRoadmapFallback(8, 5)).toBe(true);
    expect(qualifiesRoadmapFallback(7, 50)).toBe(false);
    expect(qualifiesRoadmapFallback(50, 4)).toBe(false);
  });
});

describe("roadmap fallback page read", () => {
  it("returns null for a missing roadmap and redirects an embedded one", async () => {
    mocks.fallback.mockResolvedValue(null);
    await expect(readRoadmapPage("missing")).resolves.toBeNull();
    mocks.fallback.mockResolvedValue({ id: "id-embedded", root: node(0) });
    mocks.pages.mockResolvedValue([
      {
        family: "role",
        slug: "backend-engineer",
        roadmap: { id: "id-embedded" },
      },
    ]);
    await expect(readRoadmapPage("embedded")).resolves.toEqual({
      kind: "redirect",
      path: "/roadmaps/backend-engineer",
    });
  });

  it("counts nodes and resources across the tree to decide indexing", async () => {
    const deep = node(1, [
      node(1, [node(1), node(1)]),
      node(1, [node(0), node(0), node(0), node(0)]),
    ]);
    mocks.fallback.mockResolvedValue({ id: "id-standalone", root: deep });
    await expect(readRoadmapPage("standalone")).resolves.toMatchObject({
      kind: "page",
      nodeCount: 9,
      // Six leaves under two sections; the root and sections are not steps.
      stepCount: 6,
      resourceCount: 5,
      indexable: true,
    });
    mocks.fallback.mockResolvedValue({ id: "id-thin", root: node(9) });
    await expect(readRoadmapPage("thin")).resolves.toMatchObject({
      nodeCount: 1,
      stepCount: 0,
      indexable: false,
    });
  });
});
