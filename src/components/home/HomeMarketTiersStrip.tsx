"use client";

import React from "react";
import { HomeMarketTier, MarketTierTabId } from "@/lib/home/homepageInsights";

interface HomeMarketTiersStripProps<TTab extends string> {
  tiers: HomeMarketTier[];
  activeTab: TTab;
  mapTierToTab: (tierId: MarketTierTabId) => TTab;
  onSelectTab: (nextTab: TTab) => void;
  allTabId: TTab;
}

export function HomeMarketTiersStrip<TTab extends string>({
  tiers,
  activeTab,
  mapTierToTab,
  onSelectTab,
  allTabId,
}: HomeMarketTiersStripProps<TTab>) {
  if (tiers.length === 0) return null;

  return (
    <div
      role="group"
      aria-label="Live market price tiers"
      className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 sm:gap-3"
    >
      {tiers.map((tier) => {
        const targetTab = mapTierToTab(tier.id);
        const isSelected = activeTab === targetTab;
        return (
          <button
            key={tier.id}
            type="button"
            aria-pressed={isSelected}
            onClick={() => onSelectTab(isSelected ? allTabId : targetTab)}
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
  );
}
