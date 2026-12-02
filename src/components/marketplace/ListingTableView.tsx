"use client";

import React from "react";
import Link from "next/link";
import Image from "next/image";
import { Listing } from "@/types/database";
import { CompareButton } from "./CompareButton";
import { Coins, Eye, Flame, Lock, Sparkles } from "lucide-react";
import {
  formatCompactNumber,
  formatCurrency,
  formatSmartListingTitle,
  getShortPlatformLabel,
} from "@/lib/utils";

interface ListingTableViewProps {
  listings: Listing[];
  onQuickInspect: (listing: Listing) => void;
}

export function ListingTableView({ listings, onQuickInspect }: ListingTableViewProps) {
  return (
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
            {listings.map((listing) => {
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
                <tr key={listing.id} className="hover:bg-sx-subtle/70 transition-colors">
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
                              title="Historical preference only — new swaps and top-ups are paused"
                              className="text-sx-amber-text font-semibold"
                            >
                              &middot; Swap Paused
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
                        onClick={() => onQuickInspect(listing)}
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
  );
}
