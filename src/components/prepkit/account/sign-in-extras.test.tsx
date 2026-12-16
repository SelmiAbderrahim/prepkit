import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

vi.mock("next-intl/server", () => ({
  getTranslations:
    async ({ namespace }: { namespace: string }) =>
    (key: string) =>
      `${namespace}.${key}`,
}));
vi.mock("@/lib/auth-client", () => ({
  authClient: { signIn: { social: vi.fn(), magicLink: vi.fn() } },
}));
vi.mock("@/server/prepkit/source-repository", () => ({
  sourceRepository: async () => null,
}));

import { SourceRepositoryLink } from "../shell/source-link";
import { inboxLinks } from "./sent-panel";
import { SocialSignIn, socialSignInConfig } from "./social-sign-in";

describe("sign-in extras", () => {
  it.each([
    ["person@gmail.com", ["gmail"]],
    ["person@GoogleMail.com", ["gmail"]],
    ["person@hotmail.com", ["outlook"]],
    ["person@company.example", ["gmail", "outlook"]],
    [null, []],
  ] as const)("offers the matching webmail for %s", (email, ids) => {
    expect(inboxLinks(email).map((inbox) => inbox.id)).toEqual(ids);
  });

  it("renders social sign-in only for configured providers", async () => {
    expect(await socialSignInConfig("en", [])).toBeNull();
    expect(
      await SocialSignIn({
        locale: "en",
        providers: [],
        next: null,
      }),
    ).toBeNull();
    render(
      (await SocialSignIn({
        locale: "en",
        providers: ["github"],
        next: "/en/member",
      })) as React.ReactElement,
    );
    expect(
      screen.getByRole("button", {
        name: "prepkit.account.signIn.social.github",
      }),
    ).toBeVisible();
    expect(
      screen.getByText("prepkit.account.signIn.social.orEmail"),
    ).toBeVisible();
  });

  it("shows the repository link with its real star count, or nothing", async () => {
    expect(await SourceRepositoryLink({ locale: "en" })).toBeNull();
    const { container } = render(
      (await SourceRepositoryLink({
        locale: "en",
        repository: {
          url: "https://github.com/a/b",
          github: "a/b",
          stars: 1520,
        },
      })) as React.ReactElement,
    );
    expect(screen.getByRole("link")).toHaveAttribute(
      "href",
      "https://github.com/a/b",
    );
    expect(container.querySelector("[data-github-stars]")).toHaveTextContent(
      "1.5K",
    );
    const bare = render(
      (await SourceRepositoryLink({
        locale: "en",
        repository: {
          url: "https://code.example/a",
          github: null,
          stars: null,
        },
      })) as React.ReactElement,
    );
    expect(bare.container.querySelector("[data-github-stars]")).toBeNull();
  });
});
