"use client";

import { useEffect, useState, useCallback, useRef } from "react";
import { Listing } from "@/types/database";
import { createClient } from "@/lib/supabase/client";
import {
  PUBLIC_SELLER_PROFILE_SELECT,
  sanitizeListingForPublic,
} from "@/lib/security/publicSanitizer";
import { tokenizeSearchQuery } from "@/lib/marketplace/listingFilters";

function listingDisplaySnapshot(listing: Listing): string {
  return JSON.stringify([
    listing.title,
    listing.price,
    listing.currency,
    listing.status,
    listing.platform,
    listing.overall_team_strength,
    listing.epic_players_count,
    listing.big_time_players_count,
    listing.highlight_players_count,
    listing.featured_players_count,
    listing.legend_players_count,
    listing.coin_balance,
    listing.gp_balance,
    listing.current_division,
    listing.highest_division,
    listing.primary_playstyle,
    listing.manager_name,
    listing.formation,
    listing.key_players_list,
    listing.allows_swap,
    listing.swap_preferences,
    listing.favorites_count,
    listing.images,
    listing.seller,
  ]);
}

export interface UseRealtimeListingsOptions {
  initialListings?: Listing[];
  filters?: {
    search?: string;
    platform?: string;
    playstyle?: string;
    konamiStatus?: string;
    minStrength?: number;
    minCoins?: number;
    minEpics?: number;
    allowsSwap?: boolean;
    minPrice?: number;
    maxPrice?: number;
    manager?: string;
    sortBy?: string;
    limit?: number;
    offset?: number;
  };
  sortBy?: string;
  limit?: number;
  autoRefreshIntervalMs?: number;
}

export function useRealtimeListings(options: UseRealtimeListingsOptions = {}) {
  const {
    initialListings = [],
    filters,
    sortBy,
    limit = 24,
    autoRefreshIntervalMs = 25000,
  } = options;

  const [listings, setListings] = useState<Listing[]>(initialListings);
  const [newListingAlert, setNewListingAlert] = useState<Listing | null>(null);
  const [isLiveConnected, setIsLiveConnected] = useState(false);
  const [lastUpdated, setLastUpdated] = useState<Date>(new Date());
  const alertTimeoutRef = useRef<NodeJS.Timeout | null>(null);

  // Sync initialListings when props change (e.g. server navigations)
  useEffect(() => {
    setListings(initialListings);
  }, [initialListings]);

  // Check if a listing satisfies the active filters
  const satisfiesFilters = useCallback(
    (listing: Listing) => {
      if (!filters) return true;
      if (filters.platform && filters.platform !== "all" && listing.platform !== filters.platform) {
        return false;
      }
      if (filters.playstyle && filters.playstyle !== "all" && listing.primary_playstyle !== filters.playstyle) {
        return false;
      }
      if (filters.konamiStatus && filters.konamiStatus !== "all" && listing.konami_id_status !== filters.konamiStatus) {
        return false;
      }
      if (filters.minStrength && (listing.overall_team_strength || 0) < filters.minStrength) {
        return false;
      }
      if (filters.minCoins && (listing.coin_balance || 0) < filters.minCoins) {
        return false;
      }
      if (filters.minEpics && (listing.epic_players_count || 0) < filters.minEpics) {
        return false;
      }
      if (filters.allowsSwap && !listing.allows_swap) {
        return false;
      }
      if (filters.minPrice && (listing.price || 0) < filters.minPrice) {
        return false;
      }
      if (filters.maxPrice && (listing.price || 0) > filters.maxPrice) {
        return false;
      }
      if (filters.manager && filters.manager.trim()) {
        const mgr = filters.manager.toLowerCase().trim();
        if (!listing.manager_name?.toLowerCase().includes(mgr)) return false;
      }
      if (filters.search) {
        const { minOvrPlus, tokens } = tokenizeSearchQuery(filters.search);
        if (minOvrPlus !== undefined) {
          if ((listing.overall_team_strength || 0) < minOvrPlus) return false;
        } else if (tokens.length > 0) {
          const titleLower = listing.title?.toLowerCase() || "";
          const descLower = listing.description?.toLowerCase() || "";
          const teamLower = listing.dream_team_name?.toLowerCase() || "";
          const managerLower = listing.manager_name?.toLowerCase() || "";
          const playersLower = (listing.key_players_list || []).map((p) => p.toLowerCase());
          const ovrString = String(listing.overall_team_strength || "");

          for (const rawToken of tokens) {
            const ovrPlusToken = rawToken.match(/^(\d{4})\+$/);
            if (ovrPlusToken) {
              if ((listing.overall_team_strength || 0) < Number(ovrPlusToken[1])) return false;
              continue;
            }
            const t = rawToken.toLowerCase();
            const exactOvrMatch = /^\d{4}$/.test(t) ? ovrString === t : ovrString.includes(t);
            const tokenMatches =
              titleLower.includes(t) ||
              descLower.includes(t) ||
              teamLower.includes(t) ||
              managerLower.includes(t) ||
              playersLower.some((p) => p.includes(t)) ||
              exactOvrMatch;
            if (!tokenMatches) return false;
          }
        }
      }
      return true;
    },
    [filters]
  );

  // Build query string for API polling
  const buildQueryString = useCallback(() => {
    const params = new URLSearchParams();
    const effectiveLimit = filters?.limit || limit;
    if (effectiveLimit) params.set("limit", String(effectiveLimit));
    if (filters?.offset) params.set("offset", String(filters.offset));
    if (filters?.search) params.set("search", filters.search);
    if (filters?.platform && filters.platform !== "all") params.set("platform", filters.platform);
    if (filters?.playstyle && filters.playstyle !== "all") params.set("playstyle", filters.playstyle);
    if (filters?.konamiStatus && filters.konamiStatus !== "all") params.set("konami", filters.konamiStatus);
    if (filters?.minStrength) params.set("minStrength", String(filters.minStrength));
    if (filters?.minCoins) params.set("minCoins", String(filters.minCoins));
    if (filters?.minEpics) params.set("minEpics", String(filters.minEpics));
    if (filters?.allowsSwap) params.set("swap", "1");
    if (filters?.minPrice) params.set("minPrice", String(filters.minPrice));
    if (filters?.maxPrice) params.set("maxPrice", String(filters.maxPrice));
    if (filters?.manager) params.set("manager", filters.manager);
    const activeSortBy = sortBy || filters?.sortBy;
    if (activeSortBy) params.set("sortBy", activeSortBy);
    return params.toString();
  }, [filters, limit, sortBy]);

  // Fetch fresh listings silently in the background
  const syncListings = useCallback(async () => {
    try {
      const qs = buildQueryString();
      const res = await fetch(`/api/listings?${qs}`, {
        cache: "no-store",
      });

      if (!res.ok) return;
      const data = await res.json();
      const fetched: Listing[] = Array.isArray(data?.listings) ? data.listings : [];

      setListings((prev) => {
        // Check if there are newly added or removed listings
        const prevIds = prev.map((l) => l.id).join(",");
        const nextIds = fetched.map((l) => l.id).join(",");

        if (prevIds !== nextIds) {
          // Detect brand new listing
          const oldIdSet = new Set(prev.map((l) => l.id));
          const newlyAdded = fetched.find((l) => !oldIdSet.has(l.id));

          if (newlyAdded && prev.length > 0) {
            setNewListingAlert(newlyAdded);
            if (alertTimeoutRef.current) clearTimeout(alertTimeoutRef.current);
            alertTimeoutRef.current = setTimeout(() => {
              setNewListingAlert(null);
            }, 6000);
          }

          setLastUpdated(new Date());
          return fetched;
        }

        // Refresh on any field used by cards/detail previews, not only price/status.
        const hasFieldChanges = fetched.some((item, idx) => {
          const old = prev[idx];
          return !old || listingDisplaySnapshot(old) !== listingDisplaySnapshot(item);
        });

        if (hasFieldChanges) {
          setLastUpdated(new Date());
          return fetched;
        }

        return prev;
      });
    } catch {
      // Non-blocking background sync
    }
  }, [buildQueryString]);

  // Primary: Supabase Realtime WebSocket Connection
  useEffect(() => {
    let supabase: ReturnType<typeof createClient> | null = null;
    let channel: any = null;

    try {
      supabase = createClient();
      channel = supabase
        .channel(`realtime:public:listings:${Math.random().toString(36).slice(2, 7)}`)
        .on(
          "postgres_changes",
          {
            event: "*",
            schema: "public",
            table: "listings",
          },
          async (payload) => {
            // Instant notification on any DB change
            setIsLiveConnected(true);

            if (payload.eventType === "INSERT") {
              // Immediately fetch the hydrated listing with images and seller profile
              try {
                if (supabase && payload.new?.id) {
                  const { data } = await supabase
                    .from("listings")
                    .select(`*, seller:profiles(${PUBLIC_SELLER_PROFILE_SELECT}), images:listing_images(*)`)
                    .eq("id", payload.new.id)
                    .single();

                  if (data && data.status === "published" && !data.deleted_at) {
                    const typedListing = sanitizeListingForPublic(data as Listing);

                    // Always announce newly published listing in alert banner
                    setNewListingAlert(typedListing);
                    if (alertTimeoutRef.current) clearTimeout(alertTimeoutRef.current);
                    alertTimeoutRef.current = setTimeout(() => {
                      setNewListingAlert(null);
                    }, 6000);

                    // Keep the active sort and page truthful. A new item can
                    // only be safely prepended to the first newest-sorted page.
                    if (satisfiesFilters(typedListing)) {
                      const activeSort = sortBy || filters?.sortBy || "newest";
                      const isFirstPage = !filters?.offset || filters.offset === 0;
                      if (activeSort === "newest" && isFirstPage) {
                        setListings((prev) => {
                          if (prev.some((l) => l.id === typedListing.id)) return prev;
                          const effectiveLimit = filters?.limit || limit;
                          return [typedListing, ...prev].slice(0, effectiveLimit);
                        });
                        setLastUpdated(new Date());
                      } else {
                        // Price/OVR/coin sorts and older pages need a fresh
                        // server-ordered result rather than a forced prepend.
                        void syncListings();
                      }
                    }
                  }
                }
              } catch {
                // Trigger fallback sync
                syncListings();
              }
            } else if (payload.eventType === "UPDATE") {
              const updated = payload.new;
              if (updated.status !== "published" || updated.deleted_at) {
                // If account was bought (sold) or delisted, remove from active grid
                setListings((prev) => prev.filter((l) => l.id !== updated.id));
              } else {
                // Refresh updated listing
                syncListings();
              }
            } else if (payload.eventType === "DELETE") {
              setListings((prev) => prev.filter((l) => l.id !== payload.old.id));
            }
          }
        )
        .subscribe((status) => {
          if (status === "SUBSCRIBED") {
            setIsLiveConnected(true);
          }
        });
    } catch {
      setIsLiveConnected(false);
    }

    return () => {
      if (channel && supabase) {
        supabase.removeChannel(channel).catch(() => {});
      }
      if (alertTimeoutRef.current) {
        clearTimeout(alertTimeoutRef.current);
      }
    };
  }, [syncListings, satisfiesFilters, filters, sortBy, limit]);

  // Secondary: Resilient heartbeat auto-refresh (only when browser tab is visible)
  useEffect(() => {
    const handleVisibilityChange = () => {
      if (document.visibilityState === "visible") {
        syncListings();
      }
    };

    document.addEventListener("visibilitychange", handleVisibilityChange);

    const interval = setInterval(() => {
      if (document.visibilityState === "visible") {
        syncListings();
      }
    }, autoRefreshIntervalMs);

    return () => {
      clearInterval(interval);
      document.removeEventListener("visibilitychange", handleVisibilityChange);
    };
  }, [syncListings, autoRefreshIntervalMs]);

  const dismissAlert = () => {
    setNewListingAlert(null);
    if (alertTimeoutRef.current) clearTimeout(alertTimeoutRef.current);
  };

  return {
    listings,
    newListingAlert,
    dismissAlert,
    isLiveConnected,
    lastUpdated,
    syncListings,
  };
}
