import Link from "next/link";
import { redirect } from "next/navigation";
import { ExternalLink, PlusCircle, Wallet } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { GuideBanner } from "@/components/common/GuideBanner";
import { SellerDashboardView } from "@/components/seller/SellerDashboardView";
import { createAdminClient, hasServiceRoleKey } from "@/lib/supabase/admin";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { getPlatformSettings } from "@/lib/settings/platformSettings";
import { Listing, Order } from "@/types/database";
import { getPublicStorefrontPath } from "@/lib/security/publicSanitizer";

export const dynamic = "force-dynamic";
export const revalidate = 0;

export default async function SellerDashboardPage() {
  const supabase = await createServerSupabaseClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    redirect("/login?redirect=/dashboard/seller");
  }

  const serviceRoleConfigured = hasServiceRoleKey();
  const primaryClient = serviceRoleConfigured ? createAdminClient() : supabase;

  // Fetch seller profile (via get_my_profile RPC in fallback mode because
  // balance/phone columns are restricted from direct authenticated SELECT)
  const profilePromise = serviceRoleConfigured
    ? primaryClient
        .from("profiles")
        .select(
          "username, phone_number, available_balance, escrow_balance, completed_sales_count, seller_rating, is_verified_seller, is_efm_trust_verified, seller_tier, confirmed_recall_count, recall_claims_count"
        )
        .eq("id", user.id)
        .maybeSingle()
    : supabase.rpc("get_my_profile").then(({ data, error }) => ({
        data: Array.isArray(data) ? data[0] ?? null : data ?? null,
        error,
      }));

  const [
    { data: profile },
    { data: listings },
    { data: pendingOrders },
    { data: incomingOffers },
    platformSettings,
  ] = await Promise.all([
    profilePromise,
    primaryClient
      .from("listings")
      .select("*, images:listing_images(*)")
      .eq("seller_id", user.id)
      .is("deleted_at", null)
      .order("created_at", { ascending: false }),
    primaryClient
      .from("orders")
      .select("*, listing:listings!listing_id(id, title, platform, overall_team_strength)")
      .eq("seller_id", user.id)
      .in("status", ["escrow_locked", "seller_delivered", "buyer_reviewing", "recall_window", "disputed"])
      .order("created_at", { ascending: false }),
    primaryClient
      .from("listing_offers")
      .select("*, listing:listings(id, title, price, platform, overall_team_strength, manager_name)")
      .eq("seller_id", user.id)
      .order("created_at", { ascending: false }),
    getPlatformSettings(primaryClient),
  ]);

  const sellerProfile = {
    available_balance: Number(profile?.available_balance || 0),
    escrow_balance: Number(profile?.escrow_balance || 0),
    completed_sales_count: profile?.completed_sales_count || 0,
    seller_rating: Number(profile?.seller_rating || 0),
    is_verified_seller: profile?.is_verified_seller || false,
    is_efm_trust_verified: profile?.is_efm_trust_verified || false,
    seller_tier: profile?.seller_tier || "new",
    confirmed_recall_count: Number(profile?.confirmed_recall_count || 0),
    recall_claims_count: Number(profile?.recall_claims_count || 0),
    phone_number: typeof profile?.phone_number === "string" ? profile.phone_number : "",
  };

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 w-full space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-5 border-b border-sx-border">
        <div>
          <span className="text-xs font-bold uppercase tracking-wider text-sx-green-text">
            Seller Control Center
          </span>
          <h1 className="text-2xl sm:text-3xl font-extrabold text-sx-ink font-display tracking-tight mt-0.5">
            Inventory, Escrow &amp; M-Pesa Payouts
          </h1>
          <p className="text-xs sm:text-sm text-sx-muted mt-1">
            Share direct M-Pesa checkout links, complete Konami ID handovers, and withdraw earnings.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <Link href="/seller/earnings">
            <Button variant="outline" size="md">
              <Wallet className="w-4 h-4" />
              <span>Earnings &amp; Payouts</span>
            </Button>
          </Link>
          <Link
            href={getPublicStorefrontPath(
              user.id,
              profile?.username || user.user_metadata?.username || user.id
            )}
          >
            <Button variant="secondary" size="md">
              <ExternalLink className="w-4 h-4" />
              <span>Public Storefront</span>
            </Button>
          </Link>
          <Link href="/seller/create-listing">
            <Button variant="primary" size="md">
              <PlusCircle className="w-4 h-4" />
              <span>List Squad</span>
            </Button>
          </Link>
        </div>
      </div>

      <GuideBanner
        id="seller-dashboard"
        text="This is your Seller Hub — share checkout links, hand over logins, and track payouts; buyers pay into escrow first."
        href="/seller/guidelines"
        linkLabel="Seller rules"
      />

      <SellerDashboardView
        userId={user.id}
        sellerProfile={sellerProfile}
        listings={(listings as Listing[]) || []}
        pendingOrders={(pendingOrders as Order[]) || []}
        incomingOffers={(incomingOffers as any[]) || []}
        platformFeePercent={platformSettings.platformFeePercent}
        minWithdrawalAmount={platformSettings.minWithdrawalAmount}
        inspectionHours={platformSettings.escrowInspectionHours}
      />
    </div>
  );
}
