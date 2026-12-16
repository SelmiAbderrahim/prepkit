// @vitest-environment node
import { describe, expect, it } from "vitest";
import { policyPublicationDate } from "./policy-publication-date";

describe("landing publication dates", () => {
  it.each([
    "https://www.metacareers.com/hiring-process/",
    "https://careers.microsoft.com/v2/global/en/hiring-tips.html",
  ])(
    "does not label the register's access date as publication for %s",
    (url) => {
      expect(policyPublicationDate(url, "2026-09-25T00:00:00.000Z")).toBeNull();
    },
  );
  it("preserves dated reporting and later editorial corrections", () => {
    expect(
      policyPublicationDate("https://example.invalid/report", "2026-01-20"),
    ).toBe("2026-01-20");
    expect(
      policyPublicationDate(
        "https://www.metacareers.com/hiring-process/",
        "2026-10-01",
      ),
    ).toBe("2026-10-01");
    expect(policyPublicationDate(null, null)).toBeNull();
  });
});
