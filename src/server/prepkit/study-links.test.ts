import { createHash } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";
import approved from "../../../data/prepkit-seed/approved.json";
import artifact from "../../../data/prepkit-seed/catalog-value-layer.json";
import editorialFile from "../../../data/prepkit-seed/listing-editorial.json";
import definitions from "../../../data/prepkit-seed/roadmap-definitions.json";

const mocks = vi.hoisted(() => ({
  listing: vi.fn(),
  question: vi.fn(),
  company: vi.fn(),
  roadmap: vi.fn(),
  page: vi.fn(),
}));
vi.mock("@/server/db/client", () => ({ db: {} }));
vi.mock("./listing-search", () => ({ listingBySlug: mocks.listing }));
vi.mock("./listings", () => ({
  ListingError: class extends Error {
    constructor(readonly code: string) {
      super(code);
    }
  },
}));
vi.mock("./company-questions", () => ({
  companyBySlug: mocks.company,
  questionBySlug: mocks.question,
  EditorialError: class extends Error {
    constructor(readonly code: string) {
      super(code);
    }
  },
}));
vi.mock("./roadmaps", () => ({
  roadmapBySlug: mocks.roadmap,
  RoadmapError: class extends Error {
    constructor(readonly code: string) {
      super(code);
    }
  },
}));
vi.mock("./directory-pages", () => ({ readDirectoryPage: mocks.page }));
import {
  canonicalEditorialJson,
  currentEditorial,
} from "@/lib/prepkit/listing-editorial";
import { ListingError } from "./listings";
import { RoadmapError } from "./roadmaps";
import { readStudyLinks, readStudyOrdering } from "./study-links";

const evidence = artifact.entityEvidence as unknown as Record<
  string,
  {
    contentHash: string;
    sourceCommit: string;
    licenseHash: string;
    sourceUrl?: string;
    stage?: { name: string; format: string; notes: string; sourceUrl: string };
    sourceEvidence?: {
      sourceId: string;
      sourceCommit: string;
      licenseId: string;
      licenseSha256: string;
      contentHash: string;
    };
  }
>;
const source = artifact.links.find(
  (edge) => edge.from.startsWith("listing:") && edge.to.startsWith("question:"),
)?.from as string;
const row = (kind: string, slug: string) => {
  const e = evidence[`${kind}:${slug}`];
  return {
    title: slug,
    slug,
    sourceCommit: e?.sourceCommit,
    attribution: {
      contentHash: e?.contentHash,
      licenseSnapshotHash: e?.licenseHash,
    },
  };
};
beforeEach(() => {
  vi.clearAllMocks();
  mocks.page.mockResolvedValue(null);
  mocks.listing.mockImplementation(async (_db, slug) => row("listing", slug));
  mocks.question.mockImplementation(async (_db, slug) => row("question", slug));
  mocks.roadmap.mockRejectedValue(new RoadmapError("NOT_FOUND"));
  mocks.company.mockResolvedValue({ policyEvidence: [] });
});
describe("reviewed public study links", () => {
  it("uses reviewed relationships and suppresses absent roadmaps", async () => {
    const links = await readStudyLinks(source);
    expect(links.length).toBeGreaterThan(0);
    expect(links.every((link) => link.basis && link.rule)).toBe(true);
    expect(links.some((link) => link.path.startsWith("/roadmaps/"))).toBe(
      false,
    );
  });
  it("hides stale or unpublished origins and propagates database faults", async () => {
    mocks.listing.mockResolvedValue({
      ...row("listing", source.slice(8)),
      attribution: { contentHash: "stale" },
    });
    expect(await readStudyLinks(source)).toEqual([]);
    mocks.listing.mockRejectedValue(new ListingError("NOT_FOUND"));
    expect(await readStudyLinks(source)).toEqual([]);
    mocks.listing.mockRejectedValue(new Error("database fault"));
    await expect(readStudyLinks(source)).rejects.toThrow("database fault");
  });
  it("hides a destination whose license binding changed", async () => {
    mocks.listing.mockImplementation(async (_db, slug) =>
      slug === source.slice(8)
        ? row("listing", slug)
        : {
            ...row("listing", slug),
            attribution: {
              ...row("listing", slug).attribution,
              licenseSnapshotHash: "changed",
            },
          },
    );
    const links = await readStudyLinks(source);
    expect(links.some((link) => link.path.startsWith("/listings/"))).toBe(
      false,
    );
  });

  it("removes retired destinations instead of retaining their recorded relation", async () => {
    const edge = artifact.links.find(
      (item) =>
        item.from.startsWith("question:") && item.to.startsWith("listing:"),
    )!;
    const target = edge.to.slice("listing:".length);
    mocks.listing.mockImplementation(async (_db, slug) => {
      if (slug === target) throw new ListingError("NOT_FOUND");
      return row("listing", slug);
    });
    expect(
      (await readStudyLinks(edge.from)).some(
        (link) => link.path === `/listings/${target}`,
      ),
    ).toBe(false);
  });
});

it("rejects a derived roadmap whose provenance changed despite an unchanged tree", async () => {
  const definition = definitions.roadmaps[0]!;
  const makeNode = (key: string): unknown => {
    const d = definition.nodes.find((n) => n.key === key)!;
    return {
      ...d,
      id: key,
      learningOutcome: d.learningOutcome ?? null,
      resources: d.targets.map((t) => ({ resourceType: t.kind, slug: t.slug })),
      children: definition.nodes
        .filter((n) => n.parentKey === key)
        .map((n) => makeNode(n.key)),
    };
  };
  const origin = artifact.links.find(
    (e) =>
      e.to.startsWith(`node:${definition.slug}/`) &&
      e.from.startsWith("question:"),
  )!.from;
  mocks.roadmap.mockResolvedValue({
    ...definition,
    sourceRepo: "changed-source",
    sourceCommit: definition.provenance?.sourceCommit,
    license: definition.provenance?.license,
    attribution: {},
    root: makeNode("root"),
  });
  expect(
    (await readStudyLinks(origin)).some((l) => l.path.startsWith("/roadmaps/")),
  ).toBe(false);
});

it("rejects changed node resources and ancestry even when roadmap provenance still matches", async () => {
  const edge = artifact.links.find(
    (item) =>
      item.to.startsWith("node:") &&
      item.from.startsWith("question:") &&
      evidence[item.to]?.sourceEvidence,
  )!;
  const [, target] = edge.to.split(":");
  const [roadmapSlug, nodeKey] = target!.split("/");
  const definition = definitions.roadmaps.find(
    (item) => item.slug === roadmapSlug,
  )!;
  const nodeEvidence = evidence[edge.to]!;
  const makeNode = (key: string): any => {
    const item = definition.nodes.find((candidate) => candidate.key === key)!;
    return {
      ...item,
      id: key,
      learningOutcome: item.learningOutcome ?? null,
      resources: item.targets.map((target) => ({
        resourceType: target.kind,
        slug: target.slug,
      })),
      children: definition.nodes
        .filter((candidate) => candidate.parentKey === key)
        .map((candidate) => makeNode(candidate.key)),
    };
  };
  const root = makeNode("root");
  const selected = (function find(current: any): any {
    return current.key === nodeKey
      ? current
      : current.children.map(find).find(Boolean);
  })(root);
  selected.resources = [];
  const sourceEvidence = nodeEvidence.sourceEvidence!;
  mocks.roadmap.mockResolvedValue({
    ...definition,
    sourceRepo: sourceEvidence.sourceId,
    sourceCommit: sourceEvidence.sourceCommit,
    license: sourceEvidence.licenseId,
    attribution: {
      licenseSnapshotHash: sourceEvidence.licenseSha256,
      contentHash: sourceEvidence.contentHash,
    },
    root,
  });
  expect(
    (await readStudyLinks(edge.from)).some((link) =>
      link.path.startsWith(`/roadmaps/${roadmapSlug}`),
    ),
  ).toBe(false);

  const changedTree = makeNode("root");
  const moved = changedTree.children.pop();
  changedTree.children[0].children.push(moved);
  mocks.roadmap.mockResolvedValue({
    ...definition,
    sourceRepo: sourceEvidence.sourceId,
    sourceCommit: sourceEvidence.sourceCommit,
    license: sourceEvidence.licenseId,
    attribution: {
      licenseSnapshotHash: sourceEvidence.licenseSha256,
      contentHash: sourceEvidence.contentHash,
    },
    root: changedTree,
  });
  expect(
    (await readStudyLinks(edge.from)).some((link) =>
      link.path.startsWith(`/roadmaps/${roadmapSlug}`),
    ),
  ).toBe(false);
});

it("requires the current company stage and a directory-qualified company page", async () => {
  const edge = artifact.links.find((item) => item.from.startsWith("company:"))!;
  const companyEvidence = evidence[edge.from]!;
  const company = {
    name: "Canonical",
    policyEvidence: [
      {
        contentHash: companyEvidence.contentHash,
        sourceUrl: companyEvidence.sourceUrl,
      },
    ],
    interviewProcess: [companyEvidence.stage],
  };
  mocks.company.mockResolvedValue(company);
  mocks.page.mockResolvedValue({ listings: [] });
  expect((await readStudyLinks(edge.from)).length).toBeGreaterThan(0);

  mocks.company.mockResolvedValue({ ...company, interviewProcess: [] });
  expect(await readStudyLinks(edge.from)).toEqual([]);
  mocks.company.mockResolvedValue(company);
  mocks.page.mockResolvedValue(null);
  expect(await readStudyLinks(edge.from)).toEqual([]);
});

/**
 * Content-depth 2026-12-10: the regenerated value layer withdraws every study
 * ordering, because each reviewed editorial is older than the 30-day window
 * at evaluation time. These tests cover the runtime withdrawal rules, so they
 * add one fresh ordered audience to the shared artifact object (the same one
 * `study-links.ts` reads) and remove it again afterwards.
 */
type OrderedRow = {
  slug: string;
  coverageBasis: string;
  accessModel: string;
  linkCheckedAt: string;
  editorialHash: string;
};
type OrderedPage = {
  pageId: string;
  excluded: Array<{ slug: string }>;
  audiences: Array<{
    level: string;
    startHere: string | null;
    ordered: OrderedRow[];
  }>;
};

function withOrderedAudience() {
  const listings = approved.filter((r) => r.kind === "listing");
  for (const page of artifact.bestResources as unknown as OrderedPage[]) {
    const ordered: OrderedRow[] = [];
    let reviewedAt = 0;
    for (const { slug } of page.excluded) {
      const record = listings.find((r) => r.data.slug === slug);
      const review = editorialFile.entries.find(
        (e) => e.contentHash === record?.data.attribution.contentHash,
      );
      if (!record || !review || !evidence[`listing:${slug}`]) continue;
      const editorial = currentEditorial(
        review.editorial,
        record.data.attribution,
      );
      if (!editorial) continue;
      reviewedAt = Math.max(reviewedAt, Date.parse(editorial.reviewedAt));
      ordered.push({
        slug,
        coverageBasis: "explicit-page-selection",
        accessModel: record.data.priceModel,
        linkCheckedAt: "",
        editorialHash: createHash("sha256")
          .update(canonicalEditorialJson(editorial))
          .digest("hex"),
      });
      if (ordered.length === 3) break;
    }
    if (!ordered.length) continue;
    // One day after the newest editorial review keeps every row fresh.
    const now = new Date(reviewedAt + 86400000);
    for (const row of ordered)
      row.linkCheckedAt = new Date(now.getTime() - 3600000).toISOString();
    const original = page.audiences;
    page.audiences = [
      { level: "early-career", startHere: ordered[0]?.slug ?? null, ordered },
    ];
    return {
      page,
      now,
      restore: () => {
        page.audiences = original;
      },
    };
  }
  throw new Error("no best page with a reviewed, evidenced listing");
}

it("withdraws study ordering when the recorded access model changes", async () => {
  vi.useFakeTimers();
  const { page, now, restore } = withOrderedAudience();
  vi.setSystemTime(now);
  try {
    mocks.page.mockResolvedValue({
      listings: approved.filter((r) => r.kind === "listing").map((r) => r.data),
    });
    mocks.listing.mockImplementation(async (_db, slug) => {
      const record = approved.find(
        (r) => r.kind === "listing" && r.data.slug === slug,
      )!;
      const review = editorialFile.entries.find(
        (e) => e.contentHash === record.data.attribution.contentHash,
      )!;
      return {
        ...record.data,
        editorial: review.editorial,
        priceModel: record.data.priceModel === "free" ? "paid" : "free",
      };
    });
    expect(
      (await readStudyOrdering(page.pageId)).every((a) => !a.ordered.length),
    ).toBe(true);
  } finally {
    restore();
    vi.useRealTimers();
  }
});

it("withdraws ordering after page removal and outside the recorded time window", async () => {
  vi.useFakeTimers();
  const { page, now, restore } = withOrderedAudience();
  const currentPage = {
    listings: approved
      .filter((record) => record.kind === "listing")
      .map((record) => record.data),
  };
  mocks.listing.mockImplementation(async (_db, slug) => {
    const record = approved.find(
      (item) => item.kind === "listing" && item.data.slug === slug,
    )!;
    const review = editorialFile.entries.find(
      (entry) => entry.contentHash === record.data.attribution.contentHash,
    )!;
    return { ...record.data, editorial: review.editorial };
  });
  try {
    vi.setSystemTime(now);
    mocks.page.mockResolvedValue(currentPage);
    expect(
      (await readStudyOrdering(page.pageId)).some(
        (audience) => audience.ordered.length,
      ),
    ).toBe(true);
    mocks.page.mockResolvedValue(null);
    expect(await readStudyOrdering(page.pageId)).toEqual([]);
    mocks.page.mockResolvedValue(currentPage);
    vi.setSystemTime(new Date("2027-01-01T00:00:00.000Z"));
    expect(
      (await readStudyOrdering(page.pageId)).every(
        (audience) => audience.ordered.length === 0,
      ),
    ).toBe(true);
  } finally {
    restore();
    vi.useRealTimers();
  }
});
