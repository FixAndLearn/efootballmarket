import Link from "next/link";
import { redirect } from "next/navigation";
import {
  ShoppingBag,
  Clock,
  CheckCircle2,
  ArrowRight,
  MessageCircle,
  Plus,
} from "lucide-react";
import { Button } from "@/components/ui/Button";
import { BuyerDashboardView } from "@/components/dashboard/BuyerDashboardView";
import { createAdminClient, hasServiceRoleKey } from "@/lib/supabase/admin";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import {
  PUBLIC_SELLER_PROFILE_SELECT,
  sanitizeListingForPublic,
} from "@/lib/security/publicSanitizer";
import { OrderService } from "@/services/orderService";

export const dynamic = "force-dynamic";
export const revalidate = 0;

export default async function BuyerDashboardPage() {
  const supabase = await createServerSupabaseClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    redirect("/login?redirect=/dashboard/buyer");
  }

  // Use service-role client after server-side auth verification so RLS on joined
  // profiles/escrow/listings never drops or breaks the authenticated buyer's own records.
  const primaryClient = hasServiceRoleKey() ? createAdminClient() : supabase;

  const orderService = new OrderService(primaryClient);
  const orders = await orderService.getUserOrders(user.id, "buyer");

  const activeOrders = orders.filter((o) =>
    [
      "payment_pending",
      "escrow_locked",
      "seller_delivered",
      "buyer_reviewing",
      "recall_window",
      "disputed",
    ].includes(o.status)
  );
  const completedOrders = orders.filter((o) => o.status === "completed");

  // Fetch buyer's submitted price offers (matching public.listing_offers schema: offered_price, note)
  let myOffers: any[] = [];
  try {
    const { data: myOffersRaw } = await primaryClient
      .from("listing_offers")
      .select(
        "*, listing:listings(id, title, price, platform, overall_team_strength)"
      )
      .eq("buyer_id", user.id)
      .order("created_at", { ascending: false })
      .limit(20);

    myOffers = (myOffersRaw || []).map((o: any) => {
      const expiresAt = o.expires_at ? Date.parse(o.expires_at) : NaN;
      let status = o.status || "pending";
      if (status === "accepted" && (!Number.isFinite(expiresAt) || expiresAt <= Date.now())) {
        status = "expired";
      } else if (status === "countered" && o.expires_at && Number.isFinite(expiresAt) && expiresAt <= Date.now()) {
        status = "expired";
      }

      return {
        id: o.id,
        listing_id: o.listing_id,
        offer_amount: Number(o.offered_price ?? o.offer_amount ?? 0),
        counter_price:
          o.counter_price !== null && o.counter_price !== undefined
            ? Number(o.counter_price)
            : null,
        expires_at: o.expires_at ?? null,
        currency: o.currency || "KES",
        message: o.note ?? o.message ?? null,
        status,
        created_at: o.created_at,
        listing: Array.isArray(o.listing) ? o.listing[0] : o.listing,
      };
    });
  } catch (err) {
    console.warn("Buyer offers fetch warning:", err);
  }

  // Fetch buyer's watchlist / saved squads without fragile FK constraint hints
  let savedListings: any[] = [];
  try {
    const { data: favRows } = await primaryClient
      .from("favorites")
      .select("listing_id, created_at")
      .eq("user_id", user.id)
      .order("created_at", { ascending: false })
      .limit(24);

    const favListingIds = Array.from(
      new Set((favRows || []).map((r: any) => r.listing_id).filter(Boolean))
    );

    if (favListingIds.length > 0) {
      const { data: listingsRaw } = await primaryClient
        .from("listings")
        .select(
          `*, images:listing_images(*), seller:profiles(${PUBLIC_SELLER_PROFILE_SELECT})`
        )
        .in("id", favListingIds)
        .is("deleted_at", null);

      const byId = new Map(
        (listingsRaw || []).map((l: any) => [
          l.id,
          sanitizeListingForPublic(l),
        ])
      );
      savedListings = favListingIds
        .map((id) => byId.get(id))
        .filter(Boolean);
    }
  } catch (err) {
    console.warn("Buyer watchlist fetch warning:", err);
  }

  // Query already-rated orders so Buyer Hub displays "Rated" instead of prompting again
  let ratedOrderIds: string[] = [];
  const rateableOrderIds = orders
    .filter((o) => o.status === "completed" || o.status === "recall_window")
    .map((o) => o.id);
  if (rateableOrderIds.length > 0) {
    try {
      const [{ data: reviewRows }, { data: ratingLogs }] = await Promise.all([
        primaryClient
          .from("reviews")
          .select("order_id")
          .eq("reviewer_id", user.id)
          .in("order_id", rateableOrderIds),
        primaryClient
          .from("audit_logs")
          .select("resource_id")
          .eq("action", "ORDER_SELLER_RATING")
          .eq("actor_id", user.id)
          .in("resource_id", rateableOrderIds),
      ]);
      const idSet = new Set<string>();
      for (const r of reviewRows || []) {
        if (r?.order_id) idSet.add(String(r.order_id));
      }
      for (const l of ratingLogs || []) {
        if (l?.resource_id) idSet.add(String(l.resource_id));
      }
      ratedOrderIds = Array.from(idSet);
    } catch {
      // Non-blocking review status lookup
    }
  }

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 pb-24 md:pb-12 w-full space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-5 border-b border-sx-border">
        <div>
          <span className="text-xs font-bold uppercase tracking-wider text-sx-green-text">
            Buyer Account
          </span>
          <h1 className="text-2xl sm:text-3xl font-extrabold text-sx-ink font-display tracking-tight mt-0.5">
            Buying, Orders &amp; Watchlist
          </h1>
          <p className="text-xs sm:text-sm text-sx-muted mt-1">
            Track M-Pesa escrow custody, inspect delivered Konami IDs, and manage your squad offers.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          <Link href="/wanted">
            <Button variant="secondary" size="sm">
              <Plus className="w-3.5 h-3.5" />
              Post Wanted Squad
            </Button>
          </Link>
          <Link href="/browse">
            <Button variant="primary" size="sm">
              Browse Squads
              <ArrowRight className="w-3.5 h-3.5" />
            </Button>
          </Link>
        </div>
      </div>

      {/* Summary Metric Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="p-4 sm:p-5 rounded-xl bg-sx-subtle border border-sx-border flex items-center gap-3.5">
          <div className="w-11 h-11 rounded-lg bg-sx-stone border border-sx-border flex items-center justify-center text-sx-ink shrink-0">
            <ShoppingBag className="w-5 h-5" />
          </div>
          <div>
            <p className="text-xs font-medium text-sx-muted">Total Orders</p>
            <p className="text-2xl font-extrabold text-sx-ink font-mono">
              {orders.length}
            </p>
          </div>
        </div>

        <div className="p-4 sm:p-5 rounded-xl bg-sx-subtle border border-sx-border flex items-center gap-3.5">
          <div className="w-11 h-11 rounded-lg bg-sx-amber-tint border border-sx-amber-border flex items-center justify-center text-sx-amber-text shrink-0">
            <Clock className="w-5 h-5" />
          </div>
          <div>
            <p className="text-xs font-medium text-sx-muted">
              Active Escrow / Pending
            </p>
            <p className="text-2xl font-extrabold text-sx-amber-text font-mono">
              {activeOrders.length}
            </p>
          </div>
        </div>

        <div className="p-4 sm:p-5 rounded-xl bg-sx-subtle border border-sx-border flex items-center gap-3.5">
          <div className="w-11 h-11 rounded-lg bg-sx-green-tint border border-sx-green-border flex items-center justify-center text-sx-green-text shrink-0">
            <CheckCircle2 className="w-5 h-5" />
          </div>
          <div>
            <p className="text-xs font-medium text-sx-muted">
              Verified &amp; Completed
            </p>
            <p className="text-2xl font-extrabold text-sx-green-text font-mono">
              {completedOrders.length}
            </p>
          </div>
        </div>
      </div>

      {/* Main Orders, Offers & Watchlist Interactive View */}
      <BuyerDashboardView
        orders={orders}
        myOffers={myOffers}
        savedListings={savedListings}
        ratedOrderIds={ratedOrderIds}
      />

      {/* Need Escrow Help Bar */}
      <div className="rounded-xl bg-sx-subtle border border-sx-border p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
        <span className="text-sx-muted">
          Paid via Safaricom Buy Goods Till{" "}
          <strong className="font-mono text-sx-ink">1572931</strong> or need help verifying a Konami ID?
        </span>
        <a
          href="https://wa.me/254105472373?text=Hello%20eFootballMarket%20Escrow%20Desk%2C%20I%20need%20help%20with%20my%20buyer%20order."
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-1.5 font-bold text-sx-green-text hover:underline shrink-0"
        >
          <MessageCircle className="w-4 h-4" />
          <span>WhatsApp Escrow Desk</span>
        </a>
      </div>
    </div>
  );
}
