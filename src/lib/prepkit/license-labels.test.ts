import { describe, expect, it } from "vitest";

import { licenseLabel, licenseName, licenseShortName } from "./license-labels";
import { LICENSE_IDS, LICENSE_REGISTRY } from "./registries";

describe("license labels", () => {
  it("maps common slugs to official short and full names", () => {
    expect(licenseLabel("cc-by-4.0")).toEqual({
      id: "cc-by-4.0",
      short: "CC BY 4.0",
      full: "Creative Commons Attribution 4.0 International",
      url: "https://creativecommons.org/licenses/by/4.0/",
    });
    expect(licenseShortName("cc-by-sa-4.0")).toBe("CC BY-SA 4.0");
    expect(licenseShortName("mit")).toBe("MIT License");
    expect(licenseShortName("apache-2.0")).toBe("Apache 2.0");
    expect(licenseName("apache-2.0")).toBe("Apache License 2.0");
  });

  it("never shows a registry slug as the name", () => {
    for (const id of LICENSE_IDS) {
      const label = licenseLabel(id);
      expect(label?.short).not.toBe(id);
      expect(label?.full).toBe(
        LICENSE_REGISTRY.find((entry) => entry.id === id)?.displayName,
      );
    }
  });

  it("falls back to the id for an unregistered license and to empty for none", () => {
    expect(licenseLabel("custom-1.0")).toEqual({
      id: "custom-1.0",
      short: "custom-1.0",
      full: "custom-1.0",
      url: null,
    });
    expect(licenseLabel(null)).toBeNull();
    expect(licenseName(undefined)).toBe("");
    expect(licenseShortName("")).toBe("");
  });
});
