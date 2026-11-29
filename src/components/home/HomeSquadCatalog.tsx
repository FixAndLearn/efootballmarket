"use client";

import React, { useMemo, useState } from "react";
import Link from "next/link";
import { Listing } from "@/types/database";
import { ListingCard } from "@/components/marketplace/ListingCard";
import { useFavoriteStatuses } from "@/hooks/useFavoriteStatuses";
import { Button } from "@/components/ui/Button";
import { ArrowRight } from "lucide-react";

type HomeTabId = "all" | "meta" | "android" | "ios" | "budget" | "swap";

interface HomeSquadCatalogProps {
  listings: Listing[];
  totalSquads: number;
}

export function HomeSquadCatalog({ listings, totalSquads }: HomeSquadCatalogProps) {
  const [activeTab, setActiveTab] = useState<HomeTabId>("all");
  const { statuses: favoriteStatuses, loading: favoriteStatusesLoading } =
    useFavoriteStatuses(listings);

  const tabs: { id: HomeTabId; label: string; browseHref: string }[] = [
    { id: "all", label: "Latest Squads", browseHref: "/browse" },
    { id: "meta", label: "3150+ OVR", browseHref: "/browse?minStrength=3150" },
    { id: "android", label: "Android", browseHref: "/browse?platform=android" },
    { id: "ios", label: "iOS", browseHref: "/browse?platform=ios" },
    { id: "budget", label: "Under KES 3.5K", browseHref: "/browse?maxPrice=3500" },
    { id: "swap", label: "Swap Open", browseHref: "/browse?swap=1" },
  ];

  const filtered = useMemo(() => {
    const subset = listings.filter((l) => {
      if (activeTab === "meta") return (l.overall_team_strength || 0) >= 3150;
      if (activeTab === "android") return l.platform === "android";
      if (activeTab === "ios") return l.platform === "ios";
      if (activeTab === "budget") return Number(l.price || 0) > 0 && Number(l.price) <= 3500;
      if (activeTab === "swap") return Boolean(l.allows_swap);
      return true;
    });
    return subset.slice(0, 8);
  }, [listings, activeTab]);

  const activeTabMeta = tabs.find((t) => t.id === activeTab) || tabs[0];

  return (
    <div className="space-y-5 min-w-0 max-w-full">
      {tabs.length > 1 && (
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
                onClick={() => setActiveTab(tab.id)}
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
      )}

      <p role="status" aria-live="polite" className="sr-only">
        Showing {filtered.length} squad{filtered.length === 1 ? "" : "s"} for {activeTabMeta?.label || "the selected filter"}.
      </p>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
        {filtered.map((listing, idx) => (
          <ListingCard
            key={listing.id}
            listing={listing}
            priority={idx < 2}
            initialFavorited={favoriteStatuses[listing.id]}
            favoriteStatusLoading={
              favoriteStatusesLoading && favoriteStatuses[listing.id] === undefined
            }
          />
        ))}
      </div>

      {filtered.length > 0 && (totalSquads > filtered.length || activeTab !== "all") && (
        <div className="pt-2 flex justify-center">
          <Link href={activeTabMeta?.browseHref || "/browse"}>
            <Button variant="outline" size="md">
              <span>
                {activeTab === "all"
                  ? `View All ${totalSquads} Squad Listings`
                  : `Browse All ${activeTabMeta.label} Squads`}
              </span>
              <ArrowRight className="w-4 h-4" />
            </Button>
          </Link>
        </div>
      )}

      {/* The home page filters only the newest slice. Do not imply older
          matching listings do not exist when this local subset is empty. */}
      {filtered.length === 0 && (
        <div className="rounded-2xl border border-sx-border bg-sx-subtle p-5 sm:p-6 text-center space-y-3">
          <p className="text-sm font-bold text-sx-ink font-display">
            No recent squads in this quick view
          </p>
          <p className="text-xs text-sx-muted max-w-md mx-auto leading-relaxed">
            These shortcuts filter the newest listings shown on the homepage. Open the full catalogue to check every active squad for {activeTabMeta?.label.toLowerCase()} matches, or switch back to Latest Squads.
          </p>
          <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-center gap-2 pt-1">
            <Link href={activeTabMeta?.browseHref || "/browse"}>
              <Button variant="primary" size="sm" className="w-full sm:w-auto">
                <span>Browse {activeTabMeta?.label} Squads</span>
              </Button>
            </Link>
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="w-full sm:w-auto"
              onClick={() => setActiveTab("all")}
            >
              Show Latest Squads
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
