"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { Button, getButtonClasses } from "@/components/ui/Button";
import { AlertCircle, ArrowRight, RotateCcw, Search, Sparkles } from "lucide-react";
import { formatCurrency, formatSmartListingTitle, getShortPlatformLabel } from "@/lib/utils";
import { Listing } from "@/types/database";

export default function BrowseError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  const [listings, setListings] = useState<Listing[]>([]);
  const [loadingCatalog, setLoadingCatalog] = useState(true);
  const [catalogError, setCatalogError] = useState(false);
  const [retryCount, setRetryCount] = useState(0);

  const loadFallbackListings = useCallback(async () => {
    setLoadingCatalog(true);
    setCatalogError(false);
    try {
      const response = await fetch("/api/listings?limit=12&sortBy=newest", { cache: "no-store" });
      if (!response.ok) throw new Error(`Catalogue request failed (${response.status})`);
      const data = await response.json();
      setListings(Array.isArray(data.listings) ? data.listings : []);
    } catch (fallbackError) {
      setCatalogError(true);
      console.error("Browse fallback catalogue request failed:", fallbackError);
    } finally {
      setLoadingCatalog(false);
    }
  }, []);

  useEffect(() => {
    console.error("Browse route error caught:", error, error.digest ? `digest=${error.digest}` : "");
    loadFallbackListings();
  }, [error, loadFallbackListings, retryCount]);

  return (
    <section className="mx-auto w-full max-w-6xl px-4 py-8 sm:px-6 sm:py-12" aria-labelledby="browse-fallback-title">
      <div className="mx-auto max-w-2xl rounded-2xl border border-sx-amber-border bg-sx-subtle p-5 text-center sm:p-7">
        <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-2xl border border-sx-amber-border bg-sx-amber-tint text-sx-amber-text">
          <AlertCircle className="h-6 w-6" />
        </div>
        <h1 id="browse-fallback-title" className="text-xl font-extrabold text-sx-ink sm:text-2xl">
          Browse is having trouble loading
        </h1>
        <p className="mx-auto mt-2 max-w-xl text-sm leading-relaxed text-sx-muted">
          Your account and orders are unchanged. We&apos;re loading the available squads directly so you can keep browsing.
        </p>
        <div className="mt-4 flex flex-wrap justify-center gap-2">
          <Button
            type="button"
            variant="primary"
            size="sm"
            onClick={() => {
              setRetryCount((count) => count + 1);
              reset();
            }}
          >
            <RotateCcw className="mr-1.5 h-4 w-4" />
            Retry Browse
          </Button>
          <Link
            href="/browse"
            className={getButtonClasses({ variant: "outline", size: "sm" })}
          >
            <Search className="h-4 w-4" />
            Clear filters
          </Link>
        </div>
      </div>

      <div className="mt-7">
        <div className="mb-4 flex items-end justify-between gap-3">
          <div>
            <p className="text-xs font-bold uppercase tracking-wide text-sx-green-text">Marketplace fallback</p>
            <h2 className="mt-1 text-lg font-bold text-sx-ink">Available squads</h2>
          </div>
          {!loadingCatalog && listings.length > 0 && (
            <span className="text-xs text-sx-muted">Showing {listings.length} recent listings</span>
          )}
        </div>

        {loadingCatalog ? (
          <div role="status" className="rounded-xl border border-sx-border bg-sx-subtle p-6 text-center text-sm text-sx-muted">
            Loading available squads…
          </div>
        ) : catalogError ? (
          <div role="alert" className="rounded-xl border border-sx-red-border bg-sx-red-tint p-5 text-center">
            <p className="font-semibold text-sx-red-text">We couldn&apos;t reach the catalogue right now.</p>
            <button
              type="button"
              onClick={() => setRetryCount((count) => count + 1)}
              className="mt-2 text-sm font-bold text-sx-ink underline underline-offset-2"
            >
              Try loading squads again
            </button>
          </div>
        ) : listings.length === 0 ? (
          <div className="rounded-xl border border-sx-border bg-sx-subtle p-6 text-center text-sm text-sx-muted">
            No published squads are available right now. Check again shortly or post a request on the Wanted Board.
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {listings.map((listing) => {
              const imageUrl = Array.isArray(listing.images)
                ? listing.images.find((image) => image?.is_primary)?.image_url || listing.images[0]?.image_url
                : undefined;
              return (
                <Link
                  key={listing.id}
                  href={`/listings/${listing.id}`}
                  className="group overflow-hidden rounded-2xl border border-sx-border bg-sx-subtle transition hover:border-sx-green-border hover:bg-sx-stone"
                >
                  <div className="relative aspect-[16/10] overflow-hidden bg-sx-stone">
                    {imageUrl ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={imageUrl}
                        alt=""
                        loading="lazy"
                        className="h-full w-full object-cover object-top transition-transform group-hover:scale-[1.02]"
                        onError={(event) => { event.currentTarget.style.display = "none"; }}
                      />
                    ) : (
                      <div className="flex h-full items-center justify-center bg-gradient-to-br from-sx-green-tint to-sx-stone text-sx-green-text">
                        <Sparkles className="h-8 w-8" />
                      </div>
                    )}
                    <span className="absolute left-2 top-2 rounded-md bg-black/75 px-2 py-1 text-[10px] font-bold uppercase text-white">
                      {getShortPlatformLabel(listing.platform)}
                    </span>
                    <span className="absolute right-2 top-2 rounded-md border border-emerald-300/40 bg-black/80 px-2 py-1 font-mono text-[10px] font-bold text-emerald-200">
                      {listing.overall_team_strength} OVR
                    </span>
                  </div>
                  <div className="space-y-2 p-3.5">
                    <h3 className="line-clamp-2 text-sm font-bold text-sx-ink group-hover:text-sx-green-text">
                      {formatSmartListingTitle(listing)}
                    </h3>
                    <div className="flex items-center justify-between gap-2 border-t border-sx-border pt-2">
                      <span className="text-sm font-extrabold text-sx-ink">{formatCurrency(listing.price)}</span>
                      <span className="inline-flex items-center gap-1 text-xs font-bold text-sx-green-text">
                        Inspect <ArrowRight className="h-3.5 w-3.5" />
                      </span>
                    </div>
                  </div>
                </Link>
              );
            })}
          </div>
        )}
      </div>

      <div className="mt-7 rounded-xl border border-sx-border bg-sx-subtle p-4 text-center">
        <p className="text-sm font-semibold text-sx-ink">Looking for a particular squad?</p>
        <p className="mt-1 text-xs text-sx-muted">Post what you need and participating sellers can respond.</p>
        <Link
          href="/wanted"
          className={`mt-3 ${getButtonClasses({ variant: "secondary", size: "sm" })}`}
        >
          Open Wanted Board
        </Link>
      </div>
    </section>
  );
}
