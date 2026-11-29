import { SupabaseClient } from "@supabase/supabase-js";
import { matchesListingFacet } from "@/lib/marketplace/listingFilters";
import { formatCurrency, formatSmartListingTitle } from "@/lib/utils";
import type { Listing, Platform, Playstyle } from "@/types/database";

export interface SavedSearchRecord {
  id: string;
  user_id: string;
  search_query: string | null;
  filters: {
    platform?: Platform;
    playstyle?: Playstyle;
    konamiStatus?: string;
    minPrice?: number;
    maxPrice?: number;
    minStrength?: number;
    minEpics?: number;
    minCoins?: number;
    allowsSwap?: boolean;
    manager?: string;
  };
  created_at: string;
}

export function savedSearchMatchesListing(
  saved: Pick<SavedSearchRecord, "search_query" | "filters">,
  listing: Parameters<typeof matchesListingFacet>[0]
): boolean {
  const f = saved.filters || {};
  return matchesListingFacet(listing, {
    search: saved.search_query || undefined,
    platform: f.platform,
    playstyle: f.playstyle,
    konamiStatus: f.konamiStatus,
    minPrice: typeof f.minPrice === "number" ? f.minPrice : undefined,
    maxPrice: typeof f.maxPrice === "number" ? f.maxPrice : undefined,
    minStrength: typeof f.minStrength === "number" ? f.minStrength : undefined,
    minEpics: typeof f.minEpics === "number" ? f.minEpics : undefined,
    minCoins: typeof f.minCoins === "number" ? f.minCoins : undefined,
    allowsSwap: Boolean(f.allowsSwap),
    manager: f.manager,
  });
}

/**
 * Dispatches non-blocking in-app notifications for users whose saved Browse
 * alerts match a newly published listing.
 */
export async function notifyMatchingSavedSearches(
  adminClient: SupabaseClient,
  listing: Listing
): Promise<number> {
  if (!listing?.id || listing.status !== "published") return 0;

  try {
    const { data, error } = await adminClient
      .from("saved_searches")
      .select("id, user_id, search_query, filters, created_at")
      .order("created_at", { ascending: false })
      .limit(200);

    if (error || !Array.isArray(data) || data.length === 0) {
      return 0;
    }

    const recipientsNotified = new Set<string>();
    const notificationsToInsert: Array<{
      recipient_id: string;
      type: string;
      title: string;
      message: string;
      action_url: string;
      is_read: boolean;
    }> = [];

    const smartTitle = formatSmartListingTitle(listing);
    const priceStr = formatCurrency(Number(listing.price || 0), listing.currency || "KES");

    for (const row of data as SavedSearchRecord[]) {
      if (!row.user_id || row.user_id === listing.seller_id) continue;
      if (recipientsNotified.has(row.user_id)) continue;
      if (!savedSearchMatchesListing(row, listing)) continue;

      recipientsNotified.add(row.user_id);
      notificationsToInsert.push({
        recipient_id: row.user_id,
        type: "saved_search_match",
        title: "New squad matches your Browse alert",
        message: `${smartTitle} (${priceStr}) just went live matching your saved squad alert.`,
        action_url: `/listings/${listing.id}`,
        is_read: false,
      });
    }

    if (notificationsToInsert.length === 0) return 0;

    const { error: insertError } = await adminClient
      .from("notifications")
      .insert(notificationsToInsert);

    if (insertError) {
      console.warn("[saved_searches] match notification insert skipped:", insertError.message);
      return 0;
    }

    return notificationsToInsert.length;
  } catch (err) {
    console.warn(
      "[saved_searches] match dispatch failed:",
      err instanceof Error ? err.message : "unknown"
    );
    return 0;
  }
}
