/**
 * Create one real better-auth fixture session in Lighthouse's shared browser.
 * The E2E route exists only in an E2E-enabled build and fails closed unless the
 * runtime and this process receive the same synthetic E2E_SEED_SECRET.
 */

const seededOrigins = new Set();

module.exports = async function seedPrepKitMember(browser, { url }) {
  const origin = new URL(url).origin;
  if (seededOrigins.has(origin)) return;

  const secret = process.env.E2E_SEED_SECRET;
  if (!secret || secret.length < 24) {
    throw new Error(
      "E2E_SEED_SECRET (at least 24 characters) is required for authenticated Lighthouse routes",
    );
  }

  const page = await browser.newPage();
  try {
    await page.goto(`${origin}/en/sign-in`, { waitUntil: "domcontentloaded" });
    const result = await page.evaluate(
      async ({ seedOrigin, seedSecret }) => {
        const response = await fetch(`${seedOrigin}/api/test/seed-session`, {
          method: "POST",
          credentials: "include",
          headers: {
            "content-type": "application/json",
            "x-e2e-seed-secret": seedSecret,
          },
          body: JSON.stringify({
            email: "prompt54-lighthouse@example.test",
            prepkitTier: "free",
            prepkitRole: "user",
          }),
        });
        return { ok: response.ok, status: response.status };
      },
      { seedOrigin: origin, seedSecret: secret },
    );
    if (!result.ok) {
      throw new Error(
        `Lighthouse member fixture failed with HTTP ${result.status}`,
      );
    }
    seededOrigins.add(origin);
  } finally {
    await page.close();
  }
};
