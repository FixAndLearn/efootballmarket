"use client";

import React from "react";
import Link from "next/link";
import { Listing, Platform } from "@/types/database";
import { X } from "lucide-react";
import {
  formatCurrency,
  formatSmartListingTitle,
  getShortPlatformLabel,
} from "@/lib/utils";

export type MatchmakerGoal = "epics" | "ovr" | "budget" | "swap";

interface BrowseMatchmakerPanelProps {
  matchDevice: "all" | Platform;
  onChangeDevice: (device: "all" | Platform) => void;
  matchBudget: number;
  onChangeBudget: (budget: number) => void;
  matchGoal: MatchmakerGoal;
  onChangeGoal: (goal: MatchmakerGoal) => void;
  picks: Listing[];
  onClose: () => void;
  onQuickInspect: (listing: Listing) => void;
}

export function BrowseMatchmakerPanel({
  matchDevice,
  onChangeDevice,
  matchBudget,
  onChangeBudget,
  matchGoal,
  onChangeGoal,
  picks,
  onClose,
  onQuickInspect,
}: BrowseMatchmakerPanelProps) {
  return (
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
          onClick={onClose}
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
                onClick={() => onChangeDevice(opt.id)}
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
                onClick={() => onChangeBudget(cap)}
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
              { id: "swap" as const, label: "Swaps Paused" },
            ].map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => onChangeGoal(opt.id)}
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

      {picks.length > 0 && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-1">
          {picks.map((pick, idx) => {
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
                    onClick={() => onQuickInspect(pick)}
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
  );
}
