import type { MetadataRoute } from "next";
import { createAdminClient, hasServiceRoleKey } from "@/lib/supabase/admin";
import { hasLivePublicSupabaseConfig } from "@/lib/supabase/publicServer";
import { buildPublicSitemap } from "@/lib/seo/buildSitemap";

// This route must not be pre-rendered at build time: CI may not have database
// credentials, and a cached static fallback would silently omit current rows.
// Reads always reflect the live published catalog; failed reads return 5xx.
export const dynamic = "force-dynamic";

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  if (!hasLivePublicSupabaseConfig() || !hasServiceRoleKey()) {
    throw new Error("Sitemap is unavailable: published entries and storefront eligibility require database credentials.");
  }
  return buildPublicSitemap(createAdminClient());
}
