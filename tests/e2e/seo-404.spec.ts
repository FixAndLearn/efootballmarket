import { expect, test } from "@playwright/test";

/**
 * Regression assertions for the four failure modes that cost four deploys
 * (see CORRECTION-LIST.md, item 5):
 *
 *   1. 404 status on bogus content
 *   2. Exactly one robots meta tag on 404 pages (`noindex`), never
 *      `index, follow` alongside Next's injected `noindex`
 *   3. generateMetadata must re-throw NEXT_* digests (the static guard in
 *      tests/security.test.ts covers the source side)
 *   4. No root loading.tsx (static guard in tests/security.test.ts)
 *
 * These run against the built app so a bogus URL proves the crawler sees a
 * real 404 with a single, unambiguous robots directive.
 */

const BOGUS_PATHS = [
  "/this-route-does-not-exist-404",
  "/listings/00000000-0000-4000-8000-000000000000",
  "/orders/00000000-0000-4000-8000-000000000000",
];

for (const bogusPath of BOGUS_PATHS) {
  test(`bogus content (${bogusPath}) returns 404 with a single noindex robots tag`, async ({
    page,
  }) => {
    const res = await page.goto(bogusPath, { waitUntil: "load" });
    expect(res?.status(), `Expected 404 for ${bogusPath}`).toBe(404);

    const html = await page.content();
    const robotsMetaMatches = html.match(/<meta[^>]+name="robots"[^>]*>/gi) || [];
    expect(
      robotsMetaMatches.length,
      "A 404 must carry exactly one robots meta tag"
    ).toBe(1);
    const robotsMeta = robotsMetaMatches[0];
    if (!robotsMeta) throw new Error("Expected robots meta tag");
    expect(robotsMeta.toLowerCase(), "The single robots tag must be noindex").toContain(
      "noindex"
    );

    const indexFollowMatches = html.match(/<meta[^>]+name="robots"[^>]*index,\s*follow[^>]*>/gi) || [];
    expect(
      indexFollowMatches.length,
      "A 404 must never advertise index, follow"
    ).toBe(0);

    await expect(
      page.getByRole("heading", { name: "Page or Squad Not Found" })
    ).toBeVisible();
  });
}
