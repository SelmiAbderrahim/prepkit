import { describe, expect, it } from "vitest";

import {
  licenseNoticeId,
  pageLicenseNotices,
  roadmapNoticeSource,
} from "./license-notices";

const permission = `Permission is hereby granted, free of charge, to any person obtaining a copy
of this software, to deal in the Software without restriction.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND.`;
const mit = (holder: string, title = "MIT License") =>
  `${title}\n\nCopyright (c) ${holder}\n\n${permission}`;

describe("license text once per page (prompt 64 P1-5)", () => {
  it("prints one MIT permission text and keeps every copyright line", () => {
    const notices = pageLicenseNotices([
      {
        notice: mit("2017 Donne Martin"),
        license: "mit",
        party: "Donne Martin",
      },
      {
        // Same license, other holder, other title, indentation and a missing final period.
        notice: `    The MIT License (MIT)\n\n    Copyright (c) Microsoft Corporation.\n\n${permission
          .split("\n")
          .map((line) => `    ${line}`)
          .join("\n")
          .replace(/KIND\.$/, "KIND")}`,
        license: "mit",
        party: "Microsoft",
      },
      {
        notice: mit("2017 Donne Martin"),
        license: "mit",
        party: "Donne Martin",
      },
    ]);
    expect(notices).toHaveLength(1);
    const first = notices[0] as (typeof notices)[number];
    expect(first.copyrights).toEqual([
      "Copyright (c) 2017 Donne Martin",
      "Copyright (c) Microsoft Corporation.",
    ]);
    expect(first.parties).toEqual(["Donne Martin", "Microsoft"]);
    expect(first.body).toBe(permission);
    expect(first.id).toBe(licenseNoticeId(mit("2017 Donne Martin")));
    expect(licenseNoticeId(mit("someone else", "The MIT License (MIT)"))).toBe(
      first.id,
    );
  });

  it("keeps different license texts apart and ignores empty notices", () => {
    const share =
      "“Coding Interview University” by John Washam is licensed under CC BY-SA 4.0.";
    const notices = pageLicenseNotices([
      { notice: mit("2019 Yoni Goldberg"), license: "mit" },
      { notice: share, license: "cc-by-sa-4.0", party: "John Washam" },
      { notice: "  ", license: "mit" },
      { notice: null },
    ]);
    expect(notices.map((notice) => notice.license)).toEqual([
      "mit",
      "cc-by-sa-4.0",
    ]);
    expect(notices[1]).toMatchObject({ copyrights: [], body: share });
    expect(new Set(notices.map((notice) => notice.id)).size).toBe(2);
  });

  it("keeps a notice made only of copyright lines whole", () => {
    const [notice] = pageLicenseNotices([
      { notice: "Copyright (c) 2020 Someone" },
    ]);
    expect(notice).toMatchObject({
      copyrights: [],
      body: "Copyright (c) 2020 Someone",
    });
  });

  it("takes a roadmap's notice only when the roadmap is derived", () => {
    const attribution = { notice: mit("x"), party: "x" };
    expect(
      roadmapNoticeSource({ origin: "original", license: null, attribution }),
    ).toEqual({});
    expect(
      roadmapNoticeSource({ origin: "derived", license: "mit", attribution }),
    ).toEqual({ notice: attribution.notice, license: "mit", party: "x" });
  });
});
