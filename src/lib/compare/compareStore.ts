"use client";

import { useCallback, useEffect, useState } from "react";
import { Listing } from "@/types/database";
import { formatSmartListingTitle } from "@/lib/utils";
import {
  MAX_COMPARE_SQUADS,
  listingToCompareSnapshotData,
  parseCompareIdsParam,
  buildCompareUrlPath,
  type CompareSquadSnapshot,
} from "./compareUtils";

export {
  MAX_COMPARE_SQUADS,
  parseCompareIdsParam,
  buildCompareUrlPath,
  type CompareSquadSnapshot,
};

const COMPARE_STORAGE_KEY = "efm_compare_squads_v1";
const COMPARE_EVENT_NAME = "efm:compare-updated";

export function listingToCompareSnapshot(listing: Listing): CompareSquadSnapshot {
  return listingToCompareSnapshotData(listing, formatSmartListingTitle(listing));
}

export function readCompareSquads(): CompareSquadSnapshot[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = localStorage.getItem(COMPARE_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.slice(0, MAX_COMPARE_SQUADS) : [];
  } catch {
    return [];
  }
}

function writeCompareSquads(items: CompareSquadSnapshot[]) {
  if (typeof window === "undefined") return;
  try {
    localStorage.setItem(
      COMPARE_STORAGE_KEY,
      JSON.stringify(items.slice(0, MAX_COMPARE_SQUADS))
    );
    window.dispatchEvent(new CustomEvent(COMPARE_EVENT_NAME));
  } catch {
    // ignore
  }
}

export function replaceCompareSnapshots(
  snapshots: CompareSquadSnapshot[]
): CompareSquadSnapshot[] {
  const next = snapshots.slice(0, MAX_COMPARE_SQUADS);
  writeCompareSquads(next);
  return next;
}

export function replaceCompareListings(
  listings: Listing[]
): CompareSquadSnapshot[] {
  const seen = new Set<string>();
  const next: CompareSquadSnapshot[] = [];
  for (const item of listings) {
    if (!item?.id || seen.has(item.id)) continue;
    seen.add(item.id);
    next.push(listingToCompareSnapshot(item));
    if (next.length >= MAX_COMPARE_SQUADS) break;
  }
  writeCompareSquads(next);
  return next;
}

export function toggleCompareListing(listing: Listing): {
  added: boolean;
  full: boolean;
  items: CompareSquadSnapshot[];
} {
  const current = readCompareSquads();
  const exists = current.some((item) => item.id === listing.id);
  if (exists) {
    const next = current.filter((item) => item.id !== listing.id);
    writeCompareSquads(next);
    return { added: false, full: false, items: next };
  }
  if (current.length >= MAX_COMPARE_SQUADS) {
    return { added: false, full: true, items: current };
  }
  const next = [...current, listingToCompareSnapshot(listing)];
  writeCompareSquads(next);
  return { added: true, full: false, items: next };
}

export function removeCompareSquad(id: string) {
  const current = readCompareSquads();
  writeCompareSquads(current.filter((item) => item.id !== id));
}

export function clearCompareSquads() {
  writeCompareSquads([]);
}

export function useCompareSquads() {
  const [items, setItems] = useState<CompareSquadSnapshot[]>([]);

  const sync = useCallback(() => {
    setItems(readCompareSquads());
  }, []);

  useEffect(() => {
    sync();
    window.addEventListener(COMPARE_EVENT_NAME, sync);
    window.addEventListener("storage", sync);
    return () => {
      window.removeEventListener(COMPARE_EVENT_NAME, sync);
      window.removeEventListener("storage", sync);
    };
  }, [sync]);

  const isSelected = useCallback(
    (id: string) => items.some((item) => item.id === id),
    [items]
  );

  return {
    items,
    count: items.length,
    isSelected,
    toggle: toggleCompareListing,
    remove: removeCompareSquad,
    clear: clearCompareSquads,
    replaceListings: replaceCompareListings,
    replaceSnapshots: replaceCompareSnapshots,
  };
}
