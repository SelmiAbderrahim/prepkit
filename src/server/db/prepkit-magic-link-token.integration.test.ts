// @vitest-environment node
import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { auth } from "@/server/auth/auth";
import {
  __getMagicLinkOutbox,
  __resetMagicLinkOutbox,
} from "@/server/auth/magic-link-mailer";
import { storedMagicLinkToken } from "@/server/auth/magic-link-token";
import {
  __setEmailClientForTesting,
  createInMemoryClient,
} from "@/server/email";
import { applyTestSchema } from "@/test/db-schema";

const databaseUrl = process.env.TEST_DATABASE_URL;
const EMAIL = "magic-token@example.invalid";
const VICTIM = "magic-victim@example.invalid";
let sql: ReturnType<typeof postgres> | undefined;
const db = () => {
  if (!sql) throw new Error("TEST_DATABASE_URL is required");
  return sql;
};

const clean = async () => {
  await db()`delete from verifications where value like '%magic-%@example.invalid%'`;
  await db()`delete from users where email in (${EMAIL}, ${VICTIM})`;
};
const verify = (token: string) =>
  auth.handler(
    new Request(
      new URL(
        `/api/auth/magic-link/verify?token=${token}`,
        auth.options.baseURL as string,
      ),
    ),
  );

beforeAll(async () => {
  if (!databaseUrl) throw new Error("TEST_DATABASE_URL is required");
  sql = postgres(databaseUrl, { max: 2, prepare: false });
  await applyTestSchema(sql);
  await clean();
  __setEmailClientForTesting(createInMemoryClient());
  __resetMagicLinkOutbox();
}, 30_000);

afterAll(async () => {
  __setEmailClientForTesting(null);
  if (sql) await clean();
  await sql?.end({ timeout: 5 });
});

describe("magic-link tokens at rest", () => {
  it("stores only the hash and signs in with the emailed token", async () => {
    await auth.api.signInMagicLink({
      body: { email: EMAIL },
      headers: new Headers(),
    });
    const sent = JSON.stringify(__getMagicLinkOutbox().at(-1));
    const token = /token=([\w-]+)/.exec(sent)?.[1] ?? "";
    expect(token.length).toBeGreaterThan(20);
    const rows = await db()<{ identifier: string }[]>`
      select identifier from verifications where value like ${`%${EMAIL}%`}`;
    expect(rows.map((row) => row.identifier)).toEqual([
      storedMagicLinkToken(token),
    ]);

    const response = await verify(token);
    expect(response.headers.get("set-cookie")).toContain("session_token");
  });

  it("refuses an OAuth state value presented as a magic link", async () => {
    // GHSA-965c-763c-88jm: the state is stored as a plain identifier and its
    // value can carry an address chosen by the caller.
    const state = "s".repeat(32);
    await db()`insert into verifications (id, identifier, value, expires_at)
      values (gen_random_uuid(), ${state}, ${JSON.stringify({ email: VICTIM })},
              now() + interval '10 minutes')`;
    const response = await verify(state);
    expect(response.headers.get("set-cookie") ?? "").not.toContain(
      "session_token",
    );
    expect(
      await db()`select 1 from users where email = ${VICTIM}`,
    ).toHaveLength(0);
    expect(auth.options).not.toHaveProperty("verification.storeIdentifier");
  });
});
