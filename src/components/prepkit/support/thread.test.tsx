import { render, screen } from "@testing-library/react";
import { expect, it } from "vitest";
import en from "../../../../messages/en.json";
import { SupportThread } from "./thread";
it("renders email content as inert text with author and source labels", () => {
  const { container } = render(
    <SupportThread
      locale="en"
      labels={en.prepkit.support}
      messages={[
        {
          id: "one",
          body: '<img src=x onerror="alert(1)">',
          authorType: "member",
          source: "email",
          createdAt: "2026-10-01T12:00:00Z",
        },
      ]}
    />,
  );
  expect(container.querySelector("img")).toBeNull();
  expect(screen.getByText("via email")).toBeVisible();
  expect(screen.getByText('<img src=x onerror="alert(1)">')).toBeVisible();
  expect(container.querySelector("time")?.getAttribute("datetime")).toBe(
    "2026-10-01T12:00:00.000Z",
  );
});
