import { Skeleton } from "@/components/ui/Skeleton";

function ListingCardSkeleton() {
  return (
    <div className="overflow-hidden rounded-2xl border border-sx-border bg-sx-subtle p-3.5 space-y-3">
      <Skeleton className="aspect-[4/3] w-full rounded-xl" />
      <div className="space-y-2">
        <Skeleton className="h-4 w-4/5" />
        <div className="flex gap-1.5">
          <Skeleton className="h-5 w-14 rounded-md" />
          <Skeleton className="h-5 w-20 rounded-md" />
          <Skeleton className="h-5 w-16 rounded-md" />
        </div>
      </div>
      <div className="flex items-center justify-between border-t border-sx-border pt-3">
        <Skeleton className="h-6 w-24" />
        <Skeleton className="h-9 w-20 rounded-lg" />
      </div>
    </div>
  );
}

export default function BrowseLoading() {
  return (
    <div
      role="status"
      aria-label="Loading squad catalogue"
      className="mx-auto w-full max-w-7xl animate-in fade-in duration-300 px-4 py-6 sm:px-6 sm:py-8"
    >
      <span className="sr-only">Loading squads…</span>
      <div className="mb-6 flex flex-col gap-3 border-b border-sx-border pb-5 sm:flex-row sm:items-end sm:justify-between">
        <div className="space-y-2">
          <Skeleton className="h-8 w-56" />
          <Skeleton className="h-4 w-80 max-w-full" />
        </div>
        <div className="hidden gap-2 sm:flex">
          <Skeleton className="h-9 w-32 rounded-full" />
          <Skeleton className="h-9 w-36 rounded-full" />
        </div>
      </div>

      <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-12 lg:gap-7">
        <aside className="hidden lg:sticky lg:top-[120px] lg:col-span-3 lg:block">
          <div className="space-y-5 rounded-xl border border-sx-border bg-sx-subtle p-5">
            <Skeleton className="h-5 w-32" />
            <Skeleton className="h-10 w-full rounded-lg" />
            <Skeleton className="h-10 w-full rounded-lg" />
            <Skeleton className="h-16 w-full rounded-lg" />
            <Skeleton className="h-10 w-full rounded-lg" />
            <Skeleton className="h-10 w-full rounded-lg" />
            <Skeleton className="h-10 w-full rounded-full" />
          </div>
        </aside>

        <section className="min-w-0 lg:col-span-9" aria-hidden="true">
          <div className="sticky top-14 z-20 mb-4 space-y-2.5 border-b border-sx-border bg-sx-canvas/95 py-2.5 backdrop-blur-md lg:hidden">
            <div className="flex gap-2">
              <Skeleton className="h-11 flex-1 rounded-xl" />
              <Skeleton className="h-11 w-24 rounded-xl" />
            </div>
            <div className="flex gap-1.5 overflow-hidden">
              {[72, 62, 80, 96, 76].map((width, index) => (
                <Skeleton key={index} className="h-8 shrink-0 rounded-full" style={{ width }} />
              ))}
            </div>
          </div>

          <div className="mb-4 flex items-center justify-between border-b border-sx-border pb-3">
            <Skeleton className="h-4 w-16" />
            <div className="flex gap-1.5">
              <Skeleton className="h-8 w-20 rounded-full" />
              <Skeleton className="h-8 w-24 rounded-full" />
              <Skeleton className="hidden h-8 w-20 rounded-full sm:block" />
              <Skeleton className="hidden h-8 w-24 rounded-full md:block" />
            </div>
          </div>
          <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
            {Array.from({ length: 8 }, (_, index) => (
              <ListingCardSkeleton key={index} />
            ))}
          </div>
        </section>
      </div>
    </div>
  );
}
