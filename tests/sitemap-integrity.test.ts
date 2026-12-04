import assert from "node:assert/strict";
import test from "node:test";
import { buildPublicSitemap } from "@/lib/seo/buildSitemap";
import { EDITORIAL_GUIDES } from "@/lib/data/editorialGuides";
import type { NewsArticle } from "@/types/database";

const SITE = "https://www.efootballmarket.co.ke";
type ListingRow = { id: string; seller_id: string | null; status: string; deleted_at: string | null; created_at: string; updated_at: string | null };
type ProfileRow = { id: string; username: string; updated_at: string; deleted_at: string | null; is_suspended: boolean };
const day = "2026-11-20T00:00:00.000Z";
const listing = (i: number, seller = "seller-0"): ListingRow => ({
  id: `listing-${i}`, seller_id: seller, status: "published", deleted_at: null, created_at: day, updated_at: day,
});
const profile = (i: number): ProfileRow => ({
  id: `seller-${i}`, username: `seller_${i}`, updated_at: day, deleted_at: null, is_suspended: false,
});

class FakeSitemapDb {
  listings: ListingRow[] = [];
  profiles: ProfileRow[] = [];
  news: NewsArticle[] = [];
  failTable: "listings" | "profiles" | "news_articles" | null = null;
  failAtOffset = 0;
  calls: Record<string, Array<[number, number]>> = { listings: [], profiles: [], news_articles: [] };
  from(table: "listings" | "profiles" | "news_articles") {
    const db = this;
    const filters: Array<(row: Record<string, unknown>) => boolean> = [];
    let from = 0;
    let to = Infinity;
    const query = {
      select() { return query; },
      eq(column: string, value: unknown) {
        filters.push((row) => row[column] === value);
        return query;
      },
      is(column: string, value: unknown) {
        filters.push((row) => row[column] === value);
        return query;
      },
      in(column: string, values: string[]) {
        filters.push((row) => values.includes(String(row[column])));
        return query;
      },
      lte(column: string, value: string) {
        filters.push((row) => String(row[column]) <= value);
        return query;
      },
      order() { return query; },
      range(start: number, end: number) { from = start; to = end; return query; },
      then(resolve: (value: { data: unknown[] | null; error: { code: string } | null }) => unknown,
        reject?: (reason: unknown) => unknown) {
        db.calls[table].push([from, to]);
        if (db.failTable === table && from >= db.failAtOffset) {
          return Promise.resolve({ data: null, error: { code: "DB_DOWN" } }).then(resolve, reject);
        }
        const rows = (table === "listings" ? db.listings
          : table === "profiles" ? db.profiles : db.news) as unknown as Record<string, unknown>[];
        const data = rows.filter((row) => filters.every((filter) => filter(row))).slice(from, to + 1);
        return Promise.resolve({ data, error: null }).then(resolve, reject);
      },
    };
    return query;
  }
}

const build = (db: FakeSitemapDb) => buildPublicSitemap(db as any, new Date("2026-11-29T12:00:00.000Z"));

test("public sitemap pages listings and storefronts, keeps published news overrides, and excludes private rows", async () => {
  const db = new FakeSitemapDb();
  db.profiles = Array.from({ length: 101 }, (_, i) => profile(i));
  db.profiles[0].username = "legacy.seller@example.com";
  db.profiles[1].is_suspended = true;
  db.profiles[2].deleted_at = day;
  db.listings = Array.from({ length: 201 }, (_, i) => listing(i, `seller-${i % 101}`));
  db.listings.push({ ...listing(999), status: "pending_review" });
  db.listings.push({ ...listing(998), deleted_at: day });
  const guide = EDITORIAL_GUIDES[0];
  db.news = [{ ...guide, id: "a-replaced-guide", title: "Published edited version", is_published: true },
    { ...guide, id: "a-draft", slug: "not-published", is_published: false }];

  const sitemap = await build(db);
  const paths = sitemap.map((item) => item.url);
  assert.equal(paths.includes(`${SITE}/news/${guide.slug}`), true);
  assert.equal(paths.filter((url) => url === `${SITE}/news/${guide.slug}`).length, 1,
    "The live article and its bundled guide must not create duplicate URLs");
  assert.equal(paths.includes(`${SITE}/news/not-published`), false);
  assert.equal(paths.filter((url) => url.includes("/listings/")).length, 201);
  assert.equal(paths.includes(`${SITE}/listings/listing-999`), false);
  assert.equal(paths.includes(`${SITE}/listings/listing-998`), false);
  assert.equal(paths.includes(`${SITE}/u/seller-0`), true, "Email-like usernames use a stable opaque route");
  assert.equal(paths.includes(`${SITE}/u/seller_1`), false);
  assert.equal(paths.includes(`${SITE}/u/seller_2`), false);
  assert.deepEqual(db.calls.listings, [[0, 199], [200, 399]]);
  assert.equal(db.calls.profiles.length, 2, "More than 100 storefront IDs must be batched");
});

test("public sitemap fails visibly on source errors and over-cap inventory, not with a partial index", async () => {
  for (const table of ["news_articles", "listings", "profiles"] as const) {
    const db = new FakeSitemapDb();
    db.listings = Array.from({ length: 201 }, (_, i) => listing(i));
    db.profiles = [profile(0)];
    db.failTable = table;
    db.failAtOffset = table === "listings" ? 200 : 0;
    await assert.rejects(() => build(db), /unavailable/i, `${table} read failure must be explicit`);
  }
  const db = new FakeSitemapDb();
  db.listings = Array.from({ length: 10_000 }, (_, i) => listing(i));
  db.profiles = [profile(0)];
  const atCap = await build(db);
  assert.equal(atCap.filter((item) => item.url.includes("/listings/")).length, 10_000,
    "Exactly the cap must not be mistaken for an overflow");
  assert.deepEqual(db.calls.listings.at(-1), [10_000, 10_000]);
  db.listings.push(listing(10_000));
  await assert.rejects(() => build(db), /split the index/i,
    "An extra listing must not be silently dropped from the sitemap");
});
