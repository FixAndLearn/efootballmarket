import {
  formatCompactNumber,
  formatCurrency,
  formatSmartListingTitle,
  getKonamiIdStatusInfo,
  getPlatformLabel,
  getPlaystyleLabel,
} from "@/lib/utils";
import { formatWhatsAppPhone } from "@/lib/utils/phone";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { ListingService } from "@/services/listingService";
import { getVerifiedSellerReviews } from "@/services/reviewService";
import { Listing } from "@/types/database";
import { getPublicStorefrontPath } from "@/lib/security/publicSanitizer";
import { BuyNowButton } from "@/components/marketplace/BuyNowButton";
import { ListingGallery } from "@/components/marketplace/ListingGallery";
import { VerifiedSellerBadge } from "@/components/marketplace/VerifiedSellerBadge";
import { ReportListingButton } from "@/components/marketplace/ReportListingButton";
import { MakeOfferButton } from "@/components/marketplace/MakeOfferButton";
import { ProposeSwapModal } from "@/components/marketplace/ProposeSwapModal";
import { SellerReviewsSection } from "@/components/marketplace/SellerReviewsSection";
import { ChatSellerWhatsAppButton } from "@/components/marketplace/ChatSellerWhatsAppButton";
import { SellerListingOffersPanel } from "@/components/marketplace/SellerListingOffersPanel";
import { ListingCard } from "@/components/marketplace/ListingCard";
import { FavoriteButton } from "@/components/marketplace/FavoriteButton";
import { CompareButton } from "@/components/marketplace/CompareButton";
import {
  RecentlyViewedRow,
  RecentlyViewedTracker,
} from "@/components/marketplace/RecentlyViewedRow";
import { ListingActionsBar } from "@/components/marketplace/ListingActionsBar";
import { ListingStickyBottomBar } from "@/components/marketplace/ListingStickyBottomBar";
import { SaveSearchAlertButton } from "@/components/marketplace/SaveSearchAlertButton";
import { FairValueMeter } from "@/components/marketplace/FairValueMeter";
import { ShareStatusCardButton } from "@/components/marketplace/ShareStatusCardButton";
import { groupDuplicateReposts } from "@/lib/marketplace/listingFilters";
import { KonamiTransferChecklistTrigger } from "@/components/escrow/KonamiTransferChecklistModal";
import { AdBanner } from "@/components/common/AdBanner";
import { Button } from "@/components/ui/Button";
import { DetailTabLink } from "@/components/ui/DetailTabLink";
import {
  ArrowLeft,
  ArrowRight,
  ArrowRightLeft,
  CheckCircle2,
  Edit3,
  Eye,
  Lock,
  MessageCircle,
  ShieldCheck,
  Star,
  Users,
  Clock,
} from "lucide-react";
import Link from "next/link";
import { notFound } from "next/navigation";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const isUuid = (v?: string) => Boolean(v && UUID_RE.test(v));
import { Metadata } from "next";

export const revalidate = 0;

interface ListingDetailPageProps {
  params: Promise<{
    id: string;
  }>;
}

export async function generateMetadata({ params }: ListingDetailPageProps): Promise<Metadata> {
  try {
    const resolvedParams = await Promise.resolve(params);

    // Resolve the id BEFORE any JSX is produced. `params` is a plain object in
    // Next 14, but the page body below reads `params.id` without awaiting, so
    // keep that contract intact here too.
    const listingId = resolvedParams.id;
    if (!isUuid(listingId)) {
      notFound();
    }

    const supabase = await createServerSupabaseClient();
    const listingService = new ListingService(supabase);
    const listing = await listingService.getListingById(listingId);

    // notFound() here, not in the page body.
    //
    // The root app/loading.tsx wraps every route in Suspense, so the 200 shell
    // and its headers are flushed before the page component finishes querying.
    // A notFound() thrown from the page body therefore arrives too late to
    // change the status: the visitor got the right words, but the crawler got a
    // healthy 200 and indexed a dead listing. generateMetadata runs before that
    // flush, so throwing here keeps 404 on the wire -- and the not-found page
    // still renders, because Next renders it for the thrown signal.
    if (!listing) {
      notFound();
    }

    const primaryImage =
      listing.images?.find((img) => img.is_primary)?.image_url ||
      listing.images?.[0]?.image_url ||
      "/opengraph-image";

    const displayTitle = formatSmartListingTitle(listing);
    const isLive = listing.status === "published";

    // An archived, sold or suspended listing is still served so old links and
    // receipts resolve, but it must not present itself to a search engine as a
    // buyable squad, and it must not promise "buyer protection on this
    // published listing" when it is not published. Measured before this fix:
    // /listings/dc47d722 (status 'archived') answered 200, index/follow, with a
    // description calling itself a published listing.
    const title = isLive
      ? `${displayTitle} (${listing.overall_team_strength} OVR)`
      : `${displayTitle} — No Longer Available`;

    const description = isLive
      ? `${listing.overall_team_strength} OVR Clean Konami ID eFootball squad listed at ${formatCurrency(
          listing.price
        )}. Buyer protection applies to orders from this published listing paid through marketplace checkout, with a 24-hour inspection.`
      : `This eFootball squad listing is no longer available. Browse current ${listing.platform || "eFootball"} squads on eFootballMarket Kenya.`;

    return {
      title,
      description,
      robots: isLive
        ? { index: true, follow: true }
        : { index: false, follow: true },
      alternates: {
        canonical: `https://www.efootballmarket.co.ke/listings/${listing.id}`,
      },
      openGraph: {
        title,
        description,
        type: "website",
        images: [{ url: primaryImage, alt: displayTitle }],
      },
      twitter: {
        card: "summary_large_image",
        title,
        description,
        images: [primaryImage],
      },
    };
  } catch (err: any) {
    // notFound() and redirect() work by THROWING a control-flow signal whose
    // digest starts with "NEXT_". A bare `catch` here swallows it, so the 404
    // never reaches Next and the route answers 200 with a fallback title --
    // which is exactly what was happening. Re-throw those; swallow only
    // genuine lookup faults.
    if (typeof err?.digest === "string" && err.digest.startsWith("NEXT_")) throw err;
    return { title: "Squad Listing" };
  }
}

export default async function ListingDetailPage({ params }: ListingDetailPageProps) {
  const { id } = await params;
  const supabase = await createServerSupabaseClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  const listingService = new ListingService(supabase);
  const listing = await listingService.getListingById(id);

  if (!listing) {
    notFound();
  }

  let relatedListings: Listing[] = [];
  try {
    const relatedResult = await listingService.getListings({
      platform: listing.platform,
      limit: 16,
    });
    const deduped = groupDuplicateReposts(relatedResult.listings || []).primary;
    const targetPrice = Number(listing.price || 0);
    const targetOvr = Number(listing.overall_team_strength || 3100);
    relatedListings = deduped
      .filter((l) => l.id !== listing.id)
      .sort((a, b) => {
        const scoreA =
          Math.abs(Number(a.price || 0) - targetPrice) / Math.max(200, targetPrice) +
          Math.abs(Number(a.overall_team_strength || 3100) - targetOvr) / 150;
        const scoreB =
          Math.abs(Number(b.price || 0) - targetPrice) / Math.max(200, targetPrice) +
          Math.abs(Number(b.overall_team_strength || 3100) - targetOvr) / 150;
        return scoreA - scoreB;
      })
      .slice(0, 3);
  } catch (err) {
    console.error("Error fetching related listings:", err);
  }

  const isOwner = Boolean(user && listing.seller_id === user.id);
  const konamiStatus = getKonamiIdStatusInfo(listing.konami_id_status);
  const displayTitle = formatSmartListingTitle(listing);
  const previousPrice = Number(listing.previous_price || 0);
  const priceDropPercent =
    listing.status === "published" &&
    previousPrice > Number(listing.price || 0) &&
    Number(listing.price || 0) > 0
      ? Math.round(((previousPrice - Number(listing.price)) / previousPrice) * 100)
      : 0;
  const totalEpicsAndBt =
    (listing.epic_players_count || 0) + (listing.big_time_players_count || 0);
  const kesPerEpic =
    totalEpicsAndBt >= 2 && Number(listing.price || 0) > 0
      ? Math.round(Number(listing.price) / totalEpicsAndBt)
      : null;
  const sanitizedSellerNotes = (listing.description || "")
    .replace(
      /\bVerified\s+(android|ios|ps4|ps5|playstation(?:\s*[45])?|pc(?:\s*\/\s*steam)?|xbox(?:\s*series\s*x)?)\s+eFootball\s+account\b/gi,
      "Seller-listed $1 eFootball account"
    )
    .trim();
  const sellerReviews = listing.seller_id
    ? await getVerifiedSellerReviews(listing.seller_id, 6)
    : [];

  const primaryImage =
    listing.images?.find((img) => img.is_primary)?.image_url ||
    listing.images?.[0]?.image_url ||
    "https://www.efootballmarket.co.ke/opengraph-image";

  const breadcrumbJsonLd = {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: [
      {
        "@type": "ListItem",
        position: 1,
        name: "Home",
        item: "https://www.efootballmarket.co.ke",
      },
      {
        "@type": "ListItem",
        position: 2,
        name: "Browse Squads",
        item: "https://www.efootballmarket.co.ke/browse",
      },
      {
        "@type": "ListItem",
        position: 3,
        name: getPlatformLabel(listing.platform),
        item: `https://www.efootballmarket.co.ke/browse?platform=${encodeURIComponent(
          listing.platform
        )}`,
      },
      {
        "@type": "ListItem",
        position: 4,
        name: displayTitle,
        item: `https://www.efootballmarket.co.ke/listings/${listing.id}`,
      },
    ],
  };

  const productJsonLd: Record<string, any> = {
    "@context": "https://schema.org",
    "@type": "Product",
    name: displayTitle,
    description:
      listing.description ||
      `${listing.overall_team_strength} OVR seller-listed eFootball squad on ${getPlatformLabel(
        listing.platform
      )}. Squad details are seller-provided, not pre-audited. Eligible marketplace checkout orders include buyer inspection protection.`,
    sku: listing.id,
    image: [primaryImage],
    brand: {
      "@type": "Brand",
      name: "eFootball (Konami)",
    },
    offers: {
      "@type": "Offer",
      url: `https://www.efootballmarket.co.ke/listings/${listing.id}`,
      priceCurrency: listing.currency || "KES",
      price: Number(listing.price || 0),
      availability:
        listing.status === "published"
          ? "https://schema.org/InStock"
          : "https://schema.org/SoldOut",
      seller: {
        "@type": "Person",
        name: listing.seller?.username
          ? `@${listing.seller.username}`
          : "Seller",
      },
    },
  };

  if (
    listing.seller &&
    Number(listing.seller.seller_rating) > 0 &&
    Number(listing.seller.total_reviews_count) > 0
  ) {
    productJsonLd.aggregateRating = {
      "@type": "AggregateRating",
      ratingValue: Number(listing.seller.seller_rating).toFixed(1),
      reviewCount: Number(listing.seller.total_reviews_count),
      bestRating: 5,
      worstRating: 1,
    };
  }

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 pb-24 lg:pb-12 w-full space-y-8">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: JSON.stringify([productJsonLd, breadcrumbJsonLd]).replace(
            /</g,
            "\\u003c"
          ),
        }}
      />
      {/* Top Breadcrumb Bar */}
      <RecentlyViewedTracker listing={listing} />
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-sx-border">
        <nav aria-label="Breadcrumb" className="flex items-center gap-2 text-xs text-sx-muted flex-wrap">
          <Link href="/" className="hover:text-sx-ink transition-colors">
            Home
          </Link>
          <span className="text-sx-muted">/</span>
          <Link href="/browse" className="hover:text-sx-ink transition-colors">
            Browse Squads
          </Link>
          <span className="text-sx-muted">/</span>
          <Link
            href={`/browse?platform=${encodeURIComponent(listing.platform)}`}
            className="hover:text-sx-ink transition-colors"
          >
            {getPlatformLabel(listing.platform)}
          </Link>
          <span className="text-sx-muted">/</span>
          <span className="text-sx-ink-soft font-medium truncate max-w-[220px] sm:max-w-sm">
            {displayTitle}
          </span>
        </nav>

        <div className="flex items-center gap-2 flex-wrap">
          <CompareButton listing={listing} variant="pill" />
          <ListingActionsBar
            listingId={listing.id}
            listingTitle={displayTitle}
            showReport={false}
          />
          <ShareStatusCardButton
            listingId={listing.id}
            squadLabel={displayTitle}
            variant="compact"
          />
          <FavoriteButton
            listingId={listing.id}
            initialCount={listing.favorites_count || 0}
            variant="pill"
          />
          <Link
            href="/browse"
            className="inline-flex items-center gap-1.5 text-xs font-medium text-sx-muted hover:text-sx-ink transition-colors"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Back to Browse</span>
          </Link>
          {isOwner && listing.status !== "sold" && listing.status !== "in_escrow" && (
            <Link href={`/seller/edit-listing/${listing.id}`}>
              <Button variant="gold" size="sm">
                <Edit3 className="w-3.5 h-3.5" />
                <span>Edit Listing</span>
              </Button>
            </Link>
          )}
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-7 items-start">
        {/* Left Column: Screenshots & Squad Telemetry (8 cols) */}
        <div className="lg:col-span-8 min-w-0 space-y-6">
          <ListingGallery
            images={listing.images || []}
            title={displayTitle}
            platform={listing.platform}
            overallTeamStrength={listing.overall_team_strength}
            screenshotVerified={Boolean(listing.screenshot_verified)}
          />

          {/* Main Squad Telemetry Sheet */}
          <div className="store-panel rounded-2xl p-6 sm:p-7 space-y-6">
            <div className="space-y-2 border-b border-sx-border pb-5">
              <div className="flex items-center gap-2 text-[11px] font-mono text-sx-muted flex-wrap">
                <span className="px-2 py-0.5 rounded bg-sx-stone border border-sx-border text-sx-ink-soft uppercase">
                  {getPlatformLabel(listing.platform)}
                </span>
                {listing.screenshot_verified && (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-sx-green-tint border border-sx-green-border text-sx-green-text font-semibold">
                    <ShieldCheck className="w-3 h-3" />
                    <span>Original Photos</span>
                  </span>
                )}
                {priceDropPercent >= 5 && (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-sx-red-tint border border-sx-red-border text-sx-red-text font-bold">
                    -{priceDropPercent}% Drop
                  </span>
                )}
                <span>ID: #{listing.id.slice(0, 8).toUpperCase()}</span>
                <span>&middot;</span>
                <span>Region: {listing.region || "Global"}</span>
                {(Number(listing.views_count || 0) > 0 || Number(listing.favorites_count || 0) > 0) && (
                  <>
                    <span>&middot;</span>
                    <span className="inline-flex items-center gap-1 text-sx-ink-soft font-semibold">
                      <Eye className="w-3 h-3 text-sx-green-text" />
                      {Number(listing.views_count || 0) > 0
                        ? `${Number(listing.views_count).toLocaleString("en-KE")} views`
                        : null}
                      {Number(listing.views_count || 0) > 0 && Number(listing.favorites_count || 0) > 0
                        ? " · "
                        : null}
                      {Number(listing.favorites_count || 0) > 0
                        ? `${Number(listing.favorites_count).toLocaleString("en-KE")} saves`
                        : null}
                    </span>
                  </>
                )}
              </div>
              <h1 className="text-2xl sm:text-3xl font-bold text-sx-ink font-display">
                {displayTitle}
              </h1>

              {/* Above-the-Fold Seller Trust & Review Summary (Baymard PDP Standard) */}
              {listing.seller && (
                <div className="pt-1 flex flex-wrap items-center gap-2.5 text-xs text-sx-muted">
                  {listing.seller.username ? (
                    <Link
                      href={
                        listing.seller.public_storefront_path ||
                        getPublicStorefrontPath(
                          listing.seller.id,
                          listing.seller.username
                        )
                      }
                      className="font-semibold text-sx-ink hover:text-sx-green-text hover:underline"
                    >
                      @{listing.seller.username}
                    </Link>
                  ) : null}
                  <VerifiedSellerBadge seller={listing.seller} size="sm" showPopover={true} />
                  {listing.verification_status === "verified" ? (
                    <span className="inline-flex items-center gap-1 text-sx-green-text font-semibold" title="Screenshot team strength matched the listing claim; it does not certify account ownership or every player. ">
                      <ShieldCheck className="w-3.5 h-3.5" /> Screenshot checked
                      {listing.verified_strength ? ` · ${listing.verified_strength} OVR` : ""}
                    </span>
                  ) : listing.verification_status === "pending" ? (
                    <span className="inline-flex items-center gap-1 text-sx-amber-text font-medium" title="Screenshot is awaiting a manual review; confirm the squad in-game before releasing payment.">
                      <Clock className="w-3.5 h-3.5" /> Screenshot review pending
                    </span>
                  ) : null}
                  {(listing.seller.completed_sales_count || 0) > 0 && (
                    <span className="inline-flex items-center gap-1 text-sx-ink-soft font-medium">
                      {listing.seller.seller_rating ? (
                        <>
                          <Star className="w-3.5 h-3.5 text-sx-amber-text fill-amber-400" />
                          <span className="font-mono font-bold">
                            {Number(listing.seller.seller_rating).toFixed(1)}
                          </span>
                          <span>&middot;</span>
                        </>
                      ) : null}
                      <span>
                        {listing.seller.completed_sales_count} buyer-confirmed{" "}
                        {listing.seller.completed_sales_count === 1 ? "sale" : "sales"}
                      </span>
                    </span>
                  )}
                </div>
              )}
            </div>

            {/* Standardized Squad Comparison Specs */}
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
              <div className="p-3.5 rounded-xl bg-sx-stone border border-sx-border">
                <span className="block text-[10px] font-mono uppercase text-sx-muted">
                  Platform
                </span>
                <span className="text-sm font-bold text-sx-ink mt-1 block">
                  {getPlatformLabel(listing.platform)}
                </span>
              </div>
              <div className="p-3.5 rounded-xl bg-sx-stone border border-sx-border">
                <span className="block text-[10px] font-mono uppercase text-sx-muted">
                  Collective Strength
                </span>
                <span className="text-lg font-bold text-sx-green-text font-mono mt-0.5 block">
                  {listing.overall_team_strength ? `${listing.overall_team_strength} OVR` : "Declared"}
                </span>
              </div>
              <div className="p-3.5 rounded-xl bg-sx-stone border border-sx-border">
                <span className="block text-[10px] font-mono uppercase text-sx-muted">
                  eFootball Coins
                </span>
                <span className="text-lg font-bold text-sx-amber-text font-mono mt-0.5 block">
                  {formatCompactNumber(listing.coin_balance)}
                </span>
              </div>
              <div className="p-3.5 rounded-xl bg-sx-stone border border-sx-border">
                <span className="block text-[10px] font-mono uppercase text-sx-muted">
                  Manager
                </span>
                <span className="text-sm font-bold text-sx-ink truncate mt-1 block">
                  {listing.manager_name || "Not specified"}
                </span>
              </div>
              <div className="p-3.5 rounded-xl bg-sx-stone border border-sx-border">
                <span className="block text-[10px] font-mono uppercase text-sx-muted">
                  Playstyle
                </span>
                <span className="text-sm font-bold text-sx-ink truncate mt-1 block">
                  {getPlaystyleLabel(listing.primary_playstyle)}
                </span>
              </div>
              <div className="p-3.5 rounded-xl bg-sx-stone border border-sx-border">
                <span className="block text-[10px] font-mono uppercase text-sx-muted">
                  Formation &amp; Peak Div
                </span>
                <span className="text-sm font-bold text-sx-ink font-mono mt-1 block">
                  {listing.formation || "Custom XI"} · Div {listing.highest_division || listing.current_division}
                </span>
              </div>
            </div>

            {/* Compact Verification Strip (Detailed Info Opens in New Tab) */}
            <div className="px-4 py-3 rounded-xl bg-sx-subtle border border-sx-border flex flex-wrap items-center justify-between gap-2 text-xs text-sx-muted">
              <span className="inline-flex items-center gap-2">
                <ShieldCheck className="w-4 h-4 text-sx-green-text shrink-0" />
                <span>
                  <strong className="text-sx-ink">Checkout Buyer Protection:</strong>{" "}
                  For this listing, payment is held after checkout while you verify seller stats in-game.
                </span>
              </span>
              <DetailTabLink href="/escrow-guarantee">
                Checkout Protection Details
              </DetailTabLink>
            </div>

            {/* Card Tier Counts (only non-zero card tiers + KES/Epic efficiency) */}
            {(totalEpicsAndBt +
              (listing.highlight_players_count || 0) +
              (listing.featured_players_count || 0) +
              (listing.legend_players_count || 0) > 0 ||
              (listing.key_players_list && listing.key_players_list.length > 0)) && (() => {
                const nonZeroTiers = [
                  { label: "Epics", value: listing.epic_players_count || 0, accent: "text-sx-amber-text" },
                  { label: "Big Time", value: listing.big_time_players_count || 0, accent: "text-sx-amber-text" },
                  { label: "Highlights", value: listing.highlight_players_count || 0, accent: "text-sx-green-text" },
                  { label: "Featured", value: listing.featured_players_count || 0, accent: "text-sx-ink" },
                  { label: "Legends", value: listing.legend_players_count || 0, accent: "text-sx-ink" },
                ].filter((t) => t.value > 0);

                return (
                  <div className="p-5 rounded-xl bg-sx-stone border border-sx-border space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h2 className="text-xs font-mono uppercase font-bold text-sx-muted tracking-wider">
                        Card Breakdown
                      </h2>
                      {kesPerEpic !== null && (
                        <span className="px-2.5 py-0.5 rounded-full bg-sx-green-tint border border-sx-green-border text-[11px] font-mono font-bold text-sx-green-text">
                          ~KES {kesPerEpic.toLocaleString("en-KE")} / Epic
                        </span>
                      )}
                    </div>

                    {nonZeroTiers.length > 0 && (
                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-center">
                        {nonZeroTiers.map((tier) => (
                          <div
                            key={tier.label}
                            className="p-3 rounded-lg bg-sx-canvas border border-sx-border"
                          >
                            <span className="block text-[10px] font-mono uppercase text-sx-muted">
                              {tier.label}
                            </span>
                            <span className={`text-xl font-bold font-mono mt-0.5 block ${tier.accent}`}>
                              {tier.value}
                            </span>
                          </div>
                        ))}
                      </div>
                    )}

                    {listing.key_players_list && listing.key_players_list.length > 0 && (
                      <div className={nonZeroTiers.length > 0 ? "pt-3 border-t border-sx-border" : ""}>
                        <span className="block text-[11px] font-mono uppercase text-sx-muted mb-2">
                          Seller-Reported Players ({listing.key_players_list.length})
                        </span>
                        <div className="flex flex-wrap gap-1.5">
                          {listing.key_players_list.map((player, idx) => (
                            <span
                              key={idx}
                              className="px-2.5 py-1 rounded-md bg-sx-canvas border border-sx-border text-xs font-medium text-sx-ink-soft"
                            >
                              {player}
                            </span>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                );
              })()}

            {/* Seller Notes */}
            <div className="space-y-2">
              <h2 className="text-xs font-mono uppercase font-bold text-sx-muted tracking-wider">
                Seller Notes &amp; Tactical Setup ({getPlaystyleLabel(listing.primary_playstyle)})
              </h2>
              <div className="p-4 rounded-xl bg-sx-stone border border-sx-border text-xs sm:text-sm text-sx-ink-soft leading-relaxed whitespace-pre-line">
                {sanitizedSellerNotes || "No additional seller notes provided."}
              </div>
            </div>

            {/* Clean Handover Reference Bar (Interactive 6-Step Checklist + Full Guides) */}
            <div className="p-4 rounded-xl bg-sx-subtle border border-sx-border flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
              <div className="flex items-center gap-2 text-sx-ink font-semibold">
                <ShieldCheck className="w-4 h-4 text-sx-green-text shrink-0" />
                <span>24-Hour Buyer Handover &amp; Clean Konami ID Protocol</span>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <KonamiTransferChecklistTrigger className="shadow-none py-1 rounded-full" />
                <DetailTabLink href="/dispute-policy" variant="pill">
                  Refund &amp; Dispute Rules
                </DetailTabLink>
              </div>
            </div>
          </div>

          {/* Verified Buyer Reviews for this Seller */}
          {listing.seller && (
            <SellerReviewsSection
              sellerUsername={listing.seller.username || "Trader"}
              sellerRating={listing.seller.seller_rating}
              totalReviewsCount={listing.seller.total_reviews_count}
              completedSalesCount={listing.seller.completed_sales_count}
              reviews={sellerReviews}
              compact
            />
          )}
        </div>

        {/* Right Column: Sticky Checkout & Seller Box (4 cols) */}
        <div id="listing-inline-cta" className="lg:col-span-4 min-w-0 space-y-5 lg:sticky lg:top-[120px]">
          <div className="store-panel rounded-2xl p-6 space-y-5">
            <div className="pb-4 border-b border-sx-border space-y-2.5">
              <div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-mono uppercase tracking-wider text-sx-muted">
                    Purchase Price
                  </span>
                  {priceDropPercent >= 5 && (
                    <span className="px-2 py-0.5 rounded-full bg-sx-red-tint border border-sx-red-border text-[10px] font-bold text-sx-red-text">
                      -{priceDropPercent}% Price Drop
                    </span>
                  )}
                </div>
                <div className="flex items-baseline justify-between gap-2 mt-1">
                  <div className="flex items-baseline gap-2 flex-wrap">
                    <span className="text-3xl font-bold text-sx-ink font-mono">
                      {formatCurrency(listing.price, listing.currency)}
                    </span>
                    {priceDropPercent >= 5 && previousPrice > 0 && (
                      <span className="text-sm font-mono text-sx-muted line-through">
                        {formatCurrency(previousPrice, listing.currency)}
                      </span>
                    )}
                  </div>
                  <span className="px-2 py-0.5 rounded bg-sx-green-tint border border-sx-green-border text-[10px] font-mono font-bold text-sx-green-text uppercase shrink-0">
                    Till 1572931
                  </span>
                </div>
              </div>

              {/* Transparent Buyer Cost Breakdown */}
              <div className="p-3 rounded-xl bg-sx-subtle border border-sx-border space-y-1.5 text-xs">
                <div className="flex items-center justify-between text-sx-muted">
                  <span>Squad Ask Price</span>
                  <span className="font-mono font-semibold text-sx-ink">
                    {formatCurrency(listing.price, listing.currency)}
                  </span>
                </div>
                <div className="flex items-center justify-between text-sx-muted">
                  <span>Buyer Escrow Protection Fee</span>
                  <span className="font-mono font-bold text-sx-green-text">
                    KES 0 (Free)
                  </span>
                </div>
                <div className="pt-1.5 border-t border-sx-border flex items-center justify-between font-bold text-sx-ink">
                  <span>Total M-Pesa Till 1572931</span>
                  <span className="font-mono text-sm">
                    {formatCurrency(listing.price, listing.currency)}
                  </span>
                </div>
              </div>

              {/* StockX-style Market Comps & Fair Value Verdict */}
              <FairValueMeter
                mode={isOwner ? "seller" : "buyer"}
                ovr={listing.overall_team_strength}
                epics={totalEpicsAndBt}
                coins={listing.coin_balance || 0}
                platform={listing.platform}
                konamiStatus={listing.konami_id_status}
                askingPrice={Number(listing.price || 0)}
                previousPrice={listing.previous_price || null}
              />
            </div>

            {/* Konami Link Status */}
            <div className="p-3.5 rounded-xl bg-sx-stone border border-sx-border space-y-1">
              <div className="flex items-center gap-2">
                <Lock className="w-3.5 h-3.5 text-sx-green-text" />
                <span className="text-xs font-semibold text-sx-ink">{konamiStatus.label}</span>
              </div>
              <p className="text-[11px] text-sx-muted leading-relaxed">
                {konamiStatus.description}
              </p>
            </div>

            {/* Trust affordance: until now a suspicious listing could only be
                flagged by emailing support@. */}
            {!isOwner && (
              <div className="flex items-center justify-between gap-2 px-1">
                <ReportListingButton
                  listingId={listing.id}
                  listingTitle={listing.title}
                  isSignedIn={Boolean(user)}
                />
              </div>
            )}

            {/* Primary Actions */}
            {isOwner ? (
              <div className="space-y-3">
                {listing.status === "sold" ? (
                  <div className="p-4 rounded-xl bg-sx-stone border border-sx-border text-center space-y-1">
                    <span className="text-xs font-bold text-sx-ink-soft block">Sold &amp; Transferred</span>
                    <p className="text-[11px] text-sx-muted">Sold accounts cannot be edited.</p>
                  </div>
                ) : listing.status === "in_escrow" ? (
                  <div className="p-4 rounded-xl bg-sx-amber-tint border border-sx-amber-border text-center space-y-1">
                    <span className="text-xs font-bold text-sx-amber-text block">In Active Escrow</span>
                    <p className="text-[11px] text-sx-muted">Locked during buyer handover.</p>
                  </div>
                ) : (
                  <Link href={`/seller/edit-listing/${listing.id}`} className="block">
                    <Button variant="gold" size="lg" className="w-full">
                      <Edit3 className="w-4 h-4" />
                      <span>Edit Listing</span>
                    </Button>
                  </Link>
                )}

                {listing.status === "published" && (
                  <>
                    <ShareStatusCardButton
                      listingId={listing.id}
                      squadLabel={displayTitle}
                      variant="primary"
                    />
                    <SellerListingOffersPanel listingId={listing.id} />
                  </>
                )}
              </div>
            ) : listing.status !== "published" ? (
              <div className="p-4 rounded-xl bg-sx-stone border border-sx-border text-center space-y-3">
                <Lock className="w-5 h-5 text-sx-amber-text mx-auto" />
                <h3 className="text-sm font-bold text-sx-ink">
                  {listing.status === "sold" ? "Account Sold" : "Locked in Escrow"}
                </h3>
                <p className="text-xs text-sx-muted">
                  {listing.status === "sold"
                    ? "This squad has already been delivered to a buyer."
                    : "A buyer is currently completing their 24-hour inspection."}
                </p>
                <div className="flex flex-col items-center gap-2 pt-1">
                  <SaveSearchAlertButton
                    filters={{
                      platform: listing.platform,
                      minStrength: Math.max(2000, (listing.overall_team_strength || 3000) - 50),
                      maxPrice: Number(listing.price || 0) || undefined,
                    }}
                    currentBrowseHref={`/browse?platform=${encodeURIComponent(
                      listing.platform
                    )}&minStrength=${Math.max(2000, (listing.overall_team_strength || 3000) - 50)}`}
                    variant="empty"
                    buttonLabel="Alert Me on Similar Squads"
                  />
                  <Link href="/browse" className="inline-block">
                    <Button variant="secondary" size="sm">
                      Browse Available Squads
                    </Button>
                  </Link>
                </div>
              </div>
            ) : listing.reserved_until && new Date(listing.reserved_until) > new Date() ? (
              <div className="p-4 rounded-xl bg-sx-amber-tint border border-sx-amber-border text-center space-y-3">
                <Clock className="w-5 h-5 text-sx-amber-text mx-auto" />
                <h3 className="text-sm font-bold text-sx-ink">Reserved · Checkout in progress</h3>
                <p className="text-xs text-sx-muted">
                  Another buyer is paying for this squad right now. If they do not
                  complete payment it frees up again within 30 minutes.
                </p>
                <div className="flex flex-col items-center gap-2 pt-1">
                  <SaveSearchAlertButton
                    filters={{
                      platform: listing.platform,
                      minStrength: Math.max(2000, (listing.overall_team_strength || 3000) - 50),
                      maxPrice: Number(listing.price || 0) || undefined,
                    }}
                    currentBrowseHref={`/browse?platform=${encodeURIComponent(
                      listing.platform
                    )}&minStrength=${Math.max(2000, (listing.overall_team_strength || 3000) - 50)}`}
                    variant="empty"
                    buttonLabel="Alert Me on Similar Squads"
                  />
                  <Link href="/browse" className="inline-block">
                    <Button variant="secondary" size="sm">
                      Browse Other Squads
                    </Button>
                  </Link>
                </div>
              </div>
            ) : (
              <div className="space-y-2.5">
                <BuyNowButton
                  listingId={listing.id}
                  priceFormatted={formatCurrency(listing.price, listing.currency)}
                />
                <MakeOfferButton listing={listing} className="w-full" />
                <ChatSellerWhatsAppButton
                  sellerUsername={listing.seller?.username}
                  listingId={listing.id}
                  listingTitle={displayTitle}
                  listingPrice={listing.price}
                  listingCurrency={listing.currency}
                  overallTeamStrength={listing.overall_team_strength}
                />
                <div className="pt-1 text-center">
                  <Link
                    href={`/browse?platform=${encodeURIComponent(
                      listing.platform
                    )}&minStrength=${Math.max(
                      2000,
                      (listing.overall_team_strength || 3000) - 50
                    )}`}
                    className="inline-flex items-center gap-1 text-[11px] font-semibold text-sx-green-text hover:underline"
                  >
                    <span>
                      Compare similar {getPlatformLabel(listing.platform)} (
                      {Math.max(2000, (listing.overall_team_strength || 3000) - 50)}+ OVR) squads
                    </span>
                    <ArrowRight className="w-3 h-3" />
                  </Link>
                </div>
              </div>
            )}

            {/* Marketplace swap proposal for listings that accept swaps */}
            {listing.allows_swap && !isOwner && listing.status === "published" && (
              <div className="p-3.5 rounded-xl bg-sx-subtle border border-sx-green-border space-y-2.5">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-sx-green-text">
                  <ArrowRightLeft className="w-3.5 h-3.5" />
                  <span>Open to Squad Swap + Cash Top-Up</span>
                </div>
                {listing.swap_preferences && (
                  <p className="text-[11px] text-sx-ink-soft leading-relaxed">
                    Preferences: &ldquo;{listing.swap_preferences}&rdquo;
                  </p>
                )}
                <ProposeSwapModal listing={listing} />
              </div>
            )}

            {/* Compact Protection Summary + New-Tab Detailed Rules */}
            <div className="border-t border-sx-border pt-3.5 space-y-2 text-xs text-sx-muted">
              <div className="flex items-center gap-2 text-sx-ink font-semibold">
                <CheckCircle2 className="w-3.5 h-3.5 text-sx-green-text shrink-0" />
                <span>KES 0 buyer fee · 12h delivery · 24h login check</span>
              </div>
              <div className="flex items-center justify-between gap-2 text-[11px]">
                <span>Independent marketplace (publisher rules apply)</span>
                <DetailTabLink href="/escrow-guarantee">
                  Full Rules
                </DetailTabLink>
              </div>
            </div>

            {/* Seller Card */}
            <div className="border-t border-sx-border pt-4 space-y-3">
              <span className="block text-[10px] font-mono uppercase tracking-wider text-sx-muted">
                Listed By (tap badge for details)
              </span>
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-lg bg-sx-stone border border-sx-border flex items-center justify-center font-mono font-bold text-xs text-sx-ink-soft">
                  {listing.seller?.username ? listing.seller.username.slice(0, 2).toUpperCase() : <Users className="w-4 h-4" />}
                </div>
                <div>
                  <div className="flex items-center gap-1.5 flex-wrap">
                    {listing.seller?.username ? (
                      <Link
                        href={
                          listing.seller.public_storefront_path ||
                          getPublicStorefrontPath(
                            listing.seller.id,
                            listing.seller.username
                          )
                        }
                        className="text-sm font-semibold text-sx-ink hover:text-sx-green-text hover:underline transition-colors"
                      >
                        @{listing.seller.username}
                      </Link>
                    ) : (
                      <span className="text-sm font-semibold text-sx-ink">Seller</span>
                    )}
                    <VerifiedSellerBadge seller={listing.seller} size="sm" showPopover={true} />
                  </div>
                  <div className="flex items-center gap-1.5 text-xs text-sx-muted mt-0.5">
                    {(listing.seller?.completed_sales_count || 0) > 0 ? (
                      <>
                        {listing.seller?.seller_rating ? (
                          <>
                            <Star className="w-3 h-3 text-sx-amber-text fill-amber-400" />
                            <span>{Number(listing.seller.seller_rating).toFixed(1)}</span>
                            <span>&middot;</span>
                          </>
                        ) : null}
                        <span>
                          {listing.seller?.completed_sales_count} completed{" "}
                          {listing.seller?.completed_sales_count === 1 ? "sale" : "sales"}
                        </span>
                      </>
                    ) : listing.seller?.is_verified_seller ? (
                      <span>National ID &amp; M-Pesa phone checked · 0 sales yet</span>
                    ) : (
                      <span>0 sales yet · Checkout protection for eligible orders</span>
                    )}
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>

      <AdBanner
        slot="listing_detail_bottom"
        format="horizontal"
        hasContent={Boolean(listing.description && listing.description.length > 80)}
      />

      {/* Related Squads */}
      {relatedListings.length > 0 && (
        <section className="pt-6 border-t border-sx-border space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-xl font-bold text-sx-ink font-display">
              More {getPlatformLabel(listing.platform)} Squads
            </h2>
            <div className="flex items-center gap-3">
              <Link
                href={`/compare?ids=${encodeURIComponent(`${listing.id},${relatedListings[0].id}`)}`}
                className="inline-flex items-center gap-1 px-3 py-1 rounded-full bg-sx-stone hover:bg-sx-subtle border border-sx-border text-xs font-semibold text-sx-ink transition-colors"
              >
                <span>Compare Side-by-Side</span>
                <ArrowRight className="w-3 h-3 text-sx-green-text" />
              </Link>
              <Link
                href={`/browse?platform=${listing.platform}`}
                className="inline-flex items-center gap-1 text-xs font-semibold text-sx-green-text hover:text-sx-green-text"
              >
                <span>View all</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </Link>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
            {relatedListings.map((relListing) => (
              <ListingCard key={relListing.id} listing={relListing} />
            ))}
          </div>
        </section>
      )}

      {/* Recently Inspected Squads */}
      <RecentlyViewedRow excludeId={listing.id} minItems={1} />

      {/* Smart Mobile Sticky Action Bar (auto-hides whenever inline Purchase Card is visible on screen) */}
      <ListingStickyBottomBar listing={listing} isOwner={isOwner} />
    </div>
  );
}
