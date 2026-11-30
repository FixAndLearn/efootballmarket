import { Suspense } from "react";
import Link from "next/link";
import { Clock, Lock } from "lucide-react";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { createAdminClient, hasServiceRoleKey } from "@/lib/supabase/admin";
import { ListingService } from "@/services/listingService";
import { DirectCheckoutForm } from "@/components/marketplace/DirectCheckoutForm";
import { Button } from "@/components/ui/Button";
import { formatSmartListingTitle, getPlatformLabel } from "@/lib/utils";
import {
  computeListingFairValue,
  computeSquadValueIndex,
} from "@/lib/marketplace/fairValue";
import type { ListingOffer } from "@/types/database";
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
  const listingService = new ListingService(supabase);

  const [
    {
      data: { user },
    },
    listing,
  ] = await Promise.all([supabase.auth.getUser(), listingService.getListingById(id)]);

  if (!listing) {
    notFound();
  }

  const [profileRes, compsRes] = await Promise.all([
    user ? supabase.rpc("get_my_profile") : Promise.resolve({ data: null }),
    listingService
      .getListings({ platform: listing.platform, limit: 24, sortBy: "newest" })
      .catch(() => ({ listings: [], totalCount: 0 })),
  ]);

  const profile = profileRes.data
    ? Array.isArray(profileRes.data)
      ? profileRes.data[0]
      : profileRes.data
    : null;

  const ssrFairValue = computeListingFairValue(listing, compsRes.listings);
  const valueIndex = computeSquadValueIndex(listing, ssrFairValue);

  const reservedUntilMs = listing.reserved_until ? Date.parse(listing.reserved_until) : NaN;
  const hasActiveReservation = Number.isFinite(reservedUntilMs) && reservedUntilMs > Date.now();
  const isOwner = Boolean(user && listing.seller_id === user.id);

  let isReservedByCurrentUser = false;
  let activePendingOrder: {
    id: string;
    order_number: string;
    total_amount: number;
    created_at: string;
    reserved_until: string | null;
    checkout_request_id?: string | null;
    hasPaymentAttempt?: boolean;
  } | null = null;
  let autoDetectedOffer: ListingOffer | null = null;

  if (user && hasServiceRoleKey()) {
    try {
      const admin = createAdminClient();
      const [rawListingRes, pendingOrderRes, buyerOffersRes] = await Promise.all([
        hasActiveReservation
          ? admin
              .from("listings")
              .select("reserved_order_id")
              .eq("id", listing.id)
              .maybeSingle()
          : Promise.resolve({ data: null }),
        admin
          .from("orders")
          .select("id, order_number, total_amount, created_at")
          .eq("buyer_id", user.id)
          .eq("listing_id", listing.id)
          .eq("status", "payment_pending")
          .order("created_at", { ascending: false })
          .limit(1)
          .maybeSingle(),
        admin
          .from("listing_offers")
          .select("*")
          .eq("listing_id", listing.id)
          .eq("buyer_id", user.id)
          .in("status", ["accepted", "countered"])
          .gt("expires_at", new Date().toISOString())
          .order("updated_at", { ascending: false })
          .limit(3),
      ]);

      const pendingRow = pendingOrderRes.data;
      const reservedOrderId = rawListingRes.data?.reserved_order_id || null;
      if (pendingRow && reservedOrderId && pendingRow.id === reservedOrderId) {
        isReservedByCurrentUser = true;
      }

      if (pendingRow) {
        const { data: latestPay } = await admin
          .from("payments")
          .select("id, checkout_request_id")
          .eq("order_id", pendingRow.id)
          .order("created_at", { ascending: false })
          .limit(1)
          .maybeSingle();

        activePendingOrder = {
          id: pendingRow.id,
          order_number: pendingRow.order_number,
          total_amount: Number(pendingRow.total_amount),
          created_at: pendingRow.created_at,
          reserved_until: isReservedByCurrentUser ? listing.reserved_until || null : null,
          checkout_request_id:
            latestPay?.checkout_request_id &&
            !String(latestPay.checkout_request_id).startsWith("MANUAL-")
              ? String(latestPay.checkout_request_id)
              : null,
          hasPaymentAttempt: Boolean(latestPay),
        };
      }

      const validOffer = (buyerOffersRes.data || []).find((offer: any) => {
        const noteText = `${offer.note || ""} ${offer.message || ""}`.trim();
        return !noteText.startsWith("[SWAP PROPOSAL]");
      });
      if (validOffer) {
        autoDetectedOffer = validOffer as ListingOffer;
      }
    } catch {
      // Fall back cleanly if service lookup fails
    }
  }

  const isReservedByOther = hasActiveReservation && !isReservedByCurrentUser;
  const holdMinutesLeft = hasActiveReservation
    ? Math.max(1, Math.ceil((reservedUntilMs - Date.now()) / 60000))
    : null;

  if (listing.status !== "published" || isReservedByOther) {
    return (
      <div className="min-h-[65vh] py-12 px-4 sm:px-6 lg:px-8 max-w-xl mx-auto w-full flex items-center">
        <div className="w-full rounded-2xl bg-sx-canvas border border-sx-border p-6 sm:p-8 text-center space-y-4 shadow-panel">
          <div className="w-12 h-12 rounded-2xl bg-sx-amber-tint border border-sx-amber-border flex items-center justify-center text-sx-amber-text mx-auto">
            <Lock className="w-6 h-6" />
          </div>
          <h1 className="text-xl sm:text-2xl font-extrabold text-sx-ink font-display">
            {listing.status === "sold"
              ? "This Squad Has Been Sold"
              : isReservedByOther
              ? "Checkout Reserved by Another Buyer"
              : listing.status === "in_escrow"
              ? "Squad Locked in Active Escrow"
              : "Listing Unavailable for Checkout"}
          </h1>
          {isReservedByOther && holdMinutesLeft && (
            <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-sx-amber-tint border border-sx-amber-border text-sx-amber-text text-xs font-mono font-bold">
              <Clock className="w-3.5 h-3.5" />
              <span>Hold releases in ~{holdMinutesLeft} min if unpaid</span>
            </div>
          )}
          <p className="text-xs sm:text-sm text-sx-muted leading-relaxed">
            {listing.status === "sold"
              ? "This eFootball squad has already been delivered and completed under escrow."
              : isReservedByOther
              ? "Another buyer is currently completing M-Pesa payment for this squad. If their payment is not finished before the timer expires, it opens back up automatically."
              : listing.status === "in_escrow"
              ? "A buyer is currently completing their 24-hour login inspection."
              : "This listing is no longer open for checkout."}
          </p>
          <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
            <Link
              href={`/browse?platform=${encodeURIComponent(listing.platform)}&minStrength=${Math.max(
                2500,
                listing.overall_team_strength - 50
              )}`}
            >
              <Button variant="primary" size="md">
                Compare Similar {getPlatformLabel(listing.platform)} Squads
              </Button>
            </Link>
            <Link href={`/listings/${listing.id}`}>
              <Button variant="outline" size="md">
                Back to Listing Status
              </Button>
            </Link>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen py-6 sm:py-9 pb-24 md:pb-12 px-4 sm:px-6 lg:px-8 max-w-5xl mx-auto w-full space-y-4">
      {isOwner && (
        <div className="p-3.5 rounded-xl bg-sx-amber-tint border border-sx-amber-border text-xs text-sx-amber-text leading-relaxed">
          <strong>Seller Preview Mode:</strong> You own this listing. Share this URL directly with buyers on WhatsApp to collect M-Pesa Till 1572931 escrow funds cleanly (self-purchase is blocked).
        </div>
      )}
      <Suspense
        fallback={
          <div className="w-full h-96 rounded-2xl bg-sx-stone border border-sx-border animate-pulse" />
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
          activePendingOrder={activePendingOrder}
          autoDetectedOffer={autoDetectedOffer}
          valueIndex={valueIndex}
          fairValueLabel={ssrFairValue.verdictLabel}
        />
      </Suspense>
    </div>
  );
}
