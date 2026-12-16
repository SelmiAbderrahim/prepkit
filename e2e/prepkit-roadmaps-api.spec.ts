import postgres from "postgres";
import { expect, test } from "./support/test";

const databaseUrl = process.env.TEST_DATABASE_URL ?? process.env.DATABASE_URL;
const seedSecret = process.env.E2E_SEED_SECRET;
const ROADMAP_ID = "18000000-0000-4000-8000-000000000100";
// The first node is a section: it has children, so it is not a step. The other
// 26 are steps, one more than the free limit.
const NODE_IDS = Array.from(
  { length: 27 },
  (_, index) => `18000000-0000-4000-8001-${index.toString().padStart(12, "0")}`,
);

function trpcBody(state: unknown, requestId: string) {
  return { state, requestId };
}

test.describe("PrepKit roadmap merge API locales @prepkit-roadmaps @smoke", () => {
  test.beforeAll(async () => {
    if (!databaseUrl) {
      throw new Error(
        "TEST_DATABASE_URL or DATABASE_URL is required for the roadmap API smoke",
      );
    }
    const sql = postgres(databaseUrl, { max: 1, prepare: false });
    try {
      await sql`delete from prepkit_roadmaps where id=${ROADMAP_ID}`;
      await sql`
        insert into prepkit_roadmaps
          (id, slug, title, description, role_id, topic_id, origin, status)
        values
          (${ROADMAP_ID}, 'api-roadmap-merge', 'Synthetic API roadmap',
           'Original deterministic API fixture.', 'backend-engineer',
           'arrays', 'original', 'pending')
      `;
      await sql`
        insert into prepkit_roadmap_nodes
          (id, roadmap_id, title, parent_id, position, direct_answer)
        values
          (${NODE_IDS[0]!}, ${ROADMAP_ID}, 'Root', null, 0, 'Start here.')
      `;
      for (let index = 1; index < NODE_IDS.length; index++) {
        await sql`
          insert into prepkit_roadmap_nodes
            (id, roadmap_id, title, parent_id, position, direct_answer)
          values
            (${NODE_IDS[index]!}, ${ROADMAP_ID}, ${`Node ${index}`},
             ${NODE_IDS[0]!}, ${index}, ${`Synthetic answer ${index}.`})
        `;
      }
      await sql`update prepkit_roadmaps set status='approved' where id=${ROADMAP_ID}`;
    } finally {
      await sql.end({ timeout: 5 });
    }
  });

  test.afterAll(async () => {
    if (!databaseUrl) return;
    const sql = postgres(databaseUrl, { max: 1, prepare: false });
    try {
      await sql`delete from prepkit_roadmaps where id=${ROADMAP_ID}`;
    } finally {
      await sql.end({ timeout: 5 });
    }
  });

  for (const [locale, direction] of [
    ["en", "ltr"],
    ["ar", "rtl"],
  ] as const) {
    test(`${locale} ${direction} merges guest state past 25 steps with localized messages`, async ({
      browser,
    }, testInfo) => {
      expect(seedSecret, "E2E_SEED_SECRET is required").toBeTruthy();
      const context = await browser.newContext({
        locale: locale === "ar" ? "ar-SA" : "en-US",
      });
      const seed = await context.request.post("/api/test/seed-session", {
        headers: { "x-e2e-seed-secret": seedSecret! },
        data: {
          email: `prepkit-roadmap-${locale}@example.test`,
        },
      });
      expect(seed.ok()).toBe(true);
      const seedPayload = await seed.json();
      const userId = seedPayload.user?.id as string;
      expect(userId).toBeTruthy();

      const guestState = {
        version: 1,
        favorites: [{ targetType: "roadmap", targetId: ROADMAP_ID }],
        progress: [{ roadmapId: ROADMAP_ID, completedNodeIds: [NODE_IDS[1]] }],
      };
      const merged = await context.request.post(
        "/api/trpc/roadmaps.mergeGuestState",
        {
          headers: { "accept-language": locale },
          data: trpcBody(
            guestState,
            `browser-merge-${testInfo.project.name}-${locale}`,
          ),
        },
      );
      expect(merged.status()).toBe(200);
      const mergedPayload = await merged.json();
      const mergedData =
        mergedPayload.result.data.json ?? mergedPayload.result.data;
      expect(mergedData).toMatchObject({
        favoritesAccepted: 1,
        progressNodesAdded: 1,
        message:
          locale === "ar"
            ? "أصبحت المفضلة والتقدم المحفوظان الآن في حسابك."
            : "Your saved favorites and progress are now in your account.",
      });

      const sql = postgres(databaseUrl!, { max: 1, prepare: false });
      try {
        const completedNodes = `{${NODE_IDS.slice(1, 26).join(",")}}`;
        await sql`
          insert into prepkit_roadmap_progress
            (user_id, roadmap_id, completed_node_ids, version)
          values (${userId}, ${ROADMAP_ID}, ${completedNodes}::uuid[], 25)
          on conflict (user_id, roadmap_id) do update
          set completed_node_ids=excluded.completed_node_ids, version=25
        `;
      } finally {
        await sql.end({ timeout: 5 });
      }
      const more = await context.request.post(
        "/api/trpc/roadmaps.mergeGuestState",
        {
          headers: { "accept-language": locale },
          data: trpcBody(
            {
              version: 1,
              favorites: [],
              progress: [
                { roadmapId: ROADMAP_ID, completedNodeIds: [NODE_IDS[26]] },
              ],
            },
            `browser-more-${testInfo.project.name}-${locale}`,
          ),
        },
      );
      expect(more.status()).toBe(200);
      const morePayload = await more.json();
      const moreData = morePayload.result.data.json ?? morePayload.result.data;
      expect(moreData).toMatchObject({ progressNodesAdded: 1 });
      expect(direction).toBe(locale === "ar" ? "rtl" : "ltr");
      await context.close();
    });
  }
});
