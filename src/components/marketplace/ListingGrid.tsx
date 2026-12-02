"use client";

import React, { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Listing, Platform } from "@/types/database";
import {
  ArrowRight,
  LayoutGrid,
  Repeat2,
  RotateCcw,
  Scale,
  SearchX,
  SlidersHorizontal,
  TableProperties,
  TrendingUp,
  X,
} from "lucide-react";
import { getButtonClasses } from "@/components/ui/Button";
import { ListingCard } from "./ListingCard";
import { ListingTableView } from "./ListingTableView";
import {
  BrowseMatchmakerPanel,
  type MatchmakerGoal,
} from "./BrowseMatchmakerPanel";
import { QuickInspectDrawer } from "./QuickInspectDrawer";
import { SaveSearchAlertButton } from "./SaveSearchAlertButton";
import { useRealtimeListings } from "@/hooks/useRealtimeListings";
import { useFavoriteStatuses } from "@/hooks/useFavoriteStatuses";
import {
  clearCompareSquads,
  toggleCompareListing,
} from "@/lib/compare/compareStore";
import {
  buildPreFilledWantedHref,
  computeMarketSnapshot,
  countHiddenDuplicatesByPrimary,
  groupDuplicateReposts,
  type BrowseFacetsSummary,
} from "@/lib/marketplace/listingFilters";
import { formatCurrency, formatSmartListingTitle } from "@/lib/utils";

export interface ListingGridProps {
  listings: Listing[];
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
  isLoading?: boolean;
  nowMs?: number;
  currentBrowseHref?: string;
  facets?: BrowseFacetsSummary;
  initialViewMode?: "grid" | "table";
  initialOpenMatchmaker?: boolean;
}

function syncUiParamInUrl(key: "view" | "matchmaker", value: string | null) {
  if (typeof window === "undefined") return;
  try {
    const url = new URL(window.location.href);
    if (value) {
      url.searchParams.set(key, value);
    } else {
      url.searchParams.delete(key);
    }
    const qs = url.searchParams.toString();
    window.history.replaceState(null, "", qs ? `${url.pathname}?${qs}` : url.pathname);
  } catch {
    // Non-fatal UI URL sync guard
  }
}

export function ListingGrid({
  listings: initialListings,
  filters,
  isLoading = false,
  nowMs,
  currentBrowseHref = "/browse",
  facets,
  initialViewMode = "grid",
  initialOpenMatchmaker = false,
}: ListingGridProps) {
  const router = useRouter();
  const { listings, newListingAlert, dismissAlert } = useRealtimeListings({
    initialListings,
    filters,
    limit: filters?.limit || 24,
    autoRefreshIntervalMs: 25000,
  });
  const { statuses: favoriteStatuses, loading: favoriteStatusesLoading } =
    useFavoriteStatuses(listings);

  const [viewMode, setViewMode] = useState<"grid" | "table">(initialViewMode);
  const [showDuplicates, setShowDuplicates] = useState(false);
  const [quickInspectListing, setQuickInspectListing] = useState<Listing | null>(null);
  const [showMatchmaker, setShowMatchmaker] = useState(initialOpenMatchmaker);
  const [matchDevice, setMatchDevice] = useState<"all" | Platform>("all");
  const [matchBudget, setMatchBudget] = useState<number>(3000);
  const [matchGoal, setMatchGoal] = useState<MatchmakerGoal>("epics");

  const toggleViewMode = (mode: "grid" | "table") => {
    setViewMode(mode);
    syncUiParamInUrl("view", mode === "table" ? "table" : null);
  };

  const toggleMatchmaker = (nextOpen?: boolean) => {
    setShowMatchmaker((prev) => {
      const target = typeof nextOpen === "boolean" ? nextOpen : !prev;
      syncUiParamInUrl("matchmaker", target ? "1" : null);
      return target;
    });
  };

  const hasActiveFilters = Boolean(
    filters?.search ||
      (filters?.platform && filters.platform !== "all") ||
      (filters?.playstyle && filters.playstyle !== "all") ||
      (filters?.konamiStatus && filters.konamiStatus !== "all") ||
      filters?.allowsSwap ||
      filters?.minStrength ||
      filters?.minCoins ||
      filters?.minEpics ||
      filters?.minPrice ||
      filters?.maxPrice ||
      filters?.manager
  );

  const duplicateGroup = useMemo(() => groupDuplicateReposts(listings), [listings]);

  const duplicateCountByPrimaryId = useMemo(
    () =>
      countHiddenDuplicatesByPrimary(
        duplicateGroup.primary,
        duplicateGroup.hiddenDuplicates
      ),
    [duplicateGroup]
  );

  const visibleListings = showDuplicates ? listings : duplicateGroup.primary;
  // Price stats must describe the cards the buyer can actually see; folded
  // duplicate reposts are included only after the buyer chooses Show all.
  const marketSnapshot = useMemo(() => computeMarketSnapshot(visibleListings), [visibleListings]);

  const matchmakerPicks = useMemo(() => {
    if (!showMatchmaker || listings.length === 0) return [];
    let pool = [...duplicateGroup.primary];
    if (matchDevice !== "all") {
      const deviceFiltered = pool.filter((l) => l.platform === matchDevice);
      if (deviceFiltered.length > 0) pool = deviceFiltered;
    }
    if (matchBudget > 0) {
      const budgetFiltered = pool.filter((l) => Number(l.price || 0) <= matchBudget);
      if (budgetFiltered.length > 0) pool = budgetFiltered;
    }
    if (matchGoal === "swap") {
      const swapFiltered = pool.filter((l) => Boolean(l.allows_swap));
      if (swapFiltered.length > 0) pool = swapFiltered;
    }

    pool.sort((a, b) => {
      const epicsA = (a.epic_players_count || 0) + (a.big_time_players_count || 0);
      const epicsB = (b.epic_players_count || 0) + (b.big_time_players_count || 0);
      if (matchGoal === "epics") {
        return epicsB - epicsA || b.overall_team_strength - a.overall_team_strength;
      }
      if (matchGoal === "ovr") {
        return b.overall_team_strength - a.overall_team_strength || a.price - b.price;
      }
      if (matchGoal === "budget") {
        return a.price - b.price || b.overall_team_strength - a.overall_team_strength;
      }
      return epicsB - epicsA || a.price - b.price;
    });

    return pool.slice(0, 2);
  }, [showMatchmaker, listings.length, duplicateGroup.primary, matchDevice, matchBudget, matchGoal]);

  const swapQuickHref = useMemo(() => {
    const [path, qs = ""] = currentBrowseHref.split("?");
    const params = new URLSearchParams(qs);
    params.set("swap", "1");
    params.set("page", "1");
    return `${path}?${params.toString()}`;
  }, [currentBrowseHref]);

  const handleCompareTop3 = () => {
    const top3 = duplicateGroup.primary.slice(0, 3);
    if (top3.length < 2) return;
    clearCompareSquads();
    for (const item of top3) {
      toggleCompareListing(item);
    }
    router.push("/compare");
  };

  if (isLoading) {
    return (
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
        {Array.from({ length: 6 }).map((_, index) => (
          <div key={index} className="space-y-3 animate-pulse">
            <div className="aspect-[4/3] bg-sx-stone rounded-md" />
            <div className="h-4 bg-sx-elevated rounded w-4/5" />
            <div className="h-5 bg-sx-elevated rounded w-2/5" />
          </div>
        ))}
      </div>
    );
  }

  const wantedPrefillHref = buildPreFilledWantedHref(filters);

  const popularFallbackLinks = [
    {
      label: "Under KES 1,500",
      href: "/browse?maxPrice=1500",
      count: facets?.presetCounts.under1500,
    },
    {
      label: "3200+ OVR",
      href: "/browse?minStrength=3200",
      count: facets?.presetCounts.ovr3200,
    },
    {
      label: "Unlinked IDs",
      href: "/browse?konami=unlinked",
      count: facets?.presetCounts.unlinked,
    },
    {
      label: "Android Squads",
      href: "/browse?platform=android",
      count: facets?.presetCounts.android,
    },
    {
      label: "Swaps Paused",
      href: "/browse?swap=1",
      count: facets?.presetCounts.swap,
    },
  ].filter((c) => c.count === undefined || c.count > 0);

  return (
    <div className="space-y-4">
      {newListingAlert && (
        <div className="p-4 rounded-lg bg-sx-green-tint border border-sx-green-border flex items-center justify-between gap-4">
          <div className="min-w-0">
            <span className="text-[11px] font-bold uppercase tracking-wider text-sx-green-text">
              New Squad Listing Published
            </span>
            <p className="text-sm font-semibold text-sx-ink truncate">
              {formatSmartListingTitle(newListingAlert)} &middot;{" "}
              {formatCurrency(newListingAlert.price)} ({newListingAlert.overall_team_strength} OVR)
            </p>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <Link
              href={`/listings/${newListingAlert.id}`}
              className={getButtonClasses({ variant: "primary", size: "sm" })}
            >
              <span>View</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </Link>
            <button
              type="button"
              onClick={dismissAlert}
              className="p-1.5 rounded-md text-sx-muted hover:text-sx-ink transition-colors cursor-pointer"
              aria-label="Dismiss alert"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {/* Market Snapshot + View Mode + Compare Top 3 + Duplicate Toggle */}
      {listings.length > 0 && marketSnapshot && (
        <div className="rounded-xl bg-sx-subtle border border-sx-border p-3 sm:px-4 flex flex-col md:flex-row md:items-center justify-between gap-3 text-xs">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sx-muted">
            <span className="inline-flex items-center gap-1.5 font-bold text-sx-ink">
              <TrendingUp className="w-3.5 h-3.5 text-sx-green-text shrink-0" />
              <span>Page Range:</span>
            </span>
            <span className="font-mono font-semibold text-sx-ink">
              KES {marketSnapshot.minPrice.toLocaleString("en-KE")} &ndash;{" "}
              {marketSnapshot.maxPrice.toLocaleString("en-KE")}
            </span>
            <span aria-hidden="true">&middot;</span>
            <span>
              Page median{" "}
              <strong className="font-mono text-sx-ink">
                KES {marketSnapshot.medianPrice.toLocaleString("en-KE")}
              </strong>
            </span>
            {marketSnapshot.peakEpics > 0 && (
              <>
                <span aria-hidden="true">&middot;</span>
                <span>
                  Peak{" "}
                  <strong className="font-mono text-sx-ink">
                    {marketSnapshot.peakOvr} OVR
                  </strong>{" "}
                  /{" "}
                  <strong className="font-mono text-sx-green-text">
                    {marketSnapshot.peakEpics} Epics
                  </strong>
                </span>
              </>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {duplicateGroup.hiddenDuplicates.length > 0 && (
              <button
                type="button"
                onClick={() => setShowDuplicates((prev) => !prev)}
                className="px-2.5 py-1.5 rounded-lg bg-sx-canvas border border-sx-border hover:border-sx-border-strong text-[11px] font-semibold text-sx-ink transition-colors cursor-pointer"
              >
                {showDuplicates
                  ? `Fold ${duplicateGroup.hiddenDuplicates.length} duplicate${
                      duplicateGroup.hiddenDuplicates.length === 1 ? "" : "s"
                    }`
                  : `+${duplicateGroup.hiddenDuplicates.length} duplicate hidden · Show all`}
              </button>
            )}

            {!filters?.allowsSwap && facets && facets.presetCounts.swap > 0 && (
              <Link
                href={swapQuickHref}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-sx-canvas border border-sx-border hover:border-sx-green-border text-[11px] font-semibold text-sx-ink transition-colors"
              >
                <Repeat2 className="w-3 h-3 text-sx-green-text" />
                <span>Swaps Paused ({facets.presetCounts.swap})</span>
              </Link>
            )}

            <button
              type="button"
              aria-expanded={showMatchmaker}
              onClick={() => toggleMatchmaker()}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-[11px] font-bold transition-colors cursor-pointer ${
                showMatchmaker
                  ? "bg-sx-green border-sx-green text-white"
                  : "bg-sx-canvas border-sx-border hover:border-sx-green-border text-sx-ink"
              }`}
            >
              <SlidersHorizontal className="w-3 h-3" />
              <span>3-Tap Matchmaker</span>
            </button>

            {duplicateGroup.primary.length >= 2 && (
              <button
                type="button"
                onClick={handleCompareTop3}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-sx-canvas border border-sx-green-border text-[11px] font-bold text-sx-green-text hover:bg-sx-green hover:text-white transition-colors cursor-pointer"
              >
                <Scale className="w-3 h-3" />
                <span>
                  Compare Top {Math.min(3, duplicateGroup.primary.length)}
                </span>
              </button>
            )}

            <div
              role="group"
              aria-label="Browse layout view"
              className="inline-flex items-center rounded-lg bg-sx-canvas border border-sx-border p-0.5"
            >
              <button
                type="button"
                aria-label="Grid"
                aria-pressed={viewMode === "grid"}
                onClick={() => toggleViewMode("grid")}
                title="Screenshot Grid View"
                className={`inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-bold transition-colors cursor-pointer ${
                  viewMode === "grid"
                    ? "bg-sx-green text-white"
                    : "text-sx-muted hover:text-sx-ink"
                }`}
              >
                <LayoutGrid className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Grid</span>
              </button>
              <button
                type="button"
                aria-label="Table"
                aria-pressed={viewMode === "table"}
                onClick={() => toggleViewMode("table")}
                title="Compact Spec Table View"
                className={`inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-bold transition-colors cursor-pointer ${
                  viewMode === "table"
                    ? "bg-sx-green text-white"
                    : "text-sx-muted hover:text-sx-ink"
                }`}
              >
                <TableProperties className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Table</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Optional 3-Tap Squad Matchmaker Panel */}
      {showMatchmaker && listings.length > 0 && (
        <BrowseMatchmakerPanel
          matchDevice={matchDevice}
          onChangeDevice={setMatchDevice}
          matchBudget={matchBudget}
          onChangeBudget={setMatchBudget}
          matchGoal={matchGoal}
          onChangeGoal={setMatchGoal}
          picks={matchmakerPicks}
          onClose={() => toggleMatchmaker(false)}
          onQuickInspect={(sq) => setQuickInspectListing(sq)}
        />
      )}

      {listings.length === 0 ? (
        <div className="flex flex-col items-center justify-center text-center p-8 sm:p-12 rounded-xl border border-sx-border bg-sx-subtle space-y-5">
          <div className="w-12 h-12 rounded-full bg-sx-green-tint flex items-center justify-center text-sx-green-text">
            <SearchX className="w-5 h-5" />
          </div>

          <div className="space-y-1.5 max-w-md">
            <h3 className="text-base font-bold text-sx-ink">
              {hasActiveFilters
                ? "No squads match your current filters"
                : "No open squads available right now"}
            </h3>
            <p className="text-xs sm:text-sm text-sx-muted leading-relaxed">
              {hasActiveFilters
                ? "Save a drop alert below or post this exact spec to the Wanted Board so sellers pitch directly to your budget."
                : "Active squads are currently sold or inside a buyer's 24-hour inspection window. Have a Clean Konami ID squad ready to list?"}
            </p>
          </div>

          <div className="flex flex-wrap items-center justify-center gap-3">
            {hasActiveFilters ? (
              <Link
                href="/browse"
                className={getButtonClasses({ variant: "primary", size: "sm" })}
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Reset Filters</span>
              </Link>
            ) : (
              <Link
                href="/seller/create-listing"
                className={getButtonClasses({ variant: "primary", size: "sm" })}
              >
                Sell Your Squad
              </Link>
            )}
            <Link
              href={wantedPrefillHref}
              className={getButtonClasses({ variant: "outline", size: "sm" })}
            >
              Post Pre-Filled Buyer Request
            </Link>
          </div>

          {hasActiveFilters && filters && (
            <SaveSearchAlertButton
              filters={filters}
              currentBrowseHref={currentBrowseHref}
              variant="empty"
            />
          )}

          {hasActiveFilters && popularFallbackLinks.length > 0 && (
            <div className="flex flex-wrap items-center justify-center gap-1.5 pt-2 text-xs">
              <span className="text-sx-muted mr-1">Live right now:</span>
              {popularFallbackLinks.map((chip) => (
                <Link
                  key={chip.label}
                  href={chip.href}
                  className="px-2.5 py-1 rounded-full bg-sx-canvas border border-sx-border hover:border-sx-green text-sx-ink font-medium transition-colors"
                >
                  {chip.label}
                  {chip.count !== undefined ? ` (${chip.count})` : ""}
                </Link>
              ))}
            </div>
          )}
        </div>
      ) : viewMode === "table" ? (
        <ListingTableView
          listings={visibleListings}
          onQuickInspect={(sq) => setQuickInspectListing(sq)}
        />
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
          {visibleListings.map((listing, index) => (
            <React.Fragment key={listing.id}>
              <ListingCard
                listing={listing}
                priority={index < 3}
                nowMs={nowMs}
                duplicateCount={
                  showDuplicates ? 0 : duplicateCountByPrimaryId.get(listing.id) || 0
                }
                initialFavorited={favoriteStatuses[listing.id]}
                favoriteStatusLoading={
                  favoriteStatusesLoading && favoriteStatuses[listing.id] === undefined
                }
                onQuickInspect={(sq) => setQuickInspectListing(sq)}
              />
            </React.Fragment>
          ))}
        </div>
      )}

      <QuickInspectDrawer
        listing={quickInspectListing}
        allListings={visibleListings}
        onSelectListing={(sq) => setQuickInspectListing(sq)}
        onClose={() => setQuickInspectListing(null)}
        initialFavorited={
          quickInspectListing ? favoriteStatuses[quickInspectListing.id] : undefined
        }
        favoriteStatusLoading={
          Boolean(
            quickInspectListing &&
              favoriteStatusesLoading &&
              favoriteStatuses[quickInspectListing.id] === undefined
          )
        }
      />
    </div>
  );
}
