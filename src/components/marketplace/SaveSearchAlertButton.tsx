"use client";

import React, { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { Bell, BellRing, Check, Loader2, LogIn, Trash2 } from "lucide-react";
import { QuietAlertOptIn } from "@/components/common/QuietAlertOptIn";
import { buildPreFilledWantedHref } from "@/lib/marketplace/listingFilters";

interface SavedSearchItem {
  id: string;
  search_query: string | null;
  filters: Record<string, any>;
  created_at: string;
}

export interface SaveSearchAlertButtonProps {
  filters: {
    search?: string;
    platform?: string;
    playstyle?: string;
    konamiStatus?: string;
    minPrice?: number;
    maxPrice?: number;
    minStrength?: number;
    minEpics?: number;
    minCoins?: number;
    allowsSwap?: boolean;
    manager?: string;
  };
  currentBrowseHref: string;
  variant?: "inline" | "empty";
}

function buildFilterSignature(filters: SaveSearchAlertButtonProps["filters"]): string {
  const normalized: Record<string, string | number | boolean> = {};
  if (filters.platform && filters.platform !== "all") normalized.platform = filters.platform;
  if (filters.playstyle && filters.playstyle !== "all") normalized.playstyle = filters.playstyle;
  if (filters.konamiStatus && filters.konamiStatus !== "all") {
    normalized.konamiStatus = filters.konamiStatus;
  }
  if (filters.minPrice) normalized.minPrice = filters.minPrice;
  if (filters.maxPrice) normalized.maxPrice = filters.maxPrice;
  if (filters.minStrength) normalized.minStrength = filters.minStrength;
  if (filters.minEpics) normalized.minEpics = filters.minEpics;
  if (filters.minCoins) normalized.minCoins = filters.minCoins;
  if (filters.allowsSwap) normalized.allowsSwap = true;
  if (filters.manager?.trim()) normalized.manager = filters.manager.trim();

  return JSON.stringify({
    q: (filters.search || "").trim().toLowerCase(),
    f: Object.keys(normalized)
      .sort()
      .reduce<Record<string, string | number | boolean>>((acc, k) => {
        acc[k] = normalized[k];
        return acc;
      }, {}),
  });
}

export function SaveSearchAlertButton({
  filters,
  currentBrowseHref,
  variant = "inline",
}: SaveSearchAlertButtonProps) {
  const [authenticated, setAuthenticated] = useState<boolean | null>(null);
  const [savedSearches, setSavedSearches] = useState<SavedSearchItem[]>([]);
  const [saving, setSaving] = useState(false);
  const [guestPanelOpen, setGuestPanelOpen] = useState(false);
  const [statusMessage, setStatusMessage] = useState("");
  const [errorMessage, setErrorMessage] = useState("");

  const currentSig = useMemo(() => buildFilterSignature(filters), [filters]);

  const matchingSaved = useMemo(() => {
    return savedSearches.find((row) => {
      const f = row.filters || {};
      const sig = buildFilterSignature({
        search: row.search_query || undefined,
        platform: f.platform,
        playstyle: f.playstyle,
        konamiStatus: f.konamiStatus,
        minPrice: f.minPrice,
        maxPrice: f.maxPrice,
        minStrength: f.minStrength,
        minEpics: f.minEpics,
        minCoins: f.minCoins,
        allowsSwap: Boolean(f.allowsSwap),
        manager: f.manager,
      });
      return sig === currentSig;
    });
  }, [savedSearches, currentSig]);

  useEffect(() => {
    const controller = new AbortController();
    fetch("/api/saved-searches", { cache: "no-store", signal: controller.signal })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!data) return;
        setAuthenticated(Boolean(data.authenticated));
        if (Array.isArray(data.savedSearches)) {
          setSavedSearches(data.savedSearches);
        }
      })
      .catch(() => {
        // Silent fail: button remains interactive and will prompt auth/fallback on click
      });
    return () => controller.abort();
  }, [currentSig]);

  const handleToggleAlert = async () => {
    setErrorMessage("");
    setStatusMessage("");

    if (authenticated === false) {
      setGuestPanelOpen((prev) => !prev);
      return;
    }

    if (matchingSaved) {
      setSaving(true);
      try {
        const res = await fetch(
          `/api/saved-searches?id=${encodeURIComponent(matchingSaved.id)}`,
          { method: "DELETE" }
        );
        if (!res.ok) {
          throw new Error("Could not remove saved alert.");
        }
        setSavedSearches((prev) => prev.filter((item) => item.id !== matchingSaved.id));
        setStatusMessage("Drop alert removed.");
      } catch (err: any) {
        setErrorMessage(err?.message || "Could not remove alert.");
      } finally {
        setSaving(false);
      }
      return;
    }

    setSaving(true);
    try {
      const res = await fetch("/api/saved-searches", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          search: filters.search,
          platform: filters.platform,
          playstyle: filters.playstyle,
          konami: filters.konamiStatus,
          minPrice: filters.minPrice,
          maxPrice: filters.maxPrice,
          minStrength: filters.minStrength,
          minEpics: filters.minEpics,
          minCoins: filters.minCoins,
          swap: filters.allowsSwap ? "1" : undefined,
          manager: filters.manager,
        }),
      });

      if (res.status === 401) {
        setAuthenticated(false);
        setGuestPanelOpen(true);
        return;
      }

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Failed to save drop alert.");
      }

      if (data.savedSearch) {
        setAuthenticated(true);
        setSavedSearches((prev) => [
          data.savedSearch,
          ...prev.filter((item) => item.id !== data.savedSearch.id),
        ]);
        setStatusMessage("Saved! We will notify you when a matching squad drops.");
      }
    } catch (err: any) {
      setErrorMessage(err?.message || "Could not save drop alert.");
    } finally {
      setSaving(false);
    }
  };

  const wantedHref = buildPreFilledWantedHref(filters);

  return (
    <div className={variant === "empty" ? "w-full max-w-md space-y-2.5 text-left" : "space-y-2"}>
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={handleToggleAlert}
          disabled={saving}
          aria-pressed={Boolean(matchingSaved)}
          className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full border text-xs font-bold transition-colors cursor-pointer disabled:opacity-60 ${
            matchingSaved
              ? "bg-sx-green border-sx-green text-white"
              : "bg-sx-green-tint border-sx-green-border text-sx-green-text hover:bg-sx-green hover:text-white"
          }`}
        >
          {saving ? (
            <Loader2 className="w-3.5 h-3.5 animate-spin" />
          ) : matchingSaved ? (
            <Check className="w-3.5 h-3.5" />
          ) : (
            <BellRing className="w-3.5 h-3.5" />
          )}
          <span>{matchingSaved ? "Drop Alert Saved" : "Alert Me on New Drops"}</span>
          {matchingSaved && <Trash2 className="w-3 h-3 opacity-80" />}
        </button>

        {variant === "inline" && statusMessage && (
          <span className="text-[11px] font-medium text-sx-green-text">{statusMessage}</span>
        )}
        {errorMessage && (
          <span className="text-[11px] font-medium text-sx-red-text">{errorMessage}</span>
        )}
      </div>

      {guestPanelOpen && (
        <div className="p-3.5 rounded-xl bg-sx-subtle border border-sx-border space-y-2.5 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-bold text-sx-ink inline-flex items-center gap-1.5">
              <Bell className="w-3.5 h-3.5 text-sx-green-text" />
              <span>Save this exact filter alert</span>
            </span>
            <div className="flex items-center gap-2">
              <Link
                href={`/login?redirect=${encodeURIComponent(currentBrowseHref)}`}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-sx-green text-white font-bold text-[11px]"
              >
                <LogIn className="w-3 h-3" />
                <span>Sign in to save</span>
              </Link>
              <Link
                href={wantedHref}
                className="text-[11px] font-bold text-sx-green-text hover:underline"
              >
                Post to Wanted Board &rarr;
              </Link>
            </div>
          </div>
          <QuietAlertOptIn topic="new_squads" compact />
        </div>
      )}
    </div>
  );
}
