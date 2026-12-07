import { ListingFilters } from "@/components/marketplace/ListingFilters";
import { ListingGrid } from "@/components/marketplace/ListingGrid";
import { TrustBadgeGuide } from "@/components/marketplace/TrustBadgeGuide";
import { RecentlyViewedRow } from "@/components/marketplace/RecentlyViewedRow";
import { SaveSearchAlertButton } from "@/components/marketplace/SaveSearchAlertButton";
import { getButtonClasses } from "@/components/ui/Button";
import { GuideBanner } from "@/components/common/GuideBanner";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { getCachedBrowseFacetCatalog } from "@/lib/cache/publicHomepageCache";
import {
  BROWSE_PAGE_SIZE,
  computeBrowseFacets,
  parseListingFilterParams,
  type BrowseFacetEntry,
} from "@/lib/marketplace/listingFilters";
import { ListingService } from "@/services/listingService";
import { Listing, Platform, Playstyle } from "@/types/database";
import { getPlaystyleLabel, getShortPlatformLabel } from "@/lib/utils";
import { AlertCircle, ArrowLeft, ArrowRight, RotateCcw, ShieldCheck, X } from "lucide-react";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Metadata } from "next";

export const revalidate = 0;

export const metadata: Metadata = {
  title: "Browse eFootball Squad Listings in Kenya",
  description:
    "Compare seller-listed Android, iOS, PlayStation, and PC squads by KES price, OVR, Coins, and notable players. Listings are not pre-audited; checkout protection applies to eligible orders.",
  alternates: {
    canonical: "https://www.efootballmarket.co.ke/browse",
  },
  openGraph: {
    title: "Browse eFootball Squad Listings in Kenya | eFootballMarket",
    description:
      "Compare seller-listed Android, iOS, PlayStation, and PC squads by KES price, OVR, Coins, and notable players with 24-hour escrow protection.",
    url: "https://www.efootballmarket.co.ke/browse",
    type: "website",
  },
  twitter: {
    card: "summary_large_image",
    title: "Browse eFootball Squad Listings in Kenya | eFootballMarket",
    description:
      "Compare seller-listed Android, iOS, PlayStation, and PC squads by KES price, OVR, Coins, and notable players.",
  },
};

const SORT_OPTIONS = [
  { id: "newest", label: "Newest" },
  { id: "price_asc", label: "Lowest Price" },
  { id: "strength_desc", label: "Highest OVR" },
  { id: "epics_desc", label: "Most Epics" },
  { id: "coins_desc", label: "Most Coins" },
  { id: "price_desc", label: "Highest Price" },
] as const;

interface BrowsePageProps {
  searchParams: Promise<{
    search?: string;
    platform?: Platform | "all";
    playstyle?: Playstyle | "all";
    konami?: string;
    minStrength?: string;
    minEpics?: string;
    minCoins?: string;
    swap?: string;
    manager?: string;
    minPrice?: string;
    maxPrice?: string;
    sortBy?:
      | "newest"
      | "price_asc"
      | "price_desc"
      | "strength_desc"
      | "coins_desc"
      | "epics_desc"
      | "views";
    page?: string;
    view?: string;
    matchmaker?: string;
  }>;
}

function buildPaginationSlots(currentPage: number, totalPages: number): Array<number | "ellipsis"> {
  if (totalPages <= 7) {
    return Array.from({ length: totalPages }, (_, i) => i + 1);
  }
  const pages = new Set<number>([1, totalPages, currentPage - 1, currentPage, currentPage + 1]);
  const sorted = Array.from(pages)
    .filter((p) => p >= 1 && p <= totalPages)
    .sort((a, b) => a - b);

  const slots: Array<number | "ellipsis"> = [];
  for (let i = 0; i < sorted.length; i++) {
    if (i > 0 && sorted[i] - sorted[i - 1] > 1) {
      slots.push("ellipsis");
    }
    slots.push(sorted[i]);
  }
  return slots;
}

export default async function BrowsePage({ searchParams }: BrowsePageProps) {
  const nowMs = Date.now();
  const resolvedSearchParams = await searchParams;
  const supabase = await createServerSupabaseClient();
  const listingService = new ListingService(supabase);

  const normalized = parseListingFilterParams(resolvedSearchParams);
  const currentPage = normalized.page;
  const {
    search,
    platform,
    playstyle,
    konamiStatus,
    minPrice,
    maxPrice,
    priceRangeInverted,
    minStrength,
    minEpics,
    minCoins,
    allowsSwap,
    manager,
    sortBy: activeSort,
  } = normalized;

  const filters = {
    search,
    platform,
    playstyle,
    konamiStatus,
    minStrength,
    minEpics,
    minCoins,
    allowsSwap,
    manager,
    minPrice,
    maxPrice,
    sortBy: activeSort,
    limit: BROWSE_PAGE_SIZE,
    offset: (currentPage - 1) * BROWSE_PAGE_SIZE,
  };

  let listings: Listing[] = [];
  let totalCount = 0;
  let loadError: string | null = null;
  let outOfRange = false;
  let facetEntries: BrowseFacetEntry[] = [];
  let facetTruncated = false;

  const [listingsOutcome, facetOutcome] = await Promise.allSettled([
    listingService.getListings(filters),
    getCachedBrowseFacetCatalog(),
  ]);

  if (listingsOutcome.status === "fulfilled") {
    listings = listingsOutcome.value.listings;
    totalCount = listingsOutcome.value.totalCount;
    outOfRange = listingsOutcome.value.outOfRange === true;
  } else {
    loadError =
      listingsOutcome.reason instanceof Error
        ? listingsOutcome.reason.message
        : "Unknown listing query failure";
    console.error("[browse] listing query failed:", loadError);
  }

  if (facetOutcome.status === "fulfilled") {
    facetEntries = facetOutcome.value.entries;
    facetTruncated = facetOutcome.value.truncated;
  }

  const facets = computeBrowseFacets(facetEntries);
  const totalPages = Math.max(1, Math.ceil(totalCount / BROWSE_PAGE_SIZE));

  const canonicalBaseQuery: Record<string, string | undefined> = {
    search,
    platform,
    playstyle,
    konami: konamiStatus,
    minStrength: minStrength !== undefined ? String(minStrength) : undefined,
    minEpics: minEpics !== undefined ? String(minEpics) : undefined,
    minCoins: minCoins !== undefined ? String(minCoins) : undefined,
    swap: allowsSwap ? "1" : undefined,
    manager,
    minPrice: minPrice !== undefined ? String(minPrice) : undefined,
    maxPrice: maxPrice !== undefined ? String(maxPrice) : undefined,
    sortBy: activeSort !== "newest" ? activeSort : undefined,
    page: currentPage > 1 ? String(currentPage) : undefined,
  };

  const buildQueryHref = (overrides: Record<string, string | undefined>) => {
    const params = new URLSearchParams();
    const merged: Record<string, string | undefined> = {
      ...canonicalBaseQuery,
      ...overrides,
    };
    Object.entries(merged).forEach(([k, v]) => {
      if (!v || (k === "sortBy" && v === "newest") || (k === "page" && v === "1")) {
        return;
      }
      params.set(k, v);
    });
    const qs = params.toString();
    return qs ? `/browse?${qs}` : "/browse";
  };

  const currentBrowseHref = buildQueryHref({});

  if (!loadError && (outOfRange || (totalCount > 0 && currentPage > totalPages))) {
    redirect(buildQueryHref({ page: undefined }));
  }

  const hasActiveFilters = Boolean(
    search ||
      platform ||
      playstyle ||
      konamiStatus ||
      minStrength !== undefined ||
      minEpics !== undefined ||
      minCoins !== undefined ||
      allowsSwap ||
      manager ||
      minPrice !== undefined ||
      maxPrice !== undefined
  );

  const rangeStart = totalCount === 0 ? 0 : (currentPage - 1) * BROWSE_PAGE_SIZE + 1;
  const rangeEnd = totalCount === 0 ? 0 : Math.min(totalCount, rangeStart + listings.length - 1);
  const paginationSlots = buildPaginationSlots(currentPage, totalPages);

  const catalogJsonLd = {
    "@context": "https://schema.org",
    "@type": "CollectionPage",
    name: "Browse eFootball Squad Listings in Kenya",
    url: "https://www.efootballmarket.co.ke/browse",
    numberOfItems: totalCount,
  };

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-8 pb-24 md:pb-10 w-full space-y-5 sm:space-y-6">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: JSON.stringify(catalogJsonLd).replace(/</g, "\\u003c"),
        }}
      />

      {/* Header */}
      <div className="border-b border-sx-border pb-4 sm:pb-5 flex flex-col md:flex-row md:items-end justify-between gap-4">
        <div className="space-y-1.5">
          <div className="flex items-center gap-3 flex-wrap">
            <h1 className="text-2xl sm:text-3xl font-extrabold text-sx-ink font-display tracking-tight">
              Browse Squads
            </h1>
            {totalCount > 0 && (
              <span className="px-2.5 py-0.5 rounded-full bg-sx-green-tint border border-sx-green-border text-sx-green-text text-xs font-bold">
                {totalCount} {totalCount === 1 ? "Squad" : "Squads"}
              </span>
            )}
          </div>
          <p className="text-xs sm:text-sm text-sx-muted flex items-center gap-1.5">
            <ShieldCheck className="w-3.5 h-3.5 text-sx-green-text shrink-0" />
            <span>
              Follow the protected checkout instructions. Completed purchases release seller payouts through the guarded escrow flow and reviewed manual M-Pesa withdrawals.
            </span>
          </p>
        </div>

        <div className="hidden sm:flex items-center gap-2.5 shrink-0">
          <Link
            href="/wanted"
            className={getButtonClasses({ variant: "outline", size: "sm" })}
          >
            Request a Squad
          </Link>
          <Link
            href="/seller/create-listing"
            className={getButtonClasses({ variant: "primary", size: "sm" })}
          >
            Sell Your Squad
          </Link>
        </div>
      </div>

      <GuideBanner
        id="browse"
        text="Compare platforms, prices and seller badges freely — payment goes through escrow Till 1572931, not to anyone's personal number."
        href="/fraud-prevention"
        linkLabel="Stay safe"
      />

      {/* Plain-Language Trust Badge Guide */}
      <TrustBadgeGuide />

      {priceRangeInverted && (
        <div
          role="alert"
          className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-xl border border-sx-amber-border bg-sx-amber-tint px-4 py-3 text-xs"
        >
          <p className="text-sx-ink">
            Your minimum price is higher than your maximum, so that price filter was ignored.
          </p>
          <Link
            href={buildQueryHref({ minPrice: undefined, maxPrice: undefined, page: "1" })}
            className="font-bold text-sx-ink underline underline-offset-2 shrink-0"
          >
            Clear price range
          </Link>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 lg:gap-7 items-start">
        <div className="lg:col-span-3 min-w-0 lg:sticky lg:top-[116px]">
          <ListingFilters
            facetCatalog={facetEntries}
            facets={facets}
            facetCatalogTruncated={facetTruncated}
          />
        </div>

        <div className="lg:col-span-9 min-w-0 space-y-5">
          {/* Desktop Result Count & Sort Strip */}
          <div className="hidden lg:flex items-center justify-between gap-3 pb-3 border-b border-sx-border text-xs">
            <span className="text-sx-muted font-medium shrink-0">
              {totalCount > 0 ? (
                <>
                  Showing <strong className="text-sx-ink">{rangeStart}&ndash;{rangeEnd}</strong> of{" "}
                  <strong className="text-sx-ink">{totalCount}</strong>{" "}
                  {totalCount === 1 ? "squad" : "squads"}
                </>
              ) : (
                "No matching squads"
              )}
            </span>

            <div className="flex items-center gap-2 min-w-0">
              <span className="text-sx-muted font-medium shrink-0">Sort by:</span>
              <div className="flex flex-wrap items-center gap-1.5">
                {SORT_OPTIONS.map((opt) => {
                  const isSelected = activeSort === opt.id;
                  return (
                    <Link
                      key={opt.id}
                      href={buildQueryHref({ sortBy: opt.id, page: "1" })}
                      className={`px-2.5 py-1.5 rounded-full border font-semibold whitespace-nowrap transition-colors ${
                        isSelected
                          ? "bg-sx-green border-sx-green text-white"
                          : "bg-sx-subtle border-sx-border text-sx-ink hover:border-sx-border-strong"
                      }`}
                    >
                      {opt.label}
                    </Link>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Mobile Result Range Summary */}
          {!loadError && totalCount > 0 && (
            <div className="flex lg:hidden items-center justify-between text-xs text-sx-muted">
              <span>
                Showing <strong className="text-sx-ink">{rangeStart}&ndash;{rangeEnd}</strong> of{" "}
                <strong className="text-sx-ink">{totalCount}</strong>{" "}
                {totalCount === 1 ? "squad" : "squads"}
              </span>
              {totalPages > 1 && (
                <span className="font-mono">
                  Page {currentPage}/{totalPages}
                </span>
              )}
            </div>
          )}

          {hasActiveFilters && (
            <div className="flex flex-wrap items-center gap-2 pb-3 border-b border-sx-border text-xs">
              <span className="text-sx-muted font-medium mr-1">Active Filters:</span>
              {search && (
                <Link
                  href={buildQueryHref({ search: undefined, page: "1" })}
                  title="Remove search filter"
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-sx-subtle hover:bg-sx-stone border border-sx-border text-sx-ink font-medium transition-colors"
                >
                  <span>&ldquo;{search}&rdquo;</span>
                  <X className="w-3 h-3 text-sx-muted" />
                </Link>
              )}
              {allowsSwap && (
                <Link
                  href={buildQueryHref({ swap: undefined, page: "1" })}
                  title="Remove swap-preference filter"
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-sx-green-tint border border-sx-green-border text-sx-green-text font-semibold transition-colors"
                >
                  <span>Swap Preference</span>
                  <X className="w-3 h-3" />
                </Link>
              )}
              {konamiStatus && (
                <Link
                  href={buildQueryHref({ konami: undefined, page: "1" })}
                  title="Remove Konami ID status filter"
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-sx-green-tint border border-sx-green-border text-sx-green-text font-semibold transition-colors"
                >
                  <span>
                    {konamiStatus === "unlinked" ? "Unlinked Konami ID" : "Konami ID Changeable"}
                  </span>
                  <X className="w-3 h-3" />
                </Link>
              )}
              {minStrength !== undefined && (
                <Link
                  href={buildQueryHref({ minStrength: undefined, page: "1" })}
                  title="Remove minimum OVR filter"
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-sx-subtle hover:bg-sx-stone border border-sx-border text-sx-ink font-semibold transition-colors"
                >
                  <span>{minStrength}+ OVR</span>
                  <X className="w-3 h-3 text-sx-muted" />
                </Link>
              )}
              {minEpics !== undefined && (
                <Link
                  href={buildQueryHref({ minEpics: undefined, page: "1" })}
                  title="Remove minimum Epics filter"
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-sx-subtle hover:bg-sx-stone border border-sx-border text-sx-ink font-semibold transition-colors"
                >
                  <span>{minEpics}+ Epics</span>
                  <X className="w-3 h-3 text-sx-muted" />
                </Link>
              )}
              {platform && (
                <Link
                  href={buildQueryHref({ platform: undefined, page: "1" })}
                  title="Remove platform filter"
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-sx-subtle hover:bg-sx-stone border border-sx-border text-sx-ink font-medium transition-colors"
                >
                  <span>{getShortPlatformLabel(platform)}</span>
                  <X className="w-3 h-3 text-sx-muted" />
                </Link>
              )}
              {playstyle && (
                <Link
                  href={buildQueryHref({ playstyle: undefined, page: "1" })}
                  title="Remove playstyle filter"
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-sx-subtle hover:bg-sx-stone border border-sx-border text-sx-ink font-medium transition-colors"
                >
                  <span>{getPlaystyleLabel(playstyle)}</span>
                  <X className="w-3 h-3 text-sx-muted" />
                </Link>
              )}
              {minCoins !== undefined && (
                <Link
                  href={buildQueryHref({ minCoins: undefined, page: "1" })}
                  title="Remove minimum coins filter"
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-sx-subtle hover:bg-sx-stone border border-sx-border text-sx-ink font-medium transition-colors"
                >
                  <span>{minCoins.toLocaleString()}+ Coins</span>
                  <X className="w-3 h-3 text-sx-muted" />
                </Link>
              )}
              {manager && (
                <Link
                  href={buildQueryHref({ manager: undefined, page: "1" })}
                  title="Remove manager filter"
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-sx-subtle hover:bg-sx-stone border border-sx-border text-sx-ink font-medium transition-colors"
                >
                  <span>{manager}</span>
                  <X className="w-3 h-3 text-sx-muted" />
                </Link>
              )}
              {(minPrice !== undefined || maxPrice !== undefined) && (
                <Link
                  href={buildQueryHref({ minPrice: undefined, maxPrice: undefined, page: "1" })}
                  title="Remove price filter"
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-sx-subtle hover:bg-sx-stone border border-sx-border text-sx-ink font-mono font-medium transition-colors"
                >
                  <span>
                    KES {minPrice !== undefined ? minPrice.toLocaleString() : "0"} &ndash;{" "}
                    {maxPrice !== undefined ? maxPrice.toLocaleString() : "Any"}
                  </span>
                  <X className="w-3 h-3 text-sx-muted" />
                </Link>
              )}
              <div className="flex items-center gap-3 ml-auto">
                <SaveSearchAlertButton
                  filters={filters}
                  currentBrowseHref={currentBrowseHref}
                  variant="inline"
                />
                <Link
                  href="/browse"
                  className="inline-flex items-center gap-1 text-xs text-sx-green-text hover:underline font-semibold shrink-0"
                >
                  <X className="w-3.5 h-3.5" />
                  <span>Clear All</span>
                </Link>
              </div>
            </div>
          )}

          {loadError ? (
            <div
              role="alert"
              className="rounded-xl border border-sx-red-border bg-sx-red-tint p-6 sm:p-8 text-center space-y-3"
            >
              <div className="w-12 h-12 rounded-full bg-sx-canvas border border-sx-red-border flex items-center justify-center text-sx-red-text mx-auto">
                <AlertCircle className="w-5 h-5" />
              </div>
              <h2 className="text-base font-bold text-sx-ink">
                We couldn&apos;t load the squads
              </h2>
              <p className="text-xs sm:text-sm text-sx-muted max-w-md mx-auto leading-relaxed">
                We couldn&apos;t complete this catalogue request. Please try again; if it keeps happening, contact support. Viewing this page has not changed your account or any order.
              </p>
              <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
                <Link
                  href={buildQueryHref({})}
                  className={getButtonClasses({ variant: "primary", size: "sm" })}
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>Try again</span>
                </Link>
                <Link
                  href="/wanted"
                  className={getButtonClasses({ variant: "outline", size: "sm" })}
                >
                  Request a Squad
                </Link>
              </div>
            </div>
          ) : (
            <ListingGrid
              listings={listings}
              filters={filters}
              nowMs={nowMs}
              currentBrowseHref={currentBrowseHref}
              facets={facets}
              initialViewMode={resolvedSearchParams.view === "table" ? "table" : "grid"}
              initialOpenMatchmaker={resolvedSearchParams.matchmaker === "1"}
            />
          )}

          {/* Pagination Bar */}
          {!loadError && totalPages > 1 && (
            <nav
              aria-label="Squad catalog pagination"
              className="pt-4 border-t border-sx-border flex flex-wrap items-center justify-between gap-3"
            >
              {currentPage <= 1 ? (
                <span
                  aria-disabled="true"
                  className="inline-flex min-h-[42px] cursor-not-allowed items-center gap-1.5 rounded-lg border border-sx-border bg-sx-subtle px-4 py-2 text-xs font-bold text-sx-muted opacity-45"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                  <span>Previous</span>
                </span>
              ) : (
                <Link
                  rel="prev"
                  href={buildQueryHref({ page: String(currentPage - 1) })}
                  className="inline-flex min-h-[42px] items-center gap-1.5 rounded-lg border border-sx-border bg-sx-subtle px-4 py-2 text-xs font-bold text-sx-ink transition-colors hover:bg-sx-stone"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                  <span>Previous</span>
                </Link>
              )}

              <div className="flex items-center gap-1.5">
                {paginationSlots.map((slot, idx) =>
                  slot === "ellipsis" ? (
                    <span key={`gap-${idx}`} className="px-2 text-xs text-sx-muted">
                      &hellip;
                    </span>
                  ) : (
                    <Link
                      key={slot}
                      href={buildQueryHref({ page: String(slot) })}
                      aria-current={slot === currentPage ? "page" : undefined}
                      aria-label={`Page ${slot}`}
                      className={`inline-flex min-h-[42px] min-w-[42px] items-center justify-center rounded-lg border px-3 text-xs font-bold font-mono transition-colors ${
                        slot === currentPage
                          ? "bg-sx-green border-sx-green text-white"
                          : "bg-sx-subtle border-sx-border text-sx-ink hover:bg-sx-stone"
                      }`}
                    >
                      {slot}
                    </Link>
                  )
                )}
              </div>

              {currentPage >= totalPages ? (
                <span
                  aria-disabled="true"
                  className="inline-flex min-h-[42px] cursor-not-allowed items-center gap-1.5 rounded-lg border border-sx-border bg-sx-subtle px-4 py-2 text-xs font-bold text-sx-muted opacity-45"
                >
                  <span>Next</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </span>
              ) : (
                <Link
                  rel="next"
                  href={buildQueryHref({ page: String(currentPage + 1) })}
                  className="inline-flex min-h-[42px] items-center gap-1.5 rounded-lg border border-sx-border bg-sx-subtle px-4 py-2 text-xs font-bold text-sx-ink transition-colors hover:bg-sx-stone"
                >
                  <span>Next</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </Link>
              )}
            </nav>
          )}

          <RecentlyViewedRow minItems={1} />
        </div>
      </div>
    </div>
  );
}
