import { Suspense } from "react";
import Link from "next/link";
import { Lock } from "lucide-react";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { ListingService } from "@/services/listingService";
import { DirectCheckoutForm } from "@/components/marketplace/DirectCheckoutForm";
import { Button } from "@/components/ui/Button";
import { formatSmartListingTitle } from "@/lib/utils";
import { notFound } from "next/navigation";
import { Metadata } from "next";

export const revalidate = 0;

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const isUuid = (v?: string) => Boolean(v && UUID_RE.test(v));

interface DirectPayPageProps {
  params: Promise<{
    id: string;
  }>;
}

export async function generateMetadata({ params }: DirectPayPageProps): Promise<Metadata> {
  const { id } = await params;
  if (!isUuid(id)) {
    notFound();
  }

  const supabase = await createServerSupabaseClient();
  const listingService = new ListingService(supabase);
  const listing = await listingService.getListingById(id);

  if (!listing) {
    // A checkout link for a listing that does not exist (or is no longer
    // published) is a dead end, not a page. Returning metadata here left the
    // status at 200; throwing notFound() pre-flush keeps it a true 404.
    notFound();
  }

  const displayTitle = formatSmartListingTitle(listing);
  return {
    title: `Instant M-Pesa Checkout: ${displayTitle}`,
    description: `Pay KES ${listing.price.toLocaleString()} securely via Till 1572931 escrow for ${displayTitle}. Escrow-protected Konami ID transfer with 24-hour inspection.`,
    robots: { index: false, follow: false },
  };
}

export default async function DirectPayPage({ params }: DirectPayPageProps) {
  const { id } = await params;
  if (!isUuid(id)) {
    notFound();
  }

  const supabase = await createServerSupabaseClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  let profile = null;
  if (user) {
    // Own row via SECURITY DEFINER RPC; direct column reads of phone_number /
    // first_name are no longer granted to an ordinary session.
    const { data } = await supabase.rpc("get_my_profile");
    profile = Array.isArray(data) ? data[0] : data;
  }

  const listingService = new ListingService(supabase);
  const listing = await listingService.getListingById(id);

  if (!listing) {
    notFound();
  }

  const isReserved = Boolean(
    listing.reserved_until && new Date(listing.reserved_until) > new Date()
  );
  const isOwner = Boolean(user && listing.seller_id === user.id);

  if (listing.status !== "published" || isReserved) {
    return (
      <div className="min-h-[65vh] py-12 px-4 sm:px-6 lg:px-8 max-w-xl mx-auto w-full flex items-center">
        <div className="w-full rounded-2xl bg-sx-canvas border border-sx-border p-6 sm:p-8 text-center space-y-4 shadow-panel">
          <div className="w-12 h-12 rounded-2xl bg-sx-amber-tint border border-sx-amber-border flex items-center justify-center text-sx-amber-text mx-auto">
            <Lock className="w-6 h-6" />
          </div>
          <h1 className="text-xl sm:text-2xl font-extrabold text-sx-ink font-display">
            {listing.status === "sold"
              ? "This Squad Has Been Sold"
              : isReserved
              ? "Checkout Currently Reserved"
              : listing.status === "in_escrow"
              ? "Squad Locked in Active Escrow"
              : "Listing Unavailable for Checkout"}
          </h1>
          <p className="text-xs sm:text-sm text-sx-muted leading-relaxed">
            {listing.status === "sold"
              ? "This eFootball squad has already been delivered and completed under escrow."
              : isReserved
              ? "Another buyer is currently completing M-Pesa payment for this squad. If payment is not completed, it becomes available again within 30 minutes."
              : listing.status === "in_escrow"
              ? "A buyer is currently completing their 24-hour login inspection."
              : "This listing is no longer open for checkout."}
          </p>
          <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
            <Link href="/browse">
              <Button variant="primary" size="md">
                Browse Available Squads
              </Button>
            </Link>
            <Link href={`/listings/${listing.id}`}>
              <Button variant="outline" size="md">
                View Listing Status
              </Button>
            </Link>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen py-10 pb-24 md:pb-12 px-4 sm:px-6 lg:px-8 max-w-4xl mx-auto w-full space-y-4">
      {isOwner && (
        <div className="p-4 rounded-xl bg-sx-amber-tint border border-sx-amber-border text-xs text-sx-amber-text leading-relaxed">
          <strong>Seller Preview Mode:</strong> You are the seller of this squad. Share this direct checkout URL with buyers to collect M-Pesa escrow funds via Till 1572931 (you cannot purchase your own listing).
        </div>
      )}
      <div className="p-4 rounded-xl bg-sx-stone border border-sx-border text-xs text-sx-ink-soft leading-relaxed">
        <strong className="text-sx-ink">Before you pay (Till 1572931 · KES 0 extra buyer fee):</strong>{" "}
        Safaricom M-Pesa transfers your payment to eFootballMarket Kenya&apos;s business Buy Goods Till 1572931, where we hold the funds during the seller&apos;s 12-hour delivery window and your 24-hour login inspection (which starts when credentials are submitted). Note that Konami&apos;s Terms of Use restrict account transfers and publisher rules apply after handover.
      </div>
      <Suspense
        fallback={
          <div className="w-full max-w-xl mx-auto h-96 rounded-2xl bg-sx-stone border border-sx-border animate-pulse" />
        }
      >
        <DirectCheckoutForm
          listing={listing}
          currentUserId={user?.id}
          currentUserPhone={profile?.phone_number || ""}
          currentUserName={
            profile?.first_name
              ? `${profile.first_name} ${profile.last_name || ""}`.trim()
              : profile?.username || ""
          }
        />
      </Suspense>
    </div>
  );
}
