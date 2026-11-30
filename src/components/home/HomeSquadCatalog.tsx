"use client";

import React, { useMemo, useState } from "react";
import Link from "next/link";
import { Listing } from "@/types/database";
import { ListingCard } from "@/components/marketplace/ListingCard";
import { QuickInspectDrawer } from "@/components/marketplace/QuickInspectDrawer";
import { SaveSearchAlertButton } from "@/components/marketplace/SaveSearchAlertButton";
import { useFavoriteStatuses } from "@/hooks/useFavoriteStatuses";
import { useCompareSquads } from "@/lib/compare/compareStore";
import {
  computeHomeMarketTiers,
  extractHomeHotTags,
  HomeHotTag,
  MarketTierTabId,
} from "@/lib/home/homepageInsights";
import {
  groupDuplicateReposts,
  matchesListingFacet,
} from "@/lib/marketplace/listingFilters";
import { Button, getButtonClasses } from "@/components/ui/Button";
import {
  ArrowDownUp,
  ArrowRight,
  ChevronDown,
  Flame,
  Scale,
  SlidersHorizontal,
  X,
} from "lucide-react";

type HomeTabId =
  | "all"
  | "unlinked"
  | "popular"
  | "budget1500"
  | "budget"
  | "meta3200"
  | "meta"
  | "trusted"
  | "epics"
  | "android"
  | "ios"
  | "swap";

type HomeSortId =
  | "newest"
  | "views_desc"
  | "price_asc"
  | "ovr_desc"
  | "epics_desc"
  | "coins_desc";

interface HomeSquadCatalogProps {
  listings: Listing[];
  totalSquads: number;
  nowMs?: number;
}

const SORT_LABELS: Record<HomeSortId, string> = {
  newest: "Newest",
  views_desc: "Most Viewed",
  price_asc: "Lowest KES",
  ovr_desc: "Highest OVR",
  epics_desc: "Most Epics",
  coins_desc: "Most Coins",
};

function mapTierToTab(tierId: MarketTierTabId): HomeTabId {
  if (tierId === "budget") return "budget1500";
  if (tierId === "meta") return "meta3200";
  if (tierId === "trusted") return "trusted";
  if (tierId === "epics") return "epics";
  if (tierId === "unlinked") return "unlinked";
  return "swap";
}

export function HomeSquadCatalog({
  listings,
  totalSquads,
  nowMs,
}: HomeSquadCatalogProps) {
  const [activeTab, setActiveTab] = useState<HomeTabId>("all");
  const [activeTag, setActiveTag] = useState<HomeHotTag | null>(null);
  const [sortBy, setSortBy] = useState<HomeSortId>("newest");
  const [visibleLimit, setVisibleLimit] = useState(8);
  const [showDuplicates, setShowDuplicates] = useState(false);
  const [quickInspectListing, setQuickInspectListing] = useState<Listing | null>(null);

  const { statuses: favoriteStatuses, loading: favoriteStatusesLoading } =
    useFavoriteStatuses(listings);
  const { count: compareCount } = useCompareSquads();

  const marketTiers = useMemo(
    () => computeHomeMarketTiers(listings),
    [listings]
  );

  const hotTags = useMemo(
    () => extractHomeHotTags(listings, 8),
    [listings]
  );

  const tabs: { id: HomeTabId; label: string; browseHref: string }[] = [
    { id: "all", label: "Latest Squads", browseHref: "/browse" },
    { id: "unlinked", label: "Unlinked ID", browseHref: "/browse?konami=unlinked" },
    { id: "popular", label: "Most Viewed", browseHref: "/browse?sortBy=views" },
    { id: "budget1500", label: "Under KES 1.5K", browseHref: "/browse?maxPrice=1500" },
    { id: "meta3200", label: "3200+ OVR", browseHref: "/browse?minStrength=3200" },
    { id: "epics", label: "15+ Epics", browseHref: "/browse?minEpics=15" },
    { id: "android", label: "Android", browseHref: "/browse?platform=android" },
    { id: "ios", label: "iOS", browseHref: "/browse?platform=ios" },
    { id: "swap", label: "Swap Open", browseHref: "/browse?swap=1" },
  ];

  const getEpicsCount = (l: Listing) =>
    Number(l.epic_players_count || 0) + Number(l.big_time_players_count || 0);

  const effectiveSort: HomeSortId =
    activeTab === "popular" && sortBy === "newest" ? "views_desc" : sortBy;

  const filteredRaw = useMemo(() => {
    const subset = listings.filter((l) => {
      const price = Number(l.price || 0);
      const ovr = Number(l.overall_team_strength || 0);
      if (activeTab === "unlinked" && l.konami_id_status !== "unlinked") return false;
      if (activeTab === "budget1500" && !(price > 0 && price <= 1500)) return false;
      if (activeTab === "budget" && !(price > 0 && price <= 3500)) return false;
      if (activeTab === "meta3200" && ovr < 3200) return false;
      if (activeTab === "meta" && ovr < 3150) return false;
      if (
        activeTab === "trusted" &&
        !(
          Number(l.seller?.completed_sales_count || 0) >= 1 ||
          Boolean(l.seller?.is_verified_seller)
        )
      ) {
        return false;
      }
      if (activeTab === "epics" && getEpicsCount(l) < 15) return false;
      if (activeTab === "android" && l.platform !== "android") return false;
      if (activeTab === "ios" && l.platform !== "ios") return false;
      if (activeTab === "swap" && !l.allows_swap) return false;

      if (activeTag) {
        const matched = matchesListingFacet(
          {
            title: l.title || "",
            description: l.description || "",
            price: Number(l.price || 0),
            platform: l.platform,
            primary_playstyle: l.primary_playstyle,
            overall_team_strength: Number(l.overall_team_strength || 0),
            coin_balance: Number(l.coin_balance || 0),
            epic_players_count: Number(l.epic_players_count || 0),
            allows_swap: Boolean(l.allows_swap),
            konami_id_status: l.konami_id_status || "unlinked",
            manager_name: l.manager_name || null,
            dream_team_name: l.dream_team_name || null,
            key_players_list: Array.isArray(l.key_players_list)
              ? l.key_players_list
              : [],
          },
          activeTag.kind === "manager"
            ? { manager: activeTag.value }
            : { search: activeTag.value }
        );
        if (!matched) return false;
      }

      return true;
    });

    const sorted = [...subset];
    if (effectiveSort === "views_desc") {
      sorted.sort(
        (a, b) => Number(b.views_count || 0) - Number(a.views_count || 0)
      );
    } else if (effectiveSort === "price_asc") {
      sorted.sort((a, b) => Number(a.price || 0) - Number(b.price || 0));
    } else if (effectiveSort === "ovr_desc") {
      sorted.sort(
        (a, b) =>
          Number(b.overall_team_strength || 0) -
          Number(a.overall_team_strength || 0)
      );
    } else if (effectiveSort === "epics_desc") {
      sorted.sort((a, b) => getEpicsCount(b) - getEpicsCount(a));
    } else if (effectiveSort === "coins_desc") {
      sorted.sort(
        (a, b) => Number(b.coin_balance || 0) - Number(a.coin_balance || 0)
      );
    }

    return sorted;
  }, [listings, activeTab, activeTag, effectiveSort]);

  const duplicateGroup = useMemo(
    () => groupDuplicateReposts(filteredRaw),
    [filteredRaw]
  );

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

  const filteredAll = showDuplicates ? filteredRaw : duplicateGroup.primary;

  const filtered = useMemo(
    () => filteredAll.slice(0, visibleLimit),
    [filteredAll, visibleLimit]
  );

  const activeAlertFilters = useMemo(() => {
    const base: Record<string, string | number | boolean | undefined> = {};
    if (activeTab === "unlinked") base.konamiStatus = "unlinked";
    else if (activeTab === "budget1500") base.maxPrice = 1500;
    else if (activeTab === "budget") base.maxPrice = 3500;
    else if (activeTab === "meta3200") base.minStrength = 3200;
    else if (activeTab === "meta") base.minStrength = 3150;
    else if (activeTab === "epics") base.minEpics = 15;
    else if (activeTab === "android") base.platform = "android";
    else if (activeTab === "ios") base.platform = "ios";
    else if (activeTab === "swap") base.allowsSwap = true;

    if (activeTag) {
      if (activeTag.kind === "manager") base.manager = activeTag.value;
      else base.search = activeTag.value;
    }
    return base;
  }, [activeTab, activeTag]);

  const activeTabMeta =
    tabs.find((t) => t.id === activeTab) ||
    (activeTab === "trusted"
      ? {
          id: "trusted",
          label: "Proven Sellers",
          browseHref: "/browse?sortBy=strength_desc",
        }
      : tabs[0]);

  const browseDestination = activeTag ? activeTag.browseHref : activeTabMeta.browseHref;

  const handleSelectTab = (nextTab: HomeTabId) => {
    setActiveTab(nextTab);
    setVisibleLimit(8);
    if (nextTab === "popular") {
      setSortBy("views_desc");
    } else if (activeTab === "popular" && sortBy === "views_desc") {
      setSortBy("newest");
    }
  };

  const handleToggleTag = (tag: HomeHotTag) => {
    setActiveTag((prev) =>
      prev && prev.value === tag.value && prev.kind === tag.kind ? null : tag
    );
    setVisibleLimit(8);
  };

  return (
    <div className="space-y-4 sm:space-y-5 min-w-0 max-w-full">
      {/* Live Market Tiers (100% computed from real DB rows) */}
      {marketTiers.length > 0 && (
        <div
          role="group"
          aria-label="Live market price tiers"
          className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 sm:gap-3"
        >
          {marketTiers.map((tier) => {
            const targetTab = mapTierToTab(tier.id);
            const isSelected = activeTab === targetTab;
            return (
              <button
                key={tier.id}
                type="button"
                aria-pressed={isSelected}
                onClick={() =>
                  handleSelectTab(isSelected ? "all" : targetTab)
                }
                className={`text-left p-3 sm:p-3.5 rounded-xl border transition-colors cursor-pointer ${
                  isSelected
                    ? "bg-sx-green-tint border-sx-green-border"
                    : "bg-sx-subtle hover:bg-sx-stone border-sx-border hover:border-sx-border-strong"
                }`}
              >
                <span className="flex items-center justify-between gap-2 w-full">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-sx-muted truncate">
                    {tier.title}
                  </span>
                  <span
                    className={`px-1.5 py-0.5 rounded text-[10px] font-mono font-bold shrink-0 ${
                      isSelected
                        ? "bg-sx-green text-white"
                        : "bg-sx-canvas border border-sx-border text-sx-ink"
                    }`}
                  >
                    {tier.count}
                  </span>
                </span>
                <span className="block text-sm sm:text-base font-extrabold font-mono text-sx-ink mt-1">
                  {tier.headlineStat}
                </span>
                <span className="block text-[11px] text-sx-muted mt-0.5 truncate">
                  {tier.sublabel}
                </span>
              </button>
            );
          })}
        </div>
      )}

      {/* Filter Pills + Zero-Latency Client Sort */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
        <div
          role="group"
          aria-label="Filter available squads"
          className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5"
        >
          {tabs.map((tab) => {
            const isSelected = tab.id === activeTab;
            return (
              <button
                key={tab.id}
                type="button"
                aria-pressed={isSelected}
                onClick={() => handleSelectTab(tab.id)}
                className={`min-h-10 px-3.5 py-2 rounded-full border text-xs font-semibold whitespace-nowrap transition-colors cursor-pointer ${
                  isSelected
                    ? "bg-sx-green border-sx-green text-white"
                    : "bg-sx-subtle border-sx-border text-sx-ink hover:border-sx-border-strong"
                }`}
              >
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>

        <div className="flex items-center justify-between sm:justify-end gap-2 shrink-0">
          <span className="text-[11.5px] text-sx-muted font-medium tabular-nums">
            Showing {filtered.length} of {filteredAll.length}
          </span>
          <label className="relative inline-flex items-center">
            <span className="sr-only">Sort squads</span>
            <ArrowDownUp
              className="w-3.5 h-3.5 text-sx-muted absolute left-3 pointer-events-none"
              aria-hidden="true"
            />
            <select
              aria-label="Sort squads"
              value={effectiveSort}
              onChange={(e) => setSortBy(e.target.value as HomeSortId)}
              className="h-9 pl-8 pr-7 rounded-lg bg-sx-subtle border border-sx-border hover:border-sx-border-strong text-xs font-semibold text-sx-ink focus:outline-none focus:border-sx-green cursor-pointer appearance-none"
            >
              {(Object.keys(SORT_LABELS) as HomeSortId[]).map((id) => (
                <option key={id} value={id}>
                  Sort: {SORT_LABELS[id]}
                </option>
              ))}
            </select>
            <ChevronDown
              className="w-3.5 h-3.5 text-sx-muted absolute right-2 pointer-events-none"
              aria-hidden="true"
            />
          </label>
        </div>
      </div>

      {/* Live Meta Players & Managers Quick-Tag Rail */}
      {hotTags.length > 0 && (
        <div
          role="group"
          aria-label="Filter by live meta players and managers"
          className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5 text-[11px]"
        >
          <span className="inline-flex items-center gap-1 text-sx-muted font-semibold shrink-0 mr-0.5">
            <Flame className="w-3.5 h-3.5 text-sx-amber-text" />
            <span>In Stock Now:</span>
          </span>
          {hotTags.map((tag) => {
            const isSelected =
              activeTag?.value === tag.value && activeTag?.kind === tag.kind;
            return (
              <button
                key={`${tag.kind}:${tag.value}`}
                type="button"
                aria-pressed={isSelected}
                onClick={() => handleToggleTag(tag)}
                className={`min-h-[30px] shrink-0 whitespace-nowrap inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border font-semibold transition-colors cursor-pointer ${
                  isSelected
                    ? "bg-sx-amber-tint border-sx-amber-border text-sx-amber-text"
                    : "bg-sx-canvas hover:bg-sx-stone border-sx-border text-sx-ink"
                }`}
              >
                <span>{tag.label}</span>
                <span className="font-mono text-[10px] opacity-75">
                  {tag.count}
                </span>
              </button>
            );
          })}
          {activeTag && (
            <button
              type="button"
              onClick={() => setActiveTag(null)}
              className="min-h-[30px] shrink-0 inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-sx-stone border border-sx-border text-[11px] font-semibold text-sx-ink hover:text-sx-red-text cursor-pointer"
            >
              <X className="w-3 h-3" />
              <span>Clear {activeTag.label}</span>
            </button>
          )}
        </div>
      )}

      {/* Utility Strip: Matchmaker + Compare + Duplicates + Drop Alert */}
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex flex-wrap items-center gap-2">
          <Link
            href="/browse?matchmaker=1"
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-sx-subtle border border-sx-border hover:border-sx-green-border text-xs font-bold text-sx-ink transition-colors"
          >
            <SlidersHorizontal className="w-3.5 h-3.5 text-sx-green-text" />
            <span>3-Tap Matchmaker</span>
          </Link>

          {compareCount > 0 && (
            <Link
              href="/compare"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-sx-green-tint border border-sx-green-border text-xs font-bold text-sx-green-text transition-colors"
            >
              <Scale className="w-3.5 h-3.5" />
              <span>Compare ({compareCount}/4)</span>
            </Link>
          )}

          {duplicateGroup.hiddenDuplicates.length > 0 && (
            <button
              type="button"
              onClick={() => setShowDuplicates((prev) => !prev)}
              className="px-2.5 py-1.5 rounded-full bg-sx-subtle border border-sx-border hover:border-sx-border-strong text-[11px] font-semibold text-sx-muted hover:text-sx-ink cursor-pointer"
            >
              {showDuplicates
                ? `Fold ${duplicateGroup.hiddenDuplicates.length} duplicate`
                : `+${duplicateGroup.hiddenDuplicates.length} duplicate collapsed`}
            </button>
          )}
        </div>

        <SaveSearchAlertButton
          filters={activeAlertFilters}
          currentBrowseHref={browseDestination}
          variant="inline"
          buttonLabel={
            activeTag
              ? `Alert on ${activeTag.label}`
              : activeTab === "all" || activeTab === "popular"
                ? "Alert on New Squads"
                : `Alert on ${activeTabMeta.label}`
          }
        />
      </div>

      <p role="status" aria-live="polite" className="sr-only">
        Showing {filtered.length} of {filteredAll.length} squad
        {filteredAll.length === 1 ? "" : "s"} for{" "}
        {activeTag ? activeTag.label : activeTabMeta.label}, sorted by{" "}
        {SORT_LABELS[effectiveSort]}.
      </p>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
        {filtered.map((listing, idx) => (
          <ListingCard
            key={listing.id}
            listing={listing}
            priority={idx < 2}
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
        ))}
      </div>

      <QuickInspectDrawer
        listing={quickInspectListing}
        allListings={filteredAll}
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

      {filtered.length > 0 &&
        (filteredAll.length > filtered.length ||
          totalSquads > filtered.length ||
          activeTab !== "all" ||
          Boolean(activeTag)) && (
          <div className="pt-2 flex flex-wrap items-center justify-center gap-2.5">
            {filteredAll.length > filtered.length && (
              <Button
                type="button"
                variant="secondary"
                size="md"
                onClick={() => setVisibleLimit((prev) => prev + 8)}
              >
                <span>
                  Show {Math.min(8, filteredAll.length - filtered.length)} More Here
                </span>
              </Button>
            )}
            <Link
              href={browseDestination}
              className={getButtonClasses({ variant: "outline", size: "md" })}
            >
              <span>
                {activeTag
                  ? `Browse All ${activeTag.label} Squads`
                  : activeTab === "all" || activeTab === "popular"
                    ? `View All ${totalSquads} Squad Listings`
                    : `Browse All ${activeTabMeta.label} Squads`}
              </span>
              <ArrowRight className="w-4 h-4" />
            </Link>
          </div>
        )}

      {filtered.length === 0 && (
        <div className="rounded-2xl border border-sx-border bg-sx-subtle p-5 sm:p-6 text-center space-y-3">
          <p className="text-sm font-bold text-sx-ink font-display">
            No matching squads in this combined quick filter
          </p>
          <p className="text-xs text-sx-muted max-w-md mx-auto leading-relaxed">
            Clear one filter or search the full catalogue for{" "}
            {activeTag ? `${activeTag.label} ` : ""}
            {activeTabMeta.label.toLowerCase()} matches.
          </p>
          <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-center gap-2 pt-1">
            <Link
              href={browseDestination}
              className={getButtonClasses({
                variant: "primary",
                size: "sm",
                className: "w-full sm:w-auto",
              })}
            >
              <span>Search Full Catalogue</span>
            </Link>
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="w-full sm:w-auto"
              onClick={() => {
                setActiveTag(null);
                handleSelectTab("all");
              }}
            >
              Reset Quick Filters
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
