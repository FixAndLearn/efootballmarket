import { revalidatePath, revalidateTag, unstable_cache } from "next/cache";
import { createAdminClient, hasServiceRoleKey } from "@/lib/supabase/admin";
import {
  createPublicSupabaseClient,
  hasLivePublicSupabaseConfig,
} from "@/lib/supabase/publicServer";
import { ListingService } from "@/services/listingService";
import { NewsService } from "@/services/newsService";
import { PublicActivityEvent } from "@/lib/home/homepageInsights";
import type { BrowseFacetEntry } from "@/lib/marketplace/listingFilters";
import { PUBLIC_TOURNAMENT_PARTICIPANT_SELECT } from "@/lib/security/publicSanitizer";
import { listSharedTournamentStates } from "@/lib/tournaments/runtimeState";
import { Listing, NewsArticle, Tournament, WantedRequest } from "@/types/database";

export const PUBLIC_HOMEPAGE_TAG = "homepage-public";

export interface PlatformMetricsSnapshot {
  published_listings: number;
  completed_trades: number;
  registered_traders: number;
  active_tournaments: number;
}

export function revalidatePublicHomepageCache(): void {
  try {
    revalidateTag(PUBLIC_HOMEPAGE_TAG);
    revalidatePath("/");
  } catch {
    // Safe no-op when called outside a Next.js server request context (e.g. unit tests).
  }
}

export const getCachedHomeListings = unstable_cache(
  async (): Promise<{ listings: Listing[]; totalCount: number }> => {
    const client = createPublicSupabaseClient();
    if (!client) {
      return { listings: [], totalCount: 0 };
    }
    const service = new ListingService(client);
    const result = await service.getListings({ limit: 48, sortBy: "newest" });
    return {
      listings: result.listings || [],
      totalCount: result.totalCount || (result.listings || []).length,
    };
  },
  ["home-published-listings-v1"],
  { revalidate: 30, tags: [PUBLIC_HOMEPAGE_TAG] }
);

export const getCachedPlatformMetrics = unstable_cache(
  async (): Promise<PlatformMetricsSnapshot | null> => {
    const client = hasServiceRoleKey()
      ? createAdminClient()
      : createPublicSupabaseClient();
    if (!client) return null;

    const { data, error } = await client.rpc("get_public_platform_metrics");
    if (error) {
      throw new Error(`Platform metrics RPC failed: ${error.message}`);
    }
    if (!data || typeof data !== "object") return null;

    const raw = data as Record<string, unknown>;
    const countValue = (value: unknown) => {
      const parsed = Number(value);
      return Number.isFinite(parsed) && parsed >= 0 ? Math.floor(parsed) : 0;
    };

    return {
      published_listings: countValue(raw.published_listings),
      completed_trades: countValue(raw.completed_trades),
      registered_traders: countValue(raw.registered_traders),
      active_tournaments: countValue(raw.active_tournaments),
    };
  },
  ["home-platform-metrics-v1"],
  { revalidate: 30, tags: [PUBLIC_HOMEPAGE_TAG] }
);

export const getCachedRecentActivity = unstable_cache(
  async (): Promise<PublicActivityEvent[]> => {
    const client = createPublicSupabaseClient();
    if (!client) return [];

    const { data, error } = await client.rpc("get_public_recent_activity");
    if (error || !Array.isArray(data)) {
      return [];
    }

    return data
      .filter(
        (item): item is PublicActivityEvent =>
          Boolean(item) &&
          typeof item.label === "string" &&
          typeof item.href === "string" &&
          typeof item.occurred_at === "string"
      )
      .slice(0, 6);
  },
  ["home-recent-activity-v1"],
  { revalidate: 30, tags: [PUBLIC_HOMEPAGE_TAG] }
);

export const getCachedCommunitySnapshot = unstable_cache(
  async (): Promise<{
    tournaments: Tournament[];
    wantedRequests: WantedRequest[];
  }> => {
    if (!hasLivePublicSupabaseConfig()) {
      return { tournaments: [], wantedRequests: [] };
    }

    const publicOrAdmin = hasServiceRoleKey()
      ? createAdminClient()
      : createPublicSupabaseClient();
    if (!publicOrAdmin) {
      return { tournaments: [], wantedRequests: [] };
    }

    let tournaments: Tournament[] = [];
    let wantedRequests: WantedRequest[] = [];

    const [tourneyRes, sharedRes, wantedRes] = await Promise.allSettled([
      publicOrAdmin
        .from("tournaments")
        .select(
          `id, title, subtitle, platform, tournament_type, prize_pool_kes, entry_fee_kes, max_players, registered_count, start_date, status, created_at, updated_at, participants:tournament_participants(${PUBLIC_TOURNAMENT_PARTICIPANT_SELECT})`
        )
        .neq("status", "completed")
        .order("created_at", { ascending: false })
        .limit(6),
      hasServiceRoleKey() ? listSharedTournamentStates() : Promise.resolve([]),
      hasServiceRoleKey()
        ? createAdminClient()
            .from("wanted_requests")
            .select(
              "id, title, description, min_overall_rating, target_playstyle, preferred_platform, budget_kes, key_players_wanted, status, created_at"
            )
            .eq("status", "active")
            .order("created_at", { ascending: false })
            .limit(3)
        : Promise.resolve({ data: [] as WantedRequest[], error: null }),
    ]);

    const byId = new Map<string, Tournament>();
    if (tourneyRes.status === "fulfilled" && Array.isArray(tourneyRes.value.data)) {
      for (const row of tourneyRes.value.data as unknown as Tournament[]) {
        byId.set(row.id, {
          ...row,
          prize_pool_kes: Number(row.prize_pool_kes || 0),
          entry_fee_kes: Number(row.entry_fee_kes || 0),
        });
      }
    }
    if (sharedRes.status === "fulfilled" && Array.isArray(sharedRes.value)) {
      for (const row of sharedRes.value) {
        if (row.status !== "completed" && !byId.has(row.id)) {
          byId.set(row.id, row);
        }
      }
    }

    tournaments = Array.from(byId.values())
      .filter((t) => t.status !== "completed")
      .sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at))
      .slice(0, 3);

    if (wantedRes.status === "fulfilled" && Array.isArray(wantedRes.value.data)) {
      wantedRequests = wantedRes.value.data as WantedRequest[];
    }

    return { tournaments, wantedRequests };
  },
  ["home-community-snapshot-v1"],
  { revalidate: 30, tags: [PUBLIC_HOMEPAGE_TAG] }
);

export const getCachedPublishedGuides = unstable_cache(
  async (): Promise<NewsArticle[]> => {
    const client = createPublicSupabaseClient();
    // NewsService falls back cleanly to EDITORIAL_GUIDES even when DB has 0 rows;
    // when placeholder env is active we pass a dummy client safely skipped by NewsService.
    const service = new NewsService(
      (client ||
        ({
          from: () => {
            throw new Error("No live public client");
          },
        } as unknown)) as any
    );
    const articles = await service.getPublishedArticles();
    return (articles || []).slice(0, 3);
  },
  ["home-published-guides-v1"],
  { revalidate: 60, tags: [PUBLIC_HOMEPAGE_TAG] }
);

export const getCachedBrowseFacetCatalog = unstable_cache(
  async (): Promise<{ entries: BrowseFacetEntry[]; truncated: boolean }> => {
    const client = createPublicSupabaseClient();
    if (!client) {
      return { entries: [], truncated: false };
    }

    const FACET_LIMIT = 250;
    const { data, error } = await client
      .from("listings")
      .select(
        "id, title, description, price, platform, primary_playstyle, overall_team_strength, coin_balance, epic_players_count, big_time_players_count, allows_swap, konami_id_status, manager_name, dream_team_name, key_players_list"
      )
      .eq("status", "published")
      .is("deleted_at", null)
      .order("created_at", { ascending: false })
      .limit(FACET_LIMIT + 1);

    if (error || !Array.isArray(data)) {
      return { entries: [], truncated: false };
    }

    const truncated = data.length > FACET_LIMIT;
    const entries = (data.slice(0, FACET_LIMIT) as unknown as BrowseFacetEntry[]).map((row) => ({
      ...row,
      price: Number(row.price || 0),
      overall_team_strength: Number(row.overall_team_strength || 0),
      coin_balance: Number(row.coin_balance || 0),
      epic_players_count: Number(row.epic_players_count || 0),
      big_time_players_count: Number(row.big_time_players_count || 0),
      allows_swap: Boolean(row.allows_swap),
      key_players_list: Array.isArray(row.key_players_list) ? row.key_players_list : [],
    }));

    return { entries, truncated };
  },
  ["browse-facet-catalog-v1"],
  { revalidate: 30, tags: [PUBLIC_HOMEPAGE_TAG] }
);
