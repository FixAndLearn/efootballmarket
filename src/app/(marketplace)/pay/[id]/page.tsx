import { Suspense } from "react";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { ListingService } from "@/services/listingService";
import { DirectCheckoutForm } from "@/components/marketplace/DirectCheckoutForm";
import { formatSmartListingTitle } from "@/lib/utils";
import { notFound } from "next/navigation";
import { Metadata } from "next";

export const revalidate = 0;

interface DirectPayPageProps {
  params: Promise<{
    id: string;
  }>;
}

export async function generateMetadata({ params }: DirectPayPageProps): Promise<Metadata> {
  const { id } = await params;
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

  return (
    <div className="min-h-screen py-10 px-4 sm:px-6 lg:px-8 max-w-4xl mx-auto w-full space-y-4">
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
