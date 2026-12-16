import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ index: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("@/server/prepkit/directory-pages", () => ({
  directoryIndex: mocks.index,
}));

import { companyPageSlugs, roadmapPagePaths } from "./company-links";

beforeEach(() => {
  mocks.index.mockReset();
});

describe("companyPageSlugs (prompt 61 P4.3)", () => {
  it("returns slugs of companies with a published company page", async () => {
    mocks.index.mockResolvedValue([
      { family: "company", slug: "acme", company: { slug: "acme" } },
      { family: "company", slug: "orphan", company: null },
      { family: "best", slug: "coding", company: { slug: "nope" } },
    ]);
    expect([...((await companyPageSlugs()) ?? [])]).toEqual(["acme"]);
  });

  it("returns null when the directory cannot be read", async () => {
    mocks.index.mockRejectedValue(new Error("offline"));
    await expect(companyPageSlugs()).resolves.toBeNull();
  });
});

describe("roadmapPagePaths (prompt 61 P4.6)", () => {
  it("maps each embedded roadmap slug to its role page path", async () => {
    mocks.index.mockResolvedValue([
      { family: "role", slug: "backend-engineer", roadmap: { slug: "be" } },
      { family: "role", slug: "no-roadmap", roadmap: null },
      { family: "company", slug: "acme", roadmap: { slug: "nope" } },
    ]);
    expect([...((await roadmapPagePaths()) ?? [])]).toEqual([
      ["be", "/roadmaps/backend-engineer"],
    ]);
  });

  it("returns null when the directory cannot be read", async () => {
    mocks.index.mockRejectedValue(new Error("offline"));
    await expect(roadmapPagePaths()).resolves.toBeNull();
  });
});
