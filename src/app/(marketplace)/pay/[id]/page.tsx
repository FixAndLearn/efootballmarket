import { Suspense } from "react";
import Link from "next/link";
import { Lock } from "lucide-react";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { createAdminClient, hasServiceRoleKey } from "@/lib/supabase/admin";
import { ListingService } from "@/services/listingService";
import { DirectCheckoutForm } from "@/components/marketplace/DirectCheckoutForm";
import { GuideBanner } from "@/components/common/GuideBanner";
import { NewcomerFaq } from "@/components/common/NewcomerFaq";
import { Button } from "@/components/ui/Button";
import { formatSmartListingTitle, getPlatformLabel } from "@/lib/utils";
import {
  computeListingFairValue,
  computeSquadValueIndex,
} from "@/lib/marketplace/fairValue";
import type { ListingOffer } from "@/types/database";
import { isProvenPreProviderFailure } from "@/lib/mpesa/orderPaymentSafety";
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

  const isOwner = Boolean(user && listing.seller_id === user.id);
  const serviceAvailable = hasServiceRoleKey();
  // The timer is NOT a clearance signal. Query both listing ownership and
  // all historical orders before offering another checkout, including when a
  // hold expired, was cancelled, or no payment row was ever written.
  let historyVerified = !serviceAvailable && process.env.NODE_ENV !== "production";
  let priorCheckoutDetected = false;
  let reservedOrderId: string | null = null;
  if (serviceAvailable) {
    try {
      const admin = createAdminClient();
      const holdRes = await admin.from("listings").select("reserved_order_id").eq("id", listing.id).maybeSingle();
      if (!holdRes.error && holdRes.data) {
        reservedOrderId = holdRes.data.reserved_order_id || null;
        if (process.env.LISTING_CLEARANCE_V3_ENABLED === "true") {
          const checked = await admin.rpc("listing_checkout_allowed_v3", { p_listing_id: listing.id });
          if (!checked.error && typeof checked.data === "boolean") { historyVerified = true; priorCheckoutDetected = !checked.data; }
        } else {
          // Precise clearance shared with the atomic checkout RPC: resolved
          // cancelled history no longer blocks a fresh checkout.
          const checked = await admin.rpc("listing_checkout_allowed_v2", { p_listing_id: listing.id });
          if (!checked.error && typeof checked.data === "boolean") { historyVerified = true; priorCheckoutDetected = !checked.data; }
        }
      }
    } catch {
      // Fail closed rather than treating a failed private history read as an
      // empty queue. The backend's atomic RPC remains authoritative.
    }
  }

  let isReservedByCurrentUser = false;
  let activePendingOrder: {
    id: string;
    order_number: string;
    total_amount: number;
    created_at: string;
    checkout_request_id?: string | null;
    hasPaymentAttempt?: boolean;
    hasUnresolvedAttempt?: boolean;
  } | null = null;
  let autoDetectedOffer: ListingOffer | null = null;

  if (user && hasServiceRoleKey()) {
    try {
      const admin = createAdminClient();
      const [pendingOrderRes, buyerOffersRes] = await Promise.all([
        admin
          .from("orders")
          .select("id, order_number, total_amount, created_at")
          .eq("buyer_id", user.id)
          .eq("listing_id", listing.id)
          .eq("status", "payment_pending")
          .eq("order_type", "purchase")
          .is("swap_buyer_listing_id", null)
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
      if (pendingRow && reservedOrderId && pendingRow.id === reservedOrderId) {
        isReservedByCurrentUser = true;
      }

      if (pendingRow) {
        // Inspect the COMPLETE history so a resumed order is only treated as
        // unresolved when an attempt is not a proven pre-provider failure. A
        // clean atomic v2 order (zero attempts, or only proven pre-provider
        // failures) may be completed/retried; the server re-verifies on submit.
        const { data: payRows, error: payRowsError, count: payCount } = await admin
          .from("payments")
          .select("id, checkout_request_id, merchant_request_id, status, result_desc, raw_callback, created_at", { count: "exact" })
          .eq("order_id", pendingRow.id)
          .order("created_at", { ascending: false });

        const historyVerified = !payRowsError && Array.isArray(payRows) && payCount === payRows.length;
        const rows = historyVerified ? payRows : [];
        const latestPay = historyVerified ? rows[0] : null;
        // An unreadable history is never evidence that no attempt exists.
        const hasUnresolvedAttempt = !historyVerified ||
          rows.some((p) => !isProvenPreProviderFailure(p));

        activePendingOrder = {
          id: pendingRow.id,
          order_number: pendingRow.order_number,
          total_amount: Number(pendingRow.total_amount),
          created_at: pendingRow.created_at,
          checkout_request_id:
            latestPay?.checkout_request_id &&
            !String(latestPay.checkout_request_id).startsWith("MANUAL-")
              ? String(latestPay.checkout_request_id)
              : null,
          hasPaymentAttempt: !historyVerified || rows.length > 0,
          hasUnresolvedAttempt,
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

  const isReservedByOther = historyVerified && (
    (Boolean(reservedOrderId) && !isReservedByCurrentUser) ||
    (priorCheckoutDetected && !activePendingOrder)
  );
  const checkoutUnavailable = !historyVerified || isReservedByOther;

  if (listing.status !== "published" || checkoutUnavailable) {
    return (
      <div className="min-h-[65vh] py-12 px-4 sm:px-6 lg:px-8 max-w-xl mx-auto w-full flex items-center">
        <div className="w-full rounded-2xl bg-sx-canvas border border-sx-border p-6 sm:p-8 text-center space-y-4 shadow-panel">
          <div className="w-12 h-12 rounded-2xl bg-sx-amber-tint border border-sx-amber-border flex items-center justify-center text-sx-amber-text mx-auto">
            <Lock className="w-6 h-6" />
          </div>
          <h1 className="text-xl sm:text-2xl font-extrabold text-sx-ink font-display">
            {listing.status === "sold"
              ? "Squad sold"
              : !historyVerified
              ? "We can't verify this checkout yet"
              : isReservedByOther
              ? "A purchase is already in progress"
              : listing.status === "in_escrow"
              ? "Squad is in escrow"
              : "Checkout unavailable"}
          </h1>
          <p className="text-xs sm:text-sm text-sx-muted leading-relaxed">
            {listing.status === "sold"
              ? "It was delivered and completed under escrow. Paying now isn't possible."
              : !historyVerified
              ? (
                <>
                  Don&apos;t send M-Pesa yet. If you already paid,{" "}
                  <Link href="/contact" className="text-sx-green-text underline font-semibold">
                    contact the Escrow Desk
                  </Link>{" "}
                  with your receipt.
                </>
              )
              : isReservedByOther
              ? "A prior order for this squad is being reconciled against the Till statement. It reopens once escrow confirms the outcome — paying now may lose your money."
              : listing.status === "in_escrow"
              ? "The buyer is doing the 24-hour login check. Checkout reopens after escrow releases."
              : "This listing is closed for checkout."}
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
      {!isOwner && (
        <GuideBanner
          id="checkout"
          text="This checkout pays into escrow, not to the seller — Till 1572931 holds your M-Pesa until you inspect and confirm the squad."
          href="/escrow-guarantee"
          linkLabel="Before you pay"
        />
      )}
      {isOwner && (
        <div className="p-3.5 rounded-xl bg-sx-amber-tint border border-sx-amber-border text-xs text-sx-amber-text leading-relaxed">
          <strong>Seller preview:</strong> this is your listing. Share it with buyers on WhatsApp — they pay into Till 1572931. Self-purchase is blocked.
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

      <NewcomerFaq />
    </div>
  );
}
