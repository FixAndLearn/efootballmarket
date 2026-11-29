"use client";

import React, { useMemo, useState } from "react";
import Link from "next/link";
import Image from "next/image";
import { useRouter } from "next/navigation";
import { Listing, Platform } from "@/types/database";
import {
  ArrowRight,
  Coins,
  Eye,
  Flame,
  LayoutGrid,
  Lock,
  Repeat2,
  RotateCcw,
  Scale,
  SearchX,
  SlidersHorizontal,
  Sparkles,
  TableProperties,
  TrendingUp,
  X,
} from "lucide-react";
import { getButtonClasses } from "@/components/ui/Button";
import { ListingCard } from "./ListingCard";
import { QuickInspectDrawer } from "./QuickInspectDrawer";
import { SaveSearchAlertButton } from "./SaveSearchAlertButton";
import { CompareButton } from "./CompareButton";
import { AdBanner } from "@/components/common/AdBanner";
import { useRealtimeListings } from "@/hooks/useRealtimeListings";
import { useFavoriteStatuses } from "@/hooks/useFavoriteStatuses";
import {
  clearCompareSquads,
  toggleCompareListing,
} from "@/lib/compare/compareStore";
import {
  buildPreFilledWantedHref,
  computeMarketSnapshot,
  groupDuplicateReposts,
  type BrowseFacetsSummary,
} from "@/lib/marketplace/listingFilters";
import {
  formatCompactNumber,
  formatCurrency,
  formatSmartListingTitle,
  getShortPlatformLabel,
} from "@/lib/utils";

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

type MatchmakerGoal = "epics" | "ovr" | "budget" | "swap";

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

  const duplicateCountByPrimaryId = useMemo(() => {
    const counts = new Map<string, number>();
    if (duplicateGroup.hiddenDuplicates.length === 0) return counts;

    const sigOf = (item: Listing) =>
      [
        item.seller_id || "",
        (item.title || "").trim().toLowerCase().replace(/\s+/g, " "),
        Number(item.overall_team_strength || 0),
        Math.round(Number(item.price || 0)),
        item.platform || "",
      ].join("|");

    const hiddenBySig = new Map<string, number>();
    for (const dup of duplicateGroup.hiddenDuplicates) {
      const s = sigOf(dup);
      hiddenBySig.set(s, (hiddenBySig.get(s) || 0) + 1);
    }
    for (const p of duplicateGroup.primary) {
      const c = hiddenBySig.get(sigOf(p)) || 0;
      if (c > 0) counts.set(p.id, c);
    }
    return counts;
  }, [duplicateGroup]);

  const visibleListings = showDuplicates ? listings : duplicateGroup.primary;
  const marketSnapshot = useMemo(() => computeMarketSnapshot(listings), [listings]);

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
      label: "Swap Open",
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
              <span>Market Range:</span>
            </span>
            <span className="font-mono font-semibold text-sx-ink">
              KES {marketSnapshot.minPrice.toLocaleString("en-KE")} &ndash;{" "}
              {marketSnapshot.maxPrice.toLocaleString("en-KE")}
            </span>
            <span aria-hidden="true">&middot;</span>
            <span>
              Median{" "}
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
                <span>Swap Open ({facets.presetCounts.swap})</span>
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
        <div className="rounded-xl bg-sx-subtle border border-sx-green-border p-4 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-bold text-sx-ink font-display">
                3-Tap Squad Matchmaker
              </h2>
              <p className="text-[11px] text-sx-muted">
                Picks the top 2 live squads from this view matching your device, KES ceiling, and goal.
              </p>
            </div>
            <button
              type="button"
              onClick={() => toggleMatchmaker(false)}
              aria-label="Close matchmaker"
              className="p-1.5 rounded-md text-sx-muted hover:text-sx-ink cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
            <div>
              <span className="block text-[10.5px] font-bold uppercase tracking-wider text-sx-muted mb-1.5">
                1. Device
              </span>
              <div className="flex flex-wrap gap-1.5">
                {[
                  { id: "all" as const, label: "Any" },
                  { id: "android" as const, label: "Android" },
                  { id: "ios" as const, label: "iOS" },
                ].map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setMatchDevice(opt.id)}
                    className={`px-2.5 py-1 rounded-full border font-semibold cursor-pointer ${
                      matchDevice === opt.id
                        ? "bg-sx-green border-sx-green text-white"
                        : "bg-sx-canvas border-sx-border text-sx-ink"
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <span className="block text-[10.5px] font-bold uppercase tracking-wider text-sx-muted mb-1.5">
                2. Max Budget
              </span>
              <div className="flex flex-wrap gap-1.5">
                {[1500, 3000, 5000, 15000].map((cap) => (
                  <button
                    key={cap}
                    type="button"
                    onClick={() => setMatchBudget(cap)}
                    className={`px-2.5 py-1 rounded-full border font-mono font-semibold cursor-pointer ${
                      matchBudget === cap
                        ? "bg-sx-green border-sx-green text-white"
                        : "bg-sx-canvas border-sx-border text-sx-ink"
                    }`}
                  >
                    {cap >= 15000 ? "All" : `<=${cap / 1000}K`}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <span className="block text-[10.5px] font-bold uppercase tracking-wider text-sx-muted mb-1.5">
                3. Priority
              </span>
              <div className="flex flex-wrap gap-1.5">
                {[
                  { id: "epics" as const, label: "Most Epics" },
                  { id: "ovr" as const, label: "Highest OVR" },
                  { id: "budget" as const, label: "Lowest KES" },
                  { id: "swap" as const, label: "Swap Open" },
                ].map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setMatchGoal(opt.id)}
                    className={`px-2.5 py-1 rounded-full border font-semibold cursor-pointer ${
                      matchGoal === opt.id
                        ? "bg-sx-green border-sx-green text-white"
                        : "bg-sx-canvas border-sx-border text-sx-ink"
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {matchmakerPicks.length > 0 && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-1">
              {matchmakerPicks.map((pick, idx) => {
                const epics =
                  (pick.epic_players_count || 0) + (pick.big_time_players_count || 0);
                return (
                  <div
                    key={pick.id}
                    className="rounded-xl bg-sx-canvas border border-sx-border p-3 flex items-center justify-between gap-3"
                  >
                    <div className="min-w-0 space-y-1">
                      <div className="flex items-center gap-1.5 text-[10.5px] font-mono font-bold text-sx-green-text uppercase">
                        <span>Match #{idx + 1}</span>
                        <span>&middot;</span>
                        <span>{getShortPlatformLabel(pick.platform)}</span>
                      </div>
                      <p className="text-xs font-bold text-sx-ink truncate">
                        {formatSmartListingTitle(pick)}
                      </p>
                      <p className="text-[11px] font-mono text-sx-muted">
                        {pick.overall_team_strength} OVR &middot; {epics} Epics &middot;{" "}
                        {pick.coin_balance || 0} Coins &middot;{" "}
                        <strong className="text-sx-ink">
                          {formatCurrency(pick.price, pick.currency)}
                        </strong>
                      </p>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => setQuickInspectListing(pick)}
                        className="px-2.5 py-1.5 rounded-lg bg-sx-subtle border border-sx-border hover:border-sx-green text-[11px] font-bold text-sx-ink cursor-pointer"
                      >
                        Peek
                      </button>
                      <Link
                        href={`/listings/${pick.id}`}
                        className="px-2.5 py-1.5 rounded-lg bg-sx-green text-white text-[11px] font-bold"
                      >
                        Inspect
                      </Link>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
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
        <div className="space-y-4">
          <div className="overflow-x-auto rounded-xl border border-sx-border bg-sx-canvas">
            <table className="w-full min-w-[780px] border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-sx-border bg-sx-subtle text-[11px] font-mono uppercase tracking-wider text-sx-muted">
                  <th className="p-3">Squad</th>
                  <th className="p-3">Device</th>
                  <th className="p-3">OVR</th>
                  <th className="p-3">Epics</th>
                  <th className="p-3">Coins</th>
                  <th className="p-3">Konami ID</th>
                  <th className="p-3">Ask (KES)</th>
                  <th className="p-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-sx-border">
                {visibleListings.map((listing) => {
                  const thumb =
                    listing.images?.find((img) => img.is_primary)?.image_url ||
                    listing.images?.[0]?.image_url;
                  const canOptimize =
                    Boolean(thumb) &&
                    (thumb!.startsWith("/") ||
                      thumb!.includes(".supabase.co") ||
                      thumb!.includes("images.unsplash.com"));
                  const epics =
                    (listing.epic_players_count || 0) +
                    (listing.big_time_players_count || 0);
                  const title = formatSmartListingTitle(listing);
                  const isUnlinked = listing.konami_id_status === "unlinked";
                  return (
                    <tr
                      key={listing.id}
                      className="hover:bg-sx-subtle/70 transition-colors"
                    >
                      <td className="p-3 max-w-[260px]">
                        <div className="flex items-center gap-2.5">
                          <div className="relative w-12 h-9 rounded-md overflow-hidden bg-sx-stone border border-sx-border shrink-0">
                            {thumb ? (
                              <Image
                                src={thumb}
                                alt=""
                                fill
                                sizes="48px"
                                unoptimized={!canOptimize}
                                className="object-cover"
                              />
                            ) : (
                              <span className="w-full h-full flex items-center justify-center text-[10px] font-mono font-bold text-sx-muted">
                                {listing.overall_team_strength}
                              </span>
                            )}
                          </div>
                          <div className="min-w-0">
                            <Link
                              href={`/listings/${listing.id}`}
                              className="font-bold text-sx-ink hover:text-sx-green-text line-clamp-1"
                            >
                              {title}
                            </Link>
                            <span className="inline-flex flex-wrap items-center gap-1.5 text-[11px] text-sx-muted truncate">
                              <span>{listing.manager_name || "Manager unlisted"}</span>
                              {listing.allows_swap && (
                                <span
                                  title={listing.swap_preferences || "Open to squad trade-in"}
                                  className="text-sx-green-text font-semibold"
                                >
                                  &middot; Swap Open
                                </span>
                              )}
                              {Number(listing.views_count || 0) >= 180 && (
                                <span className="inline-flex items-center gap-0.5 text-sx-amber-text font-semibold">
                                  <Flame className="w-3 h-3" />
                                  {formatCompactNumber(Number(listing.views_count))} views
                                </span>
                              )}
                            </span>
                          </div>
                        </div>
                      </td>
                      <td className="p-3 font-semibold text-sx-ink whitespace-nowrap">
                        {getShortPlatformLabel(listing.platform)}
                      </td>
                      <td className="p-3 font-mono font-bold text-sx-green-text whitespace-nowrap">
                        {listing.overall_team_strength}
                      </td>
                      <td className="p-3 font-mono text-sx-ink whitespace-nowrap">
                        <span className="inline-flex items-center gap-1">
                          <Sparkles className="w-3 h-3 text-sx-amber-text" />
                          {epics}
                        </span>
                      </td>
                      <td className="p-3 font-mono text-sx-ink whitespace-nowrap">
                        <span className="inline-flex items-center gap-1">
                          <Coins className="w-3 h-3 text-sx-amber-text" />
                          {formatCompactNumber(listing.coin_balance || 0)}
                        </span>
                      </td>
                      <td className="p-3 whitespace-nowrap">
                        <span
                          className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full border text-[10.5px] font-semibold ${
                            isUnlinked
                              ? "bg-sx-green-tint border-sx-green-border text-sx-green-text"
                              : "bg-sx-subtle border-sx-border text-sx-ink"
                          }`}
                        >
                          <Lock className="w-2.5 h-2.5" />
                          <span>{isUnlinked ? "Unlinked" : "Changeable"}</span>
                        </span>
                      </td>
                      <td className="p-3 font-mono font-extrabold text-sx-ink whitespace-nowrap">
                        {formatCurrency(listing.price, listing.currency)}
                      </td>
                      <td className="p-3 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => setQuickInspectListing(listing)}
                            aria-label={`Quick peek ${title}`}
                            className="h-8 px-2.5 rounded-full border border-sx-border bg-sx-subtle hover:border-sx-green text-[11px] font-bold text-sx-ink inline-flex items-center gap-1 cursor-pointer"
                          >
                            <Eye className="w-3 h-3" />
                            <span>Peek</span>
                          </button>
                          <CompareButton listing={listing} variant="pill" />
                          <Link
                            href={`/listings/${listing.id}`}
                            className="h-8 px-3 rounded-full bg-sx-green text-white text-[11px] font-bold inline-flex items-center"
                          >
                            Buy
                          </Link>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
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
              {index === 5 && visibleListings.length > 6 && (
                <div className="col-span-full">
                  <AdBanner slot="browse_in_feed_grid" format="in-feed" hasContent={true} />
                </div>
              )}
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
