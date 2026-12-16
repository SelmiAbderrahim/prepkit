import { getTableConfig } from "drizzle-orm/pg-core";
import { describe, expect, it } from "vitest";

import { newsletterSubscribers } from "./schema";

describe("prompt 41 growth schema contract", () => {
  it("keeps the optional subscriber owner foreign key named and isolated", () => {
    const foreignKeys = getTableConfig(newsletterSubscribers).foreignKeys;

    expect(foreignKeys).toHaveLength(1);
    expect(foreignKeys[0]?.getName()).toBe(
      "prepkit_newsletter_subscribers_user_id_users_id_fk",
    );
  });
});
