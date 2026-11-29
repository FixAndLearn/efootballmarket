import { ListingFilters } from "@/components/marketplace/ListingFilters";
import { ListingGrid } from "@/components/marketplace/ListingGrid";
import { TrustBadgeGuide } from "@/components/marketplace/TrustBadgeGuide";
import { AdBanner } from "@/components/common/AdBanner";
import { Button } from "@/components/ui/Button";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { ListingService } from "@/services/listingService";
import { Listing, Platform, Playstyle } from "@/types/database";
import { getPlaystyleLabel } from "@/lib/utils";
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
};

const PAGE_SIZE = 24;

/**
 * Enum values accepted by the database CHECK constraints on
 * public.listings. Anything outside these sets is rejected by PostgREST with
 * a 400, which previously surfaced to the shopper as "no squads match your
 * filters" -- a claim about inventory made when no inventory query ever ran.
 */
const VALID_PLATFORMS = new Set([
  "android",
  "ios",
  "pc_steam",
  "playstation_4",
  "playstation_5",
  "xbox_one",
  "xbox_series_x",
]);

const VALID_PLAYSTYLES = new Set([
  "possession",
  "quick_counter",
  "long_ball_counter",
  "out_wide",
  "long_ball",
]);

const VALID_SORTS = new Set([
  "newest",
  "price_asc",
  "price_desc",
  "strength_desc",
  "coins_desc",
  "views",
]);

function toPositiveInt(raw: string | undefined): number | undefined {
  if (raw === undefined || raw === "") return undefined;
  const n = Number(raw);
  if (!Number.isFinite(n) || n <= 0) return undefined;
  return Math.floor(n);
}

const SORT_OPTIONS = [
  { id: "newest", label: "Newest" },
  { id: "price_asc", label: "Lowest Price" },
  { id: "strength_desc", label: "Highest OVR" },
  { id: "coins_desc", label: "Most Coins" },
  { id: "price_desc", label: "Highest Price" },
] as const;

interface BrowsePageProps {
  searchParams: Promise<{
    search?: string;
    platform?: Platform | "all";
    playstyle?: Playstyle | "all";
    minStrength?: string;
    minEpics?: string;
    minCoins?: string;
    swap?: string;
    manager?: string;
    minPrice?: string;
    maxPrice?: string;
    sortBy?: "newest" | "price_asc" | "price_desc" | "strength_desc" | "coins_desc" | "views";
    page?: string;
  }>;
}

export default async function BrowsePage({ searchParams }: BrowsePageProps) {
  const resolvedSearchParams = await searchParams;
  const supabase = await createServerSupabaseClient();
  const listingService = new ListingService(supabase);

  const currentPage = Math.max(1, Math.floor(Number(resolvedSearchParams.page)) || 1);

  // Drop unknown enum values instead of forwarding them to PostgREST. An
  // invalid value would 400 the whole query and render as an empty catalogue.
  const platform =
    resolvedSearchParams.platform && VALID_PLATFORMS.has(resolvedSearchParams.platform)
      ? resolvedSearchParams.platform
      : undefined;
  const playstyle =
    resolvedSearchParams.playstyle && VALID_PLAYSTYLES.has(resolvedSearchParams.playstyle)
      ? resolvedSearchParams.playstyle
      : undefined;
  const activeSort =
    resolvedSearchParams.sortBy && VALID_SORTS.has(resolvedSearchParams.sortBy)
      ? resolvedSearchParams.sortBy
      : "newest";

  const minPrice = toPositiveInt(resolvedSearchParams.minPrice);
  const maxPrice = toPositiveInt(resolvedSearchParams.maxPrice);
  // An inverted range can never match; treat it as "no price filter" rather
  // than returning a misleading zero-result catalogue.
  const priceRangeInverted =
    minPrice !== undefined && maxPrice !== undefined && minPrice > maxPrice;

  const filters = {
    search: resolvedSearchParams.search,
    platform,
    playstyle,
    minStrength: toPositiveInt(resolvedSearchParams.minStrength),
    minEpics: toPositiveInt(resolvedSearchParams.minEpics),
    minCoins: toPositiveInt(resolvedSearchParams.minCoins),
    allowsSwap: resolvedSearchParams.swap === "1",
    manager: resolvedSearchParams.manager,
    minPrice: priceRangeInverted ? undefined : minPrice,
    maxPrice: priceRangeInverted ? undefined : maxPrice,
    sortBy: activeSort,
    limit: PAGE_SIZE,
    offset: (currentPage - 1) * PAGE_SIZE,
  };

  let listings: Listing[] = [];
  let totalCount = 0;
  let loadError: string | null = null;
  let outOfRange = false;

  try {
    const result = await listingService.getListings(filters);
    listings = result.listings;
    totalCount = result.totalCount;
    outOfRange = result.outOfRange === true;
  } catch (err) {
    // Previously swallowed by a bare `catch {}`, which hid a malformed query
    // behind the "no squads match your filters" empty state.
    loadError = err instanceof Error ? err.message : "Unknown listing query failure";
    console.error("[browse] listing query failed:", loadError);
  }

  const totalPages = Math.max(1, Math.ceil(totalCount / PAGE_SIZE));

  // A stale or hand-edited ?page= beyond the last page used to render an empty
  // catalogue with "no open squads available right now" -- while stock was
  // live. Send the shopper to the last real page instead. Only redirect when
  // the query actually succeeded, so a genuine failure is never disguised as a
  // page clamp.
  if (!loadError && (outOfRange || (totalCount > 0 && currentPage > totalPages))) {
    // Keep every filter, drop the page number. Landing on page 1 of current
    // stock is the honest destination for a stale link -- and it is guaranteed
    // to exist, unlike guessing the last page when the total is unknown.
    const params = new URLSearchParams();
    Object.entries(resolvedSearchParams).forEach(([k, v]) => {
      if (v && k !== "page" && !(k === "sortBy" && v === "newest")) params.set(k, v);
    });
    const qs = params.toString();
    redirect(qs ? `/browse?${qs}` : "/browse");
  }

  const buildQueryHref = (overrides: Record<string, string | undefined>) => {
    const params = new URLSearchParams();
    Object.entries(resolvedSearchParams).forEach(([k, v]) => {
      if (v) params.set(k, v);
    });
    Object.entries(overrides).forEach(([k, v]) => {
      if (!v || (k === "sortBy" && v === "newest") || (k === "page" && v === "1")) {
        params.delete(k);
      } else {
        params.set(k, v);
      }
    });
    const qs = params.toString();
    return qs ? `/browse?${qs}` : "/browse";
  };

  const hasActiveFilters = Boolean(
    resolvedSearchParams.search ||
      (resolvedSearchParams.platform && resolvedSearchParams.platform !== "all") ||
      (resolvedSearchParams.playstyle && resolvedSearchParams.playstyle !== "all") ||
      resolvedSearchParams.minStrength ||
      resolvedSearchParams.minEpics ||
      resolvedSearchParams.minCoins ||
      resolvedSearchParams.swap === "1" ||
      resolvedSearchParams.manager ||
      (!priceRangeInverted &&
        (resolvedSearchParams.minPrice || resolvedSearchParams.maxPrice))
  );

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-8 pb-24 md:pb-10 w-full space-y-6">
      {/* Header */}
      <div className="border-b border-sx-border pb-5 flex flex-col md:flex-row md:items-end justify-between gap-4">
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
              Pay into M-Pesa Till <strong>1572931</strong> · Inspect the squad &amp; Link Data in-game for <strong>24 hours</strong> before the seller is paid.
            </span>
          </p>
        </div>

        <div className="hidden sm:flex items-center gap-2.5 shrink-0">
          <Link href="/wanted">
            <Button variant="outline" size="sm">
              Request a Squad
            </Button>
          </Link>
          <Link href="/seller/create-listing">
            <Button variant="primary" size="sm">
              Sell Your Squad
            </Button>
          </Link>
        </div>
      </div>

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

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-7 items-start">
        <div className="lg:col-span-3 min-w-0 lg:sticky lg:top-[120px]">
          <ListingFilters />
        </div>

        <div className="lg:col-span-9 min-w-0 space-y-5">
          {/* Mobile & Desktop Quick Sort Bar */}
          <div className="flex items-center justify-between gap-3 pb-3 border-b border-sx-border text-xs overflow-x-auto no-scrollbar">
            <span className="text-sx-muted font-medium shrink-0">
              Sort by:
            </span>
            <div className="flex items-center gap-1.5 shrink-0">
              {SORT_OPTIONS.map((opt) => {
                const isSelected = activeSort === opt.id;
                return (
                  <Link
                    key={opt.id}
                    href={buildQueryHref({ sortBy: opt.id, page: "1" })}
                    className={`px-3 py-1.5 rounded-full border font-semibold whitespace-nowrap transition-colors ${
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

          {hasActiveFilters && (
            <div className="flex flex-wrap items-center gap-2 pb-3 border-b border-sx-border text-xs">
              <span className="text-sx-muted font-medium mr-1">Active Filters:</span>
              {resolvedSearchParams.search && (
                <Link
                  href={buildQueryHref({ search: undefined, page: "1" })}
                  title="Remove search filter"
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-sx-subtle hover:bg-sx-stone border border-sx-border text-sx-ink font-medium transition-colors"
                >
                  <span>&ldquo;{resolvedSearchParams.search}&rdquo;</span>
                  <X className="w-3 h-3 text-sx-muted" />
                </Link>
              )}
              {resolvedSearchParams.swap === "1" && (
                <Link
                  href={buildQueryHref({ swap: undefined, page: "1" })}
                  title="Remove swap filter"
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-sx-green-tint border border-sx-green-border text-sx-green-text font-semibold transition-colors"
                >
                  <span>Swap Open</span>
                  <X className="w-3 h-3" />
                </Link>
              )}
              {resolvedSearchParams.minStrength && (
                <Link
                  href={buildQueryHref({ minStrength: undefined, page: "1" })}
                  title="Remove minimum OVR filter"
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-sx-subtle hover:bg-sx-stone border border-sx-border text-sx-ink font-semibold transition-colors"
                >
                  <span>{resolvedSearchParams.minStrength}+ OVR</span>
                  <X className="w-3 h-3 text-sx-muted" />
                </Link>
              )}
              {resolvedSearchParams.minEpics && (
                <Link
                  href={buildQueryHref({ minEpics: undefined, page: "1" })}
                  title="Remove minimum Epics filter"
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-sx-subtle hover:bg-sx-stone border border-sx-border text-sx-ink font-semibold transition-colors"
                >
                  <span>{resolvedSearchParams.minEpics}+ Epics</span>
                  <X className="w-3 h-3 text-sx-muted" />
                </Link>
              )}
              {resolvedSearchParams.platform && resolvedSearchParams.platform !== "all" && (
                <Link
                  href={buildQueryHref({ platform: undefined, page: "1" })}
                  title="Remove platform filter"
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-sx-subtle hover:bg-sx-stone border border-sx-border text-sx-ink capitalize font-medium transition-colors"
                >
                  <span>{resolvedSearchParams.platform.replace(/_/g, " ")}</span>
                  <X className="w-3 h-3 text-sx-muted" />
                </Link>
              )}
              {resolvedSearchParams.playstyle && resolvedSearchParams.playstyle !== "all" && (
                <Link
                  href={buildQueryHref({ playstyle: undefined, page: "1" })}
                  title="Remove playstyle filter"
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-sx-subtle hover:bg-sx-stone border border-sx-border text-sx-ink font-medium transition-colors"
                >
                  <span>{getPlaystyleLabel(resolvedSearchParams.playstyle)}</span>
                  <X className="w-3 h-3 text-sx-muted" />
                </Link>
              )}
              {resolvedSearchParams.minCoins && (
                <Link
                  href={buildQueryHref({ minCoins: undefined, page: "1" })}
                  title="Remove minimum coins filter"
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-sx-subtle hover:bg-sx-stone border border-sx-border text-sx-ink font-medium transition-colors"
                >
                  <span>{Number(resolvedSearchParams.minCoins).toLocaleString()}+ Coins</span>
                  <X className="w-3 h-3 text-sx-muted" />
                </Link>
              )}
              {resolvedSearchParams.manager && (
                <Link
                  href={buildQueryHref({ manager: undefined, page: "1" })}
                  title="Remove manager filter"
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-sx-subtle hover:bg-sx-stone border border-sx-border text-sx-ink font-medium transition-colors"
                >
                  <span>{resolvedSearchParams.manager}</span>
                  <X className="w-3 h-3 text-sx-muted" />
                </Link>
              )}
              {!priceRangeInverted &&
                (resolvedSearchParams.minPrice || resolvedSearchParams.maxPrice) && (
                <Link
                  href={buildQueryHref({ minPrice: undefined, maxPrice: undefined, page: "1" })}
                  title="Remove price filter"
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-sx-subtle hover:bg-sx-stone border border-sx-border text-sx-ink font-mono font-medium transition-colors"
                >
                  <span>KES {resolvedSearchParams.minPrice || "0"} – {resolvedSearchParams.maxPrice || "Any"}</span>
                  <X className="w-3 h-3 text-sx-muted" />
                </Link>
              )}
              <Link
                href="/browse"
                className="inline-flex items-center gap-1 text-xs text-sx-green-text hover:underline font-semibold ml-auto"
              >
                <X className="w-3.5 h-3.5" />
                <span>Clear All</span>
              </Link>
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
                <Link href={buildQueryHref({})}>
                  <Button variant="primary" size="sm">
                    <RotateCcw className="w-3.5 h-3.5 mr-1.5" />
                    Try again
                  </Button>
                </Link>
                <Link href="/wanted">
                  <Button variant="outline" size="sm">
                    Request a Squad
                  </Button>
                </Link>
              </div>
            </div>
          ) : (
            <ListingGrid listings={listings} filters={filters} />
          )}

          {/* Pagination Bar */}
          {!loadError && totalPages > 1 && (
            <nav
              aria-label="Squad catalog pagination"
              className="pt-4 border-t border-sx-border flex items-center justify-between gap-3"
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
                  href={buildQueryHref({ page: String(currentPage - 1) })}
                  className="inline-flex min-h-[42px] items-center gap-1.5 rounded-lg border border-sx-border bg-sx-subtle px-4 py-2 text-xs font-bold text-sx-ink transition-colors hover:bg-sx-stone"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                  <span>Previous</span>
                </Link>
              )}

              <span className="text-xs text-sx-muted font-mono">
                Page <strong className="text-sx-ink">{currentPage}</strong> of{" "}
                <strong className="text-sx-ink">{totalPages}</strong>
              </span>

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
                  href={buildQueryHref({ page: String(currentPage + 1) })}
                  className="inline-flex min-h-[42px] items-center gap-1.5 rounded-lg border border-sx-border bg-sx-subtle px-4 py-2 text-xs font-bold text-sx-ink transition-colors hover:bg-sx-stone"
                >
                  <span>Next</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </Link>
              )}
            </nav>
          )}

          <AdBanner
            slot="browse_bottom_feed"
            format="horizontal"
            hasContent={listings.length >= 4 && !loadError}
          />
        </div>
      </div>
    </div>
  );
}
