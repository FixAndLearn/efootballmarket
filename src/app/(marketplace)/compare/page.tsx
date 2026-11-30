import { Suspense } from "react";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { ListingService } from "@/services/listingService";
import { groupDuplicateReposts } from "@/lib/marketplace/listingFilters";
import { parseCompareIdsParam } from "@/lib/compare/compareUtils";
import { CompareSquadsWorkspace } from "@/components/marketplace/CompareSquadsWorkspace";

export const dynamic = "force-dynamic";
export const revalidate = 0;

interface ComparePageProps {
  searchParams: Promise<{
    ids?: string | string[];
  }>;
}

export default async function CompareSquadsPage({ searchParams }: ComparePageProps) {
  const resolvedParams = await searchParams;
  const requestedIds = parseCompareIdsParam(resolvedParams?.ids);

  const supabase = await createServerSupabaseClient();
  const listingService = new ListingService(supabase);

  const [requestedListings, catalogResult] = await Promise.all([
    requestedIds.length > 0
      ? listingService.getListingsByIds(requestedIds).catch(() => [])
      : Promise.resolve([]),
    listingService
      .getListings({ limit: 48, sortBy: "newest" })
      .catch(() => ({ listings: [], totalCount: 0 })),
  ]);

  const groupedCatalog = groupDuplicateReposts(catalogResult.listings || []);
  const requestedIdsMissingCount = Math.max(
    0,
    requestedIds.length - requestedListings.length
  );

  return (
    <Suspense
      fallback={
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 w-full">
          <div className="h-96 rounded-2xl bg-sx-stone border border-sx-border animate-pulse" />
        </div>
      }
    >
      <CompareSquadsWorkspace
        initialRequestedListings={requestedListings}
        hasExplicitIds={requestedIds.length > 0}
        requestedIdsMissingCount={requestedIdsMissingCount}
        initialCatalog={groupedCatalog.primary}
        duplicateCollapsedCount={groupedCatalog.hiddenDuplicates.length}
      />
    </Suspense>
  );
}
