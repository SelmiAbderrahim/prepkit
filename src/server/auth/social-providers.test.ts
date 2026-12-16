// @vitest-environment node
import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/env", () => ({ env: {} }));

import {
  enabledSocialProviders,
  socialProviderConfig,
} from "./social-providers";

describe("optional social sign-in providers", () => {
  it("offers nothing until a provider has both an id and a secret", () => {
    expect(socialProviderConfig()).toEqual({});
    expect(enabledSocialProviders()).toEqual([]);
    expect(
      enabledSocialProviders({
        GITHUB_CLIENT_ID: "id",
        GOOGLE_CLIENT_SECRET: "s",
      }),
    ).toEqual([]);
  });

  it("mounts each configured provider, GitHub first", () => {
    const source = {
      GITHUB_CLIENT_ID: "gh-id",
      GITHUB_CLIENT_SECRET: "gh-secret",
      GOOGLE_CLIENT_ID: "g-id",
      GOOGLE_CLIENT_SECRET: "g-secret",
    };
    expect(socialProviderConfig(source)).toEqual({
      github: { clientId: "gh-id", clientSecret: "gh-secret" },
      google: { clientId: "g-id", clientSecret: "g-secret" },
    });
    expect(enabledSocialProviders(source)).toEqual(["github", "google"]);
    expect(
      enabledSocialProviders({
        GOOGLE_CLIENT_ID: "g",
        GOOGLE_CLIENT_SECRET: "s",
      }),
    ).toEqual(["google"]);
  });
});
