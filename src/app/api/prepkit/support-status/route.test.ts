// @vitest-environment node
import { PgDialect } from "drizzle-orm/pg-core";
import { beforeEach, expect, it, vi } from "vitest";
import { POST } from "./route";
const mocks = vi.hoisted(() => ({
  session: vi.fn(),
  where: vi.fn(),
  limit: vi.fn(),
}));
vi.mock("@/server/auth/session", () => ({ getServerSession: mocks.session }));
vi.mock("@/server/db/client", () => ({
  db: {
    select: () => ({
      from: () => ({
        where: (predicate: unknown) => {
          mocks.where(predicate);
          return { limit: mocks.limit };
        },
      }),
    }),
  },
}));
beforeEach(() => {
  vi.clearAllMocks();
  mocks.session.mockResolvedValue({
    user: { id: "00000000-0000-4000-8000-000000000001" },
  });
  mocks.limit.mockResolvedValue([]);
});
const request = () =>
  new Request("https://example.test/api/prepkit/support-status", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ publicId: "pk-12345678" }),
  });
it("scopes the lookup to the session owner and conceals foreign tickets", async () => {
  expect(await (await POST(request())).json()).toEqual({
    authenticated: true,
    missing: true,
  });
  const query = new PgDialect().sqlToQuery(mocks.where.mock.calls[0]?.[0]);
  expect(query.params).toContain("00000000-0000-4000-8000-000000000001");
  expect(query.params).toContain("PK-12345678");
});
it("finds owned tickets, while anonymous requests retain auth recovery", async () => {
  mocks.limit.mockResolvedValue([{ id: "ticket" }]);
  expect(await (await POST(request())).json()).toEqual({
    authenticated: true,
    missing: false,
  });
  mocks.session.mockResolvedValue(null);
  expect(await (await POST(request())).json()).toEqual({
    authenticated: false,
    missing: false,
  });
});
