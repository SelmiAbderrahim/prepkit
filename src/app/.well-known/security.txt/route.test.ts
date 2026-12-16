// @vitest-environment node
import { describe, expect, it } from "vitest";

import { SECURITY_EXPIRES } from "@/lib/prepkit/legal";
import { GET, revalidate } from "./route";

describe("security.txt discovery", () => {
  it("serves the canonical localized policy and all supported languages", async () => {
    const response = GET();
    const body = await response.text();
    expect(body).toContain("Contact: http://localhost:3000/en/legal/contact");
    expect(body).toContain(`Expires: ${SECURITY_EXPIRES}`);
    expect(body).toContain(
      "Canonical: http://localhost:3000/.well-known/security.txt",
    );
    expect(body).toContain(
      "Preferred-Languages: en, es, fr, de, ar, ru, zh, ja",
    );
    expect(revalidate).toBe(86400);
  });
});
