import type { MetadataRoute } from "next";
import type { SupabaseClient } from "@supabase/supabase-js";
import { NewsService } from "@/services/newsService";
import { safeLastModified } from "@/lib/news/publishing";
import { getPublicStorefrontPath } from "@/lib/security/publicSanitizer";

const SITE = "https://www.efootballmarket.co.ke";
const PAGE_SIZE = 200;
// Keep the index below the 50,000-URL XML sitemap limit, including storefronts
// and editorial entries. If inventory reaches this bound, shard the sitemap;
// never silently return the first N listings as if the index were complete.
const MAX_LISTINGS = 10_000;

/** This is called with a server-only service client because is_suspended and
 * deleted_at are not available to anonymous storefront readers. Never return
 * a partial sitemap if any read or an explicit capacity check fails.
 */
export async function buildPublicSitemap(supabase: SupabaseClient, now = new Date()): Promise<MetadataRoute.Sitemap> {
  const staticRoutes: MetadataRoute.Sitemap = [
    { url: SITE, changeFrequency: "daily", priority: 1.0 },
    { url: `${SITE}/browse`, changeFrequency: "daily", priority: 0.95 },
    { url: `${SITE}/news`, changeFrequency: "daily", priority: 0.9 },
    { url: `${SITE}/tournaments`, changeFrequency: "daily", priority: 0.85 },
    { url: `${SITE}/scammer-check`, changeFrequency: "weekly", priority: 0.85 },
    { url: `${SITE}/compare`, changeFrequency: "weekly", priority: 0.8 },
    { url: `${SITE}/wanted`, changeFrequency: "daily", priority: 0.8 },
    { url: `${SITE}/policies`, changeFrequency: "monthly", priority: 0.8 },
    { url: `${SITE}/escrow-guarantee`, changeFrequency: "monthly", priority: 0.8 },
    { url: `${SITE}/about`, changeFrequency: "monthly", priority: 0.75 },
    { url: `${SITE}/contact`, changeFrequency: "monthly", priority: 0.75 },
    { url: `${SITE}/fraud-prevention`, changeFrequency: "monthly", priority: 0.75 },
    { url: `${SITE}/seller/guidelines`, changeFrequency: "monthly", priority: 0.7 },
    { url: `${SITE}/dispute-policy`, changeFrequency: "monthly", priority: 0.65 },
    { url: `${SITE}/pricing`, changeFrequency: "monthly", priority: 0.7 },
    { url: `${SITE}/terms`, changeFrequency: "monthly", priority: 0.5 },
    { url: `${SITE}/privacy`, changeFrequency: "monthly", priority: 0.5 },
  ];

  const publishedNews = await new NewsService(supabase).getPublishedArticles();
  const readListings = (from: number, to: number) => supabase.from("listings")
    .select("id, seller_id, created_at, updated_at")
    .eq("status", "published").is("deleted_at", null)
    .order("created_at", { ascending: false }).order("id", { ascending: false })
    .range(from, to);
  const listings: { id: string; seller_id: string | null; created_at: string; updated_at: string | null }[] = [];
  for (let offset = 0; offset < MAX_LISTINGS; offset += PAGE_SIZE) {
    const { data, error } = await readListings(offset, offset + PAGE_SIZE - 1);
    if (error || !Array.isArray(data)) throw new Error("Sitemap listings unavailable; retry instead of serving an incomplete index.");
    listings.push(...data);
    if (data.length < PAGE_SIZE) break;
    if (offset + PAGE_SIZE === MAX_LISTINGS) {
      // Exactly MAX_LISTINGS is valid. Probe a single row beyond it to
      // distinguish that boundary from a truncated, incomplete sitemap.
      const probe = await readListings(MAX_LISTINGS, MAX_LISTINGS);
      if (probe.error || !Array.isArray(probe.data)) throw new Error("Sitemap listings unavailable at the capacity boundary.");
      if (probe.data.length) throw new Error("Sitemap listings exceed the safe page limit; split the index.");
    }
  }

  const listingRoutes: MetadataRoute.Sitemap = listings.map((listing) => ({
    url: `${SITE}/listings/${listing.id}`,
    lastModified: safeLastModified(listing.updated_at || listing.created_at, now),
    changeFrequency: "daily", priority: 0.85,
  }));

  const sellerIds = [...new Set(listings.map((listing) => listing.seller_id).filter((id): id is string => Boolean(id)))];
  const sellerStorefrontRoutes: MetadataRoute.Sitemap = [];
  for (let offset = 0; offset < sellerIds.length; offset += 100) {
    const { data, error } = await supabase.from("profiles")
      .select("id, username, updated_at")
      .in("id", sellerIds.slice(offset, offset + 100))
      .is("deleted_at", null).eq("is_suspended", false);
    if (error || !Array.isArray(data)) throw new Error("Sitemap storefronts unavailable; retry instead of serving an incomplete index.");
    sellerStorefrontRoutes.push(...data.map((seller) => ({
      url: `${SITE}${getPublicStorefrontPath(seller.id, seller.username)}`,
      lastModified: safeLastModified(seller.updated_at, now),
      changeFrequency: "weekly" as const, priority: 0.75,
    })));
  }

  const editorialRoutes: MetadataRoute.Sitemap = publishedNews.map((article) => ({
    url: `${SITE}/news/${article.slug}`,
    lastModified: safeLastModified(article.updated_at || article.created_at, now),
    changeFrequency: "weekly", priority: 0.85,
  }));
  return [...staticRoutes, ...editorialRoutes, ...listingRoutes, ...sellerStorefrontRoutes];
}
