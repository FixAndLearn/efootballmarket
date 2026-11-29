"use client";

import { useEffect, useState } from "react";
import { Listing } from "@/types/database";

/** Load watchlist state for a visible page in one request instead of one per card. */
export function useFavoriteStatuses(listings: Listing[]) {
  const listingIds = Array.from(new Set(listings.map((listing) => listing.id).filter(Boolean)));
  const idsKey = listingIds.join(",");
  const [statuses, setStatuses] = useState<Record<string, boolean>>({});
  const [loading, setLoading] = useState(listingIds.length > 0);

  useEffect(() => {
    const ids = idsKey ? idsKey.split(",") : [];
    if (ids.length === 0) {
      setLoading(false);
      return;
    }

    const controller = new AbortController();
    setLoading(true);
    fetch(`/api/favorites?listingIds=${encodeURIComponent(idsKey)}`, {
      cache: "no-store",
      signal: controller.signal,
    })
      .then(async (response) => {
        if (!response.ok) throw new Error("Watchlist status unavailable");
        return response.json();
      })
      .then((data) => {
        if (data?.statuses && typeof data.statuses === "object") {
          setStatuses((current) => ({ ...current, ...data.statuses }));
        }
      })
      .catch((error) => {
        if (error?.name !== "AbortError") {
          // The explicit-state save endpoint remains safe if this read fails;
          // cards can still be saved without accidentally toggling off.
          console.warn("Could not load watchlist state for visible squads.");
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });

    return () => controller.abort();
  }, [idsKey]);

  return { statuses, loading };
}
